"""Virtual Xbox 360 gamepad wrapper with mapping.json and diff-only ViGEm updates."""

from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
import platform
import subprocess
from typing import Any, Callable, Protocol

from .protocol import ButtonMask, ControllerState

DEFAULT_MAPPING_PATH = Path(__file__).resolve().parent / "config" / "mapping.json"

XUSB_BUTTON_CODES: dict[str, int] = {
    "XUSB_GAMEPAD_DPAD_UP": 0x0001,
    "XUSB_GAMEPAD_DPAD_DOWN": 0x0002,
    "XUSB_GAMEPAD_DPAD_LEFT": 0x0004,
    "XUSB_GAMEPAD_DPAD_RIGHT": 0x0008,
    "XUSB_GAMEPAD_START": 0x0010,
    "XUSB_GAMEPAD_BACK": 0x0020,
    "XUSB_GAMEPAD_LEFT_THUMB": 0x0040,
    "XUSB_GAMEPAD_RIGHT_THUMB": 0x0080,
    "XUSB_GAMEPAD_LEFT_SHOULDER": 0x0100,
    "XUSB_GAMEPAD_RIGHT_SHOULDER": 0x0200,
    "XUSB_GAMEPAD_GUIDE": 0x0400,
    "XUSB_GAMEPAD_A": 0x1000,
    "XUSB_GAMEPAD_B": 0x2000,
    "XUSB_GAMEPAD_X": 0x4000,
    "XUSB_GAMEPAD_Y": 0x8000,
}

BUTTON_MASK_BY_NAME: dict[str, ButtonMask] = {
    "SHIFT_UP": ButtonMask.SHIFT_UP,
    "SHIFT_DOWN": ButtonMask.SHIFT_DOWN,
    "DRS": ButtonMask.DRS,
    "LOOK_BACK": ButtonMask.LOOK_BACK,
    "PIT_PAUSE": ButtonMask.PIT_PAUSE,
    "MENU": ButtonMask.MENU,
    "BTN_1": ButtonMask.BTN_1,
    "BTN_2": ButtonMask.BTN_2,
}


class GamepadBackend(Protocol):
    """Minimal interface compatible with vgamepad.VX360Gamepad."""

    def left_joystick(self, x_value: int, y_value: int) -> None: ...
    def right_joystick(self, x_value: int, y_value: int) -> None: ...
    def left_trigger(self, value: int) -> None: ...
    def right_trigger(self, value: int) -> None: ...
    def press_button(self, button: int) -> None: ...
    def release_button(self, button: int) -> None: ...
    def reset(self) -> None: ...
    def update(self) -> None: ...


@dataclass(frozen=True, slots=True)
class GamepadMapping:
    """Loaded mapping from protocol inputs to Xbox 360 controls."""

    steer_axis: str
    throttle_axis: str
    brake_axis: str
    button_bindings: list[tuple[int, int]]  # (protocol_bitmask, xusb_button_code)


def load_mapping(path: Path | None = None) -> GamepadMapping:
    """Load and validate server/config/mapping.json."""
    target = path or DEFAULT_MAPPING_PATH
    raw: dict[str, Any] = json.loads(target.read_text(encoding="utf-8"))

    axes = raw.get("axes", {})
    buttons_cfg = raw.get("buttons", {})

    bindings: list[tuple[int, int]] = []
    for key, xusb_name in buttons_cfg.items():
        if key not in BUTTON_MASK_BY_NAME:
            raise ValueError(f"Unknown protocol button name in mapping: {key}")
        if xusb_name not in XUSB_BUTTON_CODES:
            raise ValueError(f"Unknown Xbox button name in mapping: {xusb_name}")
        bindings.append((int(BUTTON_MASK_BY_NAME[key]), XUSB_BUTTON_CODES[xusb_name]))

    return GamepadMapping(
        steer_axis=str(axes.get("steer", "LEFT_STICK_X")),
        throttle_axis=str(axes.get("throttle", "RIGHT_TRIGGER")),
        brake_axis=str(axes.get("brake", "LEFT_TRIGGER")),
        button_bindings=bindings,
    )


