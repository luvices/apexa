/**
 * Lightweight 30-second RTT telemetry chart rendered on HTML5 Canvas.
 */

export interface RttSample {
  t: number; // -30..0 seconds relative to now
  ms: number;
}

export function drawTelemetryChart(
  canvas: HTMLCanvasElement,
  samples: RttSample[]
): void {
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);

  const w = rect.width;
  const h = rect.height;
  const padL = 34;
  const padR = 10;
  const padT = 10;
  const padB = 22;
  const plotW = Math.max(10, w - padL - padR);
  const plotH = Math.max(10, h - padT - padB);

  ctx.clearRect(0, 0, w, h);

  const maxObserved = samples.reduce((acc, s) => Math.max(acc, s.ms), 0);
  const yMax = Math.max(60, Math.ceil(maxObserved / 20) * 20);

  const xForTime = (tRel: number) => padL + ((tRel + 30) / 30) * plotW;
  const yForMs = (ms: number) =>
    padT + plotH - (Math.min(yMax, Math.max(0, ms)) / yMax) * plotH;

  // Grid lines
  ctx.lineWidth = 1;
  ctx.font = '600 10px Rajdhani, "Segoe UI", sans-serif';
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";

  const step = yMax <= 60 ? 20 : 40;
  for (let ms = 0; ms <= yMax; ms += step) {
    const y = Math.round(yForMs(ms)) + 0.5;
    ctx.strokeStyle = "#2A2F36";
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();

    ctx.fillStyle = "#8B95A1";
    ctx.fillText(`${ms}`, padL - 6, y);
  }

  // 40 ms p95 warning threshold line
  if (yMax >= 40) {
    const y40 = Math.round(yForMs(40)) + 0.5;
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "rgba(245, 165, 36, 0.7)";
    ctx.beginPath();
    ctx.moveTo(padL, y40);
    ctx.lineTo(w - padR, y40);
    ctx.stroke();
    ctx.restore();
  }

  // X axis labels
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#8B95A1";
  for (const sec of [-30, -20, -10, 0]) {
    ctx.fillText(sec === 0 ? "now" : `${sec}s`, xForTime(sec), padT + plotH + 6);
  }

  if (samples.length === 0) {
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#8B95A1";
    ctx.font = '500 12px Inter, "Segoe UI", sans-serif';
    ctx.fillText("Waiting for RTT samples...", padL + plotW / 2, padT + plotH / 2);
    ctx.restore();
    return;
  }

  // Fill gradient under RTT curve
  ctx.beginPath();
  samples.forEach((s, idx) => {
    const x = xForTime(s.t);
    const y = yForMs(s.ms);
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });

  ctx.strokeStyle = "#22D3EE";
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.stroke();

  const last = samples[samples.length - 1];
  const first = samples[0];
  ctx.lineTo(xForTime(last.t), padT + plotH);
  ctx.lineTo(xForTime(first.t), padT + plotH);
  ctx.closePath();

  const grad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
  grad.addColorStop(0, "rgba(34, 211, 238, 0.24)");
  grad.addColorStop(1, "rgba(34, 211, 238, 0.0)");
  ctx.fillStyle = grad;
  ctx.fill();

  // Active endpoint dot and current value tag
  const endX = xForTime(last.t);
  const endY = yForMs(last.ms);
  ctx.fillStyle = last.ms > 40 ? "#F5A524" : "#22D3EE";
  ctx.beginPath();
  ctx.arc(endX, endY, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}
