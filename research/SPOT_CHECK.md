# Spot-check: engine pump cost vs live Jupiter quotes

Captured 2026-12-14T08:02:07.690Z. For each trade size, tokens received for that much USDC:
**market** is a live Jupiter aggregator quote (USDC → token, exact in); **model** is Plimsoll's pool maths on the
CoinGecko pools for the token, with the buy split so every pool ends at the same price (CLMM depth 0.5 unless noted).

`model / market` below 1 means the engine sees *thinner* liquidity than the real market. It then prices pumps
*cheaper* than they are, so the risk is overstated, never hidden.

| Asset | Buy | Market tokens | Model tokens (0.5) | Model / market (depth 0.25 / 0.5 / 1.0) | Jupiter price impact | Jupiter route venues |
|---|---|---|---|---|---|---|
| JTO | $1,000 | 6221.6 | 6211.5 | 0.996 / 0.998 / 1.000 | 0.79% | BisonFi, Raydium CLMM, Whirlpool |
| JTO | $10,000 | 61311 | 60718 | 0.971 / 0.990 / 1.002 | 2.24% | BisonFi, Raydium CLMM, Whirlpool |
| JTO | $50,000 | 2.8712e+5 | 2.7599e+5 | 0.883 / 0.961 / 1.015 | 8.44% | BisonFi, Whirlpool |
| JTO | $250,000 | 1.1679e+6 | 9.4875e+5 | 0.623 / 0.812 / 0.994 | 25.51% | BisonFi, Whirlpool, WhaleStreet |
| BONK | $1,000 | 5.2832e+8 | 5.2546e+8 | 0.991 / 0.995 / 0.997 | 0.08% | Scorch |
| BONK | $10,000 | 5.2596e+9 | 5.0175e+9 | 0.924 / 0.954 / 0.975 | 0.52% | Scorch, BisonFi, Whirlpool |
| BONK | $50,000 | 2.5957e+10 | 2.0896e+10 | 0.711 / 0.805 / 0.886 | 1.81% | Scorch, Meteora DLMM, BisonFi, Whirlpool |
| BONK | $250,000 | 8.2886e+10 | 5.6925e+10 | 0.505 / 0.687 / 0.914 | 37.29% | Meteora DLMM, Whirlpool, Bonkswap, Scorch |
| WIF | $1,000 | 8683.9 | 8699.8 | 1.002 / 1.002 / 1.002 | 0.56% | BisonFi, Raydium |
| WIF | $10,000 | 86411 | 86535 | 1.001 / 1.001 / 1.002 | 1.05% | BisonFi, Deriverse, Raydium, Whirlpool |
| WIF | $50,000 | 4.2163e+5 | 4.2268e+5 | 1.002 / 1.002 / 1.003 | 3.47% | BisonFi, Deriverse, Raydium |
| WIF | $250,000 | 1.8828e+6 | 1.8945e+6 | 1.005 / 1.006 / 1.009 | 13.79% | Whirlpool, BisonFi, Scorch, Raydium |
| POPCAT | $1,000 | 40662 | 40747 | 1.002 / 1.002 / 1.002 | 0.65% | BisonFi, Raydium |
| POPCAT | $10,000 | 4.0374e+5 | 4.0451e+5 | 1.002 / 1.002 / 1.002 | 1.35% | BisonFi, Raydium, Deriverse |
| POPCAT | $50,000 | 1.9542e+6 | 1.9593e+6 | 1.002 / 1.003 / 1.003 | 4.51% | BisonFi, Deriverse, Raydium |
| POPCAT | $250,000 | 8.4185e+6 | 8.4713e+6 | 1.005 / 1.006 / 1.009 | 17.72% | Whirlpool, Raydium, BisonFi |
| PENGU | $1,000 | 3.0915e+5 | 3.0901e+5 | 0.999 / 1.000 / 1.000 | 0.19% | Scorch |
| PENGU | $10,000 | 3.0842e+6 | 3.0667e+6 | 0.990 / 0.994 / 0.998 | 0.42% | Scorch |
| PENGU | $50,000 | 1.5224e+7 | 1.4834e+7 | 0.954 / 0.974 / 0.991 | 1.70% | Scorch, BisonFi, Whirlpool |
| PENGU | $250,000 | 7.0529e+7 | 6.3779e+7 | 0.829 / 0.904 / 0.973 | 8.91% | Whirlpool, Pump.fun Amm, Scorch |
| FARTCOIN | $1,000 | 16994 | 17004 | 1.000 / 1.001 / 1.001 | 0.37% | Scorch |
| FARTCOIN | $10,000 | 1.6937e+5 | 1.6928e+5 | 0.999 / 0.999 / 1.000 | 0.70% | Scorch, BisonFi, Raydium, Whirlpool |
| FARTCOIN | $50,000 | 8.4109e+5 | 8.3005e+5 | 0.986 / 0.987 / 0.989 | 1.38% | Scorch, BisonFi, Raydium |
| FARTCOIN | $250,000 | 3.8723e+6 | 3.7842e+6 | 0.972 / 0.977 / 0.987 | 9.19% | Whirlpool, Scorch, BisonFi, Raydium |

**Result (depth 0.5):** 23 of 24 quotes are within ±20% of the market. The model is never
more than 0.6% *deeper* than the market (the least cautious case), and at most
31% *thinner* (the most cautious case, on the largest trades). Where the model is slightly deeper, the gap is
flat across trade sizes, which points to a small price/fee offset between CoinGecko's price and Jupiter's route, not to
missing depth.

Why the model is usually thinner than the market: Jupiter also routes through proprietary market makers and
venues whose curves CoinGecko cannot describe (Plimsoll excludes them), and through multi-hop paths. Those venues
re-quote after a trade, so they add little resistance to a sustained pump; leaving them out is the cautious choice.
