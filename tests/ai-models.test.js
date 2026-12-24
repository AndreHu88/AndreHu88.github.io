const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const projectRoot = path.resolve(__dirname, '..');
const engine = require(path.join(projectRoot, 'assets/js/ai-models-engine.js'));

async function loadSyncModule() {
  return import(pathToFileURL(path.join(projectRoot, 'scripts/sync-ai-models.mjs')).href);
}

test('ai_models.json snapshot satisfies data gate invariants', () => {
  const raw = fs.readFileSync(path.join(projectRoot, '_data/ai_models.json'), 'utf8');
  const data = JSON.parse(raw);

  assert.equal(data.schema_version, 1);
  assert.ok(data.updated_at && !Number.isNaN(Date.parse(data.updated_at)));
  assert.ok(data.fx && data.fx.usd_cny > 4 && data.fx.usd_cny < 12, 'FX rate must be within sane bounds');
  assert.ok(Array.isArray(data.providers) && data.providers.length >= 8, `expected >= 8 providers, got ${data.providers && data.providers.length}`);
  assert.ok(Array.isArray(data.models) && data.models.length >= 40 && data.models.length <= 120, `expected 40..120 models, got ${data.models && data.models.length}`);

  const keys = new Set();
  const anchors = new Set();
  for (const model of data.models) {
    assert.ok(model.key && !keys.has(model.key), `duplicate or missing key: ${model.key}`);
    keys.add(model.key);
    assert.ok(model.anchor && !anchors.has(model.anchor), `duplicate or missing anchor: ${model.anchor}`);
    anchors.add(model.anchor);
    assert.ok(model.name && model.provider && model.provider_name);
    assert.ok(model.context >= 16000, `${model.key} context too small: ${model.context}`);
    assert.ok(typeof model.cost.input === 'number' && model.cost.input >= 0);
    assert.ok(typeof model.cost.output === 'number' && model.cost.output >= 0);
    assert.ok(model.cost.input > 0 || model.cost.output > 0, `${model.key} must have positive pricing`);
  }
});

test('sync script filters third-party hosted models, dedupes snapshots, and detects real USD price changes', async () => {
  const sync = await loadSyncModule();
  const alibabaSpec = sync.PROVIDER_SPECS.find((p) => p.id === 'alibaba');
  const openaiSpec = sync.PROVIDER_SPECS.find((p) => p.id === 'openai');

  // Third-party model hosted under alibaba must be rejected
  assert.equal(
    sync.normalizeModelRecord(alibabaSpec, 'deepseek-v4', {
      id: 'deepseek-v4',
      name: 'DeepSeek V4',
      cost: { input: 0.3, output: 1.2 },
      limit: { context: 128000, output: 8192 },
      release_date: '2026-12-01'
    }),
    null
  );

  // First-party Qwen model is accepted with tier pricing extracted
  const qwen = sync.normalizeModelRecord(alibabaSpec, 'qwen4-max', {
    id: 'qwen4-max',
    name: 'Qwen4 Max',
    cost: { input: 1.4, output: 4.2, cache_read: 0.2, context_over_200k: { input: 2.8, output: 8.4 } },
    limit: { context: 1000000, output: 32768 },
    reasoning: true,
    tool_call: true,
    modalities: { input: ['text', 'image'], output: ['text'] },
    release_date: '2026-12-10'
  });
  assert.ok(qwen);
  assert.equal(qwen.cost.tier_threshold, 200000);
  assert.equal(qwen.cost.tier_input, 2.8);
  assert.equal(qwen.capabilities.vision, true);

  // Dated snapshot dedupes in favor of canonical alias
  const canonical = sync.normalizeModelRecord(openaiSpec, 'gpt-6-sol', {
    id: 'gpt-6-sol',
    name: 'GPT-6 Sol',
    cost: { input: 2, output: 10 },
    limit: { context: 500000, output: 64000 },
    release_date: '2026-11-20'
  });
  const dated = sync.normalizeModelRecord(openaiSpec, 'gpt-6-sol-2026-11-20', {
    id: 'gpt-6-sol-2026-11-20',
    name: 'GPT-6 Sol (2026-11-20)',
    cost: { input: 2, output: 10 },
    limit: { context: 500000, output: 64000 },
    release_date: '2026-11-20'
  });
  const deduped = sync.dedupeSnapshots([dated, canonical]);
  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].id, 'gpt-6-sol');

  // Price change diff ignores tiny noise (<1%) and records real drop
  const prevModels = [{ ...qwen, cost: { ...qwen.cost, input: 2.0, output: 6.0 } }];
  const nextModels = [{ ...qwen, cost: { ...qwen.cost, input: 1.4, output: 4.2 } }];
  const changes = sync.computePriceChanges(prevModels, nextModels, '2026-12-25', []);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].direction, 'down');
  assert.equal(changes[0].change_pct, -30);

  // Persistence gate suppresses tiny FX wobble (< 0.5%)
  const baseSnap = {
    updated_at: '2026-12-24T00:00:00.000Z',
    fx: { usd_cny: 6.6887 },
    models: nextModels,
    price_changes: []
  };
  const tinyFxSnap = {
    updated_at: '2026-12-25T00:00:00.000Z',
    fx: { usd_cny: 6.6901 },
    models: nextModels,
    price_changes: []
  };
  assert.equal(sync.shouldPersistSnapshot(baseSnap, tinyFxSnap).persist, false);

  const bigFxSnap = {
    updated_at: '2026-12-25T00:00:00.000Z',
    fx: { usd_cny: 6.75 },
    models: nextModels,
    price_changes: []
  };
  assert.equal(sync.shouldPersistSnapshot(baseSnap, bigFxSnap).persist, true);
});

