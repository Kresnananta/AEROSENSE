# AEROSENSE Web Backend API

Server REST API berbasis **Node.js 22 ESM** (`@aerosense/web-backend`) untuk autentikasi/RBAC, pemantauan publik, kontrol aktuator WATERSENSE, relay wajah AERO-BOT, dan integrasi webhook GoWA/n8n.

## Prasyarat
- Node.js >= 22 dan `pnpm` (`11.25.0`)
- Jalankan `pnpm install` sekali dari root monorepo.

## Konfigurasi
Buat file lokal `web/backend/.env` (otomatis ter-ignore Git) berisi kredensial Supabase, `INTERNAL_API_KEY`, dan konfigurasi integrasi.

## Menjalankan & Pengujian

Dari **root monorepo**:
```bash
# Jalankan server API lokal
pnpm --filter @aerosense/web-backend start
# atau langsung:
node --env-file=web/backend/.env web/backend/src/server.mjs

# Jalankan unit test (termasuk validasi JS flow di gateway/flows/)
pnpm test:backend
# atau:
npm --prefix web/backend test
```

## Struktur Folder
- `src/` — modul HTTP server (`server.mjs`), RBAC (`access.mjs`), aktuator, chatbot, dan relay wajah robot.
- `tests/` — test otomatis keamanan, core logic, dan validator n8n.
- `scripts/` — script operasional (`setup-mqtt.sh`, `setup-watersense.sh`, `deploy-watersense-wss.sh`, `setup-gowa.sh`, `create-robot-account.mjs`, `wait-api.sh`).

Lihat panduan lengkap di [docs/repo-guide.md](../../docs/repo-guide.md).
