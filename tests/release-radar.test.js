const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readNavigation } = require('./navigation');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const releaseRadarClient = require(path.join(ROOT, 'assets', 'js', 'release-radar.js'));

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

async function loadSyncModule() {
  return import(pathToFileURL(path.join(ROOT, 'scripts', 'sync-release-radar.mjs')).href);
}

test('release_radar.json snapshot matches schema and covers every tool in release_tools.yml', async () => {
  const sync = await loadSyncModule();
  const categories = sync.parseCategoriesYaml(readFile('_data/release_categories.yml'));
  const configs = sync.parseToolsYaml(readFile('_data/release_tools.yml'));
  const snapshot = JSON.parse(readFile('_data/release_radar.json'));

  assert.equal(snapshot.schema_version, 1);
  assert.ok(snapshot.updated_at && !Number.isNaN(Date.parse(snapshot.updated_at)));
  assert.match(snapshot.as_of, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(snapshot.categories.length, categories.length);
  assert.equal(snapshot.summary.total_tools, configs.length);
  assert.equal(snapshot.summary.tracked_tools, configs.length);
  assert.ok(snapshot.tools.length === configs.length);

  const validCategories = new Set(categories.map((c) => c.id));
  const validBumps = new Set(['major', 'minor', 'patch', 'other']);
  const validFreshness = new Set(['hot', 'recent', 'month', 'quiet']);
  const validKinds = new Set(['breaking', 'feat', 'perf', 'fix', 'other']);

  const ids = new Set();
  const byId = new Map();
  for (const tool of snapshot.tools) {
    assert.ok(tool.id && tool.name, `missing id/name on tool`);
    assert.ok(!ids.has(tool.id), `duplicate tool id "${tool.id}"`);
    ids.add(tool.id);
    byId.set(tool.id, tool);

    assert.ok(validCategories.has(tool.category), `invalid category "${tool.category}" on ${tool.id}`);
    assert.ok(tool.latest_version && tool.display_version, `missing version on ${tool.id}`);
    assert.ok(validBumps.has(tool.bump_type), `invalid bump_type "${tool.bump_type}" on ${tool.id}`);
    assert.ok(validFreshness.has(tool.freshness), `invalid freshness "${tool.freshness}" on ${tool.id}`);
    assert.equal(typeof tool.has_breaking, 'boolean');
    assert.match(tool.release_url, /^https?:\/\//i, `unsafe release_url on ${tool.id}`);
    assert.ok(Array.isArray(tool.highlights), `highlights must be array on ${tool.id}`);
    assert.ok(Array.isArray(tool.recent_releases) && tool.recent_releases.length >= 1, `recent_releases missing on ${tool.id}`);

    for (const h of tool.highlights) {
      assert.ok(validKinds.has(h.kind), `invalid highlight kind "${h.kind}" on ${tool.id}`);
      assert.ok(h.text && h.text.length >= 6, `highlight text too short on ${tool.id}`);
    }
  }

  for (const cfg of configs) {
    assert.ok(byId.has(cfg.id), `snapshot missing configured tool "${cfg.id}"`);
  }

  assert.ok(ids.has(snapshot.summary.latest_tool_id), 'summary.latest_tool_id must exist in tools');
});

test('sync script parses YAML lists, tag patterns, semver bumps, and prerelease filtering accurately', async () => {
  const sync = await loadSyncModule();

  const parsed = sync.parseToolsYaml(`
- id: sample-cli
  name: Sample CLI
  category: ai
  repo: acme/sample
  tag_pattern: "^rust-v\\\\d+\\\\.\\\\d+\\\\.\\\\d+$"
  upgrade_cmd: "npm i -g sample"
  featured: true
  summary: Sample summary
  tags:
    - Agent
    - CLI
`);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].tag_pattern, '^rust-v\\d+\\.\\d+\\.\\d+$');
  assert.equal(parsed[0].featured, true);
  assert.deepEqual(parsed[0].tags, ['Agent', 'CLI']);

  // Semver bump detection across diverse tag formats + maintenance branch invariants
  assert.equal(sync.detectVersionBump('v2.0.0', 'v1.9.4'), 'major');
  assert.equal(sync.detectVersionBump('rust-v0.180.0', 'rust-v0.179.2'), 'minor');
  assert.equal(sync.detectVersionBump('rust-v0.180.0', null), 'minor');
  assert.equal(sync.detectVersionBump('swift-6.4.4-RELEASE', 'swift-6.4.3-RELEASE'), 'patch');
  assert.equal(sync.detectVersionBump('ai@7.1.21', 'ai@6.0.354'), 'patch');
  assert.equal(sync.detectVersionBump('go1.27.5', 'go1.26.12'), 'patch');
  assert.equal(sync.detectVersionBump('27.3', '27.2'), 'minor');

  // Quoted YAML booleans/nulls remain strings
  const quoted = sync.parseSimpleYamlList('- id: q1\n  label: "true"\n  note: \'null\'\n  tags:\n  - a\n  - b # inline comment');
  assert.equal(quoted[0].label, 'true');
  assert.equal(quoted[0].note, 'null');
  assert.deepEqual(quoted[0].tags, ['a', 'b']);

  // Prerelease filtering catches hidden Node.js alpha tags, requires strictly >0 semver, and truncates long tags
  const releases = [
    { tag_name: 'v27.0.0-alpha.0.5.0', prerelease: false, draft: false, published_at: '2026-12-26T00:00:00Z' },
    { tag_name: 'ai@6.0.354', prerelease: false, draft: false, published_at: '2026-12-27T02:00:00Z' },
    { tag_name: 'ai@7.1.21', prerelease: false, draft: false, published_at: '2026-12-27T01:00:00Z' },
    { tag_name: '@ai-sdk/openai@3.0.1', prerelease: false, draft: false, published_at: '2026-12-27T03:00:00Z' },
    { tag_name: 'ai@7.1.20', prerelease: false, draft: false, published_at: '2026-12-25T01:00:00Z' },
    { tag_name: 'ai@7.1.21-rc.1', prerelease: true, draft: false, published_at: '2026-12-27T04:00:00Z' },
    { tag_name: 'ai@7.2.0-canary.1', prerelease: true, draft: false, published_at: '2026-12-27T03:30:00Z' }
  ];

  const selected = sync.selectStableReleases(releases, '^ai@\\d+\\.\\d+\\.\\d+$');
  assert.equal(selected.stable[0].tag_name, 'ai@7.1.21');
  assert.equal(selected.stable[1].tag_name, 'ai@7.1.20');
  assert.equal(selected.latestPrerelease.tag_name, 'ai@7.2.0-canary.1');
  assert.equal(sync.normalizePrereleaseVersion('ai@7.2.0-canary.1'), 'v7.2.0-canary.1');
  assert.ok(sync.normalizePrereleaseVersion('v0.76.0-nightly.20261218.gd2cc59adf').length <= 24);
  assert.equal(sync.isPrereleaseTag('v27.0.0-alpha.0.5.0'), true);
  assert.equal(sync.isPrereleaseTag('v26.15.1'), false);
});

