# Step 1: data gate (13 Dec 2026)

Verdict: **GO**, with four labelled assumptions. Tested live on the CoinGecko Pro API
(plan limit 500 requests/min, 500k calls/month) for SOL, JUP and BONK.

## Endpoints confirmed
| Need | Endpoint | Notes |
|---|---|---|
| All pools for a token | `GET /onchain/networks/solana/tokens/{mint}/pools?page=N` | 20 per page; paginate until a page has < 20 (beyond 10 pages needs Analyst+). Default sort `h24_volume_usd_liquidity_desc`. `include=dex,base_token,quote_token` available. |
| Batch pool details | `GET /onchain/networks/solana/pools/multi/{a,b,...}` | Same attributes plus `pool_fee_percentage`, `locked_liquidity_percentage`. |
| DEX list | `GET /onchain/networks/solana/dexes?page=N` | 40 Solana DEX ids. |

## The four questions
**(a) Reserves per side?** No. Only `reserve_in_usd` (both sides combined).
Use quote side = reserve_in_usd / 2. Exact for constant-product pools at equilibrium; an
approximation elsewhere (labelled in the UI).

**(b) Fees?** Mostly no. `pool_fee_percentage` is null for most pools (e.g. 9 of 10 JUP
pools); some names carry it ("JUP / SOL 0.05%"). Use: API value → fee parsed from the pool
name → per-DEX default table (labelled "default fee").

**(c) Pool type from DEX id?** Mostly yes, with one ambiguity:
| DEX id | Treat as |
|---|---|
| raydium, meteora-damm-v2, pumpswap | constant product |
| raydium-clmm, orca (Whirlpools), meteora-dlmm-pro | concentrated (depth factor) |
| meteora | ambiguous (DLMM or DAMM v1): treat as concentrated, the conservative choice |
| pump-fun, letsbonk-fun, meteora-dbc, raydium-launchlab | launch curves: constant-product approximation, flagged |
| humidifi, zerofi and other oracle-priced "prop AMMs" | excluded from pump cost, flagged. They reprice to market, so leaving them out understates the attack cost: conservative |

**(d) Coverage?** Good. JUP has 40+ pools across 5 DEXs, BONK 20+ across 6. Liquidity is
concentrated in the top pools, so paginate until the remaining pools add < 1% of reserves.

## Observations worth keeping
- Some pools pair the asset with LSTs (JitoSOL, bSOL) or other long-tail tokens. They still
  hold buyable depth, so include them; the quote side is valued in USD by the API.
- Raw responses are in this folder (`pools_*.json`, `multi.json`, `pool_detail.json`).
