#!/usr/bin/env node
/**
 * 同步中国宏观 6 维度月度核心序列（近 60 个月）：
 * 1. 货币活化：M1 / M2 同比与剪刀差（央行 / 东财）
 * 2. 物价传导：CPI / PPI 同比与剪刀差（统计局 / 东财）
 * 3. 信用扩张：新增人民币贷款 + 社会融资规模增量（央行 / 东财 & 商务部）
 * 4. 储蓄沉淀：准货币（M2 - M1，主体为居民储蓄与定期存款）存量/同比/月增量（央行 / 东财）
 * 5. 内需消费：社会消费品零售总额当月同比与累计同比（统计局 / 东财）
 * 6. 外需韧性：海关出口/进口同比与单月贸易顺差（海关总署 / 东财）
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
const MOFCOM_TSF_URL = 'https://data.mofcom.gov.cn/datamofcom/front/gnmy/shrzgmQuery';
const WINDOW_MONTHS = 60;

function round(val, digits = 2) {
  if (!Number.isFinite(val)) return null;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function toMonth(raw) {
  const s = String(raw || '').trim();
  if (/^\d{6}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}`;
  const prefix = s.slice(0, 7);
  return /^\d{4}-\d{2}$/.test(prefix) ? prefix : null;
}

function prevMonthKey(ym, offsetMonths = 1) {
  const [y, m] = ym.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return null;
  const total = y * 12 + (m - 1) - offsetMonths;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${String(ny).padStart(4, '0')}-${String(nm).padStart(2, '0')}`;
}

export function calcPercentile(values, target) {
  if (!Number.isFinite(target) || !Array.isArray(values)) return null;
  const valid = values.filter((v) => Number.isFinite(v));
  if (valid.length < 3) return null;
  let less = 0;
  let equal = 0;
  for (const v of valid) {
    if (v < target) less += 1;
    else if (v === target) equal += 1;
  }
  return round(((less + equal * 0.5) / valid.length) * 100, 1);
}

/**
 * 构建中国宏观 6 维度月度对齐快照（完全向后兼容旧版 3 参数调用）
 */
