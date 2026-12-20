# AEROSENSE LoRa Receiver

Receiver ringan berbasis **Python** untuk membaca frame UART dari modul LoRa, memverifikasi HMAC-SHA256 opsional, memvalidasi rentang metrik sensor, dan meneruskannya ke HTTPS telemetry API.

## Prasyarat
- Python >= 3.12
- `pyserial` (`pip install pyserial`) untuk mode serial live.

## Menjalankan

```bash
# Mode live (kirim ke API)
python gateway/lora-receiver/lora_receiver.py \
  --port /dev/ttyUSB0 \
  --baud 9600 \
  --gateway-id gateway-01 \
  --radio-node NODE_01 \
  --node-id node-01

# Mode listen-only (debug serial tanpa upload)
python gateway/lora-receiver/lora_receiver.py \
  --port /dev/ttyUSB0 \
  --radio-node NODE_01 \
  --listen-only
```

Template service systemd untuk Raspberry Pi tersedia di `aerosense-lora.service` (membaca variabel environment dari `gateway.env`).

## Pengujian

Dari **root monorepo**:
```bash
python -m unittest discover -s gateway/lora-receiver/tests -v
```

Lihat panduan lengkap di [docs/repo-guide.md](../../docs/repo-guide.md).
