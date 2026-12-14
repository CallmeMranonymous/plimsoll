import { describe, expect, it } from "vitest";
import {
  DEFAULT_PARAMS, Market, Pool, assess, effectivePools, guardK, guardMaxPriceRatio, liquidityLine, loadLine, pumpSpend, rate, scenario, sellBack, sweep, tokensBought,
} from "./model";

const pool = (over: Partial<Pool> = {}): Pool => ({ id: "p", dex: "raydium", type: "cpmm", reserveUsd: 2_000_000, fee: 0, feeSource: "default", ...over });
const market = (over: Partial<Market> = {}): Market => ({
  protocol: "T", market: "m", symbol: "X", mint: "x", ltv: 0.5, depositCapTokens: 1_000_000, currentDepositsTokens: 0,
  borrowableLiquidityUsd: 1e12, borrowCapUsd: null, oracleType: "spot", oracleSensitivity: 1, twapGuardBps: null, ...over,
});

describe("constant-product formulas", () => {
  const pools = effectivePools([pool()], 1, 0.5); // y = 1,000,000 USD, x = 1,000,000 tokens

  it("splits total reserves 50/50 into quote and token sides", () => {
    expect(pools[0].y).toBe(1_000_000);
    expect(pools[0].x).toBe(1_000_000);
  });
  it("pumping 4x costs y(sqrt(k)-1) and buys x(1-1/sqrt(k))", () => {
    expect(pumpSpend(pools, 4)).toBeCloseTo(1_000_000, 6);
    expect(tokensBought(pools, 4)).toBeCloseTo(500_000, 6);
  });
  it("divides spend by (1 - fee)", () => {
    const withFee = effectivePools([pool({ fee: 0.0025 })], 1, 0.5);
    expect(pumpSpend(withFee, 4)).toBeCloseTo(1_000_000 / 0.9975, 4);
  });
  it("a fee-free round trip returns the full spend", () => {
    expect(sellBack(pools, 4, 500_000)).toBeCloseTo(1_000_000, 4);
  });
  it("k = 1 costs nothing and buys nothing", () => {
    expect(pumpSpend(pools, 1)).toBe(0);
    expect(tokensBought(pools, 1)).toBe(0);
  });
  it("sums across pools and splits sell-back by token reserves", () => {
    const two = effectivePools([pool(), pool({ reserveUsd: 6_000_000 })], 1, 0.5);
    expect(pumpSpend(two, 4)).toBeCloseTo(4_000_000, 4);
    expect(sellBack(two, 4, 2_000_000)).toBeCloseTo(4_000_000, 2);
  });
});

describe("pool types", () => {
  it("applies the depth factor only to concentrated pools and drops excluded ones", () => {
    const eff = effectivePools([pool(), pool({ type: "clmm" }), pool({ type: "excluded" })], 1, 0.25);
    expect(eff.map((p) => p.y)).toEqual([1_000_000, 250_000]);
  });
  it("drops bonding-curve pools, as the method page states", () => {
    expect(effectivePools([pool({ type: "curve" })], 1, 0.5)).toEqual([]);
  });
});

describe("attack scenario", () => {
  const pools = effectivePools([pool({ fee: 0.003 })], 1, 0.5);

  it("splits deposited and leftover tokens at the headroom, and counts leftover proceeds", () => {
    const sc = scenario(market(), pools, 1, 100_000, 4, 0, 1);
    expect(sc.deposited).toBe(100_000);
    expect(sc.leftover).toBeCloseTo(400_000, 6);
    expect(sc.sellBack).toBeGreaterThan(0);
    expect(sc.net).toBeCloseTo(sc.cost - sc.sellBack, 6);
  });
  it("a pure round trip (nothing deposited) has ratio 0, not ~1", () => {
    const sc = scenario(market(), pools, 1, 0, 4, 0, 1);
    expect(sc.borrow).toBe(0);
    expect(sc.ratio).toBe(0);
  });
  it("clamps borrow by liquidity and by borrow cap", () => {
    expect(scenario(market({ borrowableLiquidityUsd: 1000 }), pools, 1, 100_000, 4, 0, 1).borrow).toBe(1000);
    const capped = scenario(market({ borrowCapUsd: 500 }), pools, 1, 100_000, 4, 0, 1);
    expect(capped.borrow).toBe(500);
    expect(capped.bindingLimit).toBe("borrowCap");
  });
  it("an oracle that ignores DEX moves (s = 0) is never profitable", () => {
    const sw = sweep(market(), pools, 1, 1_000_000, DEFAULT_PARAMS, 0);
    expect(sw.best!.ratio).toBeLessThan(1);
  });
  it("a budget below the cheapest scenario leaves no feasible attack", () => {
    const sw = sweep(market(), pools, 1, 1_000_000, { ...DEFAULT_PARAMS, budgetUsd: 1 }, 1);
    expect(sw.best).toBeNull();
  });
});

describe("rating", () => {
  it("uses 0.8 and 1.0 as the boundaries", () => {
    expect(rate(null)).toBe("BELOW");
    expect(rate(0.8)).toBe("BELOW");
    expect(rate(0.8001)).toBe("AT");
    expect(rate(1)).toBe("AT");
    expect(rate(1.0001)).toBe("OVER");
  });
});

