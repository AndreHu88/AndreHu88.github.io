const test = require('node:test');
const assert = require('node:assert/strict');
const data = require('../assets/js/spend-billion-data.js');
const engine = require('../assets/js/spend-billion-engine.js');
const poster = require('../assets/js/spend-billion-poster.js');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const createStore = () => engine.createSpendStore(data.ITEMS, data.INITIAL_BUDGET);
const personaFor = (store) => engine.diagnosePersona(store.getSummary(), data.PERSONAS).id;

function assertBudget(store) {
  const summary = store.getSummary();
  assert.ok(summary.remaining >= 0);
  assert.equal(summary.remaining + summary.totalSpent, summary.initialBudget);
  assert.equal(summary.receiptItems.reduce((sum, item) => sum + item.subtotal, 0), summary.totalSpent);
}

test('67 local items have unique identifiers, prices, categories and bespoke SVG illustrations', () => {
  assert.equal(data.INITIAL_BUDGET, 1000000000);
  assert.deepEqual(data.CATEGORIES.map((category) => category.id), ['daily', 'tech', 'travel', 'service', 'luxury', 'property', 'wild']);
  assert.deepEqual(data.CATEGORIES.map((category) => data.ITEMS.filter((item) => item.category === category.id).length), [10, 10, 13, 5, 9, 10, 10]);
  assert.equal(data.ITEMS.length, 67);
  assert.equal(new Set(data.ITEMS.map((item) => item.id)).size, 67);
  assert.equal(new Set(data.ITEMS.map((item) => item.svg)).size, 67);
  assert.equal(Math.min(...data.ITEMS.map((item) => item.price)), 10);
  assert.equal(Math.max(...data.ITEMS.map((item) => item.price)), 500000000);
  data.ITEMS.forEach((item) => {
    assert.ok(Number.isSafeInteger(item.price) && item.price > 0, item.id);
    assert.ok(data.CATEGORIES.some((category) => category.id === item.category), item.id);
    assert.ok(item.name && item.unit && item.tagline, item.id);
    assert.match(item.svg, /^<svg[^>]*viewBox="0 0 (?:96 72|80 64)"/);
    assert.match(item.svg, /<(?:path|rect|circle|ellipse)\b/);
    assert.match(item.svg, /class="sb-fill-[abc]"/);
    assert.doesNotMatch(item.svg, /<(?:image|script|use|foreignObject)\b|\son\w+=|(?:href|src)=/i);
    assert.equal(typeof item.charity === 'undefined' || typeof item.charity === 'boolean', true);
  });
  assert.equal(typeof poster.renderReceiptPoster, 'function');
  assert.equal(typeof poster.downloadReceiptPoster, 'function');
});

test('buying, selling and absolute quantities use integer counts and refund their original cost', () => {
  const store = createStore();
  assert.equal(store.getQuantity('jianbing'), 0);
  store.buy('jianbing', 3);
  store.buy('jianbing', -1);
  assert.equal(store.getQuantity('jianbing'), 2);
  assert.equal(store.getSummary().totalSpent, 20);
  store.setQuantity('jianbing', 4.9);
  assert.equal(store.getQuantity('jianbing'), 4);
  store.buy('jianbing', -99);
  assert.equal(store.getQuantity('jianbing'), 0);
  assert.deepEqual(store.getQuantities(), {});
  assertBudget(store);
});

test('opening settings expose the five budgets, eight identities and ten cities', () => {
  assert.equal(data.MIN_BUDGET, 10000);
  assert.equal(data.MAX_BUDGET, 100000000000);
  assert.deepEqual(data.BUDGET_PRESETS, [
    { id: '1m', label: '100 万', sub: '第一桶金', amount: 1000000 },
    { id: '10m', label: '1,000 万', sub: '千万自由', amount: 10000000 },
    { id: '100m', label: '1 亿', sub: '一个小目标', amount: 100000000 },
    { id: '1b', label: '10 亿', sub: '经典默认', amount: 1000000000 },
    { id: '10b', label: '100 亿', sub: '百亿首富', amount: 10000000000 }
  ]);
  assert.deepEqual(data.ROLES.map((role) => role.id), ['worker', 'retiree', 'founder', 'nomad', 'heir', 'geek', 'aesthete', 'giver']);
  assert.deepEqual(data.CITIES.map((city) => city.id), ['dali', 'chengdu', 'shanghai', 'beijing', 'shenzhen', 'hangzhou', 'sanya', 'kyoto', 'swiss', 'roaming']);
  [data.ROLES, data.CITIES].forEach((choices) => {
    assert.equal(new Set(choices.map((choice) => choice.name)).size, choices.length);
    choices.forEach((choice) => assert.ok(choice.name && choice.vibe));
  });
});

test('V3 catalog prices, service terms, extreme flags and family care stay explicit', () => {
  const expected = [
    ['payoff-mortgage', 'property', 3000000, '笔'], ['parents-pension', 'wild', 10000000, '份'],
    ['skydiving', 'travel', 38000, '套'], ['heli-skiing', 'travel', 220000, '趟'],
    ['deep-diving', 'travel', 480000, '趟'], ['everest-climb', 'travel', 1200000, '趟'],
    ['private-driver', 'service', 1800000, '位'], ['health-coach', 'service', 2000000, '位'],
    ['life-assistant', 'service', 2400000, '位'], ['private-chef', 'service', 3600000, '位'],
    ['house-butler', 'service', 6000000, '组']
  ];
  expected.forEach(([id, category, price, unit]) => {
    const item = data.ITEMS.find((entry) => entry.id === id);
    assert.deepEqual([item.category, item.price, item.unit], [category, price, unit]);
    ['a', 'b', 'c'].forEach((token) => assert.ok(item.svg.includes(`class="sb-fill-${token}"`), id));
    if (category === 'service') assert.match(item.name, /（十年）/);
  });
  assert.deepEqual(data.ITEMS.filter((item) => item.extreme).map((item) => item.id), ['skydiving', 'heli-skiing', 'deep-diving', 'everest-climb']);
  ['pet-shelter', 'parents-pension'].forEach((id) => assert.equal(data.ITEMS.find((item) => item.id === id).charity, true));
});

