const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const projectRoot = path.resolve(__dirname, '..');
const fxRadarEngine = require('../assets/js/fx-radar.js');

async function loadSyncModule() {
  return import(pathToFileURL(path.join(projectRoot, 'scripts/sync-fx-radar.mjs')).href);
}

test('fx_radar.json snapshot satisfies schema and covers USD, TRY, JPY 180-day series', () => {
  const raw = fs.readFileSync(path.join(projectRoot, '_data/fx_radar.json'), 'utf8');
  const snapshot = JSON.parse(raw);

  assert.equal(snapshot.schema_version, 1);
  assert.match(snapshot.as_of, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(snapshot.trading_days >= 60, `expected >= 60 trading days, got ${snapshot.trading_days}`);

  ['USD', 'TRY', 'JPY', 'IDR'].forEach((code) => {
    const item = snapshot.currencies[code];
    assert.ok(item, `missing currency ${code}`);
    assert.ok(item.rate_cny > 0, `${code} rate_cny must be positive`);
    assert.ok(item.display_rate > 0, `${code} display_rate must be positive`);
    assert.ok(item.min_180d <= item.display_rate && item.display_rate <= item.max_180d, `${code} display_rate must lie within 180d bounds`);
    assert.ok(item.percentile >= 0 && item.percentile <= 100, `${code} percentile out of range`);
    assert.ok(['low', 'mid', 'high'].includes(item.signal_level));
    assert.ok(Array.isArray(item.history) && item.history.length >= 60);
  });
});

test('sync-fx-radar computes accurate cross rates, percentiles, and persistence decisions', async () => {
  const {
    computeCrossRateToCny,
    summarizeCurrencySeries,
    shouldPersistFxSnapshot,
    TARGET_CURRENCIES
  } = await loadSyncModule();

  const usdToCny = computeCrossRateToCny({ CNY: 7.2, USD: 1.08, TRY: 54, JPY: 180 }, 'USD');
  assert.ok(Math.abs(usdToCny - 7.2 / 1.08) < 1e-9);
  assert.equal(computeCrossRateToCny({ CNY: 7.2, USD: 0 }, 'USD'), null);

  const meta = TARGET_CURRENCIES.find((c) => c.code === 'USD');
  const summary = summarizeCurrencySeries(meta, [
    ['2026-10-01', 7.0],
    ['2026-11-01', 7.5],
    ['2026-12-01', 7.1]
  ]);
  assert.equal(summary.display_rate, 7.1);
  assert.equal(summary.min_180d, 7.0);
  assert.equal(summary.max_180d, 7.5);
  assert.equal(summary.percentile, 20);
  assert.equal(summary.signal_level, 'low');

  const baseSnap = { as_of: '2026-12-24', currencies: { USD: { rate_cny: 6.7 }, TRY: { rate_cny: 0.13 }, JPY: { rate_cny: 0.041 }, IDR: { rate_cny: 0.00036 } } };
  assert.equal(shouldPersistFxSnapshot(baseSnap, baseSnap, false).persist, false);
  assert.equal(shouldPersistFxSnapshot(baseSnap, { ...baseSnap, as_of: '2026-12-25' }, false).persist, true);
  assert.equal(shouldPersistFxSnapshot(baseSnap, baseSnap, true).persist, true);
});

test('fx-radar frontend engine accurately computes monthly/yearly subscription costs and wallet totals', () => {
  const currencies = {
    USD: { rate_cny: 7.0, min_180d_rate_cny: 6.8, max_180d_rate_cny: 7.3, percentile: 40, signal_level: 'mid', symbol: '$', code: 'USD' },
    TRY: { rate_cny: 0.13, min_180d_rate_cny: 0.12, max_180d_rate_cny: 0.15, percentile: 33, signal_level: 'mid', symbol: '₺', code: 'TRY' },
    JPY: { rate_cny: 0.042, min_180d_rate_cny: 0.04, max_180d_rate_cny: 0.045, percentile: 40, signal_level: 'mid', symbol: '¥', code: 'JPY' }
  };

  const subs = [
    { id: 'a', currency: 'USD', amount: 20, cycle: 'monthly' },
    { id: 'b', currency: 'TRY', amount: 120, cycle: 'yearly' },
    { id: 'c', currency: 'JPY', amount: 3000, cycle: 'monthly' }
  ];

  const costA = fxRadarEngine.calculateSubscriptionCost(subs[0], currencies);
  assert.equal(costA.monthlyCny, 140);
  assert.equal(costA.yearlyCny, 1680);
  assert.equal(costA.savedVsHighMonthly, 6);

  const costB = fxRadarEngine.calculateSubscriptionCost(subs[1], currencies);
  assert.equal(costB.monthlyCny, 1.3);

  const wallet = fxRadarEngine.summarizeWallet(subs, ['a', 'c'], currencies);
  assert.equal(wallet.count, 2);
  assert.equal(wallet.monthlyCny, 266);
  assert.equal(wallet.yearlyCny, 3192);
});

test('fx_subscriptions.yml covers 5 AI products x 3 tiers x 4 regions with unique ids and valid currencies', () => {
  const raw = fs.readFileSync(path.join(projectRoot, '_data/fx_subscriptions.yml'), 'utf8');
  const ids = [...raw.matchAll(/^- id:\s*(\S+)/gm)].map((m) => m[1]);
  const categories = [...raw.matchAll(/^\s+category:\s*(\S+)/gm)].map((m) => m[1]);
  const tiers = [...raw.matchAll(/^\s+tier:\s*(\S+)/gm)].map((m) => m[1]);
  const currencies = [...raw.matchAll(/^\s+currency:\s*(\S+)/gm)].map((m) => m[1]);

  assert.equal(ids.length, 60, `expected 60 subscription entries (5 products x 3 tiers x 4 regions), got ${ids.length}`);
  assert.equal(new Set(ids).size, ids.length, 'subscription ids must be unique');
  assert.deepEqual([...new Set(categories)].sort(), ['claude', 'gemini', 'gpt', 'grok', 'muse']);
  assert.deepEqual([...new Set(tiers)].sort(), ['t100', 't20', 't200']);
  assert.deepEqual([...new Set(currencies)].sort(), ['IDR', 'JPY', 'TRY', 'USD']);
});

test('subscriptions route, AI subnav, header, footer, homepage, search index, and workflow are wired', () => {
  const page = fs.readFileSync(path.join(projectRoot, 'models/subscriptions.html'), 'utf8');
  const subnav = fs.readFileSync(path.join(projectRoot, '_includes/ai-subnav.html'), 'utf8');
  const header = fs.readFileSync(path.join(projectRoot, '_includes/site-header.html'), 'utf8');
  const footer = fs.readFileSync(path.join(projectRoot, '_includes/footer.html'), 'utf8');
  const home = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
  const search = fs.readFileSync(path.join(projectRoot, 'search.json'), 'utf8');
  const styles = fs.readFileSync(path.join(projectRoot, 'style.scss'), 'utf8');
  const workflow = fs.readFileSync(path.join(projectRoot, '.github/workflows/sync-fx-radar.yml'), 'utf8');

  assert.ok(page.includes('permalink: /models/subscriptions/'));
  assert.ok(page.includes('ai-subnav.html active="subscriptions"'));
  assert.ok(page.includes('assets/js/fx-radar.js'));

  assert.ok(subnav.includes('/models/subscriptions/'));
  assert.ok(subnav.includes('AI 订阅'));
  assert.ok(header.includes('/models/subscriptions/'));
  assert.ok(footer.includes('/models/subscriptions/'));
  assert.ok(home.includes('/models/subscriptions/'));
  assert.ok(search.includes('/models/subscriptions/'));
  assert.ok(search.includes('featured_fx_subs'), 'search.json should deduplicate subscription entries instead of indexing all 60');
  assert.ok(styles.includes('@use "fx-radar";'));

  assert.ok(workflow.includes("cron: '30 15 * * 1-5'"));
  assert.ok(workflow.includes('scripts/sync-fx-radar.mjs'));
  assert.ok(!/secrets\.(?!GITHUB_TOKEN\b)/.test(workflow), 'workflow must not require any custom secrets');
});
