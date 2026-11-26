import { useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, Search, Send, ShieldAlert } from 'lucide-react';
import type { Sp2lSignal, StrategyConfig, TelegramStatus } from '../shared/types';
import { PULLBACK_LABELS, SYMBOL_LABELS } from '../shared/types';

interface TelegramSettingsViewProps {
  telegram: TelegramStatus;
  config: StrategyConfig;
  latestSignal: Sp2lSignal | null;
  onRefreshState: () => Promise<void>;
}

interface DiscoveredChat {
  id: string;
  title: string;
  type: string;
}

export function TelegramSettingsView({
  telegram,
  config,
  latestSignal,
  onRefreshState,
}: TelegramSettingsViewProps) {
  const [chatIdInput, setChatIdInput] = useState(telegram.chatId);
  const [savingChat, setSavingChat] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [testing, setTesting] = useState(false);
  const [discoveredChats, setDiscoveredChats] = useState<DiscoveredChat[]>([]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    setChatIdInput(telegram.chatId);
  }, [telegram.chatId]);

  const handleSaveChatId = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingChat(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/chat-id', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: chatIdInput.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setFeedback({ ok: false, text: data.error ?? 'خطا در ذخیره Chat ID' });
      } else {
        setFeedback({ ok: true, text: 'شناسه چت تلگرام با موفقیت ذخیره شد.' });
        await onRefreshState();
      }
    } catch {
      setFeedback({ ok: false, text: 'خطا در برقراری ارتباط با سرور.' });
    } finally {
      setSavingChat(false);
    }
  };

  const handleDiscoverChats = async () => {
    setDiscovering(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/discover');
      const data = (await res.json()) as {
        ok?: boolean;
        chats?: DiscoveredChat[];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setFeedback({ ok: false, text: data.error ?? 'امکان شناسایی چت وجود ندارد.' });
        setDiscoveredChats([]);
      } else if (!data.chats || data.chats.length === 0) {
        setFeedback({
          ok: false,
          text: 'هنوز پیامی به ربات ارسال نشده است. ابتدا در تلگرام دستور /start را به ربات خود بفرستید و دوباره تلاش کنید.',
        });
        setDiscoveredChats([]);
      } else {
        setDiscoveredChats(data.chats);
        setFeedback({
          ok: true,
          text: `${data.chats.length} چت شناسایی شد. روی چت مورد نظر کلیک کنید تا انتخاب شود.`,
        });
      }
    } catch {
      setFeedback({ ok: false, text: 'خطا در ارتباط با سرور.' });
    } finally {
      setDiscovering(false);
    }
  };

  const handleSendTest = async () => {
    setTesting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/telegram/test', { method: 'POST' });
      const data = (await res.json()) as { ok?: boolean; detail?: string };
      setFeedback({
        ok: Boolean(data.ok),
        text: data.detail ?? (data.ok ? 'پیام تست ارسال شد.' : 'ارسال پیام تست ناموفق بود.'),
      });
    } catch {
      setFeedback({ ok: false, text: 'خطا در ارسال درخواست تست.' });
    } finally {
      setTesting(false);
    }
  };

  const previewText = latestSignal
    ? [
        `${latestSignal.direction === 'BULLISH' ? '🟢 سیگنال خرید (BUY) — طلا' : '🔴 سیگنال فروش (SELL) — طلا'}`,
        `نماد: ${SYMBOL_LABELS[latestSignal.symbol].code} | تایم‌فریم: ${latestSignal.timeframe}`,
        `استراتژی: EMA ${config.emaPeriod} + SP2L (${
          latestSignal.entryNumber > 1 ? `ورود مجدد شماره ${latestSignal.entryNumber}` : 'ورود اول پس از بریک‌اوت'
        })`,
        `────────────────────`,
        `قیمت ورود: $${latestSignal.entryPrice.toFixed(2)}`,
        `حد ضرر (SL): $${latestSignal.stopLoss.toFixed(2)}`,
        `حد سود ۱ (1:1.5): $${latestSignal.takeProfit1.toFixed(2)}`,
        `حد سود ۲ (1:2.0): $${latestSignal.takeProfit2.toFixed(2)}`,
        `حد سود ۳ (1:3.0): $${latestSignal.takeProfit3.toFixed(2)}`,
        `────────────────────`,
        `نوع پول‌بک: ${PULLBACK_LABELS[latestSignal.pullbackType]}`,
        `کندل‌های بدون تماس قبل پول‌بک: ${latestSignal.separationCountBeforePullback} کندل`,
        `مقدار EMA ${config.emaPeriod}: $${latestSignal.emaAtSignal.toFixed(2)}`,
        `فاصله SL تا EMA ${config.emaPeriod}: $${latestSignal.slDistanceToEma.toFixed(2)}`,
      ].join('\n')
    : [
        `🟢 سیگنال خرید (BUY) — طلا`,
        `نماد: ${SYMBOL_LABELS[config.symbol].code} | تایم‌فریم: ${config.timeframe}`,
        `استراتژی: EMA ${config.emaPeriod} + SP2L (ورود اول پس از بریک‌اوت)`,
        `────────────────────`,
        `قیمت ورود: $2652.40`,
        `حد ضرر (SL): $2648.10`,
        `حد سود ۱ (1:1.5): $2658.85`,
        `حد سود ۲ (1:2.0): $2661.00`,
        `────────────────────`,
        `نوع پول‌بک: برخورد دقیق`,
        `کندل‌های بدون تماس قبل پول‌بک: 3 کندل`,
      ].join('\n');

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Configuration Column */}
      <div className="lg:col-span-7 bg-[#111827] border border-slate-800/90 rounded-lg divide-y divide-slate-800/90">
        {/* Server Bot Token Status (No Token Input in UI — Server-Side Secret Only) */}
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-slate-100">اتصال امن به ربات تلگرام</h2>
            <button
              type="button"
              onClick={() => void onRefreshState()}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              بررسی مجدد
            </button>
          </div>

          {telegram.tokenConfigured ? (
            <div className="flex items-start gap-3 p-3.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-xs">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-medium text-emerald-300">
                  توکن ربات روی سرور متصل است
                  {telegram.botUsername ? (
                    <span className="num-ltr text-emerald-200 mr-2">@{telegram.botUsername}</span>
                  ) : null}
                </div>
                <p className="text-slate-300 leading-relaxed">
                  توکن ربات به‌صورت امن فقط در سرور نگهداری می‌شود. اکنون شناسه چت (Chat ID) خود را تنظیم و پیام تست ارسال کنید.
                </p>
                {telegram.lastError && (
                  <p className="text-amber-300 pt-1">خطای تلگرام: {telegram.lastError}</p>
                )}
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-3 p-3.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs">
              <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <div className="font-medium text-amber-300">
                  توکن TELEGRAM_BOT_TOKEN در Secrets تنظیم نشده است
                </div>
                <p className="text-slate-300 leading-relaxed">
                  برای امنیت کامل، توکن ربات تلگرام هرگز در مرورگر ذخیره نمی‌شود. مراحل زیر را انجام دهید:
                </p>
                <ol className="list-decimal list-inside space-y-1 text-slate-300">
                  <li>
                    در تلگرام به <span className="num-ltr text-slate-100">@BotFather</span> پیام دهید و با دستور{' '}
                    <span className="num-ltr text-slate-100">/newbot</span> یک ربات بسازید و توکن آن را کپی کنید.
                  </li>
                  <li>
                    در پنل تنظیمات اپلیکیشن (بخش <span className="num-ltr text-slate-100">Secrets</span>)، متغیر{' '}
                    <span className="num-ltr text-[#E5B952]">TELEGRAM_BOT_TOKEN</span> را اضافه کنید.
                  </li>
                  <li>
                    در تلگرام به ربات خود پیام <span className="num-ltr text-slate-100">/start</span> بدهید و سپس دکمه «شناسایی خودکار Chat ID» پایین را بزنید.
                  </li>
                </ol>
              </div>
            </div>
          )}
        </div>

        {/* Recipient Chat ID Binding */}
        <form onSubmit={handleSaveChatId} className="p-5 space-y-4">
          <div className="space-y-2">
            <label htmlFor="telegram-chat-id" className="block text-xs font-medium text-slate-200">
              شناسه چت یا کانال مقصد (Chat ID)
            </label>
            <div className="flex flex-wrap gap-2">
              <input
                id="telegram-chat-id"
                type="text"
                dir="ltr"
                placeholder="مثال: 123456789 یا -1001234567890 یا @my_channel"
                value={chatIdInput}
                onChange={(e) => setChatIdInput(e.target.value)}
                className="flex-1 min-w-[220px] px-3 py-2 text-sm num-ltr bg-[#0B0F17] border border-slate-700 rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#D4A843]"
              />
              <button
                type="submit"
                disabled={savingChat}
                className="px-4 py-2 text-xs font-semibold bg-[#D4A843] text-[#0B0F17] rounded-md hover:bg-[#E5B952] disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {savingChat ? 'در حال ذخیره...' : 'ذخیره Chat ID'}
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              برای ارسال به کانال، ربات را به‌عنوان ادمین کانال اضافه کنید و شناسه کانال را وارد نمایید.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={discovering || !telegram.tokenConfigured}
              onClick={handleDiscoverChats}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 border border-slate-700 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Search className="w-3.5 h-3.5" />
              {discovering ? 'در حال جستجو...' : 'شناسایی خودکار Chat ID از آخرین پیام'}
            </button>

            <button
              type="button"
              disabled={testing || !telegram.tokenConfigured || !chatIdInput.trim()}
              onClick={handleSendTest}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-300 border border-emerald-600/50 bg-emerald-500/10 rounded-md hover:bg-emerald-500/20 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              {testing ? 'در حال ارسال...' : 'ارسال پیام تست به تلگرام'}
            </button>
          </div>

          {discoveredChats.length > 0 && (
            <div className="space-y-1.5 pt-2">
              <div className="text-[11px] text-slate-400">چت‌های شناسایی‌شده:</div>
              <div className="flex flex-wrap gap-2">
                {discoveredChats.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setChatIdInput(c.id)}
                    className="px-3 py-1.5 text-xs rounded-md bg-[#0E1420] border border-slate-700 text-slate-200 hover:border-[#D4A843] transition-colors"
                  >
                    {c.title} <span className="num-ltr text-slate-400 mr-1">({c.id})</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {feedback && (
            <p className={`text-xs leading-relaxed ${feedback.ok ? 'text-emerald-400' : 'text-amber-400'}`}>
              {feedback.text}
            </p>
          )}
        </form>
      </div>

      {/* Live Telegram Message Template Preview */}
      <div className="lg:col-span-5 bg-[#111827] border border-slate-800/90 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/90">
          <h3 className="text-sm font-semibold text-slate-100">پیش‌نمایش پیام سیگنال در تلگرام</h3>
          <p className="text-xs text-slate-400 mt-0.5">
            قالب دقیق پیامی که بلافاصله پس از تایید کندل SP2L برای شما ارسال می‌شود
          </p>
        </div>
        <div className="p-5">
          <pre className="whitespace-pre-wrap font-sans text-xs leading-6 text-slate-200 bg-[#0B0F17] border border-slate-800 rounded-md p-4">
            {previewText}
          </pre>
        </div>
      </div>
    </div>
  );
}
