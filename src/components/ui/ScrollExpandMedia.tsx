import { useEffect, useRef, useState, type ReactNode } from "react";

interface ScrollExpandMediaProps {
  mediaSrc: string;
  bgImageSrc: string;
  title: string;
  subtitle?: string;
  scrollHint?: string;
  children?: ReactNode;
}

export function ScrollExpandMedia({
  mediaSrc,
  bgImageSrc,
  title,
  subtitle,
  scrollHint = "Gulir untuk melihat lebih lanjut",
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
      const el = sectionRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const viewH = window.innerHeight || 800;
      const raw = (viewH * 0.75 - rect.top) / (viewH * 0.65);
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

  const mediaWidth = 320 + progress * (isMobile ? 540 : 960);
  const mediaHeight = 300 + progress * (isMobile ? 140 : 220);
  const textShift = progress * (isMobile ? 14 : 10);
  const words = title.trim().split(/\s+/);
  const firstPart = words.slice(0, Math.ceil(words.length / 2)).join(" ");
  const secondPart = words.slice(Math.ceil(words.length / 2)).join(" ");

  return (
    <div ref={sectionRef} className="overflow-x-hidden">
      <section className="relative flex flex-col items-center justify-start">
        <div
          className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[72dvh] transition-opacity duration-200"
          style={{ opacity: Math.max(0.08, 1 - progress * 0.9) }}
        >
          <img
            src={bgImageSrc}
            alt=""
            className="h-full w-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#f5f9ff] via-transparent to-[#f5f9ff]" />
        </div>

        <div className="relative z-10 flex min-h-[68dvh] w-full flex-col items-center justify-center px-4 py-12">
          <div
            className="relative overflow-hidden rounded-3xl border border-white/50 shadow-[0_24px_60px_-20px_rgba(11,35,66,0.35)] transition-[width,height] duration-100 ease-out"
            style={{
              width: `${mediaWidth}px`,
              height: `${mediaHeight}px`,
              maxWidth: "92vw",
              maxHeight: "64dvh",
            }}
          >
            <img
              src={mediaSrc}
              alt={title}
              className="h-full w-full object-cover"
            />
            <div
              className="absolute inset-0 bg-gradient-to-t from-[#0b2342]/70 via-[#0b2342]/25 to-transparent"
              style={{ opacity: Math.max(0.35, 0.85 - progress * 0.4) }}
            />
            <div className="absolute inset-x-0 bottom-5 z-10 flex flex-col items-center gap-1 px-4 text-center text-white">
              {subtitle && (
                <p
                  className="text-xs font-semibold tracking-wide text-[#d9f56c] sm:text-sm"
                  style={{ transform: `translateX(-${textShift}vw)` }}
                >
                  {subtitle}
                </p>
              )}
              {scrollHint && progress < 0.85 && (
                <span
                  className="mt-1 rounded-full bg-white/20 px-4 py-1 text-xs font-semibold text-white backdrop-blur-sm"
                  style={{ transform: `translateX(${textShift}vw)` }}
                >
                  {scrollHint}
                </span>
              )}
            </div>
          </div>

          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 px-4 text-center">
            <h2
              className="text-3xl font-bold tracking-tight text-white drop-shadow-[0_4px_16px_rgba(11,35,66,0.55)] sm:text-5xl lg:text-6xl"
              style={{ transform: `translateX(-${textShift}vw)` }}
            >
              {firstPart}
            </h2>
            {secondPart && (
              <h2
                className="text-3xl font-bold tracking-tight text-[#d9f56c] drop-shadow-[0_4px_16px_rgba(11,35,66,0.55)] sm:text-5xl lg:text-6xl"
                style={{ transform: `translateX(${textShift}vw)` }}
              >
                {secondPart}
              </h2>
            )}
          </div>
        </div>

        <div className="relative z-10 w-full">{children}</div>
      </section>
    </div>
  );
}
