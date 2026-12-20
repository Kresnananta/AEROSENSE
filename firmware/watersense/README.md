# WATERSENSE Actuator Firmware (ESP32)

Firmware aktuator pompa kabut **WATERSENSE** berbasis ESP32 dengan kontrol daring lewat **MQTT / MQTT-WSS** dan mode **ESP-NOW terenkripsi offline** dari node sensor AEROSENSE.

## Struktur File
- `watersense.ino` — sketch utama Arduino IDE (nama file sesuai nama folder).
- `config.example.h` — definisi pin hardware (`PUMP_PIN`, `BATTERY_PIN`, `BUTTON_PIN`, ambang baterai, durasi pulsa lokal).
- `network_setup.h` — konfigurasi Wi-Fi & MQTT yang tersimpan di NVS (`Preferences`).
- `mqtt_wss.h` — klien MQTT / WebSocket Secure.
- `espnow_link.h` & `espnow_control.h` — pairing HMAC-SHA256 & kontrol otomatis offline via ESP-NOW.
- `watersense_logic.h` — state machine pompa, cooldown, dan proteksi baterai/air.

## Cara Build & Flash (Arduino IDE)
1. Buka `firmware/watersense/watersense.ino` di Arduino IDE.
2. Pastikan board **ESP32** dan library `PubSubClient` sudah terpasang.
3. Sesuaikan pin di `config.example.h` (atau override lokal) bila berbeda dengan wiring papan Anda.
4. Pilih port serial ESP32 lalu klik **Upload**.
5. Siapkan broker MQTT di server menggunakan script:
   ```bash
   bash web/backend/scripts/setup-watersense.sh mist-01
   ```
   (atau `setup-mqtt.sh` untuk provisioning kredensial perangkat).

Lihat panduan lengkap di [docs/repo-guide.md](../../docs/repo-guide.md).
