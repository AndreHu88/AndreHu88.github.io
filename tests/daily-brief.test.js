const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const brief = require(path.join(ROOT, 'assets', 'js', 'daily-brief.js'));

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function buildPayloadFromData() {
  const mr = JSON.parse(readFile('_data/market_radar.json'));
  const fx = JSON.parse(readFile('_data/fx_radar.json'));
  const am = JSON.parse(readFile('_data/ai_models.json'));
  const jr = JSON.parse(readFile('_data/ai_jargon_radar.json'));
  const ir = JSON.parse(readFile('_data/indie_radar.json'));
  const sm = JSON.parse(readFile('_data/skills_meta.json'));

  const marketSeries = {};
  ['SSEC', 'HSI', 'SP500', 'NASDAQCOM', 'GOLD', 'DCOILWTICO', 'CN10Y', 'DGS10', 'CN_US_SPREAD_10Y', 'DEXCHUS'].forEach((k) => {
    const s = mr.series[k];
    if (s) {
      marketSeries[k] = {
        ...s,
        recent: (s.history || []).slice(-14)
      };
    }
  });

  const recentModels = (am.models || [])
    .slice()
    .sort((a, b) => String(b.release_date || '').localeCompare(String(a.release_date || '')))
    .slice(0, 6);

  const jargonTerms = Object.keys(jr.terms || {}).map((id) => ({
    id,
    term: id,
    zh: id,
    human: '通俗翻译示例',
    mentions_7d: jr.terms[id].mentions_7d,
    trend_status: jr.terms[id].trend_status
  }));

  const skillsItems = Object.values(sm.repos || {}).map((r) => ({
    id: r.id,
    title: r.id,
    repo: r.repo,
    github_url: `https://github.com/${r.repo}`,
    stars: r.stars,
    stars_7d_delta: r.stars_7d_delta,
    latest_release: r.latest_release,
    release_published_at: r.release_published_at,
    release_url: r.release_url,
    status: r.status
  }));

  return {
    generated_at: '2026-12-27T08:00:00Z',
    baseurl: '',
    market: {
      as_of: mr.as_of,
      updated_at: mr.updated_at,
      asset_order: mr.asset_order,
      macro_order: mr.macro_order,
      temperature: mr.temperature,
      digest: mr.digest,
      valuations: mr.valuations,
      series: marketSeries
    },
    fx: {
      as_of: fx.as_of,
      updated_at: fx.updated_at,
      currencies: fx.currencies,
      t20_subs: [
        { id: 'chatgpt-t20-us', category: 'gpt', category_label: 'ChatGPT', region: 'US', region_label: '美区', currency: 'USD', amount: 20, cycle: 'monthly' },
        { id: 'chatgpt-t20-jp', category: 'gpt', category_label: 'ChatGPT', region: 'JP', region_label: '日区', currency: 'JPY', amount: 3000, cycle: 'monthly' },
        { id: 'chatgpt-t20-id', category: 'gpt', category_label: 'ChatGPT', region: 'ID', region_label: '印尼区', currency: 'IDR', amount: 329000, cycle: 'monthly' }
      ]
    },
    models: {
      updated_at: am.updated_at,
      total_models: am.models.length,
      total_providers: am.providers.length,
      price_changes: am.price_changes || [],
      recent: recentModels
    },
    jargon: {
      snapshot_date: jr.snapshot_date,
      updated_at: jr.updated_at,
      week_id: jr.week_id,
      summary: jr.summary,
      emerging: (jr.emerging || []).slice(0, 5),
      terms: jargonTerms
    },
    indie: {
      as_of: ir.as_of,
      updated_at: ir.updated_at,
      summary: ir.summary,
      spotlights: ir.spotlights,
      items: ir.items.slice(0, 20)
    },
    releases: {
      as_of: '2026-12-27',
      updated_at: '2026-12-27T10:00:00Z',
      summary: { released_7d_count: 13 },
      flagships: [
        { id: 'claude-desktop', name: 'Claude Desktop', family: 'claude', track: 'app', display_version: 'v19.56994.1', published_at: '2026-12-22T00:00:00Z', highlight_zh: '修复任务启动时消息丢失' },
        { id: 'codex-app', name: 'Codex Desktop', family: 'codex', track: 'app', display_version: 'v26.1209', published_at: '2026-12-10T00:00:00Z', highlight_zh: '支持侧边栏折叠全部项目' },
        { id: 'antigravity-app', name: 'Antigravity Desktop', family: 'antigravity', track: 'app', display_version: 'v2.43.1', published_at: '2026-12-24T00:00:00Z', highlight_zh: '恢复外观语言设置' }
      ]
    },
    skills: {
      snapshot_date: sm.snapshot_date,
      updated_at: sm.updated_at,
      summary: sm.summary,
      items: skillsItems
    }
  };
}

