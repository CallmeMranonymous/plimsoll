import type { Pool, PoolType } from "../engine/model";

// Pool type by CoinGecko DEX id (verified against /onchain/networks/solana/dexes, 13 Dec 2026).
// "meteora" covers both DLMM and DAMM v1 pools; we treat it as concentrated, the conservative choice.
const TYPES: Record<string, PoolType> = {
  raydium: "cpmm",
  "meteora-damm-v2": "cpmm",
  pumpswap: "cpmm",
  "raydium-clmm": "clmm",
  orca: "clmm",
  meteora: "clmm",
  "meteora-dlmm-pro": "clmm",
  "pump-fun": "curve",
  "letsbonk-fun": "curve",
  "meteora-dbc": "curve",
  "raydium-launchlab": "curve",
  // Oracle-priced market makers reprice to the market; leaving them out understates attack cost.
  humidifi: "excluded",
  zerofi: "excluded",
};

// Fee used when the API gives none and the pool name has none. Raydium AMM pools charge 0.25%.
// Elsewhere fee tiers vary by pool, so we assume a low tier: a lower fee makes the attack cheaper (conservative).
const DEFAULT_FEE: Record<string, number> = { raydium: 0.0025 };
export const FALLBACK_FEE = 0.0005;

export function poolType(dex: string): PoolType {
  return TYPES[dex] ?? "excluded";
}

export function isKnownDex(dex: string): boolean {
  return dex in TYPES;
}

/** API fee (percent) → fee in the pool name ("JUP / SOL 0.05%") → per-DEX default → fallback. */
export function resolveFee(dex: string, apiFeePct: string | number | null | undefined, name: string): Pick<Pool, "fee" | "feeSource"> {
  const api = apiFeePct === null || apiFeePct === undefined || apiFeePct === "" ? NaN : Number(apiFeePct);
  if (Number.isFinite(api) && api >= 0 && api < 100) return { fee: api / 100, feeSource: "api" };
  const m = name.match(/(\d+(?:\.\d+)?)%\s*$/);
  if (m) return { fee: Number(m[1]) / 100, feeSource: "name" };
  return { fee: DEFAULT_FEE[dex] ?? FALLBACK_FEE, feeSource: "default" };
}
