import "server-only";
import { cacheLife } from "next/cache";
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
  | { ok: false; mint: string; error: string; fetchedAt: string };

/**
 * Live CoinGecko pool data for one mint. Good data is cached for about a minute; a failure is returned
 * (not thrown) and cached only for seconds, so a retry actually refetches.
 */
export async function getPools(mint: string): Promise<PoolData> {
  "use cache";
  try {
    const t = await fetchTokenPools(mint);
    if (!Number.isFinite(t.priceUsd) || t.priceUsd <= 0) throw new Error("CoinGecko returned no usable USD price for this token");
    cacheLife("minutes");
    return { ok: true, mint, priceUsd: t.priceUsd, pools: t.pools, fetchedAt: t.fetchedAt, pagesRead: t.pagesRead };
  } catch (e) {
    cacheLife("seconds");
    return { ok: false, mint, error: e instanceof Error ? e.message : String(e), fetchedAt: new Date().toISOString() };
  }
}

export interface LedgerRow {
  slug: string;
  symbol: string;
  market: string;
  rating: Rating | null; // null = no rating; `missing` says why
  /** Why there is no rating: the CoinGecko request failed, or none of the pools has a curve the model can price. */
  missing: "pool data unavailable" | "no priceable pools" | null;
  maxRatio: number | null;
  stressRatio: number | null;
}

/** One line per market for the ledger. */
export async function getLedger(): Promise<{ rows: LedgerRow[]; poolsFetchedAt: string | null }> {
  "use cache";
  const rows: LedgerRow[] = [];
  let latest: string | null = null;
  // Sequential on purpose: the CoinGecko client already paginates, and this keeps bursts small.
  for (const m of SNAPSHOT.markets) {
    const p = await getPools(m.mint);
    const base = { slug: slugOf(m), symbol: m.symbol, market: m.market };
    if (!p.ok) { rows.push({ ...base, rating: null, missing: "pool data unavailable", maxRatio: null, stressRatio: null }); continue; }
    if (!latest || p.fetchedAt > latest) latest = p.fetchedAt;
    // Only the rating is needed here: one guarded sweep at the on-chain cap (same call assess() makes).
    const eff = effectivePools(p.pools, p.priceUsd, DEFAULT_PARAMS.clmmDepthFactor);
    if (eff.length === 0) { rows.push({ ...base, rating: null, missing: "no priceable pools", maxRatio: null, stressRatio: null }); continue; }
    const headroom = Math.max(0, m.depositCapTokens - m.currentDepositsTokens);
    const best = sweep(m, eff, p.priceUsd, headroom, DEFAULT_PARAMS, m.oracleSensitivity ?? 1).best;
    const finite = (x: number | undefined) => (x === undefined ? null : Number.isFinite(x) ? x : 1e9);
    rows.push({ ...base, rating: rate(best?.ratio ?? null, DEFAULT_PARAMS.margin), missing: null, maxRatio: finite(best?.ratio), stressRatio: null });
  }
  // A failed fetch is retried within seconds; an unpriceable pool set is a real result and is kept like any other.
  if (rows.some((r) => r.missing === "pool data unavailable")) cacheLife("seconds");
  else cacheLife("minutes");
  return { rows, poolsFetchedAt: latest };
}