export function buildCnMacroSnapshot(
  { moneyRows = [], cpiRows = [], ppiRows = [], loanRows = [], tsfRows = [], retailRows = [], customsRows = [] } = {},
  { updatedAt = new Date().toISOString(), windowMonths = WINDOW_MONTHS } = {}
) {
  const moneyMap = new Map();
  for (const r of Array.isArray(moneyRows) ? moneyRows : []) {
    const m = toMonth(r.REPORT_DATE || r.month);
    if (!m) continue;
    const m1 = toNum(r.CURRENCY_SAME ?? r.m1_yoy);
    const m2 = toNum(r.BASIC_CURRENCY_SAME ?? r.m2_yoy);
    const m1Yi = toNum(r.CURRENCY);
    const m2Yi = toNum(r.BASIC_CURRENCY);
    const m1WanYiDirect = toNum(r.m1_abs);
    const m2WanYiDirect = toNum(r.m2_abs);
    const quasiDirect = toNum(r.quasi_money);
    const quasiYoyDirect = toNum(r.quasi_money_yoy);
    const quasiDeltaDirect = toNum(r.quasi_money_delta);
    if (m1 === null && m2 === null && m1Yi === null && m1WanYiDirect === null && quasiDirect === null) continue;
    moneyMap.set(m, {
      m1_yoy: m1 !== null ? round(m1, 2) : null,
      m2_yoy: m2 !== null ? round(m2, 2) : null,
      m1_yi: m1Yi !== null ? round(m1Yi, 2) : null,
      m2_yi: m2Yi !== null ? round(m2Yi, 2) : null,
      m1_abs: m1Yi !== null ? round(m1Yi / 10000, 2) : (m1WanYiDirect !== null ? round(m1WanYiDirect, 2) : null),
      m2_abs: m2Yi !== null ? round(m2Yi / 10000, 2) : (m2WanYiDirect !== null ? round(m2WanYiDirect, 2) : null),
      quasi_abs_yi: m1Yi !== null && m2Yi !== null ? round(m2Yi - m1Yi, 2) : (quasiDirect !== null ? round(quasiDirect * 10000, 2) : null),
      quasi_yoy_direct: quasiYoyDirect !== null ? round(quasiYoyDirect, 2) : null,
      quasi_delta_direct: quasiDeltaDirect !== null ? round(quasiDeltaDirect, 1) : null
    });
  }

  const cpiMap = new Map();
  for (const r of Array.isArray(cpiRows) ? cpiRows : []) {
    const m = toMonth(r.REPORT_DATE || r.month);
    if (!m) continue;
    const cpi = toNum(r.NATIONAL_SAME ?? r.cpi_yoy);
    if (cpi === null) continue;
    cpiMap.set(m, round(cpi, 2));
  }

  const ppiMap = new Map();
  for (const r of Array.isArray(ppiRows) ? ppiRows : []) {
    const m = toMonth(r.REPORT_DATE || r.month);
    if (!m) continue;
    const ppi = toNum(r.BASE_SAME ?? r.ppi_yoy);
    if (ppi === null) continue;
    ppiMap.set(m, round(ppi, 2));
  }

  const loanMap = new Map();
  for (const r of Array.isArray(loanRows) ? loanRows : []) {
    const m = toMonth(r.REPORT_DATE || r.month);
    if (!m) continue;
    const rmbLoan = toNum(r.RMB_LOAN ?? r.rmb_loan);
    const rmbLoanYoy = toNum(r.RMB_LOAN_SAME ?? r.rmb_loan_yoy);
    const accYi = toNum(r.RMB_LOAN_ACCUMULATE);
    const accWanYiDirect = toNum(r.rmb_loan_acc);
    const accYoy = toNum(r.LOAN_ACCUMULATE_SAME ?? r.rmb_loan_acc_yoy);
    if (rmbLoan === null && rmbLoanYoy === null && accYoy === null) continue;
    loanMap.set(m, {
      rmb_loan: rmbLoan !== null ? round(rmbLoan, 1) : null,
      rmb_loan_yoy: rmbLoanYoy !== null ? round(rmbLoanYoy, 2) : null,
      rmb_loan_acc: accYi !== null ? round(accYi / 10000, 2) : (accWanYiDirect !== null ? round(accWanYiDirect, 2) : null),
      rmb_loan_acc_yoy: accYoy !== null ? round(accYoy, 2) : null
    });
  }

  const tsfMap = new Map();
  for (const r of Array.isArray(tsfRows) ? tsfRows : []) {
    const m = toMonth(r.date || r.REPORT_DATE || r.month);
    if (!m) continue;
    const tsf = toNum(r.tiosfs ?? r.tsf_new);
    if (tsf === null) continue;
    tsfMap.set(m, round(tsf, 1));
  }

  const retailMap = new Map();
  for (const r of Array.isArray(retailRows) ? retailRows : []) {
    const m = toMonth(r.REPORT_DATE || r.month);
    if (!m) continue;
    const total = toNum(r.RETAIL_TOTAL ?? r.retail_total);
    const yoy = toNum(r.RETAIL_TOTAL_SAME ?? r.retail_yoy);
    const accYoy = toNum(r.RETAIL_ACCUMULATE_SAME ?? r.retail_acc_yoy);
    if (total === null && yoy === null && accYoy === null) continue;
    retailMap.set(m, {
      retail_total: total !== null ? round(total, 1) : null,
      retail_yoy: yoy !== null ? round(yoy, 2) : null,
      retail_acc_yoy: accYoy !== null ? round(accYoy, 2) : null
    });
  }

  const customsMap = new Map();
  for (const r of Array.isArray(customsRows) ? customsRows : []) {
    const m = toMonth(r.REPORT_DATE || r.month);
    if (!m) continue;
    const exportYoy = toNum(r.EXIT_BASE_SAME ?? r.export_yoy);
    const importYoy = toNum(r.IMPORT_BASE_SAME ?? r.import_yoy);
    const exitBase = toNum(r.EXIT_BASE);
    const importBase = toNum(r.IMPORT_BASE);
    const directExportUsd = toNum(r.export_usd);
    const directImportUsd = toNum(r.import_usd);
    const directBal = toNum(r.trade_balance_usd);
    // 东财 EXIT_BASE / IMPORT_BASE 单位为千美元，除以 100000 转为亿美元
    const exportUsd = exitBase !== null ? round(exitBase / 100000, 1) : (directExportUsd !== null ? round(directExportUsd, 1) : null);
    const importUsd = importBase !== null ? round(importBase / 100000, 1) : (directImportUsd !== null ? round(directImportUsd, 1) : null);
    const balanceUsd = exitBase !== null && importBase !== null
      ? round((exitBase - importBase) / 100000, 1)
      : (directBal !== null ? round(directBal, 1) : null);
    if (exportYoy === null && importYoy === null && balanceUsd === null) continue;
    customsMap.set(m, {
      export_yoy: exportYoy !== null ? round(exportYoy, 2) : null,
      import_yoy: importYoy !== null ? round(importYoy, 2) : null,
      export_usd: exportUsd,
      import_usd: importUsd,
      trade_balance_usd: balanceUsd
    });
  }

  const allMonths = Array.from(new Set([
    ...moneyMap.keys(),
    ...cpiMap.keys(),
    ...ppiMap.keys(),
    ...loanMap.keys(),
    ...tsfMap.keys(),
    ...retailMap.keys(),
    ...customsMap.keys()
  ])).sort();

  const sliced = allMonths.slice(-windowMonths);
  if (!sliced.length) {
    throw new Error('No valid CN macro monthly data available');
  }

  const m1Yoy = sliced.map((m) => (moneyMap.has(m) ? moneyMap.get(m).m1_yoy : null));
  const m2Yoy = sliced.map((m) => (moneyMap.has(m) ? moneyMap.get(m).m2_yoy : null));
  const m1Abs = sliced.map((m) => (moneyMap.has(m) ? moneyMap.get(m).m1_abs : null));
  const m2Abs = sliced.map((m) => (moneyMap.has(m) ? moneyMap.get(m).m2_abs : null));
  const m1M2Spread = sliced.map((_, i) =>
    Number.isFinite(m1Yoy[i]) && Number.isFinite(m2Yoy[i]) ? round(m1Yoy[i] - m2Yoy[i], 2) : null
  );

  // 准货币（M2 - M1，万亿元）、准货币同比（%）、准货币单月增量（亿元）
  const quasiMoney = sliced.map((m) => {
    const row = moneyMap.get(m);
    if (!row || row.quasi_abs_yi === null) return null;
    return round(row.quasi_abs_yi / 10000, 2);
  });
  const quasiMoneyYoy = sliced.map((m) => {
    const row = moneyMap.get(m);
    if (!row) return null;
    if (row.m1_yi !== null && row.m2_yi !== null && row.quasi_abs_yi !== null) {
      const prevYear = moneyMap.get(prevMonthKey(m, 12));
      if (prevYear && prevYear.m1_yi !== null && prevYear.m2_yi !== null && prevYear.quasi_abs_yi > 0) {
        return round(((row.quasi_abs_yi - prevYear.quasi_abs_yi) / prevYear.quasi_abs_yi) * 100, 2);
      }
    }
    return row.quasi_yoy_direct;
  });
  const quasiMoneyDelta = sliced.map((m) => {
    const row = moneyMap.get(m);
    if (!row) return null;
    if (row.m1_yi !== null && row.m2_yi !== null && row.quasi_abs_yi !== null) {
      const prevM = moneyMap.get(prevMonthKey(m, 1));
      if (prevM && prevM.m1_yi !== null && prevM.m2_yi !== null && prevM.quasi_abs_yi !== null) {
        return round(row.quasi_abs_yi - prevM.quasi_abs_yi, 1);
      }
    }
    return row.quasi_delta_direct;
  });

  const cpiYoy = sliced.map((m) => (cpiMap.has(m) ? cpiMap.get(m) : null));
  const ppiYoy = sliced.map((m) => (ppiMap.has(m) ? ppiMap.get(m) : null));
  const cpiPpiSpread = sliced.map((_, i) =>
    Number.isFinite(cpiYoy[i]) && Number.isFinite(ppiYoy[i]) ? round(cpiYoy[i] - ppiYoy[i], 2) : null
  );

  const rmbLoan = sliced.map((m) => (loanMap.has(m) ? loanMap.get(m).rmb_loan : null));
  const rmbLoanYoy = sliced.map((m) => (loanMap.has(m) ? loanMap.get(m).rmb_loan_yoy : null));
  const rmbLoanAcc = sliced.map((m) => (loanMap.has(m) ? loanMap.get(m).rmb_loan_acc : null));
  const rmbLoanAccYoy = sliced.map((m) => (loanMap.has(m) ? loanMap.get(m).rmb_loan_acc_yoy : null));
  const tsfNew = sliced.map((m) => (tsfMap.has(m) ? tsfMap.get(m) : null));

  const retailTotal = sliced.map((m) => (retailMap.has(m) ? retailMap.get(m).retail_total : null));
  const retailYoy = sliced.map((m) => (retailMap.has(m) ? retailMap.get(m).retail_yoy : null));
  const retailAccYoy = sliced.map((m) => (retailMap.has(m) ? retailMap.get(m).retail_acc_yoy : null));

  const exportYoy = sliced.map((m) => (customsMap.has(m) ? customsMap.get(m).export_yoy : null));
  const importYoy = sliced.map((m) => (customsMap.has(m) ? customsMap.get(m).import_yoy : null));
  const exportUsd = sliced.map((m) => (customsMap.has(m) ? customsMap.get(m).export_usd : null));
  const importUsd = sliced.map((m) => (customsMap.has(m) ? customsMap.get(m).import_usd : null));
  const tradeBalanceUsd = sliced.map((m) => (customsMap.has(m) ? customsMap.get(m).trade_balance_usd : null));

  function latestValid(arr) {
    for (let i = arr.length - 1; i >= 0; i -= 1) {
      if (Number.isFinite(arr[i])) {
        let prev = null;
        for (let j = i - 1; j >= 0; j -= 1) {
          if (Number.isFinite(arr[j])) {
            prev = arr[j];
            break;
          }
        }
        return {
          value: arr[i],
          prev,
          delta: prev !== null ? round(arr[i] - prev, 2) : null,
          month: sliced[i],
          pct_5y: calcPercentile(arr, arr[i])
        };
      }
    }
    return { value: null, prev: null, delta: null, month: null, pct_5y: null };
  }

  const latestM1 = latestValid(m1Yoy);
  const latestM2 = latestValid(m2Yoy);
  const latestM1Abs = latestValid(m1Abs);
  const latestM2Abs = latestValid(m2Abs);
  const latestM1M2 = latestValid(m1M2Spread);
  const latestQuasi = latestValid(quasiMoney);
  const latestQuasiYoy = latestValid(quasiMoneyYoy);
  const latestQuasiDelta = latestValid(quasiMoneyDelta);
  const latestCpi = latestValid(cpiYoy);
  const latestPpi = latestValid(ppiYoy);
  const latestCpiPpi = latestValid(cpiPpiSpread);
  const latestLoan = latestValid(rmbLoan);
  const latestLoanYoy = latestValid(rmbLoanYoy);
  const latestLoanAcc = latestValid(rmbLoanAcc);
  const latestLoanAccYoy = latestValid(rmbLoanAccYoy);
  const latestTsf = latestValid(tsfNew);
  const latestRetail = latestValid(retailYoy);
  const latestRetailAcc = latestValid(retailAccYoy);
  const latestRetailTotal = latestValid(retailTotal);
  const latestExport = latestValid(exportYoy);
  const latestImport = latestValid(importYoy);
  const latestExportUsd = latestValid(exportUsd);
  const latestImportUsd = latestValid(importUsd);
  const latestBalance = latestValid(tradeBalanceUsd);

  const asOf = [
    latestM1.month,
    latestCpi.month,
    latestPpi.month,
    latestLoan.month,
    latestRetail.month,
    latestExport.month
  ].filter(Boolean).sort().pop() || sliced[sliced.length - 1];

  return {
    as_of: asOf,
    updated_at: updatedAt,
    source: '中国人民银行、国家统计局、海关总署与商务部（月度宏观核心指标）',
    months: sliced,
    latest: {
      m1_yoy: latestM1.value,
      m1_delta: latestM1.delta,
      m1_abs: latestM1Abs.value,
      m2_yoy: latestM2.value,
      m2_delta: latestM2.delta,
      m2_abs: latestM2Abs.value,
      m1_m2_spread: latestM1M2.value,
      m1_m2_spread_delta: latestM1M2.delta,
      m1_m2_spread_pct: latestM1M2.pct_5y,
      money_month: latestM1.month,

      quasi_money: latestQuasi.value,
      quasi_money_yoy: latestQuasiYoy.value,
      quasi_money_yoy_delta: latestQuasiYoy.delta,
      quasi_money_yoy_pct: latestQuasiYoy.pct_5y,
      quasi_money_delta: latestQuasiDelta.value,
      quasi_month: latestQuasi.month || latestM2.month,

      cpi_yoy: latestCpi.value,
      cpi_delta: latestCpi.delta,
      cpi_pct: latestCpi.pct_5y,
      ppi_yoy: latestPpi.value,
      ppi_delta: latestPpi.delta,
      cpi_ppi_spread: latestCpiPpi.value,
      cpi_ppi_spread_delta: latestCpiPpi.delta,
      cpi_ppi_spread_pct: latestCpiPpi.pct_5y,
      price_month: latestCpi.month || latestPpi.month,

      rmb_loan: latestLoan.value,
      rmb_loan_delta: latestLoan.delta,
      rmb_loan_yoy: latestLoanYoy.value,
      rmb_loan_acc: latestLoanAcc.value,
      rmb_loan_acc_yoy: latestLoanAccYoy.value,
      rmb_loan_acc_yoy_delta: latestLoanAccYoy.delta,
      rmb_loan_acc_yoy_pct: latestLoanAccYoy.pct_5y,
      loan_month: latestLoan.month,

      tsf_new: latestTsf.value,
      tsf_delta: latestTsf.delta,
      tsf_month: latestTsf.month,

      retail_total: latestRetailTotal.value,
      retail_yoy: latestRetail.value,
      retail_delta: latestRetail.delta,
      retail_pct: latestRetail.pct_5y,
      retail_acc_yoy: latestRetailAcc.value,
      retail_month: latestRetail.month,

      export_yoy: latestExport.value,
      export_delta: latestExport.delta,
      export_pct: latestExport.pct_5y,
      export_usd: latestExportUsd.value,
      import_yoy: latestImport.value,
      import_delta: latestImport.delta,
      import_usd: latestImportUsd.value,
      trade_balance_usd: latestBalance.value,
      trade_balance_delta: latestBalance.delta,
      trade_balance_pct: latestBalance.pct_5y,
      customs_month: latestExport.month || latestBalance.month
    },
    series: {
      m1_yoy: m1Yoy,
      m2_yoy: m2Yoy,
      m1_abs: m1Abs,
      m2_abs: m2Abs,
      m1_m2_spread: m1M2Spread,
      quasi_money: quasiMoney,
      quasi_money_yoy: quasiMoneyYoy,
      quasi_money_delta: quasiMoneyDelta,
      cpi_yoy: cpiYoy,
      ppi_yoy: ppiYoy,
      cpi_ppi_spread: cpiPpiSpread,
      rmb_loan: rmbLoan,
      rmb_loan_yoy: rmbLoanYoy,
      rmb_loan_acc: rmbLoanAcc,
      rmb_loan_acc_yoy: rmbLoanAccYoy,
      tsf_new: tsfNew,
      retail_total: retailTotal,
      retail_yoy: retailYoy,
      retail_acc_yoy: retailAccYoy,
      export_yoy: exportYoy,
      import_yoy: importYoy,
      export_usd: exportUsd,
      import_usd: importUsd,
      trade_balance_usd: tradeBalanceUsd
    }
  };
}