test('setBudget lowers spending in catalog order and increases preserve only retained purchases', () => {
  const store = createStore();
  store.buy('rocket', 3);
  store.buy('phone', 2);
  store.buy('jianbing', 100);
  assert.equal(store.setBudget(1000000), 1000000);
  assert.deepEqual(store.getQuantities(), { jianbing: 100, phone: 2 });
  assert.equal(store.getSummary().remaining, 981002);
  assertBudget(store);
  store.setBudget(data.MAX_BUDGET);
  assert.deepEqual(store.getQuantities(), { jianbing: 100, phone: 2 });
  store.buy('rocket', 500);
  assertBudget(store);
  store.setBudget(10000);
  assert.deepEqual(store.getQuantities(), { jianbing: 100, phone: 1 });
  assert.equal(store.getSummary().remaining, 1);
  assertBudget(store);
  const other = createStore();
  other.hydrate({ jianbing: 100, phone: 2, rocket: 3 });
  other.setBudget(10000);
  assert.deepEqual(other.getQuantities(), store.getQuantities());
});

test('setBudget clamps bounds, rejects invalid values without mutations and can spend the full maximum', () => {
  const store = createStore();
  store.buy('jianbing', 1);
  [NaN, Infinity, -Infinity, 1.5, undefined, null, '500000', Number.MAX_VALUE].forEach((value) => {
    assert.throws(() => store.setBudget(value), TypeError);
    assert.equal(store.getSummary().initialBudget, data.INITIAL_BUDGET);
    assert.equal(store.getQuantity('jianbing'), 1);
  });
  assert.equal(store.setBudget(-100), data.MIN_BUDGET);
  assert.equal(store.setBudget(0), data.MIN_BUDGET);
  assert.equal(store.setBudget(data.MAX_BUDGET + 1), data.MAX_BUDGET);
  store.setQuantity('jianbing', Number.MAX_SAFE_INTEGER);
  assert.equal(store.getSummary().totalSpent, data.MAX_BUDGET);
  assert.equal(store.getSummary().remaining, 0);
  store.setBudget(data.MIN_BUDGET);
  assert.equal(store.getQuantity('jianbing'), 1000);
  assert.equal(store.getSummary().remaining, 0);
  assertBudget(store);
});

test('huge quantities clamp to the maximum total ownership, including current purchases', () => {
  const store = createStore();
  store.buy('rocket', 2);
  assert.equal(store.maxAffordable('rocket'), 10);
  store.setQuantity('island', Number.MAX_VALUE);
  assert.equal(store.getQuantity('island'), 5);
  assert.equal(store.getSummary().remaining, 50000000);
  assert.equal(store.maxAffordable('rocket'), 2);
  store.buy('rocket', 10);
  assert.equal(store.getQuantity('rocket'), 2);
  store.setQuantity('rocket', 0);
  assert.equal(store.getSummary().remaining, 250000000);
  store.buy('rocket', 10);
  assert.equal(store.getQuantity('rocket'), 2);
  assertBudget(store);
});

test('exact-zero budget disables additional buying and selling permits spending again', () => {
  const store = createStore();
  store.buy('football-club', 2);
  assert.equal(store.getSummary().remaining, 0);
  assert.equal(store.getSummary().spentRatio, 1);
  assert.equal(store.getSummary().spentPercent, 100);
  assert.equal(store.getSummary().workYearsEquivalent, 0);
  store.buy('jianbing', 1);
  assert.equal(store.getQuantity('jianbing'), 0);
  store.buy('football-club', -1);
  store.setQuantity('jianbing', 50000000);
  assert.equal(store.getSummary().remaining, 0);
  assertBudget(store);
});

test('unknown IDs and non-finite input never alter existing quantities', () => {
  const store = createStore();
  store.buy('jianbing', 2);
  [NaN, Infinity, -Infinity, undefined, '100', null].forEach((value) => {
    store.buy('jianbing', value);
    store.setQuantity('jianbing', value);
  });
  ['unknown', '__proto__', 'constructor'].forEach((id) => {
    store.buy(id, 100);
    store.setQuantity(id, 100);
    assert.equal(store.maxAffordable(id), 0);
    assert.equal(store.getQuantity(id), 0);
  });
  assert.equal(store.getQuantity('jianbing'), 2);
  assertBudget(store);
});

test('reset and serialization return isolated maps and hydration round-trips purchases', () => {
  const store = createStore();
  store.buy('phone', 5);
  store.buy('school', 3);
  const saved = JSON.parse(JSON.stringify(store.serialize()));
  const copy = store.getQuantities();
  copy.phone = 500;
  assert.equal(store.getQuantity('phone'), 5);
  store.reset();
  assert.equal(store.getSummary().totalUnits, 0);
  store.hydrate(saved);
  assert.deepEqual(store.getQuantities(), saved);
  assertBudget(store);
});

test('hydration clamps tampered state, ignores inherited values and replays in catalog order', () => {
  const store = createStore();
  const tampered = Object.assign(Object.create({ jianbing: 9000 }), {
    phone: -5, camera: '200', console: NaN, forest: Infinity, island: 1000,
    'football-club': 1000, rocket: 1000, unknown: 10
  });
  store.hydrate(tampered);
  assert.equal(store.getQuantity('jianbing'), 0);
  assert.equal(store.getQuantity('phone'), 0);
  assert.equal(store.getQuantity('camera'), 0);
  assert.equal(store.getQuantity('island'), 6);
  assert.equal(store.getQuantity('rocket'), 1);
  assert.equal(store.getQuantity('football-club'), 0);
  assertBudget(store);
  [null, false, [], 'bad state'].forEach((value) => {
    store.hydrate(value);
    assert.equal(store.getSummary().totalSpent, 0);
  });
});

test('summary sorts receipts by subtotal, totals categories and measures remaining salary years', () => {
  const store = createStore();
  store.buy('jianbing', 2);
  store.buy('school', 1);
  store.buy('phone', 4);
  const summary = store.getSummary();
  assert.deepEqual(summary.receiptItems.map((item) => item.id), ['school', 'phone', 'jianbing']);
  assert.equal(summary.totalSpent, 20036016);
  assert.equal(summary.totalUnits, 7);
  assert.equal(summary.distinctItems, 3);
  assert.equal(Object.values(summary.byCategory).reduce((sum, amount) => sum + amount, 0), summary.totalSpent);
  assert.equal(summary.byCategory.daily, 20);
  assert.equal(summary.byCategory.luxury, 0);
  assert.equal(summary.workYearsEquivalent, summary.remaining / 120000);
  assert.equal(summary.spentPercent, summary.totalSpent / data.INITIAL_BUDGET * 100);
  summary.receiptItems[0].price = 0;
  summary.byCategory.wild = 0;
  assert.equal(store.getSummary().byCategory.wild, 20000000);
  assert.equal(store.getSummary().receiptItems[0].price, 20000000);
});

