#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT_DIR, '_data', 'market_radar.json');

export const WINDOW_YEARS = 3;
const MAX_HISTORY_POINTS = 180;
const REQUEST_TIMEOUT_MS = 15000;

export const FRED_SERIES = [
  {
    id: 'DGS10',
    group: 'macro',
    name: '10Y 美债收益率',
    short_name: '10Y 美债',
    unit: '%',
    decimals: 2,
    change_mode: 'bp',
    yahoo_symbol: '^TNX',
    plain_tip: '全球资产定价的“地心引力”。收益率越高，无风险回报越诱人，对高估值成长股压制越强。',
    kb_title: '政策周期与资产定价',
    kb_url: '/library/investing/macro/20260525-policy-cycle-asset-pricing/'
  },
  {
    id: 'DGS2',
    group: 'aux',
    name: '2Y 美债收益率',
    short_name: '2Y 美债',
    unit: '%',
    decimals: 2,
    change_mode: 'bp'
  },
  {
    id: 'DFII10',
    group: 'macro',
    name: '10Y TIPS 实际利率',
    short_name: '实际利率',
    unit: '%',
    decimals: 2,
    change_mode: 'bp',
    plain_tip: '扣除通胀预期后的真实资金成本。实际利率下行通常利好黄金与长久期资产。',
    kb_title: '通胀与实际利率配置',
    kb_url: '/library/investing/allocation/20260420-inflation-real-rate-allocation/'
  },
  {
    id: 'T10YIE',
    group: 'macro',
    name: '10Y 通胀预期',
    short_name: '通胀预期',
    unit: '%',
    decimals: 2,
    change_mode: 'bp',
    plain_tip: '市场用真金白银押注的未来十年平均通胀率，美联储长期目标锚点在 2.0% 附近。',
    kb_title: '通胀与实际利率配置',
    kb_url: '/library/investing/allocation/20260420-inflation-real-rate-allocation/'
  },
  {
    id: 'VIXCLS',
    group: 'macro',
    name: 'VIX 恐慌指数',
    short_name: 'VIX 恐慌',
    unit: '',
    decimals: 2,
    change_mode: 'abs',
    yahoo_symbol: '^VIX',
    plain_tip: '美股“情绪心电图”：<15 偏松弛，15–25 正常波动，>25 说明恐慌升温、需控回撤。',
    kb_title: '组合回撤控制',
    kb_url: '/library/investing/risk/20260504-portfolio-drawdown-control/'
  },
  {
    id: 'BAMLH0A0HYM2',
    group: 'macro',
    name: '高收益债信用利差',
    short_name: '信用利差',
    unit: '%',
    decimals: 2,
    change_mode: 'bp',
    plain_tip: '信用市场的压力阀。利差极窄时市场偏乐观；若突然拉宽，往往意味着流动性抽紧。',
    kb_title: '风险溢价监控',
    kb_url: '/library/investing/risk/20260608-risk-premium-monitoring/'
  },
  {
    id: 'DEXCHUS',
    group: 'macro',
    name: '美元 / 人民币',
    short_name: 'USD/CNY',
    unit: '',
    decimals: 4,
    change_mode: 'pct',
    yahoo_symbol: 'CNY=X',
    plain_tip: '衡量人民币兑美元汇率波动，直接反映跨境资金流向与外币资产计价。'
  },
  {
    id: 'DCOILWTICO',
    group: 'asset',
    name: 'WTI 国际原油',
    short_name: '原油',
    market: '能源通胀',
    unit: ' USD',
    decimals: 2,
    change_mode: 'pct',
    yahoo_symbol: 'CL=F',
    plain_tip: '全球大宗商品之母，直观反映工业需求景气度与通胀成本压力。'
  },
  {
    id: 'SP500',
    group: 'asset',
    name: '标普 500',
    short_name: '标普 500',
    market: '美股大盘',
    unit: '',
    decimals: 2,
    change_mode: 'pct',
    yahoo_symbol: '^GSPC',
    stooq_symbol: '^spx',
    plain_tip: '美国 500 家核心上市公司晴雨表，全球权益资产的核心基准。',
    kb_title: '宏观配置手册',
    kb_url: '/library/investing/allocation/20260615-macro-allocation-playbook/'
  },
  {
    id: 'NASDAQCOM',
    group: 'asset',
    name: '纳斯达克综合',
    short_name: '纳斯达克',
    market: '美股科技',
    unit: '',
    decimals: 2,
    change_mode: 'pct',
    yahoo_symbol: '^IXIC',
    stooq_symbol: '^ndq',
    plain_tip: '全球科技与成长股的风向标，对利率与 AI 资本开支周期尤为敏感。',
    kb_title: '宏观配置手册',
    kb_url: '/library/investing/allocation/20260615-macro-allocation-playbook/'
  }
];

