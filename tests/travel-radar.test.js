const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const { readNavigation } = require('./navigation');

const ROOT = path.resolve(__dirname, '..');
const travelEngine = require(path.join(ROOT, 'assets', 'js', 'travel-radar.js'));

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function loadYaml(relPath) {
  const src = readFile(relPath);
  const json = execFileSync('ruby', [
    '-rdate', '-ryaml', '-rjson', '-e',
    'puts JSON.generate(YAML.safe_load(STDIN.read, permitted_classes: [Symbol, Date]))'
  ], { input: src, encoding: 'utf8' });
  return JSON.parse(json);
}

async function loadSyncModule() {
  return import(pathToFileURL(path.join(ROOT, 'scripts', 'sync-travel-fx.mjs')).href);
}

test('travel_holidays.yml covers all 7 official 2027 holidays and 10 outbound destinations', () => {
  const data = loadYaml('_data/travel_holidays.yml');
  assert.equal(data.year, 2027);
  assert.ok(Array.isArray(data.holidays) && data.holidays.length === 7);
  data.holidays.forEach((h) => {
    assert.ok(h.id && h.name, 'holiday must have id and name');
    assert.match(h.official_start, /^2027-\d{2}-\d{2}$/);
    assert.match(h.official_end, /^2027-\d{2}-\d{2}$/);
    assert.ok(h.official_end >= h.official_start);
    assert.ok(Number(h.official_days) >= 1);
    assert.ok(Array.isArray(h.strategies) && h.strategies.length >= 1);
  });

  assert.ok(Array.isArray(data.destinations) && data.destinations.length === 10);
  const codes = new Set(data.destinations.map((d) => d.code));
  ['JPY', 'THB', 'SGD', 'MYR', 'HKD', 'KRW', 'EUR', 'GBP', 'AUD', 'USD'].forEach((code) => {
    assert.ok(codes.has(code), `missing destination ${code}`);
  });
});