test('deterministic diagnosis triggers all eleven personas from actual purchases', () => {
  assert.equal(data.PERSONAS.length, 11);
  const scenarios = [
    ['saver', [['phone', 1]]], ['foodie', [['banquet', 1000]]],
    ['geek', [['server', 10]]], ['hedonist', [['supercar', 1]]],
    ['landlord', [['apartment', 1]]], ['dreamer', [['rocket', 1]]],
    ['philanthropist', [['school', 1]]],
    ['boss', [['house-butler', 2]]], ['traveler', [['alpine-resort', 1]]], ['zeroist', [['school', 50]]],
    ['balanced', [['banquet', 2000], ['server', 20], ['sports-car', 7], ['apartment', 2], ['charity-meals', 1000]]]
  ];
  scenarios.forEach(([expected, purchases]) => {
    const store = createStore();
    purchases.forEach(([id, quantity]) => store.buy(id, quantity));
    assert.equal(personaFor(store), expected);
    assert.equal(personaFor(store), expected);
  });
  assert.equal(personaFor(createStore()), 'saver');
});

test('persona thresholds prioritize exact zero, then saving, charity and dominant category', () => {
  const summary = { spentRatio: 0.009, totalSpent: 100, byCategory: { daily: 45, tech: 15, luxury: 40 }, receiptItems: [{ charity: true, subtotal: 40 }] };
  const diagnose = () => engine.diagnosePersona(summary, data.PERSONAS).id;
  assert.equal(diagnose(), 'saver');
  summary.spentRatio = 0.01;
  assert.equal(diagnose(), 'philanthropist');
  summary.receiptItems = [];
  assert.equal(diagnose(), 'foodie');
  summary.byCategory = { daily: 44, tech: 20, luxury: 36 };
  assert.equal(diagnose(), 'balanced');
  summary.byCategory = { travel: 45, daily: 44, tech: 11 };
  assert.equal(diagnose(), 'traveler');
  summary.remaining = 0;
  summary.receiptItems = [{ charity: true, subtotal: 100 }];
  assert.equal(diagnose(), 'zeroist');
  const emptyBudget = engine.createSpendStore([], 0);
  assert.equal(personaFor(emptyBudget), 'saver');
});

test('formatting uses grouped yuan and compact Chinese monetary units', () => {
  assert.equal(engine.formatCny(0), '¥0');
  assert.equal(engine.formatCny(1000000000), '¥1,000,000,000');
  assert.equal(engine.formatCny(12.5), '¥12.5');
  assert.equal(engine.formatCny(NaN), '¥0');
  assert.equal(engine.formatCompactCny(8999), '¥8,999');
  assert.equal(engine.formatCompactCny(10000), '1 万');
  assert.equal(engine.formatCompactCny(150000), '15 万');
  assert.equal(engine.formatCompactCny(150000000), '1.5 亿');
  assert.equal(engine.formatCompactCny(Infinity), '¥0');
});

test('share copy includes a persona, exact totals, top purchase and local experience address', () => {
  const store = createStore();
  store.buy('school', 2);
  const summary = store.getSummary();
  const text = engine.buildShareText(summary, engine.diagnosePersona(summary, data.PERSONAS));
  assert.match(text, /¥40,000,000（4\.00%）/);
  assert.match(text, /¥960,000,000/);
  assert.match(text, /当代大善人/);
  assert.match(text, /乡村学校 × 2/);
  assert.match(text, /https:\/\/sohod.cn\/lab\/spend-billion\//);
  const empty = createStore().getSummary();
  assert.doesNotMatch(engine.buildShareText(empty, data.PERSONAS[0]), /undefined|NaN|最大一笔/);
});

test('invalid catalog and budgets fail before creating a store', () => {
  [-1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1].forEach((budget) => {
    assert.throws(() => engine.createSpendStore(data.ITEMS, budget), TypeError);
  });
  assert.throws(() => engine.createSpendStore([{ id: 'a', price: 0 }], 10), TypeError);
  assert.throws(() => engine.createSpendStore([{ id: 'a', price: 1 }, { id: 'a', price: 2 }], 10), TypeError);
  const empty = engine.createSpendStore([], 0).getSummary();
  assert.equal(empty.spentRatio, 0);
  assert.equal(empty.remaining, 0);
});

test('mixed repeated transactions and tampered saves preserve integer budget invariants', () => {
  const store = createStore();
  for (let index = 0; index < 800; index += 1) {
    const item = data.ITEMS[(index * 7) % data.ITEMS.length];
    if (index % 3 === 0) store.setQuantity(item.id, index * 799.9);
    else store.buy(item.id, index % 5 ? 10 : -7777);
    assertBudget(store);
    assert.ok(Number.isSafeInteger(store.getQuantity(item.id)));
  }
});

test('all 56 V1 and V2 item IDs remain loadable from flat quantity maps', () => {
  const oldIds = ['jianbing', 'milk-tea', 'coffee', 'hotpot', 'seafood', 'flight', 'banquet',
    'phone', 'console', 'laptop', 'camera', 'cinema', 'robot', 'server',
    'bag', 'watch', 'electric-car', 'sports-car', 'supercar', 'yacht',
    'hegang', 'rv', 'apartment', 'villa', 'island',
    'rocket', 'movie', 'football-club', 'school', 'charity-meals', 'forest', 'satellite',
    'bbq-night', 'michelin', 'office-tea', 'blind-box', 'esports-room', 'ai-butler',
    'sanya-suite', 'silk-road-train', 'antarctica', 'suborbital', 'round-world', 'iceland-nye',
    'disney-buyout', 'private-concert', 'alpine-resort', 'bespoke-suit', 'vinyl-wall', 'masterpiece-art',
    'erhai-bnb', 'winery', 'courtyard', 'commercial-street', 'pet-shelter', 'art-museum'];
  assert.equal(oldIds.length, 56);
  // 大件分批恢复，避免预算截断掩盖某个旧 ID 已经失效。
  oldIds.forEach((id) => {
    const store = createStore();
    store.hydrate({ [id]: 1 });
    assert.equal(store.getQuantity(id), 1, id);
    assertBudget(store);
  });
});

test('four curated scripts contain valid quantities, stay within budget and produce distinct lives', () => {
  assert.deepEqual(data.PRESETS.map((preset) => preset.id), ['cozy-foodie', 'world-player', 'steady-landlord', 'quiet-giver']);
  data.PRESETS.forEach((preset) => {
    assert.ok(preset.title);
    const total = Object.entries(preset.quantities).reduce((sum, [id, quantity]) => {
      const item = data.ITEMS.find((entry) => entry.id === id);
      assert.ok(item, id);
      assert.ok(Number.isSafeInteger(quantity) && quantity > 0, id);
      return sum + item.price * quantity;
    }, 0);
    assert.ok(total > 0 && total <= data.INITIAL_BUDGET, preset.id);
    const store = createStore();
    store.hydrate(preset.quantities);
    assert.deepEqual(store.getQuantities(), preset.quantities);
    assert.equal(store.getSummary().totalSpent, total);
    assertBudget(store);
  });
  const diagnoses = data.PRESETS.slice(1).map((preset) => {
    const store = createStore();
    store.hydrate(preset.quantities);
    return personaFor(store);
  });
  assert.deepEqual(diagnoses, ['traveler', 'landlord', 'philanthropist']);
});

test('random spree is deterministic, never overspends and caps individual quantities at 100', () => {
  let seed = 87654;
  const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let index = 0; index < 300; index += 1) {
    const budget = Math.floor(rng() * data.INITIAL_BUDGET);
    const original = data.ITEMS.slice();
    const spree = engine.pickRandomSpree(data.ITEMS, budget, rng);
    assert.ok(spree.length >= 2 && spree.length <= 4);
    assert.equal(new Set(spree.map((entry) => entry.item.id)).size, spree.length);
    assert.ok(spree.reduce((sum, entry) => sum + entry.cost, 0) <= budget);
    spree.forEach(({ item, delta, cost }) => {
      assert.ok(data.ITEMS.includes(item));
      assert.ok(Number.isSafeInteger(delta) && delta >= 1 && delta <= 100);
      assert.equal(cost, item.price * delta);
    });
    assert.deepEqual(data.ITEMS, original);
  }
  assert.deepEqual(engine.pickRandomSpree(data.ITEMS, 100000, () => 0.5), engine.pickRandomSpree(data.ITEMS, 100000, () => 0.5));
  assert.ok(engine.pickRandomSpree(data.ITEMS, 100).length);
});

