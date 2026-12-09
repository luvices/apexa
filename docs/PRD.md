# Apexa – PRD & Build Spec (MVP)

*Apexa mengubah HP jadi setir dan gamepad virtual untuk game balap di PC. Dokumen ini adalah spesifikasi build untuk agent coding (Antigravity) dan disimpan di repo sebagai `docs/PRD.md`.*

## Prompt Pembuka untuk Antigravity

Paste blok ini sebagai pesan pertama, lalu lampirkan seluruh dokumen ini.

```text
Kamu adalah senior full-stack engineer sekaligus product designer. Bangun MVP produk bernama Apexa sesuai PRD terlampir. Hasilnya akan masuk repo Git publik, jadi kode, struktur, dan dokumentasinya harus rapi seperti proyek open source yang serius.

Aturan kerja:
1. Baca seluruh PRD dulu. Buat implementation plan (urutan file, library, risiko) dan tunggu persetujuan saya sebelum menulis kode.
2. Kerjakan per milestone M1 sampai M6. Tiap milestone harus bisa dijalankan dan dites sebelum lanjut. Setelah selesai, jalankan checklist test dan laporkan hasilnya (lulus atau gagal per item).
3. Pilih solusi paling sederhana yang memenuhi acceptance criteria. Jangan menambah fitur di luar scope MVP.
4. Tampilan sama pentingnya dengan fungsi. Ikuti design tokens dan spesifikasi UI secara ketat, jangan pakai tampilan default browser.
5. Latency adalah fitur utama. Jangan menambah buffering, antrean, atau library berat di jalur input.
6. Catat keputusan penting di docs/DECISIONS.md. Kalau ada hal ambigu, pilih yang paling aman dan catat asumsinya.
7. Repo wajib punya README (install, pemakaian, troubleshooting), LICENSE MIT, .gitignore, requirements.txt. Jangan pernah commit sertifikat, token, atau file pribadi. Commit kecil dengan pesan Conventional Commits.
8. Target: Windows 10/11, Python 3.11+, HP modern (iOS 16+ atau Chrome Android terbaru).

Mulai dari langkah 1: implementation plan.
```

## 1. Ringkasan Produk

**Apexa** mengubah HP (iOS/Android) jadi controller game untuk PC Windows, dengan fokus utama **setir balap** lewat gyro. User buka Apexa di PC, scan QR dengan HP, dan HP langsung terdeteksi game sebagai **Xbox 360 controller**. Tanpa install app di HP, cukup browser.

- **Tagline:** *Find your apex.* (apex = titik terbaik di tikungan)
- **Value proposition:** setup di bawah 30 detik, input terasa instan, tampilan premium ala dashboard motorsport.
- **Identitas:** wordmark huruf kecil `apexa`, huruf pertama "a" berbentuk chevron/tanjakan. Dibuat sebagai SVG sederhana.
- **Catatan hukum:** Apexa tidak berafiliasi dengan penerbit game mana pun. Jangan pakai logo atau nama merek game di UI maupun README.

## 2. Goals dan Non-Goals

### Goals MVP

- Scan QR sampai terhubung kurang dari 30 detik, tanpa konfigurasi manual.
- Steering gyro dengan latency end-to-end **p50 di bawah 20 ms** di WiFi 5 GHz yang sehat.
- Terdeteksi sebagai Xbox 360 controller dan bisa dipakai di menu maupun balapan.
- UI HP dan dashboard PC terlihat profesional dan konsisten.
- Satu pemain (1 HP), arsitektur siap multi-controller.

### Non-Goals (jangan dikerjakan di MVP)

- macOS, Linux, atau Steam Deck.
- Layout editor, workshop, akun/login, cloud, main online lewat internet.
- Force feedback sungguhan (hanya vibrate sederhana di Android).
- App native iOS/Android.
- Prediksi gerakan aktif secara default.

## 3. Arsitektur

```text
HP (browser, HTTPS)                    PC Windows (satu proses Python)
+-------------------+   wss :8443   +----------------------------------+
| sensor + sentuhan | ------------> | WebSocket handler (seq, failsafe)|
| UI controller     | <--- pong --- |   -> vgamepad -> ViGEmBus -> Game|
+-------------------+               | HTTPS static: UI controller      |
                                    +----------------------------------+
Browser PC --- http://127.0.0.1:8080 -->  Dashboard (QR, telemetri, tuning)
```

- **Dua listener:** port `8443` (HTTPS + WSS) bind ke LAN untuk HP; port `8080` (HTTP) bind **hanya 127.0.0.1** untuk dashboard, supaya pengaturan tidak bisa diakses dari jaringan.
- **Transport MVP:** WebSocket over TLS. Format pesan harus mudah dipindah ke WebRTC DataChannel nanti.
- **Keamanan:** token pairing acak 128-bit, divalidasi saat handshake. Origin dicek. Koneksi kedua dengan token yang sama ditolak atau menggantikan yang lama (pilih satu, catat di DECISIONS.md).

