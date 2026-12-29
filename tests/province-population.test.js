const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readNavigation } = require('./navigation');

const ROOT = path.resolve(__dirname, '..');
const provApp = require(path.join(ROOT, 'assets', 'js', 'population-hub.js'));

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('province_population.json covers all 31 mainland provinces through 2025 with official NBS alignment', () => {
  const data = JSON.parse(readFile('_data/province_population.json'));
  assert.equal(data.as_of, '2025');
  assert.equal(data.years.length, 10);
  assert.equal(data.years[0], 2016);
  assert.equal(data.years[data.years.length - 1], 2025);
  assert.equal(data.summary.total_provinces, 31);
  assert.equal(data.provinces.length, 31);
  assert.ok(data.summary.verified_communique_count >= 25, `expected >= 25 verified communiques, got ${data.summary.verified_communique_count}`);

  // 2025 全国大盘核验（国家统计年鉴 2026）
  assert.equal(data.national.latest_pop, 140489);
  assert.equal(data.national.latest_births, 792);
  assert.equal(data.national.latest_birth_rate, 5.63);
  assert.equal(data.national.latest_natural_rate, -2.41);

  // 31 省汇总一致性校验
  const sumPop = data.provinces.reduce((s, p) => s + p.latest_pop, 0);
  const sumBirths = data.provinces.reduce((s, p) => s + p.latest_births, 0);
  assert.ok(Math.abs(sumPop - data.national.latest_pop) <= 300, `31-province pop sum ${sumPop} drifted from national ${data.national.latest_pop}`);
  assert.ok(Math.abs(sumBirths - data.national.latest_births) <= 5, `31-province births sum ${sumBirths} drifted from national ${data.national.latest_births}`);
  assert.equal(data.summary.natural_positive_count, 7);
  assert.equal(data.summary.pop_growing_count, 7);
  assert.equal(data.summary.birth_rate_over_7_count, 9);

  for (const p of data.provinces) {
    assert.equal(p.population.length, 10);
    assert.equal(p.births.length, 10);
    assert.equal(p.birth_rate.length, 10);
    assert.equal(p.natural_rate.length, 10);
    assert.ok(Number.isFinite(p.latest_pop) && p.latest_pop > 300);
    assert.ok(Number.isFinite(p.latest_births) && p.latest_births > 3);
    assert.ok(Number.isFinite(p.latest_birth_rate) && p.latest_birth_rate > 1);
    assert.ok(Number.isFinite(p.latest_natural_rate));
    assert.ok(Number.isFinite(p.births_share_pct) && p.births_share_pct > 0);
  }

  const gd = data.provinces.find((p) => p.province === '广东');
  assert.equal(gd.latest_year, 2025);
  assert.ok(gd.latest_births > 99 && gd.latest_births < 102);
  assert.equal(gd.pop_delta_1y, 79);
  assert.match(gd.source_url, /^https:\/\/tjgb\.hongheiku\.com\//);
});

test('sync-province-population strictly matches provincial titles and parses communique metrics', async () => {
  const syncMod = await import(path.join(ROOT, 'scripts', 'sync-province-population.mjs'));

  // 严格区分省级公报与地级市/区县公报
  assert.equal(syncMod.matchProvinceCommuniqueTitle('2025年广东省国民经济和社会发展统计公报', '广东', '广东省', 2025), true);
  assert.equal(syncMod.matchProvinceCommuniqueTitle('吉林省2025年国民经济和社会发展统计公报', '吉林', '吉林省', 2025), true);
  assert.equal(syncMod.matchProvinceCommuniqueTitle('吉林市2025年国民经济和社会发展统计公报', '吉林', '吉林省', 2025), false);
  assert.equal(syncMod.matchProvinceCommuniqueTitle('2025年广东省广州市国民经济和社会发展统计公报', '广东', '广东省', 2025), false);
  assert.equal(syncMod.matchProvinceCommuniqueTitle('内蒙古自治区2025年国民经济和社会发展统计公报', '内蒙古', '内蒙古自治区', 2025), true);

  const parsed = syncMod.parseProvinceCommunique(
    '年末全省常住人口12859万人，全年出生人口100.3万人，出生率7.82‰，自然增长率2.26‰，常住人口城镇化率76.58%。',
    12780
  );
  assert.equal(parsed.popWan, 12859);
  assert.equal(parsed.birthsWan, 100.3);
  assert.equal(parsed.birthRate, 7.82);
  assert.equal(parsed.naturalRate, 2.26);
  assert.equal(parsed.urbRate, 76.58);

  // 排除城镇常住人口子口径误匹配
  const urbanOnly = syncMod.parseProvinceCommunique('城镇常住人口9847万人，乡村常住人口3012万人。', 12859);
  assert.equal(urbanOnly.popWan, null);

  // 离线或无新公报时保留历史已核验的 source_url
  const raw = JSON.parse(readFile('_data/province_population_raw.json'));
  const prev = JSON.parse(readFile('_data/province_population.json'));
  const offlineSnap = syncMod.buildProvincePopulationSnapshot(raw, {}, { prevSnapshot: prev });
  assert.equal(offlineSnap.summary.verified_communique_count, prev.summary.verified_communique_count);
});

test('province-population helpers compute range stats, slice years, sort nulls last, and render SVG charts', () => {
  const data = JSON.parse(readFile('_data/province_population.json'));
  const gd = data.provinces.find((p) => p.province === '广东');

  const stats = provApp.computeProvinceRangeStats(gd, data.years, 0, data.years.length - 1);
  assert.equal(stats.years.length, 10);
  assert.ok(stats.range_pop_delta > 900);
  assert.ok(stats.range_births_sum > 1000);

  // 区域筛选
  const south = provApp.filterAndSortProvinces(data.provinces, {
    filter: '华南',
    sortKey: 'view_births',
    sortDir: 'desc',
    years: data.years,
    national: data.national
  });
  assert.equal(south.length, 3);
  assert.equal(south[0].item.province, '广东');

  // 年份切片：切回 2016 二孩峰值年，山东新生儿应高居榜首
  const slice2016 = provApp.filterAndSortProvinces(data.provinces, {
    filter: 'all',
    sortKey: 'view_births',
    sortDir: 'desc',
    years: data.years,
    tableYear: 2016,
    national: data.national
  });
  assert.equal(slice2016[0].viewYear, 2016);
  assert.equal(slice2016[0].item.province, '山东');
  assert.ok(slice2016[0].viewBirths > 170);

  // null 排序沉底
  const sortedNull = provApp.filterAndSortProvinces(
    [
      { province: '甲省', region: '华北', latest_year: 2025, population: [1000, 999], births: [null, null], birth_rate: [null, null], natural_rate: [null, null] },
      { province: '乙省', region: '华北', latest_year: 2025, population: [1000, 998], births: [5, 4.5], birth_rate: [5, 4.5], natural_rate: [-2, -2.5] }
    ],
    { sortKey: 'view_births', sortDir: 'desc', years: [2024, 2025] }
  );
  assert.equal(sortedNull[0].item.province, '乙省');
  assert.equal(sortedNull[1].item.province, '甲省');

  // 速报文案
  const brief = provApp.formatHubBriefText('provinces', data, null, gd, stats);
  assert.match(brief, /中国 31 省人口与增长四象限速报/);
  assert.match(brief, /广东/);
  assert.doesNotMatch(brief, /undefined|NaN/);

  // 图表渲染
  const birthsSvg = provApp.buildDualSeriesBarLineSvg(stats.years, stats.births, stats.birthRate, { hoverIdx: 3 });
  assert.match(birthsSvg, /<rect/);
  assert.match(birthsSvg, /<polyline/);

  const popSvg = provApp.buildPopDeltaComboSvg(stats.years, stats.pop, stats.popDeltas, 3);
  assert.match(popSvg, /<polyline/);
  assert.match(popSvg, /<rect/);

  const multiSvg = provApp.buildMultiLineSvg(stats.years, [{ name: '广东', color: '#2463EB', values: stats.births }], 2, '万');
  assert.match(multiSvg, /<polyline/);
});

test('province population route, switcher, navigation, homepage, footer, and search index are wired cleanly', () => {
  const redirectPage = readFile('population/provinces/index.html');
  assert.match(redirectPage, /permalink: \/population\/provinces\//);
  assert.match(redirectPage, /window\.location\.replace/);

  const hubPage = readFile('population/index.html');
  assert.match(hubPage, /data-pop-tab="births"/);
  assert.match(hubPage, /data-pop-tab="provinces"/);
  assert.match(hubPage, /data-pop-tab="cities"/);
  assert.match(hubPage, /data-pp-table-year/);
  assert.match(hubPage, /province-population-data/);
  assert.match(hubPage, /assets\/js\/population-hub\.js/);

  const nav = readNavigation();
  const popNav = nav.find((item) => item.url === '/population/');
  assert.ok(popNav, 'missing /population/ in navigation');
  assert.equal(popNav.name, '人口看板');
  assert.equal(popNav.group, '雷达');

  assert.match(readFile('index.html'), /\/population\/\?tab=births/);
  assert.match(readFile('_includes/footer.html'), /\/population\/">人口看板</);
  assert.match(readFile('search.json'), /\/population\/\?tab=births&province=/);
});
