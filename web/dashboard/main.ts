import "./styles.css";
import { APEXA_WORDMARK_SVG, ICONS } from "../shared/brand";
import { ButtonMask, type ControllerLayout, type DashboardSnapshot } from "../shared/protocol";
import { DashboardLayoutEditor } from "./layout-editor";

const brandLogoEl = document.getElementById("brand-logo")!;
const errorBannerEl = document.getElementById("dashboard-error")!;
const errorIconEl = document.getElementById("error-icon")!;
const qrFrameEl = document.getElementById("qr-frame")!;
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
const vigemAlertEl = document.getElementById("vigem-alert")!;
const vigemAlertIconEl = document.getElementById("vigem-alert-icon")!;
const vigemAlertTextEl = document.getElementById("vigem-alert-text")!;

const controllerDotEl = document.getElementById("controller-dot")!;
const statusControllerEl = document.getElementById("status-controller")!;
const statusDeviceEl = document.getElementById("status-device")!;
const statusRttEl = document.getElementById("status-rtt")!;
const emptyStateEl = document.getElementById("empty-state-panel")!;
const connectedPanelEl = document.getElementById("connected-panel")!;
const connectedDeviceTitleEl = document.getElementById("connected-device-title")!;
const wifiIconEl = document.getElementById("wifi-icon")!;

const previewSteerValEl = document.getElementById("preview-steer-val")!;
const previewSteerFillEl = document.getElementById("preview-steer-fill")!;
const previewBrakeValEl = document.getElementById("preview-brake-val")!;
const previewBrakeFillEl = document.getElementById("preview-brake-fill")!;
const previewThrottleValEl = document.getElementById("preview-throttle-val")!;
const previewThrottleFillEl = document.getElementById("preview-throttle-fill")!;
const previewButtonsGridEl = document.getElementById("preview-buttons-grid")!;

const PREVIEW_BUTTONS: Array<{ name: string; xusb: string; mask: number }> = [
  { name: "Shift Up", xusb: "RB", mask: ButtonMask.SHIFT_UP },
  { name: "Shift Down", xusb: "LB", mask: ButtonMask.SHIFT_DOWN },
  { name: "DRS", xusb: "A", mask: ButtonMask.DRS },
  { name: "Look Back", xusb: "R3", mask: ButtonMask.LOOK_BACK },
  { name: "Pit / Pause", xusb: "START", mask: ButtonMask.PIT_PAUSE },
  { name: "Menu", xusb: "BACK", mask: ButtonMask.MENU },
  { name: "Button 1", xusb: "X", mask: ButtonMask.BTN_1 },
  { name: "Button 2", xusb: "Y", mask: ButtonMask.BTN_2 },
];

const buttonChips = new Map<number, HTMLElement>();
for (const btn of PREVIEW_BUTTONS) {
  const chip = document.createElement("div");
  chip.className = "btn-state-chip";
  chip.innerHTML = `<span>${btn.name}</span><strong>${btn.xusb}</strong>`;
  previewButtonsGridEl.appendChild(chip);
  buttonChips.set(btn.mask, chip);
}

brandLogoEl.innerHTML = APEXA_WORDMARK_SVG;
errorIconEl.innerHTML = ICONS.alert;
vigemAlertIconEl.innerHTML = ICONS.alert;
copyIconEl.innerHTML = ICONS.copy;
regenIconEl.innerHTML = ICONS.refresh;
wifiIconEl.innerHTML = ICONS.wifi;

let lastQrUrl = "";
let copyTimer: number | null = null;
let ws: WebSocket | null = null;
let reconnectTimer: number | null = null;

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
  const steerPct = Math.round((preview.steer / 32767) * 100);
  const clampedPct = Math.max(-100, Math.min(100, steerPct));
  previewSteerValEl.textContent = `${clampedPct > 0 ? "+" : ""}${clampedPct}%`;
  if (clampedPct >= 0) {
    previewSteerFillEl.style.left = "50%";
    previewSteerFillEl.style.width = `${clampedPct / 2}%`;
  } else {
    const absHalf = Math.abs(clampedPct) / 2;
    previewSteerFillEl.style.left = `${50 - absHalf}%`;
    previewSteerFillEl.style.width = `${absHalf}%`;
  }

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

function renderSnapshot(data: DashboardSnapshot): void {
  errorBannerEl.hidden = true;
  statusServerEl.textContent = data.serverStatus === "ok" ? "Running" : "Error";

  if (data.vigem.available) {
    vigemDotEl.className = "dot dot-ok";
    statusVigemEl.textContent = "OK";
    statusVigemSubEl.textContent = "Xbox 360 driver active";
    vigemAlertEl.hidden = true;
  } else {
    vigemDotEl.className = "dot dot-error";
    statusVigemEl.textContent = "Unavailable";
    statusVigemSubEl.textContent =
      data.vigem.status === "missing_driver" ? "Driver missing or disabled" : "Driver error";
    vigemAlertTextEl.textContent =
      data.vigem.error || "ViGEmBus driver not detected. Install ViGEmBus and restart Apexa.";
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
  } else {
    controllerDotEl.className = "dot dot-wait";
    statusControllerEl.textContent = "Waiting";
    statusDeviceEl.textContent = "No device paired";
    statusRttEl.textContent = "-- ms";
    emptyStateEl.hidden = false;
    connectedPanelEl.hidden = true;
    renderInputPreview({ steer: 0, throttle: 0, brake: 0, buttons: 0 });
  }

  if (data.layout) {
    layoutEditor.setLayout(data.layout);
  }
}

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
