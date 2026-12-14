# Plimsoll

**Live: https://plimsoll-terminal.vercel.app**

**Plimsoll estimates whether current Solana collateral market parameters make a Mango-style price-manipulation attack economically profitable.**

A ship's Plimsoll line marks how deep it can safely sit in the water. Plimsoll draws the same line for lending
collateral: the largest deposit cap (the **load line**) and the most borrowable liquidity (the **liquidity line**)
at which pumping the collateral's price and borrowing against it still loses money.

Built for the CoinGecko API × Superteam *Long Tail* hackathon (Trading & Financial Markets track).

## What it does

For each collateral asset in a lending market it:

1. Pulls every Solana DEX pool for the token from the **CoinGecko on-chain API** (`/onchain/networks/solana/tokens/{mint}/pools`,
   paginated, with fees from `/onchain/networks/solana/pools/multi/{addresses}`), and classifies each pool by curve type.
   Bonding curves and DEXes with an unknown curve are left out, which makes a pump look cheaper (the conservative direction).
2. Reads the market's parameters **from chain**: Kamino Lend reserve accounts at one slot (LTV, deposit limit, borrow
   limits, utilisation and daily caps on every debt reserve, elevation groups, Scope oracle chain and TWAP divergence guard).
3. Prices the attack on a grid of pump sizes and pre-positions: pump cost through constant-product maths, collateral
   credit through the oracle (with the protocol's own TWAP guard), borrow capped by real liquidity, minus what leftover
   tokens sell back for. The worst borrow ÷ net-capital ratio at the default 0.5× concentrated-liquidity depth gives the
   finding: **over** (> 1), **at** (> 0.8) or **below**. The 0.25× and 1.0× depths are shown beside it.
4. Finds the load line and liquidity line by binary search, and shows a TWAP-drag stress beside (never instead of) the rating.

Everything on screen is computed by the engine in `lib/engine/model.ts` from those two sources. There is no
hard-coded figure, no sample data and no AI in the product.

## Current finding (Kamino Lend, December 2026)

All 16 surveyed collateral rows rate **below the line**. Two mechanisms hold them there, and the terminal shows which one binds:

- **The TWAP guard.** Kamino rejects any price more than 10–20% from its time-weighted average (the Pyth Lazer EMA, or
  Scope's one-hour TWAP for HYPE and ZEC), so a pump can lift the accepted price by at most 11–25%. With LTVs of 20–55%,
  borrow ÷ net capital cannot exceed LTV × 1/(1−tol) ≈ 0.63.
- **Thin borrow liquidity.** The long-tail markets currently have $0–$91K borrowable.

The **liquidity line under TWAP-drag stress** is the number to watch. For example, the Bonk Market crosses the
margin at about $0.86M of borrowable liquidity if an attacker can drag the EMA (assumed ×3 pump cost). That is about 30× what it holds today.

Data by Coingecko API (https://www.coingecko.com/en/api): every page that shows pool data carries this attribution.

## Run it

```bash
cp .env.example .env.local   # add your CoinGecko Pro API key (server-side only)
npm install
npm run dev                  # http://localhost:3000
npm test                     # engine, classifier and data-layer tests
```

Refresh the on-chain market snapshot (no key needed; uses public Solana RPC or `SOLANA_RPC_URL`):

```bash
npx tsx scripts/snapshot-kamino.mts
```

Print the live assessment table for every row:

```bash
npx tsx scripts/assess-live.mts
```

## Layout

| Path | What |
|---|---|
| `lib/engine/model.ts` | Pure risk engine: pool maths, TWAP guard, sweep, load line, liquidity line |
| `lib/data.ts` | Server data layer: cached CoinGecko pools (failures are never cached or prerendered), ledger rows |
| `lib/coingecko/` | CoinGecko client (pagination, fee lookup, cache, 429 back-off) and DEX → curve classifier |
| `scripts/snapshot-kamino.mts` | Decodes Kamino reserves on-chain into `data/markets.json` |
| `components/` | Terminal UI (ledger, hull and load line, payoff chart, inputs, pools) |
| `app/method` | Full method and assumptions |
| `research/` | Raw API and on-chain captures used to verify the data |

## Limits

Estimates from public parameters, not an audit or a prediction. Oracle sensitivity to Solana DEX prices is not
measured, so the worst case (fully DEX-driven) is assumed and labelled. CoinGecko reports one combined reserve per
pool, so concentrated liquidity is modelled at a depth share (0.25 / 0.5 / 1.0 shown). The TWAP-drag cost multiplier
is an assumption. No transaction code or attack procedure is included. Any finding over the line goes to the
protocol privately before publication.

## What's next

- **marginfi and Save.** The engine takes any market's loan-to-value, deposit cap, borrowable liquidity and price guard,
  so a second protocol needs only a snapshot script and a verified parameter mapping. The marginfi mapping is drafted in
  `research/MARGINFI_MAPPING.md`; it is not live because one oracle type (EMA-priced collateral) has no engine
  equivalent yet and the captured parameters still need an independent check.
