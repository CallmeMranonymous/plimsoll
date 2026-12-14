import { beforeEach, describe, expect, it, vi } from "vitest";

// Next's server-only marker, cache and request APIs are stubbed: what is tested is how getPools and the
// ledger behave when CoinGecko fails, not Next itself.
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ cacheLife: vi.fn() }));
const connection = vi.fn(async () => {});
vi.mock("next/server", () => ({ connection: () => connection() }));
const fetchTokenPools = vi.fn();
vi.mock("@/lib/coingecko/client", () => ({ fetchTokenPools: (...a: unknown[]) => fetchTokenPools(...a) }));

const { getPools, getLedger, ledgerRow, NO_FIT_REASON, SNAPSHOT } = await import("./data");
const { DEFAULT_PARAMS } = await import("./engine/model");

const good = (mint: string) => ({
  mint, priceUsd: 1, fetchedAt: "2026-12-14T00:00:00.000Z", pagesRead: 1,
  pools: [{ id: "solana_x", dex: "raydium", type: "cpmm", reserveUsd: 1e6, fee: 0.0025, feeSource: "api" }],
});

beforeEach(() => { connection.mockClear(); fetchTokenPools.mockReset(); });

describe("getPools during a CoinGecko outage", () => {
  it("returns a deterministic failure value with no timestamp, after waiting for a request", async () => {
    fetchTokenPools.mockRejectedValue(new Error("CoinGecko down"));
    const a = await getPools("MINT");
    await new Promise((r) => setTimeout(r, 5));
    const b = await getPools("MINT");
    expect(a).toEqual({ ok: false, mint: "MINT", error: "CoinGecko down" });
    expect(b).toEqual(a);
    expect(connection).toHaveBeenCalledTimes(2);
  });

  it("retries once at request time and returns the data if the retry succeeds", async () => {
    fetchTokenPools.mockRejectedValueOnce(new Error("blip")).mockResolvedValueOnce(good("MINT"));
    const p = await getPools("MINT");
    expect(p.ok).toBe(true);
    expect(fetchTokenPools).toHaveBeenCalledTimes(2);
  });

  it("does not wait for a request when the data is good", async () => {
    fetchTokenPools.mockResolvedValue(good("MINT"));
    expect((await getPools("MINT")).ok).toBe(true);
    expect(connection).not.toHaveBeenCalled();
  });

  it("treats a missing price as a failure", async () => {
    fetchTokenPools.mockResolvedValue({ ...good("MINT"), priceUsd: 0 });
    expect(await getPools("MINT")).toMatchObject({ ok: false });
  });
});

describe("ledger", () => {
  it("marks every market 'pool data unavailable' in an outage, with no rating", async () => {
    fetchTokenPools.mockRejectedValue(new Error("down"));
    const { rows, poolsFetchedAt } = await getLedger();
    expect(rows).toHaveLength(SNAPSHOT.markets.length);
    expect(rows.every((r) => r.rating === null && r.missing === "pool data unavailable")).toBe(true);
    expect(poolsFetchedAt).toBeNull();
  });

  it("keeps the rating but gives a reason when no attack fits the capital budget", () => {
    // One pool so deep that even the smallest pump on the grid costs far more than the budget.
    const m = SNAPSHOT.markets.find((x) => x.symbol === "SOL")!;
    const deep = { ...good(m.mint), pools: [{ ...good(m.mint).pools[0], reserveUsd: 1e12 }] };
    const row = ledgerRow(m, { ok: true, ...deep } as Parameters<typeof ledgerRow>[1]);
    expect(row).toMatchObject({ rating: "BELOW", maxRatio: null, missing: NO_FIT_REASON });
    expect(NO_FIT_REASON).toContain(`$${DEFAULT_PARAMS.budgetUsd / 1e6}M`);
  });

  it("gives no reason when a ratio exists", () => {
    const m = SNAPSHOT.markets.find((x) => x.symbol === "JTO")!;
    const row = ledgerRow(m, { ok: true, ...good(m.mint), pools: [{ ...good(m.mint).pools[0], reserveUsd: 1e5 }] } as Parameters<typeof ledgerRow>[1]);
    expect(row.missing).toBeNull();
    expect(row.maxRatio).not.toBeNull();
  });

  it("marks a market with only unmodelled pools 'no priceable pools'", async () => {
    fetchTokenPools.mockImplementation(async (mint: string) => ({ ...good(mint), pools: [{ ...good(mint).pools[0], dex: "pump-fun", type: "curve" }] }));
    const { rows } = await getLedger();
    expect(rows.every((r) => r.rating === null && r.missing === "no priceable pools")).toBe(true);
  });
});

describe("oracle headline note", () => {
  it("is set, in plain words, for the two markets that mostly trade off Solana", () => {
    for (const sym of ["HYPE", "ZEC"]) {
      const m = SNAPSHOT.markets.find((x) => x.symbol === sym)!;
      expect(m.oracleHeadlineNote).toBe(`Most ${sym} trading happens off Solana. We assume the worst case: that a Solana pump fully moves the price Kamino uses. The real risk is likely lower.`);
    }
  });

  it("is absent everywhere else, so no other market page changes", () => {
    const others = SNAPSHOT.markets.filter((x) => x.symbol !== "HYPE" && x.symbol !== "ZEC");
    expect(others.length).toBe(SNAPSHOT.markets.length - 2);
    expect(others.every((m) => m.oracleHeadlineNote === null)).toBe(true);
  });
});
