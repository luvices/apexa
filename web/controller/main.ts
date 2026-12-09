import "./styles.css";
import { APEXA_WORDMARK_SVG, ICONS } from "../shared/brand";
import { ButtonMask, type ControllerConfig } from "../shared/protocol";
import { mapSteeringToInt16, OneEuroFilter } from "./filters";
import {
  ComplementaryWheelEstimator,
  getScreenOrientationAngle,
  requestMotionPermission,
} from "./sensors";
import { type ConnectionPhase, ControllerTransport } from "./transport";

type UiStage = "status" | "start" | "calibrate" | "drive";

const brandEl = document.getElementById("ctrl-brand")!;
const rttPillEl = document.getElementById("rtt-pill")!;
const connBadgeEl = document.getElementById("conn-badge")!;
const connTextEl = document.getElementById("conn-text")!;

const statusCardEl = document.getElementById("status-card")!;
const headingEl = document.getElementById("stage-heading")!;
const messageEl = document.getElementById("stage-message")!;
const rttValueEl = document.getElementById("rtt-value")!;
const slotValueEl = document.getElementById("slot-value")!;
const retryBtn = document.getElementById("retry-btn") as HTMLButtonElement;

const startCardEl = document.getElementById("start-card")!;
const startBtn = document.getElementById("start-btn") as HTMLButtonElement;
const manualFallbackBtn = document.getElementById("manual-fallback-btn") as HTMLButtonElement;
const sensorErrorBoxEl = document.getElementById("sensor-error-box")!;
const sensorErrorTextEl = document.getElementById("sensor-error-text")!;

const calibrateCardEl = document.getElementById("calibrate-card")!;
const calibStepLabelEl = document.getElementById("calib-step-label")!;
const calibAngleReadoutEl = document.getElementById("calib-angle-readout")!;
const calibStep1El = document.getElementById("calib-step-1")!;
const calibStep2El = document.getElementById("calib-step-2")!;
const calibCenterBtn = document.getElementById("calib-center-btn") as HTMLButtonElement;
const calibBackBtn = document.getElementById("calib-back-btn") as HTMLButtonElement;
const calibDoneBtn = document.getElementById("calib-done-btn") as HTMLButtonElement;
const calibSkipBtn = document.getElementById("calib-skip-btn") as HTMLButtonElement;
const calibHintEl = document.getElementById("calib-hint")!;

const drivePanelEl = document.getElementById("drive-panel")!;
const wheelSvgEl = document.getElementById("wheel-svg") as unknown as SVGSVGElement;
const wheelDegReadoutEl = document.getElementById("wheel-deg-readout")!;
const wheelPctReadoutEl = document.getElementById("wheel-pct-readout")!;
const sensorModeBadgeEl = document.getElementById("sensor-mode-badge")!;
const quickCenterBtn = document.getElementById("quick-center-btn") as HTMLButtonElement;
const openCalibBtn = document.getElementById("open-calib-btn") as HTMLButtonElement;
const openSettingsBtn = document.getElementById("open-settings-btn") as HTMLButtonElement;
const centerIconEl = document.getElementById("center-icon")!;
const settingsIconEl = document.getElementById("settings-icon")!;

const manualSteerWrapEl = document.getElementById("manual-steer-wrap")!;
const steerSliderEl = document.getElementById("steer-slider") as HTMLInputElement;
const manualCenterBtn = document.getElementById("manual-center-btn") as HTMLButtonElement;
const brakeSliderEl = document.getElementById("brake-slider") as HTMLInputElement;
const gasSliderEl = document.getElementById("gas-slider") as HTMLInputElement;
const brakeReadoutEl = document.getElementById("brake-readout")!;
const gasReadoutEl = document.getElementById("gas-readout")!;
const resetAllBtn = document.getElementById("reset-all-btn") as HTMLButtonElement;
const dummyButtonsGridEl = document.getElementById("dummy-buttons-grid")!;

const settingsBackdropEl = document.getElementById("settings-backdrop")!;
const settingsDrawerEl = document.getElementById("settings-drawer")!;
const closeSettingsBtn = document.getElementById("close-settings-btn") as HTMLButtonElement;
const closeSettingsIconEl = document.getElementById("close-settings-icon")!;
const invertToggleEl = document.getElementById("invert-toggle") as HTMLInputElement;
const drawerRecalibBtn = document.getElementById("drawer-recalib-btn") as HTMLButtonElement;
const cfgRangeEl = document.getElementById("cfg-range")!;
const cfgDeadzoneEl = document.getElementById("cfg-deadzone")!;
const cfgCurveEl = document.getElementById("cfg-curve")!;
const cfgSmoothEl = document.getElementById("cfg-smooth")!;

