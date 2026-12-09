"""Unit tests for VirtualGamepad, mapping.json, and diff-only ViGEm updates."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path

from server.gamepad import VirtualGamepad, XUSB_BUTTON_CODES, load_mapping
from server.protocol import ButtonMask, ControllerState


@dataclass
class MockBackend:
    """In-memory fake VX360Gamepad recording calls."""

    left_x: int = 0
    left_y: int = 0
    right_x: int = 0
    right_y: int = 0
    lt: int = 0
    rt: int = 0
    pressed: set[int] = field(default_factory=set)
    update_calls: int = 0
    reset_calls: int = 0

    def left_joystick(self, x_value: int, y_value: int) -> None:
        self.left_x = x_value
        self.left_y = y_value

    def right_joystick(self, x_value: int, y_value: int) -> None:
        self.right_x = x_value
        self.right_y = y_value

    def left_trigger(self, value: int) -> None:
        self.lt = value

    def right_trigger(self, value: int) -> None:
        self.rt = value

    def press_button(self, button: int) -> None:
        self.pressed.add(button)

    def release_button(self, button: int) -> None:
        self.pressed.discard(button)

    def reset(self) -> None:
        self.left_x = 0
        self.left_y = 0
        self.right_x = 0
        self.right_y = 0
        self.lt = 0
        self.rt = 0
        self.pressed.clear()
        self.reset_calls += 1

    def update(self) -> None:
        self.update_calls += 1


def test_mapping_json_matches_prd_spec() -> None:
    mapping = load_mapping()
    assert mapping.steer_axis == "LEFT_STICK_X"
    assert mapping.throttle_axis == "RIGHT_TRIGGER"
    assert mapping.brake_axis == "LEFT_TRIGGER"

    binding_map = dict(mapping.button_bindings)
    assert binding_map[int(ButtonMask.SHIFT_UP)] == XUSB_BUTTON_CODES["XUSB_GAMEPAD_RIGHT_SHOULDER"]
    assert binding_map[int(ButtonMask.SHIFT_DOWN)] == XUSB_BUTTON_CODES["XUSB_GAMEPAD_LEFT_SHOULDER"]
    assert binding_map[int(ButtonMask.DRS)] == XUSB_BUTTON_CODES["XUSB_GAMEPAD_A"]
    assert binding_map[int(ButtonMask.LOOK_BACK)] == XUSB_BUTTON_CODES["XUSB_GAMEPAD_RIGHT_THUMB"]
    assert binding_map[int(ButtonMask.PIT_PAUSE)] == XUSB_BUTTON_CODES["XUSB_GAMEPAD_START"]
    assert binding_map[int(ButtonMask.MENU)] == XUSB_BUTTON_CODES["XUSB_GAMEPAD_BACK"]
    assert binding_map[int(ButtonMask.BTN_1)] == XUSB_BUTTON_CODES["XUSB_GAMEPAD_X"]
    assert binding_map[int(ButtonMask.BTN_2)] == XUSB_BUTTON_CODES["XUSB_GAMEPAD_Y"]


def test_apply_state_diff_only_and_reset_neutral() -> None:
    backend = MockBackend()
    gamepad = VirtualGamepad(backend_factory=lambda: backend)
    assert gamepad.available is True
    assert gamepad.status == "ok"
    assert backend.update_calls == 1  # initial reset_neutral

    s1 = ControllerState(
        seq=1,
        steer=-16384,
        throttle=200,
        brake=45,
        buttons=int(ButtonMask.SHIFT_UP | ButtonMask.DRS),
    )
    assert gamepad.apply_state(s1) is True
    assert backend.update_calls == 2
    assert backend.left_x == -16384
    assert backend.rt == 200
    assert backend.lt == 45
    assert backend.pressed == {
        XUSB_BUTTON_CODES["XUSB_GAMEPAD_RIGHT_SHOULDER"],
        XUSB_BUTTON_CODES["XUSB_GAMEPAD_A"],
    }

    # Identical state (even with higher seq) must not call update() again
    s2_same = ControllerState(
        seq=2,
        steer=-16384,
        throttle=200,
        brake=45,
        buttons=int(ButtonMask.SHIFT_UP | ButtonMask.DRS),
    )
    assert gamepad.apply_state(s2_same) is False
    assert backend.update_calls == 2

    # Release button triggers update
    s3 = ControllerState(seq=3, steer=-16384, throttle=200, brake=45, buttons=0)
    assert gamepad.apply_state(s3) is True
    assert backend.update_calls == 3
    assert backend.pressed == set()

    # Reset neutral restores zeroed axes/triggers and updates once
    gamepad.reset_neutral()
    assert backend.left_x == 0
    assert backend.rt == 0
    assert backend.lt == 0
    assert backend.update_calls == 4

    # Calling reset_neutral again when already neutral is a no-op
    gamepad.reset_neutral()
    assert backend.update_calls == 4


def test_missing_vigem_driver_handled_gracefully(tmp_path: Path) -> None:
    def failing_factory() -> MockBackend:
        raise RuntimeError("Error: VIGEM_ERROR_BUS_NOT_FOUND")

    gamepad = VirtualGamepad(backend_factory=failing_factory)
    assert gamepad.available is False
    assert gamepad.status == "missing_driver"
    assert gamepad.error_message is not None
    # Applying state when driver is unavailable must not raise
    assert gamepad.apply_state(ControllerState(seq=1, steer=5000, throttle=100)) is False
