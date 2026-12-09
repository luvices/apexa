import "./styles.css";
import { APEXA_WORDMARK_SVG, ICONS } from "../shared/brand";
import {
  ButtonMask,
  type ControllerConfig,
  type ControllerLayout,
  type DashboardSnapshot,
} from "../shared/protocol";
import { DashboardLayoutEditor } from "./layout-editor";
import { drawTelemetryChart } from "./telemetry-chart";
import { createDashboardWheelSvg } from "./wheel-svg";

const brandLogoEl = document.getElementById("brand-logo")!;
const errorBannerEl = document.getElementById("dashboard-error")!;
const errorIconEl = document.getElementById("error-icon")!;
const qrFrameEl = document.getElementById("qr-frame")!;
const portTagEl = document.getElementById("port-tag")!;
const networkSelectEl = document.getElementById(
  "network-select"
) as HTMLSelectElement;
const connectUrlEl = document.getElementById("connect-url") as HTMLInputElement;
const copyUrlBtn = document.getElementById("copy-url-btn") as HTMLButtonElement;
const copyIconEl = document.getElementById("copy-icon")!;
const copyLabelEl = document.getElementById("copy-label")!;
const regenTokenBtn = document.getElementById(
  "regen-token-btn"
) as HTMLButtonElement;
const regenIconEl = document.getElementById("regen-icon")!;

const statusServerEl = document.getElementById("status-server")!;
const vigemDotEl = document.getElementById("vigem-dot")!;
const statusVigemEl = document.getElementById("status-vigem")!;
const statusVigemSubEl = document.getElementById("status-vigem-sub")!;
const vigemGuideBtn = document.getElementById("vigem-guide-btn") as HTMLButtonElement;
const vigemAlertEl = document.getElementById("vigem-alert")!;
const vigemAlertIconEl = document.getElementById("vigem-alert-icon")!;
const vigemAlertTextEl = document.getElementById("vigem-alert-text")!;
const vigemBannerBtn = document.getElementById("vigem-banner-btn") as HTMLButtonElement;

const latencyAlertEl = document.getElementById("latency-alert")!;
const latencyAlertIconEl = document.getElementById("latency-alert-icon")!;

const controllerDotEl = document.getElementById("controller-dot")!;
const statusControllerEl = document.getElementById("status-controller")!;
const statusDeviceEl = document.getElementById("status-device")!;
const statusRttEl = document.getElementById("status-rtt")!;
const statusRttSubEl = document.getElementById("status-rtt-sub")!;

const emptyStateEl = document.getElementById("empty-state-panel")!;
const connectedPanelEl = document.getElementById("connected-panel")!;
const connectedDeviceTitleEl = document.getElementById("connected-device-title")!;
const wifiIconEl = document.getElementById("wifi-icon")!;

const dashWheelWrapEl = document.getElementById("dash-wheel-wrap")!;
const previewSteerDegEl = document.getElementById("preview-steer-deg")!;
const previewSteerValEl = document.getElementById("preview-steer-val")!;
const previewBrakeValEl = document.getElementById("preview-brake-val")!;
const previewBrakeFillEl = document.getElementById("preview-brake-fill")!;
const previewThrottleValEl = document.getElementById("preview-throttle-val")!;
const previewThrottleFillEl = document.getElementById("preview-throttle-fill")!;
const previewButtonsGridEl = document.getElementById("preview-buttons-grid")!;

const telemetryCanvasEl = document.getElementById(
  "telemetry-chart"
) as HTMLCanvasElement;
const statP50El = document.getElementById("stat-p50")!;
const statP95El = document.getElementById("stat-p95")!;
const statJitterEl = document.getElementById("stat-jitter")!;
const statRateEl = document.getElementById("stat-rate")!;

