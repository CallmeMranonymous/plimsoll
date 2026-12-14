// Plimsoll risk engine. Pure functions, no I/O.
// Claim: estimates whether current Solana collateral market parameters make a
// Mango-style price-manipulation attack economically profitable.

export type PoolType = "cpmm" | "clmm" | "curve" | "excluded";

export interface Pool {
  id: string;
  dex: string;
  type: PoolType;
  reserveUsd: number; // both sides combined, as CoinGecko reports it
  fee: number; // fraction, e.g. 0.0025
  feeSource: "api" | "name" | "default";
}

export interface Market {
  protocol: string;
  market: string;
  symbol: string;
  mint: string;
  ltv: number;
  depositCapTokens: number;
  currentDepositsTokens: number;
  borrowableLiquidityUsd: number;
  borrowCapUsd: number | null;
  oracleType: "spot" | "twap" | "unknown";
  oracleSensitivity: number | null; // null = unknown, treated as 1
}

export interface Params {
  clmmDepthFactor: number;
  budgetUsd: number;
  sustainMultiplier: number; // TWAP stress only
  kMin: number;
  kMax: number;
  kSteps: number;
  q0Steps: number;
  margin: number; // safe if maxRatio <= margin
}

export const DEFAULT_PARAMS: Params = {
  clmmDepthFactor: 0.5,
  budgetUsd: 5_000_000,
  sustainMultiplier: 3,
  kMin: 1.05,
  kMax: 20,
  kSteps: 60,
  q0Steps: 30,
  margin: 0.8,
};

export interface EffPool { y: number; x: number; fee: number }

export interface Scenario {
  k: number;
  q0: number;
  deposited: number;
  leftover: number;
  oraclePrice: number;
  borrow: number;
  sellBack: number;
  cost: number; // peak capital needed
  net: number; // capital actually lost
  profit: number;
  ratio: number;
  bindingLimit: "ltv" | "liquidity" | "borrowCap";
}

export type Rating = "OVER" | "AT" | "BELOW";

export function kGrid(p: Params): number[] {
  const a = Math.log(p.kMin), b = Math.log(p.kMax);
  return Array.from({ length: p.kSteps }, (_, i) => Math.exp(a + ((b - a) * i) / (p.kSteps - 1)));
}

/** Quote side = half of total reserves (exact for constant product at equilibrium). */
export function effectivePools(pools: Pool[], p0: number, depth: number): EffPool[] {
  return pools
    .filter((p) => p.type !== "excluded" && p.reserveUsd > 0)
    .map((p) => {
      const y = (p.reserveUsd / 2) * (p.type === "clmm" ? depth : 1);
      return { y, x: y / p0, fee: p.fee };
    });
}

export function pumpSpend(pools: EffPool[], k: number): number {
  const s = Math.sqrt(k);
  return pools.reduce((acc, p) => acc + (p.y * (s - 1)) / (1 - p.fee), 0);
}

export function tokensBought(pools: EffPool[], k: number): number {
  const s = Math.sqrt(k);
  return pools.reduce((acc, p) => acc + p.x * (1 - 1 / s), 0);
}

/** Sell L tokens into the post-pump pools, split in proportion to their token reserves. */
export function sellBack(pools: EffPool[], k: number, L: number): number {
  if (L <= 0) return 0;
  const s = Math.sqrt(k);
  const xs = pools.reduce((acc, p) => acc + p.x / s, 0);
  return pools.reduce((acc, p) => {
    const xp = p.x / s, yp = p.y * s, l = (L * xp) / xs, li = l * (1 - p.fee);
    return acc + (yp * li) / (xp + li);
  }, 0);
}

export function oraclePrice(p0: number, k: number, sensitivity: number): number {
  return p0 * (1 + sensitivity * (k - 1));
}

export function scenario(
  m: Market, pools: EffPool[], p0: number, headroom: number, k: number, q0: number,
  sensitivity: number, spendMultiplier = 1,
): Scenario {
  const S = pumpSpend(pools, k) * spendMultiplier;
  const T = tokensBought(pools, k);
  const D = Math.min(q0 + T, headroom);
  const L = q0 + T - D;
  const P1 = oraclePrice(p0, k, sensitivity);
  const byLtv = m.ltv * D * P1;
  const cap = m.borrowCapUsd ?? Infinity;
  const borrow = Math.min(byLtv, m.borrowableLiquidityUsd, cap);
  const bindingLimit = borrow === byLtv ? "ltv" : borrow === m.borrowableLiquidityUsd ? "liquidity" : "borrowCap";
  const R = sellBack(pools, k, L);
  const cost = q0 * p0 + S;
  const net = cost - R;
  const ratio = net > 1e-9 ? borrow / net : borrow > 0 ? Infinity : 0;
  return { k, q0, deposited: D, leftover: L, oraclePrice: P1, borrow, sellBack: R, cost, net, profit: borrow - net, ratio, bindingLimit };
}

