import { useEffect, type RefObject } from "react";
import gsap from "gsap";

export function useGsapReveal(
  containerRef: RefObject<HTMLElement | null>,
  deps: readonly unknown[] = [],
) {
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const targets = root.querySelectorAll<HTMLElement>("[data-reveal]");
      if (!targets.length) return;
      gsap.fromTo(
        targets,
        { y: 14, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.45,
          stagger: 0.055,
          ease: "power2.out",
          clearProps: "transform,opacity",
        },
      );
    });

    return () => mm.revert();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
