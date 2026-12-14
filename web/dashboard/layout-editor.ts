import type {
  ControllerLayout,
  LayoutItemId,
  LayoutItemRect,
  PedalMode,
} from "../shared/protocol";

const ITEM_META: Record<
  LayoutItemId,
  { label: string; sub: string; kind: "wheel" | "pedal" | "button" }
> = {
  wheel_hud: { label: "Wheel HUD", sub: "GYRO", kind: "wheel" },
  rocker_pedal: { label: "Gas ↑ / Brake ↓", sub: "ROCKER", kind: "pedal" },
  brake_pedal: { label: "Brake", sub: "LT", kind: "pedal" },
  gas_pedal: { label: "Gas", sub: "RT", kind: "pedal" },
  shift_up: { label: "Shift Up", sub: "RB", kind: "button" },
  shift_down: { label: "Shift Dn", sub: "LB", kind: "button" },
  drs: { label: "DRS", sub: "A", kind: "button" },
  look_back: { label: "Look Bk", sub: "R3", kind: "button" },
  pit_pause: { label: "Pit", sub: "START", kind: "button" },
  menu: { label: "Menu", sub: "BACK", kind: "button" },
  btn_1: { label: "Btn 1", sub: "X", kind: "button" },
  btn_2: { label: "Btn 2", sub: "Y", kind: "button" },
};

const ALL_IDS = Object.keys(ITEM_META) as LayoutItemId[];

export class DashboardLayoutEditor {
  private readonly canvasEl: HTMLElement;
  private readonly presetRockerBtn: HTMLButtonElement;
  private readonly presetSplitBtn: HTMLButtonElement;
  private readonly resetBtn: HTMLButtonElement;
  private readonly inspectorLabelEl: HTMLElement;
  private readonly sizeButtons: NodeListOf<HTMLButtonElement>;
  private readonly toggleVisBtn: HTMLButtonElement;
  private readonly onSave: (layout: ControllerLayout) => Promise<void>;

  private layout: ControllerLayout | null = null;
  private selectedId: LayoutItemId = "drs";
  private draggingId: LayoutItemId | null = null;
  private dragOffsetX = 0;
  private dragOffsetY = 0;

  constructor(
    root: HTMLElement,
    onSave: (layout: ControllerLayout) => Promise<void>
  ) {
    this.onSave = onSave;
    this.canvasEl = root.querySelector("#layout-canvas")!;
    this.presetRockerBtn = root.querySelector("#preset-rocker-btn")!;
    this.presetSplitBtn = root.querySelector("#preset-split-btn")!;
    this.resetBtn = root.querySelector("#layout-reset-btn")!;
    this.inspectorLabelEl = root.querySelector("#inspector-item-name")!;
    this.sizeButtons = root.querySelectorAll("[data-layout-size]");
    this.toggleVisBtn = root.querySelector("#inspector-vis-btn")!;

    this.bindEvents();
  }

  setLayout(layout: ControllerLayout): void {
    if (this.draggingId !== null) return;
    this.layout = structuredClone(layout);
    this.render();
  }

  private bindEvents(): void {
    this.presetRockerBtn.addEventListener("click", () => {
      void this.applyPreset("rocker");
    });
    this.presetSplitBtn.addEventListener("click", () => {
      void this.applyPreset("split");
    });
    this.resetBtn.addEventListener("click", () => {
      const mode: PedalMode = this.layout?.pedalMode === "split" ? "split" : "rocker";
      void this.applyPreset(mode);
    });

    for (const btn of this.sizeButtons) {
      btn.addEventListener("click", () => {
        if (!this.layout) return;
        const size = btn.dataset.layoutSize;
        const item = this.layout.items[this.selectedId];
        const meta = ITEM_META[this.selectedId];
        if (!item) return;

        if (meta.kind === "pedal") {
          if (size === "s") { item.w = 16; item.h = 62; }
          else if (size === "m") { item.w = 21; item.h = 74; }
          else { item.w = 26; item.h = 84; }
        } else if (meta.kind === "wheel") {
          if (size === "s") { item.w = 22; item.h = 42; }
          else if (size === "m") { item.w = 28; item.h = 52; }
          else { item.w = 34; item.h = 62; }
        } else {
          if (size === "s") { item.w = 10; item.h = 14; }
          else if (size === "m") { item.w = 12; item.h = 22; }
          else { item.w = 15; item.h = 28; }
        }
        item.x = Math.min(item.x, 100 - item.w);
        item.y = Math.min(item.y, 100 - item.h);
        this.layout.preset = "custom";
        this.render();
        void this.onSave(this.layout);
      });
    }

    this.toggleVisBtn.addEventListener("click", () => {
      if (!this.layout) return;
      const meta = ITEM_META[this.selectedId];
      if (meta.kind === "pedal") return;
      const item = this.layout.items[this.selectedId];
      item.visible = !item.visible;
      this.layout.preset = "custom";
      this.render();
      void this.onSave(this.layout);
    });
  }

