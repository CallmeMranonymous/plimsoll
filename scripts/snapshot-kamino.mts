// Reads Kamino Lend reserve accounts from Solana mainnet and writes data/markets.json.
// Every number comes from on-chain state at one slot; nothing is typed in by hand.
// Run: NODE_USE_ENV_PROXY=1 npx tsx scripts/snapshot-kamino.mts
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Reserve } = require("@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/Reserve.js");
const { LendingMarket } = require("@kamino-finance/klend-sdk/dist/@codegen/klend/accounts/LendingMarket.js");
const Scope = require("@kamino-finance/scope-sdk/dist/@codegen/scope/accounts/oracleMappings.js");
const { OracleType } = require("@kamino-finance/scope-sdk/dist/@codegen/scope/types/oracleType.js");

const RPC = process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
const KAMINO_API = "https://api.kamino.finance";
const SCOPE_MAPPINGS: Record<string, string> = {
  "3NJYftD5sjVfxSnUdZ1wVML8f3aC6mp1CXCL6L7TnU8C": "Chpu5ZgfWX5ZzVpUx9Xvv4WPM75Xd7zPJNDPsFnCpLpk",
  "3t4JZcueEzTbVP6kLxXrL3VpWx45jDer4eqysweBchNH": "4zh6bmb77qX2CL7t5AJYCqa6YqFafbz3QJNeFvZjLowg",
};
const U64_MAX = 18446744073709551615n;

// Collateral assets to cover: one row per (market, token). SOL is the control case. Only crypto collateral whose
// oracle can plausibly follow Solana DEX prices is listed; tokenised stocks, RWAs, stables and LSTs are left out.
// offSolana: most trading in the token happens on other chains or venues; the market page says so beside the rating.
const TARGETS: { market: string; marketName: string; symbol: string; offSolana?: boolean }[] = [
  { market: "7u3HeHxYDLhnCoErrtycNokbQYbWGzLs6JSDqGAv5PfF", marketName: "Main Market", symbol: "SOL" },
  { market: "7WQeTuLsFrZsgnHW7ddFdNfhfJAViqH4mvcFZPQ5zuQ9", marketName: "Bonk Market", symbol: "BONK" },
  { market: "9wmqLq3n3KdQBbNfwqrF3PwcLgZ9edZ7hW5TsaC3o6uj", marketName: "JTO Market", symbol: "JTO" },
  { market: "J21qWrb66pvEYhk24P98JYNHamxGFDcGZB4pYuSuMCBr", marketName: "PUMP Market", symbol: "PUMP" },
  { market: "4UwtBqa8DDtcWV6nWFregeMVkGdfWfiYeFxoHaR2hm9c", marketName: "Fartcoin Market", symbol: "FARTCOIN" },
  { market: "3EZEy7vBTJ8Q9PWxKwdLVULRdsvVLT51rpBG3gH1TSJ5", marketName: "Jupiter Market", symbol: "JUP" },
  { market: "ByYiZxp8QrdN9qbdtaAiePN8AAr3qvTPppNJDpf5DVJ5", marketName: "Altcoins Market", symbol: "BONK" },
  { market: "ByYiZxp8QrdN9qbdtaAiePN8AAr3qvTPppNJDpf5DVJ5", marketName: "Altcoins Market", symbol: "WIF" },
  { market: "ByYiZxp8QrdN9qbdtaAiePN8AAr3qvTPppNJDpf5DVJ5", marketName: "Altcoins Market", symbol: "POPCAT" },
  { market: "ByYiZxp8QrdN9qbdtaAiePN8AAr3qvTPppNJDpf5DVJ5", marketName: "Altcoins Market", symbol: "PENGU" },
  { market: "ByYiZxp8QrdN9qbdtaAiePN8AAr3qvTPppNJDpf5DVJ5", marketName: "Altcoins Market", symbol: "JUP" },
  { market: "ByYiZxp8QrdN9qbdtaAiePN8AAr3qvTPppNJDpf5DVJ5", marketName: "Altcoins Market", symbol: "JTO" },
  { market: "ByYiZxp8QrdN9qbdtaAiePN8AAr3qvTPppNJDpf5DVJ5", marketName: "Altcoins Market", symbol: "PYTH" },
  { market: "ByYiZxp8QrdN9qbdtaAiePN8AAr3qvTPppNJDpf5DVJ5", marketName: "Altcoins Market", symbol: "W" },
  { market: "FteaGMVCLDF4eonrTiQkRQ5kby5ohwCfaMD2mNiPkZL7", marketName: "HYPE Market", symbol: "HYPE", offSolana: true },
  { market: "GBJ3bzUiMfwC9ugaF3MM68EXMDyTUb5UryRRAcVjEowd", marketName: "ZEC Market", symbol: "ZEC", offSolana: true },
];

async function rpc(method: string, params: unknown[]) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  if (!r.ok) throw new Error(`${method}: HTTP ${r.status}`);
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
  return j.result;
}

