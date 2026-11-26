import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { analyzeEmaSp2l } from './src/shared/emaSp2lEngine.ts';
import type {
  AlertLogEntry,
  AnalysisResult,
  BotRuntimeSnapshot,
  Candle,
  Sp2lSignal,
  StrategyConfig,
} from './src/shared/types.ts';
import { DEFAULT_STRATEGY_CONFIG } from './src/shared/types.ts';
import { fetchGoldCandles, isValidSymbol, isValidTimeframe } from './server/marketData.ts';
import {
  discoverTelegramChats,
  formatSignalMessageFa,
  getEnvDefaultChatId,
  getTelegramStatus,
  isBotOwnChatId,
  isValidChatId,
  sendTelegramPhoto,
  sendTelegramText,
} from './server/telegram.ts';
import { renderSignalChartPng } from './server/chartSnapshot.ts';

const PORT = Number(process.env.PORT) || 3000;
const STATE_FILE = path.resolve(process.cwd(), '.bot-state.json');

interface PersistedState {
  running: boolean;
  chatId: string;
  config: StrategyConfig;
  alertedSignalIds: string[];
  alertLogs: AlertLogEntry[];
}

function clampNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

function sanitizeConfig(raw: Partial<StrategyConfig>, base: StrategyConfig): StrategyConfig {
  return {
    symbol: isValidSymbol(raw.symbol) ? raw.symbol : base.symbol,
    timeframe: isValidTimeframe(raw.timeframe) ? raw.timeframe : base.timeframe,
    emaPeriod: Math.round(clampNumber(raw.emaPeriod, 5, 200, base.emaPeriod)),
    minSeparationCandles: Math.round(
      clampNumber(raw.minSeparationCandles, 1, 10, base.minSeparationCandles)
    ),
    allowExactPullback:
      typeof raw.allowExactPullback === 'boolean'
        ? raw.allowExactPullback
        : base.allowExactPullback,
    allowGapPullback:
      typeof raw.allowGapPullback === 'boolean' ? raw.allowGapPullback : base.allowGapPullback,
    allowPenetrationPullback:
      typeof raw.allowPenetrationPullback === 'boolean'
        ? raw.allowPenetrationPullback
        : base.allowPenetrationPullback,
    maxGapRangeMultiplier: Number(
      clampNumber(raw.maxGapRangeMultiplier, 0.2, 2.5, base.maxGapRangeMultiplier).toFixed(2)
    ),
    exactTouchRangeMultiplier: Number(
      clampNumber(raw.exactTouchRangeMultiplier, 0.05, 0.5, base.exactTouchRangeMultiplier).toFixed(
        2
      )
    ),
    allowInsideBarException:
      typeof raw.allowInsideBarException === 'boolean'
        ? raw.allowInsideBarException
        : base.allowInsideBarException,
    maxInsideBars: Math.round(clampNumber(raw.maxInsideBars, 1, 3, base.maxInsideBars)),
    sp2lTriggerMode:
      raw.sp2lTriggerMode === 'CLOSE_BREAK' || raw.sp2lTriggerMode === 'WICK_AND_DIRECTIONAL_CLOSE'
        ? raw.sp2lTriggerMode
        : base.sp2lTriggerMode,
    allowReentry:
      typeof raw.allowReentry === 'boolean' ? raw.allowReentry : base.allowReentry,
    alertOnCandleClose:
      typeof raw.alertOnCandleClose === 'boolean'
        ? raw.alertOnCandleClose
        : base.alertOnCandleClose,
  };
}

function loadState(): PersistedState {
  const defaultState: PersistedState = {
    running: true,
    chatId: getEnvDefaultChatId(),
    config: { ...DEFAULT_STRATEGY_CONFIG },
    alertedSignalIds: [],
    alertLogs: [],
  };

  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Partial<PersistedState>;
      const envChat = getEnvDefaultChatId();
      const savedChat =
        typeof parsed.chatId === 'string' && isValidChatId(parsed.chatId) ? parsed.chatId : '';
      return {
        running: typeof parsed.running === 'boolean' ? parsed.running : true,
        chatId: savedChat || envChat,
        config: sanitizeConfig(parsed.config ?? {}, DEFAULT_STRATEGY_CONFIG),
        alertedSignalIds: Array.isArray(parsed.alertedSignalIds)
          ? parsed.alertedSignalIds.filter((s): s is string => typeof s === 'string').slice(-300)
          : [],
        alertLogs: Array.isArray(parsed.alertLogs) ? parsed.alertLogs.slice(0, 60) : [],
      };
    }
  } catch {
    // Ignore malformed state file and start clean
  }
  return defaultState;
}

