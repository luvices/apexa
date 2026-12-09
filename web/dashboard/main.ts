import "./styles.css";
import { APEXA_WORDMARK_SVG, ICONS } from "../shared/brand";
import type { DashboardSnapshot } from "../shared/protocol";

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
const controllerDotEl = document.getElementById("controller-dot")!;
const statusControllerEl = document.getElementById("status-controller")!;
const statusDeviceEl = document.getElementById("status-device")!;
const statusRttEl = document.getElementById("status-rtt")!;
const emptyStateEl = document.getElementById("empty-state-panel")!;
const connectedPanelEl = document.getElementById("connected-panel")!;
const connectedDeviceTitleEl = document.getElementById("connected-device-title")!;
const wifiIconEl = document.getElementById("wifi-icon")!;

brandLogoEl.innerHTML = APEXA_WORDMARK_SVG;
errorIconEl.innerHTML = ICONS.alert;
copyIconEl.innerHTML = ICONS.copy;
regenIconEl.innerHTML = ICONS.refresh;
wifiIconEl.innerHTML = ICONS.wifi;

let lastQrUrl = "";
let copyTimer: number | null = null;
let ws: WebSocket | null = null;
let reconnectTimer: number | null = null;

function renderSnapshot(data: DashboardSnapshot): void {
  errorBannerEl.hidden = true;
  statusServerEl.textContent = data.serverStatus === "ok" ? "Running" : "Error";

  if (data.connectUrl !== lastQrUrl) {
    lastQrUrl = data.connectUrl;
    connectUrlEl.value = data.connectUrl;
    qrFrameEl.innerHTML = data.qrSvg;
  }

  // Update network dropdown options only when changed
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
  } else {
    controllerDotEl.className = "dot dot-wait";
    statusControllerEl.textContent = "Waiting";
    statusDeviceEl.textContent = "No device paired";
    statusRttEl.textContent = "-- ms";
    emptyStateEl.hidden = false;
    connectedPanelEl.hidden = true;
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
