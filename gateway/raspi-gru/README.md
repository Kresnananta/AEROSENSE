# AEROSENSE runtime Raspberry Pi

Dokumentasi lengkap (penjelasan GRU, deteksi drift, IDW, instalasi, command, troubleshooting):
[README utama](../README.md).

Ringkas, dari folder ini:

    python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
    .venv/bin/python check.py                                   # self-test
    .venv/bin/python run.py --port /dev/serial/by-id/... --baud 9600   # gateway live (E220 via USB-TTL)
    .venv/bin/python monitor.py                                 # pantau semua node
    .venv/bin/python run.py --input examples/demo-3.jsonl --settings settings.demo-3.json --verbose --delay 0.3   # demo

run.py tanpa --port memutar data demo simulasi. Service systemd: deploy/aerosense.service
(langkah pemasangan di README utama, bagian 7.9).

PM2.5 (models/pm25.json). Node mengirim tegangan Sharp (dv); gateway mengonversinya.
- mode "estimate" (sekarang): PM2.5 = (dv - zero_dust_v) / 0,5 x 100 ug/m3 dari rumus datasheet, dikirim
  ke Supabase sebagai metrics.pm25_ug_m3 dengan quality.pm25.calibrated = false. zero_dust_v per node
  diisi di nominal_nodes (tegangan udara bersih yang diukur); node tanpa entri memakai 0,9 V datasheet.
- mode "calibrated": hanya node dengan profil hasil training/fit_pm25.py yang lolos evaluasi (bagian nodes)
  yang mengirim pm25_ug_m3 (quality.pm25.calibrated = true).
Profil kalibrasi yang lolos selalu dipakai di kedua mode. Di Supabase, ae_nodes.pm25_validated menentukan
apakah pm25_ug_m3 dipakai untuk alert WhatsApp dan dataset training.
