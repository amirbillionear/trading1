import type {
  AnalysisResult,
  Candle,
  ChartEventMarker,
  LiveChecklistState,
  PullbackType,
  Sp2lSignal,
  StrategyConfig,
  StrategyPhase,
  TrendDirection,
} from './types.ts';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Computes standard Exponential Moving Average (EMA) over candle closes.
 * Returns null for indices before (period - 1).
 */
export function computeEma(candles: Candle[], period: number): Array<number | null> {
  const result: Array<number | null> = new Array(candles.length).fill(null);
  if (candles.length < period || period < 1) {
    return result;
  }

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += candles[i].close;
  }
  let prevEma = sum / period;
  result[period - 1] = prevEma;

  const multiplier = 2 / (period + 1);
  for (let i = period; i < candles.length; i++) {
    prevEma = (candles[i].close - prevEma) * multiplier + prevEma;
    result[i] = prevEma;
  }
  return result;
}

/**
 * Computes rolling average candle range (high - low) of surrounding candles (lookback window).
 */
function computeLocalRange(candles: Candle[], index: number, windowSize = 14): number {
  const start = Math.max(0, index - windowSize);
  let sum = 0;
  let count = 0;
  for (let i = start; i < index; i++) {
    const r = candles[i].high - candles[i].low;
    if (r > 0) {
      sum += r;
      count++;
    }
  }
  if (count === 0) {
    return Math.max(candles[index].high - candles[index].low, candles[index].close * 0.0005);
  }
  return sum / count;
}

function isStrictSeparated(c: Candle, ema: number, dir: TrendDirection): boolean {
  return dir === 'BULLISH' ? c.low > ema : c.high < ema;
}

function isInsideBar(curr: Candle, prev: Candle): boolean {
  return curr.high <= prev.high && curr.low >= prev.low;
}

function isSp2lConfirmed(
  curr: Candle,
  refCandle: Candle,
  ema: number,
  dir: TrendDirection,
  mode: StrategyConfig['sp2lTriggerMode']
): boolean {
  if (dir === 'BULLISH') {
    const bullishBody = curr.close > curr.open;
    const aboveEma = curr.close > ema;
    if (!bullishBody || !aboveEma) return false;
    if (mode === 'CLOSE_BREAK') {
      return curr.close > refCandle.high;
    }
    return curr.high > refCandle.high && curr.close > Math.max(refCandle.open, refCandle.close);
  } else {
    const bearishBody = curr.close < curr.open;
    const belowEma = curr.close < ema;
    if (!bearishBody || !belowEma) return false;
    if (mode === 'CLOSE_BREAK') {
      return curr.close < refCandle.low;
    }
    return curr.low < refCandle.low && curr.close < Math.min(refCandle.open, refCandle.close);
  }
}

/**
 * Runs the complete EMA 20 + 3-Type Pullback + Inside Bar Exception + SP2L + Re-entry state machine
 * across the provided chronological candles.
 */
