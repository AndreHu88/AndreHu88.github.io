#!/usr/bin/env node
/**
 * 同步中国宏观流动性与通胀月度序列（M1/M2 同比与剪刀差、CPI/PPI 同比与剪刀差，近 60 个月）
 * 数据源：中国人民银行 / 国家统计局（经东方财富数据中心公开汇总接口同步）
 * 输出：_data/cn_macro.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT, '_data', 'cn_macro.json');
const API_URL = 'https://datacenter-web.eastmoney.com/api/data/v1/get';
const WINDOW_MONTHS = 60;

function round(val, digits = 2) {
  if (!Number.isFinite(val)) return null;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function toMonth(raw) {
  const s = String(raw || '').slice(0, 7);
  return /^\d{4}-\d{2}$/.test(s) ? s : null;
}

/**
 * 构建中国流动性（M1/M2）与通胀（CPI/PPI）月度对齐快照
 */
export function buildCnMacroSnapshot({ moneyRows, cpiRows, ppiRows }, { updatedAt = new Date().toISOString(), windowMonths = WINDOW_MONTHS } = {}) {
  const moneyMap = new Map();
  for (const r of Array.isArray(moneyRows) ? moneyRows : []) {
    const m = toMonth(r.REPORT_DATE || r.month);
    if (!m) continue;
    const m1 = Number(r.CURRENCY_SAME ?? r.m1_yoy);
    const m2 = Number(r.BASIC_CURRENCY_SAME ?? r.m2_yoy);
    if (!Number.isFinite(m1) || !Number.isFinite(m2)) continue;
    moneyMap.set(m, { m1_yoy: round(m1, 2), m2_yoy: round(m2, 2) });
  }

  const cpiMap = new Map();
  for (const r of Array.isArray(cpiRows) ? cpiRows : []) {
    const m = toMonth(r.REPORT_DATE || r.month);
    if (!m) continue;
    const cpi = Number(r.NATIONAL_SAME ?? r.cpi_yoy);
    if (!Number.isFinite(cpi)) continue;
    cpiMap.set(m, round(cpi, 2));
  }

  const ppiMap = new Map();
  for (const r of Array.isArray(ppiRows) ? ppiRows : []) {
    const m = toMonth(r.REPORT_DATE || r.month);
    if (!m) continue;
    const ppi = Number(r.BASE_SAME ?? r.ppi_yoy);
    if (!Number.isFinite(ppi)) continue;
    ppiMap.set(m, round(ppi, 2));
  }

  const allMonths = Array.from(new Set([...moneyMap.keys(), ...cpiMap.keys(), ...ppiMap.keys()]))
    .filter((m) => moneyMap.has(m) || cpiMap.has(m) || ppiMap.has(m))
    .sort();

  const sliced = allMonths.slice(-windowMonths);
  if (!sliced.length) {
    throw new Error('No valid CN macro monthly data available');
  }

  const m1Yoy = sliced.map((m) => (moneyMap.has(m) ? moneyMap.get(m).m1_yoy : null));
  const m2Yoy = sliced.map((m) => (moneyMap.has(m) ? moneyMap.get(m).m2_yoy : null));
  const m1M2Spread = sliced.map((_, i) =>
    Number.isFinite(m1Yoy[i]) && Number.isFinite(m2Yoy[i]) ? round(m1Yoy[i] - m2Yoy[i], 2) : null
  );
  const cpiYoy = sliced.map((m) => (cpiMap.has(m) ? cpiMap.get(m) : null));
  const ppiYoy = sliced.map((m) => (ppiMap.has(m) ? ppiMap.get(m) : null));
  const cpiPpiSpread = sliced.map((_, i) =>
    Number.isFinite(cpiYoy[i]) && Number.isFinite(ppiYoy[i]) ? round(cpiYoy[i] - ppiYoy[i], 2) : null
  );

  function latestValid(arr) {
    for (let i = arr.length - 1; i >= 0; i -= 1) {
      if (Number.isFinite(arr[i])) {
        const prev = i > 0 && Number.isFinite(arr[i - 1]) ? arr[i - 1] : null;
        return { value: arr[i], prev, delta: prev !== null ? round(arr[i] - prev, 2) : null, month: sliced[i] };
      }
    }
    return { value: null, prev: null, delta: null, month: null };
  }

  const latestM1 = latestValid(m1Yoy);
  const latestM2 = latestValid(m2Yoy);
  const latestM1M2 = latestValid(m1M2Spread);
  const latestCpi = latestValid(cpiYoy);
  const latestPpi = latestValid(ppiYoy);
  const latestCpiPpi = latestValid(cpiPpiSpread);

  const asOf = [latestM1.month, latestCpi.month, latestPpi.month].filter(Boolean).sort().pop() || sliced[sliced.length - 1];

  return {
    as_of: asOf,
    updated_at: updatedAt,
    source: '中国人民银行 & 国家统计局（月度货币供应量与价格指数）',
    months: sliced,
    latest: {
      m1_yoy: latestM1.value,
      m1_delta: latestM1.delta,
      m2_yoy: latestM2.value,
      m2_delta: latestM2.delta,
      m1_m2_spread: latestM1M2.value,
      m1_m2_spread_delta: latestM1M2.delta,
      money_month: latestM1.month,
      cpi_yoy: latestCpi.value,
      cpi_delta: latestCpi.delta,
      ppi_yoy: latestPpi.value,
      ppi_delta: latestPpi.delta,
      cpi_ppi_spread: latestCpiPpi.value,
      cpi_ppi_spread_delta: latestCpiPpi.delta,
      price_month: latestCpi.month || latestPpi.month
    },
    series: {
      m1_yoy: m1Yoy,
      m2_yoy: m2Yoy,
      m1_m2_spread: m1M2Spread,
      cpi_yoy: cpiYoy,
      ppi_yoy: ppiYoy,
      cpi_ppi_spread: cpiPpiSpread
    }
  };
}

