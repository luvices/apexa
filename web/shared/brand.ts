/**
 * Inline SVG wordmark (`apexa`) with chevron-shaped 'a' and crisp motorsport SVG icons.
 */

export const APEXA_WORDMARK_SVG = `
<svg class="brand-wordmark" viewBox="0 0 120 32" width="108" height="28" role="img" aria-label="apexa">
  <!-- Chevron 'a' mark -->
  <path d="M3 25L12 7H17L22.5 25H17.6L16.3 20.6H9.9L8.2 25H3ZM11.3 16.6H15.2L13.5 11.1L11.3 16.6Z" fill="#FF5A1F"/>
  <path d="M1 25L7.6 12.5H10.1L4.4 25H1Z" fill="#FF5A1F" opacity="0.55"/>
  <!-- 'pexa' geometric wordmark -->
  <text x="24" y="25" fill="#F2F4F7" font-family="Rajdhani, sans-serif" font-weight="700" font-size="25" letter-spacing="0.03em">pexa</text>
</svg>
`.trim();

export const ICONS = {
  copy: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M4 13H3.5A1.5 1.5 0 0 1 2 11.5v-8A1.5 1.5 0 0 1 3.5 2h8A1.5 1.5 0 0 1 13 3.5V4"/></svg>`,
  check: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10.5l4 4 8-9"/></svg>`,
  refresh: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16.5 9.5a6.5 6.5 0 1 1-1.9-4.6L17 7.2"/><path d="M17 3.5v3.7h-3.7"/></svg>`,
  wifi: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 7.5a11 11 0 0 1 15 0"/><path d="M5.5 10.7a6.8 6.8 0 0 1 9 0"/><path d="M8.5 13.8a2.5 2.5 0 0 1 3 0"/><circle cx="10" cy="16.5" r="0.8" fill="currentColor"/></svg>`,
  alert: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.2L17.5 16.5H2.5L10 3.2Z"/><path d="M10 8.2v3.8"/><circle cx="10" cy="14.2" r="0.7" fill="currentColor"/></svg>`,
  sliders: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h12M4 10h12M4 15h12"/><circle cx="7" cy="5" r="1.5" fill="currentColor"/><circle cx="13" cy="10" r="1.5" fill="currentColor"/><circle cx="9" cy="15" r="1.5" fill="currentColor"/></svg>`,
  crosshair: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="M10 2v3M10 15v3M2 10h3M15 10h3"/></svg>`,
  close: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5L5 10"/></svg>`,
  rotatePhone: `<svg viewBox="0 0 24 24" width="36" height="36" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="2" width="10" height="18" rx="2"/><path d="M11 17h2"/><path d="M3 10a7 7 0 0 1 2-5l-1.5 1.5M21 14a7 7 0 0 1-2 5l1.5-1.5"/></svg>`,
  fullscreen: `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V3h4M17 7V3h-4M3 13v4h4M17 13v4h-4"/></svg>`,
} as const;
