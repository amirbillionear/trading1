import type { Candle, MarketSymbol, Timeframe } from '../src/shared/types.ts';

export interface MarketFetchResult {
  candles: Candle[];
  sourceLabel: string;
  fallbackUsed: boolean;
}

const VALID_SYMBOLS: readonly MarketSymbol[] = ['PAXGUSDT', 'GC=F', 'XAUTUSDT', 'PAXGUSD'];
const VALID_TIMEFRAMES: readonly Timeframe[] = ['1m', '5m', '15m', '30m', '1h'];

export function isValidSymbol(value: unknown): value is MarketSymbol {
  return typeof value === 'string' && (VALID_SYMBOLS as readonly string[]).includes(value);
}

export function isValidTimeframe(value: unknown): value is Timeframe {
  return typeof value === 'string' && (VALID_TIMEFRAMES as readonly string[]).includes(value);
}

interface CacheEntry {
  fetchedAt: number;
  result: MarketFetchResult;
}

const cache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5_000;

async function fetchJsonWithTimeout(url: string, headers: Record<string, string> = {}): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        ...headers,
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchBinancePaxg(timeframe: Timeframe): Promise<Candle[]> {
  const intervalMap: Record<Timeframe, string> = {
    '1m': '1m',
    '5m': '5m',
    '15m': '15m',
    '30m': '30m',
    '1h': '1h',
  };
  const url = `https://data-api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=${intervalMap[timeframe]}&limit=320`;
  const data = (await fetchJsonWithTimeout(url)) as unknown[];
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error('Empty Binance response');
  }
  const candles: Candle[] = [];
  for (const row of data) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const time = Math.floor(Number(row[0]) / 1000);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5]);
    if ([time, open, high, low, close].every(Number.isFinite) && open > 0) {
      candles.push({ time, open, high, low, close, volume: Number.isFinite(volume) ? volume : 0 });
    }
  }
  return candles;
}

async function fetchYahooGoldFutures(timeframe: Timeframe): Promise<Candle[]> {
  const intervalMap: Record<Timeframe, { interval: string; range: string }> = {
    '1m': { interval: '1m', range: '1d' },
    '5m': { interval: '5m', range: '5d' },
    '15m': { interval: '15m', range: '5d' },
    '30m': { interval: '30m', range: '1mo' },
    '1h': { interval: '60m', range: '1mo' },
  };
  const { interval, range } = intervalMap[timeframe];
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/GC=F?interval=${interval}&range=${range}`;
  const raw = (await fetchJsonWithTimeout(url, {
    'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/125.0.0.0 Safari/537.36',
  })) as {
    chart?: {
      result?: Array<{
        timestamp?: number[];
        indicators?: {
          quote?: Array<{
            open?: Array<number | null>;
            high?: Array<number | null>;
            low?: Array<number | null>;
            close?: Array<number | null>;
            volume?: Array<number | null>;
          }>;
        };
      }>;
    };
  };

  const entry = raw?.chart?.result?.[0];
  const timestamps = entry?.timestamp ?? [];
  const quote = entry?.indicators?.quote?.[0];
  if (!quote || timestamps.length === 0) {
    throw new Error('Empty Yahoo Finance GC=F response');
  }

  const candles: Candle[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const time = timestamps[i];
    const open = quote.open?.[i];
    const high = quote.high?.[i];
    const low = quote.low?.[i];
    const close = quote.close?.[i];
    const volume = quote.volume?.[i] ?? 0;
    if (
      typeof time === 'number' &&
      typeof open === 'number' &&
      typeof high === 'number' &&
      typeof low === 'number' &&
      typeof close === 'number' &&
      [time, open, high, low, close].every(Number.isFinite) &&
      open > 0
    ) {
      candles.push({
        time,
        open,
        high,
        low,
        close,
        volume: typeof volume === 'number' && Number.isFinite(volume) ? volume : 0,
      });
    }
  }
  // Keep latest 320 candles for crisp chart & fast state-machine scan
  return candles.slice(-320);
}

async function fetchOkxXaut(timeframe: Timeframe): Promise<Candle[]> {
  const barMap: Record<Timeframe, string> = {
    '1m': '1m',
    '5m': '5m',
    '15m': '15m',
    '30m': '30m',
    '1h': '1H',
  };
  const url = `https://www.okx.com/api/v5/market/candles?instId=XAUT-USDT&bar=${barMap[timeframe]}&limit=300`;
  const raw = (await fetchJsonWithTimeout(url)) as { data?: unknown[] };
  const rows = raw?.data;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('Empty OKX XAUT-USDT response');
  }
  const candles: Candle[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const time = Math.floor(Number(row[0]) / 1000);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5]);
    if ([time, open, high, low, close].every(Number.isFinite) && open > 0) {
      candles.push({ time, open, high, low, close, volume: Number.isFinite(volume) ? volume : 0 });
    }
  }
  candles.sort((a, b) => a.time - b.time);
  return candles;
}

