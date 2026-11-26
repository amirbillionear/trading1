import { useMemo, useState } from 'react';
import { Eye, Send } from 'lucide-react';
import type { AlertLogEntry, AnalysisResult, Sp2lSignal } from '../shared/types';
import { PULLBACK_LABELS } from '../shared/types';
import { formatIsoTehranTime, formatTehranDateTime, formatUsd } from '../utils/format';

interface SignalsViewProps {
  analysis: AnalysisResult;
  alertLogs: AlertLogEntry[];
  sendingSignalId: string | null;
  sendingBacktest: boolean;
  backtestFeedback: { ok: boolean; text: string } | null;
  onInspectSignal: (signal: Sp2lSignal) => void;
  onSendSignalToTelegram: (signalId: string) => void;
  onSendBacktestToTelegram: () => void;
}

type SignalFilter = 'ALL' | 'BULLISH' | 'BEARISH' | 'REENTRY' | 'INSIDE_BAR';

export function SignalsView({
  analysis,
  alertLogs,
  sendingSignalId,
  sendingBacktest,
  backtestFeedback,
  onInspectSignal,
  onSendSignalToTelegram,
  onSendBacktestToTelegram,
}: SignalsViewProps) {
  const [filter, setFilter] = useState<SignalFilter>('ALL');

  const filteredSignals = useMemo(() => {
    const reversed = [...analysis.signals].reverse();
    switch (filter) {
      case 'BULLISH':
        return reversed.filter((s) => s.direction === 'BULLISH');
      case 'BEARISH':
        return reversed.filter((s) => s.direction === 'BEARISH');
      case 'REENTRY':
        return reversed.filter((s) => s.entryNumber > 1);
      case 'INSIDE_BAR':
        return reversed.filter((s) => s.usedInsideBar);
      default:
        return reversed;
    }
  }, [analysis.signals, filter]);

  const { stats } = analysis;

  return (
    <div className="space-y-6">
      {/* Summary Metrics Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4 bg-[#111827] border border-slate-800/90 rounded-lg p-4">
        <div>
          <div className="text-xs text-slate-400">کل سیگنال‌های شناسایی‌شده</div>
          <div className="num-ltr text-xl font-semibold text-slate-100 mt-1">
            {stats.totalSignals}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-400">خرید / فروش</div>
          <div className="num-ltr text-xl font-semibold mt-1">
            <span className="text-emerald-400">{stats.bullishCount}</span>
            <span className="text-slate-600 mx-1.5">/</span>
            <span className="text-red-400">{stats.bearishCount}</span>
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-400">پول‌بک دقیق</div>
          <div className="num-ltr text-xl font-semibold text-amber-300 mt-1">
            {stats.byPullbackType.EXACT}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-400">پول‌بک نفوذ (شدو + بدنه)</div>
          <div className="num-ltr text-xl font-semibold text-amber-300 mt-1">
            {stats.byPullbackType.PENETRATION_WICK + stats.byPullbackType.PENETRATION_BODY}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-400">پول‌بک با فاصله</div>
          <div className="num-ltr text-xl font-semibold text-slate-200 mt-1">
            {stats.byPullbackType.GAP}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-400">ورود مجدد / اینساید بار</div>
          <div className="num-ltr text-xl font-semibold text-slate-200 mt-1">
            {stats.reentryCount}
            <span className="text-slate-600 mx-1.5">/</span>
            {stats.insideBarCount}
          </div>
        </div>
      </div>

      {/* Detected Signals Table */}
      <section className="bg-[#111827] border border-slate-800/90 rounded-lg overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-800/90">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">
              سیگنال‌های SP2L استخراج‌شده از چارت واقعی
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              اسکن کامل روی کندل‌های اخیر — با کلیک روی هر ردیف، نقاط ورود و حد ضرر روی چارت نمایش داده می‌شود
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={sendingBacktest || analysis.signals.length === 0}
              onClick={onSendBacktestToTelegram}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#D4A843] text-[#0B0F17] rounded-md hover:bg-[#E5B952] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              {sendingBacktest
                ? 'در حال ارسال تاریخچه به تلگرام...'
                : 'ارسال همه موقعیت‌های گذشته به تلگرام (تست)'}
            </button>

            <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-md">
              {(
                [
                  ['ALL', 'همه'],
                  ['BULLISH', 'خرید'],
                  ['BEARISH', 'فروش'],
                  ['REENTRY', 'ورود مجدد'],
                  ['INSIDE_BAR', 'اینساید بار'],
                ] as Array<[SignalFilter, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    filter === key
                      ? 'bg-[#1E293B] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
        {backtestFeedback && (
          <div
            className={`px-4 py-2 text-xs border-b border-slate-800/90 ${
              backtestFeedback.ok ? 'text-emerald-400 bg-emerald-500/5' : 'text-amber-400 bg-amber-500/5'
            }`}
          >
            {backtestFeedback.text}
          </div>
        )}

        {filteredSignals.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            هیچ سیگنالی با این فیلتر در کندل‌های فعلی یافت نشد.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-800/90 text-[11px] font-medium text-slate-400 bg-[#0E1420]">
                  <th className="py-2.5 px-4">زمان (تهران)</th>
                  <th className="py-2.5 px-3">جهت</th>
                  <th className="py-2.5 px-3">نوع پول‌بک</th>
                  <th className="py-2.5 px-3">ورود</th>
                  <th className="py-2.5 px-3">حد ضرر (SL)</th>
                  <th className="py-2.5 px-3">حد سود ۲ (1:2)</th>
                  <th className="py-2.5 px-3">فاصله SL تا EMA</th>
                  <th className="py-2.5 px-3">شرایط</th>
                  <th className="py-2.5 px-4 text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-xs">
                {filteredSignals.map((sig) => (
                  <tr
                    key={sig.id}
                    className="hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-4 text-slate-300 whitespace-nowrap">
                      {formatTehranDateTime(sig.time)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-medium">
                      <span
                        className={
                          sig.direction === 'BULLISH' ? 'text-emerald-400' : 'text-red-400'
                        }
                      >
                        {sig.direction === 'BULLISH' ? 'خرید BUY' : 'فروش SELL'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-300 whitespace-nowrap">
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
                    <td className="py-2.5 px-3 text-slate-400 whitespace-nowrap">
                      {sig.entryNumber > 1 ? `ورود مجدد #${sig.entryNumber}` : 'ورود اول'}
                      {sig.usedInsideBar ? ' · اینساید بار' : ''}
                      {` · ${sig.separationCountBeforePullback} کندل جدا`}
                    </td>
                    <td className="py-2.5 px-4 whitespace-nowrap text-left">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => onInspectSignal(sig)}
                          className="inline-flex items-center gap-1 text-slate-300 hover:text-[#E5B952] transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>چارت</span>
                        </button>
                        <button
                          type="button"
                          disabled={sendingSignalId === sig.id}
                          onClick={() => onSendSignalToTelegram(sig.id)}
                          className="inline-flex items-center gap-1 text-slate-300 hover:text-emerald-400 disabled:opacity-50 transition-colors"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>تلگرام</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Telegram Alert Delivery Log */}
      <section className="bg-[#111827] border border-slate-800/90 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800/90">
          <h2 className="text-sm font-semibold text-slate-100">گزارش ارسال هشدارهای تلگرام</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            تاریخچه ارسال‌های خودکار و دستی سیگنال به ربات تلگرام
          </p>
        </div>

        {alertLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            هنوز پیامی به تلگرام ارسال نشده است. پس از فعال شدن سیگنال جدید روی کندل زنده یا ارسال دستی، نتیجه اینجا ثبت می‌شود.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-800/90 text-[11px] font-medium text-slate-400 bg-[#0E1420]">
                  <th className="py-2.5 px-4">ساعت ارسال</th>
                  <th className="py-2.5 px-3">جهت</th>
                  <th className="py-2.5 px-3">ورود / SL</th>
                  <th className="py-2.5 px-3">وضعیت</th>
                  <th className="py-2.5 px-4">جزئیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-xs">
                {alertLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4 text-slate-300 whitespace-nowrap">
                      {formatIsoTehranTime(log.sentAt)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap font-medium">
                      <span
                        className={
                          log.direction === 'BULLISH' ? 'text-emerald-400' : 'text-red-400'
                        }
                      >
                        {log.direction === 'BULLISH' ? 'خرید' : 'فروش'} ({log.timeframe})
                      </span>
                    </td>
                    <td className="py-2.5 px-3 num-ltr text-slate-200 whitespace-nowrap">
                      {formatUsd(log.entryPrice)} / {formatUsd(log.stopLoss)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={
                          log.status === 'SENT'
                            ? 'text-emerald-400'
                            : log.status === 'FAILED'
                              ? 'text-red-400'
                              : 'text-amber-400'
                        }
                      >
                        {log.status === 'SENT'
                          ? 'ارسال موفق'
                          : log.status === 'SKIPPED_NO_TOKEN'
                            ? 'نیاز به توکن سرور'
                            : log.status === 'SKIPPED_NO_CHAT'
                              ? 'نیاز به Chat ID'
                              : 'خطا در ارسال'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-slate-400">{log.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
