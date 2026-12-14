import "./styles.css";
import { APEXA_WORDMARK_SVG, ICONS } from "../shared/brand";
import {
  ButtonMask,
  type ControllerConfig,
  type ControllerLayout,
  type LayoutItemId,
} from "../shared/protocol";
import { mapSteeringToInt16, OneEuroFilter } from "./filters";
import {
  CockpitInputController,
  type RockerOutput,
  type VirtualRotationDeg,
} from "./inputs";
import {
  ComplementaryWheelEstimator,
  getScreenOrientationAngle,
  requestMotionPermission,
} from "./sensors";
import { type ConnectionPhase, ControllerTransport } from "./transport";

type UiStage = "status" | "start" | "calibrate" | "drive";

const shellEl = document.getElementById("controller-shell")!;
const preDriveHeaderEl = document.getElementById("pre-drive-header")!;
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
const cockpitCanvasEl = document.getElementById("cockpit-canvas")!;
const hudDotEl = document.getElementById("hud-dot")!;
const hudRttEl = document.getElementById("hud-rtt")!;
const driveToastEl = document.getElementById("drive-toast")!;
const driveToastTextEl = document.getElementById("drive-toast-text")!;

const wheelSvgEl = document.getElementById("wheel-svg") as unknown as SVGSVGElement;
const wheelDegReadoutEl = document.getElementById("wheel-deg-readout")!;
const wheelPctReadoutEl = document.getElementById("wheel-pct-readout")!;
const quickCenterBtn = document.getElementById("quick-center-btn") as HTMLButtonElement;
const hudFullscreenBtn = document.getElementById("hud-fullscreen-btn") as HTMLButtonElement;
const hudFsIconEl = document.getElementById("hud-fs-icon")!;
const openSettingsBtn = document.getElementById("open-settings-btn") as HTMLButtonElement;
const centerIconEl = document.getElementById("center-icon")!;
const settingsIconEl = document.getElementById("settings-icon")!;

const manualSteerWrapEl = document.getElementById("manual-steer-wrap")!;
const steerSliderEl = document.getElementById("steer-slider") as HTMLInputElement;

const rockerPedalEl = document.getElementById("item-rocker_pedal")!;
const rockerUpIconEl = document.getElementById("rocker-up-icon")!;
const rockerDownIconEl = document.getElementById("rocker-down-icon")!;
const rockerGasFillEl = document.getElementById("rocker-gas-fill")!;
const rockerGasValEl = document.getElementById("rocker-gas-val")!;
const rockerBrakeFillEl = document.getElementById("rocker-brake-fill")!;
const rockerBrakeValEl = document.getElementById("rocker-brake-val")!;
const rockerThumbEl = document.getElementById("rocker-thumb")!;

const brakePedalEl = document.getElementById("item-brake_pedal")!;
const splitBrakeFillEl = document.getElementById("split-brake-fill")!;
const splitBrakeValEl = document.getElementById("split-brake-val")!;
const gasPedalEl = document.getElementById("item-gas_pedal")!;
const splitGasFillEl = document.getElementById("split-gas-fill")!;
const splitGasValEl = document.getElementById("split-gas-val")!;

const settingsBackdropEl = document.getElementById("settings-backdrop")!;
const settingsDrawerEl = document.getElementById("settings-drawer")!;
const closeSettingsBtn = document.getElementById("close-settings-btn") as HTMLButtonElement;
const closeSettingsIconEl = document.getElementById("close-settings-icon")!;
const fullscreenIconEl = document.getElementById("fullscreen-icon")!;
const invertToggleEl = document.getElementById("invert-toggle") as HTMLInputElement;
const drawerFlipBtn = document.getElementById("drawer-flip-btn") as HTMLButtonElement;
const drawerFullscreenBtn = document.getElementById("drawer-fullscreen-btn") as HTMLButtonElement;
const drawerRecalibBtn = document.getElementById("drawer-recalib-btn") as HTMLButtonElement;
const iosFsGuideEl = document.getElementById("ios-fs-guide")!;

