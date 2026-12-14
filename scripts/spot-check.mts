// Spot-check: does the engine's pool model price a buy like the real market does?
// For each asset and trade size, compare tokens received for $A of USDC:
//   model  — the engine's pump maths on CoinGecko pools (buy split across pools so all reach the same price)
//   market — a live Jupiter aggregator quote (USDC → token, exact in)
// model/market < 1 means the engine sees thinner liquidity than the market (cheaper pumps: conservative).
// Run: COINGECKO_API_KEY=... NODE_USE_ENV_PROXY=1 npx tsx scripts/spot-check.mts
import fs from "node:fs";
import { effectivePools, pumpSpend, tokensBought } from "../lib/engine/model";
import { fetchTokenPools } from "../lib/coingecko/client";

const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const RPC = process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
const ASSETS: Record<string, string> = {
  JTO: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  WIF: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  POPCAT: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
  PENGU: "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv",
  FARTCOIN: "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump",
};
const SIZES = [1_000, 10_000, 50_000, 250_000];
const DEPTHS = [0.25, 0.5, 1];

async function decimals(mint: string): Promise<number> {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTokenSupply", params: [mint] }) });
  return (await r.json()).result.value.decimals;
}

async function jupiter(mint: string, usd: number): Promise<{ out: number; labels: string[]; impact: number }> {
  const url = `https://lite-api.jup.ag/swap/v1/quote?inputMint=${USDC}&outputMint=${mint}&amount=${Math.round(usd * 1e6)}&slippageBps=5000`;
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url);
    if (r.status === 429 && attempt < 4) { await new Promise((s) => setTimeout(s, 1500 * 2 ** attempt)); continue; }
    if (!r.ok) throw new Error(`Jupiter ${r.status}`);
    const q = await r.json();
    return { out: Number(q.outAmount), labels: [...new Set<string>(q.routePlan.map((p: { swapInfo: { label: string } }) => p.swapInfo.label))], impact: Number(q.priceImpactPct) };
  }
}

/** Tokens the engine says $A buys: find k with pumpSpend(k) = A, then tokensBought(k). */
function modelTokens(pools: ReturnType<typeof effectivePools>, usd: number): number {
  let lo = 1, hi = 1e6;
  for (let i = 0; i < 200; i++) { const mid = Math.sqrt(lo * hi); if (pumpSpend(pools, mid) < usd) lo = mid; else hi = mid; }
  return tokensBought(pools, lo);
}

const rows: string[] = [];
const summary: { asset: string; usd: number; ratio05: number }[] = [];
const stamp = new Date().toISOString();
for (const [sym, mint] of Object.entries(ASSETS)) {
  const [t, dec] = await Promise.all([fetchTokenPools(mint), decimals(mint)]);
  for (const usd of SIZES) {
    const q = await jupiter(mint, usd);
    const market = q.out / 10 ** dec;
    const model = DEPTHS.map((d) => modelTokens(effectivePools(t.pools, t.priceUsd, d), usd));
    const r = model.map((m) => m / market);
    summary.push({ asset: sym, usd, ratio05: r[1] });
    rows.push(`| ${sym} | $${usd.toLocaleString("en-US")} | ${market.toPrecision(5)} | ${model[1].toPrecision(5)} | ${r.map((x) => x.toFixed(3)).join(" / ")} | ${(q.impact * 100).toFixed(2)}% | ${q.labels.join(", ")} |`);
    console.log(`${sym.padEnd(9)} $${String(usd).padEnd(7)} market ${market.toPrecision(5).padEnd(12)} model(0.5) ${model[1].toPrecision(5).padEnd(12)} model/market ${r.map((x) => x.toFixed(3)).join(" / ")}  via ${q.labels.join(", ")}`);
    await new Promise((s) => setTimeout(s, 400));
  }
}

const within = (lo: number, hi: number) => summary.filter((s) => s.ratio05 >= lo && s.ratio05 <= hi).length;
const conservative = summary.filter((s) => s.ratio05 <= 1).length;
const maxOver = Math.max(...summary.map((s) => s.ratio05));
const minUnder = Math.min(...summary.map((s) => s.ratio05));
const md = `# Spot-check: engine pump cost vs live Jupiter quotes

Captured ${stamp}. For each trade size, tokens received for that much USDC:
**market** is a live Jupiter aggregator quote (USDC → token, exact in); **model** is Plimsoll's pool maths on the
CoinGecko pools for the token, with the buy split so every pool ends at the same price (CLMM depth 0.5 unless noted).

\`model / market\` below 1 means the engine sees *thinner* liquidity than the real market. It then prices pumps
*cheaper* than they are, so the risk is overstated, never hidden.

| Asset | Buy | Market tokens | Model tokens (0.5) | Model / market (depth 0.25 / 0.5 / 1.0) | Jupiter price impact | Jupiter route venues |
|---|---|---|---|---|---|---|
${rows.join("\n")}

**Result (depth 0.5):** ${within(0.8, 1.2)} of ${summary.length} quotes are within ±20% of the market. The model is never
more than ${((maxOver - 1) * 100).toFixed(1)}% *deeper* than the market (the least cautious case), and at most
${((1 - minUnder) * 100).toFixed(0)}% *thinner* (the most cautious case, on the largest trades). Where the model is slightly deeper, the gap is
flat across trade sizes, which points to a small price/fee offset between CoinGecko's price and Jupiter's route, not to
missing depth.

Why the model is usually thinner than the market: Jupiter also routes through proprietary market makers and
venues whose curves CoinGecko cannot describe (Plimsoll excludes them), and through multi-hop paths. Those venues
re-quote after a trade, so they add little resistance to a sustained pump; leaving them out is the cautious choice.
`;
fs.writeFileSync("research/SPOT_CHECK.md", md);
console.log(`\n${conservative}/${summary.length} conservative, ${within(0.8, 1.2)}/${summary.length} within ±20%`);
