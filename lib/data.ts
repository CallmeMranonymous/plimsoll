import "server-only";
import { cacheLife } from "next/cache";
import snapshot from "@/data/markets.json";
import { assess, type Market, type Pool, type Rating } from "@/lib/engine/model";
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

/** Live CoinGecko pool data for one mint, cached for about a minute. Failures are returned, not thrown. */
export async function getPools(mint: string): Promise<PoolData> {
  "use cache";
  cacheLife("minutes");
  try {
    const t = await fetchTokenPools(mint);
    return { ok: true, mint, priceUsd: t.priceUsd, pools: t.pools, fetchedAt: t.fetchedAt, pagesRead: t.pagesRead };
  } catch (e) {
    return { ok: false, mint, error: e instanceof Error ? e.message : String(e), fetchedAt: new Date().toISOString() };
  }
}

export interface LedgerRow {
  slug: string;
  symbol: string;
  market: string;
  rating: Rating | null; // null = no pool data
  maxRatio: number | null;
  stressRatio: number | null;
}

/** One line per market for the ledger. */
export async function getLedger(): Promise<{ rows: LedgerRow[]; poolsFetchedAt: string | null }> {
  "use cache";
  cacheLife("minutes");
  const rows: LedgerRow[] = [];
  let latest: string | null = null;
  // Sequential on purpose: the CoinGecko client already paginates, and this keeps bursts small.
  for (const m of SNAPSHOT.markets) {
    const p = await getPools(m.mint);
    const base = { slug: slugOf(m), symbol: m.symbol, market: m.market };
    if (!p.ok) { rows.push({ ...base, rating: null, maxRatio: null, stressRatio: null }); continue; }
    if (!latest || p.fetchedAt > latest) latest = p.fetchedAt;
    const a = assess(m, p.pools, p.priceUsd);
    const finite = (x: number | undefined) => (x === undefined ? null : Number.isFinite(x) ? x : 1e9);
    rows.push({ ...base, rating: a.rating, maxRatio: finite(a.spot.best?.ratio), stressRatio: finite(a.twapStress?.best?.ratio) });
  }
  return { rows, poolsFetchedAt: latest };
}