brandEl.innerHTML = APEXA_WORDMARK_SVG;
centerIconEl.innerHTML = ICONS.crosshair;
settingsIconEl.innerHTML = ICONS.sliders;
closeSettingsIconEl.innerHTML = ICONS.close;

const params = new URLSearchParams(location.search);
const token = params.get("t") || "";

let currentStage: UiStage = "status";
let motionActive = false;
let manualSteerMode = false;
let lastFilterTimeMs = 0;

let config: ControllerConfig = {
  rangeDeg: 60,
  deadzoneDeg: 2.0,
  curve: 0,
  minCutoff: 1.2,
  beta: 0.02,
  invert: false,
  predictionMs: 0,
};

const estimator = new ComplementaryWheelEstimator();
const oneEuro = new OneEuroFilter(config.minCutoff, config.beta);

let discreteThrottle = 0;
let discreteBrake = 0;
let discreteButtons = 0;
const activePointers = new Map<number, { mask: number; el: HTMLButtonElement }>();

function getDeviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return "iPhone Safari";
  if (/iPad/i.test(ua)) return "iPad Safari";
  if (/Android/i.test(ua)) return "Android Browser";
  return "Mobile Browser";
}

function setStage(stage: UiStage): void {
  currentStage = stage;
  statusCardEl.hidden = stage !== "status";
  startCardEl.hidden = stage !== "start";
  calibrateCardEl.hidden = stage !== "calibrate";
  drivePanelEl.hidden = stage !== "drive";
  transport.setStreamingEnabled(stage === "drive");
}

function setBadge(state: "connecting" | "connected" | "error", label: string): void {
  connBadgeEl.classList.remove("is-connected", "is-error");
  if (state === "connected") connBadgeEl.classList.add("is-connected");
  if (state === "error") connBadgeEl.classList.add("is-error");
  connTextEl.textContent = label;
}

function applyConfigUI(): void {
  oneEuro.setParams(config.minCutoff, config.beta);
  invertToggleEl.checked = config.invert;
  cfgRangeEl.textContent = `${config.rangeDeg}°`;
  cfgDeadzoneEl.textContent = `${config.deadzoneDeg.toFixed(1)}°`;
  cfgCurveEl.textContent = `${config.curve > 0 ? "+" : ""}${config.curve}%`;
  cfgSmoothEl.textContent = `${config.minCutoff.toFixed(1)} / ${config.beta.toFixed(2)}`;
}

function updateWheelDisplay(effectiveDeg: number, steerInt16: number): void {
  const pct = Math.round((steerInt16 / 32767) * 100);
  const clampedPct = Math.max(-100, Math.min(100, pct));
  wheelSvgEl.style.transform = `rotate(${effectiveDeg.toFixed(1)}deg)`;
  wheelDegReadoutEl.textContent = `${effectiveDeg > 0 ? "+" : ""}${effectiveDeg.toFixed(1)}°`;
  wheelPctReadoutEl.textContent = `${clampedPct > 0 ? "+" : ""}${clampedPct}%`;
}

function updateDiscreteReadouts(): void {
  brakeReadoutEl.textContent = `${Math.round((discreteBrake / 255) * 100)}%`;
  gasReadoutEl.textContent = `${Math.round((discreteThrottle / 255) * 100)}%`;
}

const transport = new ControllerTransport(token, getDeviceName(), {
  onPhaseChange(phase: ConnectionPhase, detail?: string) {
    retryBtn.hidden = true;
    if (phase === "connected") {
      setBadge("connected", "Connected");
      if (motionActive || manualSteerMode) {
        setStage("drive");
      } else {
        setStage("start");
      }
      return;
    }

    setStage("status");
    rttPillEl.textContent = "-- ms";
    if (phase === "connecting" || phase === "reconnecting") {
      setBadge("connecting", phase === "connecting" ? "Connecting" : "Reconnecting");
      headingEl.textContent =
        phase === "connecting" ? "Establishing link" : "Connection interrupted";
      messageEl.textContent = detail || "Connecting...";
    } else {
      setBadge("error", "Disconnected");
      headingEl.textContent =
        phase === "token_rotated"
          ? "Token rotated"
          : phase === "replaced"
            ? "Session replaced"
            : phase === "missing_token"
              ? "Invalid QR link"
              : "Connection rejected";
      messageEl.textContent = detail || "Disconnected.";
      retryBtn.hidden = phase === "missing_token";
    }
  },

  onWelcome(controllerId, serverConfig) {
    slotValueEl.textContent = `#${controllerId}`;
    config = { ...config, ...serverConfig };
    applyConfigUI();
  },

  onConfig(patch) {
    config = { ...config, ...patch };
    applyConfigUI();
  },

  onRtt(rttMs) {
    const label = `${Math.round(rttMs)} ms`;
    rttPillEl.textContent = label;
    rttValueEl.textContent = label;
  },
});

