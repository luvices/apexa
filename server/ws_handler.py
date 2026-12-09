"""WebSocket session manager, token authentication, and message routing."""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
import json
import os
from pathlib import Path
import secrets
import socket
import time
from typing import Any
from urllib.parse import urlparse

from aiohttp import WSMsgType, web

from .gamepad import VirtualGamepad
from .net import NetworkInterface, detect_lan_interfaces, get_primary_lan_ip
from .protocol import (
    DEFAULT_CONFIG,
    PROTOCOL_VERSION,
    ControllerState,
    default_racing_layout,
    is_newer_seq,
    sanitize_config_patch,
    sanitize_layout,
    unpack_state,
)
from .qr import generate_qr_svg
from .telemetry import TelemetryTracker

HELLO_TIMEOUT_SECONDS = 5.0
FAILSAFE_TIMEOUT_SECONDS = 0.300
WATCHDOG_INTERVAL_SECONDS = 0.050
DEFAULT_LAYOUT_PATH = Path(__file__).resolve().parent.parent / ".apexa" / "layout.json"


@dataclass(slots=True)
class ControllerSession:
    """Active connected phone controller session."""

    controller_id: int
    ws: web.WebSocketResponse
    device_name: str
    connected_at: float
    last_packet_at: float
    last_seq: int | None = None
    rtt_ms: float | None = None
    state: ControllerState = field(default_factory=ControllerState)
    failsafe_triggered: bool = False
    close_signal: asyncio.Event = field(default_factory=asyncio.Event)
    close_info: tuple[int, bytes] | None = None

    def request_close(self, code: int, message: bytes) -> None:
        """Signal this session's own loop to close the WebSocket cleanly."""
        if self.close_info is None:
            self.close_info = (code, message)
        self.close_signal.set()


