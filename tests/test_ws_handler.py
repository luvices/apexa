"""Integration tests for TLS cert SANs, dual-port server, and WS token auth."""

from __future__ import annotations

import json
from pathlib import Path
import ssl

from aiohttp import ClientSession, WSMsgType, WSServerHandshakeError
from cryptography import x509
import pytest

from server.gamepad import VirtualGamepad, XUSB_BUTTON_CODES
from server.main import ApexaServer
from server.protocol import ButtonMask, ControllerState, PROTOCOL_VERSION, pack_state
from server.tls import ensure_tls_cert
from tests.test_gamepad import MockBackend


def _read_san_ips(cert_path: Path) -> set[str]:
    cert = x509.load_pem_x509_certificate(cert_path.read_bytes())
    san = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    return {str(ip) for ip in san.get_values_for_type(x509.IPAddress)}


def test_tls_cert_generation_and_san_regen(tmp_path: Path) -> None:
    cert_path, key_path = ensure_tls_cert(["192.168.1.10"], cert_dir=tmp_path)
    assert cert_path.is_file()
    assert key_path.is_file()

    ips = _read_san_ips(cert_path)
    assert {"127.0.0.1", "192.168.1.10"}.issubset(ips)

    # Same IP set should reuse existing cert
    mtime_before = cert_path.stat().st_mtime_ns
    ensure_tls_cert(["192.168.1.10"], cert_dir=tmp_path)
    assert cert_path.stat().st_mtime_ns == mtime_before

    # Adding a new LAN IP must regenerate cert with updated SAN
    ensure_tls_cert(["192.168.1.10", "10.0.0.25"], cert_dir=tmp_path)
    ips_after = _read_san_ips(cert_path)
    assert {"127.0.0.1", "192.168.1.10", "10.0.0.25"}.issubset(ips_after)


def _insecure_client_ssl() -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    return ctx


