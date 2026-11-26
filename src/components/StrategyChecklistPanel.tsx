import { Check, Clock, Send, TrendingDown, TrendingUp } from 'lucide-react';
import type { LiveChecklistState, Sp2lSignal } from '../shared/types';
import { PHASE_LABELS, PULLBACK_LABELS } from '../shared/types';
import { formatSignedUsd, formatTehranDateTime, formatTehranTime, formatUsd } from '../utils/format';

interface StrategyChecklistPanelProps {
  liveState: LiveChecklistState;
  emaPeriod: number;
  selectedSignal: Sp2lSignal | null;
  sendingSignalId: string | null;
  sendFeedback: { ok: boolean; text: string } | null;
  onSendSignalToTelegram: (signalId: string) => void;
  onClearSelectedSignal: () => void;
}

export function StrategyChecklistPanel({
  liveState,
  emaPeriod,
  selectedSignal,
  sendingSignalId,
  sendFeedback,
  onSendSignalToTelegram,
  onClearSelectedSignal,
}: StrategyChecklistPanelProps) {
  const dirLabel =
    liveState.direction === 'BULLISH'
      ? 'صعودی (خرید)'
      : liveState.direction === 'BEARISH'
        ? 'نزولی (فروش)'
        : 'نامشخص';

  const checklistItems = [
    {
      num: '۰۱',
      title: `بریک‌اوت اولیه از EMA ${emaPeriod}`,
      done: liveState.steps.breakoutDone,
      detail: liveState.direction
        ? `${dirLabel} · ${formatUsd(liveState.breakoutPrice)} (${formatTehranTime(liveState.breakoutTime)})`
        : 'در انتظار شکست معتبر مووینگ اوریج',
    },
    {
      num: '۰۲',
      title: `فاصله‌گیری بدون تماس (حداقل ${liveState.requiredSeparation} کندل)`,
      done: liveState.steps.separationDone,
      detail: `${liveState.separatedCount} از ${liveState.requiredSeparation} کندل بدون تماس با EMA ${emaPeriod}`,
    },
    {
      num: '۰۳',
      title: 'پول‌بک به EMA (دقیق / بافاصله / نفوذ)',
      done: liveState.steps.pullbackDone,
      detail: liveState.activePullbackType
        ? `${PULLBACK_LABELS[liveState.activePullbackType]}${
            liveState.activePullbackExtreme ? ` · کف/سقف ${formatUsd(liveState.activePullbackExtreme)}` : ''
          }`
        : liveState.phase === 'WAIT_BODY_RECOVERY'
          ? '۱ کندل فول‌بادی پشت مووینگ — انتظار بازگشت کندل بعدی'
          : 'منتظر بازگشت قیمت به ناحیه EMA',
    },
    {
      num: '۰۴',
      title: 'سیگنال SP2L (با استثنای اینساید بار)',
      done: liveState.steps.sp2lDone,
      detail: liveState.steps.sp2lDone
        ? 'کندل SP2L در جهت روند تایید شد'
        : liveState.activeInsideBarCount > 0
          ? `اینساید بار ثبت شد (${liveState.activeInsideBarCount}) — انتظار شکست کندل بعدی`
          : 'در انتظار شکست کندل پول‌بک توسط کندل SP2L',
    },
    {
      num: '۰۵',
      title: 'هم‌جهت بودن با بریک‌اوت و ورود مجدد',
      done: liveState.steps.directionAligned,
      detail:
        liveState.reentryCount > 0
          ? `جهت ${dirLabel} · ${liveState.reentryCount} سیگنال در این موج ثبت شده`
          : `فقط سیگنال‌های هم‌جهت با بریک‌اوت ${liveState.direction ? dirLabel : 'اولیه'} پذیرفته می‌شوند`,
    },
  ];

  return (
    <aside className="flex h-full flex-col bg-[#111827] border border-slate-800/90 rounded-lg divide-y divide-slate-800/90">
      {/* Section 1: Live State Summary */}
      <div className="p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-100">وضعیت زنده استراتژی</h2>
          <span
            className={`text-xs font-medium ${
              liveState.direction === 'BULLISH'
                ? 'text-emerald-400'
                : liveState.direction === 'BEARISH'
                  ? 'text-red-400'
                  : 'text-slate-400'
            }`}
          >
            {liveState.direction === 'BULLISH' && (
              <span className="inline-flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5" />
                روند صعودی
              </span>
            )}
            {liveState.direction === 'BEARISH' && (
              <span className="inline-flex items-center gap-1">
                <TrendingDown className="w-3.5 h-3.5" />
                روند نزولی
              </span>
            )}
            {!liveState.direction && 'بدون روند'}
          </span>
        </div>

        <p className="text-xs leading-relaxed text-slate-300">{liveState.summaryFa}</p>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-slate-400">
          <span>فاز: {PHASE_LABELS[liveState.phase]}</span>
          <span aria-hidden="true">·</span>
          <span>
            فاصله تا EMA:{' '}
            <span className="num-ltr text-slate-200">{formatSignedUsd(liveState.distanceToEma)}</span>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            میانگین کندل: <span className="num-ltr text-slate-200">{formatUsd(liveState.avgCandleRange)}</span>
          </span>
        </div>
      </div>

      {/* Section 2: 5-Step Rule Checklist */}
      <div className="p-4 space-y-3">
        <h3 className="text-xs font-semibold text-slate-400">چک‌لیست ۵ مرحله‌ای کندل زنده</h3>
        <ol className="space-y-2.5">
          {checklistItems.map((step) => (
            <li key={step.num} className="flex items-start gap-2.5">
              <div
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border text-[11px] ${
                  step.done
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400'
                    : 'border-slate-700 bg-slate-900 text-slate-500'
                }`}
              >
                {step.done ? <Check className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-200">{step.title}</span>
                  <span className="text-[11px] text-slate-500">{step.num}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-400 leading-relaxed">{step.detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>

      {/* Section 3: Selected / Latest SP2L Signal Details */}
      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        {selectedSignal ? (
          <>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-200">
                  جزئیات سیگنال انتخاب‌شده
                </h3>
                <button
                  type="button"
                  onClick={onClearSelectedSignal}
                  className="text-[11px] text-slate-400 hover:text-slate-200 transition-colors"
                >
                  بستن خطوط
                </button>
              </div>

              <div className="flex items-center justify-between text-xs pb-2 border-b border-slate-800/80">
                <span
                  className={`font-semibold ${
                    selectedSignal.direction === 'BULLISH' ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {selectedSignal.direction === 'BULLISH' ? 'خرید (BUY SP2L)' : 'فروش (SELL SP2L)'}
                </span>
                <span className="text-slate-400">
                  {selectedSignal.entryNumber > 1
                    ? `ورود مجدد #${selectedSignal.entryNumber}`
                    : 'ورود اول'}{' '}
                  · {formatTehranDateTime(selectedSignal.time)}
                </span>
              </div>

              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                <div>
                  <dt className="text-slate-400 text-[11px]">قیمت ورود</dt>
                  <dd className="num-ltr text-slate-100 font-medium mt-0.5">
                    {formatUsd(selectedSignal.entryPrice)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400 text-[11px]">حد ضرر (SL)</dt>
                  <dd className="num-ltr text-red-400 font-medium mt-0.5">
                    {formatUsd(selectedSignal.stopLoss)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400 text-[11px]">حد سود ۱ (1:1.5)</dt>
                  <dd className="num-ltr text-emerald-400 font-medium mt-0.5">
                    {formatUsd(selectedSignal.takeProfit1)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400 text-[11px]">حد سود ۲ (1:2)</dt>
                  <dd className="num-ltr text-emerald-400 font-medium mt-0.5">
                    {formatUsd(selectedSignal.takeProfit2)}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400 text-[11px]">نوع پول‌بک</dt>
                  <dd className="text-amber-300 mt-0.5">
                    {PULLBACK_LABELS[selectedSignal.pullbackType]}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400 text-[11px]">فاصله SL تا EMA</dt>
                  <dd className="num-ltr text-slate-200 mt-0.5">
                    {formatUsd(selectedSignal.slDistanceToEma)}
                  </dd>
                </div>
              </dl>

              <div className="text-[11px] text-slate-400 pt-1">
                کندل بدون تماس قبل پول‌بک: {selectedSignal.separationCountBeforePullback} عدد
                {selectedSignal.usedInsideBar ? ` · استثنای اینساید بار فعال (${selectedSignal.insideBarCount})` : ''}
              </div>
            </div>

            <div className="space-y-2">
              <button
                type="button"
                disabled={sendingSignalId === selectedSignal.id}
                onClick={() => onSendSignalToTelegram(selectedSignal.id)}
                className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-md bg-[#D4A843] text-[#0B0F17] text-xs font-semibold hover:bg-[#E5B952] disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                {sendingSignalId === selectedSignal.id
                  ? 'در حال ارسال به تلگرام...'
                  : 'ارسال این سیگنال به تلگرام'}
              </button>
              {sendFeedback && (
                <p
                  className={`text-[11px] leading-relaxed ${
                    sendFeedback.ok ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {sendFeedback.text}
                </p>
              )}
            </div>
          </>
        ) : (
          <div className="text-xs text-slate-400 leading-relaxed">
            روی هر یک از سیگنال‌های جدول پایین کلیک کنید تا نقاط ورود، حد ضرر (SL) و حد سودهای آن روی چارت ترسیم شود.
          </div>
        )}
      </div>
    </aside>
  );
}
