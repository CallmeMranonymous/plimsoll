"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_PARAMS, assess, effectivePools, guardK, guardMaxPriceRatio, kGrid, rate, sweep, type Rating, type Scenario,
} from "@/lib/engine/model";
import type { LedgerRow, MarketRow, PoolData } from "@/lib/data";
import { pct, ratio as fmtRatio, shortAddr, tokens, usd, utc } from "@/lib/format";
import { Glyph, Num, RATING_COLOR, RATING_WORD } from "./bits";
import { CoinGeckoAttribution } from "./Attribution";
import { Hull } from "./Hull";
import { PayoffChart } from "./PayoffChart";

type Mode = "guarded" | "drag";

export function Terminal({ ledger, current, market, pools, snapshot }: {
  ledger: LedgerRow[]; current: string; market: MarketRow; pools: PoolData; snapshot: { slot: number; capturedAt: string };
}) {
  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6">
      <Masthead pools={pools} snapshot={snapshot} />
      <p className="serif text-[17px] sm:text-[19px] leading-snug m-0 pt-4 pb-3 lg:pt-5 border-b border-rule">
        <span className="block max-w-[46em]">Could someone pump a token&rsquo;s price and borrow more than it cost them? Plimsoll checks each Kamino market it surveys.</span>
      </p>
      <div className="grid grid-cols-[minmax(0,1fr)] lg:grid-cols-[280px_minmax(0,1fr)] gap-x-8">
        <Ledger rows={ledger} current={current} />
        <main className="min-w-0 py-5 lg:py-6">
          {pools.ok
            ? <Survey key={current} market={market} pools={pools} />
            : <PoolsError market={market} pools={pools} />}
        </main>
      </div>
      <footer className="border-t border-rule py-6 text-[12px] leading-relaxed text-ink-2 flex flex-wrap gap-x-6 gap-y-2">
        <span>Plimsoll estimates whether current Solana collateral market parameters make a Mango-style price-manipulation attack economically profitable.</span>
        <Link href="/method" className="underline underline-offset-2">Method and assumptions</Link>
        <span>Pool data: CoinGecko on-chain API. Market data: Kamino Lend reserve accounts.</span>
        <CoinGeckoAttribution />
        <a href="https://github.com/CallmeMranonymous/plimsoll" target="_blank" rel="noreferrer" className="underline underline-offset-2">Source on GitHub</a>
      </footer>
    </div>
  );
}

function useNow(intervalMs = 1000): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0); // after mount, so server and client HTML match
    const id = setInterval(tick, intervalMs);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [intervalMs]);
  return now;
}

