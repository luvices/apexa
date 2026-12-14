<p align="center">
  <img src="assets/brand/apexa-readme-banner.png" alt="Apexa - Find your apex." width="100%" />
</p>

<p align="center">
  Turn your smartphone into a low-latency virtual Xbox 360 racing wheel and analog pedal cockpit for Windows racing games. No mobile app install required.
</p>

---

## Screenshots

| PC Dashboard | Phone Horizontal Cockpit |
| :---: | :---: |
| ![Apexa PC Dashboard](docs/screenshots/dashboard.png) | ![Apexa Phone Cockpit](docs/screenshots/controller-drive.png) |

## Features

- **Under-30-second QR pairing:** Auto-detects Windows LAN adapters, generates a self-signed TLS certificate with matching SANs, and serves an instant QR code with a 128-bit pairing token.
- **Xbox 360 virtual controller:** Powered by `vgamepad` + ViGEmBus with configurable button/axis bindings in [`server/config/mapping.json`](server/config/mapping.json) and diff-only updates.
- **Complementary gyro steering + One Euro Filter:** Fuses gravity vector (`accelerationIncludingGravity` rotated by screen orientation) with `rotationRate` and calibrates axis polarity automatically across iOS and Android.
- **Horizontal cockpit even with rotation lock on:** Auto-rotates into landscape when the phone is portrait-locked, with an analog **Gas (slide up) / Brake (slide down)** rocker or split pedals, 4+ finger multi-touch Pointer Events, screen wake lock, and double-tap zoom prevention.
- **PC-side layout configurator & live tuning:** Drag button positions, switch pedal presets, and tune steering range, deadzone, curve, and smoothing live without restarting.
- **300 ms fail-safe & local-only dashboard:** Dashboard (`127.0.0.1:8080`) never binds to LAN; controller (`0.0.0.0:8443`) enforces `Origin` validation, `TCP_NODELAY`, disabled `permessage-deflate`, stale `seq` drop, and automatic neutral reset within 300 ms on packet loss.

## Installation & Usage

See [docs/SETUP.md](docs/SETUP.md) for the complete under-5-minute guide.

Quick start on Windows 10/11 (with ViGEmBus installed, Python 3.11+, and Node.js 18+):

```powershell
.\run.bat
```

1. Dashboard opens at `http://127.0.0.1:8080`.
2. Scan the QR code on your phone, accept the local HTTPS warning, and tap **Mulai**.
3. Hold the phone level, tap **Center**, tilt right ~25 degrees, and tap **Selesai**.
4. Test inputs in `joy.cpl` (`Win + R` -> `joy.cpl`) or launch your racing game.

## Default Xbox 360 Mapping

| Phone Control | Xbox 360 Output |
| --- | --- |
| Gyro Tilt Steering | Left Stick X |
| Gas (Rocker Up / Right Pedal) | Right Trigger (analog) |
| Brake (Rocker Down / Left Pedal) | Left Trigger (analog) |
| Shift Up / Shift Down | RB / LB |
| DRS | A |
| Look Back | R3 |
| Pit / Pause | Start |
| Menu | Back |
| Btn 1 / Btn 2 | X / Y |

## Troubleshooting

- **Certificate warning on phone:** Motion sensors require HTTPS. Accept the local self-signed certificate prompt on first visit (`Show Details -> visit this website` on iOS; `Advanced -> Proceed` on Android).
- **Phone cannot reach QR URL (timeout):** Allow inbound TCP port `8443` in Windows Firewall on Private networks, and verify the **Network adapter** dropdown selects your Wi-Fi/Ethernet IP rather than a VPN/WSL/VirtualBox adapter.
- **ViGEmBus shows "Unavailable" or "Disabled":** Install the Nefarius ViGEmBus driver, or open **Device Manager -> System devices**, enable **Nefarius Virtual Gamepad Emulation Bus**, and restart Apexa.
- **`pip install vgamepad` stalls during manual install:** Set `$env:VGAMEPAD_SKIP_VIGEMBUS_INSTALL = "true"` before running `pip install -r requirements.txt`.
- **High latency (> 40 ms p95):** Connect both PC and phone to 5 GHz Wi-Fi (avoid 2.4 GHz), or enable **Windows Mobile Hotspot** on your PC and connect your phone directly to it.

## Known Limitations

- **Windows 10/11 only** (relies on ViGEmBus).
- **Single-controller active slot** in MVP (`max_controllers=1`).
- **iOS Safari fullscreen:** Safari tabs do not expose the browser Fullscreen API; use **Share -> Add to Home Screen** on iOS for full-screen driving.
- **Anti-cheat:** Some online multiplayer games block virtual controller drivers. Test in offline modes first.

## Documentation & License

- [Setup Guide (SETUP.md)](docs/SETUP.md)
- [Brand Guidelines (BRAND.md)](docs/BRAND.md)
- [Architectural Decisions (DECISIONS.md)](docs/DECISIONS.md)
- [Product Requirements (PRD.md)](docs/PRD.md)
- Licensed under the [MIT License](LICENSE).
