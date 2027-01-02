# AERO-BOT Arm Firmware (ESP32 38-Pin + 2× BTS7960 + Motor DC Wiper 12V)

Firmware pengendali sepasang lengan robot **AERO-BOT** berbasis PlatformIO untuk ESP32 38-pin yang terhubung ke PC/Mini PC melalui **USB-C Serial (`115200` baud)**.

Karena motor DC wiper tidak memakai encoder maupun limit switch, posisi lengan dikelola secara **open-loop berbasis waktu asimetris** (`pos ∈ [0.0, 1.0]`, default **700 ms naik** / **450 ms turun** @ **`PWM=60`, `1000 Hz`**) sehingga lengan hanya berayun di rentang **idle tegak (`0°`) → depan (`targetDeg`) → idle (`0°`)**, tidak pernah mundur ke belakang.

---

## 1. Wiring (ESP32 38-Pin → 2× BTS7960)

| Komponen / Pin ESP32 | BTS7960 #1 (Kiri) | BTS7960 #2 (Kanan) | Keterangan |
| --- | --- | --- | --- |
| `GPIO 25` | `RPWM` | — | Arah maju/naik kiri (LEDC ch 0) |
| `GPIO 26` | `LPWM` | — | Arah mundur/turun kiri (LEDC ch 1) |
| `GPIO 18` | — | `RPWM` | Arah maju/naik kanan (LEDC ch 2) |
| `GPIO 19` | — | `LPWM` | Arah mundur/turun kanan (LEDC ch 3) |
| `3V3` | `VCC`, `R_EN`, `L_EN` | `VCC`, `R_EN`, `L_EN` | Daya logika & enable driver |
| `GND` | `GND` | `GND` | **Wajib** common ground |
| Adaptor `12V 5A` (`+`) | `B+` | `B+` | Kabel AWG 18 + kapasitor **4700µF 25V** |
| Adaptor `12V 5A` (`-`) | `B-` | `B-` | Kabel AWG 18 (ground bersama) |
| Motor DC Wiper | `M+` / `M-` (Kiri) | `M+` / `M-` (Kanan) | Jika arah terbalik, atur `inv_l` / `inv_r` |

> **Keselamatan:**
> - **Selalu posisikan kedua lengan tegak lurus ke bawah (`0°` / idle)** sebelum menyalakan ESP32.
> - Motor wiper 12V bertorsi tinggi — uji arah `lu` & `ru` terlebih dahulu tanpa halangan.
> - Tutup `tools/arm_tester.html` / Serial Monitor sebelum menjalankan `bridge/arm_bridge.py` atau `start_robot.bat`.

---

## 2. Build, Upload & Uji Logika (PlatformIO)

```bash
cd aerobot/arm-firmware
pio run
pio run -t upload
pio device monitor -b 115200
```

Override konfigurasi lokal opsional (file `include/config.h` ter-ignore Git):

```bash
cp include/config.example.h include/config.h
```

Uji logika C++ di komputer (opsional):

```bash
g++ -std=c++17 -Wall -Wextra -Werror -I include tools/arm_motion_test.cpp -o amt && ./amt
```

---

## 3. Kalibrasi via Web Serial (`tools/arm_tester.html`)

1. Buka [tools/arm_tester.html](tools/arm_tester.html) di **Google Chrome** atau **Microsoft Edge**.
2. Klik **Hubungkan USB-C (COM)** → pilih port ESP32 (`115200` baud).
3. Luruskan masing-masing lengan ke posisi tegak idle memakai tombol **Geser Turun/Naik (`lj-`/`lj+`, `rj-`/`rj+`)**, lalu klik **Set Posisi Rata Ini = 0° (Idle)**.
4. Uji **▲ Naik** kiri (`lu`) & kanan (`ru`) satu per satu. Bila salah satu bergerak ke belakang, centang **Balik Arah**.
5. Atur **Kecepatan Rotasi (PWM)** (`60`), **Sudut Maksimal Depan** (`180°`), **Waktu Naik** (`700 ms`), **Waktu Turun** (`450 ms`), dan **Durasi Tahan Sapa** (`2000 ms`).
6. Uji **GREET** (rotasi otomatis) atau **Greet 1 / 2 / 3**, **SPEAK (Pose Senyap)**, **IDLE**, **SLEEP**, lalu klik **Simpan Permanen ke ESP32** (`save` ke NVS).
7. Klik **Putuskan Koneksi** dan tutup tab sebelum menjalankan bridge otomatis.