const tuneRangeEl = document.getElementById("tune-range") as HTMLInputElement;
const tuneRangeValEl = document.getElementById("tune-range-val")!;
const tuneDeadzoneEl = document.getElementById("tune-deadzone") as HTMLInputElement;
const tuneDeadzoneValEl = document.getElementById("tune-deadzone-val")!;
const tuneCurveEl = document.getElementById("tune-curve") as HTMLInputElement;
const tuneCurveValEl = document.getElementById("tune-curve-val")!;
const tuneCutoffEl = document.getElementById("tune-cutoff") as HTMLInputElement;
const tuneCutoffValEl = document.getElementById("tune-cutoff-val")!;
const tuneBetaEl = document.getElementById("tune-beta") as HTMLInputElement;
const tuneBetaValEl = document.getElementById("tune-beta-val")!;
const tunePredictionEl = document.getElementById("tune-prediction") as HTMLInputElement;
const tunePredictionValEl = document.getElementById("tune-prediction-val")!;
const tuneInvertEl = document.getElementById("tune-invert") as HTMLInputElement;
const tuningResetBtn = document.getElementById("tuning-reset-btn") as HTMLButtonElement;

const testCtrlBtn = document.getElementById("test-ctrl-btn") as HTMLButtonElement;
const modalBackdropEl = document.getElementById("modal-backdrop")!;
const vigemModalEl = document.getElementById("vigem-modal")!;
const vigemModalCloseBtn = document.getElementById("vigem-modal-close") as HTMLButtonElement;
const joycplModalEl = document.getElementById("joycpl-modal")!;
const joycplModalCloseBtn = document.getElementById("joycpl-modal-close") as HTMLButtonElement;
const copyJoycplBtn = document.getElementById("copy-joycpl-btn") as HTMLButtonElement;

brandLogoEl.innerHTML = APEXA_WORDMARK_SVG;
errorIconEl.innerHTML = ICONS.alert;
vigemAlertIconEl.innerHTML = ICONS.alert;
latencyAlertIconEl.innerHTML = ICONS.alert;
copyIconEl.innerHTML = ICONS.copy;
regenIconEl.innerHTML = ICONS.refresh;
wifiIconEl.innerHTML = ICONS.wifi;
vigemModalCloseBtn.innerHTML = ICONS.close;
joycplModalCloseBtn.innerHTML = ICONS.close;

const dashWheelSvg = createDashboardWheelSvg();
dashWheelWrapEl.appendChild(dashWheelSvg);

const PREVIEW_BUTTONS: Array<{ name: string; xusb: string; mask: number }> = [
  { name: "Shift Up", xusb: "RB", mask: ButtonMask.SHIFT_UP },
  { name: "Shift Dn", xusb: "LB", mask: ButtonMask.SHIFT_DOWN },
  { name: "DRS", xusb: "A", mask: ButtonMask.DRS },
  { name: "Look Bk", xusb: "R3", mask: ButtonMask.LOOK_BACK },
  { name: "Pit", xusb: "START", mask: ButtonMask.PIT_PAUSE },
  { name: "Menu", xusb: "BACK", mask: ButtonMask.MENU },
  { name: "Btn 1", xusb: "X", mask: ButtonMask.BTN_1 },
  { name: "Btn 2", xusb: "Y", mask: ButtonMask.BTN_2 },
];

const buttonChips = new Map<number, HTMLElement>();
for (const btn of PREVIEW_BUTTONS) {
  const chip = document.createElement("div");
  chip.className = "btn-state-chip";
  chip.innerHTML = `<strong>${btn.xusb}</strong><span>${btn.name}</span>`;
  previewButtonsGridEl.appendChild(chip);
  buttonChips.set(btn.mask, chip);
}

let lastQrUrl = "";
let copyTimer: number | null = null;
let ws: WebSocket | null = null;
let reconnectTimer: number | null = null;
let configPushTimer: number | null = null;
let currentRangeDeg = 60;
let isEditingTuning = false;
let latestTelemetrySamples: Array<{ t: number; ms: number }> = [];

const layoutCardEl = document.getElementById("layout-editor-card")!;
const layoutEditor = new DashboardLayoutEditor(
  layoutCardEl,
  async (nextLayout: ControllerLayout) => {
    const res = await fetch("/api/layout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(nextLayout),
    });
    if (res.ok) {
      renderSnapshot((await res.json()) as DashboardSnapshot);
    }
  }
);

