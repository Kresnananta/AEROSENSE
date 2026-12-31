# Panduan Penggunaan Monorepo AEROSENSE

Dokumen ini menjelaskan cara mengakses, mengonfigurasi, menjalankan, menguji, dan melakukan deployment setiap proyek di dalam monorepo `AEROSENSE-dashboard`.

---

## 1. Ringkasan & Peta Monorepo

| Domain | Path | Stack / Alat | Entrypoint Utama |
| --- | --- | --- | --- |
| **Web Frontend** | `web/frontend/` | React 19, TypeScript, Vite 8, Tailwind v4 | `src/main.tsx` |
| **Web Backend API** | `web/backend/` | Node.js 22 ESM | `src/server.mjs` |
| **Database** | `web/database/` | Supabase PostgreSQL, Edge Functions | `migrations/`, `functions/gateway-ingest/index.ts` |
| **Sensor Node Firmware** | `firmware/aerosense-node/` | PlatformIO (ESP32-S3) | `platformio.ini`, `src/main.cpp` |
| **Aktuator Firmware** | `firmware/watersense/` | Arduino IDE (ESP32) | `watersense.ino` |
| **Firmware Arsip** | `firmware/legacy/` | Arduino IDE (referensi lama) | `sensor-node/`, `mist-sprinkler/` |
| **Robot Display & Hub** | `aerobot/display/` | Node.js 22, SVG 60fps, SSE | `start.mjs` (`127.0.0.1:4210`) |
| **Robot Vision** | `aerobot/vision/` | Python, YOLOv8n ONNX | `python -m aerobot_vision` |
| **Robot Arm (Motor DC)** | `aerobot/arm-firmware/` | PlatformIO (ESP32 + 2× BTS7960) & Python USB bridge | `src/main.cpp`, `bridge/arm_bridge.py` |
| **Gateway GRU (Raspi)** | `gateway/raspi-gru/` | Python 3.12+, NumPy, PySerial | `run.py`, `uploader.py`, `monitor.py` |
| **Gateway LoRa Sederhana** | `gateway/lora-receiver/` | Python 3.12+ | `lora_receiver.py` |
| **Automasi n8n** | `gateway/flows/` | n8n workflow JSON & JS validator | `*.workflow.json`, `*.js` |
| **Shared Package** | `packages/robot-shared/` | ESM module lintas-subsistem | `robotCondition.mjs` |
| **Infrastruktur** | `infra/` | Docker Compose, Nginx, Mosquitto, Bash | `compose/`, `nginx/`, `mqtt/`, `scripts/` |

---

## 2. Prasyarat Global & Setup Awal

Pastikan tool berikut sudah terpasang sesuai subsistem yang ingin dikerjakan:

- **Node.js** >= 22 dan **pnpm** `11.25.0` (untuk `web/` dan `aerobot/display/`)
- **Python** >= 3.12 (untuk `gateway/` dan `aerobot/vision/`)
- **Docker & Docker Compose v2** (untuk deployment `infra/compose/`)
- **PlatformIO** (untuk `firmware/aerosense-node/`) atau **Arduino IDE** (untuk `firmware/watersense/`)
- **g++** opsional (untuk unit test logika paket C++ di host)

Install seluruh dependensi workspace JavaScript **sekali dari root repo**:

```bash
pnpm install
```

Perintah tersebut otomatis menghubungkan 5 workspace package (`web/frontend`, `web/backend`, `aerobot/display`, dan `packages/*`).

---

## 3. Mengakses & Menjalankan `web/`

### 3.1 Frontend (`web/frontend/`)
- **Environment**: simpan konfigurasi lokal di `web/frontend/.env.local` (otomatis ter-ignore Git).
- **Perintah dari root repo**:

```bash
pnpm dev            # Jalankan Vite dev server (proxy /api -> 127.0.0.1:8080)
pnpm typecheck      # Typecheck TypeScript (tsc -b --noEmit)
pnpm lint           # Lint web/frontend/src, web/backend/src, packages
pnpm build          # Production build ke web/frontend/dist/
pnpm demo:build     # Demo build ke web/frontend/dist-demo/
```

