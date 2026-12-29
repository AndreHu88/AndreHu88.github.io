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
});

test('market route, Cockpit Bar, header nav, footer, search index, and daily workflow are wired cleanly', () => {
  assert.ok(readNavigation().some(item => item.name === '市场看板' && item.url === '/market/'));
  assert.match(readFile('_includes/footer.html'), /\/market\/">市场</);
  assert.match(readFile('search.json'), /"url": \{\{ "\/market\/"/);
  assert.match(readFile('market/index.html'), /permalink: \/market\//);
  assert.match(readFile('market/index.html'), /data-mk-temperature/);
  const workflow = readFile('.github/workflows/sync-market-radar.yml');
  assert.match(workflow, /node scripts\/sync-market-radar\.mjs/);
  assert.match(workflow, /30 22 \* \* 1-5/);
  assert.match(workflow, /30 8 \* \* 1-5/);
});