describe("load line", () => {
  const pools = effectivePools([pool({ fee: 0.003 })], 1, 0.5);
  const m = market({ currentDepositsTokens: 50_000, depositCapTokens: 2_000_000 });

  it("returns a cap where every scenario has ratio <= 0.8", () => {
    const line = loadLine(m, pools, 1, DEFAULT_PARAMS, 1, 2_000_000);
    const best = sweep(m, pools, 1, line - m.currentDepositsTokens, DEFAULT_PARAMS, 1).best;
    expect(best === null || best.ratio <= 0.8 + 1e-9).toBe(true);
  });
  it("is monotonic: a less sensitive oracle never lowers the line", () => {
    const a = loadLine(m, pools, 1, DEFAULT_PARAMS, 1, 2_000_000);
    const b = loadLine(m, pools, 1, DEFAULT_PARAMS, 0.3, 2_000_000);
    expect(b).toBeGreaterThanOrEqual(a);
  });
});

describe("assess", () => {
  it("runs three depth scenarios and a TWAP stress that never raises the spot ratio", () => {
    const a = assess(market({ oracleType: "twap" }), [pool({ fee: 0.003 }), pool({ type: "clmm", fee: 0.003 })], 1);
    expect(a.clmmScenarios.map((c) => c.depth)).toEqual([0.25, 0.5, 1]);
    expect(a.twapStress).not.toBeNull();
    expect(a.twapStress!.best!.ratio).toBeLessThanOrEqual(a.spot.best!.ratio + 1e-9);
  });
  it("treats an unknown oracle as fully DEX-driven and says so", () => {
    const a = assess(market({ oracleType: "unknown", oracleSensitivity: null }), [pool({ fee: 0.003 })], 1);
    expect(a.sensitivity).toBe(1);
    expect(a.sensitivityAssumed).toBe(true);
  });
});

describe("TWAP guard", () => {
  const pools = effectivePools([pool({ fee: 0.003 })], 1, 0.5);

  it("accepts prices up to 1 / (1 - tol) above the TWAP", () => {
    expect(guardMaxPriceRatio(1000)).toBeCloseTo(1 / 0.9, 12);
    expect(guardMaxPriceRatio(null)).toBe(Infinity);
  });
  it("a pump past the guard borrows nothing", () => {
    const m = market({ twapGuardBps: 1000 });
    const sc = scenario(m, pools, 1, 1_000_000, 2, 0, 1, 1, guardMaxPriceRatio(1000));
    expect(sc.borrow).toBe(0);
    expect(sc.bindingLimit).toBe("oracleGuard");
  });
  it("the sweep tests the pump right at the guard edge", () => {
    const m = market({ twapGuardBps: 1000 });
    const best = sweep(m, pools, 1, 1_000_000, DEFAULT_PARAMS, 1).best!;
    expect(best.oraclePrice).toBeLessThan(1 / 0.9);
    expect(best.k).toBeLessThanOrEqual(guardK(1000, 1)!);
  });
  it("a guard never raises the worst ratio", () => {
    const open = sweep(market(), pools, 1, 1_000_000, DEFAULT_PARAMS, 1).best!.ratio;
    const guarded = sweep(market({ twapGuardBps: 1500 }), pools, 1, 1_000_000, DEFAULT_PARAMS, 1).best!.ratio;
    expect(guarded).toBeLessThanOrEqual(open + 1e-9);
  });
  it("the TWAP-drag stress ignores the guard but pays the sustain multiplier", () => {
    const a = assess(market({ twapGuardBps: 1000 }), [pool({ fee: 0.003 })], 1);
    expect(a.twapStress).not.toBeNull();
    expect(a.twapStress!.best!.k).toBeGreaterThan(guardK(1000, 1)!);
  });
});

describe("liquidity line", () => {
  const pools = effectivePools([pool({ fee: 0.003 })], 1, 0.5);
  it("is the liquidity level where the worst ratio crosses the margin", () => {
    const m = market({ ltv: 0.8, borrowableLiquidityUsd: 1 });
    const line = liquidityLine(m, pools, 1, DEFAULT_PARAMS, 1)!;
    expect(line).toBeGreaterThan(0);
    const below = sweep({ ...m, borrowableLiquidityUsd: line * 0.99 }, pools, 1, 1_000_000, DEFAULT_PARAMS, 1).best!;
    const above = sweep({ ...m, borrowableLiquidityUsd: line * 1.05 }, pools, 1, 1_000_000, DEFAULT_PARAMS, 1).best!;
    expect(below.ratio).toBeLessThanOrEqual(0.8);
    expect(above.ratio).toBeGreaterThan(0.8);
  });
  it("is null when no amount of liquidity makes the attack pay", () => {
    expect(liquidityLine(market({ oracleSensitivity: 0 }), pools, 1, DEFAULT_PARAMS, 0)).toBeNull();
  });
});

describe("monotonic in the cap", () => {
  it("raising the deposit cap never lowers the worst ratio", () => {
    const pools = effectivePools([pool({ fee: 0.003, reserveUsd: 400_000 })], 1, 0.5);
    const m = market({ ltv: 0.4, borrowableLiquidityUsd: 20_000, twapGuardBps: 1000 });
    let prev = -1;
    for (const mm of [m, market({ ltv: 0.75, borrowableLiquidityUsd: 400_000 })]) { prev = -1;
    for (const h of [1e3, 1e4, 1e5, 3e5, 1e6, 3e6, 1e7, 3e7, 1e8]) {
      const r = sweep(mm, pools, 1, h, DEFAULT_PARAMS, 1).best?.ratio ?? 0;
      expect(r).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = r;
    } }
  });
});

describe("unpriceable assets", () => {
  it("with no usable pool, nothing is priced (a pump is never free)", () => {
    const a = assess(market(), [pool({ type: "excluded" })], 1);
    expect(a.priced).toBe(false);
    expect(a.spot.best).toBeNull();
  });
});
