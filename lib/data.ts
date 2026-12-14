import "server-only";
import { cacheLife } from "next/cache";
import { connection } from "next/server";
import snapshot from "@/data/markets.json";
import { DEFAULT_PARAMS, effectivePools, rate, sweep, type Market, type Pool, type Rating } from "@/lib/engine/model";
import { fetchTokenPools } from "@/lib/coingecko/client";

/** A market row as stored in data/markets.json (engine inputs plus provenance). */
export interface MarketRow extends Market {
  marketAddress: string;
  reserve: string;
  borrowPath: string;
  borrowSide: { symbol: string; usd: number; limit: string }[];
  oracleSource: string;
  oracleSensitivityNote: string;
  /** Plain-words oracle caveat shown beside the rating (set for tokens that mostly trade off Solana). */
  oracleHeadlineNote: string | null;
  priceUsdOnchain: number;
  sourceUrl: string;
  capturedAt: string;
  slot: number;
  captureMethod: string;
}

export interface Snapshot { slot: number; capturedAt: string; markets: MarketRow[] }

export const SNAPSHOT = snapshot as unknown as Snapshot;

export function slugOf(m: Pick<MarketRow, "market" | "symbol">): string {
  return `${m.symbol}-${m.market}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

export function marketBySlug(slug: string): MarketRow | undefined {
  return SNAPSHOT.markets.find((m) => slugOf(m) === slug);
}

export type PoolData =
  | { ok: true; mint: string; priceUsd: number; pools: Pool[]; fetchedAt: string; pagesRead: number }
  | { ok: false; mint: string; error: string };

type GoodPools = Extract<PoolData, { ok: true }>;

/**
 * Good CoinGecko pool data for one mint, cached for about a minute. A failure throws: errors are never
 * cached, so nothing short-lived or time-dependent is written into the cache (or into a prerender).
 */
async function cachedPools(mint: string): Promise<GoodPools> {
  "use cache";
  cacheLife("minutes");
  return toPoolData(mint, await fetchTokenPools(mint));
}

export function toPoolData(mint: string, t: Awaited<ReturnType<typeof fetchTokenPools>>): GoodPools {
  if (!Number.isFinite(t.priceUsd) || t.priceUsd <= 0) throw new Error("CoinGecko returned no usable USD price for this token");
  return { ok: true, mint, priceUsd: t.priceUsd, pools: t.pools, fetchedAt: t.fetchedAt, pagesRead: t.pagesRead };
}

/**
 * Live pool data for one mint. On failure, rendering waits for a real request (`connection()`), so a
 * CoinGecko outage during a build leaves a dynamic hole instead of a baked-in error page; at request time
 * the fetch is retried once and a failure is returned as a value, with no timestamp.
 */
export async function getPools(mint: string): Promise<PoolData> {
  try {
    return await cachedPools(mint);
  } catch {
    await connection();
    try {
      return toPoolData(mint, await fetchTokenPools(mint));
    } catch (e) {
      return { ok: false, mint, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

/** Reason shown when no attack scenario fits the capital budget (the budget is fixed at $5M in DEFAULT_PARAMS). */
export const NO_FIT_REASON = "no attack fits the $5M budget";
export type MissingReason = "pool data unavailable" | "no priceable pools" | typeof NO_FIT_REASON;

export interface LedgerRow {
  slug: string;
  symbol: string;
  market: string;
  rating: Rating | null; // null = no rating; `missing` says why
  /**
   * Why there is no ratio: the CoinGecko request failed or no pool can be priced (both: no rating either), or
   * no attack scenario fits the capital budget (rated below the line, but there is no ratio to show).
   */
  missing: MissingReason | null;
  maxRatio: number | null;
  stressRatio: number | null;
}

/** The ledger line for one market: one guarded sweep at the on-chain cap and default depth (as assess() does). */
export function ledgerRow(m: MarketRow, p: PoolData): LedgerRow {
  const base = { slug: slugOf(m), symbol: m.symbol, market: m.market, stressRatio: null };
  if (!p.ok) return { ...base, rating: null, missing: "pool data unavailable", maxRatio: null };
  const eff = effectivePools(p.pools, p.priceUsd, DEFAULT_PARAMS.clmmDepthFactor);
  if (eff.length === 0) return { ...base, rating: null, missing: "no priceable pools", maxRatio: null };
  const headroom = Math.max(0, m.depositCapTokens - m.currentDepositsTokens);
  const best = sweep(m, eff, p.priceUsd, headroom, DEFAULT_PARAMS, m.oracleSensitivity ?? 1).best;
  const finite = (x: number | undefined) => (x === undefined ? null : Number.isFinite(x) ? x : 1e9);
  return { ...base, rating: rate(best?.ratio ?? null, DEFAULT_PARAMS.margin), missing: best ? null : NO_FIT_REASON, maxRatio: finite(best?.ratio) };
}

/** One line per market for the ledger. */
export async function getLedger(): Promise<{ rows: LedgerRow[]; poolsFetchedAt: string | null }> {
  const rows: LedgerRow[] = [];
  let latest: string | null = null;
  // Sequential on purpose: the CoinGecko client already paginates, and this keeps bursts small.
  for (const m of SNAPSHOT.markets) {
    const p = await getPools(m.mint);
    if (p.ok && (!latest || p.fetchedAt > latest)) latest = p.fetchedAt;
    rows.push(ledgerRow(m, p));
  }
  return { rows, poolsFetchedAt: latest };
}
