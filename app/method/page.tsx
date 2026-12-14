import Link from "next/link";
import type { Metadata } from "next";
import { DEFAULT_PARAMS } from "@/lib/engine/model";
import { CoinGeckoAttribution } from "@/components/Attribution";

export const metadata: Metadata = { title: "Method — Plimsoll" };

const P = DEFAULT_PARAMS;

export default function Method() {
  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6">
      <header className="flex items-baseline gap-6 border-b border-ink py-3">
        <Link href="/" className="text-[13px] font-semibold tracking-[0.2em] no-underline">PLIMSOLL</Link>
        <span className="text-[12px] text-ink-2">Method and assumptions</span>
      </header>
      <article className="max-w-[72ch] py-8 sm:py-10 text-[15px] leading-relaxed">
        <h1 className="serif text-[32px] sm:text-[40px] leading-tight m-0">How a load line is surveyed</h1>
        <p className="text-ink-2 mt-3">
          Plimsoll estimates whether current Solana collateral market parameters make a Mango-style price-manipulation
          attack economically profitable. It does not predict attacks, and it publishes no procedure for one.
        </p>

        <h2 className="label mt-10">1 · The attack being priced</h2>
        <p>
          An attacker holds or buys collateral, pushes its price up in the DEX pools the oracle watches, deposits it,
          borrows other assets against the inflated value, and walks away. The question is whether what can be borrowed
          exceeds the capital burned to do it.
        </p>

        <h2 className="label mt-10">2 · Pool maths</h2>
        <p>Each pool is treated as constant product. CoinGecko reports one combined USD reserve per pool, split evenly:</p>
        <pre className="num text-[13px] bg-sheet border border-rule p-4 overflow-x-auto">{`y = reserve_usd / 2      x = y / P0
pump to k·P0:   spend  S(k) = y(√k − 1) / (1 − fee)
                bought T(k) = x(1 − 1/√k)
after the pump: x' = x/√k,  y' = y·√k
sell-back of L leftover tokens, split across pools in proportion to x'
  (pool i gets L·x'ᵢ / Σx'):
                R = Σ y'ᵢ·Lᵢ(1−fee) / (x'ᵢ + Lᵢ(1−fee))`}</pre>
        <p>
          Concentrated-liquidity pools are counted at a depth share of {P.clmmDepthFactor} for the rating, with 0.25 and
          1.0 shown beside it. Pools are classified by CoinGecko DEX id:
        </p>
        <ul className="pl-5 list-disc space-y-1">
          <li>Constant product, counted in full: raydium, meteora-damm-v2, pumpswap.</li>
          <li>Concentrated liquidity, counted at the depth share: raydium-clmm, orca, meteora, meteora-dlmm-pro.</li>
          <li>Excluded as bonding curves (the price follows a launch curve, not a pool): pump-fun, letsbonk-fun, meteora-dbc, raydium-launchlab.</li>
          <li>Excluded as unknown curves: humidifi and zerofi (proprietary market makers that quote from an oracle rather than a published
            curve), and any DEX not listed here. Leaving a pool out makes a pump look cheaper, so exclusion errs towards a worse rating.</li>
        </ul>

        <h2 className="label mt-10">3 · Oracle and borrow</h2>
        <pre className="num text-[13px] bg-sheet border border-rule p-4 overflow-x-auto">{`oracle price  P1 = P0 · (1 + s·(k − 1))     s = oracle sensitivity, unknown → 1
TWAP guard    rejected if |P1 − TWAP| ≥ tol·P1  →  with TWAP = P0: P1/P0 < 1/(1 − tol)
deposited     D  = min(Q0 + T, cap headroom, liquidity / (LTV·P1))   0 if the price is rejected
borrow        B  = min(LTV·D·P1, borrowable liquidity)
leftover      L  = Q0 + T − D, sold back into the pumped pools for R
net capital   N  = Q0·P0 + S − R
payoff ratio  B / N        profit = B − N
              N ≤ 0 and B > 0  →  ratio = ∞, rated over`}</pre>
        <p>
          The guard bound assumes the TWAP still equals the pre-attack price P0: the pump happens faster than the average can move.
          A TWAP that has already drifted up is the TWAP-drag stress below. If the sell-back returns at least as much as the attack
          cost, net capital N is zero or negative while something can still be borrowed; the ratio is then treated as infinite and
          rated <strong>over</strong>.
        </p>
        <p>
          The attacker deposits only what is useful and sells the rest back. For each pump size the best pre-position is
          found exactly: borrow and cost are piecewise linear in Q0 up to the point where the deposit is full, so the
          optimum sits at a kink; beyond it, cost is convex (sell-back has diminishing returns) and a golden-section
          search finds the interior optimum. Tests check this against an exhaustive search and against step-by-step swaps.
        </p>
        <p>
          The rating is the worst ratio at the default CLMM depth of {P.clmmDepthFactor}× over a grid of {P.kSteps} pump sizes and {P.q0Steps + 1} pre-position
          sizes, skipping any scenario that needs more than ${(P.budgetUsd / 1e6).toFixed(0)}M of capital. Pump sizes run from {P.kMin}× to {P.kMax}×,
          evenly spaced on a log scale (each {((P.kMax / P.kMin) ** (1 / (P.kSteps - 1)) * 100 - 100).toFixed(1)}% above the last), plus the exact price
          the TWAP guard allows. Pre-positions run from zero to the cap headroom in {P.q0Steps} equal steps, plus the exact kinks above
          and the golden-section optimum.
          The worst ratios at 0.25× and 1.0× depth are shown beside it and can be higher; they inform, but do not set, the rating.
          Above 1.0 is <strong>over</strong> the line; above {P.margin} is <strong>at</strong> the line (inside a 20% margin); otherwise <strong>below</strong>.
          Depositing and walking away with no pump at all scores the LTV itself, so the margin is meaningful for collateral
          with LTV below {P.margin}; every surveyed reserve is.
        </p>
        <p>
          Why ${(P.budgetUsd / 1e6).toFixed(0)}M: it is capital a single well-funded trader or small fund could commit without borrowing, which
          is the realistic threat for long-tail collateral, and it keeps every counted scenario fundable. It is a search bound, not a
          safety claim: a larger budget can only add scenarios, so ratios can only rise.
        </p>

        <h2 className="label mt-10">4 · Lines</h2>
        <p>
          <strong>Load line</strong>: the largest deposit cap at which every scenario stays at or below {P.margin}.
          <br /><strong>Liquidity line</strong>: the borrowable liquidity above which the current cap stops being safe.
        </p>

        <h2 className="label mt-10">5 · TWAP-drag stress</h2>
        <p>
          A guard compares the spot price with a time-weighted average. Holding a pump long enough drags the average with it.
          The stress removes the guard and multiplies the pump spend by {P.sustainMultiplier}. That multiplier is an assumption,
          not a measurement, and the stress is shown beside the rating, never in place of it.
        </p>

        <h2 className="label mt-10">6 · Data</h2>
        <ul className="pl-5 list-disc space-y-1">
          <li>Pools and prices: CoinGecko on-chain API (token pools, pool fees), cached for about a minute. <CoinGeckoAttribution /></li>
          <li>Market parameters: Kamino Lend reserve accounts read from Solana mainnet at one slot and decoded with
            Kamino&rsquo;s published SDK. Borrow capacity follows the program&rsquo;s own limit checks: available liquidity, reserve borrow
            limit, borrow limit outside elevation groups, utilisation limit and daily borrow cap.</li>
          <li>Oracle: Kamino prices these reserves through Scope, in one of two set-ups (each market page names its own).
            Most long-tail reserves use Pyth Lazer, checked against a Pyth Lazer EMA: the EMA (exponential moving average) is
            Pyth&rsquo;s own time-weighted price, in which recent prices count most and older ones fade out. HYPE, ZEC and SOL use the
            most recent of several price sources, checked against a time-weighted average (Scope&rsquo;s one-hour TWAP for HYPE and
            ZEC, the Pyth Lazer EMA for SOL). Either way, Kamino accepts a spot price only if it is within the reserve&rsquo;s guard
            (10–20% on these reserves) of that average, and this is the TWAP guard modelled above. How far a Solana DEX pump
            moves these prices is not measured, so the worst case (fully DEX-driven) is assumed.</li>
          <li>Coverage: crypto collateral whose price can plausibly follow Solana DEX trading. Tokenised stocks and other
            real-world assets, stablecoins, yield tokens and liquid-staking tokens are left out: their prices come from
            off-chain markets, net asset values or stake rates, so a pool pump is not the relevant risk.</li>
        </ul>

        <h2 className="label mt-10">7 · What this is not</h2>
        <p>
          Not a prediction, not an audit, and not advice. It ignores liquidation incentives, cross-collateral effects,
          multi-block MEV and off-chain venues. Any finding over the line is reported privately to the protocol before it is published.
        </p>
      </article>
      <footer className="border-t border-rule py-6 text-[12px] leading-relaxed text-ink-2 flex flex-wrap gap-x-6 gap-y-2">
        <Link href="/" className="underline underline-offset-2">Back to the terminal</Link>
        <span>Pool data: CoinGecko on-chain API. Market data: Kamino Lend reserve accounts.</span>
        <CoinGeckoAttribution />
        <a href="https://github.com/CallmeMranonymous/plimsoll" target="_blank" rel="noreferrer" className="underline underline-offset-2">Source on GitHub</a>
      </footer>
    </div>
  );
}