function handleDeviceMotion(event: DeviceMotionEvent): void {
  const acc = event.accelerationIncludingGravity;
  if (!acc || acc.x === null || acc.y === null) return;

  const nowMs = performance.now();
  const screenAngle = getScreenOrientationAngle();
  const gyroAlpha = event.rotationRate?.alpha ?? null;

  const rawSteerDeg = estimator.processMotion(
    acc.x,
    acc.y,
    gyroAlpha,
    nowMs,
    screenAngle
  );

  if (currentStage === "calibrate") {
    const delta = estimator.getCalibrationRawDeltaDeg();
    calibAngleReadoutEl.textContent = `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}°`;
    return;
  }

  if (currentStage !== "drive" || manualSteerMode) return;

  const dtSec = lastFilterTimeMs > 0 ? (nowMs - lastFilterTimeMs) / 1000 : 0.016;
  lastFilterTimeMs = nowMs;

  const { value: filteredDeg, velocity } = oneEuro.filter(rawSteerDeg, dtSec);
  const { steerInt16, effectiveDeg } = mapSteeringToInt16(
    filteredDeg,
    velocity,
    config
  );

  sensorModeBadgeEl.textContent = estimator.hasGyro ? "Gyro + Accel" : "Accel Only";
  transport.setSteer(steerInt16);
  updateWheelDisplay(effectiveDeg, steerInt16);
}

function attachMotionListener(): void {
  if (motionActive) return;
  window.addEventListener("devicemotion", handleDeviceMotion);
  motionActive = true;
}

function showCalibrationStep1(): void {
  calibStepLabelEl.textContent = "KALIBRASI 1/2";
  calibStep1El.hidden = false;
  calibStep2El.hidden = true;
  calibHintEl.hidden = true;
  calibAngleReadoutEl.textContent = "0.0°";
}

function showCalibrationStep2(): void {
  estimator.startRightTiltCalibration();
  calibStepLabelEl.textContent = "KALIBRASI 2/2";
  calibStep1El.hidden = true;
  calibStep2El.hidden = false;
  calibHintEl.hidden = true;
}

startBtn.addEventListener("click", async () => {
  sensorErrorBoxEl.hidden = true;
  manualFallbackBtn.hidden = true;

  const perm = await requestMotionPermission();
  if (perm === "granted") {
    attachMotionListener();
    manualSteerMode = false;
    manualSteerWrapEl.hidden = true;
    showCalibrationStep1();
    setStage("calibrate");
  } else if (perm === "denied") {
    sensorErrorTextEl.textContent =
      "Izin sensor ditolak. Tutup tab lalu buka ulang dari QR, atau aktifkan Motion & Orientation Access di pengaturan browser iOS.";
    sensorErrorBoxEl.hidden = false;
    manualFallbackBtn.hidden = false;
  } else {
    sensorErrorTextEl.textContent =
      "Browser atau perangkat ini tidak menyediakan sensor gerak.";
    sensorErrorBoxEl.hidden = false;
    manualFallbackBtn.hidden = false;
  }
});

manualFallbackBtn.addEventListener("click", () => {
  manualSteerMode = true;
  manualSteerWrapEl.hidden = false;
  sensorModeBadgeEl.textContent = "Manual Slider";
  setStage("drive");
});

calibCenterBtn.addEventListener("click", () => {
  showCalibrationStep2();
});

calibBackBtn.addEventListener("click", () => {
  showCalibrationStep1();
});

calibDoneBtn.addEventListener("click", () => {
  const res = estimator.completeRightTiltCalibration(12);
  if (!res.ok) {
    calibHintEl.textContent = `Miringkan ke kanan minimal 12° (terbaca ${Math.abs(res.deltaDeg).toFixed(1)}°).`;
    calibHintEl.hidden = false;
    return;
  }
  oneEuro.reset();
  lastFilterTimeMs = 0;
  setStage("drive");
});

calibSkipBtn.addEventListener("click", () => {
  estimator.recenter();
  oneEuro.reset();
  lastFilterTimeMs = 0;
  if (!estimator.hasAccel) {
    manualSteerMode = true;
    manualSteerWrapEl.hidden = false;
    sensorModeBadgeEl.textContent = "Manual Slider";
  }
  setStage("drive");
});

quickCenterBtn.addEventListener("click", () => {
  estimator.recenter();
  oneEuro.reset();
  lastFilterTimeMs = 0;
  transport.setSteer(0);
  transport.flushNow(true);
  updateWheelDisplay(0, 0);
});

openCalibBtn.addEventListener("click", () => {
  showCalibrationStep1();
  setStage("calibrate");
});

function openSettingsDrawer(): void {
  settingsBackdropEl.hidden = false;
  settingsDrawerEl.hidden = false;
}

