"""Shared wire protocol definitions for Apexa controller and server."""

from __future__ import annotations

from dataclasses import dataclass
from enum import IntFlag
import struct
from typing import Any

PROTOCOL_VERSION = 1

# Little-endian binary state packet:
# [uint32 seq][int16 steer][uint8 throttle][uint8 brake][uint16 buttons]
STATE_STRUCT = struct.Struct("<IhBBH")
STATE_PACKET_SIZE = STATE_STRUCT.size


class ButtonMask(IntFlag):
    """Bitmask flags matching web/shared/protocol.ts."""

    NONE = 0
    SHIFT_UP = 1 << 0
    SHIFT_DOWN = 1 << 1
    DRS = 1 << 2
    LOOK_BACK = 1 << 3
    PIT_PAUSE = 1 << 4
    MENU = 1 << 5
    BTN_1 = 1 << 6
    BTN_2 = 1 << 7


DEFAULT_CONFIG: dict[str, Any] = {
    "rangeDeg": 60,
    "deadzoneDeg": 2.0,
    "curve": 0,
    "minCutoff": 1.2,
    "beta": 0.02,
    "invert": False,
    "predictionMs": 0,
}


@dataclass(slots=True)
class ControllerState:
    """Decoded controller input state."""

    seq: int = 0
    steer: int = 0
    throttle: int = 0
    brake: int = 0
    buttons: int = 0


def pack_state(state: ControllerState) -> bytes:
    """Pack a ControllerState into a 10-byte binary frame."""
    return STATE_STRUCT.pack(
        state.seq & 0xFFFFFFFF,
        max(-32768, min(32767, int(state.steer))),
        max(0, min(255, int(state.throttle))),
        max(0, min(255, int(state.brake))),
        state.buttons & 0xFFFF,
    )


def unpack_state(data: bytes) -> ControllerState:
    """Unpack a 10-byte binary frame into ControllerState."""
    if len(data) != STATE_PACKET_SIZE:
        raise ValueError(
            f"Expected {STATE_PACKET_SIZE}-byte state packet, got {len(data)} bytes"
        )
    seq, steer, throttle, brake, buttons = STATE_STRUCT.unpack(data)
    return ControllerState(
        seq=seq,
        steer=steer,
        throttle=throttle,
        brake=brake,
        buttons=buttons,
    )


def is_newer_seq(seq: int, last_seq: int | None) -> bool:
    """Return True if seq is strictly newer than last_seq (uint32 wrap-safe)."""
    if last_seq is None:
        return True
    diff = (seq - last_seq) & 0xFFFFFFFF
    return 0 < diff < 0x80000000


def sanitize_config_patch(payload: dict[str, Any]) -> dict[str, Any]:
    """Validate and clamp a partial config dictionary."""
    patch: dict[str, Any] = {}
    if "rangeDeg" in payload:
        patch["rangeDeg"] = max(30, min(120, int(payload["rangeDeg"])))
    if "deadzoneDeg" in payload:
        patch["deadzoneDeg"] = max(0.0, min(8.0, float(payload["deadzoneDeg"])))
    if "curve" in payload:
        patch["curve"] = max(-50, min(50, int(payload["curve"])))
    if "minCutoff" in payload:
        patch["minCutoff"] = max(0.1, min(10.0, float(payload["minCutoff"])))
    if "beta" in payload:
        patch["beta"] = max(0.0, min(1.0, float(payload["beta"])))
    if "invert" in payload:
        patch["invert"] = bool(payload["invert"])
    if "predictionMs" in payload:
        patch["predictionMs"] = max(0, min(20, int(payload["predictionMs"])))
    return patch


LAYOUT_ITEM_IDS = (
    "wheel_hud",
    "rocker_pedal",
    "brake_pedal",
    "gas_pedal",
    "shift_up",
    "shift_down",
    "drs",
    "look_back",
    "pit_pause",
    "menu",
    "btn_1",
    "btn_2",
)


