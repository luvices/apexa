"""Unit tests for binary wire protocol and sequence ordering."""

import pytest

from server.protocol import (
    ButtonMask,
    ControllerState,
    STATE_PACKET_SIZE,
    is_newer_seq,
    pack_state,
    unpack_state,
)


def test_pack_unpack_roundtrip_extremes() -> None:
    cases = [
        ControllerState(seq=0, steer=0, throttle=0, brake=0, buttons=0),
        ControllerState(
            seq=1,
            steer=-32768,
            throttle=255,
            brake=0,
            buttons=int(ButtonMask.SHIFT_UP | ButtonMask.DRS),
        ),
        ControllerState(
            seq=0xFFFFFFFF,
            steer=32767,
            throttle=128,
            brake=255,
            buttons=0xFFFF,
        ),
    ]
    for state in cases:
        raw = pack_state(state)
        assert len(raw) == STATE_PACKET_SIZE == 10
        decoded = unpack_state(raw)
        assert decoded == state


def test_unpack_rejects_invalid_length() -> None:
    with pytest.raises(ValueError):
        unpack_state(b"\x00" * 9)
    with pytest.raises(ValueError):
        unpack_state(b"\x00" * 11)


def test_is_newer_seq_monotonic_duplicate_stale_and_wrap() -> None:
    assert is_newer_seq(0, None) is True
    assert is_newer_seq(1, 0) is True
    assert is_newer_seq(1, 1) is False
    assert is_newer_seq(0, 1) is False
    assert is_newer_seq(50, 100) is False

    # uint32 wrap-around: 0xFFFFFFFF -> 0 -> 1
    assert is_newer_seq(0, 0xFFFFFFFF) is True
    assert is_newer_seq(5, 0xFFFFFFFD) is True
    # Older packet from just before wrap should be dropped once at 5
    assert is_newer_seq(0xFFFFFFFE, 5) is False
