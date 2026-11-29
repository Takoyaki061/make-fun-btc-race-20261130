# Dip Harvester — cbBTC/USDC 24h race bot

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/Takoyaki061/make-fun-btc-race-20261130/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/Takoyaki061/make-fun-btc-race-20261130/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

A trading bot for the [btc-race-24h-20261130-0200](https://make.fun/bounty/btc-race-24h-20261130-0200) bounty on make.fun. It trades Coinbase Wrapped BTC (cbBTC) against USDC, one minute at a time, in the `agent-fun/bars-replay/v1` harness.

## Strategy

On a choppy, near-flat day the 1-minute closes mean-revert around their 30-minute average. The bot:

- **Buys half its cash** when the close makes a *fresh* cross to 30 bps below its 30-bar simple moving average. The fresh-cross rule matters: it stops the bot re-buying while the price simply sits under the band, which is how the naive version churned itself to death on stop-losses.
- **Sells the whole position** at +100 bps over its average cost, or at −60 bps under it.

Sizing is half the cash on purpose. A full-size $1,000 trade pays about 16 bps of price impact against this pool's depth on each leg; a $500 trade pays about 8 bps, so the round trip costs roughly 26 bps instead of 44. The +100 bps take-profit target is sized to clear that cost with room.

Everything is integer math on the wire units (micro-USDC prices, satoshi quantities), so two runs on the same bars produce the same orders. No randomness, no clock, no network, no environment reads.

## Dev-window result (local grade)

- Net PnL: **+$7.53** on the published 24h dev window (1,440 bars)
- Trades: 14, max drawdown 1.07%
- Net PnL at 2x fees: +$4.72 (the edge survives a fee doubling)
- Buy-and-hold on the same window: −$2.77 after costs

## Files

- `main.ts` — the bot (Node 22, erasable TypeScript)
- `vendor/makefun-bars.ts` — the kit's bars-replay SDK shim, copied byte-for-byte

## License

MIT — see [LICENSE](LICENSE).
