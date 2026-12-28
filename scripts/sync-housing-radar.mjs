#!/usr/bin/env node
/**
 * 同步国家统计局 70 个大中城市商品住宅销售价格全量月度指数（2011-01 至今，新建商品住宅 & 二手住宅）
 * 数据源：东方财富数据中心官方汇总接口（RPT_ECONOMY_HOUSE_PRICE）
 * 输出：_data/housing_radar.json（紧凑列式结构，支持前端任意自定义起止年月实时链式累乘定基）
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT, '_data', 'housing_radar.json');

const API_BASE = 'https://datacenter-web.eastmoney.com/api/data/v1/get';

export const CITY_TIERS = {
  tier1: {
    label: '一线城市',
    short: '一线',
    cities: ['北京', '上海', '广州', '深圳']
  },
  tier2: {
    label: '二线城市',
    short: '二线',
    cities: [
      '天津', '石家庄', '太原', '呼和浩特', '沈阳', '大连', '长春', '哈尔滨',
      '南京', '杭州', '宁波', '合肥', '福州', '厦门', '南昌', '济南', '青岛',
      '郑州', '武汉', '长沙', '南宁', '海口', '重庆', '成都', '贵阳', '昆明',
      '西安', '兰州', '西宁', '银川', '乌鲁木齐'
    ]
  },
  tier3: {
    label: '三线城市',
    short: '三线',
    cities: [
      '唐山', '秦皇岛', '包头', '丹东', '锦州', '吉林', '牡丹江', '无锡',
      '徐州', '扬州', '温州', '金华', '蚌埠', '安庆', '泉州', '九江', '赣州',
      '烟台', '济宁', '洛阳', '平顶山', '宜昌', '襄阳', '岳阳', '常德', '韶关',
      '湛江', '惠州', '桂林', '北海', '三亚', '泸州', '南充', '遵义', '大理'
    ]
  }
};

const CITY_ORDER = [
  ...CITY_TIERS.tier1.cities,
  ...CITY_TIERS.tier2.cities,
  ...CITY_TIERS.tier3.cities
];

const CITY_TIER_MAP = new Map();
for (const [tierKey, cfg] of Object.entries(CITY_TIERS)) {
  for (const city of cfg.cities) {
    CITY_TIER_MAP.set(city, { tier: tierKey, tier_label: cfg.short });
  }
}

export function classifyCityTier(cityName) {
  return CITY_TIER_MAP.get(cityName) || { tier: 'tier3', tier_label: '三线' };
}

function round(val, digits = 2) {
  if (!Number.isFinite(val)) return null;
  const factor = 10 ** digits;
  return Math.round(val * factor) / factor;
}

function indexToPct(idxVal) {
  if (idxVal === null || idxVal === undefined || idxVal === '') return null;
  const n = Number(idxVal);
  if (!Number.isFinite(n) || n <= 0) return null;
  return round(n - 100, 1);
}

/**
 * 基于月度环比涨跌幅（%）链式累乘计算定基指数序列（首月基期 = 100.0）
 */
export function chainBaseSeries(momPcts) {
  if (!Array.isArray(momPcts) || momPcts.length === 0) return [];
  const base = [100.0];
  let current = 100.0;
  for (let i = 1; i < momPcts.length; i += 1) {
    const pct = momPcts[i];
    if (Number.isFinite(pct)) {
      current = current * (1 + pct / 100);
    }
    base.push(round(current, 2));
  }
  return base;
}

/**
 * 计算序列峰值、峰值月份与最新值距峰值回撤（%）
 */
export function computePeakDrawdown(baseSeries, months) {
  if (!Array.isArray(baseSeries) || baseSeries.length === 0) {
    return { base_latest: null, peak_val: null, peak_month: null, drawdown_pct: null };
  }
  let peakVal = -Infinity;
  let peakIdx = 0;
  for (let i = 0; i < baseSeries.length; i += 1) {
    const v = baseSeries[i];
    if (Number.isFinite(v) && v >= peakVal) {
      peakVal = v;
      peakIdx = i;
    }
  }
  const latest = baseSeries[baseSeries.length - 1];
  if (!Number.isFinite(latest) || !Number.isFinite(peakVal) || peakVal <= 0) {
    return { base_latest: null, peak_val: null, peak_month: null, drawdown_pct: null };
  }
  const drawdown = round(((latest - peakVal) / peakVal) * 100, 2);
  return {
    base_latest: round(latest, 2),
    peak_val: round(peakVal, 2),
    peak_month: months[peakIdx] || null,
    drawdown_pct: drawdown
  };
}

