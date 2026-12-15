import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown } from "@/components/ui/aeroIcons";
import { ROUTES } from "@/lib/constants";

function InfoShell({
  title,
  subtitle,
  active,
  children,
}: {
  title: string;
  subtitle: string;
  active: "faq" | "terms" | "privacy";
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#f4f8fd] text-[#102436]">
      <header className="border-b border-[#dce8f5] bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-5 py-4">
          <Link to={ROUTES.HOME} className="inline-flex items-center gap-2.5 text-xl font-semibold text-[#0b6ee8]">
            <img src="/assets/brand/aerosense-mark.png" alt="" width="32" height="32" />
            <span>
              AERO<strong>SENSE</strong>
            </span>
          </Link>
          <nav className="flex flex-wrap items-center gap-5 text-sm font-semibold" aria-label="Informasi layanan">
            <Link
              to={ROUTES.FAQ}
              className={active === "faq" ? "text-[#0b6ee8]" : "text-[#4c6782] hover:text-[#102436]"}
            >
              FAQ
            </Link>
            <Link
              to={ROUTES.TERMS}
              className={active === "terms" ? "text-[#0b6ee8]" : "text-[#4c6782] hover:text-[#102436]"}
            >
              Ketentuan Layanan
            </Link>
            <Link
              to={ROUTES.PRIVACY}
              className={active === "privacy" ? "text-[#0b6ee8]" : "text-[#4c6782] hover:text-[#102436]"}
            >
              Privasi
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 py-10">
        <Link
          to={ROUTES.ENVIRONMENT}
          className="mb-6 inline-flex items-center gap-2 rounded-full border border-[#d5e4f5] bg-white px-4 py-2 text-sm font-semibold text-[#0b6ee8] transition hover:bg-[#edf5ff]"
        >
          <ArrowRight size={16} className="rotate-180" aria-hidden="true" />
          Kembali ke pemantauan
        </Link>

        <h1 className="text-3xl font-bold tracking-tight text-[#102436] sm:text-4xl">{title}</h1>
        <p className="mt-2 text-base text-[#4c6782]">{subtitle}</p>

        <div className="mt-8 space-y-7 rounded-2xl border border-[#dce8f5] bg-white p-6 sm:p-9">
          {children}
        </div>
      </main>
    </div>
  );
}

const FAQ_ITEMS = [
  {
    q: "Bagaimana cara AEROSENSE menghitung AQI?",
    a: "AEROSENSE menggunakan standar Indeks Standar Pencemar Udara (ISPU) Indonesia sesuai Permen LHK No. 14 Tahun 2020 berdasarkan konsentrasi PM2.5, bukan standar US AQI.",
  },
  {
    q: "Apakah pemantauan cuaca dan udara harus memakai titik sensor?",
    a: "Tidak selalu. Jika izin lokasi browser diaktifkan, halaman Lingkungan otomatis menampilkan prakiraan cuaca, kualitas udara, kondisi tanah, dan risiko banjir sesuai koordinat lokasi Anda saat ini.",
  },
  {
    q: "Apa bedanya data estimasi wilayah dan pembacaan sensor aktual?",
    a: "Estimasi wilayah berasal dari model cuaca dan atmosfer (Open-Meteo/CAMS, BMKG, dan sumber publik resmi), sedangkan pembacaan sensor aktual berasal langsung dari perangkat sensor AEROSENSE yang terpasang di lokasi.",
  },
  {
    q: "Bagaimana cara kerja AERO-BOT dan fitur suara?",
    a: "AERO-BOT menjawab pertanyaan seputar cuaca, kualitas udara, dan aktivitas luar ruang menggunakan data lingkungan terbaru. Tombol Dengarkan memutar ringkasan suara dan menyimpannya sementara di cache browser agar tidak mengulang permintaan.",
  },
  {
    q: "Siapa yang bisa mengatur ambang batas peringatan atau mengunduh laporan?",
    a: "Pengaturan ambang batas peringatan dan pengelolaan node hanya tersedia untuk akun dengan peran pengelola/admin lokasi, sedangkan unduhan laporan lingkungan tersedia untuk admin dan auditor.",
  },
];