## 4. Tech Stack (final)

| Bagian | Pilihan |
| --- | --- |
| Server | Python 3.11+, `asyncio`, `aiohttp` (HTTP + WebSocket dalam satu library) |
| Virtual gamepad | `vgamepad` (wrapper ViGEmBus). Deteksi ViGEmBus saat start, kalau tidak ada tampilkan panduan install di dashboard |
| HTTPS | Sertifikat self-signed dibuat otomatis saat first run (`cryptography`), SAN berisi IP LAN dan `localhost` |
| QR | Dibuat di server sebagai SVG (`qrcode`) |
| Frontend | Vite + TypeScript tanpa framework berat. CSS pakai custom properties (design tokens) |
| Menjalankan | `run.bat` + `pip install -r requirements.txt`. Executable PyInstaller adalah stretch goal |

## 5. Fitur MVP

### P0 (wajib)

1. Pairing via QR berisi `https://<IP_LAN>:8443/c?t=<token>`.
2. Deteksi IP LAN otomatis (prioritaskan range private WiFi/Ethernet). Jika lebih dari satu, dashboard menampilkan dropdown dan QR ikut berubah.
3. Gyro steering dengan kalibrasi, deadzone, range, kurva, dan smoothing.
4. Pedal gas dan rem analog (bisa ditekan sebagian, bukan on/off).
5. Tombol: Shift Up, Shift Down, DRS, Pit/Pause, Look Back, dua tombol bebas, Menu.
6. Virtual Xbox 360 controller sesuai mapping di bagian 7.
7. **Fail-safe:** tidak ada paket selama 300 ms atau koneksi putus, semua input kembali netral.
8. Latency meter live (ping/pong) di HP dan dashboard.
9. Auto-reconnect di HP (exponential backoff, maksimal 2 detik).
10. Screen wake lock di HP.

### P1 (setelah semua P0 lulus)

- Mode steering alternatif: roda sentuh di layar (fallback jika sensor tidak tersedia).
- Simpan setting di `localStorage` HP.
- Preset layout *Racing* dan *Gamepad standar*.
- Haptic tap di Android.
- 2 sampai 4 HP sekaligus (tiap HP satu controller virtual).

## 6. Steering dan Latency

### Perhitungan sudut setir

1. Ambil vektor gravitasi dari `DeviceMotionEvent.accelerationIncludingGravity`, lalu putar ke frame layar dengan `screen.orientation.angle` supaya landscape kiri dan kanan sama-sama benar.
2. Sudut setir `θ = atan2(gx, gy)` dalam derajat pada bidang layar (0° saat HP tegak, miring kanan = positif). Jangan pakai `beta/gamma` dari `DeviceOrientationEvent` karena rawan gimbal lock.
3. Tanda sumbu berbeda antara iOS dan Android. Selesaikan di kalibrasi: user diminta "miringkan ke kanan", lalu tanda ditentukan otomatis. Sediakan toggle **Invert** di Settings.
4. Fusi dengan gyro (`rotationRate` pada sumbu normal layar) memakai complementary filter: `θ = 0.98·(θ_prev + ω·dt) + 0.02·θ_accel`. Ini meredam guncangan tanpa menambah lag terasa.
5. Di iOS, `DeviceMotionEvent.requestPermission()` wajib dipanggil dari tap user. Tangani status ditolak dengan pesan jelas.

### Pipeline kirim (ikuti persis)

1. Simpan hanya **nilai sensor terbaru**.
2. Kirim state tiap ±8 ms (±120 Hz) dan langsung saat tombol atau pedal berubah.
3. Tiap paket membawa `seq` (uint32). Server **membuang paket dengan seq lebih lama**. Tidak ada antrean, tidak ada retransmit state lama.
4. Server memanggil `update()` ViGEm hanya jika ada perubahan nyata.
5. `TCP_NODELAY` aktif, `permessage-deflate` mati.
6. State dikirim sebagai **binary frame** kecil. JSON hanya untuk kontrol.

### Filtering dan mapping

- **One Euro Filter** pada sudut final: `minCutoff=1.2`, `beta=0.02` (bisa dituning di dashboard).
- **Prediksi default OFF.** Flag eksperimen `predictionMs` (0 sampai 20 ms) di panel Advanced.
- `range` default ±60° (slider 30° sampai 120°), `deadzone` default 2° (0 sampai 8°), `curve` default 0% (−50% sampai +50%, positif = lebih halus di tengah).
- Output ke `-32768..32767` pada axis stick kiri X. Tombol **Center** menyimpan offset sebagai nol.