export const EXTERNAL_ASSETS = [
  {
    id: 'SSEC',
    group: 'asset',
    name: '上证指数',
    short_name: '沪指',
    market: 'A 股大盘',
    unit: '',
    decimals: 2,
    change_mode: 'pct',
    yahoo_symbol: '000001.SS',
    tencent_symbol: 'sh000001',
    stooq_symbol: '^shc',
    plain_tip: 'A 股最具国民认知度的大盘风向标，直观反映主板整体水位与市场情绪。'
  },
  {
    id: 'CSI300',
    group: 'asset',
    name: '沪深 300 ETF',
    short_name: '沪深 300',
    market: 'A 股核心',
    unit: ' CNY',
    decimals: 3,
    change_mode: 'pct',
    yahoo_symbol: '510300.SS',
    yahoo_fallback: 'ASHR',
    tencent_symbol: 'sh510300',
    stooq_symbol: '000300.ss',
    plain_tip: '以 510300 追踪沪深两市 300 家核心蓝筹龙头，衡量国内主流核心资产冷暖。'
  },
  {
    id: 'HSI',
    group: 'asset',
    name: '恒生指数',
    short_name: '恒生指数',
    market: '港股大盘',
    unit: '',
    decimals: 2,
    change_mode: 'pct',
    yahoo_symbol: '^HSI',
    tencent_symbol: 'hkHSI',
    stooq_symbol: '^hsi',
    plain_tip: '同时受国内基本面与海外美元流动性双重影响的离岸市场，弹性大、估值波动显著。',
    kb_title: '汇率与跨资产联动',
    kb_url: '/library/investing/macro/20260518-fx-cross-asset-linkage/'
  },
  {
    id: 'GOLD',
    group: 'asset',
    name: '现货黄金',
    short_name: '黄金',
    market: '避险商品',
    unit: ' USD',
    decimals: 1,
    change_mode: 'pct',
    yahoo_symbol: 'GC=F',
    stooq_symbol: 'xauusd',
    plain_tip: '对冲地缘风险、法币信用与实际利率下行的经典压舱石资产。',
    kb_title: '通胀与实际利率配置',
    kb_url: '/library/investing/allocation/20260420-inflation-real-rate-allocation/'
  }
];

export function round(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function formatIsoDate(date) {
  return date.toISOString().slice(0, 10);
}

export function formatDateInTimeZone(epochSec, timeZone, gmtOffsetSec = 0) {
  const dt = new Date(epochSec * 1000);
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(dt);
      const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
      if (map.year && map.month && map.day) {
        return `${map.year}-${map.month}-${map.day}`;
      }
    } catch {
      // Fallback to gmtOffsetSec below
    }
  }
  const offset = Number.isFinite(gmtOffsetSec) ? gmtOffsetSec : 0;
  return formatIsoDate(new Date((epochSec + offset) * 1000));
}

export function parseFredCsv(csvText) {
  const lines = String(csvText || '').trim().split(/\r?\n/);
  const points = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [dateStr, rawVal] = lines[i].split(',');
    if (!dateStr || !rawVal || rawVal === '.') continue;
    const val = Number(rawVal);
    if (!Number.isFinite(val)) continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      points.push([dateStr, val]);
    }
  }
  return points;
}

export function parseStooqCsv(csvText, startDateStr) {
  const lines = String(csvText || '').trim().split(/\r?\n/);
  const points = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(',');
    const dateStr = cols[0];
    const closeVal = Number(cols[4]);
    if (!dateStr || !Number.isFinite(closeVal) || closeVal <= 0) continue;
    if (startDateStr && dateStr < startDateStr) continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      points.push([dateStr, closeVal]);
    }
  }
  return points;
}

export function parseYahooChartJson(payload, startDateStr) {
  const result = payload && payload.chart && payload.chart.result && payload.chart.result[0];
  if (!result || !Array.isArray(result.timestamp)) return [];
  const closes = result.indicators && result.indicators.quote && result.indicators.quote[0] && result.indicators.quote[0].close;
  if (!Array.isArray(closes)) return [];
  const meta = result.meta || {};
  const tz = meta.exchangeTimezoneName;
  const gmtOffset = Number.isFinite(meta.gmtoffset) ? meta.gmtoffset : 0;
  const points = [];
  const validDates = new Set();
  const rawBarDates = new Set();
  for (let i = 0; i < result.timestamp.length; i += 1) {
    const ts = result.timestamp[i];
    if (!Number.isFinite(ts)) continue;
    const dateStr = formatDateInTimeZone(ts, tz, gmtOffset);
    rawBarDates.add(dateStr);
    const val = Number(closes[i]);
    if (!Number.isFinite(val) || val <= 0) continue;
    if (startDateStr && dateStr < startDateStr) continue;
    points.push([dateStr, val]);
    validDates.add(dateStr);
  }
  const sorted = dedupeByDate(points);
  const rmPrice = Number(meta.regularMarketPrice);
  const rmTime = Number(meta.regularMarketTime);
  if (Number.isFinite(rmPrice) && rmPrice > 0 && Number.isFinite(rmTime) && rmTime > 0) {
    const rmDate = formatDateInTimeZone(rmTime, tz, gmtOffset);
    const lastValidDate = sorted.length ? sorted[sorted.length - 1][0] : '';
    if (
      (!startDateStr || rmDate >= startDateStr) &&
      !validDates.has(rmDate) &&
      (rmDate > lastValidDate || rawBarDates.has(rmDate))
    ) {
      sorted.push([rmDate, rmPrice]);
      return dedupeByDate(sorted);
    }
  }
  return sorted;
}

