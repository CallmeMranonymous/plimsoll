import type { Pool } from "../engine/model";
import { poolType, resolveFee } from "./classify";

const BASE = "https://pro-api.coingecko.com/api/v3";
const TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; body: unknown }>();

interface PoolAttributes {
  address: string;
  name: string;
  reserve_in_usd: string | null;
  base_token_price_usd: string | null;
  quote_token_price_usd: string | null;
  pool_fee_percentage?: string | null;
}
interface PoolRecord {
  attributes: PoolAttributes;
  relationships: { dex: { data: { id: string } }; base_token: { data: { id: string } }; quote_token: { data: { id: string } } };
}

async function get(path: string): Promise<unknown> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.body;
  const key = process.env.COINGECKO_API_KEY;
  if (!key) throw new Error("COINGECKO_API_KEY is not set");
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(BASE + path, { headers: { "x-cg-pro-api-key": key, accept: "application/json" }, cache: "no-store" });
    if (res.status === 429 && attempt < 4) { await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt)); continue; }
    if (!res.ok) throw new Error(`CoinGecko ${res.status} for ${path}`);
    const body = await res.json();
    cache.set(path, { at: Date.now(), body });
    return body;
  }
}

export interface TokenPools {
  mint: string;
  priceUsd: number;
  pools: Pool[];
  fetchedAt: string;
  pagesRead: number;
}

/** Every Solana pool for a token, paginated until a short page or until the rest adds under 1% of reserves. */
export async function fetchTokenPools(mint: string, maxPages = 10): Promise<TokenPools> {
  const records: PoolRecord[] = [];
  let pages = 0;
  for (let page = 1; page <= maxPages; page++) {
    const body = (await get(`/onchain/networks/solana/tokens/${mint}/pools?page=${page}`)) as { data: PoolRecord[] };
    pages = page;
    records.push(...body.data);
    if (body.data.length < 20) break;
    const pageReserve = body.data.reduce((a, r) => a + Number(r.attributes.reserve_in_usd ?? 0), 0);
    const total = records.reduce((a, r) => a + Number(r.attributes.reserve_in_usd ?? 0), 0);
    if (total > 0 && pageReserve / total < 0.01) break;
  }
  // Fees live on the batch endpoint, 30 addresses per call.
  const fees = new Map<string, string | null>();
  const addrs = records.map((r) => r.attributes.address);
  for (let i = 0; i < addrs.length; i += 30) {
    const body = (await get(`/onchain/networks/solana/pools/multi/${addrs.slice(i, i + 30).join(",")}`)) as { data: PoolRecord[] };
    for (const r of body.data) fees.set(r.attributes.address, r.attributes.pool_fee_percentage ?? null);
  }
  const tokenId = `solana_${mint}`;
  // Reference price: the token's price in its deepest pool (CoinGecko's list order is not by depth).
  let priceUsd = NaN, priceDepth = -1;
  const pools: Pool[] = records.map((r) => {
    const a = r.attributes, dex = r.relationships.dex.data.id;
    const isBase = r.relationships.base_token.data.id === tokenId;
    const price = Number(isBase ? a.base_token_price_usd : a.quote_token_price_usd);
    const depth = Number(a.reserve_in_usd ?? 0);
    if (Number.isFinite(price) && price > 0 && depth > priceDepth) { priceUsd = price; priceDepth = depth; }
    return { id: a.address, dex, type: poolType(dex), reserveUsd: Number(a.reserve_in_usd ?? 0), ...resolveFee(dex, fees.get(a.address), a.name) };
  });
  return { mint, priceUsd, pools, fetchedAt: new Date().toISOString(), pagesRead: pages };
}