def default_racing_layout() -> dict[str, Any]:
    """Default horizontal cockpit layout with Gas-up/Brake-down rocker on the right."""
    return {
        "preset": "rocker",
        "pedalMode": "rocker",
        "items": {
            "wheel_hud": {"x": 36, "y": 20, "w": 28, "h": 52, "visible": True},
            "rocker_pedal": {"x": 74, "y": 18, "w": 23, "h": 74, "visible": True},
            "brake_pedal": {"x": 3, "y": 18, "w": 17, "h": 74, "visible": False},
            "gas_pedal": {"x": 80, "y": 18, "w": 17, "h": 74, "visible": False},
            "shift_up": {"x": 3, "y": 34, "w": 12, "h": 26, "visible": True},
            "shift_down": {"x": 3, "y": 64, "w": 12, "h": 26, "visible": True},
            "drs": {"x": 17, "y": 18, "w": 12, "h": 24, "visible": True},
            "look_back": {"x": 17, "y": 50, "w": 12, "h": 24, "visible": True},
            "pit_pause": {"x": 32, "y": 4, "w": 11, "h": 14, "visible": True},
            "menu": {"x": 57, "y": 4, "w": 11, "h": 14, "visible": True},
            "btn_1": {"x": 32, "y": 78, "w": 11, "h": 16, "visible": True},
            "btn_2": {"x": 57, "y": 78, "w": 11, "h": 16, "visible": True},
        },
    }


def split_pedal_layout() -> dict[str, Any]:
    """Split vertical pedals layout (Brake left, Gas right)."""
    return {
        "preset": "split",
        "pedalMode": "split",
        "items": {
            "wheel_hud": {"x": 36, "y": 22, "w": 28, "h": 50, "visible": True},
            "rocker_pedal": {"x": 74, "y": 18, "w": 23, "h": 74, "visible": False},
            "brake_pedal": {"x": 3, "y": 18, "w": 16, "h": 74, "visible": True},
            "gas_pedal": {"x": 81, "y": 18, "w": 16, "h": 74, "visible": True},
            "shift_up": {"x": 66, "y": 24, "w": 12, "h": 26, "visible": True},
            "shift_down": {"x": 22, "y": 24, "w": 12, "h": 26, "visible": True},
            "drs": {"x": 66, "y": 56, "w": 12, "h": 24, "visible": True},
            "look_back": {"x": 22, "y": 56, "w": 12, "h": 24, "visible": True},
            "pit_pause": {"x": 32, "y": 4, "w": 11, "h": 14, "visible": True},
            "menu": {"x": 57, "y": 4, "w": 11, "h": 14, "visible": True},
            "btn_1": {"x": 34, "y": 78, "w": 12, "h": 16, "visible": True},
            "btn_2": {"x": 54, "y": 78, "w": 12, "h": 16, "visible": True},
        },
    }


def sanitize_layout(payload: dict[str, Any]) -> dict[str, Any]:
    """Validate and clamp a layout payload against safe bounds (0..100%)."""
    preset = str(payload.get("preset", "rocker"))
    base = split_pedal_layout() if preset == "split" else default_racing_layout()

    pedal_mode = str(payload.get("pedalMode", base["pedalMode"]))
    if pedal_mode not in ("rocker", "split"):
        pedal_mode = str(base["pedalMode"])

    raw_items = payload.get("items")
    if isinstance(raw_items, dict):
        for item_id in LAYOUT_ITEM_IDS:
            incoming = raw_items.get(item_id)
            if not isinstance(incoming, dict):
                continue
            target = base["items"][item_id]
            w = max(8, min(40, int(round(float(incoming.get("w", target["w"]))))))
            h = max(12, min(88, int(round(float(incoming.get("h", target["h"]))))))
            x = max(0, min(100 - w, int(round(float(incoming.get("x", target["x"]))))))
            y = max(0, min(100 - h, int(round(float(incoming.get("y", target["y"]))))))
            visible = bool(incoming.get("visible", target["visible"]))
            base["items"][item_id] = {
                "x": x,
                "y": y,
                "w": w,
                "h": h,
                "visible": visible,
            }

    # Ensure active pedal control matches pedalMode
    if pedal_mode == "rocker":
        base["items"]["rocker_pedal"]["visible"] = True
        base["items"]["brake_pedal"]["visible"] = False
        base["items"]["gas_pedal"]["visible"] = False
    else:
        base["items"]["rocker_pedal"]["visible"] = False
        base["items"]["brake_pedal"]["visible"] = True
        base["items"]["gas_pedal"]["visible"] = True

    base["preset"] = preset if preset in ("rocker", "split", "custom") else "custom"
    base["pedalMode"] = pedal_mode
    return base
