const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const projectRoot = path.resolve(__dirname, '..');

async function loadSyncModule() {
  return import(pathToFileURL(path.join(projectRoot, 'scripts/sync-ai-jargon.mjs')).href);
}

test('ai_jargon.yml covers 6 balanced categories with valid schema and non-empty dual explanations', async () => {
  const sync = await loadSyncModule();
  const terms = sync.parseJargonYaml(fs.readFileSync(path.join(projectRoot, '_data/ai_jargon.yml'), 'utf8'));

  assert.ok(terms.length >= 40, `expected at least 40 jargon terms, got ${terms.length}`);

  const validCategories = new Set(['agent', 'coding', 'reasoning', 'memory', 'training', 'infra']);
  const seenIds = new Set();
  const seenCategories = new Set();

  for (const item of terms) {
    assert.ok(item.id && !seenIds.has(item.id), `duplicate or missing id "${item.id}"`);
    seenIds.add(item.id);
    assert.ok(validCategories.has(item.category), `invalid category "${item.category}" for ${item.id}`);
    seenCategories.add(item.category);
    assert.ok(item.term && item.zh, `missing term/zh for ${item.id}`);
    assert.ok(item.formal && item.formal.length >= 15, `formal explanation too short for ${item.id}`);
    assert.ok(item.human && item.human.length >= 10, `human translation too short for ${item.id}`);
    assert.ok(item.scene && item.scene.length >= 8, `scene too short for ${item.id}`);
    assert.ok(item.hype_level >= 1 && item.hype_level <= 5, `hype_level out of bounds for ${item.id}`);
    assert.ok(Array.isArray(item.aliases) && item.aliases.length >= 1, `missing aliases for ${item.id}`);
  }

  assert.equal(seenCategories.size, 6, 'all 6 categories must be represented');
});

test('ai_jargon_radar.json satisfies schema, covers every curated term, and enforces bounded storage', async () => {
  const sync = await loadSyncModule();
  const terms = sync.parseJargonYaml(fs.readFileSync(path.join(projectRoot, '_data/ai_jargon.yml'), 'utf8'));
  const radar = JSON.parse(fs.readFileSync(path.join(projectRoot, '_data/ai_jargon_radar.json'), 'utf8'));

  assert.equal(radar.schema_version, 1);
  assert.ok(radar.updated_at && !Number.isNaN(Date.parse(radar.updated_at)));
  assert.match(radar.week_id, /^\d{4}-W\d{2}$/);
  assert.equal(radar.summary.total_terms, terms.length);
  assert.ok(radar.summary.succeeded_sources >= 1);
  assert.ok(radar.emerging.length <= sync.MAX_EMERGING_TERMS);

  const validTrends = new Set(['new', 'surging', 'rising', 'steady', 'cooling']);

  for (const term of terms) {
    const meta = radar.terms[term.id];
    assert.ok(meta, `missing radar stats for term "${term.id}"`);
    assert.equal(typeof meta.mentions_7d, 'number');
    assert.ok(meta.mentions_7d >= 0);
    assert.ok(validTrends.has(meta.trend_status), `invalid trend "${meta.trend_status}"`);
    const historyKeys = Object.keys(meta.weekly_history || {});
    assert.ok(historyKeys.length >= 1 && historyKeys.length <= sync.MAX_WEEKLY_HISTORY, `history window out of bounds for ${term.id}`);
    assert.ok(Array.isArray(meta.evidence) && meta.evidence.length <= sync.MAX_EVIDENCE_PER_TERM);
  }
});

test('term matcher respects word boundaries and case-sensitive acronyms', async () => {
  const sync = await loadSyncModule();
  const compiled = sync.compileTermMatchers([
    {
      id: 'rag',
      term: 'RAG (Retrieval-Augmented Generation)',
      aliases: ['RAG', 'Retrieval-Augmented Generation'],
      case_sensitive_aliases: ['RAG']
    },
    {
      id: 'moe',
      term: 'MoE (Mixture of Experts)',
      aliases: ['MoE', 'Mixture of Experts'],
      case_sensitive_aliases: ['MoE']
    },
    {
      id: 'mcp',
      term: 'MCP (Model Context Protocol)',
      aliases: ['MCP', 'Model Context Protocol', 'mcp-server'],
      case_sensitive_aliases: ['MCP']
    }
  ]);

  const docs = [
    { source: 'hn', title: 'Drag and drop UI builder', text: 'A ragdoll physics engine by moe', url: 'https://example.com/1', score: 50 },
    { source: 'github', title: 'awesome-mcp-server', text: 'Model Context Protocol bridge with RAG pipeline', url: 'https://example.com/2', score: 200 },
    { source: 'hf', title: 'Sparse MoE Scaling Laws', text: 'Mixture of Experts for reasoning', url: 'https://example.com/3', score: 90 }
  ];

  const stats = sync.matchTermMentions(docs, compiled);
  assert.equal(stats.rag.mentions_7d, 1, 'should match uppercase RAG without matching drag/ragdoll');
  assert.equal(stats.moe.mentions_7d, 1, 'should match MoE without matching lowercase moe');
  assert.equal(stats.mcp.mentions_7d, 1, 'should match mcp-server / Model Context Protocol');
});