class SessionManager:
    """Manages controller pairing tokens, active sessions, and dashboard feeds."""

    def __init__(
        self,
        interfaces: list[NetworkInterface] | None = None,
        lan_port: int = 8443,
        max_controllers: int = 1,
        gamepad: VirtualGamepad | None = None,
        layout_path: Path | None = None,
    ) -> None:
        self.interfaces: list[NetworkInterface] = (
            interfaces if interfaces is not None else detect_lan_interfaces()
        )
        self.selected_ip: str = get_primary_lan_ip(self.interfaces)
        self.lan_port: int = lan_port
        self.max_controllers: int = max_controllers
        self.gamepad: VirtualGamepad = (
            gamepad if gamepad is not None else VirtualGamepad()
        )
        self.layout_path: Path = layout_path or DEFAULT_LAYOUT_PATH
        self.token: str = self._new_token()
        self.config: dict[str, Any] = dict(DEFAULT_CONFIG)
        self.layout: dict[str, Any] = self._load_layout()
        self.active_sessions: dict[int, ControllerSession] = {}
        self.dashboards: set[web.WebSocketResponse] = set()
        self.telemetry = TelemetryTracker()
        self._allowed_hosts: set[str] = self._compute_allowed_hosts()
        self._last_input_broadcast: float = 0.0
        self._last_broadcast_buttons: int = 0

    def _load_layout(self) -> dict[str, Any]:
        if self.layout_path.is_file():
            try:
                raw = json.loads(self.layout_path.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    return sanitize_layout(raw)
            except Exception:
                pass
        return default_racing_layout()

    def _save_layout(self) -> None:
        try:
            self.layout_path.parent.mkdir(parents=True, exist_ok=True)
            self.layout_path.write_text(
                json.dumps(self.layout, indent=2), encoding="utf-8"
            )
        except OSError:
            pass

    @staticmethod
    def _new_token() -> str:
        return secrets.token_urlsafe(16)

    def _compute_allowed_hosts(self) -> set[str]:
        hosts = {"localhost", "127.0.0.1", self.selected_ip}
        hosts.update(iface.ip for iface in self.interfaces)
        return hosts

    @staticmethod
    def _parse_extra_origins() -> set[str]:
        raw = os.environ.get("APEXA_ALLOWED_ORIGINS", "")
        return {o.strip().rstrip("/") for o in raw.split(",") if o.strip()}

    def refresh_interfaces(self) -> None:
        """Refresh detected LAN interfaces and keep selected IP valid."""
        self.interfaces = detect_lan_interfaces()
        available_ips = {iface.ip for iface in self.interfaces}
        if self.selected_ip not in available_ips:
            self.selected_ip = get_primary_lan_ip(self.interfaces)
        self._allowed_hosts = self._compute_allowed_hosts()

    def set_lan_port(self, port: int) -> None:
        self.lan_port = port

    def is_valid_origin(self, origin: str | None) -> bool:
        """Verify that the WebSocket Origin matches an allowed local/LAN HTTPS origin."""
        if not origin:
            return False
        normalized = origin.strip().rstrip("/")
        if normalized in self._parse_extra_origins():
            return True
        parsed = urlparse(origin)
        if parsed.scheme != "https":
            return False
        if not parsed.hostname or parsed.hostname not in self._allowed_hosts:
            return False
        origin_port = parsed.port if parsed.port is not None else 443
        return origin_port == self.lan_port

    def get_connect_url(self) -> str:
        return f"https://{self.selected_ip}:{self.lan_port}/c?t={self.token}"

    def get_dashboard_snapshot(self) -> dict[str, Any]:
        """Build state snapshot for the local PC dashboard."""
        connect_url = self.get_connect_url()
        primary_session = self.active_sessions.get(1)
        if primary_session is not None:
            controller_info: dict[str, Any] = {
                "connected": True,
                "controllerId": primary_session.controller_id,
                "deviceName": primary_session.device_name,
                "rttMs": primary_session.rtt_ms,
                "lastSeq": primary_session.last_seq,
            }
            input_preview = {
                "steer": primary_session.state.steer,
                "throttle": primary_session.state.throttle,
                "brake": primary_session.state.brake,
                "buttons": primary_session.state.buttons,
            }
        else:
            controller_info = {
                "connected": False,
                "controllerId": None,
                "deviceName": None,
                "rttMs": None,
                "lastSeq": None,
            }
            input_preview = {
                "steer": 0,
                "throttle": 0,
                "brake": 0,
                "buttons": 0,
            }

        return {
            "type": "snapshot",
            "serverStatus": "ok",
            "lanPort": self.lan_port,
            "selectedIp": self.selected_ip,
            "interfaces": [iface.to_dict() for iface in self.interfaces],
            "connectUrl": connect_url,
            "qrSvg": generate_qr_svg(connect_url),
            "controller": controller_info,
            "vigem": self.gamepad.to_status_dict(),
            "inputPreview": input_preview,
            "telemetry": self.telemetry.snapshot(),
            "config": dict(self.config),
            "layout": self.layout,
        }

    async def _maybe_broadcast_input(self, state: ControllerState) -> None:
        """Throttle live input preview updates to dashboard (~30 Hz, immediate on button edge)."""
        if not self.dashboards:
            return
        now = time.monotonic()
        buttons_changed = state.buttons != self._last_broadcast_buttons
        if not buttons_changed and (now - self._last_input_broadcast) < 0.033:
            return
        self._last_input_broadcast = now
        self._last_broadcast_buttons = state.buttons
        await self.broadcast_dashboard()

    async def broadcast_dashboard(self) -> None:
        """Push current snapshot to all connected local dashboard tabs."""
        if not self.dashboards:
            return
        payload = json.dumps(self.get_dashboard_snapshot())
        dead: list[web.WebSocketResponse] = []
        for dash_ws in list(self.dashboards):
            if dash_ws.closed:
                dead.append(dash_ws)
                continue
            try:
                await dash_ws.send_str(payload)
            except Exception:
                dead.append(dash_ws)
        for dash_ws in dead:
            self.dashboards.discard(dash_ws)

    async def set_selected_ip(self, ip: str) -> bool:
        """Select an active LAN IP for the QR pairing URL."""
        self.refresh_interfaces()
        valid_ips = {iface.ip for iface in self.interfaces}
        if ip not in valid_ips and ip != "127.0.0.1":
            return False
        self.selected_ip = ip
        self._allowed_hosts = self._compute_allowed_hosts()
        await self.broadcast_dashboard()
        return True

    async def regenerate_token(self) -> str:
        """Rotate pairing token and disconnect any existing controller session."""
        self.token = self._new_token()
        for cid, session in list(self.active_sessions.items()):
            self.active_sessions.pop(cid, None)
            session.request_close(4003, b"token_rotated")
        self.gamepad.reset_neutral()
        self.telemetry.reset()
        await self.broadcast_dashboard()
        return self.token

    async def update_config(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Validate, store, and push config changes to active controller and dashboards."""
        patch = sanitize_config_patch(payload)
        if patch:
            self.config.update(patch)
            msg = json.dumps({"type": "config", **self.config})
            for session in list(self.active_sessions.values()):
                if not session.ws.closed:
                    try:
                        await session.ws.send_str(msg)
                    except Exception:
                        pass
            await self.broadcast_dashboard()
        return dict(self.config)

    async def update_layout(self, payload: dict[str, Any]) -> dict[str, Any]:
        """Validate, persist, and push controller layout updates to phone and dashboards."""
        self.layout = sanitize_layout(payload)
        self._save_layout()
        msg = json.dumps({"type": "layout", "layout": self.layout})
        for session in list(self.active_sessions.values()):
            if not session.ws.closed:
                try:
                    await session.ws.send_str(msg)
                except Exception:
                    pass
        await self.broadcast_dashboard()
        return self.layout

    async def check_failsafe_once(self, now: float | None = None) -> bool:
        """Reset virtual gamepad to neutral if active session timed out (>= 300ms)."""
        ts = time.monotonic() if now is None else now
        triggered = False
        for session in list(self.active_sessions.values()):
            elapsed = ts - session.last_packet_at
            is_non_neutral = (
                session.state.steer != 0
                or session.state.throttle != 0
                or session.state.brake != 0
                or session.state.buttons != 0
            )
            if elapsed >= FAILSAFE_TIMEOUT_SECONDS and not session.failsafe_triggered:
                if is_non_neutral:
                    session.state = ControllerState(seq=session.state.seq)
                    self.gamepad.reset_neutral()
                    triggered = True
                session.failsafe_triggered = True
        if triggered:
            await self.broadcast_dashboard()
        return triggered

    async def run_failsafe_watchdog(self) -> None:
        """Periodic 50 ms watchdog loop enforcing the 300 ms fail-safe."""
        while True:
            await asyncio.sleep(WATCHDOG_INTERVAL_SECONDS)
            await self.check_failsafe_once()

    async def close_all(self) -> None:
        """Close all controller and dashboard WebSockets cleanly."""
        for cid, session in list(self.active_sessions.items()):
            self.active_sessions.pop(cid, None)
            session.request_close(1001, b"server_shutdown")
        self.gamepad.close()
        for dash_ws in list(self.dashboards):
            self.dashboards.discard(dash_ws)
            if not dash_ws.closed:
                await dash_ws.close(code=1001, message=b"server_shutdown")

    @staticmethod
    def _enable_tcp_nodelay(request: web.Request) -> None:
        transport = request.transport
        if transport is None:
            return
        sock = transport.get_extra_info("socket")
        if sock is not None:
            try:
                sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            except OSError:
                pass

    async def handle_controller_ws(self, request: web.Request) -> web.WebSocketResponse:
        """Handle WSS controller connection, token auth, ping/pong, and binary state."""
        origin = request.headers.get("Origin")
        if not self.is_valid_origin(origin):
            raise web.HTTPForbidden(text="Invalid origin")

        self._enable_tcp_nodelay(request)
        ws = web.WebSocketResponse(compress=0, heartbeat=None, autoping=False)
        await ws.prepare(request)

        controller_id = 1
        session: ControllerSession | None = None

        try:
            try:
                hello_msg = await asyncio.wait_for(
                    ws.receive(), timeout=HELLO_TIMEOUT_SECONDS
                )
            except asyncio.TimeoutError:
                await ws.send_str(
                    json.dumps(
                        {
                            "type": "error",
                            "code": "hello_timeout",
                            "message": "Handshake timeout",
                        }
                    )
                )
                await ws.close(code=4000, message=b"hello_timeout")
                return ws

            if hello_msg.type != WSMsgType.TEXT:
                await ws.close(code=4000, message=b"expected_hello")
                return ws

            try:
                hello = json.loads(hello_msg.data)
            except json.JSONDecodeError:
                await ws.close(code=4000, message=b"invalid_json")
                return ws

            if (
                not isinstance(hello, dict)
                or hello.get("type") != "hello"
                or hello.get("protocol") != PROTOCOL_VERSION
            ):
                await ws.send_str(
                    json.dumps(
                        {
                            "type": "error",
                            "code": "bad_protocol",
                            "message": "Unsupported protocol version",
                        }
                    )
                )
                await ws.close(code=4000, message=b"bad_protocol")
                return ws

            token = str(hello.get("token", ""))
            if not token or not secrets.compare_digest(token, self.token):
                await ws.send_str(
                    json.dumps(
                        {
                            "type": "error",
                            "code": "bad_token",
                            "message": "Invalid or expired pairing token",
                        }
                    )
                )
                await ws.close(code=4001, message=b"bad_token")
                return ws

            device_name = str(hello.get("deviceName") or "Mobile Controller")[:64]

            # Replace any existing session on this controller slot
            previous = self.active_sessions.pop(controller_id, None)
            if previous is not None:
                previous.request_close(4002, b"replaced")
            self.gamepad.reset_neutral()
            self.telemetry.reset()

            now = time.monotonic()
            session = ControllerSession(
                controller_id=controller_id,
                ws=ws,
                device_name=device_name,
                connected_at=now,
                last_packet_at=now,
            )
            self.active_sessions[controller_id] = session

            await ws.send_str(
                json.dumps(
                    {
                        "type": "welcome",
                        "controllerId": controller_id,
                        "serverTime": int(time.time() * 1000),
                        "config": dict(self.config),
                        "layout": self.layout,
                    }
                )
            )
            await self.broadcast_dashboard()

            close_task = asyncio.create_task(session.close_signal.wait())
            try:
                while not ws.closed:
                    recv_task = asyncio.create_task(ws.receive())
                    done, _ = await asyncio.wait(
                        {recv_task, close_task},
                        return_when=asyncio.FIRST_COMPLETED,
                    )
                    if close_task in done:
                        recv_task.cancel()
                        try:
                            await recv_task
                        except asyncio.CancelledError:
                            pass
                        code, reason = session.close_info or (1000, b"")
                        if not ws.closed:
                            await ws.close(code=code, message=reason)
                        break

                    msg = recv_task.result()
                    if msg.type in (WSMsgType.CLOSE, WSMsgType.CLOSING, WSMsgType.CLOSED):
                        break
                    if msg.type == WSMsgType.BINARY:
                        try:
                            state = unpack_state(msg.data)
                        except ValueError:
                            continue
                        if not is_newer_seq(state.seq, session.last_seq):
                            continue
                        now_pkt = time.monotonic()
                        session.last_seq = state.seq
                        session.last_packet_at = now_pkt
                        session.failsafe_triggered = False
                        session.state = state
                        self.telemetry.record_packet(now_pkt)
                        self.gamepad.apply_state(state)
                        await self._maybe_broadcast_input(state)
                    elif msg.type == WSMsgType.TEXT:
                        try:
                            data = json.loads(msg.data)
                        except json.JSONDecodeError:
                            continue
                        if not isinstance(data, dict):
                            continue
                        msg_type = data.get("type")
                        if msg_type == "ping":
                            await ws.send_str(
                                json.dumps({"type": "pong", "t": data.get("t")})
                            )
                            rtt_val = data.get("rttMs")
                            if isinstance(rtt_val, (int, float)) and rtt_val >= 0:
                                session.rtt_ms = round(float(rtt_val), 2)
                                self.telemetry.record_rtt(session.rtt_ms)
                                await self.broadcast_dashboard()
                        elif msg_type == "config":
                            patch = sanitize_config_patch(data)
                            if patch:
                                self.config.update(patch)
                                await self.broadcast_dashboard()
                    elif msg.type == WSMsgType.ERROR:
                        break
            finally:
                if not close_task.done():
                    close_task.cancel()
                    try:
                        await close_task
                    except asyncio.CancelledError:
                        pass
        finally:
            if (
                session is not None
                and self.active_sessions.get(controller_id) is session
            ):
                self.active_sessions.pop(controller_id, None)
                self.gamepad.reset_neutral()
                self.telemetry.reset()
                await self.broadcast_dashboard()

        return ws

    async def handle_dashboard_ws(self, request: web.Request) -> web.WebSocketResponse:
        """Handle local dashboard WebSocket for live status and QR updates."""
        ws = web.WebSocketResponse(compress=0)
        await ws.prepare(request)
        self.dashboards.add(ws)
        try:
            await ws.send_str(json.dumps(self.get_dashboard_snapshot()))
            async for msg in ws:
                if msg.type == WSMsgType.ERROR:
                    break
        finally:
            self.dashboards.discard(ws)
        return ws
