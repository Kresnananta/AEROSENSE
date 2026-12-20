# AERO-BOT Servo Firmware

Direktori ini disiapkan untuk firmware pengendali servo lengan robot **AERO-BOT**.

## Status
Belum diimplementasikan — silakan tambahkan proyek PlatformIO atau sketch Arduino di sini.

## Struktur yang Disarankan
```text
aerobot/servo-firmware/
├── platformio.ini        # (opsional) konfigurasi build PlatformIO
├── include/
│   └── config.example.h  # template konfigurasi pin & kalibrasi servo
└── src/
    └── main.cpp          # logika kontrol servo & komunikasi serial/ESP-NOW
```

> File `config.h`, `include/config.h`, serta folder build `.pio/` sudah di-ignore di `.gitignore` agar kredensial atau kalibrasi lokal tidak ikut ter-commit.