test('cost engine accurately computes cache discount, no-cache fallback, and >200K tier pricing', () => {
  const modelWithTier = {
    key: 'openai/gpt-test',
    id: 'gpt-test',
    provider: 'openai',
    provider_name: 'OpenAI',
    name: 'GPT Test',
    context: 1000000,
    max_output: 128000,
    cost: {
      input: 2.0,
      output: 10.0,
      cache_read: 0.2,
      tier_threshold: 200000,
      tier_input: 4.0,
      tier_output: 15.0
    },
    capabilities: { reasoning: true, tool_call: true, vision: true }
  };

  const modelNoCache = {
    key: 'xai/grok-test',
    id: 'grok-test',
    provider: 'xai',
    provider_name: 'xAI',
    name: 'Grok Test',
    context: 500000,
    max_output: 64000,
    cost: { input: 1.0, output: 4.0, cache_read: null },
    capabilities: { reasoning: false, tool_call: true, vision: false }
  };

  // Standard workload with 50% cache hit
  const est = engine.estimateModelCost(
    modelWithTier,
    { callsPerDay: 10, inputTokens: 100000, outputTokens: 10000, cacheHitRate: 50 },
    7.0
  );
  // Fresh 50k * $2/M = $0.10, cached 50k * $0.2/M = $0.01, output 10k * $10/M = $0.10 => $0.21/call
  assert.ok(Math.abs(est.perCallUsd - 0.21) < 1e-9);
  assert.equal(est.tieredApplied, false);
  assert.equal(est.cacheSupported, true);
  assert.ok(est.cacheSavingsPct > 25);
  assert.ok(Math.abs(est.monthlyCny - (0.21 * 300 * 7.0)) < 1e-6);

  // Exceeding 200K input tokens triggers tier pricing
  const estTier = engine.estimateModelCost(
    modelWithTier,
    { callsPerDay: 1, inputTokens: 250000, outputTokens: 10000, cacheHitRate: 0 },
    7.0
  );
  assert.equal(estTier.tieredApplied, true);
  // 250k * $4/M = $1.00 + 10k * $15/M = $0.15 => $1.15/call
  assert.ok(Math.abs(estTier.perCallUsd - 1.15) < 1e-9);

  // Model without cache falls back to input rate
  const estNoCache = engine.estimateModelCost(
    modelNoCache,
    { callsPerDay: 10, inputTokens: 100000, outputTokens: 10000, cacheHitRate: 80 },
    7.0
  );
  assert.equal(estNoCache.cacheSupported, false);
  assert.equal(estNoCache.cacheSavingsPct, 0);
  // 100k * $1/M + 10k * $4/M = $0.14
  assert.ok(Math.abs(estNoCache.perCallUsd - 0.14) < 1e-9);

  // PK comparison & Markdown export
  const cmp = engine.buildComparison([modelWithTier, modelNoCache], { callsPerDay: 10, inputTokens: 100000, outputTokens: 10000, cacheHitRate: 50 }, 7.0, 'CNY');
  const cheapest = cmp.find((c) => c.isCheapest);
  assert.equal(cheapest.model.key, 'xai/grok-test');
  const pricey = cmp.find((c) => !c.isCheapest);
  assert.equal(pricey.ratioToCheapest, 1.5);

  const md = engine.exportComparisonMarkdown([modelWithTier, modelNoCache], { callsPerDay: 10, inputTokens: 100000, outputTokens: 10000, cacheHitRate: 50 }, 7.0, 'CNY');
  assert.match(md, /\| GPT Test \| OpenAI \|/);
  assert.match(md, /\| Grok Test \| xAI \|/);
  assert.match(md, /最省 \(1x\)/);
});