export function analyzeEmaSp2l(candles: Candle[], config: StrategyConfig): AnalysisResult {
  const emaValues = computeEma(candles, config.emaPeriod);
  const emaSeries: Array<{ time: number; value: number }> = [];
  for (let i = 0; i < candles.length; i++) {
    const v = emaValues[i];
    if (v !== null) {
      emaSeries.push({ time: candles[i].time, value: round2(v) });
    }
  }

  const signals: Sp2lSignal[] = [];
  const markers: ChartEventMarker[] = [];

  let phase: StrategyPhase = 'SEEKING_BREAKOUT';
  let direction: TrendDirection | null = null;
  let breakoutTime: number | null = null;
  let breakoutPrice: number | null = null;
  let separatedCount = 0;
  let impulseExtreme = 0;
  let reentryCount = 0;
  let oppositeCloseStreak = 0;

  // Pullback / SP2L tracking
  let activePullbackType: PullbackType | null = null;
  let activePullbackTime: number | null = null;
  let activePullbackEma = 0;
  let activePullbackRange = 0;
  let activePullbackRefCandle: Candle | null = null;
  let activePullbackStopExtreme = 0;
  let separationAtPullback = 0;
  let insideBarCount = 0;
  let bodyPenCandle: Candle | null = null;
  let lastSignalIndex = -1;

  const startNewTrend = (dir: TrendDirection, c: Candle, idx: number, ema: number) => {
    direction = dir;
    phase = 'SEPARATING';
    breakoutTime = c.time;
    breakoutPrice = round2(c.close);
    separatedCount = 0;
    impulseExtreme = dir === 'BULLISH' ? c.high : c.low;
    reentryCount = 0;
    oppositeCloseStreak = 0;
    activePullbackType = null;
    activePullbackTime = null;
    activePullbackRefCandle = null;
    activePullbackStopExtreme = 0;
    insideBarCount = 0;
    bodyPenCandle = null;

    markers.push({
      id: `bo-${c.time}-${dir}`,
      time: c.time,
      candleIndex: idx,
      kind: 'BREAKOUT',
      direction: dir,
      price: round2(ema),
      label: dir === 'BULLISH' ? 'بریک صعودی' : 'بریک نزولی',
    });
  };

  const resetToSeparating = (c: Candle, ema: number) => {
    activePullbackType = null;
    activePullbackTime = null;
    activePullbackRefCandle = null;
    activePullbackStopExtreme = 0;
    insideBarCount = 0;
    bodyPenCandle = null;
    if (direction && isStrictSeparated(c, ema, direction)) {
      separatedCount = 1;
      impulseExtreme = direction === 'BULLISH' ? c.high : c.low;
      phase = separatedCount >= config.minSeparationCandles ? 'READY_FOR_PULLBACK' : 'SEPARATING';
    } else {
      separatedCount = 0;
      phase = 'SEPARATING';
    }
  };

  for (let i = config.emaPeriod; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    const ema = emaValues[i];
    const prevEma = emaValues[i - 1];
    if (ema === null || prevEma === null) continue;

    const localRange = computeLocalRange(candles, i, 14);
    const exactTol = localRange * config.exactTouchRangeMultiplier;
    const pinCloseTol = localRange * 0.1;
    const maxGapDist = localRange * config.maxGapRangeMultiplier;

    // 1) Initial Breakout Detection
    if (phase === 'SEEKING_BREAKOUT' || direction === null) {
      if (prev.close <= prevEma && c.close > ema) {
        startNewTrend('BULLISH', c, i, ema);
      } else if (prev.close >= prevEma && c.close < ema) {
        startNewTrend('BEARISH', c, i, ema);
      }
      continue;
    }

    const dir: TrendDirection = direction;
    const closedOnOppositeSide =
      dir === 'BULLISH' ? c.close < ema - pinCloseTol : c.close > ema + pinCloseTol;
    const closedOnTrendOrOnEma = !closedOnOppositeSide;

    if (closedOnOppositeSide) {
      oppositeCloseStreak++;
    } else {
      oppositeCloseStreak = 0;
    }

    // 2) If we were waiting for the next candle to recover after 1 full-body penetration
    if (phase === 'WAIT_BODY_RECOVERY') {
      if (closedOnTrendOrOnEma && bodyPenCandle) {
        // Recovery succeeded! Only 1 candle closed behind EMA and next closed back inside/on EMA.
        activePullbackType = 'PENETRATION_BODY';
        activePullbackTime = c.time;
        activePullbackEma = ema;
        activePullbackRange = localRange;
        activePullbackRefCandle = c;
        activePullbackStopExtreme =
          dir === 'BULLISH'
            ? Math.min(bodyPenCandle.low, c.low)
            : Math.max(bodyPenCandle.high, c.high);
        insideBarCount = 0;
        bodyPenCandle = null;
        phase = 'WAIT_SP2L';

        markers.push({
          id: `pb-body-${c.time}`,
          time: c.time,
          candleIndex: i,
          kind: 'PULLBACK',
          direction: dir,
          price: round2(activePullbackStopExtreme),
          label: 'پول‌بک نفوذ بدنه',
          pullbackType: 'PENETRATION_BODY',
        });
        continue;
      } else {
        // Second consecutive close behind EMA -> trend broken, flip direction!
        startNewTrend(dir === 'BULLISH' ? 'BEARISH' : 'BULLISH', c, i, ema);
        continue;
      }
    }

    // Global trend invalidation: 2 consecutive full closes on opposite side of EMA
    if (oppositeCloseStreak >= 2) {
      startNewTrend(dir === 'BULLISH' ? 'BEARISH' : 'BULLISH', c, i, ema);
      continue;
    }

    // 3) Waiting for SP2L signal candle after a valid pullback
    if (phase === 'WAIT_SP2L' && activePullbackRefCandle && activePullbackType) {
      const confirmed = isSp2lConfirmed(
        c,
        activePullbackRefCandle,
        ema,
        dir,
        config.sp2lTriggerMode
      );

      if (confirmed) {
        reentryCount++;
        const entryPrice = round2(c.close);
        const rawStop =
          dir === 'BULLISH'
            ? Math.min(activePullbackStopExtreme, c.low)
            : Math.max(activePullbackStopExtreme, c.high);
        const stopLoss = round2(rawStop);
        const riskUsd = Math.max(round2(Math.abs(entryPrice - stopLoss)), 0.1);

        const tp1 = round2(dir === 'BULLISH' ? entryPrice + riskUsd * 1.5 : entryPrice - riskUsd * 1.5);
        const tp2 = round2(dir === 'BULLISH' ? entryPrice + riskUsd * 2.0 : entryPrice - riskUsd * 2.0);
        const tp3 = round2(dir === 'BULLISH' ? entryPrice + riskUsd * 3.0 : entryPrice - riskUsd * 3.0);

        const slDistanceToEma = round2(Math.abs(stopLoss - activePullbackEma));
        const isLiveCandle = i === candles.length - 1;

        const signal: Sp2lSignal = {
          id: `${config.symbol}-${config.timeframe}-${c.time}-${dir}`,
          symbol: config.symbol,
          timeframe: config.timeframe,
          direction: dir,
          time: c.time,
          candleIndex: i,
          pullbackTime: activePullbackTime ?? c.time,
          pullbackType: activePullbackType,
          usedInsideBar: insideBarCount > 0,
          insideBarCount,
          entryNumber: reentryCount,
          breakoutTime: breakoutTime ?? c.time,
          breakoutPrice: breakoutPrice ?? entryPrice,
          separationCountBeforePullback: separationAtPullback,
          entryPrice,
          stopLoss,
          takeProfit1: tp1,
          takeProfit2: tp2,
          takeProfit3: tp3,
          emaAtSignal: round2(ema),
          emaAtPullback: round2(activePullbackEma),
          slDistanceToEma,
          riskUsd,
          avgCandleRange: round2(activePullbackRange),
          isLiveCandle,
        };

        signals.push(signal);
        lastSignalIndex = i;

        markers.push({
          id: `sig-${c.time}-${dir}`,
          time: c.time,
          candleIndex: i,
          kind: 'SIGNAL',
          direction: dir,
          price: entryPrice,
          label:
            dir === 'BULLISH'
              ? reentryCount > 1
                ? `خرید SP2L (#${reentryCount})`
                : 'خرید SP2L'
              : reentryCount > 1
                ? `فروش SP2L (#${reentryCount})`
                : 'فروش SP2L',
          pullbackType: activePullbackType,
        });

        // After SP2L: if re-entry is allowed, go back to SEPARATING to require >=2 fresh non-touching candles before next pullback
        if (config.allowReentry) {
          activePullbackType = null;
          activePullbackTime = null;
          activePullbackRefCandle = null;
          activePullbackStopExtreme = 0;
          insideBarCount = 0;
          separatedCount = 0;
          impulseExtreme = dir === 'BULLISH' ? c.high : c.low;
          phase = 'SEPARATING';
        } else {
          phase = 'SEEKING_BREAKOUT';
          direction = null;
        }
        continue;
      }

      // Not SP2L yet -> Check Inside Bar Exception!
      if (
        config.allowInsideBarException &&
        insideBarCount < config.maxInsideBars &&
        isInsideBar(c, prev) &&
        closedOnTrendOrOnEma
      ) {
        insideBarCount++;
        // Update cluster extreme and allow breaking either inside bar or pullback candle
        activePullbackStopExtreme =
          dir === 'BULLISH'
            ? Math.min(activePullbackStopExtreme, c.low)
            : Math.max(activePullbackStopExtreme, c.high);
        // Keep mother/pullback candle high/low OR tighten to inside bar? Using inside bar makes SP2L break exact on next candle
        activePullbackRefCandle = c;

        markers.push({
          id: `ib-${c.time}`,
          time: c.time,
          candleIndex: i,
          kind: 'INSIDE_BAR',
          direction: dir,
          price: round2(c.close),
          label: 'اینساید بار',
        });
        continue;
      }

      // Neither SP2L nor Inside Bar: pullback setup expired without SP2L.
      // Per rule: if price separates again (>=2 candles) and pulls back again, we can re-enter!
      if (closedOnOppositeSide && config.allowPenetrationPullback) {
        bodyPenCandle = c;
        phase = 'WAIT_BODY_RECOVERY';
      } else {
        resetToSeparating(c, ema);
      }
      continue;
    }

    // 4) Separation Phase: Need at least minSeparationCandles strictly non-touching candles
    if (phase === 'SEPARATING') {
      if (isStrictSeparated(c, ema, dir)) {
        separatedCount++;
        impulseExtreme =
          dir === 'BULLISH'
            ? Math.max(impulseExtreme, c.high)
            : Math.min(impulseExtreme, c.low);
        if (separatedCount >= config.minSeparationCandles) {
          phase = 'READY_FOR_PULLBACK';
        }
      } else {
        // Touched EMA before achieving minimum separation
        separatedCount = 0;
        impulseExtreme = dir === 'BULLISH' ? c.high : c.low;
      }
      continue;
    }

    // 5) Ready for Pullback Phase: Evaluate all 3 pullback types
    if (phase === 'READY_FOR_PULLBACK') {
      if (isStrictSeparated(c, ema, dir)) {
        // Price has NOT touched EMA. Check if it's a valid GAP pullback ("با فاصله")
        const distToEma = dir === 'BULLISH' ? c.low - ema : ema - c.high;
        const movingTowardEma =
          dir === 'BULLISH'
            ? c.low < prev.low && c.low < impulseExtreme
            : c.high > prev.high && c.high > impulseExtreme;

        if (
          config.allowGapPullback &&
          movingTowardEma &&
          distToEma > exactTol &&
          distToEma <= maxGapDist
        ) {
          activePullbackType = 'GAP';
          activePullbackTime = c.time;
          activePullbackEma = ema;
          activePullbackRange = localRange;
          activePullbackRefCandle = c;
          activePullbackStopExtreme = dir === 'BULLISH' ? c.low : c.high;
          separationAtPullback = separatedCount;
          insideBarCount = 0;
          phase = 'WAIT_SP2L';

          markers.push({
            id: `pb-gap-${c.time}`,
            time: c.time,
            candleIndex: i,
            kind: 'PULLBACK',
            direction: dir,
            price: round2(activePullbackStopExtreme),
            label: 'پول‌بک بافاصله',
            pullbackType: 'GAP',
          });
        } else {
          // Still extending in trend direction without touching EMA
          separatedCount++;
          impulseExtreme =
            dir === 'BULLISH'
              ? Math.max(impulseExtreme, c.high)
              : Math.min(impulseExtreme, c.low);
        }
        continue;
      }

      // Candle interacted with EMA20! Classify Exact vs Wick Penetration vs Full-Body Penetration
      const extremeDist = dir === 'BULLISH' ? c.low - ema : ema - c.high;

      // Type 2: Exact Touch ("دقیق")
      if (closedOnTrendOrOnEma && Math.abs(extremeDist) <= exactTol) {
        if (config.allowExactPullback) {
          activePullbackType = 'EXACT';
          activePullbackTime = c.time;
          activePullbackEma = ema;
          activePullbackRange = localRange;
          activePullbackRefCandle = c;
          activePullbackStopExtreme = dir === 'BULLISH' ? c.low : c.high;
          separationAtPullback = separatedCount;
          insideBarCount = 0;
          phase = 'WAIT_SP2L';

          markers.push({
            id: `pb-exact-${c.time}`,
            time: c.time,
            candleIndex: i,
            kind: 'PULLBACK',
            direction: dir,
            price: round2(activePullbackStopExtreme),
            label: 'پول‌بک دقیق',
            pullbackType: 'EXACT',
          });
        } else {
          resetToSeparating(c, ema);
        }
        continue;
      }

      // Type 3a: Shadow / Pin Bar Penetration ("نفوذ با شدو / پین‌بار")
      if (closedOnTrendOrOnEma && extremeDist < -exactTol) {
        if (config.allowPenetrationPullback) {
          activePullbackType = 'PENETRATION_WICK';
          activePullbackTime = c.time;
          activePullbackEma = ema;
          activePullbackRange = localRange;
          activePullbackRefCandle = c;
          activePullbackStopExtreme = dir === 'BULLISH' ? c.low : c.high;
          separationAtPullback = separatedCount;
          insideBarCount = 0;
          phase = 'WAIT_SP2L';

          markers.push({
            id: `pb-wick-${c.time}`,
            time: c.time,
            candleIndex: i,
            kind: 'PULLBACK',
            direction: dir,
            price: round2(activePullbackStopExtreme),
            label: 'پول‌بک نفوذ شدو',
            pullbackType: 'PENETRATION_WICK',
          });
        } else {
          resetToSeparating(c, ema);
        }
        continue;
      }

      // Type 3b: Full-Body Penetration ("نفوذ با فول‌بادی — نهایتا ۱ کندل پشت مووینگ")
      if (closedOnOppositeSide) {
        if (config.allowPenetrationPullback) {
          bodyPenCandle = c;
          separationAtPullback = separatedCount;
          phase = 'WAIT_BODY_RECOVERY';
        } else {
          resetToSeparating(c, ema);
        }
        continue;
      }
    }
  }

  // Build Live Checklist State from the final candle
  const lastIdx = candles.length - 1;
  const lastCandle = candles[lastIdx];
  const lastEma = lastIdx >= 0 ? (emaValues[lastIdx] ?? lastCandle.close) : 0;
  const currentPrice = lastCandle ? round2(lastCandle.close) : 0;
  const currentEma = round2(lastEma);
  const distanceToEma = round2(currentPrice - currentEma);
  const lastRange = lastIdx >= 0 ? round2(computeLocalRange(candles, lastIdx, 14)) : 0;
  const justTriggered = lastSignalIndex === lastIdx || lastSignalIndex === lastIdx - 1;

  const summaryFa = buildLiveSummaryFa(
    phase,
    direction,
    separatedCount,
    config.minSeparationCandles,
    activePullbackType,
    insideBarCount,
    justTriggered
  );

  const liveState: LiveChecklistState = {
    phase,
    direction,
    breakoutTime,
    breakoutPrice,
    separatedCount,
    requiredSeparation: config.minSeparationCandles,
    activePullbackType,
    activePullbackTime,
    activePullbackExtreme: activePullbackStopExtreme ? round2(activePullbackStopExtreme) : null,
    activeInsideBarCount: insideBarCount,
    reentryCount,
    currentPrice,
    currentEma,
    distanceToEma,
    avgCandleRange: lastRange,
    steps: {
      breakoutDone: direction !== null,
      separationDone:
        phase === 'READY_FOR_PULLBACK' ||
        phase === 'WAIT_BODY_RECOVERY' ||
        phase === 'WAIT_SP2L' ||
        justTriggered,
      pullbackDone: phase === 'WAIT_SP2L' || justTriggered,
      sp2lDone: justTriggered,
      directionAligned: direction !== null,
    },
    summaryFa,
  };

  // Compute aggregate stats
  const byPullbackType: Record<PullbackType, number> = {
    EXACT: 0,
    GAP: 0,
    PENETRATION_WICK: 0,
    PENETRATION_BODY: 0,
  };
  let bullishCount = 0;
  let bearishCount = 0;
  let totalReentries = 0;
  let totalInsideBars = 0;

  for (const s of signals) {
    if (s.direction === 'BULLISH') bullishCount++;
    else bearishCount++;
    if (s.entryNumber > 1) totalReentries++;
    if (s.usedInsideBar) totalInsideBars++;
    byPullbackType[s.pullbackType]++;
  }

  return {
    emaSeries,
    signals,
    markers,
    liveState,
    stats: {
      totalSignals: signals.length,
      bullishCount,
      bearishCount,
      reentryCount: totalReentries,
      insideBarCount: totalInsideBars,
      byPullbackType,
    },
  };
}

