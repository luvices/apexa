# Apexa Brand Guidelines

*Find your apex.*

## 1. Brand Concept
Apexa uses **Apex Chevron**, a precision 60-degree chevron `A` with an entry speed cut on the left leg and a circular **apex node** nested at the inner clipping point. The mark pairs with a custom geometric lowercase wordmark (`pexa`) sharing consistent stroke weight.

## 2. Color Palette

| Token | Hex | RGB | Role |
| --- | --- | --- | --- |
| Background | `#0A0B0D` | `10, 11, 13` | Primary canvas and app icon tile |
| Surface | `#14171B` | `20, 23, 27` | Cards and panels |
| Surface Elevated | `#1C2026` | `28, 32, 38` | Controls and telemetry tiles |
| Border | `#2A2F36` | `42, 47, 54` | Hairline structural separators |
| Text Primary | `#F2F4F7` | `242, 244, 247` | Wordmark on dark, primary copy |
| Text Secondary | `#8B95A1` | `139, 149, 161` | Labels and captions |
| **Apex Orange** | `#FF5A1F` | `255, 90, 31` | Brand chevron mark and primary action |
| Telemetry Cyan | `#22D3EE` | `34, 211, 238` | Live telemetry numbers and graphs |
| Success / Warning / Error | `#22C55E` / `#F5A524` / `#F04438` | - | Connection and latency status |

## 3. Typography
- **Display & Telemetry Numbers:** `Rajdhani` (weights 500, 600, 700), `font-variant-numeric: tabular-nums` on live readouts.
- **UI Body:** `Inter` (weights 400, 500, 600), with Windows/iOS/Android system sans-serif fallbacks.

## 4. Clear Space & Minimum Size
- **Clear space:** Maintain a minimum margin of `0.5x` the symbol height (`128` units on the `256` grid) around all sides of the symbol or horizontal lockup.
- **Minimum sizes:**
  - Standard symbol (`apexa-symbol-color.svg`): `24 px` minimum.
  - Small-size cut (`apexa-symbol-small.svg` / `favicon.svg`): `16 px` minimum.
  - Horizontal lockup (`apexa-logo-horizontal-*.svg`): `96 px` width minimum.

## 5. Approved Variants & Backgrounds
- **Dark backgrounds (`#0A0B0D`, `#14171B`):** Use `apexa-logo-horizontal-dark.svg` or `apexa-symbol-color.svg`.
- **Light backgrounds (`#FFFFFF`, `#F2F4F7`):** Use `apexa-logo-horizontal-light.svg` or `apexa-symbol-color.svg`.
- **Monochrome print / single-ink:** Use `*-black.svg` (`#000000`) or `*-white.svg` (`#FFFFFF`).
- **PWA / App Tiles:** `icon-192.png`, `icon-512.png`, `maskable-512.png`, and `apple-touch-icon.png` place the orange small-size cut on `#0A0B0D` with safe padding.

## 6. Misuse (Do Not)
- Do not stretch, skew, or rotate the lockup or symbol.
- Do not add drop shadows, outer glows, bevels, or gradients to the mark.
- Do not place the dark-mode horizontal lockup (`#F2F4F7` text) on light backgrounds or the light-mode lockup on dark backgrounds.
- Do not replace the custom geometric `pexa` letterforms with an unedited system font in brand assets.
- Do not combine Apexa marks with third-party racing game or motorsport team logos.

## 7. Asset Inventory
- `assets/brand/apexa-symbol-color.svg` — Master color symbol
- `assets/brand/apexa-symbol-small.svg` — Small-size optical cut (`16-24 px`)
- `assets/brand/apexa-symbol-black.svg` / `apexa-symbol-white.svg` — Monochrome symbols
- `assets/brand/apexa-logo-horizontal-dark.svg` / `apexa-logo-horizontal-light.svg` — Full color lockups
- `assets/brand/apexa-logo-horizontal-black.svg` / `apexa-logo-horizontal-white.svg` — Monochrome lockups
- `assets/brand/apexa-readme-banner.svg` / `.png` — Repository README banner (`1280x360`)
- `assets/brand/apexa-social-preview.svg` / `.png` — Social preview image (`1280x640`)
- `web/public/` — `favicon.ico`, `favicon.svg`, `favicon-16.png`, `favicon-32.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `maskable-512.png`, `site.webmanifest`