class VirtualGamepad:
    """Wraps VX360Gamepad with diff-only updates and graceful ViGEmBus detection."""

    def __init__(
        self,
        mapping_path: Path | None = None,
        backend_factory: Callable[[], GamepadBackend] | None = None,
    ) -> None:
        self.mapping = load_mapping(mapping_path)
        self._backend: GamepadBackend | None = None
        self.available: bool = False
        self.status: str = "missing_driver"
        self.error_message: str | None = None
        self._last_applied: tuple[int, int, int, int] | None = None

        self._init_backend(backend_factory)

    def _init_backend(
        self, backend_factory: Callable[[], GamepadBackend] | None
    ) -> None:
        try:
            if backend_factory is not None:
                self._backend = backend_factory()
            else:
                import vgamepad as vg  # type: ignore[import-untyped]

                self._backend = vg.VX360Gamepad()
            self.available = True
            self.status = "ok"
            self.error_message = None
            self.reset_neutral()
        except ImportError as exc:
            self._backend = None
            self.available = False
            self.status = "error"
            self.error_message = f"vgamepad library unavailable: {exc}"
        except Exception as exc:
            self._backend = None
            self.available = False
            msg = str(exc)
            if "vigem" in msg.lower() or "bus" in msg.lower() or "not found" in msg.lower():
                self.status = "missing_driver"
                self.error_message = self._diagnose_vigem_error()
            else:
                self.status = "error"
                self.error_message = f"Failed to initialize virtual gamepad: {msg}"

    @staticmethod
    def _diagnose_vigem_error() -> str:
        if platform.system() == "Windows":
            try:
                proc = subprocess.run(
                    ["sc", "qc", "ViGEmBus"],
                    capture_output=True,
                    text=True,
                    timeout=2,
                    check=False,
                )
                if proc.returncode == 0 and "DISABLED" in proc.stdout.upper():
                    return (
                        "ViGEmBus is installed but disabled. Enable the Nefarius Virtual "
                        "Gamepad Emulation Bus in Device Manager, then restart Apexa."
                    )
            except OSError:
                pass
        return "ViGEmBus driver not detected. Install ViGEmBus and restart Apexa."

    def _apply_axis(self, axis_name: str, signed_val: int, unsigned_val: int) -> None:
        assert self._backend is not None
        if axis_name == "LEFT_STICK_X":
            self._backend.left_joystick(x_value=signed_val, y_value=0)
        elif axis_name == "RIGHT_STICK_X":
            self._backend.right_joystick(x_value=signed_val, y_value=0)
        elif axis_name == "RIGHT_TRIGGER":
            self._backend.right_trigger(value=unsigned_val)
        elif axis_name == "LEFT_TRIGGER":
            self._backend.left_trigger(value=unsigned_val)

    def apply_state(self, state: ControllerState) -> bool:
        """Apply ControllerState to the virtual Xbox 360 gamepad only if changed."""
        steer = max(-32768, min(32767, int(state.steer)))
        throttle = max(0, min(255, int(state.throttle)))
        brake = max(0, min(255, int(state.brake)))
        buttons = int(state.buttons) & 0xFFFF

        signature = (steer, throttle, brake, buttons)
        if signature == self._last_applied:
            return False

        self._last_applied = signature
        if self._backend is None:
            return False

        self._apply_axis(self.mapping.steer_axis, steer, max(0, min(255, steer)))
        self._apply_axis(self.mapping.throttle_axis, 0, throttle)
        self._apply_axis(self.mapping.brake_axis, 0, brake)

        for mask, xusb_code in self.mapping.button_bindings:
            if buttons & mask:
                self._backend.press_button(button=xusb_code)
            else:
                self._backend.release_button(button=xusb_code)

        self._backend.update()
        return True

    def reset_neutral(self) -> None:
        """Reset all axes, triggers, and buttons to neutral immediately."""
        neutral = (0, 0, 0, 0)
        if self._last_applied == neutral:
            return
        self._last_applied = neutral
        if self._backend is None:
            return
        self._backend.reset()
        self._backend.update()

    def close(self) -> None:
        """Neutralize and release the virtual gamepad backend."""
        self.reset_neutral()
        self._backend = None

    def to_status_dict(self) -> dict[str, Any]:
        return {
            "available": self.available,
            "status": self.status,
            "error": self.error_message,
        }