function age(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s ago`;
  return `${Math.floor(m / 60)}h ${m % 60}m ago`;
}

function Masthead({ pools, snapshot }: { pools: PoolData; snapshot: { slot: number; capturedAt: string } }) {
  const now = useNow();
  const fetched = pools.ok ? new Date(pools.fetchedAt).getTime() : NaN;
  const stale = now !== null && now - fetched > 10 * 60 * 1000;
  return (
    <header className="flex flex-wrap items-baseline gap-x-6 gap-y-1 border-b border-ink py-3">
      <Link href="/" className="flex items-center gap-2 no-underline">
        <svg width="22" height="14" viewBox="0 0 22 14" aria-hidden><circle cx="11" cy="7" r="6" fill="none" stroke="var(--loadline)" strokeWidth="1.5" /><line x1="0" x2="22" y1="7" y2="7" stroke="var(--loadline)" strokeWidth="1.5" /></svg>
        <span className="text-[13px] font-semibold tracking-[0.2em]">PLIMSOLL</span>
      </Link>
      <span className="num text-[12px] text-ink-2">Survey No. {snapshot.slot.toLocaleString("en-US")}</span>
      <span className="hidden md:inline text-[12px] text-ink-2">Solana collateral · Kamino Lend</span>
      <span className="w-full sm:w-auto sm:ml-auto flex flex-wrap gap-x-6 gap-y-1 text-[12px]">
        <span>
          <span className="label mr-2">Pools</span>
          {!pools.ok ? <span className="text-over">unavailable</span>
            : <span className="num" style={{ color: stale ? "var(--at)" : "var(--ink)" }}>
                {stale ? "stale · " : "live · "}{now === null ? utc(pools.fetchedAt) : age(now - fetched)}
              </span>}
        </span>
        <span><span className="label mr-2">Markets</span><span className="num">on-chain · {utc(snapshot.capturedAt)}</span></span>
      </span>
    </header>
  );
}

function Ledger({ rows, current }: { rows: LedgerRow[]; current: string }) {
  const listRef = useRef<HTMLUListElement>(null);
  // In the horizontal (small-screen) ledger, bring the open asset into view.
  useEffect(() => {
    const ul = listRef.current, cur = ul?.querySelector<HTMLElement>("[aria-current=page]");
    if (ul && cur && ul.scrollWidth > ul.clientWidth) ul.scrollLeft = cur.parentElement!.offsetLeft - 16;
  }, [current]);
  const onKey = (e: React.KeyboardEvent) => {
    const fwd = e.key === "ArrowDown" || e.key === "ArrowRight", back = e.key === "ArrowUp" || e.key === "ArrowLeft";
    if (!fwd && !back) return;
    const links = Array.from(listRef.current?.querySelectorAll("a") ?? []);
    const i = links.indexOf(document.activeElement as HTMLAnchorElement);
    const next = links[Math.max(0, Math.min(links.length - 1, i + (fwd ? 1 : -1)))];
    if (next) { e.preventDefault(); next.focus(); }
  };
  return (
    <nav aria-label="Asset ledger" className="border-b lg:border-b-0 lg:border-r border-rule pt-4 pb-3 lg:py-6 lg:pr-4 min-w-0">
      <div className="label mb-2 lg:mb-3 flex justify-between"><span>Ledger <span className="lg:hidden normal-case tracking-normal font-normal text-ink-3">· swipe →</span></span><span className="hidden lg:inline">ratio</span></div>
      <ul ref={listRef} onKeyDown={onKey}
        className="m-0 p-0 list-none flex lg:block overflow-x-auto lg:overflow-visible snap-x -mx-4 px-4 sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0 border-t border-rule lg:border-t-0">
        {rows.map((r) => (
          <li key={r.slug} className="shrink-0 snap-start w-[184px] lg:w-auto border-r lg:border-r-0 border-rule">
            <Link href={`/a/${r.slug}`} aria-current={r.slug === current ? "page" : undefined}
              className="ledger-row relative grid grid-cols-[1fr_60px_14px] items-center gap-3 py-2 pl-3 pr-2 lg:pr-1 no-underline border-b border-rule">
              <span className="min-w-0">
                <span className="block text-[14px] font-medium leading-tight">{r.symbol}</span>
                <span className="block text-[11px] text-ink-2 truncate">{r.market}</span>
              </span>
              <RatioRule value={r.maxRatio} rating={r.rating} />
              <Glyph rating={r.rating} />
              {r.missing && <span aria-hidden className="col-span-3 -mt-2 text-[11px] leading-tight text-ink-2 italic">{r.missing}</span>}
              <span className="sr-only">{r.rating
                ? `${RATING_WORD[r.rating]}, ${r.maxRatio === null && r.missing ? `no ratio: ${r.missing}` : `worst ratio ${fmtRatio(r.maxRatio)} at the default ${DEFAULT_PARAMS.clmmDepthFactor.toFixed(1)}× CLMM depth`}`
                : `no rating: ${r.missing ?? "no pool data"}`}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-ink-2 mt-2 lg:mt-3 mb-0 leading-snug">Pool data: <CoinGeckoAttribution /></p>
      <p className="hidden lg:block text-[11px] text-ink-2 mt-2 leading-snug">↑ ↓ to move, Enter to open. Ratio = borrow ÷ net capital lost: the worst ratio at the on-chain cap, at the default {DEFAULT_PARAMS.clmmDepthFactor.toFixed(1)}× CLMM depth.</p>
    </nav>
  );
}

function RatioRule({ value, rating }: { value: number | null; rating: Rating | null }) {
  const max = 1.25, X = (r: number) => (Math.min(r, max) / max) * 60;
  return (
    <svg width="60" height="12" viewBox="0 0 60 12" aria-hidden>
      <line x1="0" x2="60" y1="6" y2="6" stroke="var(--rule)" />
      <line x1={X(0.8)} x2={X(0.8)} y1="2" y2="10" stroke="var(--at)" />
      <line x1={X(1)} x2={X(1)} y1="2" y2="10" stroke="var(--over)" />
      {value !== null && rating && <circle cx={Math.max(2, X(value))} cy="6" r="2.5" fill={RATING_COLOR[rating]} />}
    </svg>
  );
}

function RetryButton() {
  const router = useRouter();
  return <button type="button" onClick={() => router.refresh()} className="underline underline-offset-2 text-[13px]">Retry</button>;
}

function PoolsError({ market, pools }: { market: MarketRow; pools: Extract<PoolData, { ok: false }> }) {
  return (
    <section className="py-6">
      <h1 className="serif text-[36px] m-0">{market.symbol} <span className="text-ink-2 text-[20px]">· {market.market}</span></h1>
      <p className="mt-4">Pool data from CoinGecko could not be loaded, so no finding is shown.</p>
      <p className="num text-[12px] text-ink-2 break-all">GET /onchain/networks/solana/tokens/{market.mint}/pools → {pools.error}</p>
      <RetryButton />
      <p className="text-[12px] text-ink-2 mt-4"><CoinGeckoAttribution /></p>
    </section>
  );
}

function Survey({ market, pools }: { market: MarketRow; pools: Extract<PoolData, { ok: true }> }) {
  const p0 = pools.priceUsd;
  const capNow = market.depositCapTokens;
  const sliderMax = Math.max(2 * capNow, market.currentDepositsTokens * 1.1);
  const [cap, setCap] = useState(capNow);
  const [depth, setDepth] = useState(DEFAULT_PARAMS.clmmDepthFactor);
  const [mode, setMode] = useState<Mode>("guarded");
  const params = useMemo(() => ({ ...DEFAULT_PARAMS, clmmDepthFactor: depth }), [depth]);
  const s = market.oracleSensitivity ?? 1;
  const gk = guardK(market.twapGuardBps, s);
  const hasGuard = gk !== null;

  // Market-level properties (load line, liquidity lines): depend on depth, not on the slider.
  const full = useMemo(() => assess(market, pools.pools, p0, params), [market, pools.pools, p0, params]);

  // Slider-level: the two sweeps at the tested cap, on one shared k grid.
  const live = useMemo(() => {
    const m = { ...market, depositCapTokens: cap };
    const headroom = Math.max(0, cap - market.currentDepositsTokens);
    const eff = effectivePools(pools.pools, p0, depth);
    const extra = gk ? [gk] : [];
    const guarded = sweep(m, eff, p0, headroom, params, s, 1, true, extra);
    const drag = hasGuard ? sweep(m, eff, p0, headroom, params, s, params.sustainMultiplier, false, extra) : null;
    return { guarded, drag, ks: kGrid(params, extra), headroom };
  }, [market, cap, pools.pools, p0, depth, params, s, gk, hasGuard]);

  const activeSweep = mode === "drag" && live.drag ? live.drag : live.guarded;
  const best = activeSweep.best;
  const rating = rate(live.guarded.best?.ratio ?? null, params.margin);
  const stressRating = live.drag ? rate(live.drag.best?.ratio ?? null, params.margin) : null;
  const shownRating = mode === "drag" && stressRating ? stressRating : rating;
  const color = RATING_COLOR[shownRating];
  const atOnChainCap = Math.abs(cap - capNow) < sliderMax / 400;

  if (!full.priced) return (
    <article className="fade-in">
      <p className="label m-0">{market.protocol} · {market.market}</p>
      <h1 className="serif text-[36px] sm:text-[44px] leading-[1.1] mt-2 mb-0">{market.symbol}</h1>
      <p className="text-[16px] max-w-[70ch] mt-3">
        Cannot be priced: none of the {pools.pools.length} pools CoinGecko lists for this token has a curve Plimsoll can model,
        so the cost of a pump is unknown. No finding is shown rather than a guess.
      </p>
      <PoolsTable pools={pools} />
    </article>
  );

  return (
    <article className="fade-in">
      <header>
        <p className="label m-0 leading-relaxed">{market.protocol} · {market.market} · reserve <a className="num underline underline-offset-2" href={market.sourceUrl} target="_blank" rel="noreferrer">{shortAddr(market.reserve)}</a></p>
        <h1 className="serif text-[36px] sm:text-[44px] leading-[1.1] mt-2 mb-0 flex flex-wrap items-center gap-x-4 gap-y-1">
          {market.symbol}
          <span className="flex items-center gap-2 text-[15px] font-sans font-semibold tracking-normal" style={{ color }}>
            <Glyph rating={shownRating} size={14} /> {RATING_WORD[shownRating]}
          </span>
        </h1>
        <p aria-live="polite" className="text-[15px] sm:text-[16px] max-w-[70ch] mt-3 mb-0 leading-relaxed">
          <Finding market={market} best={best} rating={shownRating} mode={mode} cap={cap} atOnChainCap={atOnChainCap} depth={depth} />
        </p>
        {market.oracleHeadlineNote && (
          <p className="oracle-note text-[13px] sm:text-[14px] text-ink-2 max-w-[70ch] mt-3 mb-0 pl-3 border-l-2 border-rule leading-relaxed">
            {market.oracleHeadlineNote}
          </p>
        )}
      </header>

      <dl className="grid grid-cols-2 md:grid-cols-5 border-y border-ink mt-6 mb-0 [&>div:last-child]:col-span-2 md:[&>div:last-child]:col-span-1">
        <Figure label="Net capital lost" foot="a" value={best?.net ?? null} format={usd} color={color} />
        <Figure label="Potential borrow" value={best?.borrow ?? null} format={usd} color={color} />
        <Figure label="Max profit" value={best?.profit ?? null} format={usd} color={color} />
        <Figure label="Pump needed" foot={mode === "drag" ? "c" : undefined} value={best?.k ?? null} format={(x) => (x === null || !Number.isFinite(x) ? "—" : `${x.toFixed(2)}×`)} color={color} />
        <Figure label="Payoff ratio" value={best?.ratio ?? null} format={fmtRatio} color={color} last
          empty={`No attack fits the $${(params.budgetUsd / 1e6).toFixed(0)}M budget`} />
      </dl>

      <section className="grid grid-cols-[minmax(0,1fr)] md:grid-cols-[minmax(240px,300px)_minmax(0,1fr)] gap-8 mt-8">
        <div className="max-w-[360px] w-full md:max-w-none">
          <h2 className="label m-0 mb-3">The Plimsoll line</h2>
          <Hull symbol={market.symbol} cap={cap} capNow={capNow} deposits={market.currentDepositsTokens}
            loadLine={full.loadLineTokens} loadLineBounded={full.loadLineBounded} sliderMax={sliderMax} onCap={setCap} />
          <dl className="mt-4 text-[13px] grid grid-cols-[1fr_auto] gap-y-1 m-0">
            <dt className="text-ink-2">Load line</dt>
            <dd className="num m-0 text-right" style={{ color: "var(--loadline)" }}>{full.loadLineBounded ? `${tokens(full.loadLineTokens)} ${market.symbol}` : `> ${tokens(sliderMax)} ${market.symbol}`}</dd>
            <dt className="text-ink-2">On-chain cap</dt><dd className="num m-0 text-right">{tokens(capNow)}</dd>
            <dt className="text-ink-2">Deposited now</dt><dd className="num m-0 text-right">{tokens(market.currentDepositsTokens)}</dd>
            <dt className="text-ink-2">Borrowable now</dt><dd className="num m-0 text-right">{usd(market.borrowableLiquidityUsd)}</dd>
            <dt className="text-ink-2">Liquidity line<sup>b</sup></dt>
            <dd className="num m-0 text-right">{full.liquidityLineUsd === null ? "Safe at any liquidity up to $10B" : usd(full.liquidityLineUsd)}</dd>
            {hasGuard && <>
              <dt className="text-ink-2">Liquidity line, TWAP drag<sup>c</sup></dt>
              <dd className="num m-0 text-right">{full.twapStressLiquidityLineUsd === null ? "Safe at any liquidity up to $10B" : usd(full.twapStressLiquidityLineUsd)}</dd>
            </>}
          </dl>
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-end justify-between gap-4 mb-3">
            <h2 className="label m-0">Payoff against pump size</h2>
            <div className="flex flex-wrap gap-4">
              <Segmented label="CLMM depth" foot="d" value={depth} options={[0.25, 0.5, 1].map((d) => ({ value: d, label: d.toFixed(2) }))} onChange={setDepth} />
              {hasGuard && (
                <Segmented label="Oracle" value={mode} onChange={setMode}
                  options={[{ value: "guarded" as Mode, label: "Guarded spot" }, { value: "drag" as Mode, label: `TWAP drag ×${params.sustainMultiplier}` }]} />
              )}
            </div>
          </div>
          <PayoffChart ks={live.ks} active={activeSweep.curve} other={live.drag ? (mode === "drag" ? live.guarded.curve : live.drag.curve) : null}
            activeLabel={mode === "drag" ? `TWAP drag: guard bypassed, pump held ×${params.sustainMultiplier} cost` : "Guarded spot: protocol rejects prices outside the TWAP band"}
            otherLabel={live.drag ? (mode === "drag" ? "Guarded spot" : "TWAP drag stress") : null}
            guardK={mode === "guarded" ? gk : null} kMin={params.kMin} kMax={params.kMax} margin={params.margin} depth={depth} />
          <p className="text-[12px] text-ink-2 mt-3 mb-0">
            Headline figures use the selected {depth.toFixed(2)}× CLMM depth{depth === DEFAULT_PARAMS.clmmDepthFactor ? " (the default)" : `; the default is ${DEFAULT_PARAMS.clmmDepthFactor.toFixed(2)}×`}.
            {" "}Worst ratio by depth at the on-chain cap: {full.clmmScenarios.map((c) => `${c.depth.toFixed(2)} → ${c.rating.toLowerCase()} (${fmtRatio(c.maxRatio)})`).join(" · ")}.
            {" "}{full.ratingStableAcrossDepth ? "The finding does not depend on the depth assumption." : "The finding changes with the depth assumption."}
          </p>
        </div>
      </section>

      <Inputs market={market} pools={pools} />
      <PoolsTable pools={pools} />
      <Conditions market={market} pools={pools} sustain={params.sustainMultiplier} budget={params.budgetUsd} depth={depth} />
    </article>
  );
}

function Finding({ market, best, rating, mode, cap, atOnChainCap, depth }: {
  market: MarketRow; best: Scenario | null; rating: Rating; mode: Mode; cap: number; atOnChainCap: boolean; depth: number;
}) {
  const where = atOnChainCap ? "at its current cap" : `at a cap of ${tokens(cap)} ${market.symbol}`;
  const guard = market.twapGuardBps ? pct(market.twapGuardBps / 10_000) : null;
  if (!best) return <>No pump on {market.symbol}&rsquo;s pools fits inside the $5M capital budget, so no attack is feasible {where}.</>;
  if (best.borrow <= 0) return <>Nothing can be borrowed against {market.symbol} {where}{market.borrowableLiquidityUsd <= 0 ? ": no reserve in this market can lend right now" : ""}, so no attack pays.</>;
  const depthNote = depth === DEFAULT_PARAMS.clmmDepthFactor ? `the default ${depth.toFixed(2)}× CLMM depth` : `the chosen ${depth.toFixed(2)}× CLMM depth`;
  const core = `At ${depthNote}, the worst attack ${where} spends ${usd(best.net)} net to borrow ${usd(best.borrow)} — a payoff ratio of ${fmtRatio(best.ratio)}.`;
  let why = "";
  if (best.bindingLimit === "liquidity") why = ` What holds it down is the borrow side: only ${usd(market.borrowableLiquidityUsd)} can be borrowed in this market right now.`;
  else if (mode === "guarded" && guard) why = ` Kamino rejects prices more than ${guard} from the TWAP, so a pump can lift the accepted price by at most ${pct(guardMaxPriceRatio(market.twapGuardBps) - 1, 0)}.`;
  const verdict = rating === "OVER" ? " That is profitable." : rating === "AT" ? " That is inside the 20% safety margin." : "";
  return <>{mode === "drag" ? "Under the TWAP-drag stress: " : ""}{core}{why}{verdict}</>;
}

function Figure({ label, value, format, color, foot, last, empty }: {
  label: string; value: number | null; format: (x: number | null) => string; color: string; foot?: string; last?: boolean;
  /** Shown instead of a bare dash when there is no value. */
  empty?: string;
}) {
  return (
    <div className={`py-3 md:py-4 pr-3 md:pr-4 border-b md:border-b-0 border-rule ${last ? "border-b-0" : "md:border-r"} md:pl-4 md:first:pl-0 odd:pr-3 even:pl-3 md:even:pl-4 min-w-0`}>
      <dt className="label">{label}{foot && <sup className="ml-0.5 normal-case">{foot}</sup>}</dt>
      {value === null && empty
        ? <dd className="m-0 mt-1 text-[13px] leading-snug text-ink-2">{empty}</dd>
        : <dd className="m-0 mt-1 text-[20px] sm:text-[22px] truncate"><Num value={value} format={format} flash={color} /></dd>}
    </div>
  );
}

function Segmented<T extends string | number>({ label, value, options, onChange, foot }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; foot?: string;
}) {
  return (
    <fieldset className="border-0 p-0 m-0">
      <legend className="label mb-1">{label}{foot && <sup className="normal-case">{foot}</sup>}</legend>
      <div className="flex border border-ink rounded-[2px]">
        {options.map((o) => (
          <button key={String(o.value)} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}
            className={`px-3 py-1 text-[12px] num border-r border-ink last:border-r-0 transition-colors duration-[120ms] ${o.value === value ? "bg-ink text-paper" : "hover:bg-paper-2"}`}>
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Inputs({ market, pools }: { market: MarketRow; pools: Extract<PoolData, { ok: true }> }) {
  const rows: [string, React.ReactNode][] = [
    ["Loan-to-value", <span key="l" className="num">{pct(market.ltv)} ({market.borrowPath})</span>],
    ["Deposit cap", <span key="c" className="num">{tokens(market.depositCapTokens)} {market.symbol}</span>],
    ["Deposited", <span key="d" className="num">{tokens(market.currentDepositsTokens)} {market.symbol}</span>],
    ["Borrowable liquidity", <span key="b" className="num">{usd(market.borrowableLiquidityUsd)}{market.borrowSide.length ? ` — ${market.borrowSide.map((b) => `${b.symbol} ${usd(b.usd)} (${b.limit})`).join("; ")}` : " — no reserve in this market can lend right now"}</span>],
    ["Oracle", <span key="o">{market.oracleSource}</span>],
    ["TWAP guard", <span key="g" className="num">{market.twapGuardBps ? `${market.twapGuardBps} bps → accepted price ≤ ${guardMaxPriceRatio(market.twapGuardBps).toFixed(3)}× TWAP` : "none"}</span>],
    ["Oracle sensitivity", <span key="s">{market.oracleSensitivity === null ? "unknown — assumed 1.0 (oracle follows the Solana DEX price fully, worst case)" : market.oracleSensitivity}</span>],
    ["Price", <span key="p" className="num">${pools.priceUsd.toPrecision(5)} CoinGecko · ${market.priceUsdOnchain.toPrecision(5)} Kamino on-chain</span>],
    ["Captured", <span key="t" className="num">slot {market.slot.toLocaleString("en-US")} · {utc(market.capturedAt)} · {market.captureMethod}</span>],
    ["Source", <a key="u" className="num underline underline-offset-2 break-all" href={market.sourceUrl} target="_blank" rel="noreferrer">{market.sourceUrl}</a>],
  ];
  return (
    <section className="mt-10">
      <h2 className="label m-0 mb-2">Market inputs</h2>
      <dl className="m-0 border-t border-ink">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-x-4 gap-y-0.5 py-2 border-b border-rule text-[13px]">
            <dt className="text-ink-2">{k}</dt><dd className="m-0 min-w-0 break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function PoolsTable({ pools }: { pools: Extract<PoolData, { ok: true }> }) {
  const [all, setAll] = useState(false);
  const sorted = [...pools.pools].sort((a, b) => b.reserveUsd - a.reserveUsd);
  const shown = all ? sorted : sorted.slice(0, 10);
  const total = (t: string) => sorted.filter((p) => p.type === t).reduce((a, p) => a + p.reserveUsd, 0);
  if (sorted.length === 0) return (
    <section className="mt-10"><h2 className="label">Pools surveyed</h2><p>No pools found for this asset on CoinGecko (queried {pools.mint}).</p><p className="text-[12px] text-ink-2"><CoinGeckoAttribution /></p></section>
  );
  return (
    <section className="mt-10">
      <h2 className="label m-0 mb-2">Pools surveyed · {sorted.length} from CoinGecko, {pools.pagesRead} pages</h2>
      <p className="text-[12px] text-ink-2 mt-0">
        Reserves by type: <span className="num">cpmm {usd(total("cpmm"))} · clmm {usd(total("clmm"))} · curve {usd(total("curve"))} · excluded {usd(total("excluded"))}</span>
        {" · "}<CoinGeckoAttribution />
      </p>
      <div className="overflow-x-auto -mx-4 px-4 sm:mx-0 sm:px-0">
      <table className="w-full min-w-[560px] text-[13px] border-collapse">
        <thead><tr className="border-y border-ink text-left">
          <th className="label py-2 font-semibold">Pool</th><th className="label font-semibold">DEX</th><th className="label font-semibold">Type</th>
          <th className="label font-semibold text-right">Reserve</th><th className="label font-semibold text-right">Fee</th><th className="label font-semibold text-right">Fee source</th>
        </tr></thead>
        <tbody>
          {shown.map((p) => (
            <tr key={p.id} className="border-b border-rule">
              <td className="num py-1.5"><a className="underline underline-offset-2" href={`https://www.geckoterminal.com/solana/pools/${p.id.replace(/^solana_/, "")}`} target="_blank" rel="noreferrer">{shortAddr(p.id.replace(/^solana_/, ""))}</a></td>
              <td>{p.dex}</td><td className="num">{p.type}</td>
              <td className="num text-right">{usd(p.reserveUsd)}</td><td className="num text-right">{pct(p.fee, 2)}</td><td className="text-right text-ink-2">{p.feeSource}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      {sorted.length > 10 && (
        <button type="button" onClick={() => setAll(!all)} className="mt-2 text-[12px] underline underline-offset-2 text-ink-2 hover:text-ink">
          {all ? "Show top 10" : `Show all ${sorted.length}`}
        </button>
      )}
    </section>
  );
}