test('random spree handles empty catalogs, exact and tiny balances and expensive first choices', () => {
  [0, 9, -1, NaN, Infinity].forEach((budget) => assert.deepEqual(engine.pickRandomSpree(data.ITEMS, budget), []));
  assert.deepEqual(engine.pickRandomSpree([], 100), []);
  const exact = engine.pickRandomSpree(data.ITEMS, 10, () => 0);
  assert.deepEqual(exact.map(({ item, delta, cost }) => [item.id, delta, cost]), [['jianbing', 1, 10]]);
  const small = engine.pickRandomSpree(data.ITEMS, 30, () => 0.99999);
  assert.equal(small.length, 2);
  assert.equal(small.reduce((sum, entry) => sum + entry.cost, 0), 30);
  const items = [{ id: 'whole-budget', price: 100 }, { id: 'cheap', price: 10 }, { id: 'other', price: 20 }];
  const spree = engine.pickRandomSpree(items, 100, () => 0);
  assert.equal(spree.length, 2);
  assert.ok(!spree.some((entry) => entry.item.id === 'whole-budget'));
  assert.deepEqual(engine.pickRandomSpree([{ id: 'only', price: 5 }], 5, () => 0.99).map((entry) => entry.cost), [5]);
});

test('catalog views combine category, affordability and purchased filters without changing source order', () => {
  const items = [
    { id: 'a', category: 'daily', price: 30 }, { id: 'b', category: 'travel', price: 10 },
    { id: 'c', category: 'daily', price: 20 }, { id: 'd', category: 'daily', price: 20 }
  ];
  const ids = (options, budget = 20, quantities = { a: 2, c: 1 }) => engine.filterAndSortItems(items, quantities, budget, options).map((item) => item.id);
  assert.deepEqual(ids(), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids({ sort: 'price-asc' }), ['b', 'c', 'd', 'a']);
  assert.deepEqual(ids({ sort: 'price-desc' }), ['a', 'c', 'd', 'b']);
  assert.deepEqual(ids({ sort: 'default' }), ['a', 'b', 'c', 'd']);
  assert.deepEqual(ids({ affordableOnly: true }), ['b', 'c', 'd']);
  assert.deepEqual(ids({ affordableOnly: true }, 0), []);
  assert.deepEqual(ids({ purchasedOnly: true }), ['a', 'c']);
  assert.deepEqual(ids({ purchasedOnly: true }, 20, Object.create({ a: 2 })), []);
  assert.deepEqual(ids({ category: 'daily', affordableOnly: true, purchasedOnly: true, sort: 'price-desc' }), ['c']);
  assert.deepEqual(ids({ category: 'missing' }), []);
  assert.deepEqual(ids({ category: 'all' }), ['a', 'b', 'c', 'd']);
  assert.deepEqual(items.map((item) => item.id), ['a', 'b', 'c', 'd']);
});

const achievementIds = (store, meta) => engine.evaluateAchievements(store.getSummary(), meta).unlocked.map((badge) => badge.id);

test('achievement definitions have unique IDs, accessible descriptions and short icons', () => {
  assert.equal(data.ACHIEVEMENTS.length, 15);
  assert.equal(new Set(data.ACHIEVEMENTS.map((badge) => badge.id)).size, 15);
  data.ACHIEVEMENTS.forEach((badge) => {
    assert.ok(badge.title && badge.desc && badge.icon);
    assert.ok(Array.from(badge.icon).length <= 2);
  });
  const stats = engine.evaluateAchievements(createStore().getSummary());
  assert.deepEqual(stats.unlocked, []);
  assert.deepEqual(stats.locked, data.ACHIEVEMENTS);
  assert.equal(stats.unlockedCount, 0);
  assert.equal(stats.totalCount, 15);
  assert.ok(!achievementIds(engine.createSpendStore([], 0)).includes('zero-out'));
});

