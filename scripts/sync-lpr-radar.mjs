#!/usr/bin/env node
/**
 * 同步中国贷款市场报价利率（LPR 1年期 & 5年期以上，2019-08 改革至今）
 * 数据源：全国银行间同业拆借中心 / 央行公布（经东方财富数据中心 RPTA_WEB_RATE 汇总接口自动同步）
 * 输出：_data/lpr_radar.json（按月去重聚合 + 关键降息事件 + 100万30年月供基准体感）
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT, '_data', 'lpr_radar.json');
const API_URL = 'https://datacenter-web.eastmoney.com/api/data/v1/get';

function round(val, digits = 2) {
  if (!Number.isFinite(val)) return null;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

/**
 * 计算等额本息月供（元）
 * @param {number} principalWan 贷款本金（万元）
 * @param {number} annualRatePct 年利率（%），如 3.5
 * @param {number} years 贷款年限，如 30
 */
export function calcMonthlyPayment(principalWan, annualRatePct, years = 30) {
  if (!Number.isFinite(principalWan) || principalWan <= 0 || !Number.isFinite(annualRatePct) || annualRatePct < 0 || !Number.isFinite(years) || years <= 0) {
    return null;
  }
  const principal = principalWan * 10000;
  const n = Math.round(years * 12);
  if (annualRatePct === 0) return round(principal / n, 2);
  const r = annualRatePct / 100 / 12;
  const factor = (1 + r) ** n;
  return round((principal * r * factor) / (factor - 1), 2);
}

/**
 * 将原始 LPR 记录按月（2019-08 起，取每月最新有效报价）聚合，并提取历次调息节点与月供体感
 */
export function buildLprSnapshot(rows, { updatedAt = new Date().toISOString() } = {}) {
  const byMonth = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const rawDate = String(row.TRADE_DATE || row.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) continue;
    const month = rawDate.slice(0, 7);
    if (month < '2019-08') continue;
    const lpr1y = Number(row.LPR1Y ?? row.lpr_1y);
    const lpr5y = Number(row.LPR5Y ?? row.lpr_5y);
    if (!Number.isFinite(lpr1y) || !Number.isFinite(lpr5y)) continue;
    const prev = byMonth.get(month);
    if (!prev || rawDate >= prev.date) {
      byMonth.set(month, {
        month,
        date: rawDate,
        lpr_1y: round(lpr1y, 2),
        lpr_5y: round(lpr5y, 2)
      });
    }
  }

  const series = Array.from(byMonth.values()).sort((a, b) => a.month.localeCompare(b.month));
  if (!series.length) {
    throw new Error('No valid LPR monthly series available since 2019-08');
  }

  const months = series.map((s) => s.month);
  const dates = series.map((s) => s.date);
  const lpr1y = series.map((s) => s.lpr_1y);
  const lpr5y = series.map((s) => s.lpr_5y);

  const changes = [];
  for (let i = 1; i < series.length; i += 1) {
    const d1 = round((series[i].lpr_1y - series[i - 1].lpr_1y) * 100, 0);
    const d5 = round((series[i].lpr_5y - series[i - 1].lpr_5y) * 100, 0);
    if (d1 !== 0 || d5 !== 0) {
      changes.push({
        month: series[i].month,
        date: series[i].date,
        lpr_1y: series[i].lpr_1y,
        lpr_5y: series[i].lpr_5y,
        delta_1y_bp: d1,
        delta_5y_bp: d5
      });
    }
  }

  const first = series[0];
  const latest = series[series.length - 1];
  const peak5y = Math.max(...lpr5y);
  const peak5yMonth = months[lpr5y.indexOf(peak5y)];
  const peak1y = Math.max(...lpr1y);

  const payPeak100w = calcMonthlyPayment(100, peak5y, 30);
  const payLatest100w = calcMonthlyPayment(100, latest.lpr_5y, 30);
  const monthlySave100w = payPeak100w !== null && payLatest100w !== null ? round(payPeak100w - payLatest100w, 0) : null;
  const totalInterestSave100wWan = monthlySave100w !== null ? round((monthlySave100w * 360) / 10000, 1) : null;

  const last5yChange = [...changes].reverse().find((c) => c.delta_5y_bp !== 0) || null;

  return {
    as_of: latest.date,
    as_of_month: latest.month,
    updated_at: updatedAt,
    source: '全国银行间同业拆借中心（中国人民银行授权公布 LPR）',
    earliest_month: first.month,
    latest: {
      date: latest.date,
      month: latest.month,
      lpr_1y: latest.lpr_1y,
      lpr_5y: latest.lpr_5y,
      spread_5y_1y_bp: round((latest.lpr_5y - latest.lpr_1y) * 100, 0),
      cum_change_1y_bp: round((latest.lpr_1y - first.lpr_1y) * 100, 0),
      cum_change_5y_bp: round((latest.lpr_5y - first.lpr_5y) * 100, 0),
      peak_1y: peak1y,
      peak_5y: peak5y,
      peak_5y_month: peak5yMonth,
      last_5y_change_month: last5yChange ? last5yChange.month : null,
      last_5y_change_bp: last5yChange ? last5yChange.delta_5y_bp : 0,
      monthly_payment_peak_100w: payPeak100w,
      monthly_payment_latest_100w: payLatest100w,
      monthly_save_100w: monthlySave100w,
      total_interest_save_100w_wan: totalInterestSave100wWan
    },
    months,
    dates,
    lpr_1y: lpr1y,
    lpr_5y: lpr5y,
    changes
  };
}

async function fetchLprRows() {
  const all = [];
  for (let page = 1; page <= 5; page += 1) {
    const url = `${API_URL}?reportName=RPTA_WEB_RATE&columns=TRADE_DATE,LPR1Y,LPR5Y&sortColumns=TRADE_DATE&sortTypes=-1&pageSize=500&pageNumber=${page}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BlogMacroBot/1.0)' },
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const data = json?.result?.data || [];
    if (!data.length) break;
    all.push(...data);
    const oldest = String(data[data.length - 1].TRADE_DATE || '').slice(0, 7);
    if (oldest && oldest < '2019-08') break;
    if (page >= (json?.result?.pages || 1)) break;
  }
  return all;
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

  let rows = null;
  if (!offline) {
    try {
      rows = await fetchLprRows();
    } catch (err) {
      console.warn(`[sync-lpr-radar] 在线同步失败，回退历史快照：${err.message}`);
    }
  }

  if (!rows || !rows.length) {
    if (!prev || !Array.isArray(prev.months) || !prev.months.length) {
      throw new Error('离线模式下未找到可用的 _data/lpr_radar.json 历史快照');
    }
    rows = prev.months.map((m, i) => ({
      date: (prev.dates && prev.dates[i]) || `${m}-20`,
      lpr_1y: prev.lpr_1y[i],
      lpr_5y: prev.lpr_5y[i]
    }));
  }

  const next = buildLprSnapshot(rows);
  if (!force && prev && stableComparable(prev) === stableComparable(next)) {
    console.log(`[sync-lpr-radar] 数据无实质变化（最新 ${next.as_of}：1Y ${next.latest.lpr_1y}% / 5Y ${next.latest.lpr_5y}%），跳过写入。`);
    return;
  }

  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  console.log(`[sync-lpr-radar] 已更新 ${OUTPUT_PATH}（${next.earliest_month} 至 ${next.as_of_month}，共 ${next.months.length} 个月；1Y ${next.latest.lpr_1y}% / 5Y ${next.latest.lpr_5y}%）`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('[sync-lpr-radar] 执行失败:', err);
    process.exit(1);
  });
}