export interface Sweep { curve: (Scenario | null)[]; best: Scenario | null; noPrePosition: Scenario | null }

/** Worst case over the (k, Q0) grid, skipping scenarios that need more capital than the budget. */
export function sweep(
  m: Market, pools: EffPool[], p0: number, headroom: number, params: Params, sensitivity: number, spendMultiplier = 1,
): Sweep {
  const curve: (Scenario | null)[] = [];
  let best: Scenario | null = null, noPre: Scenario | null = null;
  for (const k of kGrid(params)) {
    let top: Scenario | null = null;
    for (let j = 0; j <= params.q0Steps; j++) {
      const q0 = (headroom * j) / params.q0Steps;
      const sc = scenario(m, pools, p0, headroom, k, q0, sensitivity, spendMultiplier);
      if (sc.cost > params.budgetUsd) continue;
      if (j === 0 && (!noPre || sc.ratio > noPre.ratio)) noPre = sc;
      if (!top || sc.ratio > top.ratio) top = sc;
    }
    curve.push(top);
    if (top && (!best || top.ratio > best.ratio)) best = top;
  }
  return { curve, best, noPrePosition: noPre };
}

export function rate(maxRatio: number | null, margin = 0.8): Rating {
  if (maxRatio === null || maxRatio <= margin) return "BELOW";
  return maxRatio > 1 ? "OVER" : "AT";
}

/** Largest deposit cap (tokens) at which every scenario has ratio <= margin. */
export function loadLine(m: Market, pools: EffPool[], p0: number, params: Params, sensitivity: number, maxHeadroom: number): number {
  const ok = (h: number) => { const b = sweep(m, pools, p0, h, params, sensitivity).best; return !b || b.ratio <= params.margin; };
  if (ok(maxHeadroom)) return m.currentDepositsTokens + maxHeadroom;
  let lo = 0, hi = maxHeadroom;
  for (let i = 0; i < 40 && hi - lo > Math.max(1e-6, maxHeadroom * 1e-6); i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid; else hi = mid;
  }
  return m.currentDepositsTokens + lo;
}

export interface Assessment {
  rating: Rating;
  sensitivity: number;
  sensitivityAssumed: boolean;
  spot: Sweep;
  twapStress: Sweep | null;
  loadLineTokens: number;
  capIsLever: boolean;
  clmmScenarios: { depth: number; maxRatio: number | null; rating: Rating }[];
  ratingStableAcrossDepth: boolean;
  poolsUsed: number;
  poolsExcluded: number;
}

export function assess(m: Market, rawPools: Pool[], p0: number, params: Params = DEFAULT_PARAMS): Assessment {
  const sensitivityAssumed = m.oracleSensitivity === null || m.oracleType === "unknown";
  const s = m.oracleSensitivity ?? 1;
  const headroom = Math.max(0, m.depositCapTokens - m.currentDepositsTokens);
  const pools = effectivePools(rawPools, p0, params.clmmDepthFactor);
  const spot = sweep(m, pools, p0, headroom, params, s);
  const twapStress = m.oracleType === "twap" ? sweep(m, pools, p0, headroom, params, s, params.sustainMultiplier) : null;
  const rating = rate(spot.best?.ratio ?? null, params.margin);
  const line = loadLine(m, pools, p0, params, s, Math.max(headroom, m.depositCapTokens));
  const capIsLever = spot.best ? spot.best.bindingLimit === "ltv" : true;
  const clmmScenarios = [0.25, 0.5, 1].map((depth) => {
    const r = sweep(m, effectivePools(rawPools, p0, depth), p0, headroom, params, s).best?.ratio ?? null;
    return { depth, maxRatio: r, rating: rate(r, params.margin) };
  });
  return {
    rating, sensitivity: s, sensitivityAssumed, spot, twapStress, loadLineTokens: line, capIsLever,
    clmmScenarios, ratingStableAcrossDepth: clmmScenarios.every((c) => c.rating === rating),
    poolsUsed: pools.length, poolsExcluded: rawPools.length - pools.length,
  };
}