### Anggaran latency

| Tahap | Target |
| --- | --- |
| Sensor sampai paket terkirim | ≤ 8 ms |
| Jaringan WiFi 5 GHz | 3 sampai 10 ms |
| Parse server + update ViGEm | ≤ 2 ms |
| Game membaca input | 0 sampai 1 frame (8 sampai 17 ms) |
| **Total** | **±15 sampai 35 ms** |

## 7. Mapping Virtual Xbox 360

| Input HP | Output |
| --- | --- |
| Tilt steering | Left Stick X |
| Pedal gas (0 sampai 1) | Right Trigger |
| Pedal rem (0 sampai 1) | Left Trigger |
| Shift Up | RB |
| Shift Down | LB |
| DRS | A |
| Look Back | R3 |
| Pit/Pause | Start |
| Menu | Back |
| Tombol bebas 1 / 2 | X / Y |

Mapping disimpan di satu file `config/mapping.json` supaya bisa diubah tanpa menyentuh kode.

## 8. Protokol Pesan

**Kontrol (JSON, text frame):**

- `hello` (HP ke PC): `{type, token, deviceName, protocol:1}`
- `welcome` (PC ke HP): `{type, controllerId, serverTime, config}`
- `ping` / `pong`: `{type, t}`, tiap 1 detik untuk RTT.
- `config` (dua arah): perubahan sensitivitas dan sejenisnya.
- `error`: `{type, code, message}` (contoh: `bad_token`, `vigem_missing`).

**State (binary):** `[uint32 seq][int16 steer][uint8 throttle][uint8 brake][uint16 buttons]`

Bitmask tombol didefinisikan sekali di file shared (`protocol.ts` dan `protocol.py`) dan harus konsisten.

## 9. Desain UI/UX

Tampilan harus premium dan bertema motorsport: dark mode, kontras tinggi, animasi halus, tidak ada elemen default browser.

### Design tokens

| Token | Nilai |
| --- | --- |
| Background | `#0A0B0D` |
| Surface / elevated | `#14171B` / `#1C2026` |
| Border | `#2A2F36` |
| Teks utama / sekunder | `#F2F4F7` / `#8B95A1` |
| **Aksen Apex Orange** | `#FF5A1F` |
| Telemetri (cyan) | `#22D3EE` |
| Sukses / warning / error | `#22C55E` / `#F5A524` / `#F04438` |
| Font | Rajdhani (angka dan judul teknis), Inter (body), dengan fallback system |
| Radius / spacing | 12 px kartu, pill untuk tombol, skala 4 px |
| Motion | 150 sampai 200 ms ease-out, hormati `prefers-reduced-motion` |

Ikon pakai SVG inline, bukan emoji. Angka telemetri memakai `font-variant-numeric: tabular-nums` agar tidak bergeser.

### A. Dashboard PC (`http://127.0.0.1:8080`)

- **Kiri:** kartu "Connect your phone" dengan QR besar (minimal 280 px, latar putih dengan padding), URL yang bisa di-copy, dropdown jaringan, tombol Regenerate Token.
- **Kanan atas:** status Server, ViGEmBus (OK atau tombol "Cara install"), dan Controller (Connected atau Waiting) dengan titik berdenyut.
- **Kanan tengah:** Live Telemetry: setir SVG berputar real-time, bar gas dan rem, grafik latency 30 detik, RTT, jitter, packet rate.
- **Kanan bawah:** Tuning (Range, Deadzone, Curve, Smoothing), tombol Test Controller (panduan `joy.cpl`), toggle Advanced untuk prediksi.
- Empty state saat belum ada HP: "Scan QR untuk mulai". Peringatan jika RTT p95 melebihi 40 ms.

### B. Halaman controller HP (`/c`)

Wajib landscape. Di portrait tampil overlay "Putar HP ke landscape".

1. **Mulai:** tombol besar yang memicu izin sensor, fullscreen, dan wake lock (butuh gesture).
2. **Kalibrasi:** pegang HP lurus, tap **Center**, lalu miringkan ke kanan untuk deteksi tanda sumbu. Bisa dibuka ulang kapan saja.
3. **Drive:** indikator setir dan derajat di tengah; pedal **Rem** (kiri) dan **Gas** (kanan) berupa slider vertikal besar; Shift Down dan Shift Up di dekat pedal; tombol DRS, Look Back, Pit, dan bebas di sisi atas (minimal 56×56 px); status bar kecil berisi titik koneksi dan latency; panel Settings slide-in.

Syarat teknis: multi-touch benar (Pointer Events, `touch-action: none`), tanpa zoom, scroll, pull-to-refresh, atau menu long-press, aman terhadap notch, toast jelas saat disconnect dan reconnect. Target sentuh minimal 48 px, kontras teks WCAG AA, Lighthouse Performance halaman HP minimal 90.

