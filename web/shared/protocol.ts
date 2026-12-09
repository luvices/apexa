export const PROTOCOL_VERSION = 1;
export const STATE_PACKET_SIZE = 10;

export const ButtonMask = {
  NONE: 0,
  SHIFT_UP: 1 << 0,
  SHIFT_DOWN: 1 << 1,
  DRS: 1 << 2,
  LOOK_BACK: 1 << 3,
  PIT_PAUSE: 1 << 4,
  MENU: 1 << 5,
  BTN_1: 1 << 6,
  BTN_2: 1 << 7,
} as const;

export interface ControllerConfig {
  rangeDeg: number;
  deadzoneDeg: number;
  curve: number;
  minCutoff: number;
  beta: number;
  invert: boolean;
  predictionMs: number;
}

export type LayoutItemId =
  | "wheel_hud"
  | "rocker_pedal"
  | "brake_pedal"
  | "gas_pedal"
  | "shift_up"
  | "shift_down"
  | "drs"
  | "look_back"
  | "pit_pause"
  | "menu"
  | "btn_1"
  | "btn_2";

export interface LayoutItemRect {
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
}

export type PedalMode = "rocker" | "split";

export interface ControllerLayout {
  preset: "rocker" | "split" | "custom";
  pedalMode: PedalMode;
  items: Record<LayoutItemId, LayoutItemRect>;
}

export interface ControllerState {
  seq: number;
  steer: number; // -32768..32767
  throttle: number; // 0..255
  brake: number; // 0..255
  buttons: number; // uint16 bitmask
}

export interface NetworkInterfaceInfo {
  name: string;
  ip: string;
  is_primary: boolean;
}

export interface DashboardSnapshot {
  type: "snapshot";
  serverStatus: "ok" | "error";
  lanPort: number;
  selectedIp: string;
  interfaces: NetworkInterfaceInfo[];
  connectUrl: string;
  qrSvg: string;
  controller: {
    connected: boolean;
    controllerId: number | null;
    deviceName: string | null;
    rttMs: number | null;
    lastSeq: number | null;
  };
  vigem: {
    available: boolean;
    status: "ok" | "missing_driver" | "error";
    error: string | null;
  };
  inputPreview: {
    steer: number;
    throttle: number;
    brake: number;
    buttons: number;
  };
  telemetry: {
    rttSamples: Array<{ t: number; ms: number }>;
    p50Ms: number | null;
    p95Ms: number | null;
    jitterMs: number | null;
    packetRateHz: number;
  };
  config: ControllerConfig;
  layout: ControllerLayout;
}

export function encodeState(state: ControllerState): ArrayBuffer {
  const buf = new ArrayBuffer(STATE_PACKET_SIZE);
  const view = new DataView(buf);
  const steer = Math.max(-32768, Math.min(32767, Math.round(state.steer)));
  const throttle = Math.max(0, Math.min(255, Math.round(state.throttle)));
  const brake = Math.max(0, Math.min(255, Math.round(state.brake)));

  view.setUint32(0, state.seq >>> 0, true);
  view.setInt16(4, steer, true);
  view.setUint8(6, throttle);
  view.setUint8(7, brake);
  view.setUint16(8, state.buttons & 0xffff, true);
  return buf;
}

export function decodeState(buf: ArrayBuffer): ControllerState {
  if (buf.byteLength !== STATE_PACKET_SIZE) {
    throw new Error(`Expected ${STATE_PACKET_SIZE} bytes, got ${buf.byteLength}`);
  }
  const view = new DataView(buf);
  return {
    seq: view.getUint32(0, true),
    steer: view.getInt16(4, true),
    throttle: view.getUint8(6),
    brake: view.getUint8(7),
    buttons: view.getUint16(8, true),
  };
}
