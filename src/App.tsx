import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pause, Play, RefreshCw } from 'lucide-react';
import { GoldChart } from './components/GoldChart';
import { SignalsView } from './components/SignalsView';
import { StrategyChecklistPanel } from './components/StrategyChecklistPanel';
import { StrategySettingsView } from './components/StrategySettingsView';
import { TelegramSettingsView } from './components/TelegramSettingsView';
import type {
  BotRuntimeSnapshot,
  MarketSymbol,
  Sp2lSignal,
  StrategyConfig,
  Timeframe,
} from './shared/types';
import { PULLBACK_LABELS, SYMBOL_LABELS } from './shared/types';
import {
  formatIsoTehranTime,
  formatSignedUsd,
  formatTehranDateTime,
  formatUsd,
} from './utils/format';

type ActiveTab = 'chart' | 'signals' | 'strategy' | 'telegram';

const SYMBOLS: MarketSymbol[] = ['PAXGUSDT', 'GC=F', 'XAUTUSDT', 'PAXGUSD'];
const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1h'];

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('chart');
  const [snapshot, setSnapshot] = useState<BotRuntimeSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [togglingBot, setTogglingBot] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(null);
  const [showAllMarkers, setShowAllMarkers] = useState(true);
  const [sendingSignalId, setSendingSignalId] = useState<string | null>(null);
  const [sendFeedback, setSendFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [sendingBacktest, setSendingBacktest] = useState(false);
  const [backtestFeedback, setBacktestFeedback] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  const fetchState = useCallback(async (forceRefresh = false) => {
    try {
      if (forceRefresh) setRefreshing(true);
      const url = forceRefresh ? '/api/bot/state?refresh=1' : '/api/bot/state';
      const res = await fetch(url);
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `خطای سرور (${res.status})`);
      }
      const data = (await res.json()) as BotRuntimeSnapshot;
      setSnapshot(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در اتصال به سرور تحلیل طلا');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void fetchState(false);
    const interval = setInterval(() => {
      void fetchState(false);
    }, 10_000);
    return () => clearInterval(interval);
  }, [fetchState]);

  // Auto-select latest detected signal when none is selected yet
  const selectedSignal: Sp2lSignal | null = useMemo(() => {
    if (!snapshot || snapshot.analysis.signals.length === 0) return null;
    if (selectedSignalId === '__NONE__') return null;
    if (selectedSignalId) {
      const exact = snapshot.analysis.signals.find((s) => s.id === selectedSignalId);
      if (exact) return exact;
    }
    return snapshot.analysis.signals[snapshot.analysis.signals.length - 1] ?? null;
  }, [snapshot, selectedSignalId]);

  const handleToggleBot = async () => {
    if (!snapshot) return;
    setTogglingBot(true);
    try {
      const res = await fetch('/api/bot/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ running: !snapshot.running }),
      });
      if (res.ok) {
        const data = (await res.json()) as { running: boolean };
        setSnapshot((prev) => (prev ? { ...prev, running: data.running } : prev));
      }
    } finally {
      setTogglingBot(false);
    }
  };

  const handleUpdateConfig = async (nextConfig: StrategyConfig) => {
    setSavingConfig(true);
    setError(null);
    try {
      const res = await fetch('/api/bot/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nextConfig),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? 'خطا در بروزرسانی تنظیمات');
      }
      const data = (await res.json()) as BotRuntimeSnapshot;
      setSnapshot(data);
      setSelectedSignalId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات');
    } finally {
      setSavingConfig(false);
    }
  };

  const handleSendSignal = async (signalId: string) => {
    setSendingSignalId(signalId);
    setSendFeedback(null);
    try {
      const res = await fetch('/api/telegram/send-signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signalId }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        log?: { detail: string };
        alertLogs?: BotRuntimeSnapshot['alertLogs'];
        detail?: string;
      };
      if (data.alertLogs) {
        setSnapshot((prev) => (prev ? { ...prev, alertLogs: data.alertLogs! } : prev));
      }
      setSendFeedback({
        ok: Boolean(data.ok),
        text: data.log?.detail ?? data.detail ?? (data.ok ? 'ارسال شد.' : 'ارسال ناموفق بود.'),
      });
    } catch {
      setSendFeedback({ ok: false, text: 'خطا در ارتباط با سرور برای ارسال پیام تلگرام.' });
    } finally {
      setSendingSignalId(null);
    }
  };

  const handleSendBacktest = async () => {
    setSendingBacktest(true);
    setBacktestFeedback(null);
    try {
      const res = await fetch('/api/telegram/send-backtest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 20 }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        detail?: string;
        alertLogs?: BotRuntimeSnapshot['alertLogs'];
      };
      if (data.alertLogs) {
        setSnapshot((prev) => (prev ? { ...prev, alertLogs: data.alertLogs! } : prev));
      }
      setBacktestFeedback({
        ok: Boolean(data.ok),
        text: data.detail ?? (data.ok ? 'تاریخچه موقعیت‌ها به تلگرام ارسال شد.' : 'ارسال ناموفق بود.'),
      });
    } catch {
      setBacktestFeedback({ ok: false, text: 'خطا در ارتباط با سرور برای ارسال تاریخچه.' });
    } finally {
      setSendingBacktest(false);
    }
  };

  const recentSignals = useMemo(() => {
    if (!snapshot) return [];
    return [...snapshot.analysis.signals].reverse().slice(0, 8);
  }, [snapshot]);

  const latestSignal =
    snapshot && snapshot.analysis.signals.length > 0
      ? snapshot.analysis.signals[snapshot.analysis.signals.length - 1]
      : null;

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      {/* Top Bar Contract: Exactly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-[#0B0F17]/95 backdrop-blur border-b border-slate-800/90">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          {/* Zone 1: Single wordmark element */}
          <a
            href="#chart"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('chart');
            }}
            className="text-base font-bold tracking-tight text-[#E5B952] whitespace-nowrap shrink-0"
          >
            طلایاب SP2L
          </a>

          {/* Zone 2: 4 clean single-line text nav links */}
          <nav className="flex items-center gap-6 overflow-x-auto text-xs sm:text-sm font-medium">
            {(
              [
                ['chart', 'چارت زنده'],
                ['signals', 'سیگنال‌ها'],
                ['strategy', 'تنظیمات استراتژی'],
                ['telegram', 'اتصال تلگرام'],
              ] as Array<[ActiveTab, string]>
            ).map(([tab, label]) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  activeTab === tab
                    ? 'text-slate-100 border-[#D4A843]'
                    : 'text-slate-400 border-transparent hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action button */}
          <div className="shrink-0">
            <button
              type="button"
              disabled={!snapshot || togglingBot}
              onClick={handleToggleBot}
              className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
                snapshot?.running
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'bg-[#D4A843] text-[#0B0F17] hover:bg-[#E5B952]'
              }`}
            >
              {snapshot?.running ? (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>توقف پایش ربات</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>شروع پایش ربات</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        {error && (
          <div className="flex items-center justify-between gap-4 px-4 py-3 rounded-md bg-red-500/10 border border-red-500/30 text-xs text-red-300">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void fetchState(true)}
              className="underline hover:text-red-200 whitespace-nowrap"
            >
              تلاش مجدد
            </button>
          </div>
        )}

        {loading && !snapshot ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 xl:col-span-9 h-[540px] rounded-lg bg-[#111827] border border-slate-800 animate-pulse" />
            <div className="lg:col-span-4 xl:col-span-3 h-[540px] rounded-lg bg-[#111827] border border-slate-800 animate-pulse" />
          </div>
        ) : snapshot ? (
          <>
            {/* Workspace Control & Live Market Ribbon */}
            <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 bg-[#111827] border border-slate-800/90 rounded-lg">
              <div className="flex flex-wrap items-center gap-4">
                {/* Market Symbol Selector */}
                <label className="flex items-center gap-2 text-xs text-slate-400">
                  <span className="whitespace-nowrap">نماد طلا:</span>
                  <select
                    value={snapshot.config.symbol}
                    disabled={savingConfig}
                    onChange={(e) =>
                      void handleUpdateConfig({
                        ...snapshot.config,
                        symbol: e.target.value as MarketSymbol,
                      })
                    }
                    className="bg-[#0B0F17] border border-slate-700 rounded-md px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-[#D4A843]"
                  >
                    {SYMBOLS.map((sym) => (
                      <option key={sym} value={sym}>
                        {SYMBOL_LABELS[sym].nameFa}
                      </option>
                    ))}
                  </select>
                </label>

                {/* Timeframe Segmented Control */}
                <div className="flex items-center gap-1 p-0.5 bg-[#0B0F17] border border-slate-800 rounded-md">
                  {TIMEFRAMES.map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      disabled={savingConfig}
                      onClick={() =>
                        void handleUpdateConfig({ ...snapshot.config, timeframe: tf })
                      }
                      className={`px-2.5 py-1 text-xs num-ltr font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                        snapshot.config.timeframe === tf
                          ? 'bg-[#D4A843] text-[#0B0F17]'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>

                {/* Live Price + EMA Readout */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  <span className="num-ltr text-base font-semibold text-slate-50">
                    {formatUsd(snapshot.analysis.liveState.currentPrice)}
                  </span>
                  <span aria-hidden="true" className="text-slate-700">·</span>
                  <span className="text-slate-400">
                    EMA {snapshot.config.emaPeriod}:{' '}
                    <span className="num-ltr text-[#E5B952] font-medium">
                      {formatUsd(snapshot.analysis.liveState.currentEma)}
                    </span>
                  </span>
                  <span aria-hidden="true" className="text-slate-700">·</span>
                  <span className="text-slate-400">
                    اختلاف:{' '}
                    <span
                      className={`num-ltr font-medium ${
                        snapshot.analysis.liveState.distanceToEma >= 0
                          ? 'text-emerald-400'
                          : 'text-red-400'
                      }`}
                    >
                      {formatSignedUsd(snapshot.analysis.liveState.distanceToEma)}
                    </span>
                  </span>
                </div>
              </div>

              {/* Quiet Unboxed Telemetry & Refresh */}
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                <span>
                  پایش ربات:{' '}
                  <strong className={snapshot.running ? 'text-emerald-400 font-medium' : 'text-slate-400 font-medium'}>
                    {snapshot.running ? 'فعال' : 'متوقف'}
                  </strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  تلگرام:{' '}
                  <button
                    type="button"
                    onClick={() => setActiveTab('telegram')}
                    className={`underline-offset-2 hover:underline ${
                      snapshot.telegram.tokenConfigured && snapshot.telegram.chatId
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }`}
                  >
                    {snapshot.telegram.tokenConfigured && snapshot.telegram.chatId
                      ? 'متصل'
                      : 'نیاز به تنظیم'}
                  </button>
                </span>
                <span aria-hidden="true">·</span>
                <span>بروزرسانی: {formatIsoTehranTime(snapshot.lastPollAt)}</span>
                <button
                  type="button"
                  disabled={refreshing}
                  onClick={() => void fetchState(true)}
                  aria-label="بروزرسانی چارت"
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-[#E5B952] disabled:opacity-50 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {/* Active View Content */}
            {activeTab === 'chart' && (
              <div className="space-y-5">
                {/* 2-Column Split: Focal Gold Chart + Live Strategy Checklist */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                  <div className="lg:col-span-8 xl:col-span-9">
                    <GoldChart
                      candles={snapshot.candles}
                      emaSeries={snapshot.analysis.emaSeries}
                      markers={snapshot.analysis.markers}
                      signals={snapshot.analysis.signals}
                      selectedSignal={selectedSignal}
                      emaPeriod={snapshot.config.emaPeriod}
                      showAllMarkers={showAllMarkers}
                      onToggleShowAllMarkers={() => setShowAllMarkers((v) => !v)}
                      onSelectSignal={(id) => setSelectedSignalId(id)}
                    />
                  </div>
                  <div className="lg:col-span-4 xl:col-span-3">
                    <StrategyChecklistPanel
                      liveState={snapshot.analysis.liveState}
                      emaPeriod={snapshot.config.emaPeriod}
                      selectedSignal={selectedSignal}
                      sendingSignalId={sendingSignalId}
                      sendFeedback={sendFeedback}
                      onSendSignalToTelegram={(id) => void handleSendSignal(id)}
                      onClearSelectedSignal={() => setSelectedSignalId('__NONE__')}
                    />
                  </div>
                </div>

                {/* Recent SP2L Signals Quick Table */}
                <section className="bg-[#111827] border border-slate-800/90 rounded-lg overflow-hidden">
                  <div className="flex items-center justify-between gap-4 px-4 py-3 border-b border-slate-800/90">
                    <div className="flex items-center gap-3">
                      <h2 className="text-sm font-semibold text-slate-100">
                        آخرین سیگنال‌های تاییدشده SP2L روی این چارت
                      </h2>
                      <span className="text-xs text-slate-400">
                        {snapshot.analysis.stats.totalSignals} سیگنال در {snapshot.candles.length} کندل اخیر ({snapshot.dataSourceLabel})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('signals')}
                      className="text-xs text-[#E5B952] hover:underline whitespace-nowrap shrink-0"
                    >
                      مشاهده همه و گزارش تلگرام
                    </button>
                  </div>

                  {recentSignals.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-400">
                      در کندل‌های بارگذاری‌شده فعلی هنوز تمام شروط SP2L همزمان رخ نداده است. می‌توانید تایم‌فریم یا حساسیت پول‌بک را در بخش تنظیمات استراتژی بررسی کنید.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-right border-collapse">
                        <thead>
                          <tr className="border-b border-slate-800/90 text-[11px] font-medium text-slate-400 bg-[#0E1420]">
                            <th className="py-2.5 px-4">زمان کندل (تهران)</th>
                            <th className="py-2.5 px-3">سیگنال</th>
                            <th className="py-2.5 px-3">نوع پول‌بک</th>
                            <th className="py-2.5 px-3">ورود</th>
                            <th className="py-2.5 px-3">حد ضرر (SL)</th>
                            <th className="py-2.5 px-3">حد سود ۲ (1:2)</th>
                            <th className="py-2.5 px-3">فاصله SL تا EMA</th>
                            <th className="py-2.5 px-4">جزئیات الگو</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/70 text-xs">
                          {recentSignals.map((sig) => {
                            const isSelected = selectedSignal?.id === sig.id;
                            return (
                              <tr
                                key={sig.id}
                                onClick={() => setSelectedSignalId(sig.id)}
                                className={`cursor-pointer transition-colors ${
                                  isSelected ? 'bg-[#D4A843]/10' : 'hover:bg-slate-800/40'
                                }`}
                              >
                                <td className="py-2.5 px-4 text-slate-300 whitespace-nowrap">
                                  {formatTehranDateTime(sig.time)}
                                </td>
                                <td className="py-2.5 px-3 whitespace-nowrap font-semibold">
                                  <span
                                    className={
                                      sig.direction === 'BULLISH'
                                        ? 'text-emerald-400'
                                        : 'text-red-400'
                                    }
                                  >
                                    {sig.direction === 'BULLISH' ? 'خرید BUY' : 'فروش SELL'}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-amber-300 whitespace-nowrap">
                                  {PULLBACK_LABELS[sig.pullbackType]}
                                </td>
                                <td className="py-2.5 px-3 num-ltr text-slate-100 whitespace-nowrap">
                                  {formatUsd(sig.entryPrice)}
                                </td>
                                <td className="py-2.5 px-3 num-ltr text-red-400 whitespace-nowrap">
                                  {formatUsd(sig.stopLoss)}
                                </td>
                                <td className="py-2.5 px-3 num-ltr text-emerald-400 whitespace-nowrap">
                                  {formatUsd(sig.takeProfit2)}
                                </td>
                                <td className="py-2.5 px-3 num-ltr text-slate-300 whitespace-nowrap">
                                  {formatUsd(sig.slDistanceToEma)}
                                </td>
                                <td className="py-2.5 px-4 text-slate-400 whitespace-nowrap">
                                  {sig.entryNumber > 1 ? `ورود مجدد #${sig.entryNumber}` : 'ورود اول'}
                                  {sig.usedInsideBar ? ' · اینساید بار' : ''}
                                  {` · ${sig.separationCountBeforePullback} کندل بدون تماس`}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            )}

            {activeTab === 'signals' && (
              <SignalsView
                analysis={snapshot.analysis}
                alertLogs={snapshot.alertLogs}
                sendingSignalId={sendingSignalId}
                sendingBacktest={sendingBacktest}
                backtestFeedback={backtestFeedback}
                onInspectSignal={(sig) => {
                  setSelectedSignalId(sig.id);
                  setActiveTab('chart');
                }}
                onSendSignalToTelegram={(id) => void handleSendSignal(id)}
                onSendBacktestToTelegram={() => void handleSendBacktest()}
              />
            )}

            {activeTab === 'strategy' && (
              <StrategySettingsView
                config={snapshot.config}
                saving={savingConfig}
                onSaveConfig={handleUpdateConfig}
              />
            )}

            {activeTab === 'telegram' && (
              <TelegramSettingsView
                telegram={snapshot.telegram}
                config={snapshot.config}
                latestSignal={latestSignal}
                onRefreshState={() => fetchState(true)}
              />
            )}
          </>
        ) : null}
      </main>
    </div>
  );
}
