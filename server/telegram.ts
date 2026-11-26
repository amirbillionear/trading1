import type { Sp2lSignal, TelegramStatus } from '../src/shared/types.ts';
import { PULLBACK_LABELS, SYMBOL_LABELS } from '../src/shared/types.ts';

const CHAT_ID_PATTERN = /^(-?\d{5,20}|@[a-zA-Z0-9_]{5,32})$/;

export function isValidChatId(value: string): boolean {
  return CHAT_ID_PATTERN.test(value.trim());
}

function getBotToken(): string {
  return (process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
}

export function getEnvDefaultChatId(): string {
  return (process.env.TELEGRAM_CHAT_ID ?? '').trim();
}

export function isTokenConfigured(): boolean {
  return getBotToken().length > 10;
}

export function getBotNumericId(): string | null {
  const token = getBotToken();
  const idx = token.indexOf(':');
  if (idx <= 0) return null;
  const prefix = token.slice(0, idx).trim();
  return /^\d{5,20}$/.test(prefix) ? prefix : null;
}

export function isBotOwnChatId(chatId: string): boolean {
  const botId = getBotNumericId();
  return Boolean(botId && chatId.trim() === botId);
}

interface BotIdentityCache {
  checkedAt: number;
  username: string | null;
  firstName: string | null;
  lastError: string | null;
}

let identityCache: BotIdentityCache | null = null;
let lastTestSentAt = 0;

export async function getTelegramStatus(activeChatId: string): Promise<TelegramStatus> {
  const token = getBotToken();
  const hasEnvChatId = getEnvDefaultChatId().length > 0;

  if (!token) {
    return {
      tokenConfigured: false,
      botUsername: null,
      botFirstName: null,
      chatId: activeChatId,
      hasEnvChatId,
      lastError: null,
    };
  }

  // Refresh bot identity at most once every 60s
  if (!identityCache || Date.now() - identityCache.checkedAt > 60_000) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/getMe`);
      const data = (await res.json()) as {
        ok?: boolean;
        result?: { username?: string; first_name?: string };
        description?: string;
      };
      if (data.ok && data.result) {
        identityCache = {
          checkedAt: Date.now(),
          username: data.result.username ?? null,
          firstName: data.result.first_name ?? null,
          lastError: null,
        };
      } else {
        identityCache = {
          checkedAt: Date.now(),
          username: null,
          firstName: null,
          lastError: data.description ?? 'توکن ربات تلگرام نامعتبر است.',
        };
      }
    } catch {
      identityCache = {
        checkedAt: Date.now(),
        username: null,
        firstName: null,
        lastError: 'خطا در برقراری ارتباط با سرور تلگرام.',
      };
    }
  }

  const chatMismatchWarning = isBotOwnChatId(activeChatId)
    ? 'شناسه چت واردشده متعلق به خود ربات است؛ باید شناسه چت شخصی خودتان را تنظیم کنید.'
    : null;

  return {
    tokenConfigured: true,
    botUsername: identityCache.username,
    botFirstName: identityCache.firstName,
    chatId: activeChatId,
    hasEnvChatId,
    lastError: identityCache.lastError ?? chatMismatchWarning,
  };
}

export interface DiscoveredChat {
  id: string;
  title: string;
  type: string;
}

export async function discoverTelegramChats(): Promise<{
  ok: boolean;
  chats: DiscoveredChat[];
  error?: string;
}> {
  const token = getBotToken();
  if (!token) {
    return {
      ok: false,
      chats: [],
      error: 'ابتدا TELEGRAM_BOT_TOKEN را در بخش Secrets تنظیم کنید.',
    };
  }

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates?limit=20`
    );
    const data = (await res.json()) as {
      ok?: boolean;
      description?: string;
      result?: Array<{
        message?: {
          chat?: { id?: number; title?: string; username?: string; first_name?: string; type?: string };
        };
        channel_post?: {
          chat?: { id?: number; title?: string; username?: string; first_name?: string; type?: string };
        };
      }>;
    };

    if (!data.ok) {
      return { ok: false, chats: [], error: data.description ?? 'خطا در دریافت پیام‌های ربات.' };
    }

    const seen = new Map<string, DiscoveredChat>();
    for (const upd of data.result ?? []) {
      const chat = upd.message?.chat ?? upd.channel_post?.chat;
      if (!chat || typeof chat.id !== 'number') continue;
      const idStr = String(chat.id);
      const title =
        chat.title ??
        (chat.username ? `@${chat.username}` : chat.first_name ?? `Chat ${idStr}`);
      seen.set(idStr, { id: idStr, title, type: chat.type ?? 'private' });
    }

    return { ok: true, chats: Array.from(seen.values()) };
  } catch {
    return { ok: false, chats: [], error: 'خطا در ارتباط با API تلگرام.' };
  }
}

