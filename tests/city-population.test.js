const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readNavigation } = require('./navigation');

const ROOT = path.resolve(__dirname, '..');
const popApp = require(path.join(ROOT, 'assets', 'js', 'population-hub.js'));

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('city_population.json covers 36 major cities through 2025 with official communiqué links', () => {
  const data = JSON.parse(readFile('_data/city_population.json'));
  assert.equal(data.as_of, '2025');
  assert.equal(data.years.length, 11);
  assert.equal(data.summary.total_cities, 36);
  assert.ok(data.summary.verified_latest_count >= 20, `expected >= 20 verified 2025 cities, got ${data.summary.verified_latest_count}`);
  assert.equal(data.cities.length, 36);
  assert.equal(
    data.summary.growing_count + data.summary.flat_count + data.summary.shrinking_count,
    36
  );

  for (const c of data.cities) {
    assert.equal(c.population.length, 11);
    assert.ok(Number.isFinite(c.latest_pop) && c.latest_pop > 100);
    assert.ok(Number.isFinite(c.delta_1y));
    assert.ok(Number.isFinite(c.urbanization_rate));
  }
  const sz = data.cities.find((c) => c.city === '深圳');
  assert.equal(sz.latest_year, 2025);
  assert.match(sz.source_url, /^https:\/\/tjgb\.hongheiku\.com\//);
});

test('city-population helpers compute range stats, parse communiques, and render SVG charts', async () => {
  const syncMod = await import(path.join(ROOT, 'scripts', 'sync-city-population.mjs'));
  assert.equal(syncMod.matchCityCommuniqueTitle('​2025年杭州市国民经济和社会发展统计公报', '杭州', 2025), true);
  assert.equal(syncMod.matchCityCommuniqueTitle('2025年杭州市萧山区国民经济和社会发展统计公报', '杭州', 2025), false);
  const parsed = syncMod.parseCommuniquePopulation('年末全市常住人口[4]2180.0万人，城镇化率88.3%，自然增长率为-0.73‰。', 2183);
  assert.equal(parsed.popWan, 2180);
  assert.equal(parsed.urbRate, 88.3);
  assert.ok(parsed.naturalGrowth < 0);
  // 排除“城镇常住人口”误匹配（昆明回归）
  const urbanOnly = syncMod.parseCommuniquePopulation('城镇常住人口734.7万人，乡村常住人口134.0万人。', 868.7);
  assert.equal(urbanOnly.popWan, null);

  const data = JSON.parse(readFile('_data/city_population.json'));
  const km = data.cities.find((c) => c.city === '昆明');
  assert.ok(km.latest_pop > 800, `Kunming pop should not match urban-only subset, got ${km.latest_pop}`);
  // null 指标排序时应沉底而不是当成 0
  const byMig = popApp.filterAndSortCities(
    [
      { city: '甲', tier: 'tier1', region: '华北', latest_pop: 1000, delta_1y: -1, net_migration: null, population: [1000, 999] },
      { city: '乙', tier: 'tier1', region: '华北', latest_pop: 1000, delta_1y: -2, net_migration: -1.5, population: [1000, 998] }
    ],
    { sortKey: 'net_migration', sortDir: 'desc', years: [2024, 2025] }
  );
  assert.equal(byMig[0].item.city, '乙');
  assert.equal(byMig[1].item.city, '甲');
  const sz = data.cities.find((c) => c.city === '深圳');
  const stats = popApp.computeCityRangeStats(sz, data.years, 0, data.years.length - 1);
  assert.equal(stats.years.length, 11);
  assert.ok(stats.range_delta > 400);

  const tier1 = popApp.filterAndSortCities(data.cities, {
    filter: 'tier1',
    sortKey: 'view_delta',
    sortDir: 'desc',
    years: data.years
  });
  assert.equal(tier1.length, 4);

  const slice2023 = popApp.filterAndSortCities(data.cities, {
    filter: 'tier1',
    sortKey: 'view_pop',
    sortDir: 'desc',
    years: data.years,
    tableYear: 2023
  });
  assert.equal(slice2023.length, 4);
  assert.equal(slice2023[0].viewYear, 2023);
  assert.ok(Number.isFinite(slice2023[0].viewPop));

  const brief = popApp.formatHubBriefText('cities', null, data, sz, stats);
  assert.match(brief, /重点城市人口与人房速报/);
  assert.match(brief, /深圳/);
  assert.doesNotMatch(brief, /undefined|NaN/);

  const combo = popApp.buildPopDeltaComboSvg(stats.years, stats.pop, stats.deltas, 2);
  assert.match(combo, /<polyline/);
  assert.match(combo, /<rect/);
});

test('population route, navigation pin, footer, search index, and styles are wired cleanly', () => {
  const page = readFile('population/index.html');
  assert.match(page, /permalink: \/population\//);
  assert.match(page, /data-population-hub/);
  assert.match(page, /data-cp-table-year/);
  assert.match(page, /指标说明/);
  assert.doesNotMatch(page, /hs-source-note/);
  assert.doesNotMatch(readFile('housing/index.html'), /hs-source-note/);
  assert.match(page, /city-population-data/);
  assert.match(page, /assets\/js\/population-hub\.js/);

  const nav = readNavigation();
  const popNav = nav.find((item) => item.url === '/population/');
  assert.ok(popNav, 'missing /population/ in navigation');
  assert.equal(popNav.group, '雷达');
  assert.ok(Number.isInteger(popNav.pin) && popNav.pin > 0);

  assert.match(readFile('_includes/footer.html'), /\/population\/">人口看板</);
  assert.match(readFile('search.json'), /"url": \{\{ "\/population\/"/);
  assert.match(readFile('style.scss'), /@use "city-population";/);
});