function mean(nums, digits = 2) {
  const valid = nums.filter((n) => Number.isFinite(n));
  if (valid.length === 0) return null;
  return round(valid.reduce((acc, n) => acc + n, 0) / valid.length, digits);
}

function summarizeTrack(cities, trackKey, months5y) {
  let momUp = 0;
  let momFlat = 0;
  let momDown = 0;
  let yoyUp = 0;
  let yoyFlat = 0;
  let yoyDown = 0;

  const moms = [];
  const yoys = [];
  const drawdowns = [];
  let topMom = null;
  let bottomMom = null;

  for (const c of cities) {
    const t = c[trackKey];
    if (Number.isFinite(t.mom)) {
      moms.push(t.mom);
      if (t.mom > 0) momUp += 1;
      else if (t.mom < 0) momDown += 1;
      else momFlat += 1;

      if (!topMom || t.mom > topMom.mom) topMom = { city: c.city, mom: t.mom };
      if (!bottomMom || t.mom < bottomMom.mom) bottomMom = { city: c.city, mom: t.mom };
    }
    if (Number.isFinite(t.yoy)) {
      yoys.push(t.yoy);
      if (t.yoy > 0) yoyUp += 1;
      else if (t.yoy < 0) yoyDown += 1;
      else yoyFlat += 1;
    }
    if (Number.isFinite(t.drawdown_5y)) {
      drawdowns.push(t.drawdown_5y);
    }
  }

  const tiers = {};
  for (const tierKey of ['tier1', 'tier2', 'tier3']) {
    const group = cities.filter((c) => c.tier === tierKey);
    const tierMomSeries = group[0]?.[trackKey]?.mom_series.map((_, idx) =>
      mean(group.map((c) => c[trackKey].mom_series[idx]), 2)
    ) || [];
    tiers[tierKey] = {
      label: CITY_TIERS[tierKey].label,
      short: CITY_TIERS[tierKey].short,
      count: group.length,
      avg_mom: mean(group.map((c) => c[trackKey].mom), 2),
      avg_yoy: mean(group.map((c) => c[trackKey].yoy), 2),
      avg_drawdown: mean(group.map((c) => c[trackKey].drawdown_5y), 2),
      mom_series: tierMomSeries
    };
  }

  return {
    mom_up: momUp,
    mom_flat: momFlat,
    mom_down: momDown,
    yoy_up: yoyUp,
    yoy_flat: yoyFlat,
    yoy_down: yoyDown,
    avg_mom: mean(moms, 2),
    avg_yoy: mean(yoys, 2),
    avg_drawdown: mean(drawdowns, 2),
    top_mom: topMom,
    bottom_mom: bottomMom,
    window_5y_start: months5y[0] || null,
    tiers
  };
}

export function buildHousingSnapshot(rawRows, options = {}) {
  const updatedAt = options.updatedAt || new Date().toISOString();

  const byMonth = new Map();
  for (const row of rawRows) {
    if (!row || !row.REPORT_DATE || !row.CITY) continue;
    const month = String(row.REPORT_DATE).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(month)) continue;
    const city = String(row.CITY).trim();
    if (!CITY_TIER_MAP.has(city)) continue;

    if (!byMonth.has(month)) byMonth.set(month, new Map());
    byMonth.get(month).set(city, {
      new_mom: indexToPct(row.FIRST_COMHOUSE_SEQUENTIAL),
      new_yoy: indexToPct(row.FIRST_COMHOUSE_SAME),
      sec_mom: indexToPct(row.SECOND_HOUSE_SEQUENTIAL),
      sec_yoy: indexToPct(row.SECOND_HOUSE_SAME)
    });
  }

  const validMonths = Array.from(byMonth.entries())
    .filter(([, cityMap]) => cityMap.size >= 65)
    .map(([m]) => m)
    .sort();

  if (validMonths.length === 0) {
    throw new Error('No valid monthly 70-city housing records found');
  }

  const months = options.windowMonths ? validMonths.slice(-options.windowMonths) : validMonths;
  const latestMonth = months[months.length - 1];
  const months5y = months.slice(-60);
  const start5yIdx = Math.max(0, months.length - 60);

  const cities = CITY_ORDER.map((city) => {
    const tierInfo = classifyCityTier(city);
    const secMomSeries = months.map((m) => byMonth.get(m)?.get(city)?.sec_mom ?? null);
    const newMomSeries = months.map((m) => byMonth.get(m)?.get(city)?.new_mom ?? null);
    const latestRec = byMonth.get(latestMonth)?.get(city) || {};

    const sec5yStats = computePeakDrawdown(chainBaseSeries(secMomSeries.slice(start5yIdx)), months5y);
    const new5yStats = computePeakDrawdown(chainBaseSeries(newMomSeries.slice(start5yIdx)), months5y);

    return {
      city,
      tier: tierInfo.tier,
      tier_label: tierInfo.tier_label,
      secondhand: {
        mom: latestRec.sec_mom ?? null,
        yoy: latestRec.sec_yoy ?? null,
        drawdown_5y: sec5yStats.drawdown_pct,
        peak_5y_month: sec5yStats.peak_month,
        mom_series: secMomSeries
      },
      new_home: {
        mom: latestRec.new_mom ?? null,
        yoy: latestRec.new_yoy ?? null,
        drawdown_5y: new5yStats.drawdown_pct,
        peak_5y_month: new5yStats.peak_month,
        mom_series: newMomSeries
      }
    };
  });

  return {
    as_of: latestMonth,
    updated_at: updatedAt,
    source: '国家统计局 · 70个大中城市商品住宅销售价格变动情况',
    earliest_month: months[0],
    months,
    summary: {
      total_cities: cities.length,
      secondhand: summarizeTrack(cities, 'secondhand', months5y),
      new_home: summarizeTrack(cities, 'new_home', months5y)
    },
    cities
  };
}

