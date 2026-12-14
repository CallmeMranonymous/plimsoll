// Independent checks of the engine: simulate swaps step by step instead of using the closed forms,
// and search exhaustively instead of trusting the candidate set.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PARAMS, type EffPool, type Market, kGrid, liquidityLine, loadLine, pumpSpend, scenario, sellBack, sweep, tokensBought,
} from "./model";

const pools: EffPool[] = [
  { y: 400_000, x: 400_000 / 0.15, fee: 0.0025 },
  { y: 150_000, x: 150_000 / 0.15, fee: 0.0005 },
  { y: 30_000, x: 30_000 / 0.15, fee: 0.01 },
];
const P0 = 0.15;

/** Buy on one constant-product pool in many small steps, fee taken on input. */
function simulateBuy(p: EffPool, targetPrice: number, steps = 20_000) {
  let x = p.x, y = p.y, spent = 0, got = 0;
  const totalIn = (p.y * (Math.sqrt(targetPrice / (p.y / p.x)) - 1)) / (1 - p.fee); // only to size the steps
  const dIn = totalIn / steps;
  for (let i = 0; i < steps; i++) {
    const inAfterFee = dIn * (1 - p.fee);
    const out = (x * inAfterFee) / (y + inAfterFee);
    y += inAfterFee; x -= out; spent += dIn; got += out;
  }
  return { spent, got, price: y / x };
}

function simulateSell(x: number, y: number, fee: number, L: number, steps = 20_000) {
  let proceeds = 0;
  const d = L / steps;
  for (let i = 0; i < steps; i++) {
    const inAfterFee = d * (1 - fee);
    const out = (y * inAfterFee) / (x + inAfterFee);
    x += inAfterFee; y -= out; proceeds += out;
  }
  return proceeds;
}

describe("closed forms agree with step-by-step swaps", () => {
  for (const k of [1.1, 1.5, 3, 10]) {
    it(`pump to ${k}x: spend, tokens and final price`, () => {
      let spent = 0, got = 0;
      for (const p of pools) {
        const r = simulateBuy(p, P0 * k);
        spent += r.spent; got += r.got;
        // Fee is charged on input and stays out of the pool, so the pool lands exactly on k·P0.
        expect(r.price / (P0 * k)).toBeCloseTo(1, 6);
      }
      expect(pumpSpend(pools, k) / spent).toBeCloseTo(1, 6);
      expect(tokensBought(pools, k) / got).toBeCloseTo(1, 6);
    });
    it(`sell-back after a ${k}x pump`, () => {
      const L = tokensBought(pools, k) * 0.7;
      const s = Math.sqrt(k);
      const xs = pools.reduce((a, p) => a + p.x / s, 0);
      const simulated = pools.reduce((a, p) => a + simulateSell(p.x / s, p.y * s, p.fee, (L * (p.x / s)) / xs), 0);
      expect(sellBack(pools, k, L) / simulated).toBeCloseTo(1, 5);
    });
  }
});

const market: Market = {
  protocol: "T", market: "m", symbol: "X", mint: "x", ltv: 0.5, depositCapTokens: 20_000_000, currentDepositsTokens: 2_000_000,
  borrowableLiquidityUsd: 400_000, borrowCapUsd: null, oracleType: "twap", oracleSensitivity: 1, twapGuardBps: 2000,
};

describe("the sweep finds the true worst case", () => {
  const headroom = market.depositCapTokens - market.currentDepositsTokens;
  for (const [label, mult, guarded] of [["guarded", 1, true], ["TWAP drag", 3, false]] as const) {
    it(`${label}: no pre-position size beats the sweep at any grid k`, () => {
      const res = sweep(market, pools, P0, headroom, DEFAULT_PARAMS, 1, mult, guarded);
      const guardRatio = guarded ? 1 / (1 - 0.2) : Infinity;
      for (const [i, k] of kGrid(DEFAULT_PARAMS).entries()) {
        let brute = -1;
        for (let j = 0; j <= 1000; j++) {
          const sc = scenario(market, pools, P0, headroom, k, (headroom * j) / 1000, 1, mult, guardRatio);
          if (sc.cost <= DEFAULT_PARAMS.budgetUsd && sc.ratio > brute) brute = sc.ratio;
        }
        const found = res.curve.find((c) => c && Math.abs(c.k - k) < 1e-12)?.ratio ?? (res.curve[i]?.ratio ?? -1);
        if (brute >= 0) expect(found).toBeGreaterThanOrEqual(brute - 1e-9);
      }
    });
  }
});

describe("lines sit exactly on the safe/unsafe boundary", () => {
  const m: Market = { ...market, ltv: 0.75, twapGuardBps: null };
  const worst = (mm: Market, h: number) => sweep(mm, pools, P0, h, DEFAULT_PARAMS, 1).best?.ratio ?? 0;
  it("load line: safe just below, unsafe just above", () => {
    const line = loadLine(m, pools, P0, DEFAULT_PARAMS, 1, 40_000_000);
    const h = line - m.currentDepositsTokens;
    expect(h).toBeGreaterThan(0);
    expect(worst(m, h * 0.999)).toBeLessThanOrEqual(0.8);
    expect(worst(m, h * 1.01)).toBeGreaterThan(0.8);
  });
  it("liquidity line: safe just below, unsafe just above", () => {
    const line = liquidityLine(m, pools, P0, DEFAULT_PARAMS, 1)!;
    const h = m.depositCapTokens - m.currentDepositsTokens;
    expect(worst({ ...m, borrowableLiquidityUsd: line * 0.999 }, h)).toBeLessThanOrEqual(0.8);
    expect(worst({ ...m, borrowableLiquidityUsd: line * 1.01 }, h)).toBeGreaterThan(0.8);
  });
});
