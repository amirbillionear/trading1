export type MarketSymbol = 'PAXGUSDT' | 'GC=F' | 'XAUTUSDT' | 'PAXGUSD';

export type Timeframe = '1m' | '5m' | '15m' | '30m' | '1h';

export type TrendDirection = 'BULLISH' | 'BEARISH';

export type PullbackType =
  | 'EXACT'
  | 'GAP'
  | 'PENETRATION_WICK'
  | 'PENETRATION_BODY';

export type StrategyPhase =
  | 'SEEKING_BREAKOUT'
  | 'SEPARATING'
  | 'READY_FOR_PULLBACK'
  | 'WAIT_BODY_RECOVERY'
  | 'WAIT_SP2L';

export type Sp2lTriggerMode = 'CLOSE_BREAK' | 'WICK_AND_DIRECTIONAL_CLOSE';

export interface Candle {
  /** Unix timestamp in seconds (UTC) */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface StrategyConfig {
  symbol: MarketSymbol;
  timeframe: Timeframe;
  emaPeriod: number;
  minSeparationCandles: number;
  allowExactPullback: boolean;
  allowGapPullback: boolean;
  allowPenetrationPullback: boolean;
  /** Max allowed distance of SP2L stop-loss from EMA in GAP pullback, as multiple of surrounding candle avg range */
  maxGapRangeMultiplier: number;
  /** Tolerance for exact EMA touch, as multiple of surrounding candle avg range */
  exactTouchRangeMultiplier: number;
  /** Allow Inside Bar exception on the first candle after pullback */
  allowInsideBarException: boolean;
  /** Max consecutive inside bars allowed before SP2L */
  maxInsideBars: number;
  /** Whether SP2L requires close beyond pullback high/low or wick break + directional close */
  sp2lTriggerMode: Sp2lTriggerMode;
  /** Allow re-entries in the same initial breakout trend after separation + new pullback */
  allowReentry: boolean;
  /** Send Telegram alerts only on confirmed closed candles (true) or also intrabar (false) */
  alertOnCandleClose: boolean;
}

export interface ChartEventMarker {
  id: string;
  time: number;
  candleIndex: number;
  kind: 'BREAKOUT' | 'PULLBACK' | 'INSIDE_BAR' | 'SIGNAL';
  direction: TrendDirection;
  price: number;
  label: string;
  pullbackType?: PullbackType;
}

export interface Sp2lSignal {
  id: string;
  symbol: MarketSymbol;
  timeframe: Timeframe;
  direction: TrendDirection;
  /** Unix timestamp (seconds) of the SP2L confirmation candle */
  time: number;
  candleIndex: number;
  pullbackTime: number;
  pullbackType: PullbackType;
  usedInsideBar: boolean;
  insideBarCount: number;
  /** 1 = initial entry after breakout, 2+ = re-entry in same trend */
  entryNumber: number;
  breakoutTime: number;
  breakoutPrice: number;
  separationCountBeforePullback: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit1: number;
  takeProfit2: number;
  takeProfit3: number;
  emaAtSignal: number;
  emaAtPullback: number;
  /** Distance from Stop-Loss to EMA20 in USD */
  slDistanceToEma: number;
  /** Risk in USD per oz */
  riskUsd: number;
  /** Average surrounding candle range at pullback */
  avgCandleRange: number;
  /** Whether this signal happened on the live (unclosed) candle */
  isLiveCandle: boolean;
}

export interface LiveChecklistState {
  phase: StrategyPhase;
  direction: TrendDirection | null;
  breakoutTime: number | null;
  breakoutPrice: number | null;
  separatedCount: number;
  requiredSeparation: number;
  activePullbackType: PullbackType | null;
  activePullbackTime: number | null;
  activePullbackExtreme: number | null;
  activeInsideBarCount: number;
  reentryCount: number;
  currentPrice: number;
  currentEma: number;
  distanceToEma: number;
  avgCandleRange: number;
  steps: {
    breakoutDone: boolean;
    separationDone: boolean;
    pullbackDone: boolean;
    sp2lDone: boolean;
    directionAligned: boolean;
  };
  summaryFa: string;
}

export interface AnalysisResult {
  emaSeries: Array<{ time: number; value: number }>;
  signals: Sp2lSignal[];
  markers: ChartEventMarker[];
  liveState: LiveChecklistState;
  stats: {
    totalSignals: number;
    bullishCount: number;
    bearishCount: number;
    reentryCount: number;
    insideBarCount: number;
    byPullbackType: Record<PullbackType, number>;
  };
}

export interface AlertLogEntry {
  id: string;
  sentAt: string;
  signalId: string;
  direction: TrendDirection;
  symbol: MarketSymbol;
  timeframe: Timeframe;
  entryPrice: number;
  stopLoss: number;
  pullbackType: PullbackType;
  entryNumber: number;
  status: 'SENT' | 'SKIPPED_NO_TOKEN' | 'SKIPPED_NO_CHAT' | 'FAILED';
  detail: string;
}

export interface TelegramStatus {
  tokenConfigured: boolean;
  botUsername: string | null;
  botFirstName: string | null;
  chatId: string;
  hasEnvChatId: boolean;
  lastError: string | null;
}

export interface BotRuntimeSnapshot {
  running: boolean;
  lastPollAt: string | null;
  dataSourceLabel: string;
  fallbackUsed: boolean;
  config: StrategyConfig;
  candles: Candle[];
  analysis: AnalysisResult;
  alertLogs: AlertLogEntry[];
  telegram: TelegramStatus;
}

export const DEFAULT_STRATEGY_CONFIG: StrategyConfig = {
  symbol: 'PAXGUSDT',
  timeframe: '5m',
  emaPeriod: 20,
  minSeparationCandles: 2,
  allowExactPullback: true,
  allowGapPullback: true,
  allowPenetrationPullback: true,
  maxGapRangeMultiplier: 0.75,
  exactTouchRangeMultiplier: 0.15,
  allowInsideBarException: true,
  maxInsideBars: 1,
  sp2lTriggerMode: 'CLOSE_BREAK',
  allowReentry: true,
  alertOnCandleClose: true,
};

export const SYMBOL_LABELS: Record<MarketSymbol, { nameFa: string; code: string; feedFa: string }> = {
  PAXGUSDT: {
    nameFa: 'طلای ۲۴ ساعته (PAXG/USDT)',
    code: 'PAXG/USDT',
    feedFa: 'Binance Spot — ۲۴/۷ واقعی',
  },
  'GC=F': {
    nameFa: 'آتی طلای جهانی کامکس (XAU/GC)',
    code: 'GC=F',
    feedFa: 'COMEX Gold Futures',
  },
  XAUTUSDT: {
    nameFa: 'تتر گلد ۲۴ ساعته (XAUT/USDT)',
    code: 'XAUT/USDT',
    feedFa: 'OKX Spot — ۲۴/۷ واقعی',
  },
  PAXGUSD: {
    nameFa: 'انس طلای دلاری (PAXG/USD)',
    code: 'PAXG/USD',
    feedFa: 'Kraken Spot — ۲۴/۷ واقعی',
  },
};

export const PULLBACK_LABELS: Record<PullbackType, string> = {
  EXACT: 'برخورد دقیق',
  GAP: 'با فاصله مجاز',
  PENETRATION_WICK: 'نفوذ با شدو (پین‌بار)',
  PENETRATION_BODY: 'نفوذ فول‌بادی (۱ کندل)',
};

export const PHASE_LABELS: Record<StrategyPhase, string> = {
  SEEKING_BREAKOUT: 'در انتظار بریک‌اوت از EMA 20',
  SEPARATING: 'در حال فاصله‌گیری (بدون تماس با EMA)',
  READY_FOR_PULLBACK: 'آماده دریافت پول‌بک به EMA 20',
  WAIT_BODY_RECOVERY: 'نفوذ فول‌بادی — انتظار بازگشت کندل بعدی',
  WAIT_SP2L: 'پول‌بک تایید شد — در انتظار سیگنال SP2L',
};
