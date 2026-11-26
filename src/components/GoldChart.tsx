import { useEffect, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
} from 'lightweight-charts';
import type { Candle, ChartEventMarker, Sp2lSignal } from '../shared/types';
import { formatUsd } from '../utils/format';

interface GoldChartProps {
  candles: Candle[];
  emaSeries: Array<{ time: number; value: number }>;
  markers: ChartEventMarker[];
  signals: Sp2lSignal[];
  selectedSignal: Sp2lSignal | null;
  emaPeriod: number;
  showAllMarkers: boolean;
  onToggleShowAllMarkers: () => void;
  onSelectSignal: (signalId: string) => void;
}

interface HoverReadout {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  ema: number | null;
}

export function GoldChart({
  candles,
  emaSeries,
  markers,
  signals,
  selectedSignal,
  emaPeriod,
  showAllMarkers,
  onToggleShowAllMarkers,
  onSelectSignal,
}: GoldChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const emaSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const markersPluginRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const signalsByTimeRef = useRef<Map<number, Sp2lSignal>>(new Map());
  const onSelectSignalRef = useRef(onSelectSignal);
  onSelectSignalRef.current = onSelectSignal;
  const hasFitInitiallyRef = useRef(false);
  const [showAllEntryLines, setShowAllEntryLines] = useState(true);

  const emaLookupRef = useRef<Map<number, number>>(new Map());
  const candleLookupRef = useRef<Map<number, Candle>>(new Map());
  const [hover, setHover] = useState<HoverReadout | null>(null);

  // Initialize TradingView lightweight-charts v5 once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: '#0E1420' },
        textColor: '#94A3B8',
        fontFamily: 'JetBrains Mono, ui-monospace, monospace',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#172033' },
        horzLines: { color: '#172033' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: '#475569',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#1E293B',
        },
        horzLine: {
          color: '#475569',
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: '#1E293B',
        },
      },
      rightPriceScale: {
        borderColor: '#1E293B',
        scaleMargins: { top: 0.1, bottom: 0.12 },
      },
      timeScale: {
        borderColor: '#1E293B',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8,
        barSpacing: 9,
      },
      width: el.clientWidth,
      height: el.clientHeight,
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#16A34A',
      downColor: '#DC2626',
      borderUpColor: '#22C55E',
      borderDownColor: '#EF4444',
      wickUpColor: '#22C55E',
      wickDownColor: '#EF4444',
    });

    const emaLine = chart.addSeries(LineSeries, {
      color: '#D4A843',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: true,
      crosshairMarkerVisible: true,
      crosshairMarkerRadius: 3,
    });

    const markersPlugin = createSeriesMarkers(candleSeries, []);

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== 'number') {
        setHover(null);
        return;
      }
      const c = candleLookupRef.current.get(param.time);
      if (!c) {
        setHover(null);
        return;
      }
      setHover({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        ema: emaLookupRef.current.get(c.time) ?? null,
      });
    });

    chart.subscribeClick((param) => {
      if (!param.time || typeof param.time !== 'number') return;
      const direct = signalsByTimeRef.current.get(param.time);
      if (direct) {
        onSelectSignalRef.current(direct.id);
        return;
      }
      // Also allow clicking within 1 candle of a signal
      for (const [sigTime, sig] of signalsByTimeRef.current.entries()) {
        if (Math.abs(sigTime - param.time) <= 300) {
          onSelectSignalRef.current(sig.id);
          break;
        }
      }
    });

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    emaSeriesRef.current = emaLine;
    markersPluginRef.current = markersPlugin;

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect && rect.width > 0 && rect.height > 0) {
        chart.applyOptions({
          width: Math.floor(rect.width),
          height: Math.floor(rect.height),
        });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      emaSeriesRef.current = null;
      markersPluginRef.current = null;
      priceLinesRef.current = [];
      hasFitInitiallyRef.current = false;
    };
  }, []);

  // Update candle + EMA data
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const emaLine = emaSeriesRef.current;
    const chart = chartRef.current;
    if (!candleSeries || !emaLine || !chart || candles.length === 0) return;

    const cMap = new Map<number, Candle>();
    const candleData = candles.map((c) => {
      cMap.set(c.time, c);
      return {
        time: c.time as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      };
    });
    candleLookupRef.current = cMap;

    const eMap = new Map<number, number>();
    const emaData = emaSeries.map((pt) => {
      eMap.set(pt.time, pt.value);
      return {
        time: pt.time as Time,
        value: pt.value,
      };
    });
    emaLookupRef.current = eMap;

    candleSeries.setData(candleData);
    emaLine.setData(emaData);

    if (!hasFitInitiallyRef.current && candles.length > 0) {
      // Focus on the most recent ~95 candles so 5m price action is immediately readable
      const visibleFrom = Math.max(0, candles.length - 95);
      chart.timeScale().setVisibleLogicalRange({
        from: visibleFrom,
        to: candles.length + 6,
      });
      hasFitInitiallyRef.current = true;
    }
  }, [candles, emaSeries]);

  // Update event markers (Signals with exact entry prices, Pullbacks, Breakouts, Inside Bars)
  useEffect(() => {
    const plugin = markersPluginRef.current;
    if (!plugin) return;

    const sigMap = new Map<number, Sp2lSignal>();
    for (const s of signals) {
      sigMap.set(s.time, s);
    }
    signalsByTimeRef.current = sigMap;

    const filtered = showAllMarkers
      ? markers
      : markers.filter((m) => m.kind === 'SIGNAL' || m.kind === 'PULLBACK');

    const sorted = [...filtered].sort((a, b) => a.time - b.time);

    const chartMarkers: SeriesMarker<Time>[] = sorted.map((m) => {
      if (m.kind === 'SIGNAL') {
        const isBuy = m.direction === 'BULLISH';
        return {
          time: m.time as Time,
          position: isBuy ? 'belowBar' : 'aboveBar',
          color: isBuy ? '#22C55E' : '#EF4444',
          shape: isBuy ? 'arrowUp' : 'arrowDown',
          text: `${isBuy ? 'BUY' : 'SELL'} ${m.price.toFixed(2)}`,
        };
      }
      if (m.kind === 'PULLBACK') {
        return {
          time: m.time as Time,
          position: m.direction === 'BULLISH' ? 'belowBar' : 'aboveBar',
          color: '#D4A843',
          shape: 'circle',
          text:
            m.pullbackType === 'EXACT'
              ? 'PB دقیق'
              : m.pullbackType === 'GAP'
                ? 'PB فاصله'
                : 'PB نفوذ',
        };
      }
      if (m.kind === 'INSIDE_BAR') {
        return {
          time: m.time as Time,
          position: 'aboveBar',
          color: '#38BDF8',
          shape: 'square',
          text: 'IB',
        };
      }
      // BREAKOUT
      return {
        time: m.time as Time,
        position: m.direction === 'BULLISH' ? 'belowBar' : 'aboveBar',
        color: '#94A3B8',
        shape: 'circle',
        text: m.direction === 'BULLISH' ? 'BO↑' : 'BO↓',
      };
    });

    plugin.setMarkers(chartMarkers);
  }, [markers, signals, showAllMarkers]);

  // Draw Entry / SL / TP horizontal price lines for selected signal + Entry lines for all signals
  useEffect(() => {
    const candleSeries = candleSeriesRef.current;
    const chart = chartRef.current;
    if (!candleSeries || !chart) return;

    for (const line of priceLinesRef.current) {
      candleSeries.removePriceLine(line);
    }
    priceLinesRef.current = [];

    const lines: IPriceLine[] = [];

    // Draw subtle Entry levels for all other signals so every signal's entry point is visible on chart
    if (showAllEntryLines) {
      for (const sig of signals) {
        if (selectedSignal && sig.id === selectedSignal.id) continue;
        const isBuy = sig.direction === 'BULLISH';
        lines.push(
          candleSeries.createPriceLine({
            price: sig.entryPrice,
            color: isBuy ? 'rgba(34, 197, 94, 0.45)' : 'rgba(239, 68, 68, 0.45)',
            lineWidth: 1,
            lineStyle: LineStyle.SparseDotted,
            axisLabelVisible: true,
            title: isBuy ? `ورود خرید` : `ورود فروش`,
          })
        );
      }
    }

    if (selectedSignal) {
      lines.push(
        candleSeries.createPriceLine({
          price: selectedSignal.entryPrice,
          color: '#F8FAFC',
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title:
            selectedSignal.direction === 'BULLISH'
              ? `ورود BUY (${selectedSignal.entryPrice.toFixed(2)})`
              : `ورود SELL (${selectedSignal.entryPrice.toFixed(2)})`,
        }),
        candleSeries.createPriceLine({
          price: selectedSignal.stopLoss,
          color: '#EF4444',
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: 'SL استاپ‌لاس',
        }),
        candleSeries.createPriceLine({
          price: selectedSignal.takeProfit1,
          color: '#22C55E',
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: 'TP1 (1:1.5)',
        }),
        candleSeries.createPriceLine({
          price: selectedSignal.takeProfit2,
          color: '#16A34A',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: 'TP2 (1:2)',
        })
      );

      // Scroll gently to bring the selected signal into view if off-screen
      if (candles.length > 0 && selectedSignal.candleIndex >= 0) {
        const from = Math.max(0, selectedSignal.candleIndex - 45);
        const to = Math.min(candles.length + 6, selectedSignal.candleIndex + 25);
        chart.timeScale().setVisibleLogicalRange({ from, to });
      }
    }

    priceLinesRef.current = lines;
  }, [selectedSignal, signals, showAllEntryLines, candles.length]);

  const latestCandle = candles[candles.length - 1];
  const latestEma = emaSeries[emaSeries.length - 1]?.value ?? null;
  const activeReadout = hover ?? (latestCandle ? { ...latestCandle, ema: latestEma } : null);

  return (
    <div className="flex h-full min-h-[520px] flex-col bg-[#0E1420] border border-slate-800/90 rounded-lg overflow-hidden">
      {/* Chart Top Legend Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-800/90 bg-[#111827]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400">
          {activeReadout ? (
            <>
              <span className="num-ltr text-slate-300">
                O <strong className="text-slate-100 font-medium">{formatUsd(activeReadout.open)}</strong>
              </span>
              <span className="num-ltr text-slate-300">
                H <strong className="text-emerald-400 font-medium">{formatUsd(activeReadout.high)}</strong>
              </span>
              <span className="num-ltr text-slate-300">
                L <strong className="text-red-400 font-medium">{formatUsd(activeReadout.low)}</strong>
              </span>
              <span className="num-ltr text-slate-300">
                C <strong className="text-slate-100 font-medium">{formatUsd(activeReadout.close)}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-700">·</span>
              <span className="num-ltr text-[#E5B952]">
                EMA({emaPeriod}) {formatUsd(activeReadout.ema)}
              </span>
            </>
          ) : (
            <span>در حال بارگذاری کندل‌های واقعی طلا...</span>
          )}
        </div>

        <div className="flex items-center gap-3 text-xs">
          <button
            type="button"
            onClick={() => setShowAllEntryLines((v) => !v)}
            className="text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            {showAllEntryLines ? 'مخفی کردن خطوط ورود همه سیگنال‌ها' : 'نمایش خطوط ورود همه سیگنال‌ها'}
          </button>
          <span aria-hidden="true" className="text-slate-700">·</span>
          <button
            type="button"
            onClick={onToggleShowAllMarkers}
            className="text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            {showAllMarkers ? 'مخفی کردن نشانگرهای BO و IB' : 'نمایش همه نشانگرها (BO / IB)'}
          </button>
          <span aria-hidden="true" className="text-slate-700">·</span>
          <button
            type="button"
            onClick={() => {
              const chart = chartRef.current;
              if (chart && candles.length > 0) {
                chart.timeScale().setVisibleLogicalRange({
                  from: Math.max(0, candles.length - 95),
                  to: candles.length + 6,
                });
              }
            }}
            className="text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            بازگشت به کندل زنده
          </button>
        </div>
      </div>

      {/* TradingView Lightweight Charts Canvas (LTR container for price/time axes) */}
      <div dir="ltr" ref={containerRef} className="relative flex-1 w-full min-h-[460px]" />
    </div>
  );
}
