# AERO-BOT Servo Firmware (ESP32 38-Pin + PCA9685 + 2× MG996R)

Firmware pengendali sepasang lengan robot **AERO-BOT** berbasis PlatformIO untuk ESP32 38-pin yang terhubung ke PC melalui USB-C. Gerakan berjalan **non-blocking (50 Hz)** dengan interpolasi kecepatan halus (*smoothing*) agar tidak menghentak beban servo maupun rangka robot.

---

## 1. Wiring Default

| ESP32 38-Pin | PCA9685 | Keterangan |
| --- | --- | --- |
| `GPIO 21` | `SDA` | Bus I2C data |
| `GPIO 22` | `SCL` | Bus I2C clock |
| `3V3` | `VCC` | Daya logika PCA9685 |
| `GND` | `GND` | **Wajib** common ground dengan PSU eksternal |
| — | `V+` | **PSU eksternal 5–6V DC (min. 3A–5A untuk 2× MG996R)** |

| Kanal PCA9685 | Servo |
| --- | --- |
| `CH 0` | Tangan **Kiri** (`MG996R`) |
| `CH 1` | Tangan **Kanan** (`MG996R`, default `SERVO_RIGHT_INVERT = true`) |

> **Penting:** Jangan mengambil daya `V+` MG996R dari pin `5V`/`3V3` USB ESP32 karena arus lonjakan (*stall current*) MG996R dapat mencapai ~2–2,5A per servo dan membuat ESP32 brownout/reset.

---

## 2. Konfigurasi Lokal & Kalibrasi

Salin template konfigurasi bila perlu mengubah pin, arah cermin, atau batas sudut (file `include/config.h` ter-ignore Git):

```bash
cp include/config.example.h include/config.h
```

Langkah kalibrasi mekanik & posisi awal (tanpa perlu re-flash berulang):
1. Upload firmware lalu buka Serial Monitor (`115200` baud, line ending `Newline`).
2. Kirim `CENTER` untuk memposisikan kedua servo ke titik tengah (`90°`).
3. Jika salah satu tangan kurang sejajar, atur offset/trim sampai kedua tangan simetris:
   - `OFFSET L -6` (geser tangan kiri -6°)
   - `OFFSET R 4.5` (geser tangan kanan +4,5°)
   - atau sekaligus: `OFFSET -6 4.5`
4. Setelah pas, kirim `SAVE` — offset akan disimpan permanen ke **NVS ESP32** (tetap aktif setelah ESP32 di-restart).
5. Uji gerakan dengan `GREET`, `SPEAK`, dan `SLEEP`. Jika salah satu tangan bergerak terbalik, ubah `SERVO_LEFT_INVERT` atau `SERVO_RIGHT_INVERT` di `include/config.h`.
6. Untuk menghapus kalibrasi tersimpan dan kembali ke default, kirim `RESET_CAL`.

---

## 3. Build, Upload & Monitor (PlatformIO)

```bash
cd aerobot/servo-firmware
pio run
pio run -t upload
pio device monitor -b 115200
```

Uji logika gerakan & parser di komputer (opsional):

```bash
g++ -std=c++17 -Wall -Wextra -I include tools/arm_motion_test.cpp -o amt && ./amt
```

---

## 4. Protokol USB Serial (`115200` baud, diakhiri `\n`)

### Perintah Teks (Uji Manual)
| Perintah | Fungsi |
| --- | --- |
| `SLEEP` | Turunkan kedua tangan ke `ARM_REST_DEG` lalu matikan PWM (`ARM_RELAX_ON_SLEEP=1`) |
| `IDLE` / `STOP` | Posisi standby netral (`ARM_IDLE_DEG`) |
| `GREET` / `WAKE` | Ayunan naik-turun depan (`ARM_GREET_CYCLES` kali), lalu otomatis kembali ke `IDLE` |
| `SPEAK` | Gestur bicara naik-turun bergantian kiri/kanan (otomatis timeout ke `IDLE` setelah 150 dtk) |
| `SET <L> <R>` | Set sudut langsung `0`–`180` derajat untuk uji manual |
| `CENTER` | Posisikan kedua tangan ke tengah (`90°`) untuk kalibrasi awal |
| `OFFSET <L> <R>` | Atur trim/offset posisi awal (`-45` s.d. `+45°`) |
| `OFFSET L <deg>` | Atur offset tangan kiri saja (`-45` s.d. `+45°`) |
| `OFFSET R <deg>` | Atur offset tangan kanan saja (`-45` s.d. `+45°`) |
| `SAVE` | Simpan offset saat ini secara permanen ke NVS ESP32 |
| `RESET_CAL` | Hapus kalibrasi NVS & kembali ke default |
| `STATUS` | Cetak mode aktif, status I2C PCA9685, sudut saat ini, target & offset |
| `HELP` | Tampilkan daftar perintah |

### JSON Satu Baris (Kompatibel Langsung dengan `aerobot/display` & `aerobot/vision`)
Firmware ini sudah langsung memahami format JSON dari kedua subsistem yang ada:

- Dari `aerobot/display` (`:4210`):
  - `{"action":"wake"}` → `GREET`
  - `{"action":"speak"}` / `{"action":"speaking"}` → `SPEAK`
  - `{"action":"listening"}` / `{"action":"thinking"}` / `{"action":"stop"}` → `IDLE`
  - `{"action":"sleep"}` → `SLEEP`
- Dari `aerobot/vision`:
  - `{"type":"person_greet", ...}` → `GREET`
  - `{"type":"person_engaged", ...}` → `IDLE`

---

## 5. Sinkronisasi Otomatis dengan Status Robot (`bridge/servo_bridge.py`)

Agar lengan bergerak otomatis mengikuti status robot di `aerobot/display` (`:4210`), jalankan skrip bridge di PC/Mini PC:

```bash
pip install -r aerobot/servo-firmware/bridge/requirements.txt

# Uji tanpa colok ESP32 terlebih dahulu:
python aerobot/servo-firmware/bridge/servo_bridge.py --dry-run

# Jalankan normal (deteksi port otomatis atau isi COM5 / /dev/ttyUSB0):
python aerobot/servo-firmware/bridge/servo_bridge.py --port auto
```

- Bridge terhubung ke endpoint pasif `GET http://127.0.0.1:4210/events?display=servo` sehingga tidak mengganggu koneksi layar wajah maupun acknowledgement perintah.
- Hub memancarkan baik event dari perintah wajah (`wake`, `speak`, `listening`, `thinking`, `stop`, `sleep`) maupun laporan voice web dari `/aerobot` (`POST /presence/state`).
- Di launcher mini PC Windows (`aerobot/vision/scripts/start_robot.bat`), Anda cukup mengaktifkan `set "SERVO_PORT=COM5"` (atau `auto`) agar bridge ikut terbuka otomatis bersama hub dan kamera.

Jalankan unit test bridge:

```bash
python -m unittest discover -s aerobot/servo-firmware/bridge -v
```