async function fetchReport(reportName, columns) {
  const url = `${API_URL}?reportName=${reportName}&columns=${columns}&sortColumns=REPORT_DATE&sortTypes=-1&pageSize=80`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BlogMacroBot/1.0)' },
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new Error(`${reportName} HTTP ${res.status}`);
  const json = await res.json();
  return json?.result?.data || [];
}

function stableComparable(snap) {
  if (!snap || typeof snap !== 'object') return '';
  const { updated_at, ...rest } = snap;
  return JSON.stringify(rest);
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const offline = args.has('--offline');
  const force = args.has('--force');

  let prev = null;
  if (fs.existsSync(OUTPUT_PATH)) {
    try { prev = JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8')); } catch { prev = null; }
  }

  let payload = null;
  if (!offline) {
    try {
      const [moneyRows, cpiRows, ppiRows] = await Promise.all([
        fetchReport('RPT_ECONOMY_CURRENCY_SUPPLY', 'REPORT_DATE,CURRENCY_SAME,BASIC_CURRENCY_SAME'),
        fetchReport('RPT_ECONOMY_CPI', 'REPORT_DATE,NATIONAL_SAME'),
        fetchReport('RPT_ECONOMY_PPI', 'REPORT_DATE,BASE_SAME')
      ]);
      if (moneyRows.length && cpiRows.length && ppiRows.length) {
        payload = { moneyRows, cpiRows, ppiRows };
      }
    } catch (err) {
      console.warn(`[sync-cn-macro] 在线同步失败，回退历史快照：${err.message}`);
    }
  }

  if (!payload) {
    if (!prev || !Array.isArray(prev.months) || !prev.months.length) {
      throw new Error('离线模式下未找到可用的 _data/cn_macro.json 历史快照');
    }
    payload = {
      moneyRows: prev.months.map((m, i) => ({ month: m, m1_yoy: prev.series.m1_yoy[i], m2_yoy: prev.series.m2_yoy[i] })),
      cpiRows: prev.months.map((m, i) => ({ month: m, cpi_yoy: prev.series.cpi_yoy[i] })),
      ppiRows: prev.months.map((m, i) => ({ month: m, ppi_yoy: prev.series.ppi_yoy[i] }))
    };
  }

  const next = buildCnMacroSnapshot(payload);
  if (!force && prev && stableComparable(prev) === stableComparable(next)) {
    console.log(`[sync-cn-macro] 数据无实质变化（截至 ${next.as_of}：M1 ${next.latest.m1_yoy}% / M2 ${next.latest.m2_yoy}% / CPI ${next.latest.cpi_yoy}% / PPI ${next.latest.ppi_yoy}%），跳过写入。`);
    return;
  }

  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  console.log(`[sync-cn-macro] 已更新 ${OUTPUT_PATH}（截至 ${next.as_of}，共 ${next.months.length} 个月；M1 ${next.latest.m1_yoy}% / M2 ${next.latest.m2_yoy}% / CPI ${next.latest.cpi_yoy}% / PPI ${next.latest.ppi_yoy}%）`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('[sync-cn-macro] 执行失败:', err);
    process.exit(1);
  });
}