export function parseTencentKlineJson(payload, symbol, startDateStr) {
  const node = payload && payload.data && payload.data[symbol];
  if (!node || typeof node !== 'object') return [];
  const rows = Array.isArray(node.day) && node.day.length
    ? node.day
    : (Array.isArray(node.qfqday) ? node.qfqday : []);
  const points = [];
  for (let i = 0; i < rows.length; i += 1) {
    const cols = rows[i];
    if (!Array.isArray(cols) || cols.length < 3) continue;
    const dateStr = String(cols[0] || '');
    const closeVal = Number(cols[2]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !Number.isFinite(closeVal) || closeVal <= 0) continue;
    if (startDateStr && dateStr < startDateStr) continue;
    points.push([dateStr, closeVal]);
  }
  return dedupeByDate(points);
}

function dedupeByDate(points) {
  const map = new Map();
  points.forEach(([d, v]) => {
    map.set(d, v);
  });
  return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
}

export function downsampleHistory(points, maxPoints = MAX_HISTORY_POINTS) {
  if (!Array.isArray(points) || points.length <= maxPoints) {
    return points.slice();
  }
  const step = (points.length - 1) / (maxPoints - 1);
  const result = [];
  for (let i = 0; i < maxPoints; i += 1) {
    const idx = i === maxPoints - 1 ? points.length - 1 : Math.round(i * step);
    result.push(points[idx]);
  }
  return result;
}

function findLookbackValue(sorted, latestDateStr, daysBack) {
  if (!sorted.length) return null;
  const latestMs = Date.parse(latestDateStr + 'T00:00:00Z');
  const targetMs = latestMs - daysBack * 86400000;
  let candidate = sorted[0][1];
  for (let i = 0; i < sorted.length; i += 1) {
    const ms = Date.parse(sorted[i][0] + 'T00:00:00Z');
    if (ms <= targetMs) {
      candidate = sorted[i][1];
    } else {
      break;
    }
  }
  return candidate;
}

export function computePercentile(values, current) {
  if (!values.length || !Number.isFinite(current)) return 50;
  const belowOrEqual = values.filter((v) => v <= current).length;
  return round((belowOrEqual / values.length) * 100, 1);
}

export function summarizeSeries(meta, rawPoints, sourceName) {
  const sorted = dedupeByDate(
    (rawPoints || []).filter((p) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[1]))
  );
  if (sorted.length < 5) {
    throw new Error(`Insufficient data points for ${meta.id}: ${sorted.length}`);
  }

  const latestPoint = sorted[sorted.length - 1];
  const prevPoint = sorted[sorted.length - 2];
  const latest = latestPoint[1];
  const asOf = latestPoint[0];
  const prev = prevPoint[1];
  const d30 = findLookbackValue(sorted, asOf, 30);
  const d1y = findLookbackValue(sorted, asOf, 365);

  const values = sorted.map(([, v]) => v);
  const min3y = Math.min(...values);
  const max3y = Math.max(...values);
  const percentile3y = computePercentile(values, latest);

  const cutoff52w = Date.parse(asOf + 'T00:00:00Z') - 365 * 86400000;
  const values52w = sorted.filter(([d]) => Date.parse(d + 'T00:00:00Z') >= cutoff52w).map(([, v]) => v);
  const high52w = values52w.length ? Math.max(...values52w) : max3y;
  const drawdown52wPct = high52w > 0 ? round(((latest - high52w) / high52w) * 100, 2) : 0;

  const decimals = meta.decimals ?? 2;
  const change1d = round(latest - prev, decimals);
  const change1dPct = prev !== 0 ? round(((latest - prev) / Math.abs(prev)) * 100, 2) : 0;
  const change30d = d30 != null ? round(latest - d30, decimals) : 0;
  const change30dPct = d30 != null && d30 !== 0 ? round(((latest - d30) / Math.abs(d30)) * 100, 2) : 0;
  const change1yPct = d1y != null && d1y !== 0 ? round(((latest - d1y) / Math.abs(d1y)) * 100, 2) : 0;

  return {
    id: meta.id,
    group: meta.group,
    name: meta.name,
    short_name: meta.short_name || meta.name,
    market: meta.market || null,
    unit: meta.unit || '',
    decimals,
    change_mode: meta.change_mode || 'pct',
    source: sourceName,
    as_of: asOf,
    latest: round(latest, decimals),
    prev: round(prev, decimals),
    change_1d: change1d,
    change_1d_pct: change1dPct,
    change_30d: change30d,
    change_30d_pct: change30dPct,
    change_1y_pct: change1yPct,
    min_3y: round(min3y, decimals),
    max_3y: round(max3y, decimals),
    high_52w: round(high52w, decimals),
    drawdown_52w_pct: drawdown52wPct,
    percentile_3y: percentile3y,
    plain_tip: meta.plain_tip || '',
    kb_title: meta.kb_title || '',
    kb_url: meta.kb_url || '',
    history: downsampleHistory(sorted).map(([d, v]) => [d, round(v, decimals)])
  };
}

