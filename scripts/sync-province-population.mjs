#!/usr/bin/env node
/**
 * 自动同步中国内地 31 省（自治区、直辖市）年度常住总人口与新生人口数据
 * 历史底座：_data/province_population_raw.json（2016–2025 国家统计局《中国统计年鉴》与七普核验基线）
 * 自动化信源：红黑统计公报库 WordPress JSON API（tjgb.hongheiku.com/wp-json/wp/v2/posts），
 *             严格匹配省级《国民经济和社会发展统计公报》，核验公报原文链接并自动续写后续年度数据。
 * 输出：_data/province_population.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const RAW_PATH = path.join(ROOT, '_data', 'province_population_raw.json');
const OUTPUT_PATH = path.join(ROOT, '_data', 'province_population.json');
const TJGB_API = 'https://tjgb.hongheiku.com/wp-json/wp/v2/posts';

function round(val, digits = 2) {
  if (!Number.isFinite(val)) return null;
  const f = 10 ** digits;
  return Math.round(val * f) / f;
}

export const GROWTH_QUADRANTS = {
  dual_growth: { key: 'dual_growth', label: '双轮扩容', desc: '自然正增长 + 跨省净流入' },
  migration_driven: { key: 'migration_driven', label: '抢人托底', desc: '自然负增长但靠跨省流入托底' },
  natural_outflow: { key: 'natural_outflow', label: '生多外流', desc: '自然正增长但人口跨省流出' },
  dual_shrink: { key: 'dual_shrink', label: '双重收缩', desc: '自然负增长 + 跨省净流出' }
};

export function classifyGrowthQuadrant(naturalGrowthWan, netMigrationWan) {
  if (!Number.isFinite(naturalGrowthWan) || !Number.isFinite(netMigrationWan)) return null;
  if (naturalGrowthWan > 0 && netMigrationWan >= 0) return GROWTH_QUADRANTS.dual_growth;
  if (naturalGrowthWan <= 0 && netMigrationWan > 0) return GROWTH_QUADRANTS.migration_driven;
  if (naturalGrowthWan > 0 && netMigrationWan < 0) return GROWTH_QUADRANTS.natural_outflow;
  return GROWTH_QUADRANTS.dual_shrink;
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

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 严格匹配省级统计公报标题，排除地级市（如“吉林市”）与下辖区县
 */
export function matchProvinceCommuniqueTitle(title, province, fullName, targetYear) {
  const clean = stripHtml(title)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/^（[^）]+）|^\([^)]+\)|^\[[^\]]+\]/g, '')
    .replace(/（[^）]*）$|\([^)]*\)$/g, '')
    .replace(/^关于/, '')
    .trim();

  const full = escapeRegExp(fullName || province);
  const short = escapeRegExp(province);
  // 自治区也允许简称如“内蒙古2025年…”或“西藏2025年…”，但普通省绝不匹配“XX市”
  const namePattern = fullName && fullName.endsWith('自治区')
    ? `(?:${full}|${short}(?:自治区)?)`
    : full;

  const reA = new RegExp(`^${namePattern}${targetYear}年国民经济和社会发展统计公报$`);
  const reB = new RegExp(`^${targetYear}年${namePattern}国民经济和社会发展统计公报$`);
  return reA.test(clean) || reB.test(clean);
}

/**
 * 从省级官方统计公报正文提取常住人口（万人）、出生人口（万人）、出生率（‰）、自然增长率（‰）及城镇化率（%）
 */