@pytest.mark.asyncio
async def test_dashboard_api_and_ws_auth_flow(tmp_path: Path) -> None:
    backend = MockBackend()
    server = ApexaServer(
        lan_port=0,
        dashboard_port=0,
        cert_dir=tmp_path / "certs",
        gamepad=VirtualGamepad(backend_factory=lambda: backend),
    )
    await server.start()
    try:
        dash_base = f"http://127.0.0.1:{server.dashboard_port}"
        lan_base = f"https://127.0.0.1:{server.lan_port}"
        ws_ctrl_url = f"wss://127.0.0.1:{server.lan_port}/ws/controller"
        ws_dash_url = f"ws://127.0.0.1:{server.dashboard_port}/ws/dashboard"

        async with ClientSession() as client:
            # 1. Dashboard /api/state
            async with client.get(f"{dash_base}/api/state") as resp:
                assert resp.status == 200
                state = await resp.json()
                assert state["connectUrl"].endswith(f"?t={server.session_manager.token}")
                assert "<svg" in state["qrSvg"]
                assert state["controller"]["connected"] is False

            # 2. Invalid Origin rejected with 403
            with pytest.raises(WSServerHandshakeError) as exc_info:
                async with client.ws_connect(
                    ws_ctrl_url,
                    ssl=_insecure_client_ssl(),
                    headers={"Origin": "https://evil.example.com:8443"},
                ):
                    pass
            assert exc_info.value.status == 403

            # 3. Bad token rejected with error + close 4001
            async with client.ws_connect(
                ws_ctrl_url,
                ssl=_insecure_client_ssl(),
                headers={"Origin": lan_base},
            ) as bad_ws:
                await bad_ws.send_str(
                    json.dumps(
                        {
                            "type": "hello",
                            "token": "wrong-token",
                            "deviceName": "TestPhone",
                            "protocol": PROTOCOL_VERSION,
                        }
                    )
                )
                err_frame = await bad_ws.receive()
                assert err_frame.type == WSMsgType.TEXT
                err_data = json.loads(err_frame.data)
                assert err_data["type"] == "error"
                assert err_data["code"] == "bad_token"
                close_frame = await bad_ws.receive()
                assert close_frame.type == WSMsgType.CLOSE
                assert bad_ws.close_code == 4001

            # 4. Valid token connects, dashboard sees connected & RTT via ping/pong
            async with client.ws_connect(ws_dash_url) as dash_ws:
                init_msg = json.loads((await dash_ws.receive()).data)
                assert init_msg["controller"]["connected"] is False

                async with client.ws_connect(
                    ws_ctrl_url,
                    ssl=_insecure_client_ssl(),
                    headers={"Origin": lan_base},
                ) as ctrl_ws_1:
                    await ctrl_ws_1.send_str(
                        json.dumps(
                            {
                                "type": "hello",
                                "token": server.session_manager.token,
                                "deviceName": "Pixel Test",
                                "protocol": PROTOCOL_VERSION,
                            }
                        )
                    )
                    welcome = json.loads((await ctrl_ws_1.receive()).data)
                    assert welcome["type"] == "welcome"
                    assert welcome["controllerId"] == 1

                    connected_snap = json.loads((await dash_ws.receive()).data)
                    assert connected_snap["controller"]["connected"] is True
                    assert connected_snap["controller"]["deviceName"] == "Pixel Test"

                    # Ping with RTT update
                    await ctrl_ws_1.send_str(
                        json.dumps({"type": "ping", "t": 1234.5, "rttMs": 11.4})
                    )
                    pong = json.loads((await ctrl_ws_1.receive()).data)
                    assert pong == {"type": "pong", "t": 1234.5}

                    rtt_snap = json.loads((await dash_ws.receive()).data)
                    assert rtt_snap["controller"]["rttMs"] == 11.4

                    # 5. Duplicate token replaces first session (4002)
                    async with client.ws_connect(
                        ws_ctrl_url,
                        ssl=_insecure_client_ssl(),
                        headers={"Origin": lan_base},
                    ) as ctrl_ws_2:
                        await ctrl_ws_2.send_str(
                            json.dumps(
                                {
                                    "type": "hello",
                                    "token": server.session_manager.token,
                                    "deviceName": "iPhone Test",
                                    "protocol": PROTOCOL_VERSION,
                                }
                            )
                        )
                        welcome_2 = json.loads((await ctrl_ws_2.receive()).data)
                        assert welcome_2["type"] == "welcome"

                        closed_msg = await ctrl_ws_1.receive()
                        assert closed_msg.type == WSMsgType.CLOSE
                        assert ctrl_ws_1.close_code == 4002

                        # 6. Regenerate token disconnects active session (4003)
                        old_token = server.session_manager.token
                        async with client.post(
                            f"{dash_base}/api/token/regenerate"
                        ) as regen_resp:
                            assert regen_resp.status == 200
                            regen_data = await regen_resp.json()
                            assert server.session_manager.token != old_token
                            assert regen_data["controller"]["connected"] is False

                        rotated_close = await ctrl_ws_2.receive()
                        assert rotated_close.type == WSMsgType.CLOSE
                        assert ctrl_ws_2.close_code == 4003

                    # Old token is now rejected
                    async with client.ws_connect(
                        ws_ctrl_url,
                        ssl=_insecure_client_ssl(),
                        headers={"Origin": lan_base},
                    ) as ctrl_ws_old:
                        await ctrl_ws_old.send_str(
                            json.dumps(
                                {
                                    "type": "hello",
                                    "token": old_token,
                                    "deviceName": "Stale",
                                    "protocol": PROTOCOL_VERSION,
                                }
                            )
                        )
                        err_old = json.loads((await ctrl_ws_old.receive()).data)
                        assert err_old["code"] == "bad_token"
    finally:
        await server.stop()


