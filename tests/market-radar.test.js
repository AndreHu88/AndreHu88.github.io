const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readNavigation } = require('./navigation');

const ROOT = path.resolve(__dirname, '..');
const marketRadar = require(path.join(ROOT, 'assets', 'js', 'market-radar.js'));

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('market_radar.json covers 6 core assets, 6 non-duplicated macro anchors (including VIX & credit spread), temperature, and 9 ETF valuations', () => {
  const snapshot = JSON.parse(readFile('_data/market_radar.json'));
  assert.equal(snapshot.schema_version, 1);
  assert.match(snapshot.as_of, /^\d{4}-\d{2}-\d{2}$/);

  assert.deepEqual(snapshot.asset_order, ['SSEC', 'HSI', 'SP500', 'NASDAQCOM', 'GOLD', 'DCOILWTICO']);
  assert.deepEqual(snapshot.macro_order, ['CN10Y', 'DGS10', 'CN_US_SPREAD_10Y', 'DEXCHUS', 'VIXCLS', 'BAMLH0A0HYM2']);
  assert.ok(!snapshot.macro_order.includes('GOLD'));
  assert.ok(!snapshot.macro_order.includes('DCOILWTICO'));
  assert.ok(snapshot.series.AU9999 && typeof snapshot.series.AU9999.latest === 'number', 'missing AU9999 domestic gold series');
  assert.ok(snapshot.temperature && typeof snapshot.temperature.score === 'number');
  assert.ok(Array.isArray(snapshot.warnings));

  const allIds = snapshot.asset_order.concat(snapshot.macro_order);
  allIds.forEach((id) => {
    const item = snapshot.series[id];
    assert.ok(item, `missing series ${id}`);
    assert.equal(typeof item.latest, 'number');
    assert.ok(item.percentile_3y >= 0 && item.percentile_3y <= 100, `${id} percentile out of range`);
    assert.ok(Array.isArray(item.history) && item.history.length >= 20, `${id} history too short`);
  });

  assert.ok(Array.isArray(snapshot.valuations) && snapshot.valuations.length >= 8);
  snapshot.valuations.forEach((v) => {
    assert.ok(v.name && v.etf_code, 'missing name or etf_code');
    assert.ok(v.pe > 0 && v.pb > 0, `${v.name} invalid PE/PB`);
    assert.ok(v.dividend_yield >= 0 && v.roe >= 0, `${v.name} invalid dividend/ROE`);
  });
});

test('sync-market-radar detects valuation changes and supports offline mode', async () => {
  const syncMod = await import('../scripts/sync-market-radar.mjs');
  const base = {
    schema_version: 1,
    as_of: '2026-12-29',
    asset_order: ['SSEC'],
    macro_order: ['CN10Y'],
    valuations: [{ code: 'SH000300', pe: 13.1 }],
    temperature: { score: 60 },
    digest: ['a'],
    series: { SSEC: { latest: 3500 } }
  };
  assert.equal(syncMod.isSnapshotMateriallyEqual(base, { ...base, updated_at: '2099-01-01' }), true);
  assert.equal(syncMod.isSnapshotMateriallyEqual(base, { ...base, valuations: [{ code: 'SH000300', pe: 13.5 }] }), false);
});

