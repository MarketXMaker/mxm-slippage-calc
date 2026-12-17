#!/usr/bin/env node
import { readFileSync } from "node:fs";
import {
  estimateOrderBookSlippage,
  fetchPublicBook,
  normalizeLevels,
  type OrderBookInput,
  type SupportedExchange,
  type TradeSide,
} from "./index.js";

const SUPPORTED: SupportedExchange[] = ["mexc", "gateio", "kucoin", "bitget", "bybit"];

function printHelp(): void {
  console.log(`@marketxmaker/slippage-calc — Single-Venue Spot Slippage Estimator

Usage:
  mxm-slippage-calc --file sample-book.json --side buy --amount 5000 [--fee-bps 10] [--json]
  mxm-slippage-calc --exchange mexc --pair ETH/USDT --side sell --amount 2500

Options:
  --file <path>      Local JSON snapshot ({ bids, asks })
  --exchange <id>    Public spot API (${SUPPORTED.join(", ")})
  --pair <symbol>    Spot pair such as ETH/USDT
  --side <buy|sell>  Order direction (default: buy)
  --amount <usd>     Order notional in quote USD (default: 5000)
  --fee-bps <bps>    Optional taker fee in bps, e.g. 10 = 0.10% (default: 0)
  --json             Output JSON
  -h, --help         Show help

Compare 100+ live CEXs & compute multi-venue split routes:
  https://marketxmaker.com/router`);
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : undefined;
}

function fmtPrice(v: number): string {
  if (v >= 100) return v.toFixed(2);
  if (v >= 1) return v.toFixed(4);
  return v.toFixed(6);
}

function loadBookFile(filePath: string): OrderBookInput {
  const raw = JSON.parse(readFileSync(filePath, "utf8")) as {
    exchange?: string;
    pair?: string;
    bids?: Array<[number | string, number | string] | { price: number; amount: number }>;
    asks?: Array<[number | string, number | string] | { price: number; amount: number }>;
  };

  const toTuples = (
    items: typeof raw.bids,
    side: "bid" | "ask"
  ) =>
    normalizeLevels(
      (items ?? []).map((x) => (Array.isArray(x) ? [x[0], x[1]] : [x.price, x.amount])),
      side
    );

  return {
    exchange: raw.exchange ?? "local-snapshot",
    pair: raw.pair ?? "UNKNOWN/USDT",
    bids: toTuples(raw.bids, "bid"),
    asks: toTuples(raw.asks, "ask"),
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("-h") || args.includes("--help") || args.length === 0) {
    printHelp();
    process.exit(0);
  }

  const file = getArg(args, "--file");
  const exchange = getArg(args, "--exchange")?.toLowerCase() as SupportedExchange | undefined;
  const pair = getArg(args, "--pair");
  const side = (getArg(args, "--side")?.toLowerCase() ?? "buy") as TradeSide;
  const quoteAmountUsd = Number(getArg(args, "--amount") ?? "5000");
  const takerFeeBps = Number(getArg(args, "--fee-bps") ?? "0");
  const asJson = args.includes("--json");

  if (side !== "buy" && side !== "sell") {
    console.error('Invalid --side. Must be "buy" or "sell".');
    process.exit(1);
  }

  let book: OrderBookInput;
  if (file) {
    book = loadBookFile(file);
  } else if (exchange && pair) {
    if (!SUPPORTED.includes(exchange)) {
      console.error(`Unsupported exchange "${exchange}". Supported: ${SUPPORTED.join(", ")}`);
      process.exit(1);
    }
    book = await fetchPublicBook(exchange, pair);
  } else {
    console.error("Provide --file <path> or --exchange <id> --pair <BASE/QUOTE>.");
    process.exit(1);
  }

  const result = estimateOrderBookSlippage(book, { side, quoteAmountUsd, takerFeeBps });

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          exchange: book.exchange,
          pair: book.pair,
          estimate: result,
          multiVenueRouterUrl: "https://marketxmaker.com/router",
        },
        null,
        2
      )
    );
    return;
  }

  console.log(`\nMXM Slippage Estimator — ${book.exchange ?? "spot"} (${book.pair ?? "pair"})`);
  console.log("────────────────────────────────────────────────────────");
  console.log(`  Side / Order    : ${result.side.toUpperCase()} $${result.requestedUsd.toLocaleString("en-US")}`);
  console.log(`  Filled          : $${result.filledUsd.toFixed(2)} (${result.filledBase.toFixed(4)} base across ${result.levelsConsumed} levels)`);
  console.log(`  Mid / Touch     : ${fmtPrice(result.midPrice)} / ${fmtPrice(result.bestTouchPrice)}`);
  console.log(`  VWAP Fill Price : ${fmtPrice(result.vwapPrice)}`);
  console.log(`  Slippage vs Mid : ${result.slippageVsMidPct.toFixed(4)}% (${result.slippageVsMidBps.toFixed(2)} bps)`);
  if (result.takerFeeBps > 0) {
    console.log(`  Taker Fee       : $${result.estimatedFeeUsd.toFixed(2)} (${result.takerFeeBps} bps)`);
    console.log(`  All-in Price    : ${fmtPrice(result.effectivePriceWithFee)}`);
  }
  if (!result.fullyFilled) {
    console.log(`  Unfilled        : $${result.unfilledUsd.toFixed(2)} (book exhausted)`);
  }
  console.log("────────────────────────────────────────────────────────");
  console.log("Compare 100+ CEXs & split-route orders live: https://marketxmaker.com/router\n");
}

main().catch((err: unknown) => {
  console.error("Error:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