async function fetchKrakenPaxgUsd(timeframe: Timeframe): Promise<Candle[]> {
  const intervalMap: Record<Timeframe, number> = {
    '1m': 1,
    '5m': 5,
    '15m': 15,
    '30m': 30,
    '1h': 60,
  };
  const url = `https://api.kraken.com/0/public/OHLC?pair=PAXGUSD&interval=${intervalMap[timeframe]}`;
  const raw = (await fetchJsonWithTimeout(url)) as {
    result?: Record<string, unknown>;
  };
  const resultObj = raw?.result;
  if (!resultObj || typeof resultObj !== 'object') {
    throw new Error('Empty Kraken response');
  }
  const pairKey = Object.keys(resultObj).find((k) => k !== 'last');
  const rows = pairKey ? resultObj[pairKey] : null;
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('No OHLC rows in Kraken response');
  }
  const candles: Candle[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 7) continue;
    const time = Number(row[0]);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[6]);
    if ([time, open, high, low, close].every(Number.isFinite) && open > 0) {
      candles.push({ time, open, high, low, close, volume: Number.isFinite(volume) ? volume : 0 });
    }
  }
  return candles.slice(-320);
}

function deduplicateAndSort(candles: Candle[]): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const c of candles) {
    byTime.set(c.time, c);
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

export async function fetchGoldCandles(
  symbol: MarketSymbol,
  timeframe: Timeframe,
  forceRefresh = false
): Promise<MarketFetchResult> {
  const cacheKey = `${symbol}:${timeframe}`;
  const cached = cache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.result;
  }

  const fetchers: Array<{
    key: MarketSymbol;
    label: string;
    run: () => Promise<Candle[]>;
  }> = [
    { key: 'PAXGUSDT', label: 'Binance Spot (PAXG/USDT)', run: () => fetchBinancePaxg(timeframe) },
    { key: 'GC=F', label: 'COMEX Futures (GC=F)', run: () => fetchYahooGoldFutures(timeframe) },
    { key: 'XAUTUSDT', label: 'OKX Spot (XAUT/USDT)', run: () => fetchOkxXaut(timeframe) },
    { key: 'PAXGUSD', label: 'Kraken Spot (PAXG/USD)', run: () => fetchKrakenPaxgUsd(timeframe) },
  ];

  // Put user-selected symbol first, then fall back to remaining live gold feeds
  const ordered = [
    ...fetchers.filter((f) => f.key === symbol),
    ...fetchers.filter((f) => f.key !== symbol),
  ];

  let lastError: unknown = null;
  for (let i = 0; i < ordered.length; i++) {
    const provider = ordered[i];
    try {
      const rawCandles = await provider.run();
      const candles = deduplicateAndSort(rawCandles);
      if (candles.length >= 25) {
        const result: MarketFetchResult = {
          candles,
          sourceLabel: provider.label,
          fallbackUsed: i > 0,
        };
        cache.set(cacheKey, { fetchedAt: Date.now(), result });
        return result;
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw new Error(
    `عدم دسترسی موقت به فید زنده طلا: ${lastError instanceof Error ? lastError.message : 'خطای شبکه'}`
  );
}