- Atau akses langsung lewat filter pnpm:

```bash
pnpm --filter @aerosense/web-frontend dev
pnpm --filter @aerosense/web-frontend preview
```

### 3.2 Backend API (`web/backend/`)
- **Environment**: buat `web/backend/.env` (ter-ignore Git) berisi variabel Supabase, internal key, dll.
- **Menjalankan server lokal**:

```bash
pnpm --filter @aerosense/web-backend start
# atau langsung dengan Node.js:
node --env-file=web/backend/.env web/backend/src/server.mjs
```

- **Menjalankan unit test**:

```bash
pnpm test:backend
# atau:
npm --prefix web/backend test
```

- **Script operasional**: tersedia di `web/backend/scripts/` (setup MQTT, GoWA, Watersense, pembuatan akun robot, dan healthcheck API).

### 3.3 Database Supabase (`web/database/`)
- **Migrasi SQL**: `web/database/migrations/`
  - Jalankan file SQL secara berurutan di Supabase SQL Editor (atau menggunakan Supabase CLI jika proyek sudah di-link).
  - Migrasi gateway produksi berada di `20261028000000_gateway_fault_detection.sql` dan `20261209000000_gateway_audit_fixes.sql`.
- **Edge Function**: `web/database/functions/gateway-ingest/index.ts` (fungsi penerima data dari `gateway/raspi-gru/uploader.py`).
- **Template Email**: `web/database/templates/confirmation-email.html`.

---

## 4. Mengakses & Menjalankan `firmware/`

### 4.1 AEROSENSE Sensor Node (`firmware/aerosense-node/` — PlatformIO ESP32-S3)
1. Salin template konfigurasi lokal (file `include/config.h` ter-ignore Git):
   ```bash
   cp firmware/aerosense-node/include/config.example.h firmware/aerosense-node/include/config.h
   ```
   Sesuaikan `NODE_ID` (harus cocok dengan `gateway/raspi-gru/settings.live.json` dan `ae_nodes.id` di Supabase) serta nilai kalibrasi `SHARP_ZERO_V`.
2. Build, flash, dan monitor serial:
   ```bash
   cd firmware/aerosense-node
   pio run
   pio run -t upload
   pio device monitor -b 115200
   ```
3. **Pairing ESP-NOW ke WATERSENSE** lewat USB Serial (`115200`):
   - `MAC` — melihat alamat MAC STA node.
   - `PAIR <MAC12> <KEY32> <KANAL>` — menyimpan pairing terenkripsi ke NVS.
4. **Uji logika paket C++ di komputer (opsional)**:
   ```bash
   g++ -std=c++17 -Wall -Wextra -I include tools/node_packet_test.cpp -o npt && ./npt
   ```

### 4.2 WATERSENSE Actuator (`firmware/watersense/` — Arduino IDE)
1. Salin `firmware/watersense/config.example.h` menjadi `firmware/watersense/config.h` (ter-ignore Git) dan isi kredensial Wi-Fi serta MQTT broker.
2. Buka `firmware/watersense/watersense.ino` di Arduino IDE, pilih board ESP32, lalu compile dan upload.

### 4.3 Firmware Legacy (`firmware/legacy/`)
Berisi `sensor-node/` (Arduino IDE lama) dan `mist-sprinkler/` (HTTP/polling lama). Gunakan hanya sebagai arsip referensi; deployment baru memakai `firmware/aerosense-node/` dan `firmware/watersense/`.

---

## 5. Mengakses & Menjalankan `aerobot/`

### 5.1 Display Kiosk & Presence Hub (`aerobot/display/`)
Layar wajah SVG 60fps sekaligus hub kehadiran lokal di `http://127.0.0.1:4210`.

- **Setup**: siapkan `aerobot/display/.env.local` (atau jalankan `aerobot/display/Register-Robot.ps1` untuk mendaftarkan perangkat ke server).
- **Mode normal**:
  ```bash
  npm --prefix aerobot/display start
  ```
- **Mode preview offline** (tanpa koneksi server/device key):
  ```bash
  AEROBOT_OFFLINE=1 node aerobot/display/start.mjs
  ```
