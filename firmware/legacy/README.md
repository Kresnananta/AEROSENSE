# Firmware Legacy

Direktori ini menyimpan sketsa firmware generasi lama sebagai arsip referensi:

- `sensor-node/` — firmware sensor node berbasis Arduino IDE lama (digantikan oleh `firmware/aerosense-node/` berbasis PlatformIO ESP32-S3).
- `mist-sprinkler/` — firmware aktuator pompa berbasis HTTP/polling lama (digantikan oleh `firmware/watersense/` berbasis MQTT-WSS + ESP-NOW offline).

Gunakan firmware di `firmware/aerosense-node/` dan `firmware/watersense/` untuk deployment produksi baru.