function renderInputPreview(preview: DashboardSnapshot["inputPreview"]): void {
  const normSteer = Math.max(-1, Math.min(1, preview.steer / 32767));
  const approxDeg = normSteer * currentRangeDeg;
  const clampedPct = Math.round(normSteer * 100);

  dashWheelSvg.style.transform = `rotate(${approxDeg.toFixed(1)}deg)`;
  previewSteerDegEl.textContent = `${approxDeg > 0 ? "+" : ""}${approxDeg.toFixed(1)}°`;
  previewSteerValEl.textContent = `${clampedPct > 0 ? "+" : ""}${clampedPct}%`;

  const brakePct = Math.round((preview.brake / 255) * 100);
  previewBrakeValEl.textContent = `${brakePct}%`;
  previewBrakeFillEl.style.width = `${brakePct}%`;

  const gasPct = Math.round((preview.throttle / 255) * 100);
  previewThrottleValEl.textContent = `${gasPct}%`;
  previewThrottleFillEl.style.width = `${gasPct}%`;

  for (const [mask, chip] of buttonChips) {
    chip.classList.toggle("is-active", (preview.buttons & mask) !== 0);
  }
}

function renderConfigControls(cfg: ControllerConfig): void {
  currentRangeDeg = cfg.rangeDeg;
  if (isEditingTuning) return;

  tuneRangeEl.value = String(cfg.rangeDeg);
  tuneRangeValEl.textContent = `${cfg.rangeDeg}°`;

  tuneDeadzoneEl.value = String(cfg.deadzoneDeg);
  tuneDeadzoneValEl.textContent = `${cfg.deadzoneDeg.toFixed(1)}°`;

  tuneCurveEl.value = String(cfg.curve);
  tuneCurveValEl.textContent = `${cfg.curve > 0 ? "+" : ""}${cfg.curve}%`;

  tuneCutoffEl.value = String(cfg.minCutoff);
  tuneCutoffValEl.textContent = `${cfg.minCutoff.toFixed(1)} Hz`;

  tuneBetaEl.value = String(cfg.beta);
  tuneBetaValEl.textContent = cfg.beta.toFixed(2);

  tunePredictionEl.value = String(cfg.predictionMs);
  tunePredictionValEl.textContent = `${cfg.predictionMs} ms`;

  tuneInvertEl.checked = cfg.invert;
}

function renderTelemetry(telemetry: DashboardSnapshot["telemetry"]): void {
  latestTelemetrySamples = telemetry.rttSamples || [];
  statP50El.textContent = telemetry.p50Ms !== null ? `${telemetry.p50Ms} ms` : "-- ms";
  statP95El.textContent = telemetry.p95Ms !== null ? `${telemetry.p95Ms} ms` : "-- ms";
  statJitterEl.textContent = telemetry.jitterMs !== null ? `${telemetry.jitterMs} ms` : "-- ms";
  statRateEl.textContent = `${telemetry.packetRateHz} Hz`;
  statusRttSubEl.textContent = `${telemetry.packetRateHz} Hz`;

  latencyAlertEl.hidden = !(telemetry.p95Ms !== null && telemetry.p95Ms > 40);
  drawTelemetryChart(telemetryCanvasEl, latestTelemetrySamples);
}

