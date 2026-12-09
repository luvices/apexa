/**
 * One Euro Filter and non-linear racing steering curve mapping.
 */

import type { ControllerConfig } from "../shared/protocol";

function smoothingFactor(dtSeconds: number, cutoffHz: number): number {
  const r = 2 * Math.PI * cutoffHz * dtSeconds;
  return r / (r + 1);
}

function exponentialSmoothing(alpha: number, current: number, prev: number): number {
  return alpha * current + (1 - alpha) * prev;
}

export class OneEuroFilter {
  private minCutoff: number;
  private beta: number;
  private readonly dCutoff: number;

  private xPrev: number | null = null;
  private dxPrev = 0;

  constructor(minCutoff = 1.2, beta = 0.02, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  setParams(minCutoff: number, beta: number): void {
    this.minCutoff = Math.max(0.1, minCutoff);
    this.beta = Math.max(0.0, beta);
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
  }

  filter(value: number, dtSeconds: number): { value: number; velocity: number } {
    if (this.xPrev === null || dtSeconds <= 0 || dtSeconds > 0.25) {
      this.xPrev = value;
      this.dxPrev = 0;
      return { value, velocity: 0 };
    }

    const aD = smoothingFactor(dtSeconds, this.dCutoff);
    const dx = (value - this.xPrev) / dtSeconds;
    const edx = exponentialSmoothing(aD, dx, this.dxPrev);

    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    const a = smoothingFactor(dtSeconds, cutoff);
    const xFiltered = exponentialSmoothing(a, value, this.xPrev);

    this.xPrev = xFiltered;
    this.dxPrev = edx;
    return { value: xFiltered, velocity: edx };
  }
}

export function mapSteeringToInt16(
  angleDeg: number,
  velocityDegPerSec: number,
  config: Pick<
    ControllerConfig,
    "rangeDeg" | "deadzoneDeg" | "curve" | "invert" | "predictionMs"
  >
): { steerInt16: number; effectiveDeg: number } {
  let deg = angleDeg;
  if (config.predictionMs > 0) {
    const predSec = Math.min(20, Math.max(0, config.predictionMs)) / 1000;
    deg += velocityDegPerSec * predSec;
  }

  if (config.invert) {
    deg = -deg;
  }

  const range = Math.max(30, Math.min(120, config.rangeDeg));
  const deadzone = Math.max(0, Math.min(8, config.deadzoneDeg));
  const absDeg = Math.abs(deg);

  if (absDeg <= deadzone) {
    return { steerInt16: 0, effectiveDeg: 0 };
  }

  const sign = deg >= 0 ? 1 : -1;
  const span = Math.max(1, range - deadzone);
  const linearNorm = Math.min(1, (absDeg - deadzone) / span);

  // curve in [-50, +50]: positive = softer near center (exponent > 1)
  const clampedCurve = Math.max(-50, Math.min(50, config.curve));
  const exp =
    clampedCurve >= 0
      ? 1 + clampedCurve / 50
      : 1 / (1 + Math.abs(clampedCurve) / 50);

  const absMagnitude = Math.pow(linearNorm, exp);
  const clampedDeg = sign * Math.min(range, absDeg);
  const rawInt = sign * Math.round(absMagnitude * 32767);
  const steerInt16 = Math.max(-32768, Math.min(32767, rawInt));

  return { steerInt16, effectiveDeg: clampedDeg };
}