test('parseYahooChartJson backfills trailing null close via meta.regularMarketPrice using exchange timezone', async () => {
  const syncMod = await import('../scripts/sync-market-radar.mjs');
  const payload = {
    chart: {
      result: [{
        meta: {
          exchangeTimezoneName: 'Asia/Shanghai',
          gmtoffset: 28800,
          regularMarketPrice: 3562.5,
          regularMarketTime: Math.floor(Date.parse('2026-12-29T07:00:24Z') / 1000)
        },
        timestamp: [
          Math.floor(Date.parse('2026-12-28T01:30:00Z') / 1000),
          Math.floor(Date.parse('2026-12-29T01:30:00Z') / 1000)
        ],
        indicators: { quote: [{ close: [3553.67, null] }] }
      }]
    }
  };
  assert.deepEqual(syncMod.parseYahooChartJson(payload, '2026-01-01'), [
    ['2026-12-28', 3553.67],
    ['2026-12-29', 3562.5]
  ]);

  // Does not overwrite an existing valid close on the same date, and keeps US after-hours on exchange local date
  const usPayload = {
    chart: {
      result: [{
        meta: {
          exchangeTimezoneName: 'America/New_York',
          gmtoffset: -18000,
          regularMarketPrice: 7400.1,
          regularMarketTime: Math.floor(Date.parse('2026-12-30T00:30:00Z') / 1000) // 19:30 EST on 2026-12-29
        },
        timestamp: [Math.floor(Date.parse('2026-12-29T14:30:00Z') / 1000)],
        indicators: { quote: [{ close: [7393.4] }] }
      }]
    }
  };
  assert.deepEqual(syncMod.parseYahooChartJson(usPayload, '2026-01-01'), [
    ['2026-12-29', 7393.4]
  ]);
});

test('parseTencentKlineJson parses day and qfqday series cleanly with startDate filter', async () => {
  const syncMod = await import('../scripts/sync-market-radar.mjs');
  const dayPayload = {
    data: {
      sh000001: {
        day: [
          ['2025-12-31', '3400', '3410.5', '3420', '3390', '100'],
          ['2026-12-28', '3548.47', '3553.67', '3560', '3540', '200'],
          ['2026-12-29', '3554.26', '3562.50', '3570', '3550', '210']
        ]
      }
    }
  };
  assert.deepEqual(syncMod.parseTencentKlineJson(dayPayload, 'sh000001', '2026-01-01'), [
    ['2026-12-28', 3553.67],
    ['2026-12-29', 3562.5]
  ]);

  const qfqPayload = {
    data: {
      sh510300: {
        qfqday: [
          ['2026-12-28', '3.970', '3.971'],
          ['2026-12-29', '3.977', '3.988']
        ]
      }
    }
  };
  assert.deepEqual(syncMod.parseTencentKlineJson(qfqPayload, 'sh510300', '2026-01-01'), [
    ['2026-12-28', 3.971],
    ['2026-12-29', 3.988]
  ]);

  // mergeSupplementalPoints appends only newer points when overlap aligns, and rejects drifting series
  const basePts = [['2026-12-25', 3557.74], ['2026-12-28', 3553.67]];
  const extraAligned = [['2026-12-28', 3553.67], ['2026-12-29', 3562.5]];
  assert.deepEqual(syncMod.mergeSupplementalPoints(basePts, extraAligned), [
    ['2026-12-25', 3557.74],
    ['2026-12-28', 3553.67],
    ['2026-12-29', 3562.5]
  ]);
  const extraDrifted = [['2026-12-28', 3200.0], ['2026-12-29', 3210.0]];
  assert.deepEqual(syncMod.mergeSupplementalPoints(basePts, extraDrifted), basePts);
});

test('valuation sorting and daily market brief formatting work accurately', () => {
  const snapshot = JSON.parse(readFile('_data/market_radar.json'));
  const byDiv = marketRadar.sortValuations(snapshot.valuations, 'dividend');
  assert.ok(byDiv[0].dividend_yield >= byDiv[byDiv.length - 1].dividend_yield);

  const byPePct = marketRadar.sortValuations(snapshot.valuations, 'pe_pct');
  assert.ok(byPePct[0].pe_percentile <= byPePct[byPePct.length - 1].pe_percentile);

  const brief = marketRadar.formatMarketBrief(snapshot);
  assert.match(brief, /市场速报/);
  assert.match(brief, /上证指数/);
  assert.match(brief, /10Y 中债/);

  const scale = marketRadar.computeAssetRangeScale(snapshot.series.SP500);
  assert.ok(scale && scale.posPct >= 0 && scale.posPct <= 100);
  assert.equal(marketRadar.computeAssetRangeScale(null), null);
  assert.equal(marketRadar.computeAssetRangeScale({ min_3y: 10, max_3y: 10, latest: 10 }).posPct, 50);
  assert.equal(marketRadar.formatSyncTimeCN('2026-12-29T16:43:22.085Z'), '12-30 00:43');
  assert.equal(marketRadar.formatSyncTimeCN('invalid'), '');
});

