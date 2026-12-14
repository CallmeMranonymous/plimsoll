"use client";
import { useState } from "react";
import { tokens } from "@/lib/format";

const W = 300, H = 240, TOP = 28, KEEL = 210;

/**
 * Hull cross-section. The water is the deposit cap being tested (slider); the orange line is the load
 * line, a property of the market that does not move with the slider.
 */
export function Hull({ symbol, cap, capNow, deposits, loadLine, loadLineBounded, sliderMax, onCap }: {
  symbol: string; cap: number; capNow: number; deposits: number; loadLine: number; loadLineBounded: boolean;
  sliderMax: number; onCap: (v: number) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const scaleMax = sliderMax * 1.04;
  const yOf = (t: number) => KEEL - (Math.min(t, scaleMax) / scaleMax) * (KEEL - TOP);
  const waterY = yOf(cap);
  const lineY = loadLineBounded ? yOf(loadLine) : TOP - 6;
  const hull = `M30,${TOP} L270,${TOP} L250,${KEEL - 30} Q150,${KEEL + 18} 50,${KEEL - 30} Z`;
  const step = Math.max(sliderMax / 400, 1e-9);

  return (
    <div className={dragging ? "dragging" : ""}>
      <svg viewBox={`-26 0 ${W + 52} ${H}`} className="w-full h-auto" role="img"
        aria-label={`Deposit cap ${tokens(cap)} ${symbol}; load line ${loadLineBounded ? tokens(loadLine) : `above ${tokens(sliderMax)}`} ${symbol}.`}>
        <defs><clipPath id="hull"><path d={hull} /></clipPath></defs>
        <g clipPath="url(#hull)">
          <g className="water" style={{ transform: `translateY(${waterY}px)` }}>
            <rect x="0" y="0" width={W} height={H} fill="var(--water)" />
            <line x1="0" x2={W} y1="0" y2="0" stroke="var(--deep)" strokeWidth="1.5" />
          </g>
          {/* deposits already in the reserve */}
          <rect x="0" y={yOf(deposits)} width={W} height={H} fill="var(--deep)" opacity="0.14" />
        </g>
        <path d={hull} fill="none" stroke="var(--deep)" strokeWidth="1.5" />
        {/* current on-chain cap tick */}
        <line x1="270" x2="284" y1={yOf(capNow)} y2={yOf(capNow)} stroke="var(--ink)" />
        <text x="286" y={yOf(capNow) + 3} fontSize="11" className="num" fill="var(--ink-2)">cap</text>
        <line x1="16" x2="30" y1={yOf(deposits)} y2={yOf(deposits)} stroke="var(--ink-2)" />
        <text x="14" y={yOf(deposits) + 3} fontSize="11" textAnchor="end" className="num" fill="var(--ink-2)">dep</text>
        {/* load line: the Plimsoll mark */}
        <g>
          <line x1="20" x2="280" y1={lineY} y2={lineY} stroke="var(--loadline)" strokeWidth="2" />
          <circle cx="150" cy={lineY} r="9" fill="none" stroke="var(--loadline)" strokeWidth="1.5" />
          <text x="150" y={lineY - 14} textAnchor="middle" fontSize="12" className="num" fill="var(--loadline)">
            LOAD LINE {loadLineBounded ? tokens(loadLine) : `> ${tokens(sliderMax)}`}
          </text>
        </g>
      </svg>
      <label className="block mt-3">
        <span className="label">Deposit cap tested</span>
        <input className="cap mt-1" type="range" min={0} max={sliderMax} step={step} value={cap}
          aria-valuetext={`${tokens(cap)} ${symbol}`}
          onPointerDown={() => setDragging(true)} onPointerUp={() => setDragging(false)} onBlur={() => setDragging(false)}
          onChange={(e) => onCap(Number(e.target.value))} />
        <span className="flex justify-between num text-[11px] text-ink-2">
          <span>0</span>
          <span>{tokens(cap)} {symbol}{Math.abs(cap - capNow) < step ? " · on-chain cap" : ""}</span>
          <span>{tokens(sliderMax)}</span>
        </span>
      </label>
      {Math.abs(cap - capNow) >= step && (
        <button type="button" onClick={() => onCap(capNow)} className="mt-2 text-[12px] underline underline-offset-2 text-ink-2 hover:text-ink rounded-[2px]">
          Reset to on-chain cap ({tokens(capNow)})
        </button>
      )}
    </div>
  );
}