test('all fifteen achievements unlock at their exact purchase boundaries', () => {
  const cases = [
    ['first-buy', { jianbing: 1 }, { jianbing: 0 }],
    ['small-goal', { rocket: 1 }, { jianbing: 9999999 }],
    ['halfway', { 'football-club': 1 }, { jianbing: 49999999 }],
    ['zero-out', { 'football-club': 2 }, { 'football-club': 1, jianbing: 49999999 }],
    ['jianbing-king', { jianbing: 100 }, { jianbing: 99 }],
    ['landlord-pro', { apartment: 2, hegang: 3 }, { apartment: 2, hegang: 2 }],
    ['globetrotter', { 'sanya-suite': 1, 'silk-road-train': 1, antarctica: 1, suborbital: 1 }, { 'sanya-suite': 20, 'silk-road-train': 1, antarctica: 1 }],
    ['sky-and-sea', { yacht: 1, rocket: 1 }, { yacht: 1 }],
    ['kind-heart', { school: 5 }, { school: 4, 'charity-meals': 1999 }],
    ['all-rounder', { jianbing: 1, phone: 1, 'sanya-suite': 1, 'private-driver': 1, bag: 1, hegang: 1, rocket: 1 }, { jianbing: 1, phone: 1, 'sanya-suite': 1, bag: 1, hegang: 1, rocket: 1 }],
    ['collector', Object.fromEntries(data.ITEMS.slice(0, 15).map((item) => [item.id, 1])), Object.fromEntries(data.ITEMS.slice(0, 14).map((item) => [item.id, 1]))],
    ['debt-free', { 'payoff-mortgage': 1 }, { apartment: 1 }],
    ['adrenaline', { skydiving: 1, 'heli-skiing': 1 }, { skydiving: 100 }],
    ['boss-mode', { 'private-driver': 1, 'health-coach': 1, 'life-assistant': 1 }, { 'private-driver': 100, 'health-coach': 1 }],
    ['impulse-buyer', {}, {}]
  ];
  cases.forEach(([id, positive, negative]) => {
    const store = createStore();
    store.hydrate(positive);
    const meta = id === 'impulse-buyer' ? { usedRandomSpree: true } : undefined;
    assert.ok(achievementIds(store, meta).includes(id), 'unlock ' + id);
    const stats = engine.evaluateAchievements(store.getSummary(), meta);
    assert.equal(stats.unlockedCount, stats.unlocked.length);
    assert.equal(stats.unlocked.length + stats.locked.length, 15);
    store.hydrate(negative);
    assert.ok(!achievementIds(store, { usedRandomSpree: false }).includes(id), 'lock ' + id);
  });
});

test('sea and space alternatives and the new charitable items count toward achievements', () => {
  ['yacht', 'island'].forEach((sea) => {
    ['rocket', 'satellite', 'suborbital'].forEach((space) => {
      const store = createStore();
      store.hydrate({ [sea]: 1, [space]: 1 });
      assert.ok(achievementIds(store).includes('sky-and-sea'));
    });
  });
  const store = createStore();
  store.hydrate({ 'pet-shelter': 10, forest: 20 });
  assert.ok(achievementIds(store).includes('kind-heart'));
  store.hydrate({ 'art-museum': 1 });
  assert.ok(achievementIds(store).includes('kind-heart'));
  store.hydrate({ 'football-club': 1 });
  assert.ok(!achievementIds(store).includes('kind-heart'));
  assert.ok(!achievementIds(store).includes('sky-and-sea'));
  store.hydrate({ 'parents-pension': 10 });
  assert.ok(achievementIds(store).includes('kind-heart'));
});

test('small-goal unlocks at 25 percent for smaller budgets and still requires one hundred million otherwise', () => {
  [10000, 500000, 1000000, 10000000].forEach((budget) => {
    const store = createStore();
    store.setBudget(budget);
    store.setQuantity('jianbing', budget / 40 - 1);
    assert.ok(!achievementIds(store).includes('small-goal'));
    store.buy('jianbing', 1);
    assert.equal(store.getSummary().spentRatio, 0.25);
    assert.ok(achievementIds(store).includes('small-goal'));
    store.setBudget(budget * 2);
    assert.ok(!achievementIds(store).includes('small-goal'));
    assertBudget(store);
  });
  [100000000, 1000000000, data.MAX_BUDGET].forEach((budget) => {
    const store = createStore();
    store.setBudget(budget);
    store.setQuantity('jianbing', 9999999);
    assert.ok(!achievementIds(store).includes('small-goal'));
    store.buy('jianbing', 1);
    assert.ok(achievementIds(store).includes('small-goal'));
  });
});

test('share copy optionally includes achievement progress while retaining V1 callers', () => {
  const store = createStore();
  store.buy('jianbing', 100);
  const summary = store.getSummary();
  const persona = engine.diagnosePersona(summary, data.PERSONAS);
  const stats = engine.evaluateAchievements(summary, { usedRandomSpree: true });
  assert.match(engine.buildShareText(summary, persona, stats), /成就解锁 3\/15/);
  assert.doesNotMatch(engine.buildShareText(summary, persona), /成就解锁/);
});

test('share copy includes the custom budget, selected role and city', () => {
  const store = createStore();
  store.setBudget(500000);
  store.buy('skydiving', 1);
  const summary = store.getSummary();
  const profile = { role: data.ROLES.find((role) => role.id === 'nomad'), city: data.CITIES.find((city) => city.id === 'kyoto') };
  const text = engine.buildShareText(summary, engine.diagnosePersona(summary, data.PERSONAS), engine.evaluateAchievements(summary), profile);
  ['50 万', '自由数字游民', '京都', '¥38,000', '¥462,000'].forEach((value) => assert.ok(text.includes(value)));
  assert.doesNotMatch(text, /10 个亿|十亿|undefined|NaN/);
});

test('2x receipt poster prints achievements and seven category rows without overlapping purchases', () => {
  const store = createStore();
  store.hydrate(data.PRESETS[1].quantities);
  const summary = store.getSummary();
  const labels = [];
  const context = new Proxy({
    fillText: (value, x, y) => labels.push({ value, x, y }),
    measureText: (value) => ({ width: value.length * 17 })
  }, { get: (target, name) => name in target ? target[name] : () => {} });
  const canvas = { style: {}, getContext: () => context };
  const stats = engine.evaluateAchievements(summary);
  assert.equal(poster.renderReceiptPoster(summary, engine.diagnosePersona(summary, data.PERSONAS), { canvas, achievementStats: stats }), canvas);
  assert.equal(canvas.width, 1520);
  assert.ok(canvas.height > 2000);
  assert.equal(canvas.height, Number.parseInt(canvas.style.height, 10) * 2);
  assert.ok(labels.some((label) => label.value === `成就解锁 ${stats.unlockedCount} / 15`));
  const categoryRows = data.CATEGORIES.map((category) => labels.find((label) => label.value === category.name));
  assert.equal(categoryRows.length, 7);
  const purchases = labels.find((label) => label.value === '购物清单 / 按金额排序');
  assert.ok(categoryRows.every((label) => label && label.y < purchases.y - 35));
  assert.throws(() => poster.renderReceiptPoster(summary, data.PERSONAS[0], { canvas: { style: {}, getContext: () => null } }), /海报绘制/);
});

