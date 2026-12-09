/**
 * Gravity-vector + gyroscope complementary filter with orientation rotation
 * and automatic iOS/Android axis-sign calibration.
 */

export type MotionPermissionState = "granted" | "denied" | "unsupported";

export function wrapAngleDelta(deltaDeg: number): number {
  let d = ((deltaDeg + 180) % 360 + 360) % 360 - 180;
  if (d === -180 && deltaDeg > 0) d = 180;
  return d;
}

export function getScreenOrientationAngle(): number {
  if (typeof screen !== "undefined" && screen.orientation && typeof screen.orientation.angle === "number") {
    return screen.orientation.angle;
  }
  const win = typeof window !== "undefined" ? (window as unknown as { orientation?: number }) : undefined;
  if (win && typeof win.orientation === "number") {
    return win.orientation;
  }
  return 0;
}

export function rotateGravityToScreen(
  ax: number,
  ay: number,
  screenAngle: number
): { gx: number; gy: number } {
  const norm = ((Math.round(screenAngle / 90) * 90) % 360 + 360) % 360;
  switch (norm) {
    case 90:
      return { gx: -ay + 0, gy: ax + 0 };
    case 180:
      return { gx: -ax + 0, gy: -ay + 0 };
    case 270:
      return { gx: ay + 0, gy: -ax + 0 };
    default:
      return { gx: ax + 0, gy: ay + 0 };
  }
}

export function computeAccelAngleDeg(
  ax: number,
  ay: number,
  screenAngle: number
): number {
  const { gx, gy } = rotateGravityToScreen(ax, ay, screenAngle);
  return Math.atan2(gx, gy) * (180 / Math.PI);
}

export async function requestMotionPermission(): Promise<MotionPermissionState> {
  if (typeof window === "undefined" || typeof DeviceMotionEvent === "undefined") {
    return "unsupported";
  }

  const dme = DeviceMotionEvent as unknown as {
    requestPermission?: () => Promise<"granted" | "denied">;
  };

  if (typeof dme.requestPermission === "function") {
    try {
      const result = await dme.requestPermission();
      return result === "granted" ? "granted" : "denied";
    } catch {
      return "denied";
    }
  }

  return "granted";
}

export class ComplementaryWheelEstimator {
  private fusedDeg = 0;
  private initialized = false;
  private lastTimestampMs = 0;
  private lastScreenAngle = 0;

  private zeroOffsetDeg = 0;
  private accelSign: 1 | -1 = 1;
  private gyroSign: 1 | -1 = 1;

  private calibrating = false;
  private lastAccelDeg = 0;
  private calibStartAccelDeg = 0;
  private calibGyroAccumDeg = 0;

  public hasGyro = false;
  public hasAccel = false;

  reset(): void {
    this.fusedDeg = 0;
    this.initialized = false;
    this.lastTimestampMs = 0;
    this.calibrating = false;
    this.lastAccelDeg = 0;
    this.calibStartAccelDeg = 0;
    this.calibGyroAccumDeg = 0;
  }

  recenter(): void {
    this.zeroOffsetDeg = this.fusedDeg;
  }

  startRightTiltCalibration(): void {
    const anchor = this.initialized ? this.lastAccelDeg : this.fusedDeg;
    this.zeroOffsetDeg = anchor;
    this.calibStartAccelDeg = anchor;
    this.calibGyroAccumDeg = 0;
    this.calibrating = true;
  }

  getCalibrationRawDeltaDeg(): number {
    if (this.calibrating) {
      return wrapAngleDelta(this.lastAccelDeg - this.calibStartAccelDeg);
    }
    return wrapAngleDelta(this.fusedDeg - this.calibStartAccelDeg);
  }

  completeRightTiltCalibration(minTiltDeg = 12): {
    ok: boolean;
    deltaDeg: number;
    accelSign: 1 | -1;
    gyroSign: 1 | -1;
  } {
    const rawDelta = this.getCalibrationRawDeltaDeg();
    if (Math.abs(rawDelta) < minTiltDeg) {
      return {
        ok: false,
        deltaDeg: rawDelta,
        accelSign: this.accelSign,
        gyroSign: this.gyroSign,
      };
    }

    this.accelSign = rawDelta >= 0 ? 1 : -1;
    if (Math.abs(this.calibGyroAccumDeg) >= 3) {
      this.gyroSign = this.calibGyroAccumDeg * rawDelta >= 0 ? 1 : -1;
    }
    this.calibrating = false;
    this.fusedDeg = this.lastAccelDeg;

    return {
      ok: true,
      deltaDeg: Math.abs(rawDelta),
      accelSign: this.accelSign,
      gyroSign: this.gyroSign,
    };
  }

  processMotion(
    ax: number,
    ay: number,
    gyroAlphaDegPerSec: number | null,
    timestampMs: number,
    screenAngle: number
  ): number {
    if (!Number.isFinite(ax) || !Number.isFinite(ay)) {
      return this.getSteerDeg();
    }

    this.hasAccel = true;
    const thetaAccel = computeAccelAngleDeg(ax, ay, screenAngle);
    this.lastAccelDeg = thetaAccel;

    // Re-anchor smoothly if orientation rotated (e.g. landscape-left <-> landscape-right)
    if (!this.initialized || screenAngle !== this.lastScreenAngle) {
      this.fusedDeg = thetaAccel;
      this.initialized = true;
      this.lastTimestampMs = timestampMs;
      this.lastScreenAngle = screenAngle;
      return this.getSteerDeg();
    }

    const dt = (timestampMs - this.lastTimestampMs) / 1000;
    this.lastTimestampMs = timestampMs;

    if (dt > 0 && dt <= 0.1) {
      if (gyroAlphaDegPerSec !== null && Number.isFinite(gyroAlphaDegPerSec)) {
        this.hasGyro = true;
        if (this.calibrating) {
          this.calibGyroAccumDeg += gyroAlphaDegPerSec * dt;
          // While calibrating signs, keep fusedDeg aligned with accel so opposing gyro polarity cannot fight sign detection
          this.fusedDeg = thetaAccel;
        } else {
          const predicted = this.fusedDeg + gyroAlphaDegPerSec * this.gyroSign * dt;
          const diff = wrapAngleDelta(thetaAccel - predicted);
          this.fusedDeg = wrapAngleDelta(predicted + 0.02 * diff);
        }
      } else {
        const diff = wrapAngleDelta(thetaAccel - this.fusedDeg);
        this.fusedDeg = wrapAngleDelta(this.fusedDeg + 0.2 * diff);
      }
    }

    return this.getSteerDeg();
  }

  getSteerDeg(): number {
    return wrapAngleDelta(this.fusedDeg - this.zeroOffsetDeg) * this.accelSign;
  }

  getSigns(): { accelSign: 1 | -1; gyroSign: 1 | -1 } {
    return { accelSign: this.accelSign, gyroSign: this.gyroSign };
  }

  setSigns(accelSign: 1 | -1, gyroSign: 1 | -1): void {
    this.accelSign = accelSign;
    this.gyroSign = gyroSign;
  }
}
