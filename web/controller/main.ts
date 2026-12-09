import "./styles.css";
import { APEXA_WORDMARK_SVG } from "../shared/brand";
import { PROTOCOL_VERSION } from "../shared/protocol";

const brandEl = document.getElementById("ctrl-brand")!;
const connBadgeEl = document.getElementById("conn-badge")!;
const connTextEl = document.getElementById("conn-text")!;
const headingEl = document.getElementById("stage-heading")!;
const messageEl = document.getElementById("stage-message")!;
const rttValueEl = document.getElementById("rtt-value")!;
const slotValueEl = document.getElementById("slot-value")!;
const retryBtn = document.getElementById("retry-btn") as HTMLButtonElement;

brandEl.innerHTML = APEXA_WORDMARK_SVG;

const params = new URLSearchParams(location.search);
const token = params.get("t") || "";

let ws: WebSocket | null = null;
let pingTimer: number | null = null;
let reconnectTimer: number | null = null;
let lastMeasuredRtt: number | null = null;
let attempt = 0;
let stopAutoReconnect = false;

function getDeviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/i.test(ua)) return "iPhone Safari";
  if (/iPad/i.test(ua)) return "iPad Safari";
  if (/Android/i.test(ua)) return "Android Browser";
  return "Mobile Browser";
}

function setBadge(state: "connecting" | "connected" | "error", label: string): void {
  connBadgeEl.classList.remove("is-connected", "is-error");
  if (state === "connected") connBadgeEl.classList.add("is-connected");
  if (state === "error") connBadgeEl.classList.add("is-error");
  connTextEl.textContent = label;
}

function clearTimers(): void {
  if (pingTimer !== null) {
    window.clearInterval(pingTimer);
    pingTimer = null;
  }
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function sendPing(): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(
    JSON.stringify({
      type: "ping",
      t: performance.now(),
      ...(lastMeasuredRtt !== null ? { rttMs: lastMeasuredRtt } : {}),
    })
  );
}

function scheduleReconnect(): void {
  if (stopAutoReconnect) return;
  const delay = Math.min(2000, 300 * Math.pow(1.6, attempt));
  attempt += 1;
  reconnectTimer = window.setTimeout(connect, delay);
}

function connect(): void {
  clearTimers();
  retryBtn.hidden = true;

  if (!token) {
    stopAutoReconnect = true;
    setBadge("error", "Missing token");
    headingEl.textContent = "Invalid QR link";
    messageEl.textContent =
      "No pairing token found in URL. Scan the QR code from the PC dashboard again.";
    return;
  }

  setBadge("connecting", "Connecting");
  headingEl.textContent = "Establishing link";
  messageEl.textContent = "Authenticating pairing token with your PC.";

  const wsUrl = `wss://${location.host}/ws/controller`;
  ws = new WebSocket(wsUrl);

  ws.addEventListener("open", () => {
    ws?.send(
      JSON.stringify({
        type: "hello",
        token,
        deviceName: getDeviceName(),
        protocol: PROTOCOL_VERSION,
      })
    );
  });

  ws.addEventListener("message", (event) => {
    if (typeof event.data !== "string") return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(event.data) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg.type === "welcome") {
      attempt = 0;
      setBadge("connected", "Connected");
      headingEl.textContent = "Ready for pairing test";
      messageEl.textContent =
        "Connected to Apexa PC server. Steering and pedals will activate in the next milestone.";
      slotValueEl.textContent = `#${String(msg.controllerId ?? 1)}`;
      sendPing();
      pingTimer = window.setInterval(sendPing, 1000);
    } else if (msg.type === "pong" && typeof msg.t === "number") {
      const rtt = Math.max(0, performance.now() - msg.t);
      lastMeasuredRtt = Math.round(rtt * 10) / 10;
      rttValueEl.textContent = `${Math.round(rtt)} ms`;
    } else if (msg.type === "error") {
      const code = String(msg.code || "");
      const errMsg = String(msg.message || "Authentication failed");
      if (code === "bad_token" || code === "bad_protocol") {
        stopAutoReconnect = true;
      }
      setBadge("error", "Rejected");
      headingEl.textContent = "Connection rejected";
      messageEl.textContent = `${errMsg}. Scan the latest QR code on the dashboard.`;
      retryBtn.hidden = false;
    }
  });

  ws.addEventListener("close", (event) => {
    clearTimers();
    if (event.code === 4001 || event.code === 4003) {
      stopAutoReconnect = true;
      setBadge("error", "Token invalid");
      headingEl.textContent =
        event.code === 4003 ? "Token rotated" : "Invalid token";
      messageEl.textContent =
        "Your pairing token is no longer valid. Scan the new QR code on the PC dashboard.";
      retryBtn.hidden = false;
      return;
    }
    if (event.code === 4002) {
      stopAutoReconnect = true;
      setBadge("error", "Replaced");
      headingEl.textContent = "Session replaced";
      messageEl.textContent =
        "Another device connected using this pairing link.";
      retryBtn.hidden = false;
      return;
    }
    if (!stopAutoReconnect) {
      setBadge("connecting", "Reconnecting");
      headingEl.textContent = "Connection interrupted";
      messageEl.textContent = "Attempting automatic reconnect...";
      scheduleReconnect();
    }
  });

  ws.addEventListener("error", () => {
    // Handled on close event
  });
}

retryBtn.addEventListener("click", () => {
  stopAutoReconnect = false;
  attempt = 0;
  connect();
});

connect();
