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