async function accounts(keys: string[]): Promise<{ slot: number; data: Buffer[] }> {
  const out: Buffer[] = [];
  let slot = 0;
  for (let i = 0; i < keys.length; i += 100) {
    const res = await rpc("getMultipleAccounts", [keys.slice(i, i + 100), { encoding: "base64" }]);
    slot = Math.max(slot, res.context.slot);
    for (const [j, v] of res.value.entries()) {
      if (!v) throw new Error(`missing account ${keys[i + j]}`);
      out.push(Buffer.from(v.data[0], "base64"));
    }
  }
  return { slot, data: out };
}

const big = (x: { toString(): string }) => BigInt(x.toString());
const sf = (x: { toString(): string }) => Number(big(x)) / 2 ** 60; // Kamino "Sf" fractions are scaled by 2^60
const tokens = (raw: bigint, dec: number) => Number(raw) / 10 ** dec;

type DecodedReserve = ReturnType<typeof Reserve.decode>;

function remainingWithdrawalCap(caps: DecodedReserve["config"]["debtWithdrawalCap"], now: number): bigint {
  // Mirrors klend withdrawal_cap_operations::remaining_withdrawal_caps_amount.
  const interval = big(caps.configIntervalLengthSeconds);
  if (interval === 0n) return U64_MAX;
  const cap = big(caps.configCapacity);
  if (cap < 0n) return 0n;
  const elapsed = BigInt(now) - big(caps.lastIntervalStartTimestamp) >= interval;
  const used = elapsed ? 0n : big(caps.currentTotal);
  return used <= cap ? cap - used : 0n;
}

/** USD a borrower can take from one debt reserve right now, outside elevation groups. Mirrors
 *  klend Reserve::borrowable_liquidity_amount_outside_elevation_group. */
function borrowableOutsideEg(r: DecodedReserve, now: number): { usd: number; limit: string } {
  const dec = Number(r.liquidity.mintDecimals.toString());
  const price = sf(r.liquidity.marketPriceSf);
  const available = big(r.liquidity.totalAvailableAmount);
  const borrowed = BigInt(Math.floor(sf(r.liquidity.borrowedAmountSf)));
  const totalSupply = available + borrowed;
  const byCap = big(r.config.borrowLimit) > borrowed ? big(r.config.borrowLimit) - borrowed : 0n;
  const outsideLimit = big(r.config.borrowLimitOutsideElevationGroup);
  const outsideUsed = big(r.borrowedAmountOutsideElevationGroup);
  const byOutside = outsideLimit > outsideUsed ? outsideLimit - outsideUsed : 0n;
  const utilPct = r.config.utilizationLimitBlockBorrowingAbovePct as number;
  const byUtil = utilPct === 0 ? totalSupply : (() => { const lim = (totalSupply * BigInt(utilPct)) / 100n; return lim > borrowed ? lim - borrowed : 0n; })();
  const byCaps = remainingWithdrawalCap(r.config.debtWithdrawalCap, now);
  const limits: [string, bigint][] = [["available liquidity", available], ["reserve borrow limit", byCap], ["outside-group borrow limit", byOutside], ["utilisation limit", byUtil], ["daily borrow cap", byCaps]];
  limits.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const [limit, amount] = limits[0];
  const bf = Number(r.config.borrowFactorPct.toString()) / 100 || 1;
  // A borrow factor above 1 uses up more collateral per dollar; express capacity in collateral-dollars.
  return { usd: (tokens(amount, dec) * price), limit: bf === 1 ? limit : `${limit} (borrow factor ${bf})` };
}