test('computeFreshness evaluates all 7 radar sources and flags stale dates accurately', () => {
  const payload = buildPayloadFromData();
  const fresh = brief.computeFreshness(payload, new Date('2026-12-27T12:00:00Z'));
  assert.equal(fresh.total, 7);
  assert.equal(fresh.staleCount, 0);
  assert.equal(fresh.items.length, 7);
  assert.match(fresh.latestDate, /^\d{4}-\d{2}-\d{2}$/);

  const aged = brief.computeFreshness(payload, new Date('2027-01-20T12:00:00Z'));
  assert.equal(aged.staleCount, 7);
  assert.ok(aged.items.every((item) => item.status === 'stale'));
});

test('deriveSignals extracts actionable signals across market, FX, AI, and indie/skills', () => {
  const payload = buildPayloadFromData();
  const signals = brief.deriveSignals(payload);
  assert.equal(signals.length, 4);
  assert.deepEqual(
    signals.map((s) => s.id),
    ['sig-market', 'sig-fx', 'sig-ai', 'sig-builders']
  );

  const marketSig = signals[0];
  assert.match(marketSig.headline, /\d+\.\d°/);
  assert.match(marketSig.detail, /低估区|高股息/);

  const fxSig = signals[1];
  assert.equal(fxSig.tone, 'opportunity');
  assert.match(fxSig.headline, /低位/);
  assert.match(fxSig.detail, /¥\d+\/月/);

  const aiSig = signals[2];
  assert.ok(aiSig.headline.length > 0);
  assert.ok(aiSig.detail.length > 0);

  // Price changes take priority over generic new-model signal
  const payloadWithDrop = {
    ...payload,
    models: {
      ...payload.models,
      price_changes: [
        { name: 'Test Model X', provider_name: 'Acme', change_pct: -35.5, direction: 'down' }
      ]
    }
  };
  const dropSignals = brief.deriveSignals(payloadWithDrop);
  assert.equal(dropSignals[2].kicker, 'AI 调价提醒');
  assert.equal(dropSignals[2].tone, 'opportunity');
  assert.match(dropSignals[2].headline, /-35\.5%/);
});

test('computeBestT20Deals computes lowest regional CNY monthly cost and savings', () => {
  const payload = buildPayloadFromData();
  const deals = brief.computeBestT20Deals(payload.fx);
  assert.equal(deals.length, 1);
  assert.equal(deals[0].label, 'ChatGPT');
  assert.ok(deals[0].best.cny > 0 && deals[0].best.cny < deals[0].usCny);
  assert.ok(deals[0].saveCny > 0);
});

