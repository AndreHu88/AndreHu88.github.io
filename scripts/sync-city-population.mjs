#!/usr/bin/env node
/**
 * 自动同步中国 36 个重点城市年度常住人口数据
 * 自动化信源：红黑统计公报库 WordPress JSON API（tjgb.hongheiku.com/wp-json/wp/v2/posts），
 *             直接检索各市官方《国民经济和社会发展统计公报》全文并提取常住人口、城镇化率、自然增长及公报原文链接。
 * 历史底座：_data/city_population_raw.json（2015–2024 历年常住人口基线）
 * 输出：_data/city_population.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const RAW_PATH = path.join(ROOT, '_data', 'city_population_raw.json');
const OUTPUT_PATH = path.join(ROOT, '_data', 'city_population.json');
const TJGB_API = 'https://tjgb.hongheiku.com/wp-json/wp/v2/posts';

function round(val, digits = 2) {
  if (!Number.isFinite(val)) return null;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&permil;/gi, '‰')
    .replace(/&#8211;|&#8212;/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 严格匹配市级统计公报标题，排除下辖区县（如“深圳市龙岗区”）
 */
export function matchCityCommuniqueTitle(title, city, targetYear) {
  const clean = stripHtml(title)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^（[^）]+）|^\([^)]+\)|^\[[^\]]+\]/g, '')
    .replace(/（[^）]*）$|\([^)]*\)$/g, '')
    .trim();
  const reA = new RegExp(`^${city}市?${targetYear}年国民经济和社会发展统计公报$`);
  const reB = new RegExp(`^${targetYear}年${city}市?国民经济和社会发展统计公报$`);
  return reA.test(clean) || reB.test(clean);
}

/**
 * 从官方统计公报正文提取常住人口（万人）、城镇化率（%）与自然增长（万人）
 */
export function parseCommuniquePopulation(htmlOrText, expectedPopWan) {
  const text = stripHtml(htmlOrText);

  // 1. 提取全市常住人口（排除“城镇/乡村/农村/城区/户籍”等子口径，兼容脚注[4]与千分位逗号）
  const cleanText = text.replace(/\[\d+\]/g, '').replace(/(\d),(\d{3})/g, '$1$2');
  const popPatterns = [
    /(?:全市|年末|全年末|年末全市)常住人口(?:总数|总量)?(?:达到|达|为|约)?\s*(\d{3,4}(?:\.\d{1,3})?)\s*万人/,
    /(?<![城镇乡村农村城区户籍])常住人口(?:总数|总量)?(?:达到|达|为|约)?\s*(\d{3,4}(?:\.\d{1,3})?)\s*万人/
  ];

  let popWan = null;
  for (const re of popPatterns) {
    const m = cleanText.match(re);
    if (m) {
      const val = Number(m[1]);
      // 单年常住人口变动合理阈值收敛至 ±8%，杜绝子口径误匹配
      if (Number.isFinite(val) && val > 100 && (!expectedPopWan || Math.abs(val - expectedPopWan) / expectedPopWan < 0.08)) {
        popWan = round(val, 2);
        break;
      }
    }
  }

  // 2. 提取常住人口城镇化率（%）
  let urbRate = null;
  const urbPatterns = [
    /常住人口城镇化率(?:达到|达|为)?\s*(\d{2}(?:\.\d{1,2})?)\s*%/,
    /城镇化率(?:达到|达|为)?\s*(\d{2}(?:\.\d{1,2})?)\s*%/,
    /城镇常住人口[^。]{0,40}占常住人口(?:的)?比重(?:（[^）]*）)?(?:达到|达|为)?\s*(\d{2}(?:\.\d{1,2})?)\s*%/
  ];
  for (const re of urbPatterns) {
    const m = text.match(re);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val >= 40 && val <= 100) {
        urbRate = round(val, 1);
        break;
      }
    }
  }

  // 3. 提取自然增长（优先“自然增长人口 X 万人”，其次“出生人口 - 死亡人口”，再次“自然增长率 ‰ × 总人口”）
  let naturalGrowth = null;
  const natDirect = text.match(/自然增长人口(?:为)?\s*([+-−-]?\d+(?:\.\d{1,2})?)\s*万人/);
  if (natDirect) {
    naturalGrowth = round(Number(natDirect[1].replace('−', '-')), 2);
  } else {
    const birthMatch = text.match(/(?:全年|常住)?出生人口(?:为)?\s*(\d+(?:\.\d{1,2})?)\s*万人/);
    const deathMatch = text.match(/(?:全年|常住)?死亡人口(?:为)?\s*(\d+(?:\.\d{1,2})?)\s*万人/);
    if (birthMatch && deathMatch) {
      naturalGrowth = round(Number(birthMatch[1]) - Number(deathMatch[1]), 2);
    } else if (popWan) {
      const natRateMatch = text.match(/(?:人口)?自然增长率(?:为)?\s*([+-−-]?\d+(?:\.\d{1,2})?)\s*‰/);
      if (natRateMatch) {
        const ratePermille = Number(natRateMatch[1].replace('−', '-'));
        if (Number.isFinite(ratePermille) && Math.abs(ratePermille) < 30) {
          naturalGrowth = round((popWan * ratePermille) / 1000, 2);
        }
      }
    }
  }

  return { popWan, urbRate, naturalGrowth };
}

