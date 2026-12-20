# AEROSENSE node firmware (ESP32-S3)

Firmware node sensor AEROSENSE untuk ESP32-S3 dengan sensor SGP30, DHT22 (AM2302), Sharp GP2Y1010, layar TFT ST7735 128x160, LoRa EByte E220, dan ESP-NOW terenkripsi ke WATERSENSE.

Sebelum flash, ubah `NODE_ID` (`"node-01"`, `"node-02"`, ...) agar sama dengan `node_id` di `gateway/raspi-gru/settings.live.json` dan `ae_nodes.id` di Supabase. Nilai kalibrasi lokal seperti `SHARP_ZERO_V` dapat diletakkan di `include/config.h`.

## Paket LoRa (rata-rata 1 menit)

Paket LoRa (E220 mode transparan, 9600 8N1) dikirim satu baris JSON per 60 detik (+0-3 detik acak), sekitar 95 byte, dengan nama pendek yang dikenali gateway:

    {"n":"node-01","b":"9f3a12c4","s":12,"u":3600,"dv":0.412,"voc":12,"e":415,"t":29.1,"rh":71.3}

- `n` = `node_id`, `b` = `boot_id` (acak per boot), `s` = `seq`, `u` = `uptime_s`
- `dv` = rata-rata tegangan Vo Sharp (volt), `voc` = rata-rata TVOC (ppb), `e` = rata-rata eCO2 (ppm), `t` = rata-rata suhu (C), `rh` = rata-rata kelembapan (%)
- Setiap nilai adalah **rata-rata dari seluruh bacaan valid selama jendela ~60 detik** (SGP30 & Sharp 1 Hz -> ~60 sampel; DHT22 2,5 detik -> ~24 sampel).
- Sensor tanpa bacaan valid selama 1 menit dikirim `null`, bukan `0`. Timestamp memakai waktu terima di gateway.

## Sensor & Kalibrasi

- **SGP30**: diukur tiap 1 detik dengan kompensasi kelembapan absolut dari DHT22. Baseline disimpan ke NVS tiap jam setelah 12 jam menyala dan dipulihkan saat boot. Jika node mati lebih dari 7 hari, hapus baseline lama (erase flash/NVS) agar SGP30 belajar ulang.
- **Sharp GP2Y1010**: dibaca langsung dari ADC node (`GPIO1` lewat pembagi 10k+20k `x1.5`, pulsa LED `GPIO4` active HIGH via NPN BC547, rata-rata 10 pulsa per bacaan 1 Hz). Vo di luar 0,10–4,20 V diabaikan. `dv` di LoRa tetap berupa tegangan Vo (konversi PM di gateway); layar TFT dan ESP-NOW memakai estimasi ug/m3 dari `SHARP_ZERO_V`.

## Tampilan TFT (portrait 128x160, diperbarui tiap detik)

![Pratinjau tampilan](docs/tft-preview.png)

- Splash saat boot menampilkan status SGP30, DHT22, LoRa, Sharp, dan ESP-NOW.
- Dashboard diperbarui tiap 1 detik dengan nilai real-time (suhu, kelembapan, eCO2, TVOC, dan debu optik rata-rata bergerak ~10 detik).
- Selama 20 menit pertama nilai eCO2/TVOC abu-abu dan footer menampilkan sisa pemanasan SGP30 (gateway juga belum memakainya).
- Footer: lampu TX (hijau sesaat setelah kirim), nomor paket, dan bar hitung mundur ke paket berikutnya.
- Rotasi diatur `SCREEN_ROTATION` (`0` = portrait, `2` = terbalik 180 derajat).

## ESP-NOW ke WATERSENSE

Pairing lewat USB Serial 115200:
- `MAC` — menampilkan alamat MAC STA node
- `PAIR <MAC12> <KEY32> <KANAL>` — menyimpan pairing WATERSENSE ke NVS

## Uji logika di komputer

    g++ -std=c++17 -Wall -Wextra -I include tools/node_packet_test.cpp -o npt && ./npt

Gateway: `run.py --port /dev/ttyUSB0 --baud 9600` bila E220 gateway tersambung lewat USB-TTL.