export function formatSignalMessageFa(signal: Sp2lSignal): string {
  const isBuy = signal.direction === 'BULLISH';
  const dirTitle = isBuy ? 'سیگنال خرید (BUY) — طلا' : 'سیگنال فروش (SELL) — طلا';
  const symbolInfo = SYMBOL_LABELS[signal.symbol];
  const pbLabel = PULLBACK_LABELS[signal.pullbackType];
  const timeStr = new Date(signal.time * 1000).toLocaleString('fa-IR', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const entryTag =
    signal.entryNumber > 1 ? `ورود مجدد شماره ${signal.entryNumber}` : 'ورود اول پس از بریک‌اوت';
  const ibLine = signal.usedInsideBar
    ? `\nاستثنای اینساید بار: بله (${signal.insideBarCount} کندل)`
    : '';

  return [
    `${isBuy ? '🟢' : '🔴'} ${dirTitle}`,
    `نماد: ${symbolInfo.code} | تایم‌فریم: ${signal.timeframe}`,
    `استراتژی: EMA 20 + SP2L (${entryTag})`,
    `────────────────────`,
    `قیمت ورود: $${signal.entryPrice.toFixed(2)}`,
    `حد ضرر (SL): $${signal.stopLoss.toFixed(2)}`,
    `حد سود ۱ (1:1.5): $${signal.takeProfit1.toFixed(2)}`,
    `حد سود ۲ (1:2.0): $${signal.takeProfit2.toFixed(2)}`,
    `حد سود ۳ (1:3.0): $${signal.takeProfit3.toFixed(2)}`,
    `────────────────────`,
    `نوع پول‌بک: ${pbLabel}`,
    `کندل‌های بدون تماس قبل پول‌بک: ${signal.separationCountBeforePullback} کندل`,
    `مقدار EMA 20: $${signal.emaAtSignal.toFixed(2)}`,
    `فاصله SL تا EMA 20: $${signal.slDistanceToEma.toFixed(2)}`,
    `میزان ریسک: $${signal.riskUsd.toFixed(2)}${ibLine}`,
    `زمان کندل (تهران): ${timeStr}`,
  ].join('\n');
}

export async function sendTelegramText(
  chatId: string,
  text: string,
  options?: { isTest?: boolean }
): Promise<{ ok: boolean; status: 'SENT' | 'SKIPPED_NO_TOKEN' | 'SKIPPED_NO_CHAT' | 'FAILED'; detail: string }> {
  const token = getBotToken();
  if (!token) {
    return {
      ok: false,
      status: 'SKIPPED_NO_TOKEN',
      detail: 'توکن TELEGRAM_BOT_TOKEN در Secrets سرور تنظیم نشده است.',
    };
  }

  const trimmedChat = chatId.trim();
  if (!trimmedChat || !isValidChatId(trimmedChat)) {
    return {
      ok: false,
      status: 'SKIPPED_NO_CHAT',
      detail: 'شناسه چت تلگرام (Chat ID) معتبر نیست یا تنظیم نشده است.',
    };
  }

  if (isBotOwnChatId(trimmedChat)) {
    return {
      ok: false,
      status: 'FAILED',
      detail:
        'شناسه چت واردشده متعلق به خود ربات است؛ ربات نمی‌تواند به خودش پیام بدهد. از دکمه «شناسایی خودکار Chat ID» استفاده کنید.',
    };
  }

  if (options?.isTest) {
    const now = Date.now();
    if (now - lastTestSentAt < 4_000) {
      return {
        ok: false,
        status: 'FAILED',
        detail: 'لطفاً ۴ ثانیه صبر کنید و سپس دوباره پیام تست ارسال کنید.',
      };
    }
    lastTestSentAt = now;
  }

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: trimmedChat,
          text,
          disable_web_page_preview: true,
        }),
      }
    );
    const payload = (await res.json()) as { ok?: boolean; description?: string };
    if (res.ok && payload.ok) {
      return { ok: true, status: 'SENT', detail: 'پیام با موفقیت به تلگرام ارسال شد.' };
    }
    const desc = payload.description ?? '';
    let friendlyDetail = desc || `خطای سرور تلگرام (${res.status})`;
    if (desc.includes("can't send messages to the bot")) {
      friendlyDetail =
        'شناسه چت واردشده متعلق به خود ربات است؛ باید Chat ID شخصی خودتان را تنظیم کنید.';
    } else if (desc.includes('chat not found')) {
      friendlyDetail =
        'چت مورد نظر یافت نشد. ابتدا در تلگرام به ربات خود پیام /start بفرستید.';
    }
    return {
      ok: false,
      status: 'FAILED',
      detail: friendlyDetail,
    };
  } catch {
    return {
      ok: false,
      status: 'FAILED',
      detail: 'خطا در اتصال به سرور تلگرام.',
    };
  }
}