@pytest.mark.asyncio
async def test_binary_input_updates_gamepad_and_resets_on_disconnect(
    tmp_path: Path,
) -> None:
    backend = MockBackend()
    gamepad = VirtualGamepad(backend_factory=lambda: backend)
    server = ApexaServer(
        lan_port=0,
        dashboard_port=0,
        cert_dir=tmp_path / "certs",
        gamepad=gamepad,
    )
    await server.start()
    try:
        lan_base = f"https://127.0.0.1:{server.lan_port}"
        ws_ctrl_url = f"wss://127.0.0.1:{server.lan_port}/ws/controller"
        dash_base = f"http://127.0.0.1:{server.dashboard_port}"

        async with ClientSession() as client:
            async with client.ws_connect(
                ws_ctrl_url,
                ssl=_insecure_client_ssl(),
                headers={"Origin": lan_base},
            ) as ctrl_ws:
                await ctrl_ws.send_str(
                    json.dumps(
                        {
                            "type": "hello",
                            "token": server.session_manager.token,
                            "deviceName": "InputPhone",
                            "protocol": PROTOCOL_VERSION,
                        }
                    )
                )
                welcome = json.loads((await ctrl_ws.receive()).data)
                assert welcome["type"] == "welcome"

                # Send seq 10
                pkt_10 = pack_state(
                    ControllerState(
                        seq=10,
                        steer=12000,
                        throttle=210,
                        brake=30,
                        buttons=int(ButtonMask.SHIFT_UP | ButtonMask.BTN_1),
                    )
                )
                await ctrl_ws.send_bytes(pkt_10)

                # Send stale seq 9 (must be dropped)
                pkt_9 = pack_state(
                    ControllerState(
                        seq=9,
                        steer=-30000,
                        throttle=0,
                        brake=255,
                        buttons=0,
                    )
                )
                await ctrl_ws.send_bytes(pkt_9)

                # Send ping as roundtrip fence to ensure server processed both binary frames
                await ctrl_ws.send_str(json.dumps({"type": "ping", "t": 1.0}))
                pong = json.loads((await ctrl_ws.receive()).data)
                assert pong["type"] == "pong"

                assert backend.left_x == 12000
                assert backend.rt == 210
                assert backend.lt == 30
                assert backend.pressed == {
                    XUSB_BUTTON_CODES["XUSB_GAMEPAD_RIGHT_SHOULDER"],
                    XUSB_BUTTON_CODES["XUSB_GAMEPAD_X"],
                }

                # Dashboard /api/state reflects live inputPreview and vigem status
                async with client.get(f"{dash_base}/api/state") as resp:
                    snap = await resp.json()
                    assert snap["vigem"]["available"] is True
                    assert snap["inputPreview"]["steer"] == 12000
                    assert snap["inputPreview"]["throttle"] == 210

            # After controller disconnects, gamepad must reset to neutral
            for _ in range(20):
                if backend.left_x == 0 and backend.rt == 0 and not backend.pressed:
                    break
                await __import__("asyncio").sleep(0.02)
            assert backend.left_x == 0
            assert backend.rt == 0
            assert backend.lt == 0
            assert backend.pressed == set()
    finally:
        await server.stop()


@pytest.mark.asyncio
async def test_bidirectional_config_sync(tmp_path: Path) -> None:
    backend = MockBackend()
    server = ApexaServer(
        lan_port=0,
        dashboard_port=0,
        cert_dir=tmp_path / "certs",
        gamepad=VirtualGamepad(backend_factory=lambda: backend),
    )
    await server.start()
    try:
        lan_base = f"https://127.0.0.1:{server.lan_port}"
        ws_ctrl_url = f"wss://127.0.0.1:{server.lan_port}/ws/controller"
        dash_base = f"http://127.0.0.1:{server.dashboard_port}"

        async with ClientSession() as client:
            async with client.ws_connect(
                ws_ctrl_url,
                ssl=_insecure_client_ssl(),
                headers={"Origin": lan_base},
            ) as ctrl_ws:
                await ctrl_ws.send_str(
                    json.dumps(
                        {
                            "type": "hello",
                            "token": server.session_manager.token,
                            "deviceName": "ConfigPhone",
                            "protocol": PROTOCOL_VERSION,
                        }
                    )
                )
                welcome = json.loads((await ctrl_ws.receive()).data)
                assert welcome["config"]["invert"] is False

                # Controller toggles invert -> server config updates
                await ctrl_ws.send_str(json.dumps({"type": "config", "invert": True}))
                await ctrl_ws.send_str(json.dumps({"type": "ping", "t": 1.0}))
                pong = json.loads((await ctrl_ws.receive()).data)
                assert pong["type"] == "pong"
                assert server.session_manager.config["invert"] is True

                # Dashboard updates tuning -> controller receives pushed config
                async with client.post(
                    f"{dash_base}/api/config",
                    json={"rangeDeg": 90, "deadzoneDeg": 3.5},
                ) as resp:
                    assert resp.status == 200
                    snap = await resp.json()
                    assert snap["config"]["rangeDeg"] == 90
                    assert snap["config"]["deadzoneDeg"] == 3.5

                pushed = json.loads((await ctrl_ws.receive()).data)
                assert pushed["type"] == "config"
                assert pushed["rangeDeg"] == 90
                assert pushed["deadzoneDeg"] == 3.5
    finally:
        await server.stop()


