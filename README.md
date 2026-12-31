# AEROSENSE Monorepo

Platform pemantauan kualitas udara & lingkungan *end-to-end* berbasis sensor IoT ESP32, edge AI (GRU fault detection + YOLOv8 vision), robot interaktif AERO-BOT, dan web dashboard real-time (`https://aerosense.me`).

## Struktur Monorepo

```text
├── web/                  # [1] Web Dashboard (frontend SPA, backend API, database Supabase)
│   ├── frontend/         # React 19 + TypeScript + Vite 8 + Tailwind v4
│   ├── backend/          # Node.js 22 ESM API Server
│   └── database/         # Supabase SQL migrations, Edge Functions & templates
├── firmware/             # [2] Firmware IoT ESP32
│   ├── aerosense-node/   # Sensor node PlatformIO (Sharp Dust, SGP30, DHT21, LoRa, ESP-NOW)
│   ├── watersense/       # Aktuator pompa WATERSENSE (MQTT-WSS + ESP-NOW offline)
│   └── legacy/           # Firmware generasi lama (sensor-node Arduino & mist-sprinkler)
├── aerobot/              # [3] Fisik Robot AERO-BOT
│   ├── arm-firmware/     # Firmware motor DC wiper lengan robot (ESP32 + 2x BTS7960) & USB bridge
│   ├── vision/           # Edge AI YOLOv8n ONNX deteksi & tracking pengunjung
│   └── display/          # Kiosk layar wajah SVG 60fps, lip-sync & hub lokal (:4210)
├── gateway/              # [4] Gateway & Automasi
│   ├── raspi-gru/        # Pipeline Raspberry Pi GRU fault detection & kalibrasi
│   ├── lora-receiver/    # Receiver LoRa UART -> HTTPS telemetry API
│   └── flows/            # Workflow n8n & JS validator LLM/aktuator
├── packages/             # Kontrak & modul bersama lintas-subsistem
│   └── robot-shared/     # robotCondition.mjs (dipakai bersama oleh web & backend)
└── infra/                # Docker Compose, Nginx, Mosquitto MQTT & script deployment
```

## Quickstart Pengembangan

```bash
# Install dependensi workspace
pnpm install

# Frontend dev server (Vite)
pnpm dev

# Typecheck, lint & production build
pnpm typecheck
pnpm lint
pnpm build

# Jalankan seluruh test otomatis
npm --prefix web/backend test
npm --prefix aerobot/display run check
python -m unittest discover -s gateway/lora-receiver/tests -v
python -m unittest discover -s aerobot/arm-firmware/bridge -v
```

## Dokumentasi Lengkap

Lihat [Panduan Penggunaan Monorepo](docs/repo-guide.md) untuk cara mengakses, mengonfigurasi, menjalankan, menguji, dan melakukan deployment setiap proyek (`web`, `firmware`, `aerobot`, `gateway`, `packages`, dan `infra`).