async function main() {
  const now = Math.floor(Date.now() / 1000);
  const marketIds = [...new Set(TARGETS.map((t) => t.market))];
  const reserveLists: Record<string, { reserve: string; liquidityToken: string; liquidityTokenMint: string }[]> = {};
  for (const m of marketIds) {
    const r = await fetch(`${KAMINO_API}/kamino-market/${m}/reserves/metrics`);
    if (!r.ok) throw new Error(`Kamino API ${m}: HTTP ${r.status}`);
    reserveLists[m] = await r.json();
  }
  const allReserves = [...new Set(Object.values(reserveLists).flat().map((x) => x.reserve))];
  const { slot, data } = await accounts([...allReserves, ...marketIds, ...Object.values(SCOPE_MAPPINGS)]);
  const decoded = new Map<string, DecodedReserve>(allReserves.map((k, i) => [k, Reserve.decode(data[i])]));
  const markets = new Map(marketIds.map((k, i) => [k, LendingMarket.decode(data[allReserves.length + i])]));
  const mappingDecoder = Scope.getOracleMappingsDecoder();
  const mappings = new Map(Object.keys(SCOPE_MAPPINGS).map((feed, i) => [feed, mappingDecoder.decode(data[allReserves.length + marketIds.length + i])]));
  const oracleName = (feed: string, chain: number[]) => {
    const ids = chain.filter((x) => x !== 65535);
    const m = mappings.get(feed);
    if (!m || ids.length === 0) return "none";
    return ids.map((id) => OracleType[m.priceTypes[id]] ?? `type ${m.priceTypes[id]}`).join(" × ");
  };

  const rows = TARGETS.map((t) => {
    const entry = reserveLists[t.market].find((x) => x.liquidityToken === t.symbol);
    if (!entry) throw new Error(`${t.symbol} not listed in ${t.marketName}`);
    const r = decoded.get(entry.reserve)!;
    const c = r.config;
    const dec = Number(r.liquidity.mintDecimals.toString());
    const supplied = tokens(big(r.liquidity.totalAvailableAmount), dec) + sf(r.liquidity.borrowedAmountSf) / 10 ** dec;
    const ti = c.tokenInfo;
    const lm = markets.get(t.market)!;
    const priceOracle = oracleName(ti.scopeConfiguration.priceFeed, ti.scopeConfiguration.priceChain);
    const twapOracle = oracleName(ti.scopeConfiguration.priceFeed, ti.scopeConfiguration.twapChain);

    // Borrow side. Outside elevation groups: any other reserve in the market. Inside a group: only the
    // group's debt reserve, capped by this collateral's per-group limit.
    const outside = reserveLists[t.market].filter((x) => x.reserve !== entry.reserve)
      .map((x) => ({ symbol: x.liquidityToken, ...borrowableOutsideEg(decoded.get(x.reserve)!, now) }));
    const outsideUsd = c.disableUsageAsCollOutsideEmode ? 0 : outside.reduce((a, x) => a + x.usd, 0);
    const groups = (c.elevationGroups as number[]).filter((g) => g !== 0).map((g) => {
      const eg = lm.elevationGroups.find((e: { id: number }) => e.id === g);
      const debt = decoded.get(eg.debtReserve);
      const collLimit = big(c.borrowLimitAgainstThisCollateralInElevationGroup[g - 1]);
      const collUsed = big(r.borrowedAmountsAgainstThisReserveInElevationGroups[g - 1]);
      let usd = 0;
      if (debt) {
        const dd = Number(debt.liquidity.mintDecimals.toString());
        const room = collLimit > collUsed ? tokens(collLimit - collUsed, dd) * sf(debt.liquidity.marketPriceSf) : 0;
        usd = Math.min(room, borrowableOutsideEg(debt, now).usd);
      }
      return { group: g, ltv: eg.ltvPct / 100, usd };
    });
    const bestGroup = groups.sort((a, b) => b.usd - a.usd)[0];
    const useGroup = bestGroup && bestGroup.usd > outsideUsd;
    const ltv = useGroup ? bestGroup.ltv : c.loanToValuePct / 100;
    const borrowableLiquidityUsd = useGroup ? bestGroup.usd : outsideUsd;
    const topDebt = outside.filter((x) => x.usd > 0).sort((a, b) => b.usd - a.usd).slice(0, 4);

    return {
      protocol: "Kamino Lend",
      market: t.marketName,
      marketAddress: t.market,
      reserve: entry.reserve,
      symbol: t.symbol,
      mint: entry.liquidityTokenMint,
      ltv,
      depositCapTokens: tokens(big(c.depositLimit), dec),
      currentDepositsTokens: supplied,
      borrowableLiquidityUsd,
      borrowCapUsd: null,
      borrowPath: useGroup ? `elevation group ${bestGroup.group}` : "standard",
      borrowSide: useGroup ? [] : topDebt.map((x) => ({ symbol: x.symbol, usd: Math.round(x.usd), limit: x.limit })),
      oracleType: "twap",
      oracleSource: `Scope: ${priceOracle}; TWAP check: ${twapOracle}`,
      oracleSensitivity: null,
      oracleSensitivityNote: priceOracle === "PythLazer"
        ? "Pyth aggregates publisher prices across venues; how far a Solana DEX pump moves it is not measured, so the worst case (fully DEX-driven) is assumed."
        : "Scope takes the most recent of several price sources; how far a Solana DEX pump moves them is not measured, so the worst case (fully DEX-driven) is assumed.",
      oracleHeadlineNote: t.offSolana ? `Most ${t.symbol} trading happens off Solana. We assume the worst case: that a Solana pump fully moves the price Kamino uses. The real risk is likely lower.` : null,
      twapGuardBps: Number(ti.maxTwapDivergenceBps.toString()) || null,
      priceUsdOnchain: sf(r.liquidity.marketPriceSf),
      sourceUrl: `https://solscan.io/account/${entry.reserve}`,
      capturedAt: new Date().toISOString(),
      slot,
      captureMethod: "onchain-rpc (Kamino reserve account, decoded with @kamino-finance/klend-sdk)",
    };
  });

  fs.mkdirSync("data", { recursive: true });
  fs.writeFileSync("data/markets.json", JSON.stringify({ slot, capturedAt: new Date().toISOString(), markets: rows }, null, 2) + "\n");
  for (const m of rows) {
    console.log(`${m.symbol.padEnd(9)} ${m.market.padEnd(16)} ltv=${m.ltv} cap=${m.depositCapTokens.toExponential(3)} dep=${m.currentDepositsTokens.toExponential(3)} borrowable=$${Math.round(m.borrowableLiquidityUsd).toLocaleString()} via ${m.borrowPath} guard=${m.twapGuardBps} oracle=${m.oracleSource}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