function buildLiveSummaryFa(
  phase: StrategyPhase,
  direction: TrendDirection | null,
  separatedCount: number,
  minSep: number,
  pullbackType: PullbackType | null,
  insideBarCount: number,
  justTriggered: boolean
): string {
  if (justTriggered && direction) {
    return direction === 'BULLISH'
      ? 'سیگنال خرید SP2L هم‌جهت با بریک‌اوت صعودی تایید شد.'
      : 'سیگنال فروش SP2L هم‌جهت با بریک‌اوت نزولی تایید شد.';
  }
  const dirText = direction === 'BULLISH' ? 'صعودی' : direction === 'BEARISH' ? 'نزولی' : '';
  switch (phase) {
    case 'SEEKING_BREAKOUT':
      return 'در حال پایش کندل‌ها برای شکست معتبر مووینگ اوریج ۲۰.';
    case 'SEPARATING':
      return `بریک‌اوت ${dirText} ثبت شد. تاکنون ${separatedCount} از ${minSep} کندل بدون تماس با EMA 20 تشکیل شده است.`;
    case 'READY_FOR_PULLBACK':
      return `شرط فاصله‌گیری (${separatedCount} کندل بدون تماس) کامل است؛ ربات منتظر پول‌بک دقیق، نفوذ یا بافاصله به EMA 20 در روند ${dirText} است.`;
    case 'WAIT_BODY_RECOVERY':
      return `یک کندل فول‌بادی پشت EMA 20 بسته شد؛ اگر کندل بعدی به سمت ${dirText} برگردد، پول‌بک نفوذ تایید می‌شود.`;
    case 'WAIT_SP2L': {
      const pbLabel =
        pullbackType === 'EXACT'
          ? 'دقیق'
          : pullbackType === 'GAP'
            ? 'بافاصله'
            : pullbackType === 'PENETRATION_BODY'
              ? 'نفوذ فول‌بادی'
              : 'نفوذ شدو';
      const ibNote = insideBarCount > 0 ? ' (اینساید بار ثبت شد)' : '';
      return `پول‌بک ${pbLabel} روی EMA 20 تشکیل شد${ibNote}. در انتظار تایید کندل SP2L در جهت ${dirText}.`;
    }
  }
}
