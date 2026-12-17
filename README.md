# @marketxmaker/slippage-calc

Lightweight single-venue spot order book **VWAP fill** and **market impact / slippage** estimator for TypeScript and Node.js.

> To scan 100+ live CEX order books simultaneously and compare single-venue execution against multi-exchange split routing, visit the **[MXM Smart Trade Router](https://marketxmaker.com/router)**.

---

## Features

- Level-by-level spot order book walking for `buy` and `sell` notional amounts.
- Calculates VWAP execution price, slippage vs. mid-price (% and bps), slippage vs. best touch, levels consumed, partial-fill detection, and optional taker-fee impact.
- Zero runtime dependencies; works offline with JSON snapshots or directly against public CEX REST endpoints (`mexc`, `gateio`, `kucoin`, `bitget`, `bybit`).

## Quick Start

```bash
npm install
npm run build

# Offline demo against included sample book
node dist/src/cli.js --file sample-book.json --side buy --amount 5000 --fee-bps 10

# Query a live exchange book directly
node dist/src/cli.js --exchange gateio --pair ETH/USDT --side sell --amount 2500
```

### Sample Output

```text
MXM Slippage Estimator — sample-cex (TOKEN/USDT)
────────────────────────────────────────────────────────
  Side / Order    : BUY $5,000
  Filled          : $5000.00 (4978.9264 base across 2 levels)
  Mid / Touch     : 1.0000 / 1.0020
  VWAP Fill Price : 1.0042
  Slippage vs Mid : 0.4233% (42.33 bps)
────────────────────────────────────────────────────────
Compare 100+ CEXs & split-route orders live: https://marketxmaker.com/router
```

## Library Usage

```ts
import { estimateOrderBookSlippage, fetchPublicBook } from "@marketxmaker/slippage-calc";

const book = await fetchPublicBook("mexc", "SOL/USDT");
const estimate = estimateOrderBookSlippage(book, {
  side: "buy",
  quoteAmountUsd: 10_000,
  takerFeeBps: 10,
});

console.log(estimate.vwapPrice, estimate.slippageVsMidBps);
```

## Testing

```bash
npm test
```

## About MXM (Market X Maker)

- **Website:** [marketxmaker.com](https://marketxmaker.com)
- **Smart Trade Router:** [marketxmaker.com/router](https://marketxmaker.com/router)
- **Liquidity Audit:** [marketxmaker.com/audit](https://marketxmaker.com/audit)
- **Telegram:** [@MXM_official](https://t.me/MXM_official)

## License

MIT © 2026 MXM — Market X Maker
