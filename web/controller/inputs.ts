/**
 * Multi-touch Pointer Events input engine for Apexa Drive cockpit:
 * - Combined Gas/Brake vertical rocker (drag up = Gas, drag down = Brake, release = 0)
 * - Split vertical pedals (drag bottom-to-top = 0..255)
 * - Independent multi-pointer buttons (4+ simultaneous touches with zero stuck state)
 */

export interface RockerOutput {
  throttle: number; // 0..255
  brake: number; // 0..255
  axisNorm: number; // -1 (full brake) .. +1 (full gas)
}

/**
 * Convert normalized vertical drag offset relative to center (-1..+1, where +1 is top)
 * into analog throttle and brake (0..255) with a small center deadband.
 */
export function computeRockerPedals(
  offsetFromCenterUp: number,
  deadband = 0.08
): RockerOutput {
  const clamped = Math.max(-1, Math.min(1, offsetFromCenterUp));
  if (Math.abs(clamped) <= deadband) {
    return { throttle: 0, brake: 0, axisNorm: 0 };
  }
  const magnitude = (Math.abs(clamped) - deadband) / (1 - deadband);
  const byteVal = Math.max(0, Math.min(255, Math.round(magnitude * 255)));
  if (clamped > 0) {
    return { throttle: byteVal, brake: 0, axisNorm: magnitude };
  }
  return { throttle: 0, brake: byteVal, axisNorm: -magnitude };
}

/**
 * Convert vertical pointer position inside a split pedal track (0 = bottom, 1 = top)
 * into analog byte value 0..255.
 */
export function computeSplitPedalValue(bottomToTopNorm: number): number {
  const clamped = Math.max(0, Math.min(1, bottomToTopNorm));
  if (clamped <= 0.03) return 0;
  if (clamped >= 0.97) return 255;
  return Math.round(((clamped - 0.03) / 0.94) * 255);
}

export interface CockpitInputSnapshot {
  throttle: number;
  brake: number;
  buttons: number;
}

export type VirtualRotationDeg = 0 | 90 | -90;

export class CockpitInputController {
  private readonly onChange: (snapshot: CockpitInputSnapshot) => void;
  private readonly getRotation: () => VirtualRotationDeg;
  private readonly buttonPointers = new Map<
    number,
    { mask: number; el: HTMLElement }
  >();

  private rockerPointerId: number | null = null;
  private gasPointerId: number | null = null;
  private brakePointerId: number | null = null;

  private throttle = 0;
  private brake = 0;
  private buttons = 0;

  private onRockerVisual: ((out: RockerOutput) => void) | null = null;
  private onGasVisual: ((val: number) => void) | null = null;
  private onBrakeVisual: ((val: number) => void) | null = null;

  constructor(
    onChange: (snapshot: CockpitInputSnapshot) => void,
    getRotation: () => VirtualRotationDeg = () => 0
  ) {
    this.onChange = onChange;
    this.getRotation = getRotation;
  }

  private emit(): void {
    this.onChange({
      throttle: this.throttle,
      brake: this.brake,
      buttons: this.buttons,
    });
  }

  private recomputeButtons(): void {
    let next = 0;
    for (const entry of this.buttonPointers.values()) {
      next |= entry.mask;
    }
    if (next !== this.buttons) {
      this.buttons = next;
      this.emit();
    }
  }

