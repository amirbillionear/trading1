import { Resvg } from '@resvg/resvg-js';
import fs from 'node:fs';
import type { Candle, PullbackType, Sp2lSignal } from '../src/shared/types.ts';

const PULLBACK_SHORT_EN: Record<PullbackType, string> = {
  EXACT: 'EXACT TOUCH',
  GAP: 'NEAR GAP',
  PENETRATION_WICK: 'WICK PENETRATION',
  PENETRATION_BODY: 'BODY PENETRATION (1-BAR)',
};

const FONT_CANDIDATES = [
  '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Medium.ttf',
  '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
];

const AVAILABLE_FONT_FILES = FONT_CANDIDATES.filter((p) => {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
});

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatTehranClockEn(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Tehran',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatTehranDateEn(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleString('en-GB', {
    timeZone: 'Asia/Tehran',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * Renders a crisp 1200x640 TradingView-style PNG chart snapshot highlighting
 * the exact signal candle, entry point, EMA 20 curve, pullback candle, SL, and TP1/TP2.
 */
export function renderSignalChartPng(
  candles: Candle[],
  emaSeries: Array<{ time: number; value: number }>,
  signal: Sp2lSignal,
  emaPeriod: number
): Buffer {
  const W = 1200;
  const H = 640;
  const padLeft = 24;
  const padRight = 108;
  const padTop = 68;
  const padBottom = 48;
  const plotW = W - padLeft - padRight;
  const plotH = H - padTop - padBottom;

  // Slice a focused window around the signal candle (36 candles before, up to 14 after)
  const sigIdx = Math.max(0, Math.min(candles.length - 1, signal.candleIndex));
  const startIdx = Math.max(0, sigIdx - 36);
  const endIdx = Math.min(candles.length - 1, sigIdx + 14);
  const slice = candles.slice(startIdx, endIdx + 1);
  const localSigIdx = sigIdx - startIdx;

  // Locate pullback candle index in slice
  const localPbIdx = slice.findIndex((c) => c.time === signal.pullbackTime);

  const emaByTime = new Map<number, number>();
  for (const pt of emaSeries) {
    emaByTime.set(pt.time, pt.value);
  }

  // Compute Y bounds including candles, EMA, Entry, SL, TP1, TP2
  let minP = Math.min(signal.entryPrice, signal.stopLoss, signal.takeProfit1, signal.takeProfit2);
  let maxP = Math.max(signal.entryPrice, signal.stopLoss, signal.takeProfit1, signal.takeProfit2);
  for (const c of slice) {
    if (c.low < minP) minP = c.low;
    if (c.high > maxP) maxP = c.high;
    const e = emaByTime.get(c.time);
    if (e !== undefined) {
      if (e < minP) minP = e;
      if (e > maxP) maxP = e;
    }
  }
  const span = Math.max(maxP - minP, 1);
  minP -= span * 0.1;
  maxP += span * 0.1;
  const finalSpan = maxP - minP;

  const totalSlots = Math.max(slice.length + 3, 20);
  const stepX = plotW / totalSlots;
  const candleW = Math.max(4, Math.min(14, stepX * 0.62));

  const xAt = (idx: number) => padLeft + (idx + 0.5) * stepX;
  const yAt = (price: number) => padTop + ((maxP - price) / finalSpan) * plotH;

  const isBuy = signal.direction === 'BULLISH';
  const entryX = xAt(localSigIdx);
  const entryY = yAt(signal.entryPrice);
  const slY = yAt(signal.stopLoss);
  const tp1Y = yAt(signal.takeProfit1);
  const tp2Y = yAt(signal.takeProfit2);

  // Build grid lines (6 horizontal price levels)
  const gridParts: string[] = [];
  const priceLevels = 6;
  for (let i = 0; i <= priceLevels; i++) {
    const ratio = i / priceLevels;
    const p = maxP - ratio * finalSpan;
    const y = padTop + ratio * plotH;
    gridParts.push(
      `<line x1="${padLeft}" y1="${y.toFixed(1)}" x2="${W - padRight}" y2="${y.toFixed(1)}" stroke="#182235" stroke-width="1"/>`,
      `<text x="${W - padRight + 10}" y="${(y + 4).toFixed(1)}" fill="#7C8BA1" font-family="JetBrains Mono, DejaVu Sans, monospace" font-size="11">${p.toFixed(2)}</text>`
    );
  }

  // Vertical time grid every ~8 candles
  const timeTicks: string[] = [];
  const tickStep = Math.max(1, Math.floor(slice.length / 7));
  for (let i = 0; i < slice.length; i += tickStep) {
    const x = xAt(i);
    const label = formatTehranClockEn(slice[i].time);
    timeTicks.push(
      `<line x1="${x.toFixed(1)}" y1="${padTop}" x2="${x.toFixed(1)}" y2="${H - padBottom}" stroke="#141D2E" stroke-width="1"/>`,
      `<text x="${x.toFixed(1)}" y="${H - padBottom + 20}" text-anchor="middle" fill="#7C8BA1" font-family="JetBrains Mono, DejaVu Sans, monospace" font-size="11">${escapeXml(label)}</text>`
    );
  }

  // Risk & Reward shaded zones starting from the Entry candle to the right edge
  const zoneX = entryX;
  const zoneW = Math.max(30, W - padRight - zoneX);
  const riskTop = Math.min(entryY, slY);
  const riskH = Math.max(2, Math.abs(slY - entryY));
  const rewardTop = Math.min(entryY, tp2Y);
  const rewardH = Math.max(2, Math.abs(tp2Y - entryY));

  const zonesSvg = `
    <rect x="${zoneX.toFixed(1)}" y="${riskTop.toFixed(1)}" width="${zoneW.toFixed(1)}" height="${riskH.toFixed(1)}" fill="#EF4444" fill-opacity="0.10"/>
    <rect x="${zoneX.toFixed(1)}" y="${rewardTop.toFixed(1)}" width="${zoneW.toFixed(1)}" height="${rewardH.toFixed(1)}" fill="#22C55E" fill-opacity="0.10"/>
  `;

  // Highlight vertical column on Pullback and SP2L Entry candle
  let highlightCols = `<rect x="${(entryX - stepX * 0.5).toFixed(1)}" y="${padTop}" width="${stepX.toFixed(1)}" height="${plotH}" fill="${isBuy ? '#22C55E' : '#EF4444'}" fill-opacity="0.09"/>`;
  if (localPbIdx >= 0 && localPbIdx !== localSigIdx) {
    const pbX = xAt(localPbIdx);
    highlightCols += `<rect x="${(pbX - stepX * 0.5).toFixed(1)}" y="${padTop}" width="${stepX.toFixed(1)}" height="${plotH}" fill="#D4A843" fill-opacity="0.09"/>`;
  }

  // Candles SVG
  const candlesSvg: string[] = [];
  for (let i = 0; i < slice.length; i++) {
    const c = slice[i];
    const x = xAt(i);
    const isUp = c.close >= c.open;
    const color = isUp ? '#16A34A' : '#DC2626';
    const wickColor = isUp ? '#22C55E' : '#EF4444';
    const yHigh = yAt(c.high);
    const yLow = yAt(c.low);
    const yOpen = yAt(c.open);
    const yClose = yAt(c.close);
    const bodyTop = Math.min(yOpen, yClose);
    const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
    const isEntryBar = i === localSigIdx;

    candlesSvg.push(
      `<line x1="${x.toFixed(1)}" y1="${yHigh.toFixed(1)}" x2="${x.toFixed(1)}" y2="${yLow.toFixed(1)}" stroke="${wickColor}" stroke-width="${isEntryBar ? 2 : 1.4}"/>`,
      `<rect x="${(x - candleW / 2).toFixed(1)}" y="${bodyTop.toFixed(1)}" width="${candleW.toFixed(1)}" height="${bodyH.toFixed(1)}" fill="${color}" stroke="${isEntryBar ? '#F8FAFC' : wickColor}" stroke-width="${isEntryBar ? 1.4 : 0.6}" rx="1"/>`
    );
  }

  // EMA 20 Polyline
  const emaPoints: string[] = [];
  for (let i = 0; i < slice.length; i++) {
    const val = emaByTime.get(slice[i].time);
    if (val !== undefined) {
      emaPoints.push(`${xAt(i).toFixed(1)},${yAt(val).toFixed(1)}`);
    }
  }
  const emaSvg =
    emaPoints.length > 1
      ? `<polyline points="${emaPoints.join(' ')}" fill="none" stroke="#E5B952" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`
      : '';

  // Helper to render horizontal price line + right-axis price tag
  const levelLine = (
    y: number,
    price: number,
    tag: string,
    color: string,
    dash: string,
    textColor = '#0B0F17'
  ) => {
    const clampedY = Math.max(padTop + 10, Math.min(H - padBottom - 10, y));
    return `
      <line x1="${zoneX.toFixed(1)}" y1="${y.toFixed(1)}" x2="${W - padRight}" y2="${y.toFixed(1)}" stroke="${color}" stroke-width="1.5" stroke-dasharray="${dash}"/>
      <rect x="${W - padRight + 4}" y="${(clampedY - 10).toFixed(1)}" width="${padRight - 10}" height="20" rx="3" fill="${color}"/>
      <text x="${W - padRight + 10}" y="${(clampedY + 4).toFixed(1)}" fill="${textColor}" font-family="JetBrains Mono, DejaVu Sans, monospace" font-size="10.5" font-weight="700">${escapeXml(tag)} ${price.toFixed(2)}</text>
    `;
  };

  // Pullback marker annotation
  let pbMarkerSvg = '';
  if (localPbIdx >= 0) {
    const pbCandle = slice[localPbIdx];
    const pbX = xAt(localPbIdx);
    const pbY = isBuy ? yAt(pbCandle.low) + 18 : yAt(pbCandle.high) - 12;
    pbMarkerSvg = `
      <circle cx="${pbX.toFixed(1)}" cy="${(isBuy ? yAt(pbCandle.low) : yAt(pbCandle.high)).toFixed(1)}" r="4" fill="#E5B952" stroke="#0B0F17" stroke-width="1.5"/>
      <text x="${pbX.toFixed(1)}" y="${pbY.toFixed(1)}" text-anchor="middle" fill="#E5B952" font-family="JetBrains Mono, DejaVu Sans, monospace" font-size="11" font-weight="700">PB</text>
    `;
  }

  // Exact Entry Point marker + glowing target circle + callout arrow
  const arrowY = isBuy ? yAt(slice[localSigIdx].low) + 22 : yAt(slice[localSigIdx].high) - 22;
  const arrowPath = isBuy
    ? `M ${entryX} ${arrowY - 10} L ${entryX - 7} ${arrowY + 2} L ${entryX + 7} ${arrowY + 2} Z`
    : `M ${entryX} ${arrowY + 10} L ${entryX - 7} ${arrowY - 2} L ${entryX + 7} ${arrowY - 2} Z`;

  const entryLabelY = isBuy ? arrowY + 18 : arrowY - 10;
  const entryColor = isBuy ? '#22C55E' : '#EF4444';

  const entryMarkerSvg = `
    <circle cx="${entryX.toFixed(1)}" cy="${entryY.toFixed(1)}" r="9" fill="${entryColor}" fill-opacity="0.25"/>
    <circle cx="${entryX.toFixed(1)}" cy="${entryY.toFixed(1)}" r="4.5" fill="#FFFFFF" stroke="${entryColor}" stroke-width="2.5"/>
    <path d="${arrowPath}" fill="${entryColor}"/>
    <rect x="${(entryX - 66).toFixed(1)}" y="${(entryLabelY - 12).toFixed(1)}" width="132" height="20" rx="4" fill="#0B0F17" stroke="${entryColor}" stroke-width="1.2"/>
    <text x="${entryX.toFixed(1)}" y="${(entryLabelY + 2).toFixed(1)}" text-anchor="middle" fill="${entryColor}" font-family="JetBrains Mono, DejaVu Sans, monospace" font-size="11" font-weight="700">${isBuy ? 'BUY' : 'SELL'} ${signal.entryPrice.toFixed(2)}</text>
  `;

  // Header metadata (pure clean ASCII/numbers for razor-sharp rendering)
  const dirBanner = isBuy ? 'BUY SP2L' : 'SELL SP2L';
  const entryTag = signal.entryNumber > 1 ? `RE-ENTRY #${signal.entryNumber}` : 'ENTRY #1';
  const ibTag = signal.usedInsideBar ? ' + INSIDE BAR' : '';
  const pbTag = PULLBACK_SHORT_EN[signal.pullbackType];
  const dateStr = formatTehranDateEn(signal.time);

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#0B0F17"/>
  <rect x="${padLeft}" y="${padTop}" width="${plotW}" height="${plotH}" fill="#0E1420" stroke="#1E293B" stroke-width="1"/>

  <!-- Top Header Strip -->
  <rect x="0" y="0" width="${W}" height="52" fill="#111827"/>
  <line x1="0" y1="52" x2="${W}" y2="52" stroke="#1F2937" stroke-width="1"/>

  <rect x="24" y="13" width="102" height="26" rx="4" fill="${entryColor}"/>
  <text x="75" y="30" text-anchor="middle" fill="#0B0F17" font-family="JetBrains Mono, DejaVu Sans, monospace" font-size="13" font-weight="700">${escapeXml(dirBanner)}</text>

  <text x="142" y="31" fill="#F1F5F9" font-family="JetBrains Mono, DejaVu Sans, monospace" font-size="14" font-weight="700">${escapeXml(signal.symbol)} · ${escapeXml(signal.timeframe)}</text>
  <text x="340" y="30" fill="#E5B952" font-family="JetBrains Mono, DejaVu Sans, monospace" font-size="12" font-weight="700">EMA ${emaPeriod}: ${signal.emaAtSignal.toFixed(2)}</text>
  <text x="510" y="30" fill="#94A3B8" font-family="JetBrains Mono, DejaVu Sans, monospace" font-size="11.5">${escapeXml(pbTag)} · ${escapeXml(entryTag)}${escapeXml(ibTag)}</text>
  <text x="${W - 24}" y="30" text-anchor="end" fill="#CBD5E1" font-family="JetBrains Mono, DejaVu Sans, monospace" font-size="11.5">${escapeXml(dateStr)} IRST</text>

  <!-- Plot Grid & Highlights -->
  ${gridParts.join('\n  ')}
  ${timeTicks.join('\n  ')}
  ${highlightCols}
  ${zonesSvg}

  <!-- Price Action & EMA 20 -->
  ${candlesSvg.join('\n  ')}
  ${emaSvg}

  <!-- Signal Entry / SL / TP Lines -->
  ${levelLine(tp2Y, signal.takeProfit2, 'TP2', '#16A34A', '6,4', '#FFFFFF')}
  ${levelLine(tp1Y, signal.takeProfit1, 'TP1', '#22C55E', '3,4', '#0B0F17')}
  ${levelLine(slY, signal.stopLoss, 'SL', '#EF4444', '0', '#FFFFFF')}
  ${levelLine(entryY, signal.entryPrice, 'IN', '#F8FAFC', '5,3', '#0B0F17')}

  <!-- Pullback & Entry Point Markers -->
  ${pbMarkerSvg}
  ${entryMarkerSvg}

  <!-- Bottom Legend Footer -->
  <text x="${padLeft}" y="${H - 12}" fill="#64748B" font-family="JetBrains Mono, DejaVu Sans, monospace" font-size="10.5">ENTRY: $${signal.entryPrice.toFixed(2)}  |  SL: $${signal.stopLoss.toFixed(2)}  |  TP1: $${signal.takeProfit1.toFixed(2)}  |  TP2: $${signal.takeProfit2.toFixed(2)}  |  RISK: $${signal.riskUsd.toFixed(2)}  |  SEP: ${signal.separationCountBeforePullback} BARS</text>
</svg>`.trim();

  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: W },
    font: {
      fontFiles: AVAILABLE_FONT_FILES,
      loadSystemFonts: AVAILABLE_FONT_FILES.length === 0,
      defaultFontFamily: 'JetBrains Mono',
    },
  });

  return Buffer.from(resvg.render().asPng());
}