test('poster uses the opening profile and fits all text, including full catalog and empty receipts', () => {
  [false, true].forEach((fullCatalog) => {
    const store = createStore();
    store.setBudget(data.MAX_BUDGET);
    if (fullCatalog) store.hydrate(Object.fromEntries(data.ITEMS.map((item) => [item.id, 1])));
    else store.setBudget(30000000);
    const labels = [];
    const context = new Proxy({
      fillText: (value, x, y) => labels.push({ value, x, y }),
      measureText: (value) => ({ width: value.length * 17 })
    }, { get: (target, name) => name in target ? target[name] : () => {} });
    const canvas = { style: {}, getContext: () => context };
    const summary = store.getSummary();
    poster.renderReceiptPoster(summary, engine.diagnosePersona(summary, data.PERSONAS), {
      canvas, profile: { role: data.ROLES[6], city: data.CITIES[8] }
    });
    assert.ok(labels.some(({ value }) => value === '人生百货 · 瑞士湖畔分店'));
    assert.ok(labels.some(({ value }) => value === engine.formatCompactCny(summary.initialBudget) + '购物小票'));
    assert.ok(labels.some(({ value }) => value.includes('顾客：全职生活家') && value.includes('瑞士湖畔')));
    assert.ok(labels.every(({ y }) => y > 32 && y < canvas.height / 2 - 32));
    assert.ok(!labels.some(({ value }) => /十亿|10 个亿|undefined|NaN/.test(value)));
    if (fullCatalog) assert.ok(labels.some(({ value }) => value.includes('另有 57 种商品')));
  });
});

function spendControl(dataset = {}) {
  const listeners = {};
  const attributes = {};
  const classes = new Set();
  return {
    dataset, hidden: false, disabled: false, textContent: '', innerHTML: '', value: '',
    classList: { toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); }, contains: (name) => classes.has(name) },
    setAttribute(name, value) { attributes[name] = String(value); },
    getAttribute: (name) => attributes[name],
    hasAttribute: (name) => name.replace(/^data-/, '').replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()) in dataset,
    addEventListener(type, handler) { listeners[type] = handler; },
    dispatch(type, target) { return listeners[type]({ target: target || this, preventDefault() {} }); },
    focus() { this.focused = true; }, select() { this.selected = true; }
  };
}

function spendCard(item) {
  const card = spendControl({ sbItem: item.id });
  const controls = Object.fromEntries(['quantity', 'max', 'purchased-badge'].map((name) => [`[data-sb-${name}]`, spendControl(name === 'max' ? { sbMax: '' } : {})]));
  const deltas = [-1, 1, 10].map((delta) => spendControl({ sbDelta: String(delta) }));
  Object.values(controls).concat(deltas).forEach((control) => {
    control.closest = (selector) => selector === '[data-sb-item]' ? card : control;
    control.matches = (selector) => selector === '[data-sb-quantity]' && control === controls[selector];
  });
  card.querySelector = (selector) => controls[selector];
  card.querySelectorAll = () => deltas;
  return card;
}

function loadSpendPage(savedValue, environment = {}) {
  const markup = fs.readFileSync(path.join(__dirname, '../lab/spend-billion.html'), 'utf8');
  const nodes = Object.fromEntries([...markup.matchAll(/\b(data-sb-[\w-]+)(?=[\s=>])/g)].map((match) => [`[${match[1]}]`, spendControl()]));
  for (const tag of markup.matchAll(/<[^>]*\bdata-sb-[^>]*>/g)) {
    if (/\bhidden\b/.test(tag[0])) {
      for (const attribute of tag[0].matchAll(/\b(data-sb-[\w-]+)(?=[\s=>])/g)) nodes[`[${attribute[1]}]`].hidden = true;
    }
  }
  const grid = nodes['[data-sb-grid]'];
  const cards = data.ITEMS.map(spendCard);
  grid.children = cards.slice();
  grid.querySelector = (selector) => cards.find((card) => selector === `[data-sb-item="${card.dataset.sbItem}"]`);
  grid.insertBefore = (card, before) => {
    grid.children.splice(grid.children.indexOf(card), 1);
    grid.children.splice(before ? grid.children.indexOf(before) : grid.children.length, 0, card);
  };
  const filters = [{ id: 'all' }].concat(data.CATEGORIES).map((category) => spendControl({ sbFilter: category.id }));
  filters.forEach((control) => { control.closest = () => control; });
  nodes['[data-sb-filters]'].querySelectorAll = () => filters;
  const profileChoices = {};
  [['budgets', 'sbBudget', data.BUDGET_PRESETS], ['roles', 'sbRole', data.ROLES], ['cities', 'sbCity', data.CITIES]].forEach(([group, key, choices]) => {
    profileChoices[group] = choices.map((choice) => {
      const button = spendControl({ [key]: choice.id });
      button.closest = () => button;
      return button;
    });
    nodes[`[data-sb-${group}]`].querySelectorAll = () => profileChoices[group];
  });
  nodes['.sb-hud__actions a'] = spendControl();
  const results = spendControl();
  results.scrollIntoView = (options) => { results.scrollOptions = options; };
  const timers = new Map();
  let nextTimer = 0;
  let saved = savedValue;
  let copied;
  let posterOptions;
  const page = { querySelector: (selector) => nodes[selector] };
  const window = {
    matchMedia: () => ({ matches: true }), requestAnimationFrame: (callback) => { callback(0); return 1; }, cancelAnimationFrame() {},
    setTimeout(callback, delay) { const id = ++nextTimer; timers.set(id, { callback, delay }); return id; }, clearTimeout(id) { timers.delete(id); }
  };
  const context = vm.createContext({ window,
    document: { querySelector: () => page, getElementById: () => results },
    history: { replaceState() {} },
    localStorage: {
      getItem() { if (environment.storageFails) throw Error('storage denied'); return saved; },
      setItem(key, value) { if (environment.storageFails) throw Error('storage denied'); assert.equal(key, 'jack_spend_billion_v1'); saved = value; }
    },
    navigator: { clipboard: { async writeText(value) { if (environment.clipboardFails) throw Error('clipboard denied'); copied = value; } } }
  });
  ['data', 'engine', 'poster'].forEach((moduleName) => vm.runInContext(fs.readFileSync(path.join(__dirname, `../assets/js/spend-billion-${moduleName}.js`), 'utf8'), context));
  window.JackSpendBillionPoster.downloadReceiptPoster = async (summary, persona, options) => { posterOptions = options; };
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../assets/js/spend-billion-app.js'), 'utf8'), context);
  return { nodes, grid, cards, filters, results, timers, profileChoices,
    choose(group, id) {
      const key = { budgets: 'sbBudget', roles: 'sbRole', cities: 'sbCity' }[group];
      nodes[`[data-sb-${group}]`].dispatch('click', profileChoices[group].find((button) => button.dataset[key] === id));
    },
    applyBudget(value) {
      nodes['[data-sb-custom-budget]'].value = value;
      nodes['[data-sb-budget-form]'].dispatch('submit');
    },
    saved: () => JSON.parse(saved), copied: () => copied, posterOptions: () => posterOptions,
    clickCard(id, selector) { grid.dispatch('click', cards.find((card) => card.dataset.sbItem === id).querySelector(selector)); },
    quantity(id) { return Number(cards.find((card) => card.dataset.sbItem === id).querySelector('[data-sb-quantity]').value); },
    setQuantity(id, quantity) { const input = cards.find((card) => card.dataset.sbItem === id).querySelector('[data-sb-quantity]'); input.value = quantity; grid.dispatch('change', input); }
  };
}

