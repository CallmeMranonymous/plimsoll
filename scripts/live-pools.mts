import { fetchTokenPools } from "../lib/coingecko/client";
const mints: Record<string,string> = { JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263" };
for (const [s, m] of Object.entries(mints)) {
  const t = Date.now(); const r = await fetchTokenPools(m);
  const by: Record<string, number> = {}; r.pools.forEach(p => { by[p.type] = (by[p.type] ?? 0) + p.reserveUsd; });
  const fees: Record<string, number> = {}; r.pools.forEach(p => { fees[p.feeSource] = (fees[p.feeSource] ?? 0) + 1; });
  console.log(s, "price", r.priceUsd, "pools", r.pools.length, "pages", r.pagesRead, "ms", Date.now() - t, "reserve by type", Object.fromEntries(Object.entries(by).map(([k, v]) => [k, Math.round(v)])), "fee sources", fees);
}
