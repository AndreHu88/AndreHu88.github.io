#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, '_data', 'travel_fx.json');

export const TARGET_TRAVEL_CURRENCIES = [
  { code: 'JPY', name: '日元', country: '日本', symbol: '¥', unit: 100, unit_label: '100 JPY', decimals: 4 },
  { code: 'THB', name: '泰铢', country: '泰国', symbol: '฿', unit: 100, unit_label: '100 THB', decimals: 4 },
  { code: 'SGD', name: '新加坡元', country: '新加坡', symbol: 'S$', unit: 1, unit_label: '1 SGD', decimals: 4 },
  { code: 'MYR', name: '马来西亚林吉特', country: '马来西亚', symbol: 'RM', unit: 1, unit_label: '1 MYR', decimals: 4 },
  { code: 'HKD', name: '港币', country: '中国香港', symbol: 'HK$', unit: 1, unit_label: '1 HKD', decimals: 4 },
  { code: 'KRW', name: '韩元', country: '韩国', symbol: '₩', unit: 1000, unit_label: '1000 KRW', decimals: 4 },
  { code: 'EUR', name: '欧元', country: '欧洲申根', symbol: '€', unit: 1, unit_label: '1 EUR', decimals: 4 },
  { code: 'GBP', name: '英镑', country: '英国', symbol: '£', unit: 1, unit_label: '1 GBP', decimals: 4 },
  { code: 'AUD', name: '澳元', country: '澳大利亚', symbol: 'A$', unit: 1, unit_label: '1 AUD', decimals: 4 },
  { code: 'USD', name: '美元', country: '美国', symbol: '$', unit: 1, unit_label: '1 USD', decimals: 4 }
];

export const WINDOW_DAYS = 180;
const FRANKFURTER_BASE_URL = 'https://api.frankfurter.dev/v1';
const OPEN_ER_API_URL = 'https://open.er-api.com/v6/latest/CNY';
const REQUEST_TIMEOUT_MS = 12000;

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

export function classifyTravelFxSignal(percentile) {
  if (percentile <= 30) {
    return { level: 'low', label: '半年低位 · 适合提前购汇' };
  }
  if (percentile >= 70) {
    return { level: 'high', label: '半年偏高 · 按需分批换' };
  }
  return { level: 'mid', label: '区间中性 · 正常兑换' };
}