test('extractReleaseHighlights strips boilerplate, classifies sections, and avoids false-positive breaking tags', async () => {
  const sync = await loadSyncModule();

  const body = `
<!-- Release notes generated automatically -->
## What's Changed

### Breaking Changes
- Deprecations:
  - \`LLM(chat_template=...)\` is deprecated in favor of \`ChatTemplateConfig\` by @alice in https://github.com/org/repo/pull/999

### New Features
- Add \`--effort\` flag for local runs ([#123](https://github.com/org/repo/pull/123))
- chore(deps): bump foo from 1.0 to 2.0
- @ai-sdk/gateway@4.0.181

### Bug Fixes
- search: stop breaking untrusted fuzzy matching by @bob in https://github.com/org/repo/pull/456
- [\`e849f9ed85\`] - fix memory leak in stream parser

## New Contributors
- @charlie made their first contribution in https://github.com/org/repo/pull/777

**Full Changelog**: https://github.com/org/repo/compare/v1.0.0...v1.1.0
`;

  const parsed = sync.extractReleaseHighlights(body);
  assert.equal(parsed.has_breaking, true);
  assert.equal(parsed.highlights[0].kind, 'breaking');
  assert.match(parsed.highlights[0].text, /ChatTemplateConfig.*#999/);
  assert.ok(!parsed.highlights.some((h) => /chore\(deps\)/i.test(h.text)), 'deps noise should be filtered');
  assert.ok(!parsed.highlights.some((h) => /@ai-sdk\/gateway@/i.test(h.text)), 'changesets package bump noise should be filtered');
  assert.ok(!parsed.highlights.some((h) => /first contribution/i.test(h.text)), 'New Contributors should be skipped');
  assert.ok(!parsed.highlights.some((h) => /\(\(#/.test(h.text)), 'nested markdown link parentheses bug must not occur');

  const fixBullet = parsed.highlights.find((h) => /stop breaking untrusted/i.test(h.text));
  assert.ok(fixBullet, 'fix bullet should be preserved');
  assert.equal(fixBullet.kind, 'fix', '"stop breaking" under Bug Fixes should not be misclassified as breaking');
});

test('translateHighlightsInPlace reuses cached translations and falls back cleanly on batch errors', async () => {
  const sync = await loadSyncModule();

  const prevSnapshot = {
    tools: [
      {
        id: 't1',
        highlights: [{ kind: 'feat', text: 'Cached feature bullet', text_zh: '已缓存的特性条目' }]
      }
    ]
  };
  const tools = [
    {
      id: 't1',
      highlights: [
        { kind: 'feat', text: 'Cached feature bullet', text_zh: null },
        { kind: 'fix', text: 'Brand new fix bullet', text_zh: null }
      ]
    }
  ];

  let batchCalls = 0;
  const stats = await sync.translateHighlightsInPlace(tools, {
    prevSnapshot,
    translateBatchImpl: async (batch) => {
      batchCalls += 1;
      assert.deepEqual(batch, ['Brand new fix bullet']);
      return ['全新的修复条目'];
    }
  });

  assert.equal(batchCalls, 1);
  assert.equal(stats.translated, 1);
  assert.equal(tools[0].highlights[0].text_zh, '已缓存的特性条目');
  assert.equal(tools[0].highlights[1].text_zh, '全新的修复条目');

  // Idempotent volatile stripping
  const s1 = { schema_version: 1, updated_at: '2026-12-26T00:00:00Z', as_of: '2026-12-26', summary: { total_tools: 1 }, categories: [], tools };
  const s2 = { schema_version: 1, updated_at: '2026-12-27T00:00:00Z', as_of: '2026-12-27', summary: { total_tools: 1 }, categories: [], tools };
  assert.deepEqual(sync.stripVolatileFields(s1), sync.stripVolatileFields(s2));
});

test('release-radar client module filters, tracks unread versions, escapes URLs/HTML, and builds Markdown brief', () => {
  const nowMs = Date.parse('2026-12-27T12:00:00Z');
  const sampleTools = [
    {
      id: 'claude-code',
      name: 'Claude Code',
      category: 'ai',
      category_name: 'AI 编码与 Agent',
      repo: 'anthropics/claude-code',
      display_version: 'v2.1.358',
      latest_version: 'v2.1.358',
      bump_type: 'patch',
      has_breaking: false,
      stars: 25000,
      published_at: '2026-12-25T10:00:00Z',
      release_url: 'https://github.com/anthropics/claude-code/releases/tag/v2.1.358',
      upgrade_cmd: 'npm i -g @anthropic-ai/claude-code',
      highlights: [{ kind: 'feat', text: 'Improved `rm` check', text_zh: '改进了 `rm` 检查' }],
      tags: ['Agent']
    },
    {
      id: 'vllm',
      name: 'vLLM',
      category: 'ai',
      category_name: 'AI 编码与 Agent',
      repo: 'vllm-project/vllm',
      display_version: 'v0.36.0',
      latest_version: 'v0.36.0',
      bump_type: 'minor',
      has_breaking: true,
      stars: 50000,
      published_at: '2026-12-10T10:00:00Z',
      release_url: 'https://github.com/vllm-project/vllm/releases/tag/v0.36.0',
      upgrade_cmd: 'uv pip install -U vllm',
      highlights: [{ kind: 'breaking', text: 'Deprecated `LLM(chat_template)`', text_zh: '弃用 `LLM(chat_template)`' }],
      tags: ['Inference']
    }
  ];

  // Window + unread filtering
  const seenMap = { 'claude-code': 'v2.1.358' };
  const unread = releaseRadarClient.filterAndSortTools(
    sampleTools,
    { category: 'all', window: 'all', sort: 'recent', onlyUnread: true },
    { nowMs, seenMap }
  );
  assert.deepEqual(unread.map((t) => t.id), ['vllm']);

  const win7 = releaseRadarClient.filterAndSortTools(
    sampleTools,
    { category: 'all', window: '7', sort: 'recent' },
    { nowMs }
  );
  assert.deepEqual(win7.map((t) => t.id), ['claude-code']);

  const brk = releaseRadarClient.filterAndSortTools(
    sampleTools,
    { category: 'all', window: 'all', sort: 'bump', onlyBreaking: true },
    { nowMs }
  );
  assert.deepEqual(brk.map((t) => t.id), ['vllm']);

  // XSS-safe inline code formatting & URL/attribute sanitizer
  assert.equal(
    releaseRadarClient.formatInlineCode('Run `<script>` safely'),
    'Run <code class="rr-inline-code">&lt;script&gt;</code> safely'
  );
  assert.equal(releaseRadarClient.sanitizeUrl('javascript:alert(1)'), '#');
  assert.ok(!releaseRadarClient.safeHref('https://example.com/" onclick="alert(1)&a=1').includes('"'));
  assert.ok(releaseRadarClient.safeHref('https://example.com/?a=1&b=2').includes('&amp;'));

  // Markdown brief generation (no stray spaces inside backticks)
  const brief = releaseRadarClient.buildMarkdownBrief(sampleTools, { as_of: '2026-12-27', window: '7' });
  assert.match(brief, /核心工具链 Release Radar 速报/);
  assert.match(brief, /Claude Code/);
  assert.match(brief, /⚠️ Breaking/);
  assert.match(brief, /升级：`npm i -g @anthropic-ai\/claude-code`/);
});

test('Release Radar page, styles, navigation, search index, about page, and workflow are wired cleanly', () => {
  const page = readFile('releases/index.html');
  assert.match(page, /permalink:\s*\/releases\//);
  assert.match(page, /data-release-radar/);
  assert.match(page, /id="rr-data"[^>]*>\{\{ site\.data\.release_radar \| jsonify \| replace: '<\/', '<\\\/' \| replace: '<!--', '\\u003c!--' \}\}/);
  assert.match(page, /assets\/js\/release-radar\.js\?v=/);

  const style = readFile('style.scss');
  assert.match(style, /@use "release-radar";/);

  assert.ok(readNavigation().some(item => item.name === '工具动态' && item.url === '/releases/'));
  assert.match(page, /data-rr-flagship/);
  assert.match(page, /data-rr-trending/);
  assert.doesNotMatch(page, /data-rr-watch-toggle/);
  assert.doesNotMatch(page, /data-rr-view=/);

  const footer = readFile('_includes/footer.html');
  assert.match(footer, /\/releases\/">工具动态</);

  const search = readFile('search.json');
  assert.match(search, /site\.data\.release_radar\.tools/);
  assert.match(search, /assign rr_tags = rr_tool\.tags \| join: " "/);
  assert.match(search, /"source": "工具动态"/);

  const about = readFile('about.md');
  assert.match(about, /href="\/releases\/"/);

  const workflow = readFile('.github/workflows/sync-release-radar.yml');
  assert.match(workflow, /scripts\/sync-release-radar\.mjs/);
  assert.match(workflow, /_data\/release_radar\.json/);
  assert.match(workflow, /timeout-minutes:\s*10/);
  assert.match(workflow, /node --test tests\/\*\.test\.js/);
});

test('web changelog parsers extract Antigravity, Claude Desktop, and Codex Desktop App releases cleanly', async () => {
  const sync = await loadSyncModule();

  const agEntries = sync.parseAntigravityAppHtml(`
    <article id="rel-hub-2.43.1" data-release-time="1798070400000">
      <h2>v2.43.1 Latest December 24, 2026</h2>
      <p>Restores the Language setting in Appearance for returning signed-in users.</p>
    </article>
  `);
  assert.equal(agEntries.length, 1);
  assert.equal(agEntries[0].version, 'v2.43.1');
  assert.match(agEntries[0].body, /Restores the Language setting/);
  assert.doesNotMatch(agEntries[0].body, /v2\.43\.1 Latest/);

  const claudeEntries = sync.parseClaudeDesktopHtml(`
    <h2 id="v19-56994-1">v19.56994.1</h2>
    <p>2026-12-22</p>
    <p>Bundled Claude Code version: 2.1.355.</p>
    <li>Fixed a message getting lost when a task could not start.</li>
  `);
  assert.equal(claudeEntries.length, 1);
  assert.equal(claudeEntries[0].version, 'v19.56994.1');
  assert.equal(claudeEntries[0].published_at, '2026-12-22T00:00:00Z');

  const codexEntries = sync.parseCodexAppHtml(`
    <div data-codex-topics="codex-app" aria-hidden="false">
      <time>2026-12-10</time>
      <h3>Codex app 26.1209</h3>
      <li>Choose Collapse all projects from the Projects menu in the sidebar.</li>
    </div>
  `);
  assert.equal(codexEntries.length, 1);
  assert.equal(codexEntries[0].version, 'v26.1209');
  assert.equal(codexEntries[0].published_at, '2026-12-10T00:00:00Z');
  assert.doesNotMatch(codexEntries[0].body, /data-codex-topics=/);
});

test('filterTrendingRepos excludes tracked repos, forks, low-star items, and spam/awesome lists', async () => {
  const sync = await loadSyncModule();
  const sample = [
    { full_name: 'openai/codex', name: 'codex', description: 'Already tracked coding agent', stargazers_count: 50000, html_url: 'https://github.com/openai/codex' },
    { full_name: 'spam/awesome-ai-agents', name: 'awesome-ai-agents', description: 'A curated list of AI agents', stargazers_count: 9000, html_url: 'https://github.com/spam/awesome-ai-agents' },
    { full_name: 'spam/free-model-proxy', name: 'free-model-proxy', description: '免费使用不限量免费模型接口', stargazers_count: 80000, html_url: 'https://github.com/spam/free-model-proxy' },
    { full_name: 'cool/openfilm', name: 'openfilm', description: 'The open source AI video agent for coding workflows', stargazers_count: 11700, language: 'TypeScript', created_at: '2026-10-12T00:00:00Z', pushed_at: '2026-12-28T00:00:00Z', html_url: 'https://github.com/cool/openfilm' },
    { full_name: 'tiny/demo', name: 'demo', description: 'Small demo repo under star threshold', stargazers_count: 120, html_url: 'https://github.com/tiny/demo' }
  ];
  const filtered = sync.filterTrendingRepos(sample, new Set(['openai/codex']), 6);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].repo, 'cool/openfilm');
  assert.equal(filtered[0].stars, 11700);
  assert.equal(filtered[0].created_at, '2026-10-12');
});

test('syncReleaseRadar offline mode preserves trending_repos and is idempotent', async () => {
  const sync = await loadSyncModule();
  const snapshot = JSON.parse(readFile('_data/release_radar.json'));
  const res = await sync.syncReleaseRadar({ offline: true, now: snapshot.updated_at });
  assert.equal(res.changed, false);
  assert.equal(res.fallbackCount, 0);
  assert.ok(Array.isArray(res.snapshot.trending_repos) && res.snapshot.trending_repos.length > 0);
});