function renderSnapshot(data: DashboardSnapshot): void {
  errorBannerEl.hidden = true;
  statusServerEl.textContent = data.serverStatus === "ok" ? "Running" : "Error";
  portTagEl.textContent = `WSS :${data.lanPort}`;

  if (data.vigem.available) {
    vigemDotEl.className = "dot dot-ok";
    statusVigemEl.textContent = "OK";
    statusVigemSubEl.textContent = "Xbox 360 driver active";
    vigemGuideBtn.hidden = true;
    vigemAlertEl.hidden = true;
  } else {
    vigemDotEl.className = "dot dot-error";
    statusVigemEl.textContent = "Unavailable";
    statusVigemSubEl.textContent =
      data.vigem.status === "missing_driver" ? "Driver missing or disabled" : "Driver error";
    vigemAlertTextEl.textContent =
      data.vigem.error || "ViGEmBus driver not detected. Install ViGEmBus and restart Apexa.";
    vigemGuideBtn.hidden = false;
    vigemAlertEl.hidden = false;
  }

  if (data.connectUrl !== lastQrUrl) {
    lastQrUrl = data.connectUrl;
    connectUrlEl.value = data.connectUrl;
    qrFrameEl.innerHTML = data.qrSvg;
  }

  const existingOptions = Array.from(networkSelectEl.options).map((o) => o.value);
  const incomingIps = data.interfaces.map((i) => i.ip);
  const needsRebuild =
    existingOptions.length !== incomingIps.length ||
    existingOptions.some((val, idx) => val !== incomingIps[idx]);

  if (needsRebuild) {
    networkSelectEl.innerHTML = "";
    if (data.interfaces.length === 0) {
      const opt = document.createElement("option");
      opt.value = data.selectedIp;
      opt.textContent = `Loopback (${data.selectedIp})`;
      networkSelectEl.appendChild(opt);
    } else {
      for (const iface of data.interfaces) {
        const opt = document.createElement("option");
        opt.value = iface.ip;
        opt.textContent = `${iface.name} (${iface.ip})`;
        networkSelectEl.appendChild(opt);
      }
    }
  }
  networkSelectEl.value = data.selectedIp;

  renderConfigControls(data.config);
  if (data.layout) {
    layoutEditor.setLayout(data.layout);
  }

  if (data.controller.connected) {
    controllerDotEl.className = "dot dot-connected";
    statusControllerEl.textContent = "Connected";
    statusDeviceEl.textContent = data.controller.deviceName || "Mobile Controller";
    statusRttEl.textContent =
      data.controller.rttMs !== null
        ? `${Math.round(data.controller.rttMs)} ms`
        : "-- ms";
    emptyStateEl.hidden = true;
    connectedPanelEl.hidden = false;
    connectedDeviceTitleEl.textContent =
      data.controller.deviceName || "Phone connected";
    renderInputPreview(data.inputPreview);
    renderTelemetry(data.telemetry);
  } else {
    controllerDotEl.className = "dot dot-wait";
    statusControllerEl.textContent = "Waiting";
    statusDeviceEl.textContent = "No device paired";
    statusRttEl.textContent = "-- ms";
    statusRttSubEl.textContent = "0 Hz";
    latencyAlertEl.hidden = true;
    emptyStateEl.hidden = false;
    connectedPanelEl.hidden = true;
    renderInputPreview({ steer: 0, throttle: 0, brake: 0, buttons: 0 });
  }
}

async function pushConfigPatch(patch: Partial<ControllerConfig>): Promise<void> {
  try {
    const res = await fetch("/api/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      renderSnapshot((await res.json()) as DashboardSnapshot);
    }
  } catch {
    errorBannerEl.hidden = false;
  }
}

function readTuningForm(): ControllerConfig {
  return {
    rangeDeg: Number(tuneRangeEl.value),
    deadzoneDeg: Number(tuneDeadzoneEl.value),
    curve: Number(tuneCurveEl.value),
    minCutoff: Number(tuneCutoffEl.value),
    beta: Number(tuneBetaEl.value),
    predictionMs: Number(tunePredictionEl.value),
    invert: tuneInvertEl.checked,
  };
}

function updateTuningLabelsFromInputs(): void {
  const cfg = readTuningForm();
  currentRangeDeg = cfg.rangeDeg;
  tuneRangeValEl.textContent = `${cfg.rangeDeg}°`;
  tuneDeadzoneValEl.textContent = `${cfg.deadzoneDeg.toFixed(1)}°`;
  tuneCurveValEl.textContent = `${cfg.curve > 0 ? "+" : ""}${cfg.curve}%`;
  tuneCutoffValEl.textContent = `${cfg.minCutoff.toFixed(1)} Hz`;
  tuneBetaValEl.textContent = cfg.beta.toFixed(2);
  tunePredictionValEl.textContent = `${cfg.predictionMs} ms`;
}

function scheduleConfigPush(immediate = false): void {
  updateTuningLabelsFromInputs();
  if (configPushTimer !== null) {
    window.clearTimeout(configPushTimer);
    configPushTimer = null;
  }
  const send = () => {
    isEditingTuning = false;
    void pushConfigPatch(readTuningForm());
  };
  if (immediate) {
    send();
  } else {
    isEditingTuning = true;
    configPushTimer = window.setTimeout(send, 80);
  }
}

for (const slider of [
  tuneRangeEl,
  tuneDeadzoneEl,
  tuneCurveEl,
  tuneCutoffEl,
  tuneBetaEl,
  tunePredictionEl,
]) {
  slider.addEventListener("input", () => scheduleConfigPush(false));
  slider.addEventListener("change", () => scheduleConfigPush(true));
}

