#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, '_data', 'fx_radar.json');

export const TARGET_CURRENCIES = [
  {
    code: 'USD',
    name: '美元',
    region: '美区',
    symbol: '$',
    unit: 1,
    unit_label: '1 USD',
    decimals: 4
  },
  {
    code: 'TRY',
    name: '土耳其里拉',
    region: '土区',
    symbol: '₺',
    unit: 100,
    unit_label: '100 TRY',
    decimals: 4
  },
  {
    code: 'JPY',
    name: '日元',
    region: '日区',
    symbol: '¥',
    unit: 100,
    unit_label: '100 JPY',
    decimals: 4
  },
  {
    code: 'IDR',
    name: '印尼盾',
    region: '印尼区',
    symbol: 'Rp ',
    unit: 10000,
    unit_label: '10,000 IDR',
    decimals: 4
  }
];

export const WINDOW_DAYS = 180;
const FRANKFURTER_BASE_URL = 'https://api.frankfurter.dev/v1';

function round(value, decimals = 4) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function formatIsoDate(date) {
  return date.toISOString().slice(0, 10);
}

export function computeCrossRateToCny(eurRates, targetCode) {
  const cny = Number(eurRates && eurRates.CNY);
  const target = targetCode === 'EUR' ? 1 : Number(eurRates && eurRates[targetCode]);
  if (!Number.isFinite(cny) || cny <= 0 || !Number.isFinite(target) || target <= 0) {
    return null;
  }
  return cny / target;
}

function findLookbackRate(history, latestDateStr, daysBack) {
  if (!history.length) return null;
  const latestMs = Date.parse(latestDateStr + 'T00:00:00Z');
  const targetMs = latestMs - daysBack * 86400000;
  let candidate = history[0][1];
  for (let i = 0; i < history.length; i += 1) {
    const pointMs = Date.parse(history[i][0] + 'T00:00:00Z');
    if (pointMs <= targetMs) {
      candidate = history[i][1];
    } else {
      break;
    }
  }
  return candidate;
}

export function pctChange(current, previous) {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return 0;
  return round(((current - previous) / previous) * 100, 2);
}

export function classifyFxSignal(percentile) {
  if (percentile <= 30) {
    return { level: 'low', label: '半年低位 · 适合购汇/续费' };
  }
  if (percentile >= 70) {
    return { level: 'high', label: '半年偏高 · 按需兑换' };
  }
  return { level: 'mid', label: '区间中性 · 正常续费' };
}

export function summarizeCurrencySeries(meta, history) {
  if (!Array.isArray(history) || history.length === 0) {
    throw new Error(`Empty FX history for ${meta.code}`);
  }
  const sorted = history
    .filter((entry) => Array.isArray(entry) && entry.length === 2 && Number.isFinite(entry[1]) && entry[1] > 0)
    .sort((a, b) => a[0].localeCompare(b[0]));

  if (!sorted.length) {
    throw new Error(`No valid FX points for ${meta.code}`);
  }

  const latestPoint = sorted[sorted.length - 1];
  const prevPoint = sorted.length >= 2 ? sorted[sorted.length - 2] : latestPoint;
  const latestRate = latestPoint[1];
  const latestDate = latestPoint[0];

  const rates = sorted.map(([, rate]) => rate);
  const sortedRates = [...rates].sort((a, b) => a - b);
  const minRate = sortedRates[0];
  const maxRate = sortedRates[sortedRates.length - 1];
  const midIdx = Math.floor(sortedRates.length / 2);
  const medianRate =
    sortedRates.length % 2 === 1
      ? sortedRates[midIdx]
      : (sortedRates[midIdx - 1] + sortedRates[midIdx]) / 2;

  let minDate = latestDate;
  let maxDate = latestDate;
  sorted.forEach(([date, rate]) => {
    if (rate === minRate) minDate = date;
    if (rate === maxRate) maxDate = date;
  });

  const spread = maxRate - minRate;
  const percentile = spread > 1e-9 ? Math.round(((latestRate - minRate) / spread) * 100) : 50;
  const signal = classifyFxSignal(percentile);

  const rate7d = findLookbackRate(sorted, latestDate, 7);
  const rate30d = findLookbackRate(sorted, latestDate, 30);
  const firstRate = sorted[0][1];

  return {
    code: meta.code,
    name: meta.name,
    region: meta.region,
    symbol: meta.symbol,
    unit: meta.unit,
    unit_label: meta.unit_label,
    rate_cny: round(latestRate, 8),
    display_rate: round(latestRate * meta.unit, meta.decimals),
    prev_display_rate: round(prevPoint[1] * meta.unit, meta.decimals),
    change_1d_pct: pctChange(latestRate, prevPoint[1]),
    change_7d_pct: pctChange(latestRate, rate7d),
    change_30d_pct: pctChange(latestRate, rate30d),
    change_180d_pct: pctChange(latestRate, firstRate),
    min_180d: round(minRate * meta.unit, meta.decimals),
    min_180d_rate_cny: round(minRate, 8),
    min_180d_date: minDate,
    max_180d: round(maxRate * meta.unit, meta.decimals),
    max_180d_rate_cny: round(maxRate, 8),
    max_180d_date: maxDate,
    median_180d: round(medianRate * meta.unit, meta.decimals),
    percentile,
    signal_level: signal.level,
    signal_label: signal.label,
    points_count: sorted.length,
    history: sorted.map(([date, rate]) => [date, round(rate, 8)])
  };
}

