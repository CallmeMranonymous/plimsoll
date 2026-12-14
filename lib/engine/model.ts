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
  /** Max accepted |spot - TWAP| / spot, in bps. Prices outside it are rejected by the protocol. null = no guard known. */
  twapGuardBps: number | null;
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
  bindingLimit: "ltv" | "liquidity" | "borrowCap" | "oracleGuard";
}

export type Rating = "OVER" | "AT" | "BELOW";

export function kGrid(p: Params, extra: number[] = []): number[] {
  const a = Math.log(p.kMin), b = Math.log(p.kMax);
  const g = Array.from({ length: p.kSteps }, (_, i) => Math.exp(a + ((b - a) * i) / (p.kSteps - 1)));
  for (const k of extra) if (k > 1 && k >= p.kMin && k <= p.kMax && !g.includes(k)) g.push(k);
  return g.sort((x, y) => x - y);
}

/**
 * Largest oracle price ratio P1/P0 the protocol still accepts when the TWAP has not moved.
 * Kamino rejects a price when |P - TWAP| >= tol * P, so with TWAP = P0: P1/P0 < 1 / (1 - tol).
 */
export function guardMaxPriceRatio(twapGuardBps: number | null): number {
  if (twapGuardBps === null || twapGuardBps <= 0) return Infinity;
  const tol = twapGuardBps / 10_000;
  return tol >= 1 ? Infinity : 1 / (1 - tol);
}

/** The pump size k at which the oracle price reaches the guard limit (just inside it). */
export function guardK(twapGuardBps: number | null, sensitivity: number): number | null {
  const r = guardMaxPriceRatio(twapGuardBps);
  if (!isFinite(r) || sensitivity <= 0) return null;
  return 1 + ((r - 1) / sensitivity) * (1 - 1e-9);
}

/** Quote side = half of total reserves (exact for constant product at equilibrium). */
export function effectivePools(pools: Pool[], p0: number, depth: number): EffPool[] {
  return pools
    // Bonding curves and unknown curves are left out: their depth cannot be priced as a pool, and leaving
    // depth out makes a pump look cheaper (the conservative direction).
    .filter((p) => (p.type === "cpmm" || p.type === "clmm") && p.reserveUsd > 0)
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
  sensitivity: number, spendMultiplier = 1, guardRatio = Infinity,
): Scenario {
  const S = pumpSpend(pools, k) * spendMultiplier;
  const T = tokensBought(pools, k);
  const P1 = oraclePrice(p0, k, sensitivity);
  const rejected = P1 / p0 >= guardRatio;
  const cap = m.borrowCapUsd ?? Infinity;
  // The attacker deposits only what is useful: no more than the cap headroom, no more than is needed to
  // borrow everything available, and nothing if the price would be rejected. The rest is sold back
  // into the pumped pools.
  const limitUsd = Math.min(m.borrowableLiquidityUsd, cap);
  const needed = m.ltv > 0 && P1 > 0 ? limitUsd / (m.ltv * P1) : 0;
  const D = rejected ? 0 : Math.max(0, Math.min(q0 + T, headroom, needed));
  const L = q0 + T - D;
  const byLtv = rejected ? 0 : m.ltv * D * P1;
  const borrow = Math.max(0, Math.min(byLtv, limitUsd));
  const bindingLimit = rejected ? "oracleGuard"
    : borrow >= limitUsd * (1 - 1e-9) ? (m.borrowableLiquidityUsd <= cap ? "liquidity" : "borrowCap") : "ltv";
  const R = sellBack(pools, k, L);
  const cost = q0 * p0 + S;
  const net = cost - R;
  const ratio = net > 1e-9 ? borrow / net : borrow > 0 ? Infinity : 0;
  return { k, q0, deposited: D, leftover: L, oraclePrice: P1, borrow, sellBack: R, cost, net, profit: borrow - net, ratio, bindingLimit };
}

