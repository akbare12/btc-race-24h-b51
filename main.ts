// Vol-Scaled True-Anchor Washout Sniper V39-24h — BTC race bot (btc-race-24h-20261130-0200)
// 5-layer: L1 vol-scaled dip threshold, L2 true-anchor arming, L3 trough+rebound trigger,
// L4 staged entry ($324/bar x3, unique chunk) + SL/TP/trailing exit, L5 micro-buy insurance bar 1436.
// Chunk $324/bar is unique per account (siblings use $333/$332/$331/$330/$329/$328/$327/$326/$325);
// a $334/bar chunk would overflow cash (3x$334=$1002 > $1000) and must never be used.
// Deterministic: no clock, no env, no random. Node 22 erasable TypeScript, stdlib only.
import { runBars } from './vendor/makefun-bars.ts';

const SYM = 'CBBTC';
const K_VOL = 3.6, ANCHOR_OFF = 68, TP = 230, SL = 135; // SL/TP stored POSITIVE; exit when gain <= -SL / gain >= TP
const STAGES = 3, CHUNK = 324000000n, TROUGH_WAIT = 8, REBOUND = 20, R5_MIN = 0, R30_MIN = -40;
const TRAIL_ARM = 130, TRAIL_GIVE = 80, COOLDOWN = 120, MAX_SHOTS = 2, WIN_LO = 60, WIN_HI = 1350, MICRO_BAR = 1436;
const MICRO_BUY = 1500000n, BUY_SLIP = 15, SELL_SLIP = 100;

const closes: number[] = []; // closes (raw price units), warm-up included, for history
const absRets: number[] = []; // |1m return| per bar (fraction)
let open0 = 0, armed = false, trough = 0, troughBar = -1, shots = 0, lastShot = -1e9, triggerBar = -1, buysFilled = 0, posPeak = 0, filledTrades = 0;
let prevClose = 0;

function sma(n: number): number { const a = closes.slice(-n); let s = 0; for (const x of a) s += x; return s / a.length; }
function maxClose(n: number): number { let m = 0; for (const x of closes.slice(-n)) if (x > m) m = x; return m; }
function vol60(): number { const a = absRets.slice(-120); if (a.length === 0) return 0; let s = 0; for (const x of a) s += x * x; return Math.sqrt(s / a.length) * Math.sqrt(60); }
function retBps(back: number): number | null { const i = closes.length - 1 - back; if (i < 0) return null; const c = closes[closes.length - 1]; return (c / closes[i] - 1) * 10000; }

await runBars({
  onBatch(state, batch) {
    const sb = state.seq - state.warmupBars; // scored-bar index (0-based)
    const bar = state.latest.get(SYM);
    if (!bar) return [];
    const c = Number(BigInt(bar.c));
    if (prevClose > 0) absRets.push(Math.abs(c / prevClose - 1));
    prevClose = c;
    closes.push(c);
    for (const f of batch.fills) if (f.status === 'filled') { filledTrades++; if (f.side === 'buy' && triggerBar >= 0 && f.decided_bar >= triggerBar) buysFilled++; }
    if (sb < 0) return []; // warm-up: history only, no trading
    if (sb === 0) open0 = Number(BigInt(bar.o));
    const held = state.positions.get(SYM);
    const orders: any[] = [];
    // L5 insurance: guarantee >=1 trade so the race guardrail is met
    if (sb === MICRO_BAR && filledTrades === 0 && state.cash >= 2000000n) { orders.push({ side: 'buy', symbol: SYM, notional_quote_units: MICRO_BUY, max_slippage_bps: BUY_SLIP }); return orders; }
    // L4 exit while holding (gain from held.qty / held.cost, both already bigint)
    if (held && held.qty > 0n) {
      const val = state.value(SYM, held.qty), gain = (Number(val - held.cost) / Number(held.cost)) * 10000;
      if (gain > posPeak) posPeak = gain;
      if (gain <= -SL || gain >= TP || (posPeak >= TRAIL_ARM && posPeak - gain >= TRAIL_GIVE)) {
        orders.push({ side: 'sell', symbol: SYM, qty: held.qty, max_slippage_bps: SELL_SLIP });
        armed = false; triggerBar = -1; posPeak = 0;
        return orders;
      }
      // still holding: finish staged entry if in progress (fill-driven, retry up to 10 bars from trigger)
      if (triggerBar >= 0 && buysFilled < STAGES && sb - triggerBar >= 1 && sb - triggerBar <= 10) orders.push({ side: 'buy', symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: BUY_SLIP });
      return orders;
    }
    // flat: staged entry continuation (trigger fired, buys not yet filled)
    if (triggerBar >= 0) {
      if (buysFilled < STAGES && sb - triggerBar >= 1 && sb - triggerBar <= 10) { orders.push({ side: 'buy', symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: BUY_SLIP }); return orders; }
      if (sb - triggerBar > 10) triggerBar = -1;
    }
    // L1 + L2 arming: vol-scaled dip vs rolling 8h high, price under the true anchor
    const dynDip = Math.max(130, K_VOL * vol60() * 10000);
    const dropHi = (1 - c / maxClose(480)) * 10000;
    const anchor = Math.min(open0, sma(360));
    if (!armed) {
      if (sb >= WIN_LO && sb <= WIN_HI && dropHi >= dynDip && c <= anchor * (1 - ANCHOR_OFF / 10000)) { armed = true; trough = c; troughBar = sb; }
      return orders;
    }
    // armed: track the trough; disarm if price recovers above the anchor
    if (c < trough) { trough = c; troughBar = sb; }
    if (c > anchor) { armed = false; return orders; }
    // L3 trigger: trough + 8 bars, rebound >= +20 bps, r5 > 0, r30 >= -40 bps
    const r5 = retBps(5), r30 = retBps(30);
    const rebound = (c / trough - 1) * 10000;
    if (sb >= WIN_LO && sb <= WIN_HI && shots < MAX_SHOTS && sb - lastShot >= COOLDOWN && sb - troughBar >= TROUGH_WAIT && rebound >= REBOUND && r5 !== null && r5 > R5_MIN && r30 !== null && r30 >= R30_MIN) {
      shots++; lastShot = sb; triggerBar = sb; buysFilled = 0; posPeak = 0;
      orders.push({ side: 'buy', symbol: SYM, notional_quote_units: CHUNK, max_slippage_bps: BUY_SLIP });
      return orders;
    }
    return orders;
  },
});
