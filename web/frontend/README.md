# AEROSENSE Web Frontend

Aplikasi SPA dashboard pemantauan kualitas udara & lingkungan berbasis **React 19**, **TypeScript**, **Vite 8**, dan **Tailwind CSS v4** (`@aerosense/web-frontend`).

## Prasyarat
- Node.js >= 22 dan `pnpm` (`11.25.0`)
- Jalankan `pnpm install` sekali dari root monorepo.

## Konfigurasi
Buat file lokal `web/frontend/.env.local` (otomatis ter-ignore Git) untuk variabel Vite (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, dll.).

## Menjalankan & Build

Dari **root monorepo**:
```bash
pnpm dev            # Vite dev server (proxy /api -> http://127.0.0.1:8080)
pnpm typecheck      # Typecheck TypeScript (tsc -b --noEmit)
pnpm lint           # Lint via oxlint
pnpm build          # Production build -> web/frontend/dist/
pnpm demo:build     # Demo build -> web/frontend/dist-demo/
```

Atau dengan filter workspace:
```bash
pnpm --filter @aerosense/web-frontend dev
pnpm --filter @aerosense/web-frontend preview
```

## Ketergantungan Lintas-Monorepo
- Menggunakan `@aerosense/robot-shared` (`packages/robot-shared/robotCondition.mjs`).
- Membundel aset wajah robot dari `aerobot/display/screen/` saat build.

Lihat panduan lengkap di [docs/repo-guide.md](../../docs/repo-guide.md).
