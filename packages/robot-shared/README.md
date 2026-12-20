# `@aerosense/robot-shared`

Package workspace internal yang menyediakan kontrak & logika kondisi/mood robot bersama lintas `web/frontend` dan `web/backend`.

## Ekspor
- `@aerosense/robot-shared/condition` → `robotCondition.mjs` (dengan deklarasi tipe `robotCondition.d.mts`).

## Penggunaan
Package ini otomatis terhubung saat menjalankan `pnpm install` dari root monorepo. Setiap perubahan pada `robotCondition.mjs` langsung memengaruhi frontend dan backend, jadi jalankan verifikasi setelah mengedit:

```bash
pnpm typecheck
pnpm build
pnpm test:backend
```

Lihat panduan lengkap di [docs/repo-guide.md](../../docs/repo-guide.md).