test('browser UMD app restores V1 saves, safely caps MAX, allows large manual input and resets metadata', () => {
  const app = loadSpendPage(JSON.stringify({ jianbing: 2, rocket: 1 }));
  assert.equal(app.cards.length, 67);
  assert.equal(app.quantity('jianbing'), 2);
  assert.equal(app.quantity('rocket'), 1);
  assert.match(app.nodes['[data-sb-status]'].textContent, /已恢复/);
  assert.equal(app.nodes['[data-sb-toast]'].hidden, true);
  app.clickCard('jianbing', '[data-sb-max]');
  assert.equal(app.quantity('jianbing'), 102);
  assert.deepEqual(app.saved(), { quantities: { jianbing: 102, rocket: 1 }, usedRandomSpree: false, budget: data.INITIAL_BUDGET, roleId: 'worker', cityId: 'dali' });
  const card = app.cards.find((entry) => entry.dataset.sbItem === 'jianbing');
  assert.ok(card.classList.contains('is-purchased'));
  assert.equal(card.querySelector('[data-sb-purchased-badge]').textContent, '已购 ×102');
  app.setQuantity('jianbing', 89999999);
  assert.equal(app.quantity('jianbing'), 89999999);
  assert.equal(card.querySelector('[data-sb-max]').textContent, 'MAX');
  app.clickCard('jianbing', '[data-sb-max]');
  assert.equal(app.quantity('jianbing'), 90000000);
  assert.equal(app.nodes['[data-sb-persona-title]'].textContent, '终极清零清算师');
  assert.equal(card.querySelector('[data-sb-max]').disabled, true);
  assert.equal(app.nodes['[data-sb-random]'].disabled, true);
  app.setQuantity('jianbing', 89999999);
  app.nodes['[data-sb-random]'].dispatch('click');
  assert.equal(app.quantity('jianbing'), 90000000);
  assert.equal(app.saved().usedRandomSpree, true);
  assert.match(app.nodes['[data-sb-toast]'].textContent, /随机狂花.*成就解锁/);
  assert.equal([...app.timers.values()][0].delay, 3200);
  [...app.timers.values()][0].callback();
  assert.equal(app.nodes['[data-sb-toast]'].hidden, true);
  const restored = loadSpendPage(JSON.stringify(app.saved()));
  assert.equal(restored.nodes['[data-sb-toast]'].hidden, true);
  assert.match(restored.nodes['[data-sb-achievements]'].innerHTML, /is-unlocked[^]*冲动消费体验卡/);
  restored.nodes['[data-sb-reset]'].dispatch('click');
  assert.deepEqual(restored.saved(), { quantities: {}, usedRandomSpree: false, budget: data.INITIAL_BUDGET, roleId: 'worker', cityId: 'dali' });
  assert.equal(restored.nodes['[data-sb-achievement-count]'].textContent, '已解锁 0 / 15');
});

test('app combines live views, applies presets, forwards achievements to sharing and focuses the receipt', async () => {
  const app = loadSpendPage(null);
  app.nodes['[data-sb-purchased-only]'].dispatch('click');
  assert.equal(app.nodes['[data-sb-catalog-empty]'].hidden, false);
  const presetButton = spendControl({ sbPreset: 'world-player' });
  presetButton.closest = () => presetButton;
  app.nodes['[data-sb-presets]'].dispatch('click', presetButton);
  assert.equal(app.quantity('alpine-resort'), 1);
  assert.equal(app.nodes['[data-sb-catalog-empty]'].hidden, true);
  assert.equal(app.grid.children.filter((card) => !card.hidden).length, 8);
  const sort = app.nodes['[data-sb-sort]'];
  sort.value = 'price-desc'; sort.dispatch('change');
  assert.equal(app.grid.children[0].dataset.sbItem, 'alpine-resort');
  app.nodes['[data-sb-filters]'].dispatch('click', app.filters.find((filter) => filter.dataset.sbFilter === 'travel'));
  assert.equal(app.grid.children.filter((card) => !card.hidden).length, 6);
  app.nodes['[data-sb-affordable-only]'].dispatch('click');
  assert.equal(app.nodes['[data-sb-affordable-only]'].getAttribute('aria-pressed'), 'true');
  app.setQuantity('alpine-resort', 0);
  assert.equal(app.grid.children.filter((card) => !card.hidden).length, 5);
  await app.nodes['[data-sb-copy]'].dispatch('click');
  assert.match(app.copied(), /成就解锁 \d+\/15/);
  await app.nodes['[data-sb-export]'].dispatch('click');
  assert.equal(app.posterOptions().achievementStats.totalCount, 15);
  app.nodes['.sb-hud__actions a'].dispatch('click');
  assert.equal(app.results.focused, true);
  assert.equal(app.results.scrollOptions.block, 'start');
});

test('unavailable storage, malformed saves and denied clipboard keep the game playable', async () => {
  const corrupted = loadSpendPage('{broken');
  assert.equal(corrupted.quantity('jianbing'), 0);
  assert.match(corrupted.nodes['[data-sb-status]'].textContent, /未能读取旧进度/);
  const app = loadSpendPage(null, { storageFails: true, clipboardFails: true });
  app.setQuantity('jianbing', 1);
  assert.equal(app.quantity('jianbing'), 1);
  assert.match(app.nodes['[data-sb-status]'].textContent, /无法保存进度/);
  await app.nodes['[data-sb-copy]'].dispatch('click');
  const fallback = app.nodes['[data-sb-share-fallback]'];
  assert.equal(fallback.hidden, false);
  assert.equal(fallback.selected, true);
  assert.match(fallback.value, /成就解锁 1\/15/);
});

