import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Radio,
  CloudSun,
  MessageCircle,
  Bell,
  Menu,
  X,
  Settings2,
  LockKeyhole,
  FileSpreadsheet,
} from "@/components/ui/aeroIcons";
import { AeroMascot } from "@/components/environment/AeroMascot";
import { useAuth } from "@/hooks/useAuth";
import { useGsapReveal } from "@/hooks/useGsapReveal";
import { whatsAppUrl } from "@/lib/whatsapp";
import "@/styles/landing.css";

const features = [
  {
    title: "Cek udara di titik sensor",
    icon: Radio,
    description: "Lihat pembacaan kualitas udara, suhu, dan kelembapan menurut lokasi sensor.",
    path: "/dashboard",
  },
  {
    title: "Lihat prakiraan cuaca",
    icon: CloudSun,
    description: "Cek perkiraan hujan per jam dan kondisi lingkungan di sekitar Anda.",
    path: "/environment",
  },
  {
    title: "Baca peringatan sensor",
    icon: Bell,
    description: "Lihat titik pemantauan yang perlu diperhatikan dan cara menerima kabar lewat WhatsApp.",
    path: "/alerts",
  },
  {
    title: "Tanya AERO-BOT",
    icon: MessageCircle,
    description: "Tanyakan arti pembacaan udara atau kapan hujan diperkirakan turun.",
    path: "/aerobot",
  },
];