export function buildFxSnapshot(rawSeries, now = new Date()) {
  const rateMap = rawSeries && rawSeries.rates ? rawSeries.rates : {};
  const dates = Object.keys(rateMap).sort();
  if (dates.length < 5) {
    throw new Error(`Insufficient ECB trading days returned: ${dates.length}`);
  }

  const currencies = {};
  TARGET_CURRENCIES.forEach((meta) => {
    const series = [];
    dates.forEach((date) => {
      const rate = computeCrossRateToCny(rateMap[date], meta.code);
      if (rate !== null) {
        series.push([date, rate]);
      }
    });
    currencies[meta.code] = summarizeCurrencySeries(meta, series);
  });

  const asOf = dates[dates.length - 1];
  return {
    schema_version: 1,
    as_of: asOf,
    window_start: dates[0],
    window_days: WINDOW_DAYS,
    trading_days: dates.length,
    updated_at: now.toISOString(),
    source: 'ECB via Frankfurter',
    source_url: 'https://www.frankfurter.app/',
    currencies
  };
}

export function shouldPersistFxSnapshot(prevSnapshot, nextSnapshot, force = false) {
  if (force || !prevSnapshot) {
    return { persist: true, reason: force ? 'forced' : 'initial' };
  }
  if (prevSnapshot.as_of !== nextSnapshot.as_of) {
    return { persist: true, reason: 'new-trading-day' };
  }
  for (const meta of TARGET_CURRENCIES) {
    const prevRate = prevSnapshot.currencies && prevSnapshot.currencies[meta.code] && prevSnapshot.currencies[meta.code].rate_cny;
    const nextRate = nextSnapshot.currencies && nextSnapshot.currencies[meta.code] && nextSnapshot.currencies[meta.code].rate_cny;
    if (prevRate !== nextRate) {
      return { persist: true, reason: `rate-updated-${meta.code}` };
    }
  }
  return { persist: false, reason: 'unchanged' };
}

export async function fetchFrankfurterSeries(now = new Date(), fetchImpl = globalThis.fetch) {
  const endDate = formatIsoDate(now);
  const start = new Date(now.getTime() - WINDOW_DAYS * 86400000);
  const startDate = formatIsoDate(start);
  const symbols = ['CNY', ...TARGET_CURRENCIES.map((c) => c.code)].join(',');
  const url = `${FRANKFURTER_BASE_URL}/${startDate}..${endDate}?base=EUR&symbols=${symbols}`;

  const response = await fetchImpl(url, {
    headers: {
      accept: 'application/json',
      'user-agent': 'sohod-blog-fx-radar/1.0'
    }
  });
  if (!response.ok) {
    throw new Error(`Frankfurter API failed with HTTP ${response.status}`);
  }
  return response.json();
}

export async function syncFxRadar({ force = false, outputPath = OUTPUT_PATH } = {}) {
  let prevSnapshot = null;
  if (fs.existsSync(outputPath)) {
    try {
      prevSnapshot = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
    } catch {
      prevSnapshot = null;
    }
  }

  const now = new Date();
  const rawSeries = await fetchFrankfurterSeries(now);
  const nextSnapshot = buildFxSnapshot(rawSeries, now);
  const decision = shouldPersistFxSnapshot(prevSnapshot, nextSnapshot, force);

  if (decision.persist) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(nextSnapshot, null, 2) + '\n', 'utf8');
  }

  return {
    persisted: decision.persist,
    reason: decision.reason,
    asOf: nextSnapshot.as_of,
    tradingDays: nextSnapshot.trading_days,
    rates: Object.fromEntries(
      TARGET_CURRENCIES.map((meta) => [meta.code, nextSnapshot.currencies[meta.code].display_rate])
    )
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const force = process.argv.includes('--force');
  syncFxRadar({ force })
    .then((summary) => {
      console.log(
        `[sync-fx-radar] persisted=${summary.persisted} reason=${summary.reason} as_of=${summary.asOf} days=${summary.tradingDays} USD=${summary.rates.USD} TRY100=${summary.rates.TRY} JPY100=${summary.rates.JPY} IDR10K=${summary.rates.IDR}`
      );
    })
    .catch((error) => {
      console.error('[sync-fx-radar] failed:', error);
      process.exitCode = 1;
    });
}