tuneInvertEl.addEventListener("change", () => scheduleConfigPush(true));

tuningResetBtn.addEventListener("click", () => {
  isEditingTuning = false;
  void pushConfigPatch({
    rangeDeg: 60,
    deadzoneDeg: 2.0,
    curve: 0,
    minCutoff: 1.2,
    beta: 0.02,
    invert: false,
    predictionMs: 0,
  });
});

function closeModals(): void {
  modalBackdropEl.hidden = true;
  vigemModalEl.hidden = true;
  joycplModalEl.hidden = true;
}

function openModal(target: HTMLElement): void {
  closeModals();
  modalBackdropEl.hidden = false;
  target.hidden = false;
}

vigemGuideBtn.addEventListener("click", () => openModal(vigemModalEl));
vigemBannerBtn.addEventListener("click", () => openModal(vigemModalEl));
testCtrlBtn.addEventListener("click", () => openModal(joycplModalEl));
vigemModalCloseBtn.addEventListener("click", closeModals);
joycplModalCloseBtn.addEventListener("click", closeModals);
modalBackdropEl.addEventListener("click", closeModals);

window.addEventListener("keydown", (ev) => {
  if (ev.key === "Escape") closeModals();
});

copyJoycplBtn.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText("joy.cpl");
  } catch {
    // Ignore clipboard fallback
  }
  copyJoycplBtn.textContent = "Copied joy.cpl";
  window.setTimeout(() => {
    copyJoycplBtn.textContent = 'Copy "joy.cpl"';
  }, 1500);
});

const chartResizeObserver = new ResizeObserver(() => {
  if (!connectedPanelEl.hidden) {
    drawTelemetryChart(telemetryCanvasEl, latestTelemetrySamples);
  }
});
chartResizeObserver.observe(telemetryCanvasEl);

async function fetchState(): Promise<void> {
  try {
    const res = await fetch("/api/state", { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const snapshot = (await res.json()) as DashboardSnapshot;
    renderSnapshot(snapshot);
  } catch {
    errorBannerEl.hidden = false;
  }
}

function connectDashboardWs(): void {
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  const wsUrl = `ws://${location.host}/ws/dashboard`;
  ws = new WebSocket(wsUrl);

  ws.addEventListener("open", () => {
    errorBannerEl.hidden = true;
  });

  ws.addEventListener("message", (event) => {
    try {
      const msg = JSON.parse(String(event.data)) as DashboardSnapshot;
      if (msg.type === "snapshot") {
        renderSnapshot(msg);
      }
    } catch {
      // Ignore malformed frame
    }
  });

  ws.addEventListener("close", () => {
    errorBannerEl.hidden = false;
    reconnectTimer = window.setTimeout(connectDashboardWs, 1000);
  });

  ws.addEventListener("error", () => {
    ws?.close();
  });
}

networkSelectEl.addEventListener("change", async () => {
  networkSelectEl.disabled = true;
  try {
    const res = await fetch("/api/network", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ip: networkSelectEl.value }),
    });
    if (res.ok) {
      renderSnapshot((await res.json()) as DashboardSnapshot);
    }
  } finally {
    networkSelectEl.disabled = false;
  }
});

regenTokenBtn.addEventListener("click", async () => {
  regenTokenBtn.disabled = true;
  try {
    const res = await fetch("/api/token/regenerate", { method: "POST" });
    if (res.ok) {
      renderSnapshot((await res.json()) as DashboardSnapshot);
    }
  } finally {
    regenTokenBtn.disabled = false;
  }
});

copyUrlBtn.addEventListener("click", async () => {
  const url = connectUrlEl.value;
  if (!url || url === "Loading...") return;
  try {
    await navigator.clipboard.writeText(url);
  } catch {
    connectUrlEl.select();
    document.execCommand("copy");
  }

  copyIconEl.innerHTML = ICONS.check;
  copyLabelEl.textContent = "Copied";
  if (copyTimer !== null) window.clearTimeout(copyTimer);
  copyTimer = window.setTimeout(() => {
    copyIconEl.innerHTML = ICONS.copy;
    copyLabelEl.textContent = "Copy";
  }, 1600);
});

void fetchState();
connectDashboardWs();