brandEl.innerHTML = APEXA_WORDMARK_SVG;
centerIconEl.innerHTML = ICONS.crosshair;
hudFsIconEl.innerHTML = ICONS.fullscreen;
settingsIconEl.innerHTML = ICONS.sliders;
closeSettingsIconEl.innerHTML = ICONS.close;
fullscreenIconEl.innerHTML = ICONS.fullscreen;
rockerUpIconEl.innerHTML = ICONS.arrowUp;
rockerDownIconEl.innerHTML = ICONS.arrowDown;

const params = new URLSearchParams(location.search);
const token = params.get("t") || "";
const targetHost = params.get("host") || undefined;

let currentStage: UiStage = "status";
let motionActive = false;
let manualSteerMode = false;
let lastFilterTimeMs = 0;
let wakeLockSentinel: WakeLockSentinel | null = null;
let toastHideTimer: number | null = null;
let virtualRotation: VirtualRotationDeg = 0;
let virtualFlipped = false;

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

const LAYOUT_ELEMENT_IDS: LayoutItemId[] = [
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
];

function applyLayout(layout: ControllerLayout): void {
  for (const id of LAYOUT_ELEMENT_IDS) {
    const el = document.getElementById(`item-${id}`);
    const rect = layout.items[id];
    if (!el || !rect) continue;
    el.hidden = !rect.visible;
    el.style.left = `${rect.x}%`;
    el.style.top = `${rect.y}%`;
    el.style.width = `${rect.w}%`;
    el.style.height = `${rect.h}%`;
  }
}

function showDriveToast(text: string, isOk = false, autoHideMs = 0): void {
  if (toastHideTimer !== null) {
    window.clearTimeout(toastHideTimer);
    toastHideTimer = null;
  }
  driveToastTextEl.textContent = text;
  driveToastEl.classList.toggle("is-ok", isOk);
  driveToastEl.hidden = false;
  if (autoHideMs > 0) {
    toastHideTimer = window.setTimeout(() => {
      driveToastEl.hidden = true;
    }, autoHideMs);
  }
}

/**
 * Automatically rotate UI into horizontal cockpit when the device is held in
 * portrait (e.g. portrait orientation lock enabled on iOS/Android).
 */
function updateVirtualLandscape(): void {
  const isPortrait = window.innerHeight > window.innerWidth;
  if (isPortrait) {
    virtualRotation = virtualFlipped ? -90 : 90;
    shellEl.classList.add("is-virtual-landscape");
    shellEl.classList.toggle("is-flipped", virtualFlipped);
  } else {
    virtualRotation = 0;
    shellEl.classList.remove("is-virtual-landscape", "is-flipped");
  }
}

updateVirtualLandscape();
window.addEventListener("resize", updateVirtualLandscape);
window.addEventListener("orientationchange", updateVirtualLandscape);

// Block iOS Safari pinch/double-tap zoom inside cockpit
document.addEventListener(
  "gesturestart",
  (ev) => ev.preventDefault(),
  { passive: false }
);
document.addEventListener(
  "gesturechange",
  (ev) => ev.preventDefault(),
  { passive: false }
);
document.addEventListener("dblclick", (ev) => ev.preventDefault());

async function toggleFullscreen(): Promise<boolean> {
  const docEl = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  const doc = document as Document & {
    webkitFullscreenElement?: Element | null;
    webkitExitFullscreen?: () => Promise<void> | void;
  };

  try {
    if (document.fullscreenElement || doc.webkitFullscreenElement) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      return true;
    }
    if (docEl.requestFullscreen) {
      await docEl.requestFullscreen();
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (o: string) => Promise<void>;
        };
        if (orientation && typeof orientation.lock === "function") {
          await orientation.lock("landscape");
        }
      } catch {
        // Handled by virtual-landscape fallback
      }
      return true;
    }
    if (docEl.webkitRequestFullscreen) {
      await docEl.webkitRequestFullscreen();
      return true;
    }
  } catch {
    // Fullscreen rejected or unsupported (e.g. iPhone Safari tab)
  }
  return false;
}

async function enterFullscreenOnStart(): Promise<void> {
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  if (!document.fullscreenElement && !doc.webkitFullscreenElement) {
    await toggleFullscreen();
  }
}

async function acquireWakeLock(): Promise<void> {
  const nav = navigator as Navigator & {
    wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinel> };
  };
  if (!nav.wakeLock) return;
  try {
    wakeLockSentinel = await nav.wakeLock.request("screen");
  } catch {
    // Ignore if denied or unsupported
  }
}

function getDeviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return "iPhone Safari";
  if (/iPad/i.test(ua)) return "iPad Safari";
  if (/Android/i.test(ua)) return "Android Browser";
  return "Mobile Browser";
}

function setStage(stage: UiStage): void {
  currentStage = stage;
  preDriveHeaderEl.hidden = stage === "drive";
  statusCardEl.hidden = stage !== "status";
  startCardEl.hidden = stage !== "start";
  calibrateCardEl.hidden = stage !== "calibrate";
  drivePanelEl.hidden = stage !== "drive";
  transport.setStreamingEnabled(stage === "drive");
  updateVirtualLandscape();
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
}

function updateWheelDisplay(effectiveDeg: number, steerInt16: number): void {
  const pct = Math.round((steerInt16 / 32767) * 100);
  const clampedPct = Math.max(-100, Math.min(100, pct));
  wheelSvgEl.style.transform = `rotate(${effectiveDeg.toFixed(1)}deg)`;
  wheelDegReadoutEl.textContent = `${Math.round(effectiveDeg) > 0 ? "+" : ""}${Math.round(effectiveDeg)}°`;
  wheelPctReadoutEl.textContent = `${clampedPct > 0 ? "+" : ""}${clampedPct}%`;
}

let wasInterruptedInDrive = false;

const transport = new ControllerTransport(
  token,
  getDeviceName(),
  {
    onPhaseChange(phase: ConnectionPhase, detail?: string) {
      retryBtn.hidden = true;
      if (phase === "connected") {
        setBadge("connected", "Connected");
        hudDotEl.className = "dot is-ok";
        if (wasInterruptedInDrive && currentStage === "drive") {
          wasInterruptedInDrive = false;
          showDriveToast("Tersambung kembali", true, 2200);
          return;
        }
        if (motionActive || manualSteerMode) {
          setStage("drive");
        } else {
          setStage("start");
        }
        return;
      }

      if (phase === "reconnecting" && currentStage === "drive") {
        wasInterruptedInDrive = true;
        hudDotEl.className = "dot is-err";
        hudRttEl.textContent = "-- ms";
        showDriveToast("Koneksi terputus, menyambung ulang...", false);
        return;
      }

      setStage("status");
      rttPillEl.textContent = "-- ms";
      hudRttEl.textContent = "-- ms";
      if (phase === "connecting" || phase === "reconnecting") {
        setBadge("connecting", phase === "connecting" ? "Menyambung" : "Menyambung ulang");
        headingEl.textContent =
          phase === "connecting" ? "Menghubungkan ke PC" : "Koneksi terputus";
        messageEl.textContent =
          phase === "connecting"
            ? "Memverifikasi token pairing lewat jaringan lokal."
            : "Mencoba menyambung kembali otomatis...";
      } else {
        setBadge("error", "Terputus");
        headingEl.textContent =
          phase === "token_rotated"
            ? "Token diperbarui"
            : phase === "replaced"
              ? "Digantikan perangkat lain"
              : phase === "missing_token"
                ? "Link QR tidak valid"
                : "Koneksi ditolak";
        messageEl.textContent =
          phase === "missing_token"
            ? "Token pairing tidak ditemukan di URL. Scan ulang QR di Dashboard PC."
            : phase === "replaced"
              ? "Perangkat lain terhubung memakai link pairing yang sama."
              : "Token pairing sudah tidak berlaku. Scan QR terbaru di Dashboard PC.";
        retryBtn.hidden = phase === "missing_token";
      }
    },

    onWelcome(controllerId, serverConfig, layout) {
      slotValueEl.textContent = `#${controllerId}`;
      config = { ...config, ...serverConfig };
      applyConfigUI();
      if (layout) applyLayout(layout);
    },

    onConfig(patch) {
      config = { ...config, ...patch };
      applyConfigUI();
    },

    onLayout(layout) {
      applyLayout(layout);
    },

    onRtt(rttMs) {
      const label = `${Math.round(rttMs)} ms`;
      rttPillEl.textContent = label;
      rttValueEl.textContent = label;
      hudRttEl.textContent = label;
    },
  },
  targetHost
);