export function buildTermSpreadSeries(dgs10Points, dgs2Points) {
  const map2 = new Map(dgs2Points);
  const spread = [];
  dgs10Points.forEach(([dateStr, v10]) => {
    if (map2.has(dateStr)) {
      spread.push([dateStr, round(v10 - map2.get(dateStr), 2)]);
    }
  });
  return summarizeSeries(
    {
      id: 'TERM_SPREAD_10Y2Y',
      group: 'macro',
      name: '美债 10Y-2Y 期限利差',
      short_name: '10Y-2Y 利差',
      unit: '%',
      decimals: 2,
      change_mode: 'bp',
      plain_tip: '长短端利率之差。持续倒挂（<0）常被视为经济放缓预警，转正陡峭化后更需跟踪基本面。',
      kb_title: '宏观周期识别',
      kb_url: '/library/investing/macro/20260427-macro-cycle-identification/'
    },
    spread,
    'FRED (DGS10 - DGS2)'
  );
}

export function computeMarketTemperature(seriesMap) {
  const sp = seriesMap.SP500;
  const vix = seriesMap.VIXCLS;
  const hy = seriesMap.BAMLH0A0HYM2;
  const dgs10 = seriesMap.DGS10;
  const dfii10 = seriesMap.DFII10;

  const equityHeat = sp ? clamp(sp.percentile_3y, 0, 100) : 50;
  const volHeat = vix ? clamp(100 - vix.percentile_3y, 0, 100) : 50;
  const creditHeat = hy ? clamp(100 - hy.percentile_3y, 0, 100) : 50;
  const rateHeat = dgs10 ? clamp(dgs10.percentile_3y, 0, 100) : 50;
  const realRateHeat = dfii10 ? clamp(dfii10.percentile_3y, 0, 100) : 50;

  const score = round(
    equityHeat * 0.30 +
    volHeat * 0.20 +
    creditHeat * 0.20 +
    rateHeat * 0.15 +
    realRateHeat * 0.15,
    1
  );

  const band = classifyTemperatureBand(score);

  return {
    score,
    band_key: band.key,
    weather: band.weather,
    label: band.label,
    summary: band.summary,
    components: [
      { key: 'equity', label: '权益位置（标普500）', weight: 30, score: round(equityHeat, 1) },
      { key: 'volatility', label: '波动松弛度（VIX反向）', weight: 20, score: round(volHeat, 1) },
      { key: 'credit', label: '信用宽松度（HY利差反向）', weight: 20, score: round(creditHeat, 1) },
      { key: 'rate', label: '名义利率水位（10Y美债）', weight: 15, score: round(rateHeat, 1) },
      { key: 'real_rate', label: '实际利率水位（TIPS）', weight: 15, score: round(realRateHeat, 1) }
    ]
  };
}

export function classifyTemperatureBand(score) {
  if (score < 25) {
    return {
      key: 'freezing',
      weather: '寒潮冰点',
      label: '恐慌低位 · 逆向关注窗口',
      summary: '市场情绪明显偏冷，风险溢价处于高位，适合按纪律分批收集优质筹码、切忌恐慌割肉。'
    };
  }
  if (score < 45) {
    return {
      key: 'cool',
      weather: '微凉多云',
      label: '偏冷防御 · 性价比渐显',
      summary: '风险资产估值与情绪均处中低水位，保持正常或略偏积极的定投节奏，同时留足现金缓冲。'
    };
  }
  if (score < 65) {
    return {
      key: 'mild',
      weather: '温和晴朗',
      label: '区间中性 · 稳步按纪律执行',
      summary: '宏观压力与风险偏好相对均衡，不赌单边方向，维持既定股债配比与定期再平衡即可。'
    };
  }
  if (score < 80) {
    return {
      key: 'warm',
      weather: '偏热晴空',
      label: '偏热亢奋 · 适当放慢追高',
      summary: '市场情绪偏乐观、风险补偿收窄，新投入资金宜放缓节奏，检查组合是否偏离风险预算。'
    };
  }
  return {
    key: 'hot',
    weather: '高温预警',
    label: '过热区间 · 严守安全边际',
    summary: '多项指标处于近三年高位，波动率偏低而估值不便宜，优先兑现超配仓位、提升防御资产比重。'
  };
}

export function buildPlainDigest(seriesMap) {
  const bullets = [];
  const dgs10 = seriesMap.DGS10;
  const spread = seriesMap.TERM_SPREAD_10Y2Y;
  const vix = seriesMap.VIXCLS;
  const hy = seriesMap.BAMLH0A0HYM2;
  const sp = seriesMap.SP500;
  const csi = seriesMap.CSI300;
  const hsi = seriesMap.HSI;
  const gold = seriesMap.GOLD;

  if (dgs10 && spread) {
    const spreadText = spread.latest < 0
      ? `10Y-2Y 利差仍倒挂（${spread.latest}%）`
      : `10Y-2Y 利差为正（+${spread.latest}%）`;
    bullets.push(`资金锚点：10 年美债收益率 ${dgs10.latest}%（近 3 年 ${Math.round(dgs10.percentile_3y)}% 分位），${spreadText}。`);
  }

  if (vix && hy) {
    const mood = vix.latest < 16 ? '情绪偏松弛' : vix.latest > 25 ? '恐慌明显升温' : '波动处于常态';
    bullets.push(`风险水温：VIX 恐慌指数 ${vix.latest}（${mood}），高收益债信用利差 ${hy.latest}%（近 3 年 ${Math.round(hy.percentile_3y)}% 分位）。`);
  }

  const assetNotes = [];
  if (sp) assetNotes.push(`标普 500 处 ${Math.round(sp.percentile_3y)}% 分位`);
  if (csi) assetNotes.push(`沪深 300 处 ${Math.round(csi.percentile_3y)}% 分位`);
  if (hsi) assetNotes.push(`恒生处 ${Math.round(hsi.percentile_3y)}% 分位`);
  if (gold) assetNotes.push(`黄金处 ${Math.round(gold.percentile_3y)}% 分位`);
  if (assetNotes.length) {
    bullets.push(`资产冷暖：${assetNotes.join('，')}。`);
  }

  return bullets;
}