export async function sendTelegramPhoto(
  chatId: string,
  pngBuffer: Buffer,
  caption: string
): Promise<{ ok: boolean; status: 'SENT' | 'SKIPPED_NO_TOKEN' | 'SKIPPED_NO_CHAT' | 'FAILED'; detail: string }> {
  const token = getBotToken();
  if (!token) {
    return {
      ok: false,
      status: 'SKIPPED_NO_TOKEN',
      detail: 'توکن TELEGRAM_BOT_TOKEN در Secrets سرور تنظیم نشده است.',
    };
  }

  const trimmedChat = chatId.trim();
  if (!trimmedChat || !isValidChatId(trimmedChat)) {
    return {
      ok: false,
      status: 'SKIPPED_NO_CHAT',
      detail: 'شناسه چت تلگرام (Chat ID) معتبر نیست یا تنظیم نشده است.',
    };
  }

  if (isBotOwnChatId(trimmedChat)) {
    return {
      ok: false,
      status: 'FAILED',
      detail:
        'شناسه چت واردشده متعلق به خود ربات است؛ ربات نمی‌تواند به خودش پیام بدهد. از دکمه «شناسایی خودکار Chat ID» استفاده کنید.',
    };
  }

  try {
    const form = new FormData();
    form.append('chat_id', trimmedChat);
    form.append('caption', caption.slice(0, 1020));
    form.append('photo', new Blob([new Uint8Array(pngBuffer)], { type: 'image/png' }), 'gold-signal.png');

    const res = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(token)}/sendPhoto`,
      {
        method: 'POST',
        body: form,
      }
    );
    const payload = (await res.json()) as { ok?: boolean; description?: string };
    if (res.ok && payload.ok) {
      return { ok: true, status: 'SENT', detail: 'تصویر چارت و سیگنال با موفقیت به تلگرام ارسال شد.' };
    }

    // Fallback to plain text if Telegram rejects photo for any reason
    const fallback = await sendTelegramText(trimmedChat, caption);
    if (fallback.ok) {
      return { ok: true, status: 'SENT', detail: 'سیگنال متنی با موفقیت ارسال شد.' };
    }

    const desc = payload.description ?? '';
    return {
      ok: false,
      status: 'FAILED',
      detail: desc || `خطای سرور تلگرام (${res.status})`,
    };
  } catch {
    return await sendTelegramText(trimmedChat, caption);
  }
}