async function fetchEastmoneyPage(pageNumber, pageSize = 500) {
  const params = new URLSearchParams({
    reportName: 'RPT_ECONOMY_HOUSE_PRICE',
    columns: 'REPORT_DATE,CITY,FIRST_COMHOUSE_SAME,FIRST_COMHOUSE_SEQUENTIAL,SECOND_HOUSE_SAME,SECOND_HOUSE_SEQUENTIAL',
    pageNumber: String(pageNumber),
    pageSize: String(pageSize),
    sortColumns: 'REPORT_DATE,CITY',
    sortTypes: '-1,1'
  });
  const res = await fetch(`${API_BASE}?${params.toString()}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
      'Referer': 'https://data.eastmoney.com/'
    },
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) {
    throw new Error(`Eastmoney HTTP ${res.status} on page ${pageNumber}`);
  }
  const json = await res.json();
  if (!json.success || !json.result || !Array.isArray(json.result.data)) {
    throw new Error(`Eastmoney invalid payload on page ${pageNumber}`);
  }
  return json.result;
}

async function fetchAllHistoryRows() {
  const pageSize = 500;
  const first = await fetchEastmoneyPage(1, pageSize);
  const totalPages = first.pages || 1;
  const allRows = [...first.data];

  // 每次并发 4 页，避免触发限流同时快速完成全量拉取
  for (let p = 2; p <= totalPages; p += 4) {
    const batch = [];
    for (let k = p; k < p + 4 && k <= totalPages; k += 1) {
      batch.push(fetchEastmoneyPage(k, pageSize));
    }
    const results = await Promise.all(batch);
    for (const r of results) allRows.push(...r.data);
  }
  return allRows;
}

async function main() {
  const force = process.argv.includes('--force');
  console.log('Fetching full 70-city housing history (2011-present) from Eastmoney (NBS official feed)...');
  const rows = await fetchAllHistoryRows();
  console.log(`Fetched ${rows.length} raw records.`);

  const snapshot = buildHousingSnapshot(rows);

  if (!force && fs.existsSync(OUTPUT_PATH)) {
    try {
      const existing = JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8'));
      const existingComparable = { ...existing, updated_at: '' };
      const nextComparable = { ...snapshot, updated_at: '' };
      if (JSON.stringify(existingComparable) === JSON.stringify(nextComparable)) {
        console.log(`No data change since ${existing.as_of}; skipping write.`);
        return;
      }
    } catch {
      // Rewrite if existing snapshot is malformed
    }
  }

  // 紧凑 JSON 序列化以控制静态文件体积
  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(snapshot)}\n`, 'utf8');
  console.log(
    `Saved ${OUTPUT_PATH} (range=${snapshot.earliest_month}..${snapshot.as_of}, months=${snapshot.months.length}, cities=${snapshot.cities.length})`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('sync-housing-radar failed:', err);
    process.exit(1);
  });
}