async function fetchTextWithTimeout(url, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; JackBlogMarketRadar/1.0)',
        ...headers
      }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFredSeries(seriesId, startDateStr) {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(seriesId)}&cosd=${encodeURIComponent(startDateStr)}`;
  const csv = await fetchTextWithTimeout(url);
  const points = parseFredCsv(csv);
  if (points.length < 10) {
    throw new Error(`FRED returned too few points for ${seriesId}`);
  }
  return points;
}

export function mergeSupplementalPoints(basePoints, extraPoints, maxOverlapDriftPct = 2) {
  if (!Array.isArray(basePoints) || !basePoints.length) return dedupeByDate(extraPoints || []);
  if (!Array.isArray(extraPoints) || !extraPoints.length) return dedupeByDate(basePoints);
  const base = dedupeByDate(basePoints);
  const extra = dedupeByDate(extraPoints);
  const baseLatest = base[base.length - 1][0];
  const newer = extra.filter(([d]) => d > baseLatest);
  if (!newer.length) return base;

  const baseMap = new Map(base);
  let overlapChecked = false;
  for (let i = extra.length - 1; i >= 0; i -= 1) {
    const [d, extraVal] = extra[i];
    if (baseMap.has(d)) {
      const baseVal = baseMap.get(d);
      if (baseVal > 0) {
        const driftPct = Math.abs((extraVal - baseVal) / baseVal) * 100;
        if (driftPct > maxOverlapDriftPct) {
          return base;
        }
      }
      overlapChecked = true;
      break;
    }
  }
  if (!overlapChecked) return base;
  return dedupeByDate(base.concat(newer));
}

async function fetchTencentKline(symbol, startDateStr) {
  const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${encodeURIComponent(symbol)},day,,,800`;
  const raw = await fetchTextWithTimeout(url, { Accept: 'application/json' });
  const points = parseTencentKlineJson(JSON.parse(raw), symbol, startDateStr);
  if (points.length < 20) {
    throw new Error(`Tencent(${symbol}) too few points (${points.length})`);
  }
  return { points, source: `Tencent Finance (${symbol})` };
}

async function fetchExternalAsset(asset, startDateStr) {
  const errors = [];
  let yahooResult = null;
  const yahooCandidates = [asset.yahoo_symbol, asset.yahoo_fallback].filter(Boolean);
  for (const sym of yahooCandidates) {
    try {
      const yUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=3y&interval=1d`;
      const raw = await fetchTextWithTimeout(yUrl, { Accept: 'application/json' });
      const points = parseYahooChartJson(JSON.parse(raw), startDateStr);
      if (points.length >= 20) {
        yahooResult = { points, source: `Yahoo Finance (${sym})` };
        break;
      }
      errors.push(`Yahoo(${sym}) too few points (${points.length})`);
    } catch (err) {
      errors.push(`Yahoo(${sym}) failed: ${err.message}`);
    }
  }

  if (asset.tencent_symbol) {
    const todayCN = formatDateInTimeZone(Math.floor(Date.now() / 1000), 'Asia/Shanghai', 28800);
    const yahooLatest = yahooResult ? yahooResult.points[yahooResult.points.length - 1][0] : '';
    if (!yahooResult || yahooLatest < todayCN) {
      try {
        const tencentResult = await fetchTencentKline(asset.tencent_symbol, startDateStr);
        if (!yahooResult) {
          return tencentResult;
        }
        const merged = mergeSupplementalPoints(yahooResult.points, tencentResult.points);
        if (merged.length > yahooResult.points.length) {
          return { points: merged, source: `${yahooResult.source} + Tencent` };
        }
      } catch (err) {
        errors.push(`Tencent(${asset.tencent_symbol}) failed: ${err.message}`);
      }
    }
  }

  if (yahooResult) {
    return yahooResult;
  }

  if (asset.stooq_symbol) {
    try {
      const sUrl = `https://stooq.com/q/d/l/?s=${encodeURIComponent(asset.stooq_symbol)}&i=d`;
      const csv = await fetchTextWithTimeout(sUrl);
      const points = parseStooqCsv(csv, startDateStr);
      if (points.length >= 20) {
        return { points, source: `Stooq (${asset.stooq_symbol})` };
      }
      errors.push(`Stooq too few points (${points.length})`);
    } catch (err) {
      errors.push(`Stooq failed: ${err.message}`);
    }
  }

  throw new Error(`${asset.id} fetch failed: ${errors.join('; ')}`);
}

