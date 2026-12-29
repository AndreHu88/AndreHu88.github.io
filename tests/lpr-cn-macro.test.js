const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const popHub = require(path.join(ROOT, 'assets', 'js', 'population-hub.js'));
const housingApp = require(path.join(ROOT, 'assets', 'js', 'housing-radar.js'));
const marketRadar = require(path.join(ROOT, 'assets', 'js', 'market-radar.js'));
const cnMacroPanel = require(path.join(ROOT, 'assets', 'js', 'cn-macro-panel.js'));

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
    moneyRows: [{ REPORT_DATE: '2026-10-01', CURRENCY_SAME: 4.0, BASIC_CURRENCY_SAME: 7.0, CURRENCY: 1100000, BASIC_CURRENCY: 3500000 }],
    cpiRows: [{ REPORT_DATE: '2026-10-01', NATIONAL_SAME: 0.5 }],
    ppiRows: [{ REPORT_DATE: '2026-10-01', BASE_SAME: 2.0 }],
    loanRows: [{ REPORT_DATE: '2026-10-01', RMB_LOAN: 5000, RMB_LOAN_SAME: -10, LOAN_ACCUMULATE_SAME: -5 }],
    tsfRows: [{ date: '202610', tiosfs: 12000 }],
    retailRows: [{ REPORT_DATE: '2026-10-01', RETAIL_TOTAL: 45000, RETAIL_TOTAL_SAME: 3.2, RETAIL_ACCUMULATE_SAME: 3.5 }],
    customsRows: [{ REPORT_DATE: '2026-10-01', EXIT_BASE: 350000000, IMPORT_BASE: 250000000, EXIT_BASE_SAME: 8.5, IMPORT_BASE_SAME: 4.2 }]
  });
  assert.equal(rebuilt.latest.m1_m2_spread, -3);
  assert.equal(rebuilt.latest.cpi_ppi_spread, -1.5);
  assert.equal(rebuilt.latest.m1_abs, 110);
  assert.equal(rebuilt.latest.m2_abs, 350);
  assert.equal(rebuilt.latest.quasi_money, 240);
  assert.equal(rebuilt.latest.rmb_loan, 5000);
  assert.equal(rebuilt.latest.tsf_new, 12000);
  assert.equal(rebuilt.latest.retail_yoy, 3.2);
  assert.equal(rebuilt.latest.export_usd, 3500);
  assert.equal(rebuilt.latest.import_usd, 2500);
  assert.equal(rebuilt.latest.trade_balance_usd, 1000);

  // 校验线上生成的 6 维度完整快照与具体绝对额
  assert.equal(data.series.m1_abs.length, data.months.length);
  assert.equal(data.series.m2_abs.length, data.months.length);
  assert.equal(data.series.quasi_money.length, data.months.length);
  assert.equal(data.series.rmb_loan.length, data.months.length);
  assert.equal(data.series.retail_yoy.length, data.months.length);
  assert.equal(data.series.export_usd.length, data.months.length);
  assert.equal(data.series.trade_balance_usd.length, data.months.length);
  assert.ok(Number.isFinite(data.latest.m1_abs) && data.latest.m1_abs > 50);
  assert.ok(Number.isFinite(data.latest.m2_abs) && data.latest.m2_abs > 200);
  assert.ok(Number.isFinite(data.latest.quasi_money) && data.latest.quasi_money > 100);
  assert.ok(Number.isFinite(data.latest.retail_yoy));
  assert.ok(Number.isFinite(data.latest.export_yoy));
  assert.ok(Number.isFinite(data.latest.export_usd) && data.latest.export_usd > 1000);
  assert.ok(Number.isFinite(data.latest.trade_balance_usd));
});

