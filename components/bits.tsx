"use client";
import { useEffect, useRef, useState } from "react";
import type { Rating } from "@/lib/engine/model";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Tweens a number toward its target over `ms` (cubic ease-out). Non-finite values swap instantly. */
export function useTween(target: number, ms = 600): number {
  const [value, setValue] = useState(target);
  const current = useRef(target);
  useEffect(() => {
    const from = current.current;
    if (!Number.isFinite(target) || !Number.isFinite(from) || from === target || prefersReducedMotion()) {
      current.current = target;
      setValue(target);
      return;
    }
    const start = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const v = from + (target - from) * (1 - Math.pow(1 - p, 3));
      current.current = v;
      setValue(p < 1 ? v : target);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

export const RATING_COLOR: Record<Rating, string> = { OVER: "var(--over)", AT: "var(--at)", BELOW: "var(--below)" };
export const RATING_WORD: Record<Rating, string> = { OVER: "Over the line", AT: "At the line", BELOW: "Below the line" };

/** A number that rolls to its new value and briefly underlines itself when it changes. */
export function Num({ value, format, flash = "var(--ink)", className = "" }: {
  value: number | null; format: (x: number | null) => string; flash?: string; className?: string;
}) {
  const tweened = useTween(value ?? NaN);
  const shown = value === null ? null : Number.isFinite(value) ? tweened : value;
  const [changes, setChanges] = useState(0);
  const prev = useRef(value);
  useEffect(() => {
    if (prev.current !== value) { prev.current = value; setChanges((c) => c + 1); }
  }, [value]);
  return (
    <span key={changes} className={`num ${changes > 0 ? "changed" : ""} ${className}`} style={{ ["--flash" as string]: flash }}>
      {format(shown)}
    </span>
  );
}

/** Finding glyph: solid (over), half-filled (at), hollow (below). Never colour alone. */
export function Glyph({ rating, size = 10 }: { rating: Rating | null; size?: number }) {
  if (!rating) return <span className="num text-ink-3" aria-hidden>–</span>;
  const c = RATING_COLOR[rating];
  return (
    <svg width={size} height={size} viewBox="0 0 10 10" aria-hidden className="inline-block shrink-0">
      <rect x="0.5" y="0.5" width="9" height="9" fill={rating === "OVER" ? c : "none"} stroke={c} />
      {rating === "AT" && <rect x="0.5" y="5" width="9" height="4.5" fill={c} />}
    </svg>
  );
}
