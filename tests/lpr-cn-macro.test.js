const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const popHub = require(path.join(ROOT, 'assets', 'js', 'population-hub.js'));
const housingApp = require(path.join(ROOT, 'assets', 'js', 'housing-radar.js'));

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('lpr_radar.json covers 2019-08 to latest with accurate monthly payment savings', async () => {
  const data = JSON.parse(readFile('_data/lpr_radar.json'));
  assert.equal(data.earliest_month, '2019-08');
  assert.ok(data.months.length >= 80, `expected >= 80 months, got ${data.months.length}`);
  assert.equal(data.months.length, data.lpr_1y.length);
  assert.equal(data.months.length, data.lpr_5y.length);
  assert.ok(data.latest.lpr_5y > 1 && data.latest.lpr_5y < 6);
  assert.ok(data.latest.lpr_1y > 1 && data.latest.lpr_1y < 6);
  assert.ok(data.latest.cum_change_5y_bp < 0);
  assert.ok(data.latest.monthly_save_100w > 500);

  const syncLpr = await import(path.join(ROOT, 'scripts', 'sync-lpr-radar.mjs'));
  const pay100At485 = syncLpr.calcMonthlyPayment(100, 4.85, 30);
  const pay100At350 = syncLpr.calcMonthlyPayment(100, 3.5, 30);
  assert.ok(Math.abs(pay100At485 - 5276.92) < 1);
  assert.ok(Math.abs(pay100At350 - 4490.45) < 1);

  const svg = housingApp.buildLprStepSvg(data, 5);
  assert.match(svg, /<path /);
  assert.match(svg, /data-hs-lpr-hitbox/);
});

test('cn_macro.json satisfies M1/M2 & CPI/PPI schema and spread invariants', async () => {
  const data = JSON.parse(readFile('_data/cn_macro.json'));
  assert.ok(data.months.length >= 48);
  assert.equal(data.series.m1_yoy.length, data.months.length);
  assert.equal(data.series.m2_yoy.length, data.months.length);
  assert.equal(data.series.m1_m2_spread.length, data.months.length);
  assert.equal(data.series.cpi_yoy.length, data.months.length);
  assert.equal(data.series.ppi_yoy.length, data.months.length);
  assert.equal(data.series.cpi_ppi_spread.length, data.months.length);

  assert.ok(Number.isFinite(data.latest.m1_yoy));
  assert.ok(Number.isFinite(data.latest.m2_yoy));
  assert.ok(Math.abs((data.latest.m1_yoy - data.latest.m2_yoy) - data.latest.m1_m2_spread) < 0.05);
  assert.ok(Number.isFinite(data.latest.cpi_yoy));
  assert.ok(Number.isFinite(data.latest.ppi_yoy));
  assert.ok(Math.abs((data.latest.cpi_yoy - data.latest.ppi_yoy) - data.latest.cpi_ppi_spread) < 0.05);

  const syncCn = await import(path.join(ROOT, 'scripts', 'sync-cn-macro.mjs'));
  const rebuilt = syncCn.buildCnMacroSnapshot({
    moneyRows: [{ REPORT_DATE: '2026-10-01', CURRENCY_SAME: 4.0, BASIC_CURRENCY_SAME: 7.0 }],
    cpiRows: [{ REPORT_DATE: '2026-10-01', NATIONAL_SAME: 0.5 }],
    ppiRows: [{ REPORT_DATE: '2026-10-01', BASE_SAME: 2.0 }]
  });
  assert.equal(rebuilt.latest.m1_m2_spread, -3);
  assert.equal(rebuilt.latest.cpi_ppi_spread, -1.5);
});

test('population-hub helpers handle 3-tab routing, school waves, growth & housing quadrants, and SVG rendering', () => {
  assert.deepEqual(popHub.parseInitialRoute(''), { tab: 'births', city: null, province: null });
  assert.deepEqual(popHub.parseInitialRoute('?city=深圳'), { tab: 'cities', city: '深圳', province: null });
  assert.deepEqual(popHub.parseInitialRoute('?tab=provinces&province=广东'), { tab: 'provinces', city: null, province: '广东' });

  const wave = popHub.computeSchoolWave(2025);
  assert.equal(wave.kindergarten_year, 2028);
  assert.equal(wave.primary_school_year, 2031);

  assert.equal(popHub.getProvinceForCity('深圳'), '广东');
  assert.equal(popHub.classifyCityHousingQuadrant(15, -2.5), 'in_down');
  assert.equal(popHub.classifyCityHousingQuadrant(10, 0.5), 'in_up');
  assert.equal(popHub.classifyCityHousingQuadrant(-3, -4.0), 'out_down');
  assert.equal(popHub.classifyCityHousingQuadrant(10, null), null);

  const provData = JSON.parse(readFile('_data/province_population.json'));
  const cityData = JSON.parse(readFile('_data/city_population.json'));
  assert.equal(provData.national.marriages.length, provData.years.length);
  assert.ok(provData.summary.cr5_births_share_pct > 30);
  const qSum = Object.values(provData.summary.quadrant_counts).reduce((a, b) => a + b, 0);
  assert.equal(qSum, 31);

  const gdCities = popHub.getCitiesForProvince('广东', cityData.cities);
  assert.ok(gdCities.length >= 4);

  const stats = popHub.computeProvinceRangeStats(provData.national, provData.years, 0, provData.years.length - 1);
  const dualSvg = popHub.buildDualSeriesBarLineSvg(stats.years, stats.births, stats.marriages, { rightUnit: '万对' });
  assert.match(dualSvg, /<rect /);
  assert.match(dualSvg, /<polyline /);

  const brief = popHub.formatHubBriefText('births', provData, cityData, provData.national, stats);
  assert.match(brief, /结婚登记/);
  assert.doesNotMatch(brief, /undefined|NaN/);
});

test('housing LPR and market CN macro modules are wired cleanly into pages and workflows', () => {
  const housingPage = readFile('housing/index.html');
  assert.match(housingPage, /data-hs-tab="prices"/);
  assert.match(housingPage, /data-hs-tab="lpr"/);
  assert.match(housingPage, /id="hs-lpr-title"/);
  assert.match(housingPage, /data-hs-lpr-tbody/);
  assert.match(housingPage, /id="lpr-radar-data"/);
  assert.match(housingPage, /id="population-brief-data"/);

  const marketPage = readFile('market/index.html');
  assert.match(marketPage, /id="mk-cn-macro-title"/);
  assert.match(marketPage, /id="cn-macro-data"/);

  const popPage = readFile('population/index.html');
  assert.match(popPage, /data-pop-tab="births"/);
  assert.match(popPage, /data-pop-tab="provinces"/);
  assert.match(popPage, /data-pop-tab="cities"/);
  assert.match(popPage, /assets\/js\/population-hub\.js/);
  assert.doesNotMatch(popPage, /hs-source-note/);

  const redirectPage = readFile('population/provinces/index.html');
  assert.match(redirectPage, /window\.location\.replace/);
});