  bindButton(el: HTMLElement, mask: number): void {
    el.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      try {
        el.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore if pointer capture is unsupported
      }
      this.buttonPointers.set(ev.pointerId, { mask, el });
      el.classList.add("is-pressed");
      this.recomputeButtons();
    });

    const release = (ev: PointerEvent) => {
      if (!this.buttonPointers.has(ev.pointerId)) return;
      this.buttonPointers.delete(ev.pointerId);
      const stillHeld = Array.from(this.buttonPointers.values()).some(
        (item) => item.el === el
      );
      if (!stillHeld) {
        el.classList.remove("is-pressed");
      }
      this.recomputeButtons();
    };

    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("lostpointercapture", release);
  }

  bindRockerPedal(
    el: HTMLElement,
    onVisual: (out: RockerOutput) => void
  ): void {
    this.onRockerVisual = onVisual;

    const updateFromPointer = (clientX: number, clientY: number) => {
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0 || rect.width <= 0) return;
      const rot = this.getRotation();
      let offsetUp: number;
      if (rot === 90) {
        const centerX = rect.left + rect.width / 2;
        const halfSpan = rect.width * 0.44;
        offsetUp = (clientX - centerX) / Math.max(1, halfSpan);
      } else if (rot === -90) {
        const centerX = rect.left + rect.width / 2;
        const halfSpan = rect.width * 0.44;
        offsetUp = (centerX - clientX) / Math.max(1, halfSpan);
      } else {
        const centerY = rect.top + rect.height / 2;
        const halfHeight = rect.height * 0.44;
        offsetUp = (centerY - clientY) / Math.max(1, halfHeight);
      }
      const out = computeRockerPedals(offsetUp);
      this.throttle = out.throttle;
      this.brake = out.brake;
      onVisual(out);
      this.emit();
    };

    el.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      if (this.rockerPointerId !== null) return;
      this.rockerPointerId = ev.pointerId;
      try {
        el.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore if unsupported
      }
      el.classList.add("is-engaging");
      updateFromPointer(ev.clientX, ev.clientY);
    });

    el.addEventListener("pointermove", (ev) => {
      if (ev.pointerId !== this.rockerPointerId) return;
      ev.preventDefault();
      updateFromPointer(ev.clientX, ev.clientY);
    });

    const release = (ev: PointerEvent) => {
      if (ev.pointerId !== this.rockerPointerId) return;
      this.rockerPointerId = null;
      el.classList.remove("is-engaging");
      this.throttle = 0;
      this.brake = 0;
      const neutral: RockerOutput = { throttle: 0, brake: 0, axisNorm: 0 };
      onVisual(neutral);
      this.emit();
    };

    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("lostpointercapture", release);
  }

  bindSplitPedal(
    el: HTMLElement,
    kind: "gas" | "brake",
    onVisual: (byteVal: number) => void
  ): void {
    if (kind === "gas") this.onGasVisual = onVisual;
    else this.onBrakeVisual = onVisual;

    const getPointerId = () =>
      kind === "gas" ? this.gasPointerId : this.brakePointerId;
    const setPointerId = (id: number | null) => {
      if (kind === "gas") this.gasPointerId = id;
      else this.brakePointerId = id;
    };

    const updateFromPointer = (clientX: number, clientY: number) => {
      const rect = el.getBoundingClientRect();
      if (rect.height <= 0 || rect.width <= 0) return;
      const rot = this.getRotation();
      let norm: number;
      if (rot === 90) {
        norm = (clientX - rect.left) / rect.width;
      } else if (rot === -90) {
        norm = (rect.right - clientX) / rect.width;
      } else {
        norm = (rect.bottom - clientY) / rect.height;
      }
      const val = computeSplitPedalValue(norm);
      if (kind === "gas") this.throttle = val;
      else this.brake = val;
      onVisual(val);
      this.emit();
    };

    el.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      if (getPointerId() !== null) return;
      setPointerId(ev.pointerId);
      try {
        el.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore
      }
      el.classList.add("is-engaging");
      updateFromPointer(ev.clientX, ev.clientY);
    });

    el.addEventListener("pointermove", (ev) => {
      if (ev.pointerId !== getPointerId()) return;
      ev.preventDefault();
      updateFromPointer(ev.clientX, ev.clientY);
    });

    const release = (ev: PointerEvent) => {
      if (ev.pointerId !== getPointerId()) return;
      setPointerId(null);
      el.classList.remove("is-engaging");
      if (kind === "gas") this.throttle = 0;
      else this.brake = 0;
      onVisual(0);
      this.emit();
    };

    el.addEventListener("pointerup", release);
    el.addEventListener("pointercancel", release);
    el.addEventListener("lostpointercapture", release);
  }

  releaseAll(): void {
    for (const { el } of this.buttonPointers.values()) {
      el.classList.remove("is-pressed");
    }
    this.buttonPointers.clear();
    this.rockerPointerId = null;
    this.gasPointerId = null;
    this.brakePointerId = null;
    this.throttle = 0;
    this.brake = 0;
    this.buttons = 0;
    this.onRockerVisual?.({ throttle: 0, brake: 0, axisNorm: 0 });
    this.onGasVisual?.(0);
    this.onBrakeVisual?.(0);
    this.emit();
  }
}
