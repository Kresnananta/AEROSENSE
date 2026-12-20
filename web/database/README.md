# AEROSENSE Database (Supabase)

Skema PostgreSQL, Row Level Security (RLS), Supabase Edge Functions, dan template email untuk platform AEROSENSE.

## Struktur Folder
- `migrations/` — migrasi SQL berurutan (`001_aerosense.sql` s.d. `026_security_hardening_and_rls.sql`, ditambah migrasi fault detection gateway `20261028000000_gateway_fault_detection.sql` dan `20261209000000_gateway_audit_fixes.sql`).
- `functions/gateway-ingest/index.ts` — Edge Function penerima payload telemetri & hasil deteksi GRU dari `gateway/raspi-gru/uploader.py`.
- `templates/confirmation-email.html` — template HTML email konfirmasi akun Supabase Auth.

## Cara Menerapkan Migrasi
1. **Lewat Supabase SQL Editor (manual)**:
   - Buka Dashboard Supabase → **SQL Editor**.
   - Jalankan file di `migrations/` secara berurutan (mulai dari migrasi terbaru yang belum diterapkan).
2. **Lewat Supabase CLI (opsional)**:
   - Pastikan proyek sudah terhubung (`supabase link --project-ref <ref>`), lalu jalankan `supabase db push` atau deploy Edge Function:
     ```bash
     supabase functions deploy gateway-ingest --workdir web/database
     ```

Lihat panduan lengkap di [docs/repo-guide.md](../../docs/repo-guide.md).