test('cn-macro-panel helpers cover 6-dimension overview, plain copy, dual-axis SVG, legend filtering, and market tab routing', () => {
  const data = JSON.parse(readFile('_data/cn_macro.json'));
  assert.equal(marketRadar.parseInitialTab('', ''), 'global');
  assert.equal(marketRadar.parseInitialTab('?tab=macro', ''), 'macro');
  assert.equal(marketRadar.parseInitialTab('', '#cn-macro'), 'macro');
  assert.equal(marketRadar.parseInitialTab('', '#macro'), 'macro');
  assert.equal(marketRadar.parseInitialTab('', '#mk-cn-macro-title'), 'macro');

  const overview = cnMacroPanel.buildOverviewItems(data);
  assert.equal(overview.length, 6);
  overview.forEach((it) => {
    assert.ok(it.title && it.accent && it.icon && it.valueText && it.valueText !== '—');
    assert.ok(it.scale && Number.isFinite(it.scale.min) && Number.isFinite(it.scale.max));
    assert.ok(it.scale.posPct >= 0 && it.scale.posPct <= 100);
    assert.doesNotMatch(it.valueText + it.deltaText, /NaN|undefined|\bpp\b/i);
    const spark = cnMacroPanel.buildMiniSparklineSvg(it.sparkValues, it.accent, it.id);
    assert.match(spark, /<svg /);
    assert.doesNotMatch(spark, /NaN|undefined/);
  });

  // 校验 5 年刻度尺边界处理
  assert.equal(cnMacroPanel.computeRangeScale([], null), null);
  assert.equal(cnMacroPanel.computeRangeScale([null, NaN], null), null);
  assert.equal(cnMacroPanel.computeRangeScale([5, 5, 5], 5).posPct, 50);
  assert.equal(cnMacroPanel.computeRangeScale([-10, 0, 10], 0).posPct, 50);
  assert.equal(cnMacroPanel.computeRangeScale([0, 10], 20).posPct, 100);
  assert.equal(cnMacroPanel.computeRangeScale([0, 10], -5).posPct, 0);

  const configs = cnMacroPanel.buildCardConfigs(data, Math.max(0, data.months.length - 36));
  assert.equal(configs.length, 6);
  const months = data.months.slice(-36);
  configs.forEach((cfg) => {
    const desc = cnMacroPanel.describeMacroCard(cfg.id, data.latest);
    assert.ok(cfg.title && cfg.proName && cfg.direction && cfg.concept && cfg.takeaway);
    assert.ok(cfg.scale && Number.isFinite(cfg.scale.min) && Number.isFinite(cfg.scale.max));
    assert.ok(desc.plain.length > 10 && desc.takeaway.length > 20);
    assert.doesNotMatch(desc.plain + cfg.kpis.map((k) => k.delta).join(' '), /NaN|undefined|\bpp\b/i);
    const svg = cnMacroPanel.buildMacroChartSvg(months, cfg.series, { ...cfg.chartOpts, id: cfg.id });
    assert.match(svg, /<svg /);
    assert.match(svg, /data-cn-hitbox/);
    assert.doesNotMatch(svg, /NaN|undefined/);
  });

  // 校验社零春节 1-2 月空档虚线桥接（无视觉断档）
  const retailCfg = configs.find((c) => c.id === 'retail');
  const retailSvg = cnMacroPanel.buildMacroChartSvg(months, retailCfg.series, { ...retailCfg.chartOpts, id: 'retail' });
  assert.match(retailSvg, /data-cn-gap-bridge="true"/);

  // 验证图例隐藏过滤
  const filteredSvg = cnMacroPanel.buildMacroChartSvg(months, configs[0].series, {
    ...configs[0].chartOpts,
    id: 'money',
    hiddenKeys: { spread: true, m2: true }
  });
  assert.match(filteredSvg, /<path /);
  assert.doesNotMatch(filteredSvg, /<rect x="[^"]+" y="[^"]+" width="[^"]+" height="[^"]+" fill="var\(--mk-/);

  const brief = cnMacroPanel.formatCnMacroBrief(data);
  assert.match(brief, /中国宏观速报/);
  assert.match(brief, /准货币/);
  assert.match(brief, /贸易顺差|顺差/);
  assert.doesNotMatch(brief, /NaN|undefined/);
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
  assert.match(marketPage, /data-mk-tab="global"/);
  assert.match(marketPage, /data-mk-tab="macro"/);
  assert.match(marketPage, /data-mk-cn-overview/);
  assert.match(marketPage, /id="mk-cn-macro-title"/);
  assert.match(marketPage, /id="cn-macro-data"/);
  assert.match(marketPage, /assets\/js\/cn-macro-panel\.js/);
  assert.doesNotMatch(marketPage, /hs-source-note/);

  const rootStyle = readFile('style.scss');
  assert.match(rootStyle, /html\s*\{[^}]*overflow-x:\s*clip/);
  assert.match(rootStyle, /body\s*\{[^}]*overflow-x:\s*clip/);

  const popPage = readFile('population/index.html');
  assert.match(popPage, /data-pop-tab="births"/);
  assert.match(popPage, /data-pop-tab="provinces"/);
  assert.match(popPage, /data-pop-tab="cities"/);
  assert.match(popPage, /assets\/js\/population-hub\.js/);
  assert.doesNotMatch(popPage, /hs-source-note/);

  const redirectPage = readFile('population/provinces/index.html');
  assert.match(redirectPage, /window\.location\.replace/);
});