export function summarizeCurrencySeries(meta, history) {
  if (!Array.isArray(history) || history.length === 0) {
    throw new Error(`Empty travel FX history for ${meta.code}`);
  }
  const sorted = history
    .filter((entry) => Array.isArray(entry) && entry.length === 2 && Number.isFinite(entry[1]) && entry[1] > 0)
    .sort((a, b) => a[0].localeCompare(b[0]));

  if (!sorted.length) {
    throw new Error(`No valid travel FX points for ${meta.code}`);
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
  const signal = classifyTravelFxSignal(percentile);

  const rate7d = findLookbackRate(sorted, latestDate, 7);
  const rate30d = findLookbackRate(sorted, latestDate, 30);
  const firstRate = sorted[0][1];

  return {
    code: meta.code,
    name: meta.name,
    country: meta.country,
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
    // 保留精简周采样/近 60 点走势以控制内联体积
    history: sorted.map(([date, rate]) => [date, round(rate, 8)])
  };
}

export function parseOpenErApiRates(payload) {
  if (!payload || payload.result !== 'success' || !payload.rates) return null;
  const unix = Number(payload.time_last_update_unix);
  const dt = Number.isFinite(unix) && unix > 0 ? new Date(unix * 1000) : new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(dt);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const date = `${map.year}-${map.month}-${map.day}`;

  const rates = {};
  for (const meta of TARGET_TRAVEL_CURRENCIES) {
    const perCny = Number(payload.rates[meta.code]);
    if (!Number.isFinite(perCny) || perCny <= 0) return null;
    rates[meta.code] = 1 / perCny;
  }
  return { date, rates };
}

export function buildTravelFxSnapshot(rawSeries, now = new Date(), liveRates = null) {
  const rateMap = rawSeries && rawSeries.rates ? rawSeries.rates : {};
  const dates = Object.keys(rateMap).sort();
  if (dates.length < 5) {
    throw new Error(`Insufficient ECB trading days returned: ${dates.length}`);
  }

  const latestEcbDate = dates[dates.length - 1];
  const useLiveOverlay = Boolean(
    liveRates &&
    typeof liveRates.date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(liveRates.date) &&
    liveRates.date >= latestEcbDate &&
    liveRates.rates &&
    TARGET_TRAVEL_CURRENCIES.every((meta) => Number.isFinite(Number(liveRates.rates[meta.code])) && Number(liveRates.rates[meta.code]) > 0)
  );

  const currencies = {};
  TARGET_TRAVEL_CURRENCIES.forEach((meta) => {
    const series = [];
    dates.forEach((date) => {
      const rate = computeCrossRateToCny(rateMap[date], meta.code);
      if (rate !== null) series.push([date, rate]);
    });
    if (useLiveOverlay) {
      const liveCnyPerTarget = Number(liveRates.rates[meta.code]);
      if (series.length && series[series.length - 1][0] === liveRates.date) {
        series[series.length - 1] = [liveRates.date, liveCnyPerTarget];
      } else {
        series.push([liveRates.date, liveCnyPerTarget]);
      }
    }
    currencies[meta.code] = summarizeCurrencySeries(meta, series);
  });

  const asOf = useLiveOverlay ? liveRates.date : latestEcbDate;
  const tradingDays = useLiveOverlay && liveRates.date > latestEcbDate ? dates.length + 1 : dates.length;
  return {
    schema_version: 1,
    as_of: asOf,
    window_start: dates[0],
    window_days: WINDOW_DAYS,
    trading_days: tradingDays,
    updated_at: now.toISOString(),
    source: useLiveOverlay ? 'ECB + Open ER-API' : 'ECB via Frankfurter',
    source_url: 'https://www.frankfurter.app/',
    currencies
  };
}

export function shouldPersistTravelFxSnapshot(prevSnapshot, nextSnapshot, force = false) {
  if (force || !prevSnapshot) {
    return { persist: true, reason: force ? 'forced' : 'initial' };
  }
  if (prevSnapshot.as_of !== nextSnapshot.as_of) {
    return { persist: true, reason: 'new-trading-day' };
  }
  for (const meta of TARGET_TRAVEL_CURRENCIES) {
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
  const symbols = ['CNY', ...TARGET_TRAVEL_CURRENCIES.map((c) => c.code).filter((c) => c !== 'EUR')].join(',');
  const url = `${FRANKFURTER_BASE_URL}/${startDate}..${endDate}?base=EUR&symbols=${symbols}`;

  const response = await fetchImpl(url, {
    headers: {
      accept: 'application/json',
      'user-agent': 'jack-lab-travel-fx/1.0'
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!response.ok) {
    throw new Error(`Frankfurter API failed with HTTP ${response.status}`);
  }
  return response.json();
}

export async function fetchLiveFxRates(fetchImpl = globalThis.fetch) {
  try {
    const response = await fetchImpl(OPEN_ER_API_URL, {
      headers: {
        accept: 'application/json',
        'user-agent': 'jack-lab-travel-fx/1.0'
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (!response.ok) return null;
    const payload = await response.json();
    return parseOpenErApiRates(payload);
  } catch {
    return null;
  }
}

export async function syncTravelFx({ force = false, offline = false, outputPath = OUTPUT_PATH } = {}) {
  let prevSnapshot = null;
  if (fs.existsSync(outputPath)) {
    try {
      prevSnapshot = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
    } catch {
      prevSnapshot = null;
    }
  }

  if (offline) {
    if (!prevSnapshot) {
      throw new Error('Offline mode requires an existing _data/travel_fx.json snapshot');
    }
    return {
      persisted: false,
      reason: 'offline',
      asOf: prevSnapshot.as_of,
      tradingDays: prevSnapshot.trading_days,
      count: Object.keys(prevSnapshot.currencies || {}).length
    };
  }

  const now = new Date();
  const [rawSeries, liveRates] = await Promise.all([
    fetchFrankfurterSeries(now),
    fetchLiveFxRates()
  ]);
  const nextSnapshot = buildTravelFxSnapshot(rawSeries, now, liveRates);
  const decision = shouldPersistTravelFxSnapshot(prevSnapshot, nextSnapshot, force);

  if (decision.persist) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, JSON.stringify(nextSnapshot, null, 2) + '\n', 'utf8');
  }

  return {
    persisted: decision.persist,
    reason: decision.reason,
    asOf: nextSnapshot.as_of,
    tradingDays: nextSnapshot.trading_days,
    count: Object.keys(nextSnapshot.currencies || {}).length
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const force = process.argv.includes('--force');
  const offline = process.argv.includes('--offline');
  syncTravelFx({ force, offline })
    .then((summary) => {
      console.log(
        `[sync-travel-fx] persisted=${summary.persisted} reason=${summary.reason} as_of=${summary.asOf} days=${summary.tradingDays} currencies=${summary.count}`
      );
    })
    .catch((error) => {
      console.error('[sync-travel-fx] failed:', error);
      process.exitCode = 1;
    });
}
