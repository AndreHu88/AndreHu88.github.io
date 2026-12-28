const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readNavigation } = require('./navigation');

const ROOT = path.resolve(__dirname, '..');
const housingApp = require(path.join(ROOT, 'assets', 'js', 'housing-radar.js'));

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('housing_radar.json satisfies schema with all 70 NBS cities and full 15-year history', () => {
  const data = JSON.parse(readFile('_data/housing_radar.json'));
  assert.match(data.as_of, /^\d{4}-\d{2}$/);
  assert.match(data.earliest_month, /^2011-01$/);
  assert.ok(data.months.length >= 180, `expected >= 180 months, got ${data.months.length}`);
  assert.equal(data.summary.total_cities, 70);
  assert.equal(data.cities.length, 70);

  const tierCounts = { tier1: 0, tier2: 0, tier3: 0 };
  for (const city of data.cities) {
    tierCounts[city.tier] += 1;
    assert.equal(city.secondhand.mom_series.length, data.months.length);
    assert.equal(city.new_home.mom_series.length, data.months.length);
    assert.ok(Number.isFinite(city.secondhand.drawdown_5y));
    assert.ok(city.secondhand.drawdown_5y <= 0);
  }
  assert.deepEqual(tierCounts, { tier1: 4, tier2: 31, tier3: 35 });

  for (const track of ['secondhand', 'new_home']) {
    const sum = data.summary[track];
    assert.equal(sum.mom_up + sum.mom_flat + sum.mom_down, 70);
    assert.equal(sum.yoy_up + sum.yoy_flat + sum.yoy_down, 70);
    assert.equal(sum.tiers.tier1.count, 4);
    assert.equal(sum.tiers.tier2.count, 31);
    assert.equal(sum.tiers.tier3.count, 35);
    assert.equal(sum.tiers.tier1.mom_series.length, data.months.length);
  }
});

test('sync-housing-radar pure math chain-links MoM indices and computes peak drawdown', async () => {
  const syncMod = await import(path.join(ROOT, 'scripts', 'sync-housing-radar.mjs'));
  const base = syncMod.chainBaseSeries([0, 10, -10, 5]);
  assert.deepEqual(base, [100, 110, 99, 103.95]);

  const dd = syncMod.computePeakDrawdown(base, ['2025-01', '2025-02', '2025-03', '2025-04']);
  assert.equal(dd.peak_val, 110);
  assert.equal(dd.peak_month, '2025-02');
  assert.equal(dd.base_latest, 103.95);
  assert.equal(dd.drawdown_pct, -5.5);

  assert.equal(syncMod.classifyCityTier('北京').tier, 'tier1');
  assert.equal(syncMod.classifyCityTier('杭州').tier, 'tier2');
  assert.equal(syncMod.classifyCityTier('三亚').tier, 'tier3');
});

test('housing-radar frontend helpers support custom ranges, yearly breakdown, and SVG charts', () => {
  const data = JSON.parse(readFile('_data/housing_radar.json'));
  const sh = data.cities.find((c) => c.city === '上海');
  const startIdx = data.months.length - 60;
  const endIdx = data.months.length - 1;

  const stats = housingApp.computeRangeSeries(sh.secondhand.mom_series, data.months, startIdx, endIdx);
  assert.equal(stats.months.length, 60);
  assert.equal(stats.base[0], 100);
  assert.ok(Number.isFinite(stats.range_chg));
  assert.ok(Number.isFinite(stats.drawdown_pct));

  const yearly = housingApp.computeYearlyBreakdown(sh.secondhand.mom_series, data.months, startIdx, endIdx);
  assert.ok(yearly.length >= 5);

  const tier1 = housingApp.filterAndSortCities(data.cities, {
    track: 'secondhand',
    tierFilter: 'tier1',
    sortKey: 'range_chg',
    sortDir: 'desc',
    months: data.months,
    startIdx,
    endIdx
  });
  assert.equal(tier1.length, 4);
  assert.ok(tier1[0].stats.range_chg >= tier1[3].stats.range_chg);

  const md = housingApp.formatHousingBriefText(data, 'secondhand', '上海', stats);
  assert.match(md, /^# 70城房价速报/);
  assert.match(md, /上海/);
  assert.doesNotMatch(md, /undefined|NaN/);

  const svg = housingApp.buildMultiLineSvg(
    ['2025-01', '2025-02', '2025-03'],
    [{ id: '北京', name: '北京', color: '#2463EB', values: [100, 101.2, 99.5] }],
    1
  );
  assert.match(svg, /<polyline/);
  assert.match(svg, /<circle/);
});

test('housing route, navigation pin, footer, search index, styles, and workflow are wired cleanly', () => {
  const page = readFile('housing/index.html');
  assert.match(page, /permalink: \/housing\//);
  assert.match(page, /data-housing-hub/);
  assert.match(page, /data-hs-start-month/);
  assert.match(page, /data-hs-end-month/);
  assert.match(page, /data-hs-focus-select/);
  assert.match(page, /data-hs-track="new_home" aria-pressed="true"/);
  assert.match(page, /data-hs-amount="100"/);

  const nav = readNavigation();
  const housingNav = nav.find((item) => item.url === '/housing/');
  assert.ok(housingNav, 'missing /housing/ in navigation');
  assert.equal(housingNav.group, '雷达');
  assert.ok(Number.isInteger(housingNav.pin) && housingNav.pin > 0);

  assert.match(readFile('_includes/footer.html'), /\/housing\/">70城房价</);
  assert.match(readFile('search.json'), /"url": \{\{ "\/housing\/"/);
  assert.match(readFile('style.scss'), /@use "housing-radar";/);
  assert.match(readFile('.github/workflows/sync-housing-radar.yml'), /scripts\/sync-housing-radar\.mjs/);
});