export function parseProvinceCommunique(htmlOrText, expectedPopWan) {
  const text = stripHtml(htmlOrText);
  const cleanText = text.replace(/\[\d+\]/g, '').replace(/(\d),(\d{3})/g, '$1$2');

  // 1. 提取全省/全市/全区年末常住人口（排除城镇/乡村/户籍/城区子口径）
  const popPatterns = [
    /(?:全省|全市|全区|年末|全年末|年末全省|年末全市|年末全区)常住人口(?:总数|总量)?(?:达到|达|为|约)?\s*(\d{3,5}(?:\.\d{1,3})?)\s*万人/,
    /(?<![城镇乡村农村城区户籍])常住人口(?:总数|总量)?(?:达到|达|为|约)?\s*(\d{3,5}(?:\.\d{1,3})?)\s*万人/
  ];

  let popWan = null;
  for (const re of popPatterns) {
    const m = cleanText.match(re);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val >= 200 && val <= 15000 && (!expectedPopWan || Math.abs(val - expectedPopWan) / expectedPopWan < 0.08)) {
        popWan = round(val, 2);
        break;
      }
    }
  }

  // 2. 提取全年出生人口（万人）
  let birthsWan = null;
  const birthPatterns = [
    /(?:全年|常住)?出生人口(?:总数|总量)?(?:达到|达|为|约)?\s*(\d{1,3}(?:\.\d{1,2})?)\s*万人/,
    /人口出生(?:人数)?(?:达到|达|为|约)?\s*(\d{1,3}(?:\.\d{1,2})?)\s*万人/
  ];
  for (const re of birthPatterns) {
    const m = cleanText.match(re);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val >= 1 && val <= 250) {
        birthsWan = round(val, 2);
        break;
      }
    }
  }

  // 3. 提取人口出生率（‰）
  let birthRate = null;
  const birthRateMatch = cleanText.match(/(?:人口)?出生率(?:达到|达|为)?\s*(\d{1,2}(?:\.\d{1,2})?)\s*‰/);
  if (birthRateMatch) {
    const val = Number(birthRateMatch[1]);
    if (Number.isFinite(val) && val >= 1 && val <= 30) {
      birthRate = round(val, 2);
    }
  }

  // 4. 提取人口自然增长率（‰）
  let naturalRate = null;
  const natRateMatch = cleanText.match(/(?:人口)?自然增长率(?:达到|达|为)?\s*([+-−-]?\d{1,2}(?:\.\d{1,2})?)\s*‰/);
  if (natRateMatch) {
    const val = Number(natRateMatch[1].replace('−', '-'));
    if (Number.isFinite(val) && Math.abs(val) < 25) {
      naturalRate = round(val, 2);
    }
  }

  // 5. 提取常住人口城镇化率（%）
  let urbRate = null;
  const urbPatterns = [
    /常住人口城镇化率(?:达到|达|为)?\s*(\d{2}(?:\.\d{1,2})?)\s*%/,
    /城镇化率(?:达到|达|为)?\s*(\d{2}(?:\.\d{1,2})?)\s*%/
  ];
  for (const re of urbPatterns) {
    const m = cleanText.match(re);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val >= 30 && val <= 100) {
        urbRate = round(val, 2);
        break;
      }
    }
  }

  return { popWan, birthsWan, birthRate, naturalRate, urbRate };
}

async function fetchProvinceCommunique(province, fullName, targetYear, expectedPopWan) {
  const query = encodeURIComponent(`${fullName} ${targetYear}`);
  const url = `${TJGB_API}?search=${query}&per_page=25&_fields=id,link,title,content`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36' },
    signal: AbortSignal.timeout(15000)
  });
  if (!res.ok) return null;
  const posts = await res.json();
  if (!Array.isArray(posts) || posts.length === 0) return null;

  const matched = posts.find((p) => matchProvinceCommuniqueTitle(p?.title?.rendered, province, fullName, targetYear));
  if (!matched) return null;

  const parsed = parseProvinceCommunique(matched?.content?.rendered || '', expectedPopWan);
  const safeLink = typeof matched.link === 'string' && /^https:\/\/tjgb\.hongheiku\.com\//i.test(matched.link)
    ? matched.link
    : null;

  return {
    year: targetYear,
    popWan: parsed.popWan,
    birthsWan: parsed.birthsWan,
    birthRate: parsed.birthRate,
    naturalRate: parsed.naturalRate,
    urbRate: parsed.urbRate,
    source_title: stripHtml(matched.title.rendered),
    source_url: safeLink
  };
}

