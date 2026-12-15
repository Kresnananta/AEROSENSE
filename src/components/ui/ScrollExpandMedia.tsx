import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "@/components/ui/aeroIcons";

interface ScrollExpandMediaProps {
  mediaSrc: string;
  bgImageSrc: string;
  title: string;
  subtitle?: string;
  ctaLabel?: string;
  ctaTo?: string;
  scrollHint?: string;
  header?: ReactNode;
  children?: ReactNode;
}

export function ScrollExpandMedia({
  mediaSrc,
  bgImageSrc,
  title,
  subtitle,
  ctaLabel,
  ctaTo,
  scrollHint = "Gulir untuk melihat lebih lanjut",
  header,
  children,
}: ScrollExpandMediaProps) {
  const [progress, setProgress] = useState(0);
  const [isMobile, setIsMobile] = useState(false);
  const sectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 768);
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setProgress(1);
      return;
    }

    let raf = 0;
    const update = () => {
      raf = 0;
      const viewH = window.innerHeight || 800;
      const raw = window.scrollY / (viewH * 0.45);
      setProgress(Math.min(Math.max(raw, 0), 1));
    };

    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, []);

  const mediaWidth = 340 + progress * (isMobile ? 540 : 960);
  const mediaHeight = 360 + progress * (isMobile ? 160 : 260);
  const textShift = progress * (isMobile ? 12 : 8);
  const words = title.trim().split(/\s+/);
  const firstPart = words.slice(0, Math.ceil(words.length / 2)).join(" ");
  const secondPart = words.slice(Math.ceil(words.length / 2)).join(" ");

  return (
    <div ref={sectionRef} className="overflow-x-hidden">
      <section className="relative flex flex-col items-center justify-start">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[100dvh] transition-opacity duration-200"
          style={{ opacity: Math.max(0.06, 1 - progress * 0.85) }}
        >
          <img
            src={bgImageSrc}
            alt=""
            className="h-full w-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0b2342]/45 via-[#0b2342]/20 to-[#f5f9ff]" />
        </div>

        {header && <div className="relative z-30 w-full">{header}</div>}

        <div className="relative z-10 flex min-h-[calc(100dvh-84px)] w-full flex-col items-center justify-center px-4 pb-12 pt-4">
          <div
            className="relative overflow-hidden rounded-3xl border border-white/45 shadow-[0_24px_64px_-20px_rgba(11,35,66,0.42)] transition-[width,height] duration-100 ease-out"
            style={{
              width: `${mediaWidth}px`,
              height: `${mediaHeight}px`,
              maxWidth: "92vw",
              maxHeight: "68dvh",
            }}
          >
            <img
              src={mediaSrc}
              alt={title}
              className="h-full w-full object-cover"
            />
            <div
              className="absolute inset-0 bg-gradient-to-t from-[#0b2342]/75 via-[#0b2342]/30 to-[#0b2342]/15"
              style={{ opacity: Math.max(0.35, 0.85 - progress * 0.35) }}
            />
            <div className="absolute inset-x-0 bottom-6 z-10 flex flex-col items-center gap-2.5 px-5 text-center text-white">
              {subtitle && (
                <p
                  className="max-w-lg text-sm font-medium text-white/90 sm:text-base"
                  style={{ transform: `translateX(-${textShift}vw)` }}
                >
                  {subtitle}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-center gap-3">
                {ctaLabel && ctaTo && (
                  <Link
                    to={ctaTo}
                    className="inline-flex items-center gap-2 rounded-full bg-[#d9f56c] px-5 py-2.5 text-sm font-bold text-[#102436] transition hover:bg-[#cef050]"
                  >
                    {ctaLabel}
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                )}
                {scrollHint && progress < 0.85 && (
                  <span className="rounded-full bg-white/18 px-4 py-2 text-xs font-semibold text-white backdrop-blur-sm">
                    {scrollHint}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-0 top-[26%] z-20 flex flex-col items-center justify-center gap-1 px-4 text-center">
            <h1
              className="text-3xl font-bold tracking-tight text-white drop-shadow-[0_4px_18px_rgba(11,35,66,0.6)] sm:text-5xl lg:text-6xl"
              style={{ transform: `translateX(-${textShift}vw)` }}
            >
              {firstPart}
            </h1>
            {secondPart && (
              <p
                className="text-3xl font-bold tracking-tight text-[#d9f56c] drop-shadow-[0_4px_18px_rgba(11,35,66,0.6)] sm:text-5xl lg:text-6xl"
                style={{ transform: `translateX(${textShift}vw)` }}
              >
                {secondPart}
              </p>
            )}
          </div>
        </div>

        <div className="relative z-10 w-full">{children}</div>
      </section>
    </div>
  );
}