async function fetchCityCommunique(city, targetYear, expectedPopWan) {
  const query = encodeURIComponent(`${city}市 ${targetYear}`);
  const url = `${TJGB_API}?search=${query}&per_page=25&_fields=id,link,title,content`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) return null;
  const posts = await res.json();
  if (!Array.isArray(posts) || posts.length === 0) return null;

  const matched = posts.find((p) => matchCityCommuniqueTitle(p?.title?.rendered, city, targetYear));
  if (!matched) return null;

  const parsed = parseCommuniquePopulation(matched?.content?.rendered || '', expectedPopWan);
  if (!Number.isFinite(parsed.popWan)) return null;

  const safeLink = typeof matched.link === 'string' && /^https:\/\/tjgb\.hongheiku\.com\//i.test(matched.link)
    ? matched.link
    : null;

  return {
    year: targetYear,
    popWan: parsed.popWan,
    urbRate: parsed.urbRate,
    naturalGrowth: parsed.naturalGrowth,
    source_title: stripHtml(matched.title.rendered),
    source_url: safeLink
  };
}

export function buildPopulationSnapshot(raw, liveUpdates = {}, options = {}) {
  const baseYears = raw.years || [];
  if (baseYears.length < 2) throw new Error('years must contain at least 2 entries');
  const updatedAt = options.updatedAt || new Date().toISOString();
  const prevSnapshot = options.prevSnapshot || null;

  const prevCityMap = new Map();
  if (prevSnapshot && Array.isArray(prevSnapshot.cities) && Array.isArray(prevSnapshot.years)) {
    for (const pc of prevSnapshot.cities) {
      prevCityMap.set(pc.city, { years: prevSnapshot.years, city: pc });
    }
  }

  const updateYears = Object.values(liveUpdates).map((u) => u && u.year).filter(Number.isFinite);
  const prevMaxYear = prevSnapshot && Array.isArray(prevSnapshot.years) && prevSnapshot.years.length
    ? prevSnapshot.years[prevSnapshot.years.length - 1]
    : baseYears[baseYears.length - 1];
  const maxYear = Math.max(baseYears[baseYears.length - 1], prevMaxYear, ...(updateYears.length ? updateYears : [0]));

  // 连续生成完整年份轴，避免跨年（如 2027 拉取 2026）跳过中间年份
  const years = [];
  for (let y = baseYears[0]; y <= maxYear; y += 1) years.push(y);

  const cities = (raw.cities || []).map((item) => {
    const byYear = new Map();
    baseYears.forEach((y, idx) => {
      if (Number.isFinite(item.population[idx])) byYear.set(y, item.population[idx]);
    });
    const prevRec = prevCityMap.get(item.city);
    if (prevRec) {
      prevRec.years.forEach((y, idx) => {
        const v = prevRec.city.population && prevRec.city.population[idx];
        if (y > baseYears[baseYears.length - 1] && Number.isFinite(v)) byYear.set(y, v);
      });
    }
    const live = liveUpdates[item.city] || null;
    if (live && Number.isFinite(live.year) && Number.isFinite(live.popWan)) {
      byYear.set(live.year, live.popWan);
    }

    const pop = years.map((y) => (byYear.has(y) ? byYear.get(y) : null));

    // 找到该城最新的有效年份索引
    let latestIdx = pop.length - 1;
    while (latestIdx > 0 && !Number.isFinite(pop[latestIdx])) latestIdx -= 1;
    const latestYear = years[latestIdx];
    const latest = pop[latestIdx];
    const prev = latestIdx > 0 ? pop[latestIdx - 1] : null;
    const delta1y = Number.isFinite(latest) && Number.isFinite(prev) ? round(latest - prev, 2) : null;
    const pct1y = delta1y !== null && prev > 0 ? round((delta1y / prev) * 100, 2) : null;

    const idx5y = Math.max(0, latestIdx - 5);
    const delta5y = Number.isFinite(latest) && Number.isFinite(pop[idx5y]) ? round(latest - pop[idx5y], 2) : null;
    const pct5y = delta5y !== null && pop[idx5y] > 0 ? round((delta5y / pop[idx5y]) * 100, 2) : null;

    const deltaAll = Number.isFinite(latest) && Number.isFinite(pop[0]) ? round(latest - pop[0], 2) : null;
    const pctAll = deltaAll !== null && pop[0] > 0 ? round((deltaAll / pop[0]) * 100, 2) : null;

    const annualDeltas = pop.map((v, i) =>
      i === 0 || !Number.isFinite(v) || !Number.isFinite(pop[i - 1]) ? null : round(v - pop[i - 1], 2)
    );

    const naturalGrowth = live && Number.isFinite(live.naturalGrowth)
      ? live.naturalGrowth
      : (latestYear === baseYears[baseYears.length - 1] && Number.isFinite(Number(item.natural_growth))
        ? round(Number(item.natural_growth), 2)
        : null);
    const netMigration = naturalGrowth !== null && delta1y !== null ? round(delta1y - naturalGrowth, 2) : null;
    const urbRate = live && Number.isFinite(live.urbRate)
      ? live.urbRate
      : (Number.isFinite(Number(item.urbanization_rate)) ? round(Number(item.urbanization_rate), 1) : null);

    return {
      city: item.city,
      tier: item.tier,
      tier_label: item.tier_label,
      region: item.region,
      latest_year: latestYear,
      latest_pop: latest,
      delta_1y: delta1y,
      pct_1y: pct1y,
      delta_5y: delta5y,
      pct_5y: pct5y,
      delta_all: deltaAll,
      pct_all: pctAll,
      natural_growth: naturalGrowth,
      net_migration: netMigration,
      urbanization_rate: urbRate,
      source_title: (live && live.source_title) || `${item.city}${latestYear}年国民经济和社会发展统计公报`,
      source_url: (live && live.source_url) || null,
      population: pop,
      annual_deltas: annualDeltas
    };
  });

  const growingCount = cities.filter((c) => Number.isFinite(c.delta_1y) && c.delta_1y > 0).length;
  const flatCount = cities.filter((c) => Number.isFinite(c.delta_1y) && c.delta_1y === 0).length;
  const shrinkingCount = cities.filter((c) => Number.isFinite(c.delta_1y) && c.delta_1y < 0).length;

  const byDeltaDesc = cities.filter((c) => Number.isFinite(c.delta_1y)).sort((a, b) => b.delta_1y - a.delta_1y);
  const byMigrationDesc = cities.filter((c) => Number.isFinite(c.net_migration)).sort((a, b) => b.net_migration - a.net_migration);
  const verifiedLiveCount = Object.keys(liveUpdates).length;

  return {
    as_of: String(years[years.length - 1]),
    updated_at: updatedAt,
    source: '各市统计局《国民经济和社会发展统计公报》（经红黑统计公报库公开接口自动抓取核验）',
    source_api: 'https://tjgb.hongheiku.com/',
    years,
    summary: {
      total_cities: cities.length,
      verified_latest_count: verifiedLiveCount,
      growing_count: growingCount,
      flat_count: flatCount,
      shrinking_count: shrinkingCount,
      top_gainers: byDeltaDesc.slice(0, 3).map((c) => ({ city: c.city, delta_1y: c.delta_1y, latest_pop: c.latest_pop, latest_year: c.latest_year })),
      top_migration: byMigrationDesc.slice(0, 3).map((c) => ({ city: c.city, net_migration: c.net_migration, delta_1y: c.delta_1y })),
      top_shrinking: byDeltaDesc.slice(-3).reverse().map((c) => ({ city: c.city, delta_1y: c.delta_1y, latest_pop: c.latest_pop }))
    },
    cities
  };
}

