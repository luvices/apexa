import "./styles.css";
import { APEXA_WORDMARK_SVG } from "../shared/brand";
import { ButtonMask, encodeState, PROTOCOL_VERSION } from "../shared/protocol";

const brandEl = document.getElementById("ctrl-brand")!;
const rttPillEl = document.getElementById("rtt-pill")!;
const connBadgeEl = document.getElementById("conn-badge")!;
const connTextEl = document.getElementById("conn-text")!;
const statusCardEl = document.getElementById("status-card")!;
const dummyPanelEl = document.getElementById("dummy-panel")!;
const headingEl = document.getElementById("stage-heading")!;
const messageEl = document.getElementById("stage-message")!;
const rttValueEl = document.getElementById("rtt-value")!;
const slotValueEl = document.getElementById("slot-value")!;
const retryBtn = document.getElementById("retry-btn") as HTMLButtonElement;

const steerSliderEl = document.getElementById("steer-slider") as HTMLInputElement;
const brakeSliderEl = document.getElementById("brake-slider") as HTMLInputElement;
const gasSliderEl = document.getElementById("gas-slider") as HTMLInputElement;
const steerReadoutEl = document.getElementById("steer-readout")!;
const brakeReadoutEl = document.getElementById("brake-readout")!;
const gasReadoutEl = document.getElementById("gas-readout")!;
const centerSteerBtn = document.getElementById("center-steer-btn") as HTMLButtonElement;
const resetAllBtn = document.getElementById("reset-all-btn") as HTMLButtonElement;
const dummyButtonsGridEl = document.getElementById("dummy-buttons-grid")!;

brandEl.innerHTML = APEXA_WORDMARK_SVG;

const params = new URLSearchParams(location.search);
const token = params.get("t") || "";

let ws: WebSocket | null = null;
let pingTimer: number | null = null;
let reconnectTimer: number | null = null;
let lastMeasuredRtt: number | null = null;
let attempt = 0;
let stopAutoReconnect = false;
let seq = 1;

const inputState = {
  steer: 0,
  throttle: 0,
  brake: 0,
  buttons: 0,
};

const activePointers = new Map<number, { mask: number; el: HTMLButtonElement }>();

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

function sendCurrentState(): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  const packet = encodeState({
    seq: seq >>> 0,
    steer: inputState.steer,
    throttle: inputState.throttle,
    brake: inputState.brake,
    buttons: inputState.buttons,
  });
  seq = (seq + 1) >>> 0;
  ws.send(packet);
}

function recomputeButtonsAndSend(): void {
  let mask = 0;
  for (const entry of activePointers.values()) {
    mask |= entry.mask;
  }
  if (mask !== inputState.buttons) {
    inputState.buttons = mask;
    sendCurrentState();
  }
}

function updateReadouts(): void {
  const steerPct = Math.round((inputState.steer / 32767) * 100);
  const clampedSteer = Math.max(-100, Math.min(100, steerPct));
  steerReadoutEl.textContent = `${clampedSteer > 0 ? "+" : ""}${clampedSteer}%`;
  brakeReadoutEl.textContent = `${Math.round((inputState.brake / 255) * 100)}%`;
  gasReadoutEl.textContent = `${Math.round((inputState.throttle / 255) * 100)}%`;
}

function resetAllInputs(): void {
  inputState.steer = 0;
  inputState.throttle = 0;
  inputState.brake = 0;
  inputState.buttons = 0;
  steerSliderEl.value = "0";
  brakeSliderEl.value = "0";
  gasSliderEl.value = "0";
  for (const { el } of activePointers.values()) {
    el.classList.remove("is-pressed");
  }
  activePointers.clear();
  updateReadouts();
  sendCurrentState();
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
      // Ignore if pointer capture is unavailable
    }
    activePointers.set(ev.pointerId, { mask: cfg.mask, el: btn });
    btn.classList.add("is-pressed");
    recomputeButtonsAndSend();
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
    recomputeButtonsAndSend();
  };

  btn.addEventListener("pointerup", releasePointer);
  btn.addEventListener("pointercancel", releasePointer);
  btn.addEventListener("lostpointercapture", releasePointer);
  dummyButtonsGridEl.appendChild(btn);
}

steerSliderEl.addEventListener("input", () => {
  inputState.steer = Number(steerSliderEl.value);
  updateReadouts();
  sendCurrentState();
});

brakeSliderEl.addEventListener("input", () => {
  inputState.brake = Number(brakeSliderEl.value);
  updateReadouts();
  sendCurrentState();
});

gasSliderEl.addEventListener("input", () => {
  inputState.throttle = Number(gasSliderEl.value);
  updateReadouts();
  sendCurrentState();
});

centerSteerBtn.addEventListener("click", () => {
  inputState.steer = 0;
  steerSliderEl.value = "0";
  updateReadouts();
  sendCurrentState();
});

resetAllBtn.addEventListener("click", resetAllInputs);

window.addEventListener("blur", () => {
  if (activePointers.size > 0) {
    for (const { el } of activePointers.values()) {
      el.classList.remove("is-pressed");
    }
    activePointers.clear();
    recomputeButtonsAndSend();
  }
});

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

function showStatusView(): void {
  statusCardEl.hidden = false;
  dummyPanelEl.hidden = true;
}

function showControllerView(): void {
  statusCardEl.hidden = true;
  dummyPanelEl.hidden = false;
}

function connect(): void {
  clearTimers();
  retryBtn.hidden = true;
  showStatusView();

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
      slotValueEl.textContent = `#${String(msg.controllerId ?? 1)}`;
      showControllerView();
      updateReadouts();
      sendCurrentState();
      sendPing();
      pingTimer = window.setInterval(sendPing, 1000);
    } else if (msg.type === "pong" && typeof msg.t === "number") {
      const rtt = Math.max(0, performance.now() - msg.t);
      lastMeasuredRtt = Math.round(rtt * 10) / 10;
      const formatted = `${Math.round(rtt)} ms`;
      rttValueEl.textContent = formatted;
      rttPillEl.textContent = formatted;
    } else if (msg.type === "error") {
      const code = String(msg.code || "");
      const errMsg = String(msg.message || "Authentication failed");
      if (code === "bad_token" || code === "bad_protocol") {
        stopAutoReconnect = true;
      }
      showStatusView();
      setBadge("error", "Rejected");
      headingEl.textContent = "Connection rejected";
      messageEl.textContent = `${errMsg}. Scan the latest QR code on the dashboard.`;
      retryBtn.hidden = false;
    }
  });

  ws.addEventListener("close", (event) => {
    clearTimers();
    showStatusView();
    rttPillEl.textContent = "-- ms";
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
