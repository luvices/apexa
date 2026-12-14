# Apexa Setup Guide

Set up Apexa from scratch on Windows 10/11 and start driving in under 5 minutes.

## Prerequisites

- **PC:** Windows 10 or Windows 11 (64-bit)
- **Python:** 3.11+ (3.11 recommended)
- **Node.js:** 18+ (required once to build the frontend bundle)
- **Phone:** iOS 16+ (Safari) or modern Android (Chrome) on the same 5 GHz Wi-Fi network as your PC

---

## Step 1: Install ViGEmBus Driver

Apexa emulates a standard Xbox 360 controller using the **Nefarius ViGEmBus** kernel driver.

1. Download the latest `ViGEmBusSetup_x64.msi` from the official Nefarius ViGEmBus GitHub releases page.
2. Run the installer and complete setup.
3. If you already had ViGEmBus installed previously, verify it is enabled:
   - Open **Device Manager** -> **System devices** -> right-click **Nefarius Virtual Gamepad Emulation Bus** -> ensure it is **Enabled** (not Disabled).

---

## Step 2: Install & Launch Apexa

### Option A: One-Click Launcher (`run.bat`)

Double-click `run.bat` (or run `.\run.bat` in PowerShell). On first run it automatically:
1. Creates `.venv` (preferring Python 3.11 if installed).
2. Installs Python dependencies (`VGAMEPAD_SKIP_VIGEMBUS_INSTALL=true` to avoid redundant driver prompts).
3. Installs web dependencies and builds `web/dist`.
4. Starts the server and opens the PC Dashboard at `http://127.0.0.1:8080`.

### Option B: Manual Setup

```powershell
py -3.11 -m venv .venv
$env:VGAMEPAD_SKIP_VIGEMBUS_INSTALL = "true"
.\.venv\Scripts\python.exe -m pip install -r requirements.txt

cd web
npm install
npm run build
cd ..

.\.venv\Scripts\python.exe -m server.main
```

---

## Step 3: Allow Windows Firewall (Port 8443)

When Windows Firewall prompts for Python network access on **Private networks**, click **Allow access**.

If your phone times out loading the QR link, add a firewall rule manually in an elevated PowerShell:

```powershell
New-NetFirewallRule -DisplayName "Apexa Controller HTTPS" -Direction Inbound -Protocol TCP -LocalPort 8443 -Action Allow -Profile Private
```

---

## Step 4: Connect Your Phone

1. Check the **ViGEmBus** card on the PC Dashboard (`http://127.0.0.1:8080`) shows green **OK**.
2. In **Network adapter**, select your active Wi-Fi or Ethernet LAN IP (avoid VPN or virtual WSL/Hyper-V adapters).
3. Scan the QR code using your phone camera and open the link.
4. **Accept the local HTTPS certificate warning** (required because browser motion sensors only run over HTTPS):
   - **iOS Safari:** Tap **Show Details** -> **visit this website** -> **Visit Website**.
   - **Android Chrome:** Tap **Advanced** -> **Proceed to <IP> (unsafe)**.
5. Tap **Mulai** to grant motion sensor permission, enable screen wake lock, and enter fullscreen.
6. Hold the phone straight horizontally, tap **Center**, tilt right ~25 degrees, and tap **Selesai** to finish auto-direction calibration.

> **Tip for iPhone:** Safari tabs hide fullscreen APIs. Tap **Share -> Add to Home Screen** and launch Apexa from your Home Screen for a full-screen cockpit without the browser address bar.

---

## Step 5: Verify Controller in Windows (`joy.cpl`)

1. Press **Win + R**, type `joy.cpl`, and press **Enter**.
2. Select **Controller (Xbox 360 For Windows)** and click **Properties**.
3. Tilt your phone left/right, slide the right pedal up (Gas) and down (Brake), and press buttons to verify every axis and button responds cleanly.

---

## Step 6: Recommended In-Game Settings

Configure your racing game as follows for direct, predictable steering:

| Game Setting | Recommended Value | Why |
| --- | --- | --- |
| Input Device | **Gamepad / Controller** | Apexa emulates an Xbox 360 controller, not a physical force-feedback wheel |
| Steering Deadzone | **0%** | Deadzone (`2.0 deg` default) is already handled in Apexa |
| Steering Linearity | **0 / Linear** | Non-linear curve (`-50%` to `+50%`) is tuned live from the Apexa Dashboard |
| Steering / Braking Assists | **On initially** (TC, ABS, Auto-Gear), then reduce as comfortable | Helps build rhythm before manual shifting |
| Other Physical Gamepads | **Unplugged / Turned off** | Prevents games from binding Player 1 to another controller |

Start in offline Time Trial or Practice first. Online titles with kernel anti-cheat may block virtual controller drivers.

### Recommended Dashboard Tuning Starting Points
- **Steering Range:** `60 deg` (raise to `75-90 deg` for slower road cars, `45-60 deg` for open-wheelers)
- **Deadzone:** `2.0 deg`
- **Curve Linearity:** `0%` (try `+15%` to `+25%` if straights feel twitchy)
- **Smoothing (One Euro `minCutoff`):** `1.2 Hz`
- **Motion Prediction (Advanced):** `0 ms` (keep OFF unless experimenting)
