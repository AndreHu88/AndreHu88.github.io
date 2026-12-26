const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const indieRadar = require(path.join(ROOT, 'assets', 'js', 'indie-radar.js'));

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

async function loadSyncModule() {
  return import(pathToFileURL(path.join(ROOT, 'scripts', 'sync-indie-radar.mjs')).href);
}

test('indie_radar.json snapshot matches schema, unique HN self-posts, categories, spotlights, and plain copy', () => {
  const snapshot = JSON.parse(readFile('_data/indie_radar.json'));
  assert.equal(snapshot.schema_version, 1);
  assert.match(snapshot.as_of, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(snapshot.summary && snapshot.summary.wild_count >= 10);
  assert.ok(snapshot.summary.ai_ratio_pct >= 0 && snapshot.summary.ai_ratio_pct <= 100);

  assert.equal(snapshot.categories.length, 7);
  assert.ok(snapshot.spotlights && snapshot.spotlights.top_rocket);
  assert.ok(snapshot.spotlights.top_debate);
  assert.ok(snapshot.spotlights.top_weird);

  const ids = new Set(snapshot.items.map((x) => x.id));
  assert.equal(ids.size, snapshot.items.length, 'item ids must be unique');
  assert.ok(!ids.has('url-news-ycombinator-com-item'), 'Show HN self-posts must not collapse to a single key');
  assert.ok(ids.has(snapshot.spotlights.top_rocket));
  assert.ok(ids.has(snapshot.spotlights.top_debate));
  assert.ok(ids.has(snapshot.spotlights.top_weird));

  snapshot.items.forEach((item) => {
    assert.ok(item.id && item.name && item.url, `missing core field on ${item.id}`);
    assert.match(item.url, /^https?:\/\//i, `unsafe url on ${item.id}: ${item.url}`);
    assert.ok(item.indie_score >= 18 && item.indie_score <= 99, `score out of range on ${item.id}`);
    assert.ok(item.zh_digest && item.zh_digest.length >= 6, `missing zh_digest on ${item.id}`);
    assert.ok(Array.isArray(item.sources) && item.sources.length >= 1);
    assert.ok(Array.isArray(item.badges));
  });
});

test('sync script normalizes HN self-posts and query URLs without collapsing, validates URLs and code points', async () => {
  const sync = await loadSyncModule();

  // Distinct Show HN self-posts must get distinct hn:<id> keys
  assert.equal(
    sync.normalizeCanonicalKey({ url: 'https://news.ycombinator.com/item?id=10001', hn_id: '10001' }),
    'hn:10001'
  );
  assert.equal(
    sync.normalizeCanonicalKey({ url: 'https://news.ycombinator.com/item?id=10002', hn_id: '10002' }),
    'hn:10002'
  );

  // Non-tracking query parameters are preserved; tracking parameters are stripped
  assert.equal(
    sync.normalizeCanonicalKey({ url: 'https://www.youtube.com/watch?v=abc123&utm_source=hn&ref=frontpage' }),
    'url:youtube.com/watch?v=abc123'
  );
  assert.notEqual(
    sync.normalizeCanonicalKey({ url: 'https://www.youtube.com/watch?v=abc123' }),
    sync.normalizeCanonicalKey({ url: 'https://www.youtube.com/watch?v=xyz999' })
  );

  // URL sanitization blocks javascript: and non-host garbage
  assert.equal(sync.sanitizeHttpUrl('javascript:alert(1)', { allowBareDomain: true }), null);
  assert.equal(sync.sanitizeHttpUrl('N/A', { allowBareDomain: true }), null);
  assert.equal(sync.sanitizeHttpUrl('freefall.run', { allowBareDomain: true }), 'https://freefall.run/');

  // Out-of-range and surrogate numeric HTML entities never throw RangeError
  assert.equal(sync.decodeHtmlEntities('A&#99999999;B&#xD800;C&#x27;D'), "ABC'D");
});

test('sync script parses titles, fixes AI/alt regexes, filters bigtech/noise, and prevents 60-char id collisions', async () => {
  const sync = await loadSyncModule();
  const now = new Date('2026-12-26T12:00:00Z');

  assert.deepEqual(
    sync.cleanTitleAndSplit('Show HN: Rejigged - New Designs from Technic sets you already own'),
    { name: 'Rejigged', tagline: 'New Designs from Technic sets you already own' }
  );

  // Dotted product names preserved, sentence boundary stopped, negated phrases excluded
  assert.equal(sync.extractAlternativeTarget('Open-source alternative to Next.js for static sites'), 'Next.js');
  assert.equal(sync.extractAlternativeTarget('Native Rust alternative to Draw.io. Fast and offline.'), 'Draw.io');
  assert.equal(sync.extractAlternativeTarget('This is not a replacement for an IDE'), null);

  // AI classifier matches fine-tuning while avoiding false positives on mouse cursor / LoRa hardware
  const ftItem = sync.classifyIndieItem(
    { primary_source: 'github', sources: ['github'], name: 'tiny-ft', tagline: 'Fast local fine-tuning for 7B models', created_at: '2026-12-24T00:00:00Z' },
    now
  );
  assert.equal(ftItem.is_ai, true);

  const loraHardware = sync.classifyIndieItem(
    { primary_source: 'hn', sources: ['hn'], name: 'MeshRadio', tagline: 'ESP32 hardware messenger with smooth cursor navigation', created_at: '2026-12-24T00:00:00Z' },
    now
  );
  assert.equal(loraHardware.is_ai, false);
  assert.equal(loraHardware.category, 'hardware');

  // Noise & bigtech ecosystem filtering
  assert.equal(
    sync.detectBigTechOrNoise({
      name: 'codex-jailbreak',
      tagline: 'Jailbreak prompts collection for coding tools',
      primary_source: 'github',
      github_repo: 'someone/codex-jailbreak'
    }).is_noise,
    true
  );
  assert.equal(
    sync.detectBigTechOrNoise({
      name: 'spannercg',
      tagline: 'Spanner tooling',
      primary_source: 'github',
      github_repo: 'cloudspannerecosystem/spannercg',
      owner_type: 'Organization'
    }).is_bigtech,
    true
  );
  assert.equal(
    sync.detectBigTechOrNoise({
      name: 'Google Flow Agent',
      tagline: 'Make a 60-second video in one chat',
      primary_source: 'ph'
    }).is_bigtech,
    true
  );
  assert.equal(
    sync.detectBigTechOrNoise({
      name: 'Second Brain for AI',
      tagline: 'One open-source memory for Claude, ChatGPT and Cursor',
      primary_source: 'ph'
    }).is_bigtech,
    false
  );

  // Cross-source merge + long-prefix ID collision safety
  const longPrefix = 'https://very-long-domain-example.com/projects/extremely-long-shared-prefix-segment/';
  const merged = sync.mergeAndDedupeItems(
    [
      {
        primary_source: 'hn',
        sources: ['hn'],
        name: 'NoModem',
        tagline: 'LTE on a $5 ESP32-S3 without SIM card',
        url: 'https://github.com/jonathanmuller/NoModem',
        hn_id: '999001',
        hn_url: 'https://news.ycombinator.com/item?id=999001',
        hn_points: 180,
        hn_comments: 120,
        github_repo: 'jonathanmuller/nomodem',
        github_url: 'https://github.com/jonathanmuller/NoModem',
        github_stars: 0,
        maker_story: 'I built this over three weekends because I wondered if ESP32 radio could speak LTE.',
        author: 'jmuller',
        created_at: '2026-12-25T10:00:00Z',
        is_bigtech: false
      },
      {
        primary_source: 'github',
        sources: ['github'],
        name: 'NoModem',
        tagline: 'LTE on a $5 ESP32-S3: no modem chip, no SIM card.',
        url: 'https://github.com/jonathanmuller/NoModem',
        github_repo: 'jonathanmuller/NoModem',
        github_url: 'https://github.com/jonathanmuller/NoModem',
        github_stars: 4200,
        language: 'C',
        owner_type: 'User',
        created_at: '2026-12-20T10:00:00Z',
        is_bigtech: false
      },
      {
        primary_source: 'hn',
        sources: ['hn'],
        name: 'Long Project One',
        tagline: 'First long path project',
        url: `${longPrefix}alpha`,
        hn_id: '999002',
        hn_points: 40,
        hn_comments: 5,
        created_at: '2026-12-25T00:00:00Z',
        is_bigtech: false
      },
      {
        primary_source: 'hn',
        sources: ['hn'],
        name: 'Long Project Two',
        tagline: 'Second long path project',
        url: `${longPrefix}beta`,
        hn_id: '999003',
        hn_points: 42,
        hn_comments: 5,
        created_at: '2026-12-25T00:00:00Z',
        is_bigtech: false
      }
    ],
    now
  );

  assert.equal(merged.length, 3);
  assert.equal(new Set(merged.map((m) => m.id)).size, 3, 'truncated ids must remain unique');
  const nomodem = merged.find((m) => m.name === 'NoModem');
  assert.deepEqual(nomodem.sources.sort(), ['github', 'hn']);
  assert.equal(nomodem.created_at, '2026-12-20T10:00:00.000Z', 'must keep earlier valid timestamp');
  assert.ok(nomodem.badges.some((b) => b.id === 'dual_verified'));
  assert.ok(nomodem.badges.some((b) => b.id === 'hot_debate'));
  assert.ok(nomodem.badges.some((b) => b.id === 'wild_craft'));

  const phXml = `<?xml version="1.0" encoding="UTF-8"?>
    <feed xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <published>2026-12-25T08:00:00Z</published>
        <link rel="alternate" type="text/html" href="https://www.producthunt.com/products/tiny-synth"/>
        <title>Tiny Synth &amp; Looper</title>
        <author><name>Jane Indie</name></author>
        <content type="html">&lt;p&gt;Pocket browser synthesizer for chiptune&lt;/p&gt;</content>
      </entry>
    </feed>`;
  const phItems = sync.parseProductHuntAtom(phXml, now);
  assert.equal(phItems.length, 1);
  assert.equal(phItems[0].name, 'Tiny Synth & Looper');
  assert.equal(phItems[0].tagline, 'Pocket browser synthesizer for chiptune');
});

test('syncIndieRadar retains previous source items on partial outage and blocks degraded snapshot overwrite', async () => {
  const sync = await loadSyncModule();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'indie-radar-test-'));
  const outPath = path.join(tmpDir, 'indie_radar.json');
  const now = new Date('2026-12-26T12:00:00Z');

  try {
    const seededItems = Array.from({ length: 12 }, (_, idx) => ({
      id: `hn-${idx + 1}`,
      primary_source: idx < 6 ? 'hn' : 'github',
      sources: [idx < 6 ? 'hn' : 'github'],
      name: `Seed Project ${idx + 1}`,
      tagline: `Seed indie tool number ${idx + 1}`,
      url: `https://example.com/seed-${idx + 1}`,
      hn_id: idx < 6 ? String(5000 + idx) : null,
      hn_points: idx < 6 ? 80 + idx : 0,
      hn_comments: idx < 6 ? 20 : 0,
      github_stars: idx >= 6 ? 500 + idx : 0,
      is_bigtech: false,
      created_at: '2026-12-24T00:00:00Z'
    }));

    const seedSnapshot = sync.buildIndieSnapshot(sync.mergeAndDedupeItems(seededItems, now), { now });
    fs.writeFileSync(outPath, JSON.stringify(seedSnapshot, null, 2));

    // Partial failure: GitHub fails, HN succeeds -> GitHub cached items must be retained
    const res = await sync.syncIndieRadar({
      now,
      outputPath: outPath,
      translate: false,
      sourceFetchersOverride: [
        ['hn', async () => seededItems.slice(0, 6)],
        ['github', async () => { throw new Error('HTTP 503'); }],
        ['ph', async () => []]
      ]
    });
    assert.equal(res.snapshot.sources.github.ok, false);
    assert.equal(res.snapshot.sources.github.fallback, true);
    assert.ok(res.snapshot.summary.wild_count >= 12, 'retained cached github items keep snapshot healthy');

    // Severe degradation guard: refusing to overwrite healthy >=10 snapshot with only 2 items
    await assert.rejects(
      () => sync.syncIndieRadar({
        now,
        outputPath: outPath,
        translate: false,
        sourceFetchersOverride: [
          ['hn', async () => seededItems.slice(0, 2)],
          ['github', async () => []],
          ['ph', async () => []]
        ]
      }),
      /Refusing to overwrite snapshot/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('translation respects URL-encoded batch limits, circuit-breaks fallback errors, and caches clean translations', async () => {
  const sync = await loadSyncModule();
  assert.equal(sync.shouldTranslateTitle('Hyvector'), false);
  assert.equal(sync.shouldTranslateTitle('NoModem'), false);
  assert.equal(sync.shouldTranslateTitle('I built a retro game console for my kids'), true);
  assert.equal(sync.hasMajorityChinese('我为孩子们做了复古游戏机'), true);
  assert.equal(sync.hasMajorityChinese('A modern SVG editor'), false);

  // Encoded length batching splits long ASCII/symbol payloads safely
  const longStrings = Array.from({ length: 5 }, (_, i) => `Sentence ${i}: ` + 'a/b?c=d '.repeat(45));
  const batches = sync.buildEncodedTranslationBatches(longStrings, { maxItems: 6, maxEncodedChars: 900 });
  assert.ok(batches.length >= 2);
  batches.forEach((b) => {
    const totalEncoded = b.reduce((sum, s) => sum + encodeURIComponent(s).length + 4, 0);
    assert.ok(totalEncoded <= 900 || b.length === 1);
  });

  // Cache skips polluted MyMemory warning entries and preserves valid translations
  const items = [
    { id: '1', name: 'Hyvector', tagline: 'A modern SVG editor', maker_story: null },
    { id: '2', name: 'I built a retro game console for my kids', tagline: 'NFC game console', maker_story: 'Built for my kids' }
  ];
  const prevSnapshot = {
    items: [
      { name: 'Hyvector', tagline: 'A modern SVG editor', tagline_zh: '现代 SVG 编辑器' },
      { name: 'Bad', tagline: 'NFC game console', tagline_zh: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS' }
    ]
  };
  let batchCalls = 0;
  const stats = await sync.translateItemsInPlace(items, {
    prevSnapshot,
    translateBatchImpl: async (batch) => {
      batchCalls += 1;
      return batch.map((s) => `中文:${s}`);
    }
  });
  assert.equal(items[0].name_zh, null);
  assert.equal(items[0].tagline_zh, '现代 SVG 编辑器');
  assert.equal(items[1].tagline_zh, '中文:NFC game console');
  assert.equal(items[1].name_zh, '中文:I built a retro game console for my kids');
  assert.equal(batchCalls, 1);
  assert.equal(stats.requested, 3);

  // Circuit breaker stops fallback hammering after 5 consecutive failures
  const manyItems = Array.from({ length: 8 }, (_, i) => ({
    id: `m-${i}`,
    name: `Tool${i}`,
    tagline: `Unique English tagline number ${i} for fallback test`,
    maker_story: null
  }));
  let fallbackCalls = 0;
  const cbStats = await sync.translateItemsInPlace(manyItems, {
    translateBatchImpl: async () => { throw new Error('batch down'); },
    fallbackSingleImpl: async () => {
      fallbackCalls += 1;
      throw new Error('rate limited');
    }
  });
  assert.equal(cbStats.circuit_tripped, true);
  assert.equal(fallbackCalls, 5);
});

test('frontend engine filters wild/no-ai/vault/Chinese keywords, preserves archived vault items, and handles edge cases', () => {
  const sampleItems = [
    {
      id: 'a',
      name: 'NoModem',
      name_zh: null,
      tagline: 'LTE on ESP32',
      tagline_zh: '5 美元 ESP32 上的 LTE 通信',
      maker_story_zh: '我在周末把无线电芯片改造成了基带',
      zh_digest: 'GitHub 个人新项目 · 硬件折腾',
      category: 'hardware',
      is_ai: false,
      is_bigtech: false,
      age_days: 5,
      hn_points: 100,
      hn_comments: 95,
      debate_ratio: 0.95,
      github_stars: 11000,
      stars_per_day: 900,
      indie_score: 88,
      created_at: '2026-12-22T00:00:00Z',
      url: 'https://github.com/a/nomodem',
      hn_url: 'https://news.ycombinator.com/item?id=1',
      badges: [{ id: 'hot_debate', label: '讨论热烈' }]
    },
    {
      id: 'b',
      name: 'Agent Studio',
      tagline: 'AI agent workflow runner',
      tagline_zh: 'AI 智能体工作流工具',
      zh_digest: 'AI 应用',
      category: 'ai',
      is_ai: true,
      is_bigtech: false,
      age_days: 15,
      hn_points: 200,
      hn_comments: 30,
      debate_ratio: 0.15,
      github_stars: 400,
      stars_per_day: 25,
      indie_score: 75,
      created_at: '2026-12-11T00:00:00Z',
      url: 'https://example.com/agent',
      badges: []
    },
    {
      id: 'c',
      name: 'Google Mega Flow',
      tagline: 'Official studio tool',
      zh_digest: '大厂发布',
      category: 'ai',
      is_ai: true,
      is_bigtech: true,
      age_days: 2,
      hn_points: 0,
      hn_comments: 0,
      debate_ratio: 0,
      github_stars: 0,
      stars_per_day: 0,
      indie_score: 50,
      created_at: '2026-12-25T00:00:00Z',
      url: 'https://example.com/google-flow',
      badges: []
    }
  ];

  assert.deepEqual(
    indieRadar.filterItems(sampleItems, { wildOnly: true, noAi: false, windowDays: 30 }).map((x) => x.id),
    ['a', 'b']
  );
  assert.deepEqual(
    indieRadar.filterItems(sampleItems, { wildOnly: true, noAi: true, windowDays: 30 }).map((x) => x.id),
    ['a']
  );
  // Chinese search across tagline_zh and maker_story_zh
  assert.deepEqual(
    indieRadar.filterItems(sampleItems, { wildOnly: true, query: '基带' }).map((x) => x.id),
    ['a']
  );

  // Archived vault item missing from today's snapshot stays visible & exportable
  const vaultMap = {
    a: { tag: '好点子', note: '周末试试看' },
    'old-removed-item': {
      tag: '可借鉴',
      note: '上周收藏的旧项目',
      snapshot: {
        name: 'Berlin Wall 3D',
        name_zh: '3D 柏林墙涂鸦复原',
        tagline: '5.3km in 3D',
        url: 'https://example.com/berlin'
      }
    }
  };
  const vaultList = indieRadar.filterItems(sampleItems, { vaultOnly: true, vaultMap });
  assert.deepEqual(vaultList.map((x) => x.id), ['a', 'old-removed-item']);

  const md = indieRadar.exportVaultMarkdown(sampleItems, vaultMap, '2026-12-26');
  assert.match(md, /\[好点子\] NoModem/);
  assert.match(md, /\[可借鉴\] 3D 柏林墙涂鸦复原/);

  // Duplicate story detection & malformed hash decoding
  assert.equal(indieRadar.isTaglineDuplicateOfStory('Hi, built a console', 'Hi, built a console for my kids.'), true);
  assert.equal(indieRadar.isTaglineDuplicateOfStory('Modern SVG editor', 'I made this over 6 months.'), false);
  assert.equal(indieRadar.decodeHashId('#%E0%A4%A'), '');
  assert.equal(indieRadar.decodeHashId('#hn-12345'), 'hn-12345');

  assert.deepEqual(indieRadar.getDisplayPair('复古游戏机', 'Retro game console', 'bilingual'), {
    primary: '复古游戏机',
    secondary: 'Retro game console'
  });
  assert.deepEqual(indieRadar.getDisplayPair('复古游戏机', 'Retro game console', 'zh'), {
    primary: '复古游戏机',
    secondary: ''
  });
  assert.deepEqual(indieRadar.getDisplayPair('复古游戏机', 'Retro game console', 'en'), {
    primary: 'Retro game console',
    secondary: ''
  });

  const brief = indieRadar.formatIndieBrief({ as_of: '2026-12-26', summary: { scanned_raw: 100, wild_count: 2, ai_ratio_pct: 50 }, items: sampleItems });
  assert.match(brief, /独立产品每日速报/);
  assert.match(brief, /NoModem/);
});

test('indie route, XSS script escaping, plain-copy guard, nav, footer, about, search index, and workflow contracts', () => {
  const indiePage = readFile('indie/index.html');
  const indieJs = readFile('assets/js/indie-radar.js');
  const syncScript = readFile('scripts/sync-indie-radar.mjs');
  const workflow = readFile('.github/workflows/sync-indie-radar.yml');

  assert.match(readFile('_includes/site-header.html'), /href="\{\{ site\.baseurl \}\}\/indie\/">掘金</);
  assert.match(readFile('_includes/site-header.html'), /active_section == 'indie'/);
  assert.match(readFile('_includes/footer.html'), /\/indie\/">掘金</);
  assert.match(readFile('about.md'), /\/indie\/"[\s\S]*?掘金/);
  assert.match(readFile('search.json'), /"url": \{\{ "\/indie\/"/);
  assert.match(indiePage, /permalink: \/indie\//);
  // Inline JSON must escape </ and <!-- to prevent stored XSS script breakout
  assert.match(indiePage, /jsonify \| replace: '<\/', '<\\\/' \| replace: '<!--', '\\u003c!--'/);
  assert.match(readFile('style.scss'), /@use "indie-radar";/);

  // Least-privilege workflow & timeout guard
  assert.match(workflow, /^permissions:\s*\n\s+contents: read/m);
  assert.match(workflow, /timeout-minutes:\s*10/);
  assert.match(workflow, /git status --porcelain -- _data\/indie_radar\.json/);

  // Plain-copy regression guard: banned opaque jargon must not reappear in user-facing source
  const bannedJargon = /野生生态晴雨表|今日野生大赏|仅看纯野生|去 AI 纯享|盲盒掘金|吃瓜|纯手作|吵翻了|掘金分/;
  assert.doesNotMatch(indiePage, bannedJargon);
  assert.doesNotMatch(indieJs, bannedJargon);
  assert.doesNotMatch(syncScript, bannedJargon);
});