export function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const heroStageRef = useRef<HTMLDivElement>(null);
  const [heroVisible, setHeroVisible] = useState(true);
  const { user } = useAuth();
  const waHref = whatsAppUrl("Mulai");
  useGsapReveal(pageRef, []);

  useEffect(() => {
    const heroEl = heroStageRef.current;
    if (!heroEl || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setHeroVisible(entry ? entry.isIntersecting : true);
      },
      { threshold: 0.12 },
    );
    observer.observe(heroEl);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const root = pageRef.current;
    if (!root || typeof window === "undefined") return;

    let frame = 0;
    const updateScrollBlur = () => {
      frame = 0;
      const y = window.scrollY || window.pageYOffset || 0;
      const progress = Math.min(1, Math.max(0, y / 280));
      root.style.setProperty("--landing-bg-blur", `${(progress * 10).toFixed(2)}px`);
      root.style.setProperty("--landing-bg-scale", `${(1 + progress * 0.04).toFixed(4)}`);
      root.style.setProperty("--landing-bg-dim", `${(progress * 0.24).toFixed(3)}`);
    };

    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(updateScrollBlur);
    };

    updateScrollBlur();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  useEffect(() => {
    const root = pageRef.current;
    if (!root) return;
    const targets = Array.from(root.querySelectorAll<HTMLElement>("[data-scroll-reveal]"));
    if (!targets.length) return;

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || typeof IntersectionObserver === "undefined") {
      targets.forEach((el) => el.classList.add("is-revealed"));
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-revealed");
          } else {
            entry.target.classList.remove("is-revealed");
          }
        }
      },
      { threshold: 0.1, rootMargin: "0px 0px -32px 0px" },
    );

    targets.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={pageRef} className="landing-page">
      <a className="landing-skip" href="#konten">
        Lewati navigasi
      </a>
      <div
        ref={heroStageRef}
        className={`landing-hero-stage${heroVisible ? " is-hero-visible" : " is-hero-hidden"}`}
      >
        <header
          className="landing-header landing-container"
          onKeyDown={(event) => {
            if (event.key === "Escape" && menuOpen) {
              setMenuOpen(false);
              menuButton.current?.focus();
            }
          }}
        >
          <Link to="/" className="landing-brand" aria-label="AEROSENSE Halaman utama">
            <img src="/assets/brand/aerosense-mark.png" alt="" width="40" height="40" />
            <span>
              AERO<strong>SENSE</strong>
            </span>
          </Link>
          <button
            type="button"
            ref={menuButton}
            className="landing-menu-button"
            aria-label={menuOpen ? "Tutup navigasi" : "Buka navigasi"}
            aria-expanded={menuOpen}
            aria-controls="landing-navigation"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
          <nav
            id="landing-navigation"
            className={menuOpen ? "is-open" : ""}
            aria-label="Navigasi halaman utama"
            onClick={() => setMenuOpen(false)}
          >
            <a href="#fitur">Fitur</a>
            <a href="#cara-kerja">Cara kerja</a>
            <a href="#pengelola">Untuk pengelola</a>
            <Link to={user ? "/dashboard" : "/login"} className="landing-nav-login">
              {user ? "Buka dashboard" : "Masuk"}
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </nav>
        </header>
        <section className="landing-hero landing-container">
          <div className="landing-hero-copy" data-reveal>
            <h1>
              Kenali <span>udara dan lingkungan</span> di sekitar Anda
            </h1>
            <p>
              Lihat pembacaan dari titik sensor, prakiraan hujan, dan peringatan lingkungan.
            </p>
            <div className="landing-actions">
              <Link className="landing-button" to="/dashboard">
                Cek kondisi sekitar
                <ArrowRight size={20} />
              </Link>
              {waHref ? (
                <a
                  className="landing-wa-icon"
                  href={waHref}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Chat lewat WhatsApp"
                  title="Chat lewat WhatsApp"
                >
                  <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true">
                    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2m5.81 13.97c-.24.68-1.41 1.3-1.95 1.38-.5.07-1.14.1-1.84-.12-.43-.14-.98-.32-1.69-.63-2.98-1.29-4.92-4.29-5.07-4.49-.15-.2-1.21-1.61-1.21-3.07 0-1.46.77-2.18 1.04-2.48.27-.3.59-.37.79-.37.2 0 .4 0 .57.01.18.01.43-.07.67.51.24.59.83 2.03.9 2.18.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.39-.45.52-.15.15-.3.31-.13.61.17.3.77 1.27 1.66 2.06 1.14 1.02 2.1 1.34 2.4 1.49.3.15.47.13.65-.07.17-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.27.1 1.74.82 2.04.97.3.15.5.22.57.34.08.13.08.73-.16 1.41" />
                  </svg>
                </a>
              ) : (
                <Link
                  className="landing-wa-icon"
                  to="/aerobot"
                  aria-label="Tanya AERO-BOT & WhatsApp"
                  title="Tanya AERO-BOT & WhatsApp"
                >
                  <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true">
                    <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.816 9.816 0 0 0 12.04 2m5.81 13.97c-.24.68-1.41 1.3-1.95 1.38-.5.07-1.14.1-1.84-.12-.43-.14-.98-.32-1.69-.63-2.98-1.29-4.92-4.29-5.07-4.49-.15-.2-1.21-1.61-1.21-3.07 0-1.46.77-2.18 1.04-2.48.27-.3.59-.37.79-.37.2 0 .4 0 .57.01.18.01.43-.07.67.51.24.59.83 2.03.9 2.18.07.15.12.32.02.52-.1.2-.15.32-.3.5-.15.17-.31.39-.45.52-.15.15-.3.31-.13.61.17.3.77 1.27 1.66 2.06 1.14 1.02 2.1 1.34 2.4 1.49.3.15.47.13.65-.07.17-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.27.1 1.74.82 2.04.97.3.15.5.22.57.34.08.13.08.73-.16 1.41" />
                  </svg>
                </Link>
              )}
            </div>
          </div>
          <div className="landing-hero-art" data-reveal>
            <AeroMascot pose="welcome" className="landing-hero-mascot" />
          </div>
        </section>
      </div>

      <main id="konten">
        <section id="fitur" className="landing-features landing-container" aria-labelledby="landing-features-heading">
          <div className="landing-section-heading" data-scroll-reveal>
            <h2 id="landing-features-heading">Yang bisa Anda cek</h2>
          </div>
          <ul className="landing-feature-list">
            {features.map(({ title, icon: Icon, description, path }, index) => (
              <li
                key={path}
                data-scroll-reveal
                style={{ transitionDelay: `${index * 60}ms` }}
              >
                <Link
                  to={path}
                  className="landing-feature-link"
                  data-destination={path}
                  aria-labelledby={`fitur-${path.slice(1)}`}
                  aria-describedby={`info-${path.slice(1)}`}
                >
                  <span className="landing-feature-icon">
                    <Icon size={24} aria-hidden="true" />
                  </span>
                  <span className="landing-feature-copy">
                    <strong id={`fitur-${path.slice(1)}`}>{title}</strong>
                    <span id={`info-${path.slice(1)}`}>{description}</span>
                  </span>
                  <ArrowRight size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section id="cara-kerja" className="landing-workflow landing-container">
          <div className="landing-workflow-intro" data-scroll-reveal>
            <h2>Cara kerja</h2>
            <p>Dari pembacaan sensor hingga tindak lanjut di lokasi.</p>
          </div>
          <ol className="landing-workflow-steps">
            <li data-scroll-reveal style={{ transitionDelay: "0ms" }}>
              <span className="landing-step-number" aria-hidden="true">
                01
              </span>
              <div>
                <h3>Ukur di lokasi</h3>
                <p>Sensor mengirim pembacaan udara dan cuaca mikro dari titik pemasangan.</p>
              </div>
            </li>
            <li data-scroll-reveal style={{ transitionDelay: "80ms" }}>
              <span className="landing-step-number" aria-hidden="true">
                02
              </span>
              <div>
                <h3>Cek kondisi sekitar</h3>
                <p>Lihat pembacaan sensor, riwayat, dan estimasi wilayah di dashboard.</p>
              </div>
            </li>
            <li data-scroll-reveal style={{ transitionDelay: "160ms" }}>
              <span className="landing-step-number" aria-hidden="true">
                03
              </span>
              <div>
                <h3>Tinjau peringatan</h3>
                <p>Pengelola meninjau peringatan dan mengatur tindak lanjut.</p>
              </div>
            </li>
          </ol>
        </section>

        <section id="pengelola" className="landing-management landing-container" data-scroll-reveal>
          <div>
            <h2>Kelola kawasan</h2>
            <p>Atur ambang peringatan pada lokasi yang ditugaskan dan unduh data untuk evaluasi.</p>
            <div className="landing-actions">
              <Link className="landing-button" to={user ? "/management" : "/login"}>
                Kelola kawasan
                <ArrowRight size={18} />
              </Link>
              <Link className="landing-management-link" to="/analytics">
                <FileSpreadsheet size={18} />
                Telusuri riwayat
              </Link>
            </div>
          </div>
          <div className="landing-management-details">
            <p>
              <Settings2 size={21} />
              <span>
                <strong>Ambang peringatan</strong>Waspada, bahaya, batas pulih, dan jeda notifikasi.
              </span>
            </p>
            <p>
              <FileSpreadsheet size={21} />
              <span>
                <strong>Ekspor CSV</strong>Buka di Excel atau Google Sheets.
              </span>
            </p>
            <p>
              <LockKeyhole size={21} />
              <span>
                <strong>Akses per lokasi</strong>Admin menetapkan pengelola untuk setiap lokasi.
              </span>
            </p>
          </div>
        </section>
      </main>
      <footer className="landing-footer landing-container">
        <Link to="/" className="landing-brand">
          <img src="/assets/brand/aerosense-mark.png" alt="" width="30" height="30" />
          <span>
            AERO<strong>SENSE</strong>
          </span>
        </Link>
        <div className="landing-footer-links">
          <Link to="/faq">FAQ</Link>
          <Link to="/terms">Ketentuan Layanan</Link>
          <Link to="/privacy">Kebijakan Privasi</Link>
          <Link to="/dashboard" className="landing-footer-cta">
            <span>Buka pemantauan</span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </footer>
    </div>
  );
}
