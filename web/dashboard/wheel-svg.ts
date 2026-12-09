/**
 * Real-time motorsport steering wheel SVG component for the PC dashboard.
 */

export function createDashboardWheelSvg(): SVGSVGElement {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = `
    <svg class="dash-wheel-svg" viewBox="0 0 180 180" width="136" height="136" role="img" aria-label="Live steering wheel angle">
      <circle cx="90" cy="90" r="72" fill="none" stroke="#2A2F36" stroke-width="14" />
      <path d="M 42 36 A 72 72 0 0 1 138 36" fill="none" stroke="#FF5A1F" stroke-width="14" stroke-linecap="round" />
      <rect x="86" y="12" width="8" height="16" rx="2" fill="#F2F4F7" />
      <path d="M 22 90 H 66 M 114 90 H 158 M 90 114 V 158" stroke="#8B95A1" stroke-width="10" stroke-linecap="round" />
      <circle cx="90" cy="90" r="22" fill="#1C2026" stroke="#FF5A1F" stroke-width="3" />
      <circle cx="90" cy="90" r="6" fill="#22D3EE" />
    </svg>
  `.trim();
  return wrapper.firstElementChild as SVGSVGElement;
}