export function FaqPage() {
  return (
    <InfoShell
      title="Pertanyaan yang Sering Diajukan (FAQ)"
      subtitle="Penjelasan singkat mengenai pemantauan udara, cuaca, sensor, dan AERO-BOT."
      active="faq"
    >
      <div className="divide-y divide-[#e6eff8]">
        {FAQ_ITEMS.map((item) => (
          <details key={item.q} className="group py-4 first:pt-0 last:pb-0">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-lg font-bold text-[#102436]">
              <span>{item.q}</span>
              <ChevronDown
                size={18}
                className="shrink-0 text-[#4c6782] transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <p className="mt-2.5 text-base leading-relaxed text-[#2d455e]">{item.a}</p>
          </details>
        ))}
      </div>
    </InfoShell>
  );
}

export function TermsPage() {
  return (
    <InfoShell
      title="Ketentuan Layanan"
      subtitle="Terakhir diperbarui: Desember 2026"
      active="terms"
    >
      <section className="space-y-2">
        <h2 className="text-xl font-bold text-[#102436]">1. Ruang Lingkup Layanan</h2>
        <p className="text-base leading-relaxed text-[#2d455e]">
          AEROSENSE menyediakan dasbor pemantauan kualitas udara, cuaca, kebencanaan wilayah, serta
          asisten informasi AERO-BOT untuk mendukung pengambilan keputusan aktivitas harian dan
          pengelolaan kawasan.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-bold text-[#102436]">2. Sifat Informasi</h2>
        <p className="text-base leading-relaxed text-[#2d455e]">
          Data estimasi wilayah, prakiraan cuaca, dan informasi kebencanaan bersifat informatif dan
          mengacu pada penyedia model maupun otoritas resmi (seperti BMKG). Untuk kondisi darurat,
          selalu ikuti arahan resmi pemerintah dan instansi kebencanaan setempat.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-bold text-[#102436]">3. Akun dan Hak Akses</h2>
        <p className="text-base leading-relaxed text-[#2d455e]">
          Pengguna bertanggung jawab menjaga kerahasiaan kredensial akun masing-masing. Perubahan
          konfigurasi sensor, aturan peringatan, dan data lokasi hanya boleh dilakukan oleh pihak
          yang diberi wewenang.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-bold text-[#102436]">4. Penggunaan yang Dilarang</h2>
        <p className="text-base leading-relaxed text-[#2d455e]">
          Dilarang menyalahgunakan API, melakukan pengiriman permintaan otomatis secara berlebihan,
          atau mencoba mengakses data node yang bukan hak akses akun Anda.
        </p>
      </section>
    </InfoShell>
  );
}

export function PrivacyPage() {
  return (
    <InfoShell
      title="Kebijakan Privasi"
      subtitle="Terakhir diperbarui: Desember 2026"
      active="privacy"
    >
      <section className="space-y-2">
        <h2 className="text-xl font-bold text-[#102436]">1. Data yang Kami Gunakan</h2>
        <p className="text-base leading-relaxed text-[#2d455e]">
          Saat Anda masuk ke akun, kami memproses alamat email dan peran akses untuk autentikasi.
          Untuk fitur notifikasi WhatsApp opsional, nomor tujuan hanya digunakan jika Anda
          mengaktifkannya secara sadar.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-bold text-[#102436]">2. Data Lokasi Perangkat</h2>
        <p className="text-base leading-relaxed text-[#2d455e]">
          Jika Anda mengizinkan akses lokasi pada browser, koordinat (lintang dan bujur) hanya
          digunakan untuk mengambil data cuaca, kualitas udara, dan peta di sekitar posisi Anda.
          Koordinat tidak digunakan untuk pelacakan iklan.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-bold text-[#102436]">3. Interaksi AERO-BOT dan Audio</h2>
        <p className="text-base leading-relaxed text-[#2d455e]">
          Pertanyaan yang dikirimkan ke AERO-BOT diproses untuk menghasilkan jawaban berbasis data
          lingkungan terkini. Hasil audio suara disimpan sementara di cache browser perangkat Anda
          untuk mempercepat pemutaran ulang.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-bold text-[#102436]">4. Penyimpanan Lokal</h2>
        <p className="text-base leading-relaxed text-[#2d455e]">
          AEROSENSE menyimpan sesi login dan cache data ringkas di penyimpanan browser agar aplikasi
          tetap responsif saat berpindah halaman. Anda dapat menghapusnya kapan saja melalui
          pengaturan browser atau keluar dari akun.
        </p>
      </section>
    </InfoShell>
  );
}