const VALUATION_TARGETS = [
  { code: 'SH000300', name: '沪深300', etf_code: '510300', market: 'A股' },
  { code: 'SH000016', name: '上证50', etf_code: '510050', market: 'A股' },
  { code: 'SH000922', name: '中证红利', etf_code: '515080', market: 'A股' },
  { code: 'CSIH30269', name: '红利低波', etf_code: '512890', market: 'A股' },
  { code: 'SH000905', name: '中证500', etf_code: '510500', market: 'A股' },
  { code: 'SZ399006', name: '创业板', etf_code: '159915', market: 'A股' },
  { code: 'HKHSI', name: '恒生指数', etf_code: '159920', market: '港股' },
  { code: 'HKHSTECH', name: '恒生科技', etf_code: '513180', market: '港股' },
  { code: 'SP500', name: '标普500', etf_code: '513500', market: '美股' }
];

async function fetchChinaGoldAU9999(startDateStr) {
  const url = 'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=118.AU9999&fields1=f1,f2,f3&fields2=f51,f53&klt=101&fqt=0&lmt=800&end=20500101';
  const raw = await fetchTextWithTimeout(url, { Accept: 'application/json' });
  const payload = JSON.parse(raw);
  const klines = (payload && payload.data && payload.data.klines) || [];
  const points = [];
  for (let i = 0; i < klines.length; i += 1) {
    const [d, closeRaw] = String(klines[i]).split(',');
    const v = Number(closeRaw);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v) && v > 0) {
      if (!startDateStr || d >= startDateStr) {
        points.push([d, v]);
      }
    }
  }
  if (points.length < 20) {
    throw new Error(`Eastmoney AU9999 too few points (${points.length})`);
  }
  return dedupeByDate(points);
}

async function fetchChina10YBond(startDateStr) {
  const url = 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPTA_WEB_TREASURYYIELD&columns=SOLAR_DATE,EMM00166466&sortColumns=SOLAR_DATE&sortTypes=-1&pageSize=800';
  const raw = await fetchTextWithTimeout(url, { Accept: 'application/json' });
  const payload = JSON.parse(raw);
  const rows = (payload && payload.result && payload.result.data) || [];
  const points = [];
  for (let i = 0; i < rows.length; i += 1) {
    const d = String(rows[i].SOLAR_DATE || '').slice(0, 10);
    const v = Number(rows[i].EMM00166466);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v) && v > 0) {
      if (!startDateStr || d >= startDateStr) {
        points.push([d, v]);
      }
    }
  }
  if (points.length < 20) {
    throw new Error(`Eastmoney CN10Y too few points (${points.length})`);
  }
  return dedupeByDate(points);
}

async function fetchIndexValuations() {
  const url = 'https://danjuanfunds.com/djapi/index_eva/dj';
  const raw = await fetchTextWithTimeout(url, { Accept: 'application/json' });
  const payload = JSON.parse(raw);
  const items = (payload && payload.data && payload.data.items) || [];
  const byCode = new Map(items.map((item) => [item.index_code, item]));
  const result = [];

  VALUATION_TARGETS.forEach((target) => {
    const hit = byCode.get(target.code);
    if (!hit) return;
    result.push({
      code: target.code,
      name: target.name,
      etf_code: target.etf_code,
      market: target.market,
      pe: round(Number(hit.pe) || 0, 2),
      pe_percentile: round((Number(hit.pe_percentile) || 0) * 100, 1),
      pb: round(Number(hit.pb) || 0, 2),
      roe: round((Number(hit.roe) || 0) * 100, 1),
      dividend_yield: round((Number(hit.yeild) || 0) * 100, 2),
      eva_type: hit.eva_type || 'mid'
    });
  });

  if (result.length < 5) {
    throw new Error(`Too few matched valuations (${result.length})`);
  }
  return result;
}