test('opening controls update budget, role, city, receipt, sharing and PNG profile, then persist on reload', async () => {
  const app = loadSpendPage(null);
  assert.equal(app.profileChoices.budgets.filter((button) => button.getAttribute('aria-pressed') === 'true')[0].dataset.sbBudget, '1b');
  app.choose('budgets', '1m');
  assert.equal(app.saved().budget, 1000000);
  app.choose('roles', 'retiree');
  app.choose('cities', 'chengdu');
  app.applyBudget('50');
  app.setQuantity('skydiving', 1);
  assert.deepEqual(app.saved(), { quantities: { skydiving: 1 }, usedRandomSpree: false, budget: 500000, roleId: 'retiree', cityId: 'chengdu' });
  assert.equal(app.nodes['[data-sb-hero-budget]'].textContent, '50 万');
  assert.match(app.nodes['[data-sb-hero-subtitle]'].textContent, /关掉闹钟.*成都.*茶馆火锅/);
  assert.match(app.nodes['[data-sb-balance-label]'].textContent, /成都.*提前退休派.*50 万/);
  assert.equal(app.nodes['[data-sb-receipt-branch]'].textContent, '人生百货 · 成都分店');
  assert.equal(app.nodes['[data-sb-receipt-title]'].textContent, '50 万购物小票');
  assert.equal(app.nodes['[data-sb-receipt-customer]'].textContent, '顾客：提前退休派');
  assert.equal(app.nodes['[data-sb-persona-intro]'].textContent, '定居成都的「提前退休派」');
  assert.equal(app.profileChoices.budgets.filter((button) => button.getAttribute('aria-pressed') === 'true').length, 0);
  await app.nodes['[data-sb-copy]'].dispatch('click');
  assert.match(app.copied(), /50 万.*\n定居成都的「提前退休派」/);
  await app.nodes['[data-sb-export]'].dispatch('click');
  assert.equal(app.posterOptions().profile.role.id, 'retiree');
  assert.equal(app.posterOptions().profile.city.id, 'chengdu');
  const restored = loadSpendPage(JSON.stringify(app.saved()));
  assert.equal(restored.quantity('skydiving'), 1);
  assert.equal(restored.nodes['[data-sb-balance]'].textContent, '¥462,000');
  assert.equal(restored.nodes['[data-sb-persona-intro]'].textContent, '定居成都的「提前退休派」');
  restored.nodes['[data-sb-reset]'].dispatch('click');
  assert.deepEqual(restored.saved(), { quantities: {}, usedRandomSpree: false, budget: 500000, roleId: 'retiree', cityId: 'chengdu' });
  assert.match(restored.nodes['[data-sb-status]'].textContent, /50 万重新到账/);
});

test('budget controls validate input, clamp limits and trim purchases safely', () => {
  const app = loadSpendPage(null);
  app.setQuantity('rocket', 2);
  app.setQuantity('jianbing', 100);
  app.applyBudget('1');
  assert.equal(app.quantity('rocket'), 0);
  assert.equal(app.quantity('jianbing'), 100);
  assert.equal(app.nodes['[data-sb-balance]'].textContent, '¥9,000');
  assert.match(app.nodes['[data-sb-profile-status]'].textContent, /购物车已调整/);
  const previous = app.saved();
  app.nodes['[data-sb-custom-budget]'].value = '3000';
  app.choose('roles', 'founder');
  app.choose('cities', 'shanghai');
  assert.equal(app.nodes['[data-sb-custom-budget]'].value, '3000');
  assert.equal(app.saved().budget, previous.budget);
  previous.roleId = 'founder'; previous.cityId = 'shanghai';
  ['', 'NaN', 'Infinity', 'invalid', '1e99'].forEach((value) => {
    app.applyBudget(value);
    assert.equal(app.nodes['[data-sb-custom-budget]'].getAttribute('aria-invalid'), 'true');
    assert.match(app.nodes['[data-sb-profile-status]'].textContent, /有效的预算/);
    assert.deepEqual(app.saved(), previous);
  });
  app.applyBudget('0');
  assert.equal(app.saved().budget, data.MIN_BUDGET);
  assert.equal(app.nodes['[data-sb-custom-budget]'].getAttribute('aria-invalid'), 'false');
  app.applyBudget('10000001');
  assert.equal(app.saved().budget, data.MAX_BUDGET);
  assert.match(app.nodes['[data-sb-profile-status]'].textContent, /已调整至范围内/);
  app.applyBudget('3000');
  assert.equal(app.saved().budget, 30000000);
  app.applyBudget('50.0001');
  assert.equal(app.saved().budget, 500001);
  app.choose('budgets', '10b');
  assert.equal(app.saved().budget, 10000000000);
  assert.equal(app.quantity('jianbing'), 100);
});

test('all four scripts apply within each custom budget and report trimmed or unaffordable choices', () => {
  data.PRESETS.forEach((preset) => {
    [10000, 500000, 10000000].forEach((budget) => {
      const app = loadSpendPage(JSON.stringify({ quantities: {}, budget, roleId: 'giver', cityId: 'roaming' }));
      const button = spendControl({ sbPreset: preset.id });
      button.closest = () => button;
      app.nodes['[data-sb-presets]'].dispatch('click', button);
      const saved = app.saved();
      const store = createStore();
      store.setBudget(budget);
      store.hydrate(preset.quantities);
      assert.deepEqual(saved.quantities, store.getQuantities());
      assertBudget(store);
      assert.equal(saved.budget, budget);
      assert.equal(saved.roleId, 'giver');
      assert.equal(saved.cityId, 'roaming');
      if (Object.keys(preset.quantities).some((id) => store.getQuantity(id) < preset.quantities[id])) {
        assert.match(app.nodes['[data-sb-status]'].textContent, /按当前.*预算保留可负担部分/);
        assert.match(app.nodes['[data-sb-toast]'].textContent, /预算保留可负担部分/);
      }
    });
  });
});

test('V2 saves and malformed V3 settings preserve valid purchases and use safe defaults', () => {
  const v2 = loadSpendPage(JSON.stringify({ quantities: { 'pet-shelter': 1 }, usedRandomSpree: true }));
  assert.equal(v2.quantity('pet-shelter'), 1);
  assert.match(v2.nodes['[data-sb-achievements]'].innerHTML, /is-unlocked[^]*冲动消费体验卡/);
  assert.equal(v2.nodes['[data-sb-hero-budget]'].textContent, '10 亿');
  [null, '500000', {}, 1.5].forEach((budget) => {
    const app = loadSpendPage(JSON.stringify({ quantities: { jianbing: 2 }, budget, roleId: '__proto__', cityId: 'unknown' }));
    assert.equal(app.quantity('jianbing'), 2);
    assert.equal(app.nodes['[data-sb-profile-summary]'].textContent, '10 亿 · 普通打工人 · 大理');
  });
  const trimmed = loadSpendPage(JSON.stringify({ quantities: { rocket: 10, jianbing: 100000 }, budget: -1 }));
  assert.equal(trimmed.quantity('jianbing'), 1000);
  assert.equal(trimmed.quantity('rocket'), 0);
  assert.equal(trimmed.nodes['[data-sb-balance]'].textContent, '¥0');
});
