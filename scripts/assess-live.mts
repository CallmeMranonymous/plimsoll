// Runs the engine on data/markets.json with live CoinGecko pool data. Prints a table and writes
// research/assess-live.json for review. Run: NODE_USE_ENV_PROXY=1 npx tsx scripts/assess-live.mts
import fs from "node:fs";
import { assess, type Market } from "../lib/engine/model";
import { fetchTokenPools } from "../lib/coingecko/client";

const { markets } = JSON.parse(fs.readFileSync("data/markets.json", "utf8")) as { markets: (Market & Record<string, unknown>)[] };
const out = [];
for (const m of markets) {
  const t = await fetchTokenPools(m.mint);
  const a = assess(m, t.pools, t.priceUsd);
  const b = a.spot.best;
  const ts = a.twapStress?.best;
  const row = {
    symbol: m.symbol, market: m.market, rating: a.rating, maxRatio: b?.ratio ?? null, k: b?.k ?? null, binding: b?.bindingLimit ?? null,
    netUsd: b?.net ?? null, borrowUsd: b?.borrow ?? null, twapStressRatio: ts?.ratio ?? null, twapStressK: ts?.k ?? null,
    loadLineTokens: a.loadLineTokens, depositCapTokens: m.depositCapTokens, currentDepositsTokens: m.currentDepositsTokens,
    liquidityLineUsd: a.liquidityLineUsd, twapStressLiquidityLineUsd: a.twapStressLiquidityLineUsd, borrowableUsd: m.borrowableLiquidityUsd, depth: a.clmmScenarios.map((c) => c.rating).join("/"),
    poolsUsed: a.poolsUsed, poolsExcluded: a.poolsExcluded, cgPrice: t.priceUsd, onchainPrice: m.priceUsdOnchain, poolsFetchedAt: t.fetchedAt,
  };
  out.push(row);
  const f = (x: number | null, d = 2) => (x === null ? "—" : x === Infinity ? "∞" : x.toFixed(d));
  const usd = (x: number | null) => (x === null ? "never≤$10B" : "$" + Math.round(x).toLocaleString());
  console.log(`${m.symbol.padEnd(9)} ${String(m.market).padEnd(16)} ${a.rating.padEnd(5)} ratio=${f(row.maxRatio)} k=${f(row.k, 3)} bind=${row.binding} borrow=$${Math.round(row.borrowUsd ?? 0).toLocaleString()} twapDrag=${f(row.twapStressRatio)}@k${f(row.twapStressK, 2)} loadLine/cap=${f(a.loadLineTokens / m.depositCapTokens, 3)} liqLine=${usd(a.liquidityLineUsd)} dragLiqLine=${usd(a.twapStressLiquidityLineUsd)} (now $${Math.round(m.borrowableLiquidityUsd).toLocaleString()}) depth=${row.depth} px cg/chain=${f(t.priceUsd / (m.priceUsdOnchain as number), 3)} pools=${a.poolsUsed}+${a.poolsExcluded}x`);
}
fs.writeFileSync("research/assess-live.json", JSON.stringify(out, null, 2));
