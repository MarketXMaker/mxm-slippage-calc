export type TradeSide = "buy" | "sell";
export type SupportedExchange = "mexc" | "gateio" | "kucoin" | "bitget" | "bybit";

export interface OrderBookLevel {
  price: number;
  amount: number;
}

export interface OrderBookInput {
  exchange?: string;
  pair?: string;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
}

export interface SlippageEstimateOptions {
  side: TradeSide;
  quoteAmountUsd: number;
  takerFeeBps?: number;
}

export interface SlippageEstimate {
  side: TradeSide;
  requestedUsd: number;
  filledUsd: number;
  unfilledUsd: number;
  fullyFilled: boolean;
  filledBase: number;
  midPrice: number;
  bestTouchPrice: number;
  vwapPrice: number;
  slippageVsMidPct: number;
  slippageVsTouchPct: number;
  slippageVsMidBps: number;
  takerFeeBps: number;
  estimatedFeeUsd: number;
  effectivePriceWithFee: number;
  levelsConsumed: number;
}

export function normalizeLevels(
  raw: Array<[number | string, number | string]>,
  side: "bid" | "ask"
): OrderBookLevel[] {
  const levels: OrderBookLevel[] = [];
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const price = Number(row[0]);
    const amount = Number(row[1]);
    if (Number.isFinite(price) && Number.isFinite(amount) && price > 0 && amount > 0) {
      levels.push({ price, amount });
    }
  }
  levels.sort((a, b) => (side === "bid" ? b.price - a.price : a.price - b.price));
  return levels;
}

/**
 * Estimates single-exchange spot execution VWAP and market impact against mid-price
 * and best touch price by walking order book depth level by level.
 */
export function estimateOrderBookSlippage(
  book: OrderBookInput,
  options: SlippageEstimateOptions
): SlippageEstimate {
  const { side, quoteAmountUsd, takerFeeBps = 0 } = options;
  if (!Number.isFinite(quoteAmountUsd) || quoteAmountUsd <= 0) {
    throw new Error("quoteAmountUsd must be a positive finite number.");
  }
  if (!Number.isFinite(takerFeeBps) || takerFeeBps < 0 || takerFeeBps > 500) {
    throw new Error("takerFeeBps must be between 0 and 500 bps.");
  }

  const bids = [...book.bids]
    .filter((l) => Number.isFinite(l.price) && Number.isFinite(l.amount) && l.price > 0 && l.amount > 0)
    .sort((a, b) => b.price - a.price);
  const asks = [...book.asks]
    .filter((l) => Number.isFinite(l.price) && Number.isFinite(l.amount) && l.price > 0 && l.amount > 0)
    .sort((a, b) => a.price - b.price);

  if (bids.length === 0 || asks.length === 0) {
    throw new Error("Order book requires at least one bid and one ask level.");
  }

  const bestBid = bids[0].price;
  const bestAsk = asks[0].price;
  if (bestAsk < bestBid) {
    throw new Error("Crossed order book detected.");
  }

  const midPrice = (bestBid + bestAsk) / 2;
  const targetLevels = side === "buy" ? asks : bids;
  const bestTouchPrice = targetLevels[0].price;

  let remainingUsd = quoteAmountUsd;
  let filledUsd = 0;
  let filledBase = 0;
  let levelsConsumed = 0;

  for (const level of targetLevels) {
    if (remainingUsd <= 1e-12) break;
    const levelUsd = level.price * level.amount;
    const takeUsd = Math.min(remainingUsd, levelUsd);
    const takeBase = takeUsd / level.price;

    filledUsd += takeUsd;
    filledBase += takeBase;
    remainingUsd -= takeUsd;
    levelsConsumed += 1;
  }

  if (filledUsd <= 0 || filledBase <= 0) {
    throw new Error("No executable liquidity on selected side.");
  }

  const vwapPrice = filledUsd / filledBase;
  const slippageVsMidPct =
    side === "buy"
      ? ((vwapPrice - midPrice) / midPrice) * 100
      : ((midPrice - vwapPrice) / midPrice) * 100;
  const slippageVsTouchPct =
    side === "buy"
      ? ((vwapPrice - bestTouchPrice) / bestTouchPrice) * 100
      : ((bestTouchPrice - vwapPrice) / bestTouchPrice) * 100;

  const feeRate = takerFeeBps / 10_000;
  const estimatedFeeUsd = filledUsd * feeRate;
  const effectivePriceWithFee =
    side === "buy" ? vwapPrice * (1 + feeRate) : vwapPrice * (1 - feeRate);

  return {
    side,
    requestedUsd: quoteAmountUsd,
    filledUsd,
    unfilledUsd: Math.max(0, quoteAmountUsd - filledUsd),
    fullyFilled: remainingUsd <= 1e-8,
    filledBase,
    midPrice,
    bestTouchPrice,
    vwapPrice,
    slippageVsMidPct,
    slippageVsTouchPct,
    slippageVsMidBps: slippageVsMidPct * 100,
    takerFeeBps,
    estimatedFeeUsd,
    effectivePriceWithFee,
    levelsConsumed,
  };
}