test('travel_fx.json snapshot satisfies schema across all 10 travel currencies', () => {
  const snapshot = JSON.parse(readFile('_data/travel_fx.json'));
  assert.equal(snapshot.schema_version, 1);
  assert.match(snapshot.as_of, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(snapshot.trading_days >= 60);

  ['JPY', 'THB', 'SGD', 'MYR', 'HKD', 'KRW', 'EUR', 'GBP', 'AUD', 'USD'].forEach((code) => {
    const item = snapshot.currencies[code];
    assert.ok(item, `missing currency ${code}`);
    assert.ok(item.rate_cny > 0);
    assert.ok(item.display_rate > 0);
    assert.ok(item.min_180d <= item.display_rate && item.display_rate <= item.max_180d, `${code} display_rate out of 180d bounds`);
    assert.ok(item.percentile >= 0 && item.percentile <= 100);
    assert.ok(['low', 'mid', 'high'].includes(item.signal_level));
    assert.ok(Array.isArray(item.history) && item.history.length >= 60);
  });
});

test('sync-travel-fx pure helpers compute cross rates, dual-source overlay, and persistence decisions', async () => {
  const {
    computeCrossRateToCny,
    parseOpenErApiRates,
    buildTravelFxSnapshot,
    shouldPersistTravelFxSnapshot
  } = await loadSyncModule();

  assert.ok(Math.abs(computeCrossRateToCny({ CNY: 7.5 }, 'EUR') - 7.5) < 1e-9);
  assert.ok(Math.abs(computeCrossRateToCny({ CNY: 7.5, JPY: 160 }, 'JPY') - 7.5 / 160) < 1e-9);
  assert.equal(computeCrossRateToCny({ CNY: 7.5, JPY: 0 }, 'JPY'), null);

  const live = parseOpenErApiRates({
    result: 'success',
    time_last_update_unix: Date.parse('2027-01-02T01:00:00Z') / 1000,
    rates: {
      JPY: 22, THB: 4.7, SGD: 0.19, MYR: 0.62, HKD: 1.1,
      KRW: 195, EUR: 0.13, GBP: 0.11, AUD: 0.21, USD: 0.145
    }
  });
  assert.equal(live.date, '2027-01-02');

  const rawSeries = {
    rates: {
      '2026-12-24': { CNY: 7.6, JPY: 162, THB: 36, SGD: 1.42, MYR: 4.7, HKD: 8.2, KRW: 1480, GBP: 0.84, AUD: 1.65, USD: 1.06 },
      '2026-12-25': { CNY: 7.61, JPY: 162, THB: 36, SGD: 1.42, MYR: 4.7, HKD: 8.2, KRW: 1480, GBP: 0.84, AUD: 1.65, USD: 1.06 },
      '2026-12-28': { CNY: 7.62, JPY: 162, THB: 36, SGD: 1.42, MYR: 4.7, HKD: 8.2, KRW: 1480, GBP: 0.84, AUD: 1.65, USD: 1.06 },
      '2026-12-29': { CNY: 7.63, JPY: 162, THB: 36, SGD: 1.42, MYR: 4.7, HKD: 8.2, KRW: 1480, GBP: 0.84, AUD: 1.65, USD: 1.06 },
      '2026-12-30': { CNY: 7.64, JPY: 162, THB: 36, SGD: 1.42, MYR: 4.7, HKD: 8.2, KRW: 1480, GBP: 0.84, AUD: 1.65, USD: 1.06 }
    }
  };
  const snap = buildTravelFxSnapshot(rawSeries, new Date('2027-01-02T02:00:00Z'), live);
  assert.equal(snap.as_of, '2027-01-02');
  assert.equal(snap.source, 'ECB + Open ER-API');
  assert.equal(snap.trading_days, 6);
  assert.equal(shouldPersistTravelFxSnapshot(snap, snap, false).persist, false);
  assert.equal(shouldPersistTravelFxSnapshot(snap, snap, true).persist, true);
});

test('travel-radar frontend engine handles countdown, leave optimizer, ICS export, savings feeling, sorting & SVG', () => {
  const { holidays, destinations } = loadYaml('_data/travel_holidays.yml');
  const fxSnap = JSON.parse(readFile('_data/travel_fx.json'));

  // 1. Countdown
  const next = travelEngine.findNextHoliday(holidays, '2027-01-10');
  assert.equal(next.holiday.id, 'spring-festival-2027');
  assert.equal(next.daysUntil, 26);

  // 2. Annual leave optimizer (budget 5 days)
  const planMax = travelEngine.optimizeAnnualLeave(holidays, 5, 'max_days');
  assert.ok(planMax.leaveUsed <= 5);
  assert.ok(planMax.totalDays > planMax.officialTotal);

  const planAnti = travelEngine.optimizeAnnualLeave(holidays, 6, 'anti_makeup');
  assert.ok(planAnti.leaveUsed <= 6);
  assert.ok(planAnti.makeupEliminated >= 2);

  // 3. Calendar strip & ICS output
  const spring = holidays.find((h) => h.id === 'spring-festival-2027');
  const cells = travelEngine.buildHolidayStripDays(spring, spring.strategies[0]);
  assert.ok(cells.some((c) => c.type === 'official'));
  assert.ok(cells.some((c) => c.type === 'leave'));

  const events = travelEngine.buildEventsFromPicks(holidays, planMax.picks);
  const ics = travelEngine.buildIcsCalendar(events);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /BEGIN:VEVENT\r\n/);
  assert.match(ics, /DTSTART;VALUE=DATE:20270205/);
  assert.match(ics, /END:VCALENDAR\r\n$/);

  // 4. Savings feeling & budget estimator
  const feeling = travelEngine.computeSavingsFeeling(
    { rate_cny: 0.045, max_180d_rate_cny: 0.050 },
    { name: '碗拉面', unit_cny: 50 },
    10000
  );
  assert.ok(feeling.savedCny > 1000);
  assert.ok(feeling.itemCount >= 20);
  assert.match(feeling.text, /碗拉面/);

  const est = travelEngine.estimateTripBudget(5, destinations[0], fxSnap.currencies.JPY, 'comfort', 2);
  assert.equal(est.totalCny, 5 * 2 * destinations[0].daily_budget_cny.comfort);
  assert.ok(est.localAmount > 0);

  // 5. Filter & sort (null values must sink to bottom, never treated as 0)
  const fxWithNull = {
    JPY: { percentile: 20, signal_level: 'low' },
    THB: { percentile: null, signal_level: 'mid' },
    SGD: { percentile: 10, signal_level: 'low' }
  };
  const sorted = travelEngine.filterAndSortDestinations(destinations.slice(0, 3), fxWithNull, 'all', 'percentile');
  assert.deepEqual(sorted.map((r) => r.dest.code), ['SGD', 'JPY', 'THB']);

  // 6. Sparkline & security helpers
  const svg = travelEngine.buildFxSparklineSvg([['2026-12-01', 0.045], ['2026-12-02', 0.043]], 'low');
  assert.match(svg, /<polyline/);
  assert.match(svg, /class="tr-spark is-low"/);
  assert.equal(travelEngine.escapeHtml('<script>"\'&'), '&lt;script&gt;&quot;&#39;&amp;');
  assert.equal(travelEngine.safeUrl('javascript:alert(1)'), '');
  assert.equal(travelEngine.safeUrl('https://www.sohod.cn/travel/'), 'https://www.sohod.cn/travel/');
});

test('travel radar route, navigation, footer, about, homepage, search, styles & workflow are wired cleanly', () => {
  const page = readFile('travel/index.html');
  assert.match(page, /permalink:\s*\/travel\//);
  assert.match(page, /id="travel-radar-data"/);
  assert.match(page, /assets\/js\/travel-radar\.js/);
  assert.doesNotMatch(page, /hs-source-note/);

  const nav = readNavigation();
  assert.ok(nav.some((item) => item.url === '/travel/' && item.group === '雷达'));

  assert.match(readFile('_includes/footer.html'), /\/travel\/">拼假旅行</);
  assert.match(readFile('about.md'), /href="\/travel\/"/);
  assert.match(readFile('search.json'), /"url": \{\{ "\/travel\/"/);
  assert.match(readFile('index.html'), /\/travel\//);
  assert.match(readFile('style.scss'), /@use "travel-radar";/);

  const wf = readFile('.github/workflows/sync-travel-fx.yml');
  assert.match(wf, /node scripts\/sync-travel-fx\.mjs/);
  assert.match(wf, /node --test tests\/\*\.test\.js/);
});