const botState = loadState();
const alertedSet = new Set<string>(botState.alertedSignalIds);

function persistState(): void {
  try {
    const payload: PersistedState = {
      running: botState.running,
      chatId: botState.chatId,
      config: botState.config,
      alertedSignalIds: Array.from(alertedSet).slice(-300),
      alertLogs: botState.alertLogs.slice(0, 60),
    };
    fs.writeFileSync(STATE_FILE, JSON.stringify(payload, null, 2), 'utf8');
  } catch {
    // Non-fatal in ephemeral containers
  }
}

let latestCandles: Candle[] = [];
let latestAnalysis: AnalysisResult = analyzeEmaSp2l([], botState.config);
let latestSourceLabel = 'Binance Spot (PAXG/USDT)';
let latestFallbackUsed = false;
let lastPollAt: string | null = null;
let initializedBaseline = false;
let pollInFlight: Promise<void> | null = null;

async function recordAndSendSignal(signal: Sp2lSignal, manual = false): Promise<AlertLogEntry> {
  const message = formatSignalMessageFa(signal);
  let res;
  try {
    const png = renderSignalChartPng(
      latestCandles,
      latestAnalysis.emaSeries,
      signal,
      botState.config.emaPeriod
    );
    res = await sendTelegramPhoto(botState.chatId, png, message);
  } catch {
    res = await sendTelegramText(botState.chatId, message);
  }
  const logEntry: AlertLogEntry = {
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    sentAt: new Date().toISOString(),
    signalId: signal.id,
    direction: signal.direction,
    symbol: signal.symbol,
    timeframe: signal.timeframe,
    entryPrice: signal.entryPrice,
    stopLoss: signal.stopLoss,
    pullbackType: signal.pullbackType,
    entryNumber: signal.entryNumber,
    status: res.status,
    detail: manual ? `ارسال دستی — ${res.detail}` : res.detail,
  };

  botState.alertLogs.unshift(logEntry);
  if (botState.alertLogs.length > 60) {
    botState.alertLogs = botState.alertLogs.slice(0, 60);
  }
  persistState();
  return logEntry;
}