function closeSettingsDrawer(): void {
  settingsBackdropEl.hidden = true;
  settingsDrawerEl.hidden = true;
}

openSettingsBtn.addEventListener("click", openSettingsDrawer);
closeSettingsBtn.addEventListener("click", closeSettingsDrawer);
settingsBackdropEl.addEventListener("click", closeSettingsDrawer);
window.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape" && !settingsDrawerEl.hidden) {
    closeSettingsDrawer();
  }
});

invertToggleEl.addEventListener("change", () => {
  config.invert = invertToggleEl.checked;
  transport.sendConfigPatch({ invert: config.invert });
});

drawerRecalibBtn.addEventListener("click", () => {
  closeSettingsDrawer();
  showCalibrationStep1();
  setStage("calibrate");
});

steerSliderEl.addEventListener("input", () => {
  const val = Number(steerSliderEl.value);
  const deg = (val / 32767) * config.rangeDeg;
  transport.setSteer(val);
  transport.flushNow(true);
  updateWheelDisplay(deg, val);
});

manualCenterBtn.addEventListener("click", () => {
  steerSliderEl.value = "0";
  transport.setSteer(0);
  transport.flushNow(true);
  updateWheelDisplay(0, 0);
});

brakeSliderEl.addEventListener("input", () => {
  discreteBrake = Number(brakeSliderEl.value);
  updateDiscreteReadouts();
  transport.setDiscreteInputs(discreteThrottle, discreteBrake, discreteButtons);
});

gasSliderEl.addEventListener("input", () => {
  discreteThrottle = Number(gasSliderEl.value);
  updateDiscreteReadouts();
  transport.setDiscreteInputs(discreteThrottle, discreteBrake, discreteButtons);
});

resetAllBtn.addEventListener("click", () => {
  discreteThrottle = 0;
  discreteBrake = 0;
  brakeSliderEl.value = "0";
  gasSliderEl.value = "0";
  updateDiscreteReadouts();
  transport.setDiscreteInputs(0, 0, discreteButtons);
});

const DUMMY_BUTTONS: Array<{ label: string; xusb: string; mask: number }> = [
  { label: "Shift Down", xusb: "LB", mask: ButtonMask.SHIFT_DOWN },
  { label: "Shift Up", xusb: "RB", mask: ButtonMask.SHIFT_UP },
  { label: "DRS", xusb: "A", mask: ButtonMask.DRS },
  { label: "Look Back", xusb: "R3", mask: ButtonMask.LOOK_BACK },
  { label: "Pit / Pause", xusb: "START", mask: ButtonMask.PIT_PAUSE },
  { label: "Menu", xusb: "BACK", mask: ButtonMask.MENU },
  { label: "Btn 1", xusb: "X", mask: ButtonMask.BTN_1 },
  { label: "Btn 2", xusb: "Y", mask: ButtonMask.BTN_2 },
];

function recomputeButtons(): void {
  let mask = 0;
  for (const entry of activePointers.values()) {
    mask |= entry.mask;
  }
  if (mask !== discreteButtons) {
    discreteButtons = mask;
    transport.setDiscreteInputs(discreteThrottle, discreteBrake, discreteButtons);
  }
}

for (const cfg of DUMMY_BUTTONS) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "pad-btn";
  btn.innerHTML = `<span>${cfg.label}</span><small>${cfg.xusb}</small>`;

  btn.addEventListener("pointerdown", (ev) => {
    ev.preventDefault();
    try {
      btn.setPointerCapture(ev.pointerId);
    } catch {
      // Ignore if capture is unsupported
    }
    activePointers.set(ev.pointerId, { mask: cfg.mask, el: btn });
    btn.classList.add("is-pressed");
    recomputeButtons();
  });

  const releasePointer = (ev: PointerEvent) => {
    if (!activePointers.has(ev.pointerId)) return;
    activePointers.delete(ev.pointerId);
    const stillHeld = Array.from(activePointers.values()).some(
      (entry) => entry.el === btn
    );
    if (!stillHeld) {
      btn.classList.remove("is-pressed");
    }
    recomputeButtons();
  };

  btn.addEventListener("pointerup", releasePointer);
  btn.addEventListener("pointercancel", releasePointer);
  btn.addEventListener("lostpointercapture", releasePointer);
  dummyButtonsGridEl.appendChild(btn);
}

window.addEventListener("blur", () => {
  if (activePointers.size > 0) {
    for (const { el } of activePointers.values()) {
      el.classList.remove("is-pressed");
    }
    activePointers.clear();
    recomputeButtons();
  }
});

retryBtn.addEventListener("click", () => {
  transport.reconnectManual();
});

applyConfigUI();
updateDiscreteReadouts();
transport.connect();
