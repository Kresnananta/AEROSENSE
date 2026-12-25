import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown } from "@/components/ui/aeroIcons";
import { ROUTES } from "@/lib/constants";
import "@/styles/infoPages.css";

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
    <div className="info-page">
      <header className="info-header">
        <div className="info-header-inner">
          <Link to={ROUTES.HOME} className="info-brand">
            <img src="/assets/brand/aerosense-mark.png" alt="" width="28" height="28" />
            <span>
              AERO<strong>SENSE</strong>
            </span>
          </Link>
          <nav className="info-nav" aria-label="Informasi layanan">
            <Link to={ROUTES.FAQ} className={active === "faq" ? "is-active" : undefined}>
              FAQ
            </Link>
            <Link to={ROUTES.TERMS} className={active === "terms" ? "is-active" : undefined}>
              Ketentuan Layanan
            </Link>
            <Link to={ROUTES.PRIVACY} className={active === "privacy" ? "is-active" : undefined}>
              Kebijakan Privasi
            </Link>
          </nav>
        </div>
      </header>

      <main className="info-main">
        <Link to={ROUTES.ENVIRONMENT} className="info-back">
          <ArrowRight size={15} aria-hidden="true" />
          Kembali ke pemantauan
        </Link>

        <div className="info-title-block">
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>

        <div className="info-document">{children}</div>

        <footer className="info-footer">
          <span>AEROSENSE · Pemantauan Udara &amp; Lingkungan</span>
          <div className="info-footer-links">
            <Link to={ROUTES.FAQ}>FAQ</Link>
            <Link to={ROUTES.TERMS}>Ketentuan Layanan</Link>
            <Link to={ROUTES.PRIVACY}>Kebijakan Privasi</Link>
          </div>
        </footer>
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
    a: "Estimasi wilayah berasal dari sumber publik (BMKG untuk cuaca utama & gempa M5,0+; Open-Meteo untuk pelengkap UV, per jam, dan 7 hari · CC BY 4.0; serta NASA FIRMS untuk titik panas), sedangkan pembacaan sensor aktual berasal langsung dari perangkat sensor AEROSENSE yang terpasang di lokasi.",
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
      <div>
        {FAQ_ITEMS.map((item) => (
          <details key={item.q} className="info-faq-item">
            <summary>
              <span>{item.q}</span>
              <ChevronDown size={17} aria-hidden="true" />
            </summary>
            <p className="info-faq-answer">{item.a}</p>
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
      <section className="info-section">
        <h2>1. Ruang Lingkup Layanan</h2>
        <p>
          AEROSENSE menyediakan dasbor pemantauan kualitas udara, cuaca, kebencanaan wilayah, serta
          asisten informasi AERO-BOT untuk mendukung pengambilan keputusan aktivitas harian dan
          pengelolaan kawasan.
        </p>
      </section>
      <section className="info-section">
        <h2>2. Sifat Informasi</h2>
        <p>
          Data estimasi wilayah, prakiraan cuaca, dan informasi kebencanaan bersifat informatif dan
          mengacu pada penyedia model maupun otoritas resmi (seperti BMKG). Untuk kondisi darurat,
          selalu ikuti arahan resmi pemerintah dan instansi kebencanaan setempat.
        </p>
      </section>
      <section className="info-section">
        <h2>3. Akun dan Hak Akses</h2>
        <p>
          Pengguna bertanggung jawab menjaga kerahasiaan kredensial akun masing-masing. Perubahan
          konfigurasi sensor, aturan peringatan, dan data lokasi hanya boleh dilakukan oleh pihak
          yang diberi wewenang.
        </p>
      </section>
      <section className="info-section">
        <h2>4. Penggunaan yang Dilarang</h2>
        <p>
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
      <section className="info-section">
        <h2>1. Data yang Kami Gunakan</h2>
        <p>
          Saat Anda masuk ke akun, kami memproses alamat email dan peran akses untuk autentikasi.
          Untuk fitur notifikasi WhatsApp opsional, nomor tujuan hanya digunakan jika Anda
          mengaktifkannya secara sadar.
        </p>
      </section>
      <section className="info-section">
        <h2>2. Data Lokasi Perangkat</h2>
        <p>
          Jika Anda mengizinkan akses lokasi pada browser, koordinat (lintang dan bujur) hanya
          digunakan untuk mengambil data cuaca, kualitas udara, dan peta di sekitar posisi Anda.
          Koordinat tidak digunakan untuk pelacakan iklan.
        </p>
      </section>
      <section className="info-section">
        <h2>3. Interaksi AERO-BOT dan Audio</h2>
        <p>
          Pertanyaan yang dikirimkan ke AERO-BOT diproses untuk menghasilkan jawaban berbasis data
          lingkungan terkini. Hasil audio suara disimpan sementara di cache browser perangkat Anda
          untuk mempercepat pemutaran ulang.
        </p>
      </section>
      <section className="info-section">
        <h2>4. Penyimpanan Lokal</h2>
        <p>
          AEROSENSE menyimpan sesi login dan cache data ringkas di penyimpanan browser agar aplikasi
          tetap responsif saat berpindah halaman. Anda dapat menghapusnya kapan saja melalui
          pengaturan browser atau keluar dari akun.
        </p>
      </section>
    </InfoShell>
  );
}
