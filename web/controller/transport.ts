/**
 * Low-latency WebSocket transport:
 * - Keeps only latest controller state (no buffering/queue)
 * - Sends binary 10B state at ~120 Hz (8ms) and immediately on pedal/button edge
 * - Runs 1 Hz ping/pong RTT measurement and exponential backoff reconnect (<= 2s)
 */

import {
  type ControllerConfig,
  type ControllerLayout,
  type ControllerState,
  encodeState,
  PROTOCOL_VERSION,
} from "../shared/protocol";

export type ConnectionPhase =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "rejected"
  | "replaced"
  | "token_rotated"
  | "missing_token";

export interface TransportCallbacks {
  onPhaseChange: (phase: ConnectionPhase, detail?: string) => void;
  onWelcome: (
    controllerId: number,
    config: ControllerConfig,
    layout?: ControllerLayout
  ) => void;
  onConfig: (configPatch: Partial<ControllerConfig>) => void;
  onLayout: (layout: ControllerLayout) => void;
  onRtt: (rttMs: number) => void;
}

export class ControllerTransport {
  private readonly token: string;
  private readonly deviceName: string;
  private readonly targetHost: string;
  private readonly callbacks: TransportCallbacks;

  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private sendTimer: number | null = null;
  private reconnectTimer: number | null = null;

  private seq = 1;
  private attempt = 0;
  private stopAutoReconnect = false;
  private lastMeasuredRtt: number | null = null;

  private latest: Omit<ControllerState, "seq"> = {
    steer: 0,
    throttle: 0,
    brake: 0,
    buttons: 0,
  };
  private dirty = false;
  private lastSentAtMs = 0;
  private streamingEnabled = false;

  constructor(
    token: string,
    deviceName: string,
    callbacks: TransportCallbacks,
    targetHost?: string
  ) {
    this.token = token;
    this.deviceName = deviceName;
    this.targetHost = targetHost || location.host;
    this.callbacks = callbacks;
  }

  connect(): void {
    this.clearTimers();

    if (!this.token) {
      this.stopAutoReconnect = true;
      this.callbacks.onPhaseChange(
        "missing_token",
        "No pairing token found in URL. Scan the QR code from the PC dashboard."
      );
      return;
    }

    this.callbacks.onPhaseChange("connecting", "Authenticating pairing token with your PC.");

    const wsUrl = `wss://${this.targetHost}/ws/controller`;
    const ws = new WebSocket(wsUrl);
    ws.binaryType = "arraybuffer";
    this.ws = ws;

    ws.addEventListener("open", () => {
      if (this.ws !== ws) return;
      ws.send(
        JSON.stringify({
          type: "hello",
          token: this.token,
          deviceName: this.deviceName,
          protocol: PROTOCOL_VERSION,
        })
      );
    });

    ws.addEventListener("message", (event) => {
      if (this.ws !== ws || typeof event.data !== "string") return;
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(event.data) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === "welcome") {
        this.attempt = 0;
        const controllerId = Number(msg.controllerId ?? 1);
        const config = msg.config as ControllerConfig;
        const layout = msg.layout as ControllerLayout | undefined;
        this.callbacks.onPhaseChange("connected");
        this.callbacks.onWelcome(controllerId, config, layout);
        this.sendPing();
        this.pingTimer = window.setInterval(() => this.sendPing(), 1000);
        if (this.streamingEnabled) {
          this.startSendLoop();
        }
      } else if (msg.type === "pong" && typeof msg.t === "number") {
        const rtt = Math.max(0, performance.now() - msg.t);
        this.lastMeasuredRtt = Math.round(rtt * 10) / 10;
        this.callbacks.onRtt(this.lastMeasuredRtt);
      } else if (msg.type === "config") {
        this.callbacks.onConfig(msg as Partial<ControllerConfig>);
      } else if (msg.type === "layout" && msg.layout) {
        this.callbacks.onLayout(msg.layout as ControllerLayout);
      } else if (msg.type === "error") {
        const code = String(msg.code || "");
        const errMsg = String(msg.message || "Authentication failed");
        if (code === "bad_token" || code === "bad_protocol") {
          this.stopAutoReconnect = true;
        }
        this.callbacks.onPhaseChange("rejected", errMsg);
      }
    });

    ws.addEventListener("close", (event) => {
      if (this.ws !== ws) return;
      this.clearTimers();

      if (event.code === 4001 || event.code === 4003) {
        this.stopAutoReconnect = true;
        this.callbacks.onPhaseChange(
          event.code === 4003 ? "token_rotated" : "rejected",
          "Your pairing token is no longer valid. Scan the new QR code on the PC dashboard."
        );
        return;
      }

      if (event.code === 4002) {
        this.stopAutoReconnect = true;
        this.callbacks.onPhaseChange(
          "replaced",
          "Another device connected using this pairing link."
        );
        return;
      }

      if (!this.stopAutoReconnect) {
        this.callbacks.onPhaseChange("reconnecting", "Connection interrupted. Reconnecting...");
        const delay = Math.min(2000, 300 * Math.pow(1.6, this.attempt));
        this.attempt += 1;
        this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
      }
    });

    ws.addEventListener("error", () => {
      // Handled by close event
    });
  }

  reconnectManual(): void {
    this.stopAutoReconnect = false;
    this.attempt = 0;
    this.connect();
  }

  setStreamingEnabled(enabled: boolean): void {
    this.streamingEnabled = enabled;
    if (enabled) {
      this.startSendLoop();
    } else if (this.sendTimer !== null) {
      window.clearInterval(this.sendTimer);
      this.sendTimer = null;
    }
  }

  setSteer(steer: number): void {
    const clamped = Math.max(-32768, Math.min(32767, Math.round(steer)));
    if (clamped !== this.latest.steer) {
      this.latest.steer = clamped;
      this.dirty = true;
    }
  }

  setDiscreteInputs(throttle: number, brake: number, buttons: number): void {
    const t = Math.max(0, Math.min(255, Math.round(throttle)));
    const b = Math.max(0, Math.min(255, Math.round(brake)));
    const btn = buttons & 0xffff;
    const changed =
      t !== this.latest.throttle ||
      b !== this.latest.brake ||
      btn !== this.latest.buttons;
    this.latest.throttle = t;
    this.latest.brake = b;
    this.latest.buttons = btn;
    if (changed) {
      this.dirty = true;
      this.flushNow(true);
    }
  }

  sendConfigPatch(patch: Partial<ControllerConfig>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: "config", ...patch }));
  }

  flushNow(force = false): void {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    // Never queue behind congested socket for periodic steer frames
    if (!force && ws.bufferedAmount > 256) return;

    const now = performance.now();
    const keepaliveDue = now - this.lastSentAtMs >= 50;
    if (!force && !this.dirty && !keepaliveDue) return;

    const packet = encodeState({
      seq: this.seq >>> 0,
      steer: this.latest.steer,
      throttle: this.latest.throttle,
      brake: this.latest.brake,
      buttons: this.latest.buttons,
    });
    this.seq = (this.seq + 1) >>> 0;
    this.dirty = false;
    this.lastSentAtMs = now;
    ws.send(packet);
  }

  private startSendLoop(): void {
    if (this.sendTimer !== null) return;
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.sendTimer = window.setInterval(() => {
      this.flushNow(false);
    }, 8);
  }

  private sendPing(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        type: "ping",
        t: performance.now(),
        ...(this.lastMeasuredRtt !== null ? { rttMs: this.lastMeasuredRtt } : {}),
      })
    );
  }

  private clearTimers(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.sendTimer !== null) {
      window.clearInterval(this.sendTimer);
      this.sendTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