const cockpitInputs = new CockpitInputController(
  (snap) => {
    transport.setDiscreteInputs(snap.throttle, snap.brake, snap.buttons);
  },
  () => virtualRotation
);

cockpitInputs.bindRockerPedal(rockerPedalEl, (out: RockerOutput) => {
  const gasPct = Math.round((out.throttle / 255) * 100);
  const brakePct = Math.round((out.brake / 255) * 100);
  rockerGasFillEl.style.height = `${gasPct}%`;
  rockerGasValEl.textContent = `${gasPct}%`;
  rockerBrakeFillEl.style.height = `${brakePct}%`;
  rockerBrakeValEl.textContent = `${brakePct}%`;
  rockerPedalEl.classList.toggle("is-gas-active", out.throttle > 0);
  rockerPedalEl.classList.toggle("is-brake-active", out.brake > 0);
  const thumbTopPct = 50 - out.axisNorm * 42;
  rockerThumbEl.style.top = `${thumbTopPct}%`;
});

cockpitInputs.bindSplitPedal(gasPedalEl, "gas", (byteVal) => {
  const pct = Math.round((byteVal / 255) * 100);
  splitGasFillEl.style.height = `${pct}%`;
  splitGasValEl.textContent = `${pct}%`;
});

cockpitInputs.bindSplitPedal(brakePedalEl, "brake", (byteVal) => {
  const pct = Math.round((byteVal / 255) * 100);
  splitBrakeFillEl.style.height = `${pct}%`;
  splitBrakeValEl.textContent = `${pct}%`;
});

const BUTTON_BINDINGS: Array<[string, number]> = [
  ["item-shift_up", ButtonMask.SHIFT_UP],
  ["item-shift_down", ButtonMask.SHIFT_DOWN],
  ["item-drs", ButtonMask.DRS],
  ["item-look_back", ButtonMask.LOOK_BACK],
  ["item-pit_pause", ButtonMask.PIT_PAUSE],
  ["item-menu", ButtonMask.MENU],
  ["item-btn_1", ButtonMask.BTN_1],
  ["item-btn_2", ButtonMask.BTN_2],
];

for (const [elId, mask] of BUTTON_BINDINGS) {
  const el = document.getElementById(elId);
  if (el) cockpitInputs.bindButton(el, mask);
}

cockpitCanvasEl.addEventListener("contextmenu", (ev) => ev.preventDefault());

window.addEventListener("blur", () => cockpitInputs.releaseAll());
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    cockpitInputs.releaseAll();
  } else if (currentStage === "drive") {
    void acquireWakeLock();
  }
});

function getEffectiveScreenAngle(): number {
  if (virtualRotation === 90) return 90;
  if (virtualRotation === -90) return 270;
  return getScreenOrientationAngle();
}

function handleDeviceMotion(event: DeviceMotionEvent): void {
  const acc = event.accelerationIncludingGravity;
  if (!acc || acc.x === null || acc.y === null) return;

  const nowMs = performance.now();
  const screenAngle = getEffectiveScreenAngle();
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
  await enterFullscreenOnStart();
  await acquireWakeLock();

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

manualFallbackBtn.addEventListener("click", async () => {
  await enterFullscreenOnStart();
  await acquireWakeLock();
  manualSteerMode = true;
  manualSteerWrapEl.hidden = false;
  setStage("drive");
});

calibCenterBtn.addEventListener("click", showCalibrationStep2);
calibBackBtn.addEventListener("click", showCalibrationStep1);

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

async function handleFullscreenAction(): Promise<void> {
  const ok = await toggleFullscreen();
  if (!ok) {
    openSettingsDrawer();
    iosFsGuideEl.hidden = false;
  } else {
    iosFsGuideEl.hidden = true;
  }
}

hudFullscreenBtn.addEventListener("click", () => {
  void handleFullscreenAction();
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

drawerFlipBtn.addEventListener("click", () => {
  virtualFlipped = !virtualFlipped;
  updateVirtualLandscape();
  estimator.recenter();
  oneEuro.reset();
});

drawerFullscreenBtn.addEventListener("click", () => {
  void handleFullscreenAction();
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

retryBtn.addEventListener("click", () => {
  transport.reconnectManual();
});

applyConfigUI();
transport.connect();