## 10. Setting di Game (contoh game balap F1)

- Pilih input **gamepad/controller**, bukan wheel.
- Set steering deadzone game ke **0%** dan linearity ke default atau linear. Kurva sudah diatur di Apexa, jangan dobel.
- Mulai dengan assist menyala (traction control, ABS, auto-gear), lalu kurangi setelah terasa nyaman.
- Cabut atau matikan gamepad fisik lain saat tes supaya game tidak bingung memilih perangkat.
- Tes dulu di mode offline atau Time Trial. Game online dengan anti-cheat bisa saja menolak driver virtual.

## 11. Struktur Repo

```text
apexa/
  server/
    main.py           # entry point, buka dashboard
    ws_handler.py     # handshake, drop seq lama, fail-safe
    gamepad.py        # wrapper vgamepad + mapping
    net.py            # deteksi IP LAN
    tls.py            # sertifikat self-signed
    config/mapping.json
  web/
    dashboard/        # UI PC
    controller/       # UI HP
    shared/protocol.ts
  docs/
    PRD.md  DECISIONS.md  SETUP.md
  README.md  LICENSE  .gitignore  requirements.txt  run.bat
```

## 12. Milestone dan Acceptance Criteria

| # | Milestone | Lulus jika |
| --- | --- | --- |
| M1 | Server, HTTPS otomatis, dashboard dengan QR, WebSocket dengan token | Scan QR membuat status Connected di dashboard dan RTT tampil. Token salah ditolak |
| M2 | Integrasi vgamepad, slider dan tombol dummy di HP | `joy.cpl` menampilkan Xbox 360 controller yang bereaksi sesuai mapping |
| M3 | Gyro steering: izin, kalibrasi, fusi, One Euro Filter, seq + drop stale | Setir mulus tanpa jitter terlihat, center akurat, latency meter di bawah 30 ms |
| M4 | UI Drive HP final: pedal analog, multi-touch, fullscreen, wake lock, reconnect, fail-safe | Gas, rem, dan shift bisa dipencet bersamaan. WiFi dicabut membuat input netral dalam 300 ms |
| M5 | Dashboard final: telemetri, tuning real-time, status ViGEm, empty dan error state | Semua slider mengubah perilaku tanpa restart. Tampilan konsisten dari 1366×768 sampai 1440p |
| M6 | Tes di game balap nyata, README dan SETUP.md | Orang lain bisa setup dari nol hanya dengan SETUP.md dalam kurang dari 5 menit |

## 13. Checklist Test Manual

- [ ] QR bisa discan kamera bawaan iOS dan Android.
- [ ] Halaman terbuka walau ada peringatan sertifikat (SETUP.md menjelaskan cara lanjut).
- [ ] Izin sensor iOS muncul dan berfungsi. Kasus ditolak ditangani.
- [ ] Steering kiri dan kanan simetris, center tidak drift setelah 5 menit.
- [ ] Landscape kiri dan kanan sama-sama benar.
- [ ] Gas dan rem analog bisa ditekan sebagian.
- [ ] Multi-touch 4 jari bersamaan tanpa input nyangkut.
- [ ] Koneksi putus: controller netral dalam 300 ms, lalu reconnect otomatis.
- [ ] Layar HP tidak mati selama 10 menit.
- [ ] Terdeteksi sebagai Xbox 360 controller di game dan bisa dipakai di menu serta balapan.
- [ ] 15 menit main tanpa crash, memori server stabil.

## 14. Risiko dan Gotcha

- **Sensor butuh HTTPS.** Sertifikat self-signed memicu peringatan di HP. Jelaskan di SETUP.md. Jangka panjang: app companion native.
- **ViGEmBus wajib terpasang** (driver pihak ketiga). Deteksi dan beri panduan, jangan crash.
- **WiFi buruk berarti lag.** Rekomendasikan 5 GHz atau PC sebagai hotspot.
- **Firewall Windows** bisa memblokir port 8443. Tampilkan pesan jelas dan instruksi allow.
- **Browser iOS** membatasi fullscreen dan orientation lock. Fallback: overlay landscape dan saran Add to Home Screen.
- **Kompatibilitas game:** sebagian game bisa menolak controller virtual atau input ganda.

## 15. Metrik dan Backlog

- Waktu dari buka Apexa sampai main: di bawah 30 detik.
- RTT p50 di bawah 20 ms dan p95 di bawah 40 ms di WiFi 5 GHz.
- Nol input nyangkut setelah disconnect.
- 5 orang coba dan menilai setir responsif serta UI rapi.
- **Setelah MVP:** WebRTC DataChannel, multi-player 4 HP, layout editor, profil per game, app companion native, support macOS/Linux, installer.