async function pollMarketAndEvaluate(forceRefresh = false): Promise<void> {
  if (pollInFlight) {
    return pollInFlight;
  }
  pollInFlight = (async () => {
    try {
      const result = await fetchGoldCandles(
        botState.config.symbol,
        botState.config.timeframe,
        forceRefresh
      );
      latestCandles = result.candles;
      latestSourceLabel = result.sourceLabel;
      latestFallbackUsed = result.fallbackUsed;
      latestAnalysis = analyzeEmaSp2l(latestCandles, botState.config);
      lastPollAt = new Date().toISOString();

      // Seed historical signal IDs on first boot so we don't spam old historical signals to Telegram
      if (!initializedBaseline) {
        for (const sig of latestAnalysis.signals) {
          alertedSet.add(sig.id);
        }
        initializedBaseline = true;
        persistState();
        return;
      }

      if (!botState.running) return;

      const lastIndex = latestCandles.length - 1;
      for (const sig of latestAnalysis.signals) {
        if (alertedSet.has(sig.id)) continue;

        // Only auto-alert recent signals (last 2 candles)
        const isRecent = sig.candleIndex >= lastIndex - 2;
        if (!isRecent) {
          alertedSet.add(sig.id);
          continue;
        }

        // Respect alertOnCandleClose setting
        if (botState.config.alertOnCandleClose && sig.isLiveCandle) {
          continue;
        }

        alertedSet.add(sig.id);
        await recordAndSendSignal(sig, false);
      }
    } catch (err) {
      console.error('[GoldBot Poll Error]', err instanceof Error ? err.message : err);
    } finally {
      pollInFlight = null;
    }
  })();
  return pollInFlight;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, running: botState.running, lastPollAt });
  });

  // Full live snapshot (candles + EMA20 SP2L analysis + bot status + Telegram status)
  app.get('/api/bot/state', async (req, res) => {
    try {
      const force = req.query.refresh === '1';
      if (latestCandles.length === 0 || force) {
        await pollMarketAndEvaluate(force);
      }
      const telegram = await getTelegramStatus(botState.chatId);
      const snapshot: BotRuntimeSnapshot = {
        running: botState.running,
        lastPollAt,
        dataSourceLabel: latestSourceLabel,
        fallbackUsed: latestFallbackUsed,
        config: botState.config,
        candles: latestCandles,
        analysis: latestAnalysis,
        alertLogs: botState.alertLogs,
        telegram,
      };
      res.json(snapshot);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'خطا در دریافت داده‌های بازار طلا',
      });
    }
  });

  // Toggle server background monitoring
  app.post('/api/bot/toggle', (req, res) => {
    const nextRunning =
      typeof req.body?.running === 'boolean' ? req.body.running : !botState.running;
    botState.running = nextRunning;
    persistState();
    res.json({ running: botState.running });
  });

  // Update strategy parameters (re-fetches if symbol/timeframe changed & recalculates immediately)
  app.put('/api/bot/config', async (req, res) => {
    try {
      const incoming = (req.body ?? {}) as Partial<StrategyConfig>;
      const prevSymbol = botState.config.symbol;
      const prevTf = botState.config.timeframe;
      botState.config = sanitizeConfig(incoming, botState.config);

      const feedChanged =
        botState.config.symbol !== prevSymbol || botState.config.timeframe !== prevTf;

      if (feedChanged) {
        initializedBaseline = false;
        await pollMarketAndEvaluate(true);
      } else {
        latestAnalysis = analyzeEmaSp2l(latestCandles, botState.config);
        // Mark historical signals as already seen so parameter tweaking doesn't flood Telegram
        for (const sig of latestAnalysis.signals) {
          if (!sig.isLiveCandle) {
            alertedSet.add(sig.id);
          }
        }
      }

      persistState();
      const telegram = await getTelegramStatus(botState.chatId);
      res.json({
        running: botState.running,
        lastPollAt,
        dataSourceLabel: latestSourceLabel,
        fallbackUsed: latestFallbackUsed,
        config: botState.config,
        candles: latestCandles,
        analysis: latestAnalysis,
        alertLogs: botState.alertLogs,
        telegram,
      } satisfies BotRuntimeSnapshot);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تنظیمات نامعتبر است.',
      });
    }
  });

  // Update target Telegram Chat ID (non-secret recipient ID)
  app.post('/api/telegram/chat-id', async (req, res) => {
    const rawChatId = typeof req.body?.chatId === 'string' ? req.body.chatId.trim() : '';
    if (rawChatId && !isValidChatId(rawChatId)) {
      res.status(400).json({
        error: 'فرمت Chat ID نامعتبر است (مثال: 123456789 یا -1001234567890 یا @channel).',
      });
      return;
    }
    if (rawChatId && isBotOwnChatId(rawChatId)) {
      res.status(400).json({
        error:
          'این شناسه متعلق به خود ربات است! ربات نمی‌تواند به خودش پیام بدهد. از دکمه «شناسایی خودکار Chat ID» استفاده کنید.',
      });
      return;
    }
    botState.chatId = rawChatId;
    persistState();
    const telegram = await getTelegramStatus(botState.chatId);
    res.json({ ok: true, telegram });
  });

  // Discover recent chats that sent /start to the configured bot (server-side getUpdates)
  app.get('/api/telegram/discover', async (_req, res) => {
    const result = await discoverTelegramChats();
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  // Send test message to Telegram
  app.post('/api/telegram/test', async (_req, res) => {
    const testMessage = [
      '✅ اتصال ربات تحلیل چارت طلا (طلایاب SP2L) برقرار شد.',
      `نماد فعال: ${botState.config.symbol} | تایم‌فریم: ${botState.config.timeframe}`,
      `استراتژی: EMA ${botState.config.emaPeriod} + پول‌بک سه‌گانه + تایید SP2L`,
      `قیمت فعلی طلا: $${latestAnalysis.liveState.currentPrice.toFixed(2)}`,
      `مقدار EMA ${botState.config.emaPeriod}: $${latestAnalysis.liveState.currentEma.toFixed(2)}`,
    ].join('\n');

    const result = await sendTelegramText(botState.chatId, testMessage, { isTest: true });
    res.status(result.ok ? 200 : 400).json(result);
  });

  // Manually send a specific detected signal card to Telegram
  app.post('/api/telegram/send-signal', async (req, res) => {
    const signalId = typeof req.body?.signalId === 'string' ? req.body.signalId : '';
    const found = latestAnalysis.signals.find((s) => s.id === signalId);
    if (!found) {
      res.status(404).json({ ok: false, detail: 'سیگنال مورد نظر یافت نشد.' });
      return;
    }
    const log = await recordAndSendSignal(found, true);
    res.status(log.status === 'SENT' ? 200 : 400).json({
      ok: log.status === 'SENT',
      log,
      alertLogs: botState.alertLogs,
    });
  });

  let lastBacktestSentAt = 0;

  // Send historical detected SP2L signals from now backwards to Telegram for verification
  app.post('/api/telegram/send-backtest', async (req, res) => {
    const now = Date.now();
    if (now - lastBacktestSentAt < 15_000) {
      res.status(429).json({
        ok: false,
        detail: 'لطفاً ۱۵ ثانیه صبر کنید و سپس دوباره تست تاریخچه را اجرا کنید.',
      });
      return;
    }

    if (latestCandles.length === 0) {
      await pollMarketAndEvaluate(true);
    }

    const rawLimit = Number(req.body?.limit ?? 20);
    const limit = Number.isFinite(rawLimit) ? Math.min(25, Math.max(1, Math.round(rawLimit))) : 20;
    const signalsBackwards = [...latestAnalysis.signals].reverse().slice(0, limit);

    if (signalsBackwards.length === 0) {
      res.status(200).json({
        ok: true,
        sentCount: 0,
        totalFound: 0,
        detail: 'هیچ موقعیت واجد شرایطی در کندل‌های اخیر یافت نشد.',
        alertLogs: botState.alertLogs,
      });
      return;
    }

    lastBacktestSentAt = now;

    const headerMsg = [
      `📊 تست تاریخچه استراتژی EMA ${botState.config.emaPeriod} + SP2L`,
      `نماد: ${botState.config.symbol} | تایم‌فریم: ${botState.config.timeframe}`,
      `تعداد موقعیت‌های یافت‌شده (از الان به قبل در ${latestCandles.length} کندل اخیر): ${signalsBackwards.length} سیگنال`,
      `────────────────────`,
      `ترتیب ارسال: از جدیدترین موقعیت به سمت گذشته`,
    ].join('\n');

    const headerRes = await sendTelegramText(botState.chatId, headerMsg);
    if (!headerRes.ok) {
      res.status(400).json({
        ok: false,
        sentCount: 0,
        totalFound: signalsBackwards.length,
        detail: headerRes.detail,
        alertLogs: botState.alertLogs,
      });
      return;
    }

    let sentCount = 0;
    let failedCount = 0;
    for (let i = 0; i < signalsBackwards.length; i++) {
      const sig = signalsBackwards[i];
      await new Promise((r) => setTimeout(r, 650));
      const numberedText = `📌 موقعیت شماره ${i + 1} از ${signalsBackwards.length} (تست تاریخچه)\n\n${formatSignalMessageFa(sig)}`;
      let sendRes;
      try {
        const png = renderSignalChartPng(
          latestCandles,
          latestAnalysis.emaSeries,
          sig,
          botState.config.emaPeriod
        );
        sendRes = await sendTelegramPhoto(botState.chatId, png, numberedText);
      } catch {
        sendRes = await sendTelegramText(botState.chatId, numberedText);
      }
      const logEntry: AlertLogEntry = {
        id: `log-bt-${Date.now()}-${i}`,
        sentAt: new Date().toISOString(),
        signalId: sig.id,
        direction: sig.direction,
        symbol: sig.symbol,
        timeframe: sig.timeframe,
        entryPrice: sig.entryPrice,
        stopLoss: sig.stopLoss,
        pullbackType: sig.pullbackType,
        entryNumber: sig.entryNumber,
        status: sendRes.status,
        detail: `تست تاریخچه #${i + 1} — ${sendRes.detail}`,
      };
      botState.alertLogs.unshift(logEntry);
      if (sendRes.ok) sentCount++;
      else failedCount++;
    }

    if (botState.alertLogs.length > 60) {
      botState.alertLogs = botState.alertLogs.slice(0, 60);
    }
    persistState();

    res.json({
      ok: sentCount > 0,
      sentCount,
      failedCount,
      totalFound: signalsBackwards.length,
      detail: `${sentCount} موقعیت تاریخی از الان به قبل با موفقیت به تلگرام ارسال شد.`,
      alertLogs: botState.alertLogs,
    });
  });

  // Mount Vite middleware in development or static dist in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Gold SP2L Bot Server listening on http://0.0.0.0:${PORT}`);
    // Auto-heal if Chat ID is unset or accidentally set to the bot's own ID
    if (!botState.chatId || isBotOwnChatId(botState.chatId)) {
      void discoverTelegramChats().then((res) => {
        if (res.ok && res.chats.length > 0) {
          const validChat = res.chats.find((c) => !isBotOwnChatId(c.id));
          if (validChat) {
            botState.chatId = validChat.id;
            persistState();
            console.log(`Auto-bound Telegram Chat ID: ${validChat.id} (${validChat.title})`);
          }
        }
      });
    }
    // Initial live fetch + background 10-second scanner
    void pollMarketAndEvaluate(true);
    setInterval(() => {
      void pollMarketAndEvaluate(true);
    }, 10_000);
  });
}

void startServer();