export async function fetchPublicBook(
  exchange: SupportedExchange,
  pair: string
): Promise<OrderBookInput> {
  const parts = pair.trim().toUpperCase().replace(/[_/]/g, "-").split("-").filter(Boolean);
  if (parts.length !== 2) {
    throw new Error(`Invalid pair "${pair}". Expected e.g. ETH/USDT.`);
  }
  const [base, quote] = parts;
  const displayPair = `${base}/${quote}`;

  const getJson = async <T>(url: string): Promise<T> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "application/json", "User-Agent": "@marketxmaker/slippage-calc" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} from ${exchange}`);
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  };

  switch (exchange) {
    case "mexc": {
      const d = await getJson<{ bids: [string, string][]; asks: [string, string][] }>(
        `https://api.mexc.com/api/v3/depth?symbol=${base}${quote}&limit=100`
      );
      return { exchange, pair: displayPair, bids: normalizeLevels(d.bids, "bid"), asks: normalizeLevels(d.asks, "ask") };
    }
    case "gateio": {
      const d = await getJson<{ bids: [string, string][]; asks: [string, string][] }>(
        `https://api.gateio.ws/api/v4/spot/order_book?currency_pair=${base}_${quote}&limit=100`
      );
      return { exchange, pair: displayPair, bids: normalizeLevels(d.bids, "bid"), asks: normalizeLevels(d.asks, "ask") };
    }
    case "kucoin": {
      const d = await getJson<{ data?: { bids: [string, string][]; asks: [string, string][] } }>(
        `https://api.kucoin.com/api/v1/market/orderbook/level2_100?symbol=${base}-${quote}`
      );
      return {
        exchange,
        pair: displayPair,
        bids: normalizeLevels(d.data?.bids ?? [], "bid"),
        asks: normalizeLevels(d.data?.asks ?? [], "ask"),
      };
    }
    case "bitget": {
      const d = await getJson<{ data?: { bids: [string, string][]; asks: [string, string][] } }>(
        `https://api.bitget.com/api/v2/spot/market/orderbook?symbol=${base}${quote}&type=step0&limit=100`
      );
      return {
        exchange,
        pair: displayPair,
        bids: normalizeLevels(d.data?.bids ?? [], "bid"),
        asks: normalizeLevels(d.data?.asks ?? [], "ask"),
      };
    }
    case "bybit": {
      const d = await getJson<{ result?: { b: [string, string][]; a: [string, string][] } }>(
        `https://api.bybit.com/v5/market/orderbook?category=spot&symbol=${base}${quote}&limit=100`
      );
      return {
        exchange,
        pair: displayPair,
        bids: normalizeLevels(d.result?.b ?? [], "bid"),
        asks: normalizeLevels(d.result?.a ?? [], "ask"),
      };
    }
  }
}