function Conditions({ market, pools, sustain, budget, depth }: { market: MarketRow; pools: Extract<PoolData, { ok: true }>; sustain: number; budget: number; depth: number }) {
  return (
    <section className="mt-10 mb-6">
      <h2 className="label m-0 mb-2">Conditions</h2>
      <ol type="a" className="text-[13px] text-ink-2 pl-5 m-0 space-y-1.5 max-w-[90ch]">
        <li>Net capital lost = pre-position + pump spend − proceeds from selling leftover tokens back into the pumped pools. Scenarios needing more than {usd(budget, 0)} of capital are skipped.</li>
        <li>Liquidity line: the borrowable liquidity in this market above which the on-chain cap stops being safe (worst ratio over 0.8). It tells you how much new lending would turn the current cap unsafe.</li>
        <li>TWAP drag is a stress, not the rating: it assumes the attacker holds the pump long enough for the TWAP to follow, at {sustain}× the pump spend. The multiplier is an assumption, not a measurement.</li>
        <li>CoinGecko reports one combined reserve per pool. Concentrated-liquidity pools are counted at the chosen share ({depth.toFixed(2)}×) of that reserve; cpmm pools in full; bonding curves and unknown DEXes ({pools.pools.filter((p) => p.type === "curve" || p.type === "excluded").length} pools) are excluded.</li>
        <li>{market.oracleSensitivityNote}</li>
        <li>No transaction code or attack procedure is provided. Findings are estimates from public parameters and should be confirmed with the protocol before action.</li>
      </ol>
    </section>
  );
}
