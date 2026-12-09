# Architectural Decisions (Apexa MVP)

This document records design and implementation decisions made during the build of Apexa MVP.

## 1. Duplicate Token Connection Policy
- **Decision:** Replace the active session when a new connection authenticates with the current pairing token.
- **Behavior:** Upon valid `hello` from a new client, the server resets virtual controller inputs to neutral, closes the previous WebSocket with close code `4002` (`replaced`), and promotes the new socket. Invalid tokens are immediately rejected with `error` (`bad_token`) and close code `4001`.
- **Rationale:** Mobile browsers often drop and auto-reconnect faster than a 300 ms fail-safe timeout on brief Wi-Fi glitches. Replacing the old session prevents the user from being locked out by a stale zombie socket.

## 2. Binary State Frame & Button Bitmask
- **Decision:** Use a fixed 10-byte little-endian binary frame (`<IhBBH`) for live controller input.
- **Layout:** `seq` (`uint32`, 4B) + `steer` (`int16`, 2B, `-32768..32767`) + `throttle` (`uint8`, 1B, `0..255`) + `brake` (`uint8`, 1B, `0..255`) + `buttons` (`uint16`, 2B).
- **Button Bitmask:**
  - `bit 0`: Shift Up (RB)
  - `bit 1`: Shift Down (LB)
  - `bit 2`: DRS (A)
  - `bit 3`: Look Back (R3)
  - `bit 4`: Pit/Pause (Start)
  - `bit 5`: Menu (Back)
  - `bit 6`: Free Button 1 (X)
  - `bit 7`: Free Button 2 (Y)
  - `bits 8..15`: Reserved
- **Stale Packet Filtering:** Server accepts a packet only when `last_seq is None` or `0 < ((seq - last_seq) & 0xFFFFFFFF) < 0x80000000`, safely handling `uint32` wrap-around while dropping duplicates and out-of-order frames.

## 3. Dual-Port Network & Origin Boundary
- **Decision:** Keep two strictly separated `aiohttp` listeners in a single Python asyncio process:
  - Port `8443` (HTTPS + WSS, bound to `0.0.0.0`): serves only controller UI (`/c`), static `/assets/*`, and `/ws/controller`. Enforces `TCP_NODELAY=1`, disables `permessage-deflate` (`compress=0`), and validates the `Origin` header against active LAN IPs, `localhost`, and `127.0.0.1` on the controller port.
  - Port `8080` (HTTP + WS, bound strictly to `127.0.0.1`): serves the local PC dashboard (`/`) and its control/telemetry APIs so configuration and token controls are never exposed to the LAN.

## 4. Self-Signed TLS Certificates
- **Decision:** Store auto-generated self-signed TLS certificates in `.apexa/certs/` (`cert.pem`, `key.pem`), excluded from Git via `.gitignore`.
- **SAN Management:** Every certificate includes `localhost`, `127.0.0.1`, and all detected LAN IPv4 addresses in Subject Alternative Names (SAN). On startup, if the certificate is missing, within 7 days of expiration, or missing any currently active LAN IP from its SAN, it is regenerated automatically.

## 5. Multi-Controller-Ready Session Architecture
- **Decision:** Wrap per-controller state, sequence tracking, fail-safe timing, and virtual gamepad binding inside `ControllerSession` managed by `SessionManager`, keyed by `controller_id`.
- **MVP Scope:** `max_controllers` is set to `1` for MVP while keeping the internal structure clean for future multi-controller expansion.

## 6. Offline-First Typography
- **Decision:** Bundle `@fontsource/rajdhani` and `@fontsource/inter` directly inside the Vite static build with system font fallbacks, rather than loading from an external CDN.
- **Rationale:** Ensures consistent motorsport typography even when the PC acts as an isolated local Wi-Fi hotspot without internet access.

## 7. Python Virtual Environment Preference
- **Decision:** Support Python 3.11+ and prefer `py -3.11` when initializing `.venv` on Windows.
- **Rationale:** Avoids binary wheel gaps on newer Python patch releases for native dependencies such as `vgamepad` and `aiohttp`.

## 8. `vgamepad` Installation & Virtual Device Lifecycle
- **Decision:** Set `VGAMEPAD_SKIP_VIGEMBUS_INSTALL=true` during automated `pip install` (`run.bat` and docs), and verify ViGEmBus availability safely at runtime.
- **Rationale:** `vgamepad`'s `setup.py` runs a slow registry scan for an older ViGEmBus display string and can launch an interactive `msiexec` installer that blocks non-interactive setups even when ViGEmBus 1.22+ is already installed. Runtime detection in `server/gamepad.py` handles missing drivers cleanly and displays install instructions in the dashboard.
- **Device Lifecycle:** Instantiate virtual Xbox 360 slot 1 when the server starts (if ViGEmBus is present) and reset inputs to neutral on disconnect, session replacement, or token rotation rather than unplugging and re-plugging the virtual USB device on every brief Wi-Fi reconnect.

## 9. Horizontal Cockpit, Dual-Action Pedal Rocker & Laptop Layout Configurator
- **Decision:** Default to a horizontal landscape cockpit where the right-thumb pedal is a dual-action vertical rocker (drag up for Gas, drag down for Brake, snap to 0 on release), while keeping Split Pedals available as a selectable preset.
- **Layout Ownership:** Layout positioning, sizing, and visibility are configured on the PC dashboard (`127.0.0.1:8080`) and pushed live over WebSocket to the phone (`/c`), keeping the mobile screen uncluttered during driving. Custom layouts persist locally in `.apexa/layout.json` (gitignored) so the repository stays clean.
- **Fail-Safe Watchdog:** A 50 ms server watchdog loop resets all virtual gamepad axes and buttons to neutral if no valid state packet arrives within 300 ms, even if the WebSocket TCP connection has not yet closed.

## 10. Virtual Landscape Rotation & Future Hosted UI (`apexa.luvices.com`)
- **Virtual Landscape:** When the phone viewport is portrait (`innerHeight > innerWidth`, e.g., when iOS/Android portrait rotation lock is active), the controller shell rotates 90 degrees into a horizontal cockpit automatically, aligns `CockpitInputController` pointer axes (`clientX` vs `clientY`), and passes the virtual screen angle to `ComplementaryWheelEstimator` so steering and pedals remain accurate without toggling OS rotation lock.
- **Hosted Frontend Support:** The controller frontend accepts an optional `?host=<ip:port>` target for WebSocket connections (defaulting to `location.host`), and the server supports `APEXA_ALLOWED_ORIGINS` so a future hosted frontend (such as `https://apexa.luvices.com`) can pair with the local Windows server over LAN WSS without weakening local origin checks by default.



