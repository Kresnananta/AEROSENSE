# AEROSENSE Automation Flows (n8n)

Kumpulan workflow **n8n** dan modul JavaScript validator untuk interaksi robot AERO-BOT, normalisasi konteks lingkungan, serta pengambilan keputusan aktuator WATERSENSE.

## Struktur File
- `*.workflow.json` — definisi workflow siap import ke UI n8n:
  - `mist-manual-control.workflow.json` (kendali manual web → antrean DB → MQTT)
  - `mist-sprinkler.workflow.json` (otomasi pompa)
  - `robot-interaction.workflow.json` (pipeline interaksi suara & ekspresi robot)
- `*.js` — kode node JavaScript untuk validasi jawaban LLM, normalisasi lingkungan/ISPU, dan logika mist/robot:
  - `environment-normalizer.js`, `environment-planner.js`, `chat-environment-context.js`, `chat-answer-validation.js`, `mist-decision.js`, `robot-interaction.js`, `robot-answer-validation.js`.

## Cara Menggunakan
1. Buka instance **n8n** Anda → **Import from File** → pilih file `*.workflow.json` yang dibutuhkan.
2. Pilih credential **Header Auth** internal API (`x-aerosense-internal-key`) dan credential **MQTT** di UI n8n (tidak ada secret tersimpan di JSON).
3. Verifikasi logika JS secara otomatis lewat test backend dari root monorepo:
   ```bash
   pnpm test:backend
   ```

Lihat panduan lengkap di [docs/repo-guide.md](../../docs/repo-guide.md).