export function buildProvincePopulationSnapshot(raw, liveUpdates = {}, options = {}) {
  const baseYears = raw.years || [];
  if (baseYears.length < 2) throw new Error('years must contain at least 2 entries');
  const baseMaxYear = baseYears[baseYears.length - 1];
  const updatedAt = options.updatedAt || new Date().toISOString();
  const prevSnapshot = options.prevSnapshot || null;

  const prevProvMap = new Map();
  if (prevSnapshot && Array.isArray(prevSnapshot.provinces) && Array.isArray(prevSnapshot.years)) {
    for (const pp of prevSnapshot.provinces) {
      prevProvMap.set(pp.province, { years: prevSnapshot.years, item: pp });
    }
  }

  const updateYears = Object.values(liveUpdates)
    .filter((u) => u && Number.isFinite(u.year) && (Number.isFinite(u.popWan) || Number.isFinite(u.birthsWan)))
    .map((u) => u.year);
  const prevMaxYear = prevSnapshot && Array.isArray(prevSnapshot.years) && prevSnapshot.years.length
    ? prevSnapshot.years[prevSnapshot.years.length - 1]
    : baseMaxYear;
  const maxYear = Math.max(baseMaxYear, prevMaxYear, ...(updateYears.length ? updateYears : [0]));

  const years = [];
  for (let y = baseYears[0]; y <= maxYear; y += 1) years.push(y);

  // 先构建全国官方基线（2016–2025），若未来年份超出基线则由 31 省汇总推算
  const natBase = raw.national || {};
  const natPop = years.map((y, idx) => (idx < (natBase.population || []).length ? natBase.population[idx] : null));
  const natBirths = years.map((y, idx) => (idx < (natBase.births || []).length ? natBase.births[idx] : null));
  const natBirthRate = years.map((y, idx) => (idx < (natBase.birth_rate || []).length ? natBase.birth_rate[idx] : null));
  const natNaturalRate = years.map((y, idx) => (idx < (natBase.natural_rate || []).length ? natBase.natural_rate[idx] : null));
  const natMarriages = years.map((y, idx) => (idx < (natBase.marriages || []).length ? natBase.marriages[idx] : null));

  const provinces = (raw.provinces || []).map((item) => {
    const popByYear = new Map();
    const brByYear = new Map();
    const nrByYear = new Map();
    const birthsOverride = new Map();

    baseYears.forEach((y, idx) => {
      if (Number.isFinite(item.population[idx])) popByYear.set(y, item.population[idx]);
      if (Number.isFinite(item.birth_rate[idx])) brByYear.set(y, item.birth_rate[idx]);
      if (Number.isFinite(item.natural_rate[idx])) nrByYear.set(y, item.natural_rate[idx]);
    });
    if (Number.isFinite(item.census_2020_births)) {
      birthsOverride.set(2020, round(item.census_2020_births, 2));
    }

    const prevRec = prevProvMap.get(item.province);
    if (prevRec) {
      prevRec.years.forEach((y, idx) => {
        if (y > baseMaxYear) {
          const pv = prevRec.item.population && prevRec.item.population[idx];
          const br = prevRec.item.birth_rate && prevRec.item.birth_rate[idx];
          const nr = prevRec.item.natural_rate && prevRec.item.natural_rate[idx];
          const bv = prevRec.item.births && prevRec.item.births[idx];
          if (Number.isFinite(pv)) popByYear.set(y, pv);
          if (Number.isFinite(br)) brByYear.set(y, br);
          if (Number.isFinite(nr)) nrByYear.set(y, nr);
          if (Number.isFinite(bv)) birthsOverride.set(y, bv);
        }
      });
    }

    const live = liveUpdates[item.province] || null;
    if (live && Number.isFinite(live.year) && live.year > baseMaxYear) {
      if (Number.isFinite(live.popWan)) popByYear.set(live.year, live.popWan);
      if (Number.isFinite(live.birthRate)) brByYear.set(live.year, live.birthRate);
      if (Number.isFinite(live.naturalRate)) nrByYear.set(live.year, live.naturalRate);
      if (Number.isFinite(live.birthsWan)) birthsOverride.set(live.year, live.birthsWan);
    }

    const pop = years.map((y) => (popByYear.has(y) ? popByYear.get(y) : null));
    const birthRate = years.map((y) => (brByYear.has(y) ? brByYear.get(y) : null));
    const naturalRate = years.map((y) => (nrByYear.has(y) ? nrByYear.get(y) : null));

    // 年度新生人口（万人）：2020 采用七普精准普查数，其他年份按国家统计局标准口径（年平均常住人口 × 出生率 / 1000）计算
    const births = years.map((y, i) => {
      if (birthsOverride.has(y)) return birthsOverride.get(y);
      const pCurr = pop[i];
      const br = birthRate[i];
      if (!Number.isFinite(pCurr) || !Number.isFinite(br)) return null;
      const pPrev = i > 0 && Number.isFinite(pop[i - 1]) ? pop[i - 1] : pCurr;
      const avgPop = (pCurr + pPrev) / 2;
      return round((avgPop * br) / 1000, 2);
    });

    const annualPopDeltas = pop.map((v, i) =>
      i === 0 || !Number.isFinite(v) || !Number.isFinite(pop[i - 1]) ? null : round(v - pop[i - 1], 2)
    );
    const annualBirthDeltas = births.map((v, i) =>
      i === 0 || !Number.isFinite(v) || !Number.isFinite(births[i - 1]) ? null : round(v - births[i - 1], 2)
    );

    let latestIdx = pop.length - 1;
    while (latestIdx > 0 && !Number.isFinite(pop[latestIdx])) latestIdx -= 1;
    const latestYear = years[latestIdx];
    const latestPop = pop[latestIdx];
    const prevPop = latestIdx > 0 ? pop[latestIdx - 1] : null;
    const popDelta1y = Number.isFinite(latestPop) && Number.isFinite(prevPop) ? round(latestPop - prevPop, 2) : null;
    const popPct1y = popDelta1y !== null && prevPop > 0 ? round((popDelta1y / prevPop) * 100, 2) : null;
    const popDeltaAll = Number.isFinite(latestPop) && Number.isFinite(pop[0]) ? round(latestPop - pop[0], 2) : null;
    const popPctAll = popDeltaAll !== null && pop[0] > 0 ? round((popDeltaAll / pop[0]) * 100, 2) : null;

    const latestBirths = births[latestIdx];
    const prevBirths = latestIdx > 0 ? births[latestIdx - 1] : null;
    const birthsDelta1y = Number.isFinite(latestBirths) && Number.isFinite(prevBirths) ? round(latestBirths - prevBirths, 2) : null;
    const birthsPct1y = birthsDelta1y !== null && prevBirths > 0 ? round((birthsDelta1y / prevBirths) * 100, 2) : null;

    let peakBirths = -Infinity;
    let peakYear = null;
    births.forEach((b, i) => {
      if (Number.isFinite(b) && b > peakBirths) {
        peakBirths = b;
        peakYear = years[i];
      }
    });
    const birthsFromPeakPct = Number.isFinite(latestBirths) && peakBirths > 0
      ? round(((latestBirths - peakBirths) / peakBirths) * 100, 1)
      : null;

    const latestBirthRate = birthRate[latestIdx];
    const latestNaturalRate = naturalRate[latestIdx];
    const avgLatestPop = Number.isFinite(latestPop) && Number.isFinite(prevPop) ? (latestPop + prevPop) / 2 : latestPop;
    const naturalGrowthWan = Number.isFinite(avgLatestPop) && Number.isFinite(latestNaturalRate)
      ? round((avgLatestPop * latestNaturalRate) / 1000, 2)
      : null;
    const netMigrationWan = popDelta1y !== null && naturalGrowthWan !== null
      ? round(popDelta1y - naturalGrowthWan, 2)
      : null;
    const quadrant = classifyGrowthQuadrant(naturalGrowthWan, netMigrationWan);

    const urbRate = live && live.year > baseMaxYear && Number.isFinite(live.urbRate)
      ? live.urbRate
      : (Number.isFinite(Number(item.urbanization_rate)) ? round(Number(item.urbanization_rate), 2) : null);

    return {
      province: item.province,
      full_name: item.full_name,
      region: item.region,
      latest_year: latestYear,
      latest_pop: latestPop,
      pop_delta_1y: popDelta1y,
      pop_pct_1y: popPct1y,
      pop_delta_all: popDeltaAll,
      pop_pct_all: popPctAll,
      pop_share_pct: null,
      latest_births: latestBirths,
      births_delta_1y: birthsDelta1y,
      births_pct_1y: birthsPct1y,
      births_peak: Number.isFinite(peakBirths) ? round(peakBirths, 2) : null,
      births_peak_year: peakYear,
      births_from_peak_pct: birthsFromPeakPct,
      births_share_pct: null,
      latest_birth_rate: latestBirthRate,
      latest_natural_rate: latestNaturalRate,
      natural_growth_wan: naturalGrowthWan,
      net_migration_wan: netMigrationWan,
      growth_quadrant: quadrant ? quadrant.key : null,
      growth_quadrant_label: quadrant ? quadrant.label : null,
      urbanization_rate: urbRate,
      source_title: (live && live.source_title) || (prevRec && prevRec.item.source_title) || `${item.full_name}${latestYear}年国民经济和社会发展统计公报`,
      source_url: (live && live.source_url) || (prevRec && prevRec.item.source_url) || null,
      population: pop,
      annual_pop_deltas: annualPopDeltas,
      births,
      annual_birth_deltas: annualBirthDeltas,
      birth_rate: birthRate,
      natural_rate: naturalRate
    };
  });

  // 补齐未来年份（> baseMaxYear）的全国汇总
  for (let i = 0; i < years.length; i += 1) {
    if (!Number.isFinite(natPop[i])) {
      const vals = provinces.map((p) => p.population[i]).filter(Number.isFinite);
      if (vals.length === provinces.length) natPop[i] = round(vals.reduce((a, b) => a + b, 0), 0);
    }
    if (!Number.isFinite(natBirths[i])) {
      const vals = provinces.map((p) => p.births[i]).filter(Number.isFinite);
      if (vals.length === provinces.length) natBirths[i] = round(vals.reduce((a, b) => a + b, 0), 0);
    }
  }

  const latestIdx = years.length - 1;
  const latestNatPop = natPop[latestIdx];
  const latestNatBirths = natBirths[latestIdx];

  // 计算各省总人口与新生人口占全国比重
  for (const p of provinces) {
    if (Number.isFinite(p.latest_pop) && Number.isFinite(latestNatPop) && latestNatPop > 0) {
      p.pop_share_pct = round((p.latest_pop / latestNatPop) * 100, 2);
    }
    if (Number.isFinite(p.latest_births) && Number.isFinite(latestNatBirths) && latestNatBirths > 0) {
      p.births_share_pct = round((p.latest_births / latestNatBirths) * 100, 2);
    }
  }

  const natPopDeltas = natPop.map((v, i) => (i === 0 || !Number.isFinite(v) || !Number.isFinite(natPop[i - 1]) ? null : round(v - natPop[i - 1], 2)));
  const natBirthDeltas = natBirths.map((v, i) => (i === 0 || !Number.isFinite(v) || !Number.isFinite(natBirths[i - 1]) ? null : round(v - natBirths[i - 1], 2)));
  const natPeakBirths = Math.max(...natBirths.filter(Number.isFinite));
  const natPeakYear = years[natBirths.indexOf(natPeakBirths)];
  const validMarriages = natMarriages.filter(Number.isFinite);
  const latestMarriages = natMarriages[latestIdx];
  const prevMarriages = latestIdx > 0 ? natMarriages[latestIdx - 1] : null;
  const marriagesDelta1y = Number.isFinite(latestMarriages) && Number.isFinite(prevMarriages) ? round(latestMarriages - prevMarriages, 1) : null;
  const marriagesPct1y = marriagesDelta1y !== null && prevMarriages > 0 ? round((marriagesDelta1y / prevMarriages) * 100, 1) : null;
  const peakMarriages = validMarriages.length ? Math.max(...validMarriages) : null;
  const peakMarriagesYear = peakMarriages !== null ? years[natMarriages.indexOf(peakMarriages)] : null;
  const marriagesFromPeakPct = Number.isFinite(latestMarriages) && peakMarriages > 0 ? round(((latestMarriages - peakMarriages) / peakMarriages) * 100, 1) : null;

  const national = {
    province: '全国',
    full_name: '全国（内地 31 省合计）',
    region: '全国',
    latest_year: years[latestIdx],
    latest_pop: latestNatPop,
    pop_delta_1y: natPopDeltas[latestIdx],
    pop_pct_1y: natPopDeltas[latestIdx] !== null && natPop[latestIdx - 1] > 0 ? round((natPopDeltas[latestIdx] / natPop[latestIdx - 1]) * 100, 2) : null,
    pop_delta_all: Number.isFinite(latestNatPop) && Number.isFinite(natPop[0]) ? round(latestNatPop - natPop[0], 2) : null,
    pop_pct_all: Number.isFinite(latestNatPop) && Number.isFinite(natPop[0]) && natPop[0] > 0 ? round(((latestNatPop - natPop[0]) / natPop[0]) * 100, 2) : null,
    pop_share_pct: 100,
    latest_births: latestNatBirths,
    births_delta_1y: natBirthDeltas[latestIdx],
    births_pct_1y: natBirthDeltas[latestIdx] !== null && natBirths[latestIdx - 1] > 0 ? round((natBirthDeltas[latestIdx] / natBirths[latestIdx - 1]) * 100, 2) : null,
    births_peak: natPeakBirths,
    births_peak_year: natPeakYear,
    births_from_peak_pct: natPeakBirths > 0 && Number.isFinite(latestNatBirths) ? round(((latestNatBirths - natPeakBirths) / natPeakBirths) * 100, 1) : null,
    births_share_pct: 100,
    latest_birth_rate: natBirthRate[latestIdx],
    latest_natural_rate: natNaturalRate[latestIdx],
    latest_marriages: latestMarriages,
    marriages_delta_1y: marriagesDelta1y,
    marriages_pct_1y: marriagesPct1y,
    marriages_peak: peakMarriages,
    marriages_peak_year: peakMarriagesYear,
    marriages_from_peak_pct: marriagesFromPeakPct,
    urbanization_rate: natBase.urbanization_rate || null,
    population: natPop,
    annual_pop_deltas: natPopDeltas,
    births: natBirths,
    annual_birth_deltas: natBirthDeltas,
    birth_rate: natBirthRate,
    natural_rate: natNaturalRate,
    marriages: natMarriages
  };

  const popGrowingCount = provinces.filter((p) => Number.isFinite(p.pop_delta_1y) && p.pop_delta_1y > 0).length;
  const popFlatCount = provinces.filter((p) => Number.isFinite(p.pop_delta_1y) && p.pop_delta_1y === 0).length;
  const popShrinkingCount = provinces.filter((p) => Number.isFinite(p.pop_delta_1y) && p.pop_delta_1y < 0).length;

  const byBirthsDesc = provinces.filter((p) => Number.isFinite(p.latest_births)).sort((a, b) => b.latest_births - a.latest_births);
  const byBirthRateDesc = provinces.filter((p) => Number.isFinite(p.latest_birth_rate)).sort((a, b) => b.latest_birth_rate - a.latest_birth_rate);
  const naturalPositive = provinces
    .filter((p) => Number.isFinite(p.latest_natural_rate) && p.latest_natural_rate > 0)
    .sort((a, b) => b.latest_natural_rate - a.latest_natural_rate);
  const byPopDeltaDesc = provinces.filter((p) => Number.isFinite(p.pop_delta_1y)).sort((a, b) => b.pop_delta_1y - a.pop_delta_1y);
  const verifiedCommuniqueCount = provinces.filter((p) => Boolean(p.source_url)).length;

  return {
    as_of: String(years[latestIdx]),
    updated_at: updatedAt,
    source: '国家统计局《中国统计年鉴 2017–2026》《中国人口普查年鉴 2020》及各省统计局《国民经济和社会发展统计公报》',
    source_api: 'https://tjgb.hongheiku.com/',
    years,
    national,
    summary: {
      total_provinces: provinces.length,
      verified_communique_count: verifiedCommuniqueCount,
      pop_growing_count: popGrowingCount,
      pop_flat_count: popFlatCount,
      pop_shrinking_count: popShrinkingCount,
      natural_positive_count: naturalPositive.length,
      birth_rate_over_7_count: provinces.filter((p) => Number.isFinite(p.latest_birth_rate) && p.latest_birth_rate >= 7).length,
      cr5_births_share_pct: round(byBirthsDesc.slice(0, 5).reduce((s, p) => s + (p.births_share_pct || 0), 0), 1),
      quadrant_counts: {
        dual_growth: provinces.filter((p) => p.growth_quadrant === 'dual_growth').length,
        migration_driven: provinces.filter((p) => p.growth_quadrant === 'migration_driven').length,
        natural_outflow: provinces.filter((p) => p.growth_quadrant === 'natural_outflow').length,
        dual_shrink: provinces.filter((p) => p.growth_quadrant === 'dual_shrink').length
      },
      top_births: byBirthsDesc.slice(0, 5).map((p) => ({
        province: p.province,
        latest_births: p.latest_births,
        births_share_pct: p.births_share_pct,
        latest_birth_rate: p.latest_birth_rate
      })),
      top_birth_rate: byBirthRateDesc.slice(0, 5).map((p) => ({
        province: p.province,
        latest_birth_rate: p.latest_birth_rate,
        latest_births: p.latest_births
      })),
      natural_positive_list: naturalPositive.map((p) => ({
        province: p.province,
        latest_natural_rate: p.latest_natural_rate,
        latest_birth_rate: p.latest_birth_rate,
        latest_births: p.latest_births
      })),
      top_pop_gainers: byPopDeltaDesc.slice(0, 3).map((p) => ({
        province: p.province,
        pop_delta_1y: p.pop_delta_1y,
        latest_pop: p.latest_pop
      })),
      top_pop_shrinking: byPopDeltaDesc.slice(-3).reverse().map((p) => ({
        province: p.province,
        pop_delta_1y: p.pop_delta_1y,
        latest_pop: p.latest_pop
      }))
    },
    provinces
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
    console.log(`Fetching official ${targetYear} provincial statistical communiques for ${raw.provinces.length} provinces...`);
    for (let i = 0; i < raw.provinces.length; i += 4) {
      const batch = raw.provinces.slice(i, i + 4);
      const results = await Promise.all(
        batch.map(async (p) => {
          const expected = p.population[p.population.length - 1];
          try {
            const res = await fetchProvinceCommunique(p.province, p.full_name, targetYear, expected);
            return { province: p.province, res };
          } catch {
            return { province: p.province, res: null };
          }
        })
      );
      for (const { province, res } of results) {
        if (res) liveUpdates[province] = res;
      }
    }
    console.log(`Matched ${Object.keys(liveUpdates).length} / ${raw.provinces.length} official ${targetYear} provincial communiques.`);
  }

  const snapshot = buildProvincePopulationSnapshot(raw, liveUpdates, { prevSnapshot: force ? null : prevSnapshot });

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
    `Saved ${OUTPUT_PATH} (as_of=${snapshot.as_of}, communiques=${snapshot.summary.verified_communique_count}/${snapshot.provinces.length}, ` +
    `全国新生=${snapshot.national.latest_births}万, 自然正增长=${snapshot.summary.natural_positive_count}省, ` +
    `总人口正增长=${snapshot.summary.pop_growing_count}省)`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('sync-province-population failed:', err);
    process.exit(1);
  });
}