test('formatBriefText renders clean markdown and plain text without undefined or NaN', () => {
  const payload = buildPayloadFromData();
  const md = brief.formatBriefText(payload, 'markdown');
  assert.match(md, /^# 今日晨报 · \d{4}-\d{2}-\d{2}/);
  assert.match(md, /## 一、今日关键信号/);
  assert.match(md, /## 二、市场与宽基估值/);
  assert.match(md, /## 三、外区汇率与 AI 订阅/);
  assert.match(md, /## 四、三大 AI 工具版本与模型动态/);
  assert.match(md, /Claude Code/);
  assert.match(md, /Antigravity/);
  assert.match(md, /## 五、掘金独立新作 & Skills 活跃榜/);
  assert.doesNotMatch(md, /undefined|NaN/);

  const plain = brief.formatBriefText(payload, 'plain');
  assert.match(plain, /^【今日晨报 · \d{4}-\d{2}-\d{2}】/);
  assert.doesNotMatch(plain, /undefined|NaN/);
});

test('deriveSignals and formatBriefText degrade gracefully on empty or null-valued payload', () => {
  const signals = brief.deriveSignals({});
  assert.equal(signals.length, 4);
  const md = brief.formatBriefText({
    market: {
      as_of: '2026-12-25',
      asset_order: ['SSEC'],
      series: { SSEC: { short_name: '沪指', latest: null, change_1d_pct: null, percentile_3y: 50 } }
    }
  }, 'markdown');
  assert.match(md, /沪指：—（日 —/);
  assert.doesNotMatch(md, /undefined|NaN/);
});

test('buildSparklineSvg handles normal, flat, and sparse series safely', () => {
  const normal = brief.buildSparklineSvg([['2026-12-01', 100], ['2026-12-02', 105], ['2026-12-03', 103]], true);
  assert.match(normal, /<polyline/);
  assert.match(normal, /class="bf-spark is-up"/);

  const flat = brief.buildSparklineSvg([10, 10, 10], false);
  assert.match(flat, /<polyline/);
  assert.match(flat, /class="bf-spark is-down"/);

  const sparse = brief.buildSparklineSvg([42], true);
  assert.match(sparse, /<line/);
});

test('escapeHtml and safeUrl sanitize untrusted strings and javascript URLs', () => {
  assert.equal(brief.escapeHtml('<script>"\'&'), '&lt;script&gt;&quot;&#39;&amp;');
  assert.equal(brief.safeUrl('javascript:alert(1)'), '');
  assert.equal(brief.safeUrl('https://github.com/AndreHu88'), 'https://github.com/AndreHu88');
});

test('daily brief page, styles, navigation, homepage live cockpit, about, and search are wired cleanly', () => {
  const briefPage = readFile('brief/index.html');
  assert.match(briefPage, /permalink: \/brief\//);
  assert.match(briefPage, /data-brief-hub/);
  assert.match(briefPage, /data-bf-apps/);
  assert.match(briefPage, /id="daily-brief-data"/);
  assert.match(briefPage, /assets\/js\/daily-brief\.js/);

  const header = readFile('_includes/site-header.html');
  assert.match(header, /active_section == 'brief'/);
  assert.match(header, /href="\{\{ site\.baseurl \}\}\/brief\/">晨报</);

  const footer = readFile('_includes/footer.html');
  assert.match(footer, /\/brief\/">晨报</);

  const about = readFile('about.md');
  assert.match(about, /href="\/brief\/"[\s\S]*?今日晨报/);

  const search = readFile('search.json');
  assert.match(search, /"url": \{\{ "\/brief\/"/);
  assert.match(search, /"source": "晨报"/);

  const home = readFile('index.html');
  assert.match(home, /hero__matrix--live/);
  assert.match(home, /href="\{\{ site\.baseurl \}\}\/brief\/"/);
  assert.match(home, /href="\{\{ site\.baseurl \}\}\/releases\/"/);
  assert.match(home, /href="\{\{ site\.baseurl \}\}\/market\/"/);
  assert.match(home, /href="\{\{ site\.baseurl \}\}\/indie\/"/);

  const styles = readFile('style.scss');
  assert.match(styles, /@use "daily-brief";/);
});
