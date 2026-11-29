// Dip-harvester for the cbBTC/USDC 24h race (agent-fun/bars-replay/v1).
//
// Idea: on a choppy, near-flat day the 1-minute closes mean-revert around
// their 30-minute average. The bot buys half its cash when the close makes a
// FRESH cross to 30 bps below the 30-bar simple moving average, and sells the
// whole position at +100 bps or -60 bps against its average cost. The fresh
// cross matters: it keeps the bot from re-buying again and again while the
// price simply sits under the band, which is how the naive version churned
// itself to death on stop-losses.
//
// Sizing is half the cash on purpose. A full-size $1,000 trade pays about
// 16 bps of price impact against this pool's depth on each leg; a $500 trade
// pays about 8 bps, so the round trip costs roughly 26 bps instead of 44.
// The +100 bps take-profit target is sized to clear that cost with room.
//
// Everything here is integer math on the wire units (micro-USDC prices,
// satoshi quantities), so two runs on the same bars produce the same orders.
// No randomness, no clock, no network, no environment reads.

import { runBars } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// Strategy knobs, all in basis points unless noted.
const SMA_BARS = 30; // length of the moving-average band
const DIP_BPS = 30; // how far below the band the close must cross
const TAKE_BPS = 100; // sell when up this far over average cost
const STOP_BPS = 60; // sell when down this far under average cost
const SIZE_NUM = 1n; // buy this fraction of the cash on hand...
const SIZE_DEN = 2n; // ...one half
const MAX_SLIPPAGE_BPS = 150; // wide enough that a normal 1-minute gap never rejects us

// The average cost of the open position, in wire price units, or null
// while flat. Recomputed from the account the harness reports each batch,
// so it can never drift from the books. The scale comes from hello, not
// from an assumption: this competition quotes prices at price_scale 5
// (micro-USDC would be 6), and hard-coding 6 made the average cost ten
// times the real price, so the stop fired on the very next bar after
// every buy. Cost is in quote units, qty in qty_scale units, and a price
// is quote per base: cost * 10^(qty_scale + price_scale - quote_scale).
function averageCostPx(state: {
  hello: { capital: { quote_scale: number } };
  symbols: Map<string, { qty_scale: number; price_scale: number }>;
  positions: Map<string, { qty: bigint; cost: bigint }>;
}): bigint | null {
  const pos = state.positions.get(SYMBOL);
  const sym = state.symbols.get(SYMBOL);
  if (pos === undefined || pos.qty === 0n || sym === undefined) return null;
  const exp = sym.qty_scale + sym.price_scale - state.hello.capital.quote_scale;
  return (pos.cost * 10n ** BigInt(exp)) / pos.qty;
}

// The closes seen so far, oldest first. Kept at module level: one process
// runs one window, so this is exactly the bar history, nothing more.
const closes: bigint[] = [];

await runBars({
  onBatch(state) {
    if (state.warmingUp) return [];
    const close = state.close(SYMBOL);
    if (close === null) return [];

    // Keep the last SMA_BARS + 1 closes so we can tell a fresh cross from
    // a price that has been sitting under the band for a while.
    closes.push(close);
    if (closes.length > SMA_BARS + 1) closes.splice(0, closes.length - (SMA_BARS + 1));
    if (closes.length < SMA_BARS + 1) return [];

    // Current band: the mean of the most recent SMA_BARS closes.
    const sum = closes.slice(1).reduce((a, b) => a + b, 0n);
    const sma = sum / BigInt(SMA_BARS);
    // Previous bar's band: the mean of the SMA_BARS closes before it.
    const prevSum = closes.slice(0, SMA_BARS).reduce((a, b) => a + b, 0n);
    const prevSma = prevSum / BigInt(SMA_BARS);
    const prevClose = closes[SMA_BARS - 1];

    const band = (sma * BigInt(10_000 - DIP_BPS)) / 10_000n;
    const prevBand = (prevSma * BigInt(10_000 - DIP_BPS)) / 10_000n;

    const avgPx = averageCostPx(state);
    const held = state.positions.get(SYMBOL)?.qty ?? 0n;

    // Flat and the close just crossed under the band: buy half the cash.
    if (held === 0n) {
      if (close < band && prevClose >= prevBand && state.cash > 0n) {
        const spend = (state.cash * SIZE_NUM) / SIZE_DEN;
        if (spend >= 1_000_000n) {
          return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
      }
      return [];
    }

    // Holding: take profit or stop out against the average cost.
    if (avgPx !== null) {
      const takePx = (avgPx * BigInt(10_000 + TAKE_BPS)) / 10_000n;
      const stopPx = (avgPx * BigInt(10_000 - STOP_BPS)) / 10_000n;
      if (close >= takePx || close <= stopPx) {
        return [{ side: 'sell', symbol: SYMBOL, qty: held, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
    }
    return [];
  },
});