test('readable temperature model and macro signal interpreter translate jargon into plain Chinese', () => {
  const snapshot = JSON.parse(readFile('_data/market_radar.json'));
  const model = marketRadar.buildReadableTemperatureModel(snapshot);
  assert.equal(model.items.length, 5);
  assert.ok(model.actionTitle && !model.actionTitle.includes('·'));
  assert.ok(model.items.every((item) => item.name && item.tag && item.meaning && !/反向|undefined|NaN/.test(item.name + item.tag + item.meaning)));
  assert.ok(model.pushes.length >= 1);
  assert.equal(marketRadar.classifyTempTone(20), 'cool');
  assert.equal(marketRadar.classifyTempTone(55), 'mid');
  assert.equal(marketRadar.classifyTempTone(75), 'warm');
  assert.equal(marketRadar.classifyTempTone(92), 'hot');

  for (const id of snapshot.macro_order) {
    const sig = marketRadar.interpretMacroSignal(id, snapshot.series[id]);
    assert.ok(sig.subtitle && sig.signal, `missing plain macro signal for ${id}`);
    assert.doesNotMatch(sig.signal, /undefined|NaN/);
  }
  assert.equal(marketRadar.interpretMacroSignal('VIXCLS', { latest: 28, percentile_3y: 90 }).tone, 'warn');
  assert.equal(marketRadar.interpretMacroSignal('VIXCLS', { latest: 13, percentile_3y: 15 }).tone, 'good');

  // Defensive boundaries: null/missing values must not coerce to 0 or invert credit semantics
  const degradedModel = marketRadar.buildReadableTemperatureModel({
    temperature: {
      score: null,
      band_key: 'mild',
      components: [
        { key: 'credit', score: 15, weight: 20 },
        { key: 'credit', score: 85, weight: 20 }
      ]
    },
    series: {}
  });
  assert.equal(degradedModel.score, null);
  assert.equal(degradedModel.items[0].tag, '较3年偏宽');
  assert.equal(degradedModel.items[1].tag, '较3年偏窄');
  assert.equal(marketRadar.interpretMacroSignal('CN_US_SPREAD_10Y', { latest: null, percentile_3y: null, plain_tip: 'fallback' }).signal, 'fallback');
  assert.equal(marketRadar.interpretMacroSignal('VIXCLS', { latest: null, percentile_3y: null, plain_tip: 'vix-fallback' }).tone, 'neutral');
  assert.equal(marketRadar.interpretMacroSignal('BAMLH0A0HYM2', { latest: 3.52, percentile_3y: 91 }).tone, 'neutral');
  assert.match(marketRadar.interpretMacroSignal('BAMLH0A0HYM2', { latest: 3.52, percentile_3y: 91 }).signal, /近 3 年相对高位/);
});

test('market route, Cockpit Bar, header nav, footer, search index, and daily workflow are wired cleanly', () => {
  assert.ok(readNavigation().some(item => item.name === '市场看板' && item.url === '/market/'));
  assert.match(readFile('_includes/footer.html'), /\/market\/">市场</);
  assert.match(readFile('search.json'), /"url": \{\{ "\/market\/"/);
  assert.match(readFile('market/index.html'), /permalink: \/market\//);
  assert.match(readFile('market/index.html'), /data-mk-temperature/);
  const workflow = readFile('.github/workflows/sync-market-radar.yml');
  assert.match(workflow, /node scripts\/sync-market-radar\.mjs/);
  assert.match(workflow, /47 21 \* \* 1-5/);
  assert.match(workflow, /17 8 \* \* 1-5/);
});