  private async applyPreset(mode: PedalMode): Promise<void> {
    await this.onSave({
      preset: mode,
      pedalMode: mode,
      items: {} as Record<LayoutItemId, LayoutItemRect>,
    });
  }

  private isRelevantItem(id: LayoutItemId, layout: ControllerLayout): boolean {
    if (layout.pedalMode === "rocker") {
      return id !== "brake_pedal" && id !== "gas_pedal";
    }
    return id !== "rocker_pedal";
  }

  private render(): void {
    const layout = this.layout;
    if (!layout) return;

    this.presetRockerBtn.classList.toggle("is-active", layout.pedalMode === "rocker");
    this.presetSplitBtn.classList.toggle("is-active", layout.pedalMode === "split");

    this.canvasEl.innerHTML = "";

    for (const id of ALL_IDS) {
      if (!this.isRelevantItem(id, layout)) continue;
      const rect = layout.items[id];
      const meta = ITEM_META[id];

      const node = document.createElement("button");
      node.type = "button";
      node.className = `layout-node kind-${meta.kind}`;
      if (id === this.selectedId) node.classList.add("is-selected");
      if (!rect.visible) node.classList.add("is-hidden-item");

      node.style.left = `${rect.x}%`;
      node.style.top = `${rect.y}%`;
      node.style.width = `${rect.w}%`;
      node.style.height = `${rect.h}%`;
      node.innerHTML = `<span>${meta.label}</span><small>${meta.sub}</small>`;

      node.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        this.selectedId = id;
        this.draggingId = id;
        const canvasRect = this.canvasEl.getBoundingClientRect();
        const nodeRect = node.getBoundingClientRect();
        this.dragOffsetX = ev.clientX - nodeRect.left;
        this.dragOffsetY = ev.clientY - nodeRect.top;

        try {
          node.setPointerCapture(ev.pointerId);
        } catch {
          // Ignore
        }

        const onMove = (moveEv: PointerEvent) => {
          if (this.draggingId !== id || !this.layout) return;
          const item = this.layout.items[id];
          const pxLeft = moveEv.clientX - canvasRect.left - this.dragOffsetX;
          const pxTop = moveEv.clientY - canvasRect.top - this.dragOffsetY;
          const rawX = Math.round((pxLeft / Math.max(1, canvasRect.width)) * 100);
          const rawY = Math.round((pxTop / Math.max(1, canvasRect.height)) * 100);
          item.x = Math.max(0, Math.min(100 - item.w, rawX));
          item.y = Math.max(0, Math.min(100 - item.h, rawY));
          node.style.left = `${item.x}%`;
          node.style.top = `${item.y}%`;
        };

        const onEnd = () => {
          if (this.draggingId !== id) return;
          this.draggingId = null;
          node.removeEventListener("pointermove", onMove);
          node.removeEventListener("pointerup", onEnd);
          node.removeEventListener("pointercancel", onEnd);
          if (this.layout) {
            this.layout.preset = "custom";
            this.render();
            void this.onSave(this.layout);
          }
        };

        node.addEventListener("pointermove", onMove);
        node.addEventListener("pointerup", onEnd);
        node.addEventListener("pointercancel", onEnd);
      });

      this.canvasEl.appendChild(node);
    }

    const selMeta = ITEM_META[this.selectedId];
    const selRect = layout.items[this.selectedId];
    this.inspectorLabelEl.textContent = `${selMeta.label} (${selRect.x}%, ${selRect.y}%)`;
    this.toggleVisBtn.disabled = selMeta.kind === "pedal";
    this.toggleVisBtn.textContent = selRect.visible ? "Hide" : "Show";

    const activeSize =
      selMeta.kind === "pedal"
        ? selRect.w <= 17
          ? "s"
          : selRect.w <= 22
            ? "m"
            : "l"
        : selMeta.kind === "wheel"
          ? selRect.w <= 23
            ? "s"
            : selRect.w <= 29
              ? "m"
              : "l"
          : selRect.w <= 10
            ? "s"
            : selRect.w <= 13
              ? "m"
              : "l";
    for (const btn of this.sizeButtons) {
      btn.classList.toggle("is-active", btn.dataset.layoutSize === activeSize);
    }
  }
}