@pytest.mark.asyncio
async def test_failsafe_300ms_and_layout_sync(tmp_path: Path) -> None:
    backend = MockBackend()
    layout_file = tmp_path / "layout.json"
    server = ApexaServer(
        lan_port=0,
        dashboard_port=0,
        cert_dir=tmp_path / "certs",
        gamepad=VirtualGamepad(backend_factory=lambda: backend),
        layout_path=layout_file,
    )
    await server.start()
    try:
        lan_base = f"https://127.0.0.1:{server.lan_port}"
        ws_ctrl_url = f"wss://127.0.0.1:{server.lan_port}/ws/controller"
        dash_base = f"http://127.0.0.1:{server.dashboard_port}"

        async with ClientSession() as client:
            async with client.ws_connect(
                ws_ctrl_url,
                ssl=_insecure_client_ssl(),
                headers={"Origin": lan_base},
            ) as ctrl_ws:
                await ctrl_ws.send_str(
                    json.dumps(
                        {
                            "type": "hello",
                            "token": server.session_manager.token,
                            "deviceName": "FailsafePhone",
                            "protocol": PROTOCOL_VERSION,
                        }
                    )
                )
                welcome = json.loads((await ctrl_ws.receive()).data)
                assert welcome["layout"]["pedalMode"] == "rocker"

                # Send active throttle/steer/button packet, then go silent
                await ctrl_ws.send_bytes(
                    pack_state(
                        ControllerState(
                            seq=1,
                            steer=15000,
                            throttle=240,
                            brake=0,
                            buttons=int(ButtonMask.DRS),
                        )
                    )
                )
                await __import__("asyncio").sleep(0.05)
                assert backend.left_x == 15000
                assert backend.rt == 240
                assert XUSB_BUTTON_CODES["XUSB_GAMEPAD_A"] in backend.pressed

                # Watchdog must neutralize within ~350 ms without WS disconnect
                await __import__("asyncio").sleep(0.35)
                assert backend.left_x == 0
                assert backend.rt == 0
                assert backend.lt == 0
                assert backend.pressed == set()

                # Layout update from PC dashboard saves to disk and pushes to phone
                async with client.post(
                    f"{dash_base}/api/layout",
                    json={"preset": "split", "pedalMode": "split"},
                ) as resp:
                    assert resp.status == 200
                    snap = await resp.json()
                    assert snap["layout"]["pedalMode"] == "split"
                    assert snap["layout"]["items"]["gas_pedal"]["visible"] is True
                    assert snap["layout"]["items"]["rocker_pedal"]["visible"] is False

                assert layout_file.is_file()
                pushed_layout = json.loads((await ctrl_ws.receive()).data)
                assert pushed_layout["type"] == "layout"
                assert pushed_layout["layout"]["pedalMode"] == "split"
    finally:
        await server.stop()


@pytest.mark.asyncio
async def test_telemetry_snapshot_and_custom_origin_env(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("APEXA_ALLOWED_ORIGINS", "https://apexa.luvices.com")
    backend = MockBackend()
    server = ApexaServer(
        lan_port=0,
        dashboard_port=0,
        cert_dir=tmp_path / "certs",
        gamepad=VirtualGamepad(backend_factory=lambda: backend),
        layout_path=tmp_path / "layout.json",
    )
    await server.start()
    try:
        ws_ctrl_url = f"wss://127.0.0.1:{server.lan_port}/ws/controller"
        dash_base = f"http://127.0.0.1:{server.dashboard_port}"

        async with ClientSession() as client:
            async with client.ws_connect(
                ws_ctrl_url,
                ssl=_insecure_client_ssl(),
                headers={"Origin": "https://apexa.luvices.com"},
            ) as ctrl_ws:
                await ctrl_ws.send_str(
                    json.dumps(
                        {
                            "type": "hello",
                            "token": server.session_manager.token,
                            "deviceName": "HostedOriginPhone",
                            "protocol": PROTOCOL_VERSION,
                        }
                    )
                )
                welcome = json.loads((await ctrl_ws.receive()).data)
                assert welcome["type"] == "welcome"

                await ctrl_ws.send_bytes(pack_state(ControllerState(seq=1, steer=500)))
                await ctrl_ws.send_bytes(pack_state(ControllerState(seq=2, steer=1000)))
                await ctrl_ws.send_str(
                    json.dumps({"type": "ping", "t": 100.0, "rttMs": 14.5})
                )
                await ctrl_ws.receive()  # pong

                async with client.get(f"{dash_base}/api/state") as resp:
                    snap = await resp.json()
                    tel = snap["telemetry"]
                    assert tel["p50Ms"] == 14.5
                    assert tel["p95Ms"] == 14.5
                    assert tel["packetRateHz"] >= 2
                    assert len(tel["rttSamples"]) == 1
    finally:
        await server.stop()