test('mergeWeeklyWindow caps history to 12 weeks and classifies trends accurately', async () => {
  const sync = await loadSyncModule();

  // Week 1 cold start
  const w1 = sync.mergeWeeklyWindow({}, '2026-W52', 8);
  assert.equal(w1.delta_wow, null);
  assert.equal(w1.trend_status, 'new');
  assert.deepEqual(w1.weekly_history, { '2026-W52': 8 });

  // Surging week (+100% and >= 3 mentions)
  const surging = sync.mergeWeeklyWindow({ '2026-W51': 4 }, '2026-W52', 9);
  assert.equal(surging.delta_wow, 5);
  assert.equal(surging.delta_pct, 125);
  assert.equal(surging.trend_status, 'surging');

  // Cooling week
  const cooling = sync.mergeWeeklyWindow({ '2026-W51': 12 }, '2026-W52', 7);
  assert.equal(cooling.delta_wow, -5);
  assert.equal(cooling.trend_status, 'cooling');

  // 14-week input gets pruned strictly to 12 most recent weeks
  const oldHistory = {};
  for (let w = 1; w <= 13; w += 1) {
    oldHistory[`2026-W${String(w).padStart(2, '0')}`] = w;
  }
  const pruned = sync.mergeWeeklyWindow(oldHistory, '2026-W14', 14);
  const keys = Object.keys(pruned.weekly_history);
  assert.equal(keys.length, 12);
  assert.equal(keys[0], '2026-W03');
  assert.equal(keys[11], '2026-W14');
});

test('extractEmergingPhrases filters stop words, excludes curated terms, and deduplicates overlaps', async () => {
  const sync = await loadSyncModule();
  const compiled = sync.compileTermMatchers([
    { id: 'world-model', term: 'World Model', aliases: ['world model', 'world models'], case_sensitive_aliases: [] }
  ]);

  const docs = [
    { source: 'github', title: 'Agent Sandboxes for safe execution', text: 'isolated agent sandboxes with GPU acceleration', url: 'https://example.com/a' },
    { source: 'hn', title: 'Why Agent Sandboxes matter in 2026', text: 'running agent sandboxes locally', url: 'https://example.com/b' },
    { source: 'hf', title: 'World Model Scaling with Vision-Language Models', text: 'vision-language models benchmark', url: 'https://example.com/c' },
    { source: 'hf', title: 'Fast Vision-Language Models on Edge', text: 'vision-language quantization', url: 'https://example.com/d' }
  ];

  const emerging = sync.extractEmergingPhrases(docs, compiled, 10);
  const phrases = emerging.map((e) => e.phrase.toLowerCase());

  assert.ok(phrases.some((p) => p.includes('agent sandboxes')), 'should surface cross-source emerging phrase');
  assert.ok(!phrases.includes('gpu'), 'should ignore generic hardware stopword GPU');
  assert.ok(!phrases.some((p) => p.includes('world model')), 'should exclude already curated terms');

  // Substring dedup: should not contain both "vision-language" and "vision-language models"
  const vlMatches = phrases.filter((p) => p.includes('vision-language'));
  assert.ok(vlMatches.length <= 1, `expected deduplicated vision-language entry, got: ${vlMatches.join(', ')}`);
});

test('jargon route, AI subnav, footer, homepage link, search index, and workflow are wired', () => {
  const page = fs.readFileSync(path.join(projectRoot, 'models/jargon.html'), 'utf8');
  const subnav = fs.readFileSync(path.join(projectRoot, '_includes/ai-subnav.html'), 'utf8');
  const footer = fs.readFileSync(path.join(projectRoot, '_includes/footer.html'), 'utf8');
  const home = fs.readFileSync(path.join(projectRoot, 'index.html'), 'utf8');
  const search = fs.readFileSync(path.join(projectRoot, 'search.json'), 'utf8');
  const styles = fs.readFileSync(path.join(projectRoot, 'style.scss'), 'utf8');
  const workflow = fs.readFileSync(path.join(projectRoot, '.github/workflows/sync-ai-jargon.yml'), 'utf8');

  assert.ok(page.includes('permalink: /models/jargon/'));
  assert.ok(page.includes('ai-subnav.html active="jargon"'));
  assert.ok(page.includes('assets/js/ai-jargon.js'));

  assert.ok(subnav.includes('/models/jargon/'));
  assert.ok(footer.includes('/models/jargon/'));
  assert.ok(home.includes('/models/jargon/'));
  assert.ok(search.includes('for item in site.data.ai_jargon'));
  assert.ok(styles.includes('@use "ai-jargon";'));

  assert.ok(workflow.includes("cron: '0 1 * * 1'"));
  assert.ok(workflow.includes('scripts/sync-ai-jargon.mjs'));
  assert.ok(!/secrets\.(?!GITHUB_TOKEN\b)/.test(workflow), 'workflow must not require any custom secrets');
});