test('URL query state encoding and decoding round-trips cleanly', () => {
  const qs = engine.encodeStateToQuery({
    preset: 'doc-analysis',
    callsPerDay: 25,
    inputTokens: 150000,
    outputTokens: 5000,
    cacheHitRate: 60,
    currency: 'USD',
    compareKeys: ['anthropic/claude-sonnet-5-6', 'deepseek/deepseek-v4-pro']
  });
  const decoded = engine.decodeStateFromQuery('?' + qs);
  assert.equal(decoded.preset, 'doc-analysis');
  assert.equal(decoded.callsPerDay, 25);
  assert.equal(decoded.inputTokens, 150000);
  assert.equal(decoded.outputTokens, 5000);
  assert.equal(decoded.cacheHitRate, 60);
  assert.equal(decoded.currency, 'USD');
  assert.deepEqual(decoded.compareKeys, ['anthropic/claude-sonnet-5-6', 'deepseek/deepseek-v4-pro']);
});

test('catalog helpers pick 4 distinct spotlights, group by provider order, and compute cache discount', () => {
  const data = JSON.parse(fs.readFileSync(path.join(projectRoot, '_data/ai_models.json'), 'utf8'));

  const spotlights = engine.pickSpotlights(data.models, data.updated_at);
  assert.equal(spotlights.length, 4);
  assert.equal(new Set(spotlights.map((s) => s.model.key)).size, 4, 'spotlights must be 4 distinct models');

  const items = engine.filterAndSortModels(data.models, { sort: 'newest' }, engine.PRESETS[0], data.fx.usd_cny, data.updated_at);
  const groups = engine.groupModelsByProvider(items, data.providers);
  assert.equal(groups.length, data.providers.length);
  assert.deepEqual(groups.map((g) => g.provider.id), data.providers.map((p) => p.id));

  // Verify flagship-to-lightweight ordering inside a multi-model provider
  const openaiGroup = groups.find((g) => g.provider.id === 'openai');
  assert.ok(openaiGroup && openaiGroup.items.length >= 2);
  assert.ok(openaiGroup.items[0].estimate.blendedUsdPerM >= openaiGroup.items[openaiGroup.items.length - 1].estimate.blendedUsdPerM);

  assert.equal(engine.computeCacheDiscountPct({ cost: { input: 2.0, cache_read: 0.2 } }), 90);
  assert.equal(engine.computeCacheDiscountPct({ cost: { input: 2.0, cache_read: null } }), null);
});