async function main() {
  const offline = process.argv.includes('--offline');
  const force = process.argv.includes('--force');
  const raw = JSON.parse(fs.readFileSync(RAW_PATH, 'utf8'));
  const targetYear = Math.max(2025, new Date().getFullYear() - 1);
  const liveUpdates = {};

  let prevSnapshot = null;
  if (fs.existsSync(OUTPUT_PATH)) {
    try { prevSnapshot = JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8')); } catch { prevSnapshot = null; }
  }

  if (!offline) {
    console.log(`Fetching official ${targetYear} statistical communiques for ${raw.cities.length} cities from tjgb.hongheiku.com...`);
    for (let i = 0; i < raw.cities.length; i += 4) {
      const batch = raw.cities.slice(i, i + 4);
      const results = await Promise.all(
        batch.map(async (c) => {
          const expected = c.population[c.population.length - 1];
          try {
            const res = await fetchCityCommunique(c.city, targetYear, expected);
            return { city: c.city, res };
          } catch {
            return { city: c.city, res: null };
          }
        })
      );
      for (const { city, res } of results) {
        if (res) liveUpdates[city] = res;
      }
    }
    console.log(`Matched & parsed ${Object.keys(liveUpdates).length} / ${raw.cities.length} official ${targetYear} communiques.`);
  }

  // 当 --force 时丢弃旧快照避免残留历史错误值，否则保留跨年历史
  const snapshot = buildPopulationSnapshot(raw, liveUpdates, { prevSnapshot: force ? null : prevSnapshot });

  if (!force && prevSnapshot) {
    const prevComparable = { ...prevSnapshot, updated_at: '' };
    const nextComparable = { ...snapshot, updated_at: '' };
    if (JSON.stringify(prevComparable) === JSON.stringify(nextComparable)) {
      console.log(`No data change since ${prevSnapshot.as_of}; skipping write.`);
      return;
    }
  }

  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  console.log(
    `Saved ${OUTPUT_PATH} (as_of=${snapshot.as_of}, verified_${targetYear}=${snapshot.summary.verified_latest_count}/${snapshot.cities.length}, ` +
    `增长=${snapshot.summary.growing_count} / 持平=${snapshot.summary.flat_count} / 缩量=${snapshot.summary.shrinking_count})`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('sync-city-population failed:', err);
    process.exit(1);
  });
}
