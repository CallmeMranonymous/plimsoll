# marginfi: parameter mapping research (14 Dec 2026)

Status: **not added to Plimsoll.** No ratings were computed for marginfi banks and none are published.
This note records what was established, so the work can resume.

Sources: marginfi program source (`mrgnlabs/marginfi-v2`, commit `ab1b0db`, 10 Dec 2026), the program's on-chain
IDL (v0.1.8, older than the deployed layout), the main group `4qp6Fx6tnZkY5Wropq9wUYgtFxXKwE6viZxFHg3rdAG8`
read at slot 481,380,723 (166 banks), and the Scope configuration `6YnHNqmhsSJATKyX3aFMcXHeVmWasUkpYmEpF3Pyv3WM`.

## Engine input → marginfi equivalent

| Engine input | marginfi equivalent | Clear? |
|---|---|---|
| Loan-to-value | `asset_weight_init` of the collateral bank ÷ `liability_weight_init` of the borrowed bank (e.g. 0.5 ÷ 1.1 for USDC). Per borrowed asset, so one market-wide LTV would be the best case for the attacker. | Yes, with that choice |
| Deposit cap | `config.deposit_limit` (native units) | Yes |
| Current deposits | `total_asset_shares × asset_share_value` | Yes |
| Deposits allowed | `operational_state`: only `Operational` accepts deposits (`ReduceOnlyWithBorrowingPower` does not) | Yes |
| Borrowable liquidity | Per borrow-side bank: liquidity, `borrow_limit` minus current liabilities, the bank's hourly and daily outflow `rate_limiter`, and the group's USD hourly and daily rate limiter | Yes, but `rate_limiter` is newer than the published IDL; offsets must come from the Rust source or the maintained SDK's generated decoders |
| Oracle price used for borrowing | Initial requirement (`RequirementType::Initial`) uses the `TimeWeighted` price, biased low by confidence. Scope banks: the Scope entry itself (Pyth Lazer spot, no reference-price check, no TWAP). Pyth push banks: Pyth's **EMA** price. | Scope: yes. Pyth push: **no** |
| Price guard | Circuit breaker (`CIRCUIT_BREAKER_ENABLED`, flag bit 11), checked on every borrow: rejected when (\|P − ref\| − confidence) ÷ ref ≥ `cb_deviation_bps_tiers[0]`, where ref is the breaker's EMA. With confidence 0 (Scope) this is P1/ref < 1 + t, i.e. the engine's guard with tol = t ÷ (1 + t). | Yes, assuming ref = P0 (as for Kamino's TWAP) |
| Collateral-value cap | `total_asset_value_init_limit`: weight scaled by limit ÷ total deposit value once exceeded. No engine input; ignoring it overstates borrowing (conservative). | No input, conservative to omit |
| E-mode | Long-tail banks below have `emode_tag` 0, so no weight boost. | Yes |

## Long-tail collateral banks in the main group

| Token | Bank | Weight (init) | Oracle | Breaker tier 1 | State |
|---|---|---|---|---|---|
| BONK | `DeyH7QxWvnbbaVB4zFrf4hoq7Q8z1ZT14co42BGwGtfM` | 0.50 | Scope entry 67, Pyth Lazer | 15% | Operational |
| JTO | `EdB7YADw4XUt6wErT8kHGCUok4mnTpWGzPUU9rWDebzb` | 0.50 | Scope entry 8, Pyth Lazer | 15% | Operational (deposits at the limit) |
| PUMP | `61Qx9kgWo9RVtPHf8Rku6gbaUtcnzgkpAuifQBUcMRVK` | 0.40 | Scope entry 68, Pyth Lazer | 15% | Operational |
| WIF | `9dpu8KL5ABYiD3WP2Cnajzg1XaotcJvZspv29Y1Y3tn1` | 0.25 | Scope entry 70, Pyth Lazer | 15% | ReduceOnlyWithBorrowingPower |
| JUP | `Guu5uBc8k1WK1U2ihGosNaCy57LSgCkpWAabtzQqrQf8` | 0.50 | Pyth push (EMA for borrowing) | 8% | Operational |

POPCAT, PENGU and FARTCOIN have no bank in the main group.

## Why it stopped

1. **JUP**: borrowing power is valued at Pyth's EMA price. The engine has no input for a credited price that ignores
   an instant pump but follows a sustained one; setting oracle sensitivity to 0 would also disable the TWAP-drag stress,
   the relevant risk. No clear equivalent, so it was not approximated.
2. **Verification**: the brief required checking captured parameters against marginfi's own app or API. The public
   metadata and IDL files on `storage.googleapis.com/mrgn-public` now return 404, the maintained SDK
   (`0dotxyz/p0-ts-sdk`) names no API host, and the app reads chain state in the browser. Without that check the
   markets could not be published.

## To resume

- Decode banks with the maintained SDK's generated decoders (`src/generated/marginfi/accounts/bank.ts`) rather than the stale IDL.
- Get a verification source agreed (an API endpoint, or the SDK decode as an accepted independent check).
- For JUP, the engine would need an "EMA-credited" oracle mode; that is an engine change and needs a decision.