function readExistingSnapshot() {
  if (!fs.existsSync(OUTPUT_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8'));
  } catch {
    return null;
  }
}

export async function fetchSeriesWithFallback(meta, startDateStr) {
  if (meta.yahoo_symbol || meta.stooq_symbol) {
    try {
      return await fetchExternalAsset(meta, startDateStr);
    } catch (extErr) {
      try {
        const points = await fetchFredSeries(meta.id, startDateStr);
        return { points, source: `FRED (${meta.id})` };
      } catch (fredErr) {
        throw new Error(`${extErr.message}; FRED fallback failed: ${fredErr.message}`);
      }
    }
  }
  const points = await fetchFredSeries(meta.id, startDateStr);
  return { points, source: `FRED (${meta.id})` };
}

export function isSnapshotMateriallyEqual(existing, snapshot) {
  if (!existing || !snapshot) return false;
  const pick = (s) => ({
    schema_version: s.schema_version,
    as_of: s.as_of,
    asset_order: s.asset_order,
    macro_order: s.macro_order,
    valuations: s.valuations,
    temperature: s.temperature,
    digest: s.digest,
    series: s.series
  });
  return JSON.stringify(pick(existing)) === JSON.stringify(pick(snapshot));
}

export async function syncMarketRadar({ force = false, offline = false } = {}) {
  const now = new Date();
  const start = new Date(now.getTime() - WINDOW_YEARS * 366 * 86400000);
  const startDateStr = formatIsoDate(start);
  const existing = readExistingSnapshot();

  const rawFred = {};
  const seriesMap = {};
  const warnings = [];

  if (offline) {
    if (!existing || !existing.series) {
      throw new Error('Offline mode requires an existing _data/market_radar.json snapshot');
    }
    Object.assign(seriesMap, existing.series);
  } else {
    // 1. Fetch daily market-traded series (Yahoo primary + FRED fallback) & FRED macro series in parallel
    await Promise.all(
      FRED_SERIES.map(async (meta) => {
        try {
          const { points, source } = await fetchSeriesWithFallback(meta, startDateStr);
          rawFred[meta.id] = points;
          if (meta.group !== 'aux') {
            seriesMap[meta.id] = summarizeSeries(meta, points, source);
          }
        } catch (err) {
          warnings.push(`${meta.id}: ${err.message}`);
          if (existing && existing.series && existing.series[meta.id]) {
            seriesMap[meta.id] = existing.series[meta.id];
          }
        }
      })
    );

    // 2. Derived 10Y - 2Y term spread
    if (rawFred.DGS10 && rawFred.DGS2) {
      seriesMap.TERM_SPREAD_10Y2Y = buildTermSpreadSeries(rawFred.DGS10, rawFred.DGS2);
    } else if (existing && existing.series && existing.series.TERM_SPREAD_10Y2Y) {
      seriesMap.TERM_SPREAD_10Y2Y = existing.series.TERM_SPREAD_10Y2Y;
    }

    // 3. Fetch external cross-market assets in parallel
    await Promise.all(
      EXTERNAL_ASSETS.map(async (asset) => {
        try {
          const { points, source } = await fetchExternalAsset(asset, startDateStr);
          seriesMap[asset.id] = summarizeSeries(asset, points, source);
        } catch (err) {
          warnings.push(`${asset.id}: ${err.message}`);
          if (existing && existing.series && existing.series[asset.id]) {
            seriesMap[asset.id] = existing.series[asset.id];
          }
        }
      })
    );

    // 3b. China 10Y Treasury Yield (Eastmoney)
    try {
      const cn10yPts = await fetchChina10YBond(startDateStr);
      seriesMap.CN10Y = summarizeSeries(
        {
          id: 'CN10Y',
          group: 'macro',
          name: '10Y 中国国债收益率',
          short_name: '10Y 中债',
          unit: '%',
          decimals: 2,
          change_mode: 'bp',
          plain_tip: '国内无风险利率之锚，直接决定理财收益、房贷利率与 A 股估值底线。'
        },
        cn10yPts,
        '中债收益率曲线'
      );
    } catch (err) {
      warnings.push(`CN10Y: ${err.message}`);
      if (existing && existing.series && existing.series.CN10Y) {
        seriesMap.CN10Y = existing.series.CN10Y;
      }
    }

    // 3b2. China Domestic Gold AU9999 (SGE, CNY/g)
    try {
      const auPts = await fetchChinaGoldAU9999(startDateStr);
      seriesMap.AU9999 = summarizeSeries(
        {
          id: 'AU9999',
          group: 'asset',
          name: '国内黄金 AU9999',
          short_name: '国内黄金',
          market: '上海金',
          unit: ' 元/克',
          decimals: 2,
          change_mode: 'pct',
          plain_tip: '上海黄金交易所现货黄金价格（人民币/克），叠加汇率与国内溢价，最贴近国内买金与黄金 ETF 体感。'
        },
        auPts,
        '上海黄金交易所 (AU9999)'
      );
    } catch (err) {
      warnings.push(`AU9999: ${err.message}`);
      if (existing && existing.series && existing.series.AU9999) {
        seriesMap.AU9999 = existing.series.AU9999;
      }
    }
  }

  // Fallback derive AU9999 from international GOLD * USD/CNY / 31.1035 if still missing
  if (!seriesMap.AU9999 && seriesMap.GOLD && seriesMap.DEXCHUS) {
    const fxMap = new Map(seriesMap.DEXCHUS.history);
    const fxPts = seriesMap.DEXCHUS.history;
    const derivedAu = [];
    seriesMap.GOLD.history.forEach(([d, gVal]) => {
      let fxVal = fxMap.get(d);
      if (fxVal == null) {
        for (let i = fxPts.length - 1; i >= 0; i -= 1) {
          if (fxPts[i][0] <= d) { fxVal = fxPts[i][1]; break; }
        }
      }
      if (Number.isFinite(fxVal) && fxVal > 0) {
        derivedAu.push([d, round((gVal * fxVal) / 31.1035, 2)]);
      }
    });
    if (derivedAu.length >= 10) {
      seriesMap.AU9999 = summarizeSeries(
        {
          id: 'AU9999',
          group: 'asset',
          name: '国内黄金 AU9999',
          short_name: '国内黄金',
          market: '上海金',
          unit: ' 元/克',
          decimals: 2,
          change_mode: 'pct',
          plain_tip: '上海黄金交易所现货黄金价格（人民币/克），叠加汇率与国内溢价，最贴近国内买金与黄金 ETF 体感。'
        },
        derivedAu,
        'Derived (GOLD × USD/CNY ÷ 31.1035)'
      );
    }
  }

  // 3b-derived. CN-US 10Y Spread
  if (seriesMap.CN10Y && seriesMap.DGS10) {
    const usMap = new Map(seriesMap.DGS10.history);
    const usPts = seriesMap.DGS10.history;
    const spreadPts = [];
    seriesMap.CN10Y.history.forEach(([d, cnVal]) => {
      let usVal = usMap.get(d);
      if (usVal == null) {
        for (let i = usPts.length - 1; i >= 0; i -= 1) {
          if (usPts[i][0] <= d) { usVal = usPts[i][1]; break; }
        }
      }
      if (Number.isFinite(usVal)) {
        spreadPts.push([d, round(cnVal - usVal, 2)]);
      }
    });
    if (spreadPts.length >= 10) {
      seriesMap.CN_US_SPREAD_10Y = summarizeSeries(
        {
          id: 'CN_US_SPREAD_10Y',
          group: 'macro',
          name: '中美 10Y 利差（中 − 美）',
          short_name: '中美利差',
          unit: '%',
          decimals: 2,
          change_mode: 'bp',
          plain_tip: '中债减美债 10 年期收益率。倒挂越深，人民币汇率与外资流向承压越明显。'
        },
        spreadPts,
        'Derived (CN10Y - DGS10)'
      );
    }
  }

  // 3c. Derived Gold / Oil Ratio
  if (seriesMap.GOLD && seriesMap.DCOILWTICO) {
    const oilMap = new Map(seriesMap.DCOILWTICO.history);
    const oilPts = seriesMap.DCOILWTICO.history;
    const ratioPts = [];
    seriesMap.GOLD.history.forEach(([d, gVal]) => {
      let oVal = oilMap.get(d);
      if (oVal == null) {
        for (let i = oilPts.length - 1; i >= 0; i -= 1) {
          if (oilPts[i][0] <= d) { oVal = oilPts[i][1]; break; }
        }
      }
      if (Number.isFinite(oVal) && oVal > 0) {
        ratioPts.push([d, round(gVal / oVal, 1)]);
      }
    });
    if (ratioPts.length >= 10) {
      seriesMap.GOLD_OIL_RATIO = summarizeSeries(
        {
          id: 'GOLD_OIL_RATIO',
          group: 'macro',
          name: '金油比（黄金 ÷ 原油）',
          short_name: '金油比',
          unit: 'x',
          decimals: 1,
          change_mode: 'abs',
          plain_tip: '一盎司黄金能买多少桶原油。偏高常反映避险情绪升温或经济需求偏弱。'
        },
        ratioPts,
        'Derived (GOLD / WTI)'
      );
    }
  }

  // 3d. Core Index / ETF Valuations & Dividend Yields
  let valuations = (existing && Array.isArray(existing.valuations)) ? existing.valuations : [];
  if (!offline) {
    try {
      valuations = await fetchIndexValuations();
    } catch (err) {
      warnings.push(`VALUATIONS: ${err.message}`);
    }
  }

  const requiredIds = ['CN10Y', 'DGS10', 'CN_US_SPREAD_10Y', 'DEXCHUS', 'VIXCLS', 'DCOILWTICO', 'SP500', 'NASDAQCOM'];
  const missing = requiredIds.filter((id) => !seriesMap[id]);
  if (missing.length) {
    throw new Error(`Missing required market series: ${missing.join(', ')}`);
  }

  const allAsOf = Object.values(seriesMap).map((s) => s.as_of).filter(Boolean).sort();
  const latestAsOf = allAsOf[allAsOf.length - 1] || formatIsoDate(now);

  const temperature = computeMarketTemperature(seriesMap);
  const digest = buildPlainDigest(seriesMap);

  const snapshot = {
    schema_version: 1,
    updated_at: now.toISOString(),
    as_of: latestAsOf,
    window_years: WINDOW_YEARS,
    asset_order: ['SSEC', 'HSI', 'SP500', 'NASDAQCOM', 'GOLD', 'DCOILWTICO'].filter((id) => Boolean(seriesMap[id])),
    macro_order: ['CN10Y', 'DGS10', 'CN_US_SPREAD_10Y', 'DEXCHUS', 'VIXCLS', 'BAMLH0A0HYM2'].filter((id) => Boolean(seriesMap[id])),
    valuations,
    temperature,
    digest,
    warnings,
    series: seriesMap
  };

  // Avoid noisy commits if nothing material changed unless --force
  if (!force && isSnapshotMateriallyEqual(existing, snapshot)) {
    console.log(`Market radar snapshot already up to date (${snapshot.as_of}).`);
    return { changed: false, snapshot, warnings };
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  console.log(`Synced market_radar.json (${Object.keys(seriesMap).length} series, as_of=${latestAsOf}, temp=${temperature.score}° ${temperature.weather}).`);
  if (warnings.length) {
    console.warn('Warnings:', warnings.join(' | '));
  }
  return { changed: true, snapshot, warnings };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const force = process.argv.includes('--force');
  const offline = process.argv.includes('--offline');
  syncMarketRadar({ force, offline }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