- **Unit test**:
  ```bash
  pnpm test:robot
  # atau:
  npm --prefix aerobot/display run check
  ```

### 5.2 Vision / Deteksi Pengunjung (`aerobot/vision/`)
1. Buat virtual environment & install dependensi:
   ```bash
   cd aerobot/vision
   python -m venv venv
   # Windows: venv\Scripts\pip install -r requirements.txt
   # Linux/macOS: venv/bin/pip install -r requirements.txt
   ```
2. Sesuaikan konfigurasi kamera, model ONNX, dan URL hub di `aerobot/vision/config.yaml`.
3. Jalankan:
   ```bash
   python -m aerobot_vision --config config.yaml
   ```
4. **Launcher mini PC Windows (all-in-one)**: jalankan `aerobot/vision/scripts/start_robot.bat`.
   - Menjalankan hub `aerobot/display/start.mjs`, program kamera `aerobot_vision`, bridge lengan `aerobot/arm-firmware/bridge/arm_bridge.py` (`ARM_PORT=auto`), dan Chrome kiosk ke `https://aerosense.me/aerobot`.
   - Saat setup pertama kali (login akun robot & izin mikrofon), jalankan dengan `set SETUP=1` terlebih dahulu.

### 5.3 Arm Firmware — Motor DC Wiper (`aerobot/arm-firmware/`)
Firmware ESP32 38-pin + 2× BTS7960 untuk menggerakkan sepasang motor DC wiper 12V berbasis waktu asimetris (`700 ms` naik / `450 ms` turun @ `PWM=60`, USB-C Serial `115200` baud).

- **Flash firmware**: `cd aerobot/arm-firmware && pio run -t upload` (override opsional di `include/config.h` dari `include/config.example.h`).
- **Kalibrasi & uji manual**: buka `aerobot/arm-firmware/tools/arm_tester.html` di Google Chrome/Edge (Web Serial USB-C) untuk `jog`, `Set 0°`, tuning `upMs`/`downMs`/`pwm`/`hold`, dan `Simpan Permanen ke ESP32`.
- **Bridge otomatis**: `python aerobot/arm-firmware/bridge/arm_bridge.py --port auto` (mendengarkan `GET http://127.0.0.1:4210/events?display=arm`, ikut dijalankan otomatis oleh `start_robot.bat`).
- **Unit test bridge**: `python -m unittest discover -s aerobot/arm-firmware/bridge -v`.

---

## 6. Mengakses & Menjalankan `gateway/`

### 6.1 Raspi GRU Fault Detection (`gateway/raspi-gru/`)
1. Setup virtual environment (Python 3.12+):
   ```bash
   cd gateway/raspi-gru
   python3 -m venv .venv
   # Linux/macOS: .venv/bin/pip install -r requirements.txt
   # Windows:     .venv\Scripts\pip install -r requirements.txt
   ```
2. **Self-test**:
   ```bash
   .venv/bin/python check.py
   ```
3. **Mode demo simulasi** (tanpa hardware LoRa):
   ```bash
   .venv/bin/python run.py --input examples/demo-3.jsonl --settings settings.demo-3.json --verbose --delay 0.3
   ```
4. **Mode live** (E220 via USB-TTL `9600 8N1`):
   ```bash
   .venv/bin/python run.py --port /dev/ttyUSB0 --baud 9600
   ```
5. **Monitoring & uploader**:
   - Pantau seluruh node: `.venv/bin/python monitor.py`
   - Kirim antrean outbox ke Supabase Edge Function `gateway-ingest`: `.venv/bin/python uploader.py`
   - Template systemd Raspberry Pi tersedia di `gateway/raspi-gru/deploy/`.
6. **Catatan data & laporan**:
   - Folder `data/` dan `logs/` tersedia secara lokal untuk kemudahan kerja, tetapi **tidak di-commit ke Git** (`.gitignore`).
   - Arsip evaluasi & model GRU v7 disimpan di `gateway/raspi-gru/reports/v7/`.

