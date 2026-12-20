# AEROSENSE Infrastructure (`infra/`)

Konfigurasi **Docker Compose**, **Nginx**, **Mosquitto MQTT**, dan script deployment server untuk menjalankan stack produksi AEROSENSE.

## Struktur Folder
- `compose/` — file Docker Compose terpisah per layanan:
  - `compose.web.yaml` — frontend SPA + Nginx (`127.0.0.1:8082:80`)
  - `compose.backend.yaml` — API server Node.js (`127.0.0.1:8080:8080`, membaca `web/backend/.env`)
  - `compose.gowa.yaml` — gateway WhatsApp GoWA (`127.0.0.1:3001:3000`)
  - `compose.mqtt.yaml` — broker Mosquitto (`aerosense-mqtt`)
- `nginx/nginx.conf` — konfigurasi SPA, reverse proxy `/api/` & `/mqtt` WebSocket, rate limit, dan security headers.
- `mqtt/` — konfigurasi `mosquitto.conf` dan `acl`.
- `scripts/` — helper deployment (`deploy-environment-ispu.sh`, `deploy-robot-screen.sh`).

## Cara Menjalankan (dari Root Monorepo)

```bash
# Web Frontend + Nginx
docker compose -f infra/compose/compose.web.yaml up -d --build

# Backend API (pastikan web/backend/.env sudah tersedia)
docker compose -f infra/compose/compose.backend.yaml up -d --build

# GoWA WhatsApp
docker compose -f infra/compose/compose.gowa.yaml up -d

# Provisioning & jalankan MQTT broker
bash web/backend/scripts/setup-mqtt.sh <actuator_id>
```

Lihat panduan lengkap di [docs/repo-guide.md](../docs/repo-guide.md).