---

## 4. Protokol USB-C Serial (`115200` baud, diakhiri `\n`)

### Perintah Otomasi & Status
| Perintah | Fungsi |
| --- | --- |
| `GREET [1\|2\|3]` / `WAKE` | 3 variasi sapaan manusiawi (1: Lambaian kanan + kiri menyambut, 2: Sambutan asimetris bergantian, 3: Lambaian ganda ceria). Tanpa angka = rotasi otomatis. Kebal interupsi `IDLE`/`SPEAK` pasca-wake. |
| `SPEAK` | 1 gestur angkat singkat (rotasi 3 pose tenang) lalu **tahan diam senyap (`PWM=0`)** selama bicara hingga `IDLE` atau timeout `15 dtk` — suara motor tidak mengganggu robot. |
| `IDLE` / `SLEEP` | Kembalikan kedua lengan ke `0°` lalu matikan PWM |
| `STOP` / `s` | Berhenti darurat seketika (`PWM=0`, dapat menginterupsi `GREET`) |
| `STATUS` / `t` | Cetak posisi, mode, PWM, waktu naik/turun, tahan sapa, dan status invert |
| `HELP` / `?` | Tampilkan daftar perintah |

### JSON Satu Baris (Kompatibel `aerobot/display` & `aerobot/vision`)
- `{"action":"wake|waking|speak|speaking|listening|thinking|sleep|sleeping|stop"}`
- `{"type":"person_greet|person_engaged"}`

### Perintah Manual & Kalibrasi
| Perintah | Fungsi |
| --- | --- |
| `bu` / `bd` | Naik / turun kedua tangan bersamaan |
| `lu` / `ld` / `ru` / `rd` | Naik / turun tangan kiri atau kanan satuan |
| `demo_b` / `demo_g` | Demo barengan / bergantian satu siklus |
| `lj+` / `lj-` / `rj+` / `rj-` | Jog geser singkat (`60 ms`) untuk meluruskan `0°` |
| `set0_l` / `set0_r` | Set posisi saat ini = `0°` (idle) |
| `pwm <40..220>` | Atur duty PWM (`1000 Hz`, 8-bit) |
| `tdeg <15..180>` | Atur sudut maksimal depan |
| `up <ms>` / `trv <ms>` | Waktu tempuh naik `idle → depan` (`200..5000 ms`) |
| `down <ms>` | Waktu tempuh turun `depan → idle` (`200..5000 ms`) |
| `l_boost <80..140>` | Kompensasi persentase durasi naik lengan kiri (default `112%`) agar setinggi kanan |
| `speak_pct <20..100>` | Tinggi angkat pose `SPEAK` (default `80%` dari sudut maksimal depan) |
| `hold <ms>` | Durasi tahan sapa di atas (`0..10000 ms`) |
| `inv_l <0\|1>` / `inv_r <0\|1>` | Balik arah motor kiri / kanan |
| `save` / `reset_cal` | Simpan / hapus kalibrasi permanen di NVS ESP32 |

---

## 5. Sinkronisasi Otomatis dengan Sistem AERO-BOT (`bridge/arm_bridge.py`)

```bash
pip install -r aerobot/arm-firmware/bridge/requirements.txt

# Uji pembacaan event dari hub tanpa perlu colok ESP32
python aerobot/arm-firmware/bridge/arm_bridge.py --dry-run

# Jalankan normal (deteksi port otomatis atau isi COMx) + log balasan ESP32
python aerobot/arm-firmware/bridge/arm_bridge.py --port auto --verbose
```

- Mendengarkan channel pasif `GET http://127.0.0.1:4210/events?display=arm` (menerima event `wake`/`sleep` dari hub maupun `POST /presence/state` dari voice web `/aerobot`).
- Otomatis menguras buffer RX, menyinkronkan ulang state setelah reconnect, dan mengirim `SLEEP` saat ditutup rapi (`Ctrl+C`).
- Launcher Windows `aerobot/vision/scripts/start_robot.bat` otomatis membuka bridge dengan `ARM_PORT=auto` (isi `set "ARM_PORT=none"` bila ingin menonaktifkan sementara).

Jalankan unit test bridge:

```bash
python -m unittest discover -s aerobot/arm-firmware/bridge -v
```