### 6.2 LoRa Receiver Ringan (`gateway/lora-receiver/`)
- Script utama: `gateway/lora-receiver/lora_receiver.py`
- Template systemd: `gateway/lora-receiver/aerosense-lora.service`
- Jalankan unit test dari root repo:
  ```bash
  python -m unittest discover -s gateway/lora-receiver/tests -v
  ```

### 6.3 Workflow n8n & Validator (`gateway/flows/`)
- Import file `*.workflow.json` langsung ke instance n8n Anda (atur credential internal API key dan MQTT di UI n8n; tidak ada secret di file JSON).
- File JS validator (`environment-normalizer.js`, `mist-decision.js`, `robot-interaction.js`, dll.) otomatis diuji oleh `web/backend/tests/n8n-validation.test.mjs` saat menjalankan `pnpm test:backend`.

---

## 7. Mengakses `packages/` & `infra/`

### 7.1 Shared Package (`packages/robot-shared/`)
Berisi `robotCondition.mjs` yang dipakai bersama oleh `web/frontend` dan `web/backend`. Perubahan pada file ini langsung berlaku untuk kedua sisi (cukup verifikasi ulang build frontend dan test backend).

### 7.2 Docker Compose (`infra/compose/`)
Jalankan dari **root repo** menggunakan flag `-f`:

```bash
# Web Frontend + Nginx
docker compose -f infra/compose/compose.web.yaml up -d --build

# Backend API (membutuhkan web/backend/.env)
docker compose -f infra/compose/compose.backend.yaml up -d --build

# WhatsApp Gateway (GoWA)
docker compose -f infra/compose/compose.gowa.yaml up -d
```

Untuk broker **MQTT Mosquitto** (`infra/compose/compose.mqtt.yaml` & `infra/mqtt/`), gunakan helper script:

```bash
bash web/backend/scripts/setup-mqtt.sh <actuator_id>
```

### 7.3 Nginx & Script Deployment
- Konfigurasi Nginx SPA + reverse proxy API/MQTT WS: `infra/nginx/nginx.conf`.
- Script deployment di `infra/scripts/`:
  - `infra/scripts/deploy-environment-ispu.sh`
  - `infra/scripts/deploy-robot-screen.sh`
- Script provisioning & WSS di `web/backend/scripts/`:
  - `setup-mqtt.sh`, `setup-watersense.sh`, `deploy-watersense-wss.sh`, `setup-gowa.sh`, `setup-web-voice.sh`, `create-robot-account.mjs`.

---

## 8. Workflow Git, Keamanan & Verifikasi Sebelum Push

### File & Folder yang Otomatis Di-ignore Git (Jangan Pernah Di-commit)
- `.env`, `.env.*`, `**/.env`, `**/.env.*` (kecuali `*.example`)
- `firmware/**/config.h` dan `aerobot/arm-firmware/**/config.h`
- `**/.pio/` (cache build PlatformIO)
- `gateway/raspi-gru/data/`, `gateway/raspi-gru/logs/`, `gateway/raspi-gru/state/`
- `**/key.txt`
- `aerobot/display/.chrome-profile*/` dan `.device-registration.json`
- `**/node_modules/`, `**/dist/`, `**/dist-demo/`, `**/__pycache__/`

### Checklist Verifikasi Lokal (Sesuai `.github/workflows/ci.yml`)
Jalankan dari root repo sebelum `git push`:

```bash
pnpm typecheck
pnpm lint
pnpm build
pnpm test:backend
pnpm test:robot
python -m py_compile gateway/lora-receiver/lora_receiver.py gateway/raspi-gru/*.py aerobot/vision/aerobot_vision/*.py aerobot/arm-firmware/bridge/arm_bridge.py
python -m unittest discover -s gateway/lora-receiver/tests -v
python -m unittest discover -s aerobot/arm-firmware/bridge -v
```

### Standar Pesan Commit (Conventional Commits)
Gunakan format `<type>(<scope>): <deskripsi singkat>`:

- `feat(web): add sensor export filter`
- `fix(firmware): guard sharp sensor outlier reading`
- `refactor(gateway): simplify drift baseline update`
- `chore(infra): update nginx proxy timeout`
- `docs(repo): update monorepo setup guide`
