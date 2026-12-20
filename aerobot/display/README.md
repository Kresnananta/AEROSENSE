# AERO-BOT Display & Presence Hub

Kiosk layar wajah SVG 60fps dengan lip-sync serta hub kehadiran lokal (`http://127.0.0.1:4210`) berbasis **Node.js 22** (`aerobot-physical-face`).

## Prasyarat
- Node.js >= 22 (tanpa dependensi npm eksternal).

## Konfigurasi
- Buat `aerobot/display/.env.local` (ter-ignore Git) berisi `AEROSENSE_API_URL`, `AEROBOT_DEVICE_ID`, dan `AEROBOT_DEVICE_KEY`, atau jalankan registrasi otomatis:
  ```powershell
  .\aerobot\display\Register-Robot.ps1 -Server <host> -User <user>
  ```
- Variabel lingkungan opsional:
  - `AEROBOT_DISPLAY_PORT` (default `4210`)
  - `AEROBOT_PRESENCE=camera` (menerima event deteksi dari `aerobot/vision`)
  - `AEROBOT_SLEEP_AFTER_MS` (default `15000`, minimal `1000`)
  - `AEROBOT_OFFLINE=1` (mode preview offline tanpa koneksi server)

## Menjalankan & Pengujian

Dari **root monorepo**:
```bash
# Mode normal
npm --prefix aerobot/display start

# Mode preview offline
AEROBOT_OFFLINE=1 node aerobot/display/start.mjs

# Unit test
pnpm test:robot
# atau:
npm --prefix aerobot/display run check
```

Lihat panduan lengkap di [docs/repo-guide.md](../../docs/repo-guide.md).
