# AERO-BOT Vision (Deteksi Pengunjung YOLOv8n)

Layanan edge AI berbasis **Python** dan **YOLOv8n ONNX** untuk mendeteksi serta melacak pengunjung di depan robot, lalu mengirim sinyal kehadiran ke `aerobot/display` (`http://127.0.0.1:4210/presence`) dan SSE lokal (`127.0.0.1:8765`).

## Prasyarat
- Python >= 3.12
- Kamera lokal + file model ONNX (`models/yolov8n.onnx` sesuai `config.yaml`).

## Setup & Menjalankan

```bash
cd aerobot/vision
python -m venv venv

# Windows:
venv\Scripts\pip install -r requirements.txt
venv\Scripts\python -m aerobot_vision --config config.yaml

# Linux / macOS:
venv/bin/pip install -r requirements.txt
venv/bin/python -m aerobot_vision --config config.yaml
```

## Launcher Mini PC Windows (All-in-One)
Jalankan `aerobot/vision/scripts/start_robot.bat` untuk menyalakan secara bersamaan:
1. Hub wajah `aerobot/display/start.mjs` (`AEROBOT_PRESENCE=camera`)
2. Program kamera `aerobot_vision`
3. Chrome kiosk layar dada ke `https://aerosense.me/aerobot`

Saat setup pertama kali (login akun robot & izin mikrofon), jalankan dengan `set SETUP=1` terlebih dahulu.

## Pemeriksaan Sintaks
Dari root monorepo:
```bash
python -m py_compile aerobot/vision/aerobot_vision/*.py
```

Lihat panduan lengkap di [docs/repo-guide.md](../../docs/repo-guide.md).
