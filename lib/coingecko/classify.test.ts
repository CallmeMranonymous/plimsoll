import { describe, expect, it } from "vitest";
import { FALLBACK_FEE, poolType, resolveFee } from "./classify";

describe("pool type", () => {
  it("maps known DEX ids and excludes unknown or oracle-priced ones", () => {
    expect(poolType("raydium")).toBe("cpmm");
    expect(poolType("raydium-clmm")).toBe("clmm");
    expect(poolType("meteora")).toBe("clmm");
    expect(poolType("zerofi")).toBe("excluded");
    expect(poolType("some-new-dex")).toBe("excluded");
  });
});

describe("fee resolution", () => {
  it("prefers the API value, given in percent", () => {
    expect(resolveFee("orca", "0.05", "X / SOL")).toEqual({ fee: 0.0005, feeSource: "api" });
  });
  it("falls back to a fee in the pool name", () => {
    expect(resolveFee("orca", null, "JUP / SOL 0.3%")).toEqual({ fee: 0.003, feeSource: "name" });
  });
  it("then to the DEX default, then to the conservative fallback", () => {
    expect(resolveFee("raydium", null, "X / SOL")).toEqual({ fee: 0.0025, feeSource: "default" });
    expect(resolveFee("meteora", undefined, "X / SOL")).toEqual({ fee: FALLBACK_FEE, feeSource: "default" });
  });
});