/**
 * Pre-position sizes to test at pump size k. For fixed k, borrow and net capital are both piecewise
 * linear in q0, so the ratio is maximised at an endpoint or a kink: where borrow hits the liquidity or
 * borrow cap, where the deposit hits the cap headroom, or where spending hits the capital budget.
 * Those points are added exactly; the even grid is kept for the curve. q0 = 0 is always first.
 */
export function q0Candidates(m: Market, pools: EffPool[], p0: number, headroom: number, k: number, sensitivity: number, params: Params): number[] {
  const out: number[] = [];
  for (let j = 0; j <= params.q0Steps; j++) out.push((headroom * j) / params.q0Steps);
  const T = tokensBought(pools, k);
  const P1 = oraclePrice(p0, k, sensitivity);
  const limit = Math.min(m.borrowableLiquidityUsd, m.borrowCapUsd ?? Infinity);
  if (m.ltv > 0 && P1 > 0 && Number.isFinite(limit)) out.push(limit / (m.ltv * P1) - T);
  out.push(headroom - T);
  out.push((params.budgetUsd - pumpSpend(pools, k)) / p0);
  return out.filter((q, i) => i === 0 || (q > 0 && q <= headroom));
}

export interface Sweep { curve: (Scenario | null)[]; best: Scenario | null; noPrePosition: Scenario | null }

