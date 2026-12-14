"use client";
import { useMemo, useState } from "react";
import type { Scenario } from "@/lib/engine/model";
import { ratio as fmtRatio, usd } from "@/lib/format";

export interface Curve { points: (Scenario | null)[] }

const W = 720, H = 300, PAD = { l: 48, r: 16, t: 16, b: 36 };

/**
 * Payoff ratio (borrow / net capital) against pump size k on a log axis. Both curves are sampled on the
 * same k grid so switching between them morphs one path into the other.
 */
export function PayoffChart({ ks, active, other, activeLabel, otherLabel, guardK, kMin, kMax, margin }: {
  ks: number[]; active: (Scenario | null)[]; other: (Scenario | null)[] | null;
  activeLabel: string; otherLabel: string | null; guardK: number | null; kMin: number; kMax: number; margin: number;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const peak = Math.max(0, ...active.map((s) => (s && Number.isFinite(s.ratio) ? s.ratio : 0)), ...(other ?? []).map((s) => (s && Number.isFinite(s.ratio) ? s.ratio : 0)));
  const yMax = Math.min(4, Math.max(1.25, peak * 1.15));
  const x = (k: number) => PAD.l + ((Math.log(k) - Math.log(kMin)) / (Math.log(kMax) - Math.log(kMin))) * (W - PAD.l - PAD.r);
  const y = (r: number) => PAD.t + (1 - Math.min(r, yMax) / yMax) * (H - PAD.t - PAD.b);
  const path = (pts: (Scenario | null)[]) =>
    pts.map((s, i) => `${i ? "L" : "M"}${x(ks[i]).toFixed(1)},${y(s && Number.isFinite(s.ratio) ? s.ratio : s ? yMax : 0).toFixed(1)}`).join(" ");
  const activePath = useMemo(() => path(active), [active, ks, yMax]); // eslint-disable-line react-hooks/exhaustive-deps
  const otherPath = useMemo(() => (other ? path(other) : null), [other, ks, yMax]); // eslint-disable-line react-hooks/exhaustive-deps
  const firstOverBudget = active.findIndex((s) => s === null);
  const bestIdx = active.reduce((b, s, i) => (s && (b < 0 || s.ratio > (active[b]?.ratio ?? -1)) ? i : b), -1);
  const ticks = [1.05, 1.1, 1.25, 1.5, 2, 3, 5, 10, 20].filter((k) => k >= kMin && k <= kMax)
    .reduce<number[]>((acc, k) => (acc.length && x(k) - x(acc[acc.length - 1]) < 32 ? acc : [...acc, k]), []);
  const yTicks = [0, 0.5, margin, 1, 1.5, 2, 3, 4].filter((r) => r <= yMax);
  const h = hover !== null ? active[hover] : null;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0, d = Infinity;
    ks.forEach((k, i) => { const dd = Math.abs(x(k) - px); if (dd < d) { d = dd; best = i; } });
    setHover(best);
  };

  const summary = bestIdx >= 0 && active[bestIdx]
    ? `Worst case ${fmtRatio(active[bestIdx]!.ratio)} at a ${active[bestIdx]!.k.toFixed(2)}× pump. Threshold rules at ${margin} and 1.0.`
    : "No attack fits within the capital budget at any pump size.";

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="img" aria-label={`Payoff ratio against pump size. ${summary}`}
        onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {/* Regions */}
        {guardK !== null && guardK < kMax && (
          <g>
            <rect x={x(Math.max(guardK, kMin))} y={PAD.t} width={W - PAD.r - x(Math.max(guardK, kMin))} height={H - PAD.t - PAD.b} fill="var(--paper-2)" />
            <text x={x(Math.max(guardK, kMin)) + 6} y={PAD.t + 14} className="num" fontSize="10" fill="var(--ink-2)">price rejected by TWAP guard →</text>
          </g>
        )}
        {firstOverBudget > 0 && (
          <g>
            <line x1={x(ks[firstOverBudget])} x2={x(ks[firstOverBudget])} y1={PAD.t} y2={H - PAD.b} stroke="var(--ink-3)" strokeDasharray="2 3" />
            <text x={x(ks[firstOverBudget]) + 6} y={H - PAD.b - 6} className="num" fontSize="10" fill="var(--ink-2)">beyond capital budget →</text>
          </g>
        )}
        {/* Axes */}
        {yTicks.map((r) => (
          <g key={r}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(r)} y2={y(r)}
              stroke={r === 1 ? "var(--over)" : r === margin ? "var(--at)" : "var(--rule)"} strokeDasharray={r === 1 || r === margin ? "4 3" : undefined} />
            <text x={PAD.l - 8} y={y(r) + 3} textAnchor="end" className="num" fontSize="10" fill="var(--ink-2)">{r.toFixed(r === margin ? 1 : r % 1 ? 1 : 0)}</text>
          </g>
        ))}
        <text x={W - PAD.r} y={y(1) - 4} textAnchor="end" className="num" fontSize="10" fill="var(--over)">1.0 profitable</text>
        <text x={W - PAD.r} y={y(margin) - 4} textAnchor="end" className="num" fontSize="10" fill="var(--at)">{margin} margin</text>
        {ticks.map((k) => (
          <g key={k}>
            <line x1={x(k)} x2={x(k)} y1={H - PAD.b} y2={H - PAD.b + 4} stroke="var(--ink)" />
            <text x={x(k)} y={H - PAD.b + 16} textAnchor="middle" className="num" fontSize="10" fill="var(--ink-2)">{k}×</text>
          </g>
        ))}
        <line x1={PAD.l} x2={W - PAD.r} y1={H - PAD.b} y2={H - PAD.b} stroke="var(--ink)" />
        <text x={(W + PAD.l) / 2} y={H - 4} textAnchor="middle" fontSize="10" fill="var(--ink-2)" className="num">pump size k (pool price multiple, log scale)</text>
        {/* Curves */}
        {otherPath && <path d={otherPath} fill="none" stroke="var(--ink-3)" strokeWidth="1" strokeDasharray="2 3" className="morph" />}
        <path key={activeLabel + ks.length} d={activePath} pathLength={1} fill="none" stroke="var(--deep)" strokeWidth="1.75" className="plot morph" />
        {bestIdx >= 0 && active[bestIdx] && (
          <g>
            <circle cx={x(ks[bestIdx])} cy={y(active[bestIdx]!.ratio)} r="4" fill="var(--sheet)" stroke="var(--deep)" strokeWidth="1.5" />
            <text x={x(ks[bestIdx]) + 8} y={y(active[bestIdx]!.ratio) - 8} className="num" fontSize="10" fill="var(--deep)">worst case {fmtRatio(active[bestIdx]!.ratio)}</text>
          </g>
        )}
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={x(ks[hover])} x2={x(ks[hover])} y1={PAD.t} y2={H - PAD.b} stroke="var(--ink)" strokeWidth="0.75" />
            <rect x={Math.min(x(ks[hover]) + 8, W - 190)} y={PAD.t + 20} width="180" height="58" fill="var(--sheet)" stroke="var(--ink)" strokeWidth="0.75" />
            <text x={Math.min(x(ks[hover]) + 16, W - 182)} y={PAD.t + 38} className="num" fontSize="11" fill="var(--ink)">
              k {ks[hover].toFixed(3)}× · ratio {h ? fmtRatio(h.ratio) : "—"}
            </text>
            <text x={Math.min(x(ks[hover]) + 16, W - 182)} y={PAD.t + 54} className="num" fontSize="11" fill="var(--ink-2)">
              {h ? `borrow ${usd(h.borrow)} · net ${usd(h.net)}` : "over capital budget"}
            </text>
            <text x={Math.min(x(ks[hover]) + 16, W - 182)} y={PAD.t + 70} className="num" fontSize="11" fill="var(--ink-2)">
              {h ? `limit: ${h.bindingLimit === "oracleGuard" ? "TWAP guard" : h.bindingLimit}` : ""}
            </text>
          </g>
        )}
      </svg>
      <figcaption className="flex gap-6 mt-2 text-[12px] text-ink-2">
        <span className="flex items-center gap-2"><svg width="18" height="4"><line x1="0" x2="18" y1="2" y2="2" stroke="var(--deep)" strokeWidth="1.75" /></svg>{activeLabel}</span>
        {otherLabel && <span className="flex items-center gap-2"><svg width="18" height="4"><line x1="0" x2="18" y1="2" y2="2" stroke="var(--ink-3)" strokeDasharray="2 3" /></svg>{otherLabel}</span>}
        <span className="sr-only">{summary}</span>
      </figcaption>
    </figure>
  );
}