async function fetchReport(reportName, columns, pageSize = 84) {
  const url = `${API_URL}?reportName=${reportName}&columns=${columns}&sortColumns=REPORT_DATE&sortTypes=-1&pageSize=${pageSize}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BlogMacroBot/1.0)' },
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new Error(`${reportName} HTTP ${res.status}`);
  const json = await res.json();
  return json?.result?.data || [];
}

async function fetchMofcomTsf() {
  const res = await fetch(MOFCOM_TSF_URL, {
    method: 'POST',
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; BlogMacroBot/1.0)',
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: '',
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) throw new Error(`MOFCOM TSF HTTP ${res.status}`);
  const json = await res.json();
  return Array.isArray(json) ? json : [];
}

function fallbackRowsFromPrev(prev) {
  if (!prev || !Array.isArray(prev.months) || !prev.months.length) {
    return { moneyRows: [], cpiRows: [], ppiRows: [], loanRows: [], tsfRows: [], retailRows: [], customsRows: [] };
  }
  const s = prev.series || {};
  return {
    moneyRows: prev.months.map((m, i) => ({
      month: m,
      m1_yoy: s.m1_yoy?.[i],
      m2_yoy: s.m2_yoy?.[i],
      m1_abs: s.m1_abs?.[i],
      m2_abs: s.m2_abs?.[i],
      quasi_money: s.quasi_money?.[i],
      quasi_money_yoy: s.quasi_money_yoy?.[i],
      quasi_money_delta: s.quasi_money_delta?.[i]
    })),
    cpiRows: prev.months.map((m, i) => ({ month: m, cpi_yoy: s.cpi_yoy?.[i] })),
    ppiRows: prev.months.map((m, i) => ({ month: m, ppi_yoy: s.ppi_yoy?.[i] })),
    loanRows: prev.months.map((m, i) => ({
      month: m,
      rmb_loan: s.rmb_loan?.[i],
      rmb_loan_yoy: s.rmb_loan_yoy?.[i],
      rmb_loan_acc: s.rmb_loan_acc?.[i],
      rmb_loan_acc_yoy: s.rmb_loan_acc_yoy?.[i]
    })),
    tsfRows: prev.months.map((m, i) => ({ month: m, tsf_new: s.tsf_new?.[i] })),
    retailRows: prev.months.map((m, i) => ({
      month: m,
      retail_total: s.retail_total?.[i],
      retail_yoy: s.retail_yoy?.[i],
      retail_acc_yoy: s.retail_acc_yoy?.[i]
    })),
    customsRows: prev.months.map((m, i) => ({
      month: m,
      export_yoy: s.export_yoy?.[i],
      import_yoy: s.import_yoy?.[i],
      export_usd: s.export_usd?.[i],
      import_usd: s.import_usd?.[i],
      trade_balance_usd: s.trade_balance_usd?.[i]
    }))
  };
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

  const fb = fallbackRowsFromPrev(prev);
  let payload = fb;

  if (!offline) {
    const safeFetch = async (label, fn, fallback) => {
      try {
        const rows = await fn();
        if (Array.isArray(rows) && rows.length) return rows;
        console.warn(`[sync-cn-macro] ${label} 返回空数据，回退历史快照`);
        return fallback;
      } catch (err) {
        console.warn(`[sync-cn-macro] ${label} 同步失败，回退历史快照：${err.message}`);
        return fallback;
      }
    };

    const [moneyRows, cpiRows, ppiRows, loanRows, tsfRows, retailRows, customsRows] = await Promise.all([
      safeFetch('M1/M2', () => fetchReport('RPT_ECONOMY_CURRENCY_SUPPLY', 'REPORT_DATE,CURRENCY,CURRENCY_SAME,BASIC_CURRENCY,BASIC_CURRENCY_SAME'), fb.moneyRows),
      safeFetch('CPI', () => fetchReport('RPT_ECONOMY_CPI', 'REPORT_DATE,NATIONAL_SAME'), fb.cpiRows),
      safeFetch('PPI', () => fetchReport('RPT_ECONOMY_PPI', 'REPORT_DATE,BASE_SAME'), fb.ppiRows),
      safeFetch('新增人民币贷款', () => fetchReport('RPT_ECONOMY_RMB_LOAN', 'REPORT_DATE,RMB_LOAN,RMB_LOAN_SAME,RMB_LOAN_ACCUMULATE,LOAN_ACCUMULATE_SAME'), fb.loanRows),
      safeFetch('社融增量', () => fetchMofcomTsf(), fb.tsfRows),
      safeFetch('社零消费', () => fetchReport('RPT_ECONOMY_TOTAL_RETAIL', 'REPORT_DATE,RETAIL_TOTAL,RETAIL_TOTAL_SAME,RETAIL_ACCUMULATE_SAME'), fb.retailRows),
      safeFetch('海关进出口', () => fetchReport('RPT_ECONOMY_CUSTOMS', 'REPORT_DATE,EXIT_BASE,IMPORT_BASE,EXIT_BASE_SAME,IMPORT_BASE_SAME'), fb.customsRows)
    ]);

    payload = { moneyRows, cpiRows, ppiRows, loanRows, tsfRows, retailRows, customsRows };
  } else if (!prev || !Array.isArray(prev.months) || !prev.months.length) {
    throw new Error('离线模式下未找到可用的 _data/cn_macro.json 历史快照');
  }

  const next = buildCnMacroSnapshot(payload);
  if (!force && prev && stableComparable(prev) === stableComparable(next)) {
    console.log(`[sync-cn-macro] 数据无实质变化（截至 ${next.as_of}），跳过写入。`);
    return;
  }

  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  console.log(
    `[sync-cn-macro] 已更新 ${OUTPUT_PATH}（截至 ${next.as_of}，共 ${next.months.length} 个月；` +
    `M1 ${next.latest.m1_yoy}% / M2 ${next.latest.m2_yoy}% / CPI ${next.latest.cpi_yoy}% / PPI ${next.latest.ppi_yoy}% / ` +
    `社零 ${next.latest.retail_yoy}% / 出口 ${next.latest.export_yoy}% / 新增信贷 ${next.latest.rmb_loan}亿 / 准货币 ${next.latest.quasi_money}万亿）`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('[sync-cn-macro] 执行失败:', err);
    process.exit(1);
  });
}
