import { useEffect, useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import type { Sp2lTriggerMode, StrategyConfig } from '../shared/types';
import { DEFAULT_STRATEGY_CONFIG } from '../shared/types';

interface StrategySettingsViewProps {
  config: StrategyConfig;
  saving: boolean;
  onSaveConfig: (next: StrategyConfig) => Promise<void>;
}

export function StrategySettingsView({
  config,
  saving,
  onSaveConfig,
}: StrategySettingsViewProps) {
  const [draft, setDraft] = useState<StrategyConfig>(config);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedMsg(null);
    await onSaveConfig(draft);
    setSavedMsg('تنظیمات استراتژی ذخیره شد و تمام کندل‌های چارت دوباره تحلیل شدند.');
  };

  const handleReset = async () => {
    const resetConfig: StrategyConfig = {
      ...DEFAULT_STRATEGY_CONFIG,
      symbol: draft.symbol,
      timeframe: draft.timeframe,
    };
    setDraft(resetConfig);
    setSavedMsg(null);
    await onSaveConfig(resetConfig);
    setSavedMsg('پارامترها به مقادیر استاندارد استراتژی EMA 20 + SP2L بازنشانی شدند.');
  };

  return (
    <form onSubmit={handleSubmit} className="max-w-4xl space-y-6">
      <div className="bg-[#111827] border border-slate-800/90 rounded-lg divide-y divide-slate-800/90">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              تنظیمات دقیق قوانین استراتژی EMA 20 + SP2L
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              هر تغییر بلافاصله روی موتور تحلیل سرور و چارت زنده اعمال می‌شود.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              بازنشانی پیش‌فرض
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#D4A843] text-[#0B0F17] rounded-md hover:bg-[#E5B952] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'در حال ذخیره...' : 'ذخیره و تحلیل مجدد'}
            </button>
          </div>
        </div>

        {/* Section 1: Moving Average & Separation */}
        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label htmlFor="ema-period" className="block text-xs font-medium text-slate-200">
              دوره مووینگ اوریج نمایی (EMA)
            </label>
            <input
              id="ema-period"
              type="number"
              min={5}
              max={200}
              value={draft.emaPeriod}
              onChange={(e) =>
                setDraft((d) => ({ ...d, emaPeriod: Math.max(5, Number(e.target.value) || 20) }))
              }
              className="w-full px-3 py-2 text-sm num-ltr bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-[#D4A843]"
            />
            <p className="text-[11px] text-slate-400">مقدار استاندارد استراتژی شما ۲۰ است.</p>
          </div>

          <div className="space-y-2">
            <label htmlFor="min-sep" className="block text-xs font-medium text-slate-200">
              حداقل کندل بدون تماس با EMA قبل از پول‌بک
            </label>
            <input
              id="min-sep"
              type="number"
              min={1}
              max={10}
              value={draft.minSeparationCandles}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  minSeparationCandles: Math.max(1, Number(e.target.value) || 2),
                }))
              }
              className="w-full px-3 py-2 text-sm num-ltr bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 focus:outline-none focus:border-[#D4A843]"
            />
            <p className="text-[11px] text-slate-400">
              به غیر از کندل بریک‌اوت، حداقل ۲ کندل باید بدون هیچ تماسی پشت EMA بسته شوند.
            </p>
          </div>
        </div>

        {/* Section 2: Three Pullback Types */}
        <div className="p-5 space-y-4">
          <div>
            <h3 className="text-sm font-medium text-slate-100">شرایط سه‌گانه پول‌بک به EMA</h3>
            <p className="text-xs text-slate-400 mt-0.5">
              فعال‌سازی و تنظیم حساسیت برای پول‌بک دقیق، بافاصله و نفوذ (شدو/فول‌بادی)
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="flex items-start gap-3 p-3 rounded-md bg-[#0E1420] border border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.allowExactPullback}
                onChange={(e) => setDraft((d) => ({ ...d, allowExactPullback: e.target.checked }))}
                className="mt-0.5 accent-[#D4A843]"
              />
              <div>
                <div className="text-xs font-medium text-slate-200">۱. پول‌بک دقیق</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  برخورد دقیق شدو یا کف/سقف کندل به خط مووینگ اوریج ۲۰
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3 rounded-md bg-[#0E1420] border border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.allowGapPullback}
                onChange={(e) => setDraft((d) => ({ ...d, allowGapPullback: e.target.checked }))}
                className="mt-0.5 accent-[#D4A843]"
              />
              <div>
                <div className="text-xs font-medium text-slate-200">۲. پول‌بک با فاصله</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  نزدیک شدن به EMA بدون تماس، مشروط به کم بودن فاصله استاپ‌لاس تا مووینگ
                </div>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3 rounded-md bg-[#0E1420] border border-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.allowPenetrationPullback}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, allowPenetrationPullback: e.target.checked }))
                }
                className="mt-0.5 accent-[#D4A843]"
              />
              <div>
                <div className="text-xs font-medium text-slate-200">۳. پول‌بک نفوذ (شدو / بدنه)</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  پین‌بار با کلوز سمت/روی مووینگ، یا حداکثر ۱ کندل فول‌بادی و بازگشت کندل بعدی
                </div>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="gap-mult" className="font-medium text-slate-200">
                  حداکثر فاصله مجاز SL تا EMA در پول‌بک بافاصله
                </label>
                <span className="num-ltr text-[#E5B952]">{draft.maxGapRangeMultiplier}x ATR</span>
              </div>
              <input
                id="gap-mult"
                type="range"
                min={0.2}
                max={2.0}
                step={0.05}
                value={draft.maxGapRangeMultiplier}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, maxGapRangeMultiplier: Number(e.target.value) }))
                }
                className="w-full accent-[#D4A843]"
              />
              <p className="text-[11px] text-slate-400">
                نسبت به میانگین اندازه کندل‌های اطراف (مقدار کمتر یعنی سخت‌گیری بیشتر روی فاصله استاپ‌لاس).
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="exact-mult" className="font-medium text-slate-200">
                  تلورانس تشخیص برخورد دقیق به EMA
                </label>
                <span className="num-ltr text-[#E5B952]">{draft.exactTouchRangeMultiplier}x ATR</span>
              </div>
              <input
                id="exact-mult"
                type="range"
                min={0.05}
                max={0.4}
                step={0.01}
                value={draft.exactTouchRangeMultiplier}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, exactTouchRangeMultiplier: Number(e.target.value) }))
                }
                className="w-full accent-[#D4A843]"
              />
              <p className="text-[11px] text-slate-400">
                حاشیه مجاز برای تشخیص تماس دقیق شدو با خط EMA 20.
              </p>
            </div>
          </div>
        </div>

        {/* Section 3: SP2L Trigger, Inside Bar Exception, Re-entry & Alert Mode */}
        <div className="p-5 space-y-5">
          <h3 className="text-sm font-medium text-slate-100">
            قوانین کندل تایید SP2L، اینساید بار و ورود مجدد
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-200">
                شرط تایید کندل سیگنال SP2L
              </label>
              <div className="grid grid-cols-1 gap-2">
                {(
                  [
                    [
                      'CLOSE_BREAK',
                      'کلوز کندل بالاتر از سقف / پایین‌تر از کف کندل پول‌بک (سخت‌گیرانه)',
                    ],
                    [
                      'WICK_AND_DIRECTIONAL_CLOSE',
                      'شکست سقف/کف کندل پول‌بک + بسته شدن کندل هم‌جهت با روند',
                    ],
                  ] as Array<[Sp2lTriggerMode, string]>
                ).map(([mode, desc]) => (
                  <label
                    key={mode}
                    className={`flex items-start gap-2.5 p-2.5 rounded-md border text-xs cursor-pointer transition-colors ${
                      draft.sp2lTriggerMode === mode
                        ? 'border-[#D4A843]/70 bg-[#D4A843]/10 text-slate-100'
                        : 'border-slate-800 bg-[#0E1420] text-slate-400'
                    }`}
                  >
                    <input
                      type="radio"
                      name="sp2lMode"
                      checked={draft.sp2lTriggerMode === mode}
                      onChange={() => setDraft((d) => ({ ...d, sp2lTriggerMode: mode }))}
                      className="mt-0.5 accent-[#D4A843]"
                    />
                    <span>{desc}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              <label className="flex items-start gap-3 p-3 rounded-md bg-[#0E1420] border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.allowInsideBarException}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, allowInsideBarException: e.target.checked }))
                  }
                  className="mt-0.5 accent-[#D4A843]"
                />
                <div>
                  <div className="text-xs font-medium text-slate-200">
                    استثنای اینساید بار (Inside Bar) در کندل اول بعد پول‌بک
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    اگر اولین کندل بعد از پول‌بک اینساید بار بود، منتظر کندل بعدی برای SP2L بماند.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-md bg-[#0E1420] border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.allowReentry}
                  onChange={(e) => setDraft((d) => ({ ...d, allowReentry: e.target.checked }))}
                  className="mt-0.5 accent-[#D4A843]"
                />
                <div>
                  <div className="text-xs font-medium text-slate-200">
                    فعال‌سازی ورود مجدد در ادامه روند (Re-entry)
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    پس از فاصله‌گیری مجدد (حداقل ۲ کندل) و پول‌بک جدید هم‌جهت، دوباره سیگنال صادر شود.
                  </div>
                </div>
              </label>

              <label className="flex items-start gap-3 p-3 rounded-md bg-[#0E1420] border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.alertOnCandleClose}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, alertOnCandleClose: e.target.checked }))
                  }
                  className="mt-0.5 accent-[#D4A843]"
                />
                <div>
                  <div className="text-xs font-medium text-slate-200">
                    ارسال هشدار تلگرام فقط پس از بسته شدن کامل کندل ۵ دقیقه
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    توصیه می‌شود فعال بماند تا از سیگنال‌های فیک پیش از کلوز کندل جلوگیری شود.
                  </div>
                </div>
              </label>
            </div>
          </div>

          {savedMsg && <p className="text-xs text-emerald-400">{savedMsg}</p>}
        </div>
      </div>
    </form>
  );
}
