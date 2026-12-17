import test from "node:test";
import assert from "node:assert/strict";
import { estimateOrderBookSlippage, normalizeLevels } from "../src/index.js";

const sampleBook = {
  bids: normalizeLevels(
    [
      [0.99, 1000], // $990
      [0.98, 2000], // $1960
    ],
    "bid"
  ),
  asks: normalizeLevels(
    [
      [1.01, 1000], // $1010
      [1.02, 2000], // $2040
    ],
    "ask"
  ),
};

test("estimateOrderBookSlippage walks buy levels and computes VWAP", () => {
  const res = estimateOrderBookSlippage(sampleBook, {
    side: "buy",
    quoteAmountUsd: 2030,
    takerFeeBps: 10,
  });

  // 1000 base at 1.01 ($1010) + 1000 base at 1.02 ($1020) = 2000 base for $2030 => VWAP = 1.015
  assert.equal(res.fullyFilled, true);
  assert.equal(res.levelsConsumed, 2);
  assert.ok(Math.abs(res.filledBase - 2000) < 1e-9);
  assert.ok(Math.abs(res.vwapPrice - 1.015) < 1e-9);
  assert.ok(Math.abs(res.slippageVsMidPct - 1.5) < 1e-9);
  assert.ok(Math.abs(res.estimatedFeeUsd - 2.03) < 1e-9);
});

test("estimateOrderBookSlippage reports partial fills when depth is exhausted", () => {
  const res = estimateOrderBookSlippage(sampleBook, {
    side: "sell",
    quoteAmountUsd: 5000,
  });

  assert.equal(res.fullyFilled, false);
  assert.ok(Math.abs(res.filledUsd - 2950) < 1e-9);
  assert.ok(Math.abs(res.unfilledUsd - 2050) < 1e-9);
});

test("estimateOrderBookSlippage validates inputs", () => {
  assert.throws(() =>
    estimateOrderBookSlippage(sampleBook, { side: "buy", quoteAmountUsd: -10 })
  );
  assert.throws(() =>
    estimateOrderBookSlippage(sampleBook, { side: "buy", quoteAmountUsd: 100, takerFeeBps: 999 })
  );
});
