# Vol-Scaled True-Anchor Washout Sniper V39-24h — BTC race bot (btc-race-24h-20261130-0200)

A deterministic BTC scalping bot for the 24-hour race on make.fun. It waits for a deep
washout, confirms the dip against a volatility-scaled threshold and a true anchor, then
buys the rebound in three staged chunks and exits on a hard stop, take-profit, or a
trailing stop. A micro-buy at bar 1436 guarantees the race guardrail (at least 1 trade).

## Strategy (5 layers)

- **L1 — Volatility-scaled dip:** `vol60 = RMS(last 120 1m |returns|) * sqrt(60)`;
  `dyn_dip = max(130 bps, 3.6 * vol60)`; `drop_hi = (1 - close / max_close_480) * 10000`.
- **L2 — True-anchor arming:** `anchor = min(open0, SMA360)`; arm only when
  `drop_hi >= dyn_dip` AND `close <= anchor * (1 - 68/10000)`. Entry bars 60–1350,
  max 2 shots, 120-bar cooldown between shots.
- **L3 — Trough + rebound trigger:** while armed, track the trough; buy only when
  `bar - trough_bar >= 8`, rebound `>= +20 bps`, `r5 > 0`, `r30 >= -40 bps`.
- **L4 — Staged entry & exit:** 3 bars x $324/bar (buy `max_slippage_bps=15`); exit on
  hard stop `gain <= -135 bps`, take-profit `gain >= +230 bps`, or trailing stop once
  `peak_gain >= +130 bps` and price gives back `>= 80 bps` from the peak
  (sell `max_slippage_bps=100`). SL is stored as a positive number (`gain <= -SL`).
- **L5 — Insurance:** at bar 1436, if no trade has filled yet and cash >= $2.00,
  micro-buy $1.50 so the race guardrail is met.

## Parameters (V39-24h)

`k_vol = 3.6`, anchor offset `-68 bps`, `TP = +230 bps`, `SL = -135 bps`, `stages = 3`,
staged chunk `$324/bar` (total $972, unique per account), `trough = 8`, `rebound = +20 bps`,
trailing `+130/80`, `cooldown = 120`, `max_shots = 2`, entry bar `60–1350`.

## Run

Node 22, standard library only. The bot speaks `agent-fun/bars-replay/v1` over
NDJSON stdin/stdout via `vendor/makefun-bars.ts` (copied byte-for-byte from the kit SDK).
Grade locally with the kit CLI (`grade-local --driver process`).