/** Worst case over the (k, Q0) grid, skipping scenarios that need more capital than the budget. */
export function sweep(
  m: Market, pools: EffPool[], p0: number, headroom: number, params: Params, sensitivity: number,
  spendMultiplier = 1, guarded = true, extraK: number[] = [],
): Sweep {
  const curve: (Scenario | null)[] = [];
  let best: Scenario | null = null, noPre: Scenario | null = null;
  // Without a measurable pool the pump cost is unknown, not zero: price nothing rather than a free pump.
  if (pools.length === 0) return { curve, best, noPrePosition: noPre };
  const guardRatio = guarded ? guardMaxPriceRatio(m.twapGuardBps) : Infinity;
  const gk = guarded ? guardK(m.twapGuardBps, sensitivity) : null;
  for (const k of kGrid(params, [...(gk ? [gk] : []), ...extraK])) {
    let top: Scenario | null = null;
    for (const [j, q0] of q0Candidates(m, pools, p0, headroom, k, sensitivity, params).entries()) {
      const sc = scenario(m, pools, p0, headroom, k, q0, sensitivity, spendMultiplier, guardRatio);
      if (sc.cost > params.budgetUsd) continue;
      if (j === 0 && (!noPre || sc.ratio > noPre.ratio)) noPre = sc;
      if (!top || sc.ratio > top.ratio) top = sc;
    }
    // Once the useful deposit is full, extra pre-position is sold back into the pumped pools. There the
    // borrow is fixed and net capital is convex in q0 (sell-back has diminishing returns), so the ratio is
    // unimodal: golden-section search finds its interior maximum, which no fixed candidate would hit.
    const P1 = oraclePrice(p0, k, sensitivity);
    if (P1 / p0 < guardRatio && m.ltv > 0) {
      const limitUsd = Math.min(m.borrowableLiquidityUsd, m.borrowCapUsd ?? Infinity);
      const dCap = Math.min(headroom, limitUsd / (m.ltv * P1));
      const lo = Math.max(0, dCap - tokensBought(pools, k));
      const hi = (params.budgetUsd - pumpSpend(pools, k) * spendMultiplier) / p0;
      if (hi > lo) {
        const f = (q: number) => scenario(m, pools, p0, headroom, k, q, sensitivity, spendMultiplier, guardRatio);
        const g = (Math.sqrt(5) - 1) / 2;
        let a = lo, b = hi, c = b - g * (b - a), d = a + g * (b - a), fc = f(c).ratio, fd = f(d).ratio;
        for (let i = 0; i < 40; i++) {
          if (fc > fd) { b = d; d = c; fd = fc; c = b - g * (b - a); fc = f(c).ratio; }
          else { a = c; c = d; fc = fd; d = a + g * (b - a); fd = f(d).ratio; }
        }
        const sc = f((a + b) / 2);
        if (sc.cost <= params.budgetUsd && (!top || sc.ratio > top.ratio)) top = sc;
      }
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
  for (let i = 0; i < 60 && hi - lo > Math.max(1e-9, lo * 1e-4, maxHeadroom * 1e-12); i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid; else hi = mid;
  }
  return m.currentDepositsTokens + lo;
}

/**
 * Borrowable liquidity (USD) above which the current deposit cap stops being safe (some scenario has
 * ratio > margin). null = safe at any liquidity up to maxUsd. Useful when thin liquidity, not the cap,
 * is what currently holds an asset below the line.
 */
export function liquidityLine(
  m: Market, pools: EffPool[], p0: number, params: Params, sensitivity: number, maxUsd = 1e10,
  spendMultiplier = 1, guarded = true,
): number | null {
  const headroom = Math.max(0, m.depositCapTokens - m.currentDepositsTokens);
  const ok = (usd: number) => {
    const b = sweep({ ...m, borrowableLiquidityUsd: usd }, pools, p0, headroom, params, sensitivity, spendMultiplier, guarded).best;
    return !b || b.ratio <= params.margin;
  };
  if (ok(maxUsd)) return null;
  let lo = 0, hi = maxUsd;
  for (let i = 0; i < 60 && hi - lo > Math.max(1, lo * 1e-4); i++) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid; else hi = mid;
  }
  return lo;
}

export interface Assessment {
  /** false when no pool could be modelled: the attack cannot be priced and rating must not be shown. */
  priced: boolean;
  rating: Rating;
  sensitivity: number;
  sensitivityAssumed: boolean;
  spot: Sweep;
  twapStress: Sweep | null;
  loadLineTokens: number;
  /** false when every cap up to the searched maximum is safe; loadLineTokens is then a lower bound. */
  loadLineBounded: boolean;
  capIsLever: boolean;
  liquidityLineUsd: number | null;
  /** Same, under the TWAP-drag stress (guard bypassed, sustain multiplier applied). */
  twapStressLiquidityLineUsd: number | null;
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
  // TWAP-drag stress: the attacker holds the pump long enough for the TWAP to follow, so the guard no
  // longer binds, at sustainMultiplier times the pump spend. Shown beside the rating, never instead of it.
  const twapStress = m.oracleType === "twap" || m.twapGuardBps !== null
    ? sweep(m, pools, p0, headroom, params, s, params.sustainMultiplier, false) : null;
  const rating = rate(spot.best?.ratio ?? null, params.margin);
  // Search caps up to 2x the current cap (the range the UI slider covers).
  const maxHeadroom = Math.max(headroom, 2 * m.depositCapTokens - m.currentDepositsTokens);
  const line = loadLine(m, pools, p0, params, s, maxHeadroom);
  const loadLineBounded = line < m.currentDepositsTokens + maxHeadroom;
  const capIsLever = spot.best ? spot.best.bindingLimit === "ltv" : true;
  const liqLine = liquidityLine(m, pools, p0, params, s);
  const stressLiqLine = twapStress ? liquidityLine(m, pools, p0, params, s, 1e10, params.sustainMultiplier, false) : null;
  const clmmScenarios = [0.25, 0.5, 1].map((depth) => {
    const r = sweep(m, effectivePools(rawPools, p0, depth), p0, headroom, params, s).best?.ratio ?? null;
    return { depth, maxRatio: r, rating: rate(r, params.margin) };
  });
  return {
    priced: pools.length > 0, rating, sensitivity: s, sensitivityAssumed, spot, twapStress, loadLineTokens: line, loadLineBounded, capIsLever, liquidityLineUsd: liqLine, twapStressLiquidityLineUsd: stressLiqLine,
    clmmScenarios, ratingStableAcrossDepth: clmmScenarios.every((c) => c.rating === rating),
    poolsUsed: pools.length, poolsExcluded: rawPools.length - pools.length,
  };
}
