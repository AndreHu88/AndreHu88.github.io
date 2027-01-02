const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { readNavigation } = require('./navigation');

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
  const hr = JSON.parse(readFile('_data/housing_radar.json'));
  const df = JSON.parse(readFile('_data/daily_brief_feed.json'));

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
    },
    housing: {
      as_of: hr.as_of,
      updated_at: '2026-12-27T08:00:00Z',
      base_month: hr.base_month,
      secondhand: hr.summary.secondhand,
      new_home: hr.summary.new_home
    },
    feed: {
      as_of: df.as_of,
      updated_at: df.updated_at,
      headline: df.finance_news[0].title,
      tech_headline: df.tech_ai_news[0].title,
      finance_news: df.finance_news.slice(0, 3),
      tech_ai_news: df.tech_ai_news.slice(0, 2),
      fx_board: df.fx_board
    }
  };
}

test('computeFreshness evaluates all 9 radar sources including daily feed and flags stale dates accurately', () => {
  const payload = buildPayloadFromData();
  const fresh = brief.computeFreshness(payload, new Date('2026-12-31T12:00:00Z'));
  assert.equal(fresh.total, 9);
  assert.equal(fresh.items.length, 9);
  assert.ok(fresh.items.some((item) => item.id === 'feed' && item.label === '今日要闻'));
  assert.match(fresh.latestDate, /^\d{4}-\d{2}-\d{2}$/);

  const aged = brief.computeFreshness(payload, new Date('2099-03-01T12:00:00Z'));
  assert.equal(aged.staleCount, 9);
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
        { date: brief.computeFreshness(payload).latestDate, name: 'Test Model X', provider_name: 'Acme', change_pct: -35.5, direction: 'down' }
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
  assert.match(md, /^# (?:今日|最新)早报 · \d{4}-\d{2}-\d{2}/);
  assert.match(md, /## 一、关键信号/);
  assert.match(md, /## 二、市场与宽基估值/);
  assert.match(md, /## 三、外区汇率与 AI 订阅/);
  assert.match(md, /## 四、三大 AI 工具版本与模型动态/);
  assert.match(md, /Claude Code/);
  assert.match(md, /Antigravity/);
  assert.match(md, /## 五、掘金独立新作 & Skills 活跃榜/);
  assert.doesNotMatch(md, /undefined|NaN/);

  const plain = brief.formatBriefText(payload, 'plain');
  assert.match(plain, /^【(?:今日|最新)早报 · \d{4}-\d{2}-\d{2}】/);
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
  assert.equal(brief.formatSyncTimeCN('2026-12-29T18:10:43.566Z'), '12-30 02:10');
  assert.equal(brief.formatSyncTimeCN(''), '');
});

test('daily brief page, styles, navigation, homepage digest, about, and search are wired cleanly', () => {
  const briefPage = readFile('brief/index.html');
  assert.match(briefPage, /permalink: \/brief\//);
  assert.match(briefPage, /data-brief-hub/);
  assert.match(briefPage, /data-bf-apps/);
  assert.match(briefPage, /data-bf-ticker/);
  assert.match(briefPage, /data-bf-temp-pill/);
  assert.match(briefPage, /data-bf-feed="finance"/);
  assert.match(briefPage, /data-bf-feed="indie"/);
  assert.match(briefPage, /data-bf-feed="github"/);
  assert.match(briefPage, /data-bf-panel="fx-invest"/);
  assert.match(briefPage, /data-bf-tier="macro-base"/);
  assert.match(briefPage, /data-bf-card="macro_base"/);
  assert.match(briefPage, /include brief-data.html/);
  const data = readFile('_includes/brief-data.html');
  assert.match(data, /id="daily-brief-data"/);
  assert.match(data, /"macro_base"/);
  assert.match(data, /"feed"/);
  assert.match(data, /AU9999/);
  assert.match(data, /assets\/js\/daily-brief\.js/);

  const feedSnapshot = JSON.parse(readFile('_data/daily_brief_feed.json'));
  assert.equal(feedSnapshot.schema_version, 1);
  assert.match(feedSnapshot.as_of, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Array.isArray(feedSnapshot.finance_news) && feedSnapshot.finance_news.length > 0);
  assert.ok(Array.isArray(feedSnapshot.tech_ai_news) && feedSnapshot.tech_ai_news.length > 0);
  const finTitles = new Set(feedSnapshot.finance_news.map((x) => x.title));
  assert.ok(feedSnapshot.tech_ai_news.every((x) => !finTitles.has(x.title)), 'finance and tech news must be deduplicated');
  assert.ok(feedSnapshot.tech_ai_news.every((x) => !/<[a-z]/i.test(x.summary || '')), 'tech news summary must not contain HTML tags');
  assert.ok(Array.isArray(feedSnapshot.github_hot) && feedSnapshot.github_hot.length > 0);
  assert.ok(feedSnapshot.fx_board && Array.isArray(feedSnapshot.fx_board.items) && feedSnapshot.fx_board.items.length >= 4);
  const briefWorkflow = readFile('.github/workflows/sync-daily-brief.yml');
  assert.match(briefWorkflow, /node scripts\/sync-daily-brief\.mjs/);
  assert.match(briefWorkflow, /43 21 \* \* \*/);
  assert.match(briefWorkflow, /17 0 \* \* \*/);
  assert.match(briefWorkflow, /17 10 \* \* \*/);

  assert.ok(readNavigation().some(item => item.name === '早报' && item.url === '/brief/'));

  const footer = readFile('_includes/footer.html');
  assert.match(footer, /\/brief\/">早报</);

  const about = readFile('about.md');
  assert.match(about, /href="\/brief\/"[\s\S]*?今日早报/);

  const search = readFile('search.json');
  assert.match(search, /"url": \{\{ "\/brief\/"/);
  assert.match(search, /"source": "早报"/);

  const home = readFile('_includes/home-brief.html');
  assert.match(home, /include brief-data.html summary=true/);
  assert.doesNotMatch(home, /home-brief__versions|claude-desktop,codex-app,antigravity-app/);
  assert.match(home, /js-search-open/);
  for (const id of ['sig-market', 'sig-ai', 'sig-fx', 'sig-housing']) {
    assert.ok(home.includes('data-signal="' + id + '"'), 'missing home pulse ' + id);
  }
  assert.match(home, /href="\{\{ site\.baseurl \}\}\/brief\/"/);
  assert.match(home, /href="\{\{ site\.baseurl \}\}\/market\/"/);
  assert.match(home, /href="\{\{ site\.baseurl \}\}\/housing\/"/);

  const styles = readFile('style.scss');
  assert.match(styles, /@use "daily-brief";/);
});

function renderHomepage(payload) {
  const nodes = new Map();
  function element(key) {
    if (!nodes.has(key)) {
      nodes.set(key, { textContent: '', querySelector: selector => element(key + ' ' + selector) });
    }
    return nodes.get(key);
  }
  const document = {
    readyState: 'complete',
    querySelector: selector => selector === '[data-home-brief]' ? element('home') : null,
    getElementById: id => id === 'daily-brief-data' ? { textContent: JSON.stringify(payload) } : null
  };
  vm.runInNewContext(readFile('assets/js/daily-brief.js'), { document });
  return element('home');
}

test('home stories prioritize daily_brief_feed for news and live USD/CNY for FX without stale model overwrite', () => {
  const payload = buildPayloadFromData();
  const home = renderHomepage(payload);

  const marketStory = home.querySelector('[data-signal="sig-market"]');
  assert.match(marketStory.querySelector('h2').textContent, /市场温度/);
  assert.equal(marketStory.querySelector('time').dateTime, payload.market.as_of);

  const newsStory = home.querySelector('[data-signal="sig-ai"]');
  assert.equal(newsStory.querySelector('h2').textContent, payload.feed.finance_news[0].title);
  assert.equal(newsStory.querySelector('p').textContent, payload.feed.tech_ai_news[0].title);
  assert.equal(newsStory.querySelector('time').dateTime, payload.feed.as_of);

  const fxStory = home.querySelector('[data-signal="sig-fx"]');
  assert.match(fxStory.querySelector('h2').textContent, /^1 USD = \d+\.\d{4} CNY$/);
  const feedFxDate = payload.feed.fx_board && payload.feed.fx_board.as_of;
  const expectedFxDate = feedFxDate && (!payload.fx.as_of || feedFxDate > payload.fx.as_of)
    ? feedFxDate
    : payload.fx.as_of;
  assert.equal(fxStory.querySelector('time').dateTime, expectedFxDate);

  // When feed.fx_board has a newer date than fx_radar, homepage FX uses the fresher feed date & rate
  const newerPayload = {
    ...payload,
    feed: {
      ...payload.feed,
      fx_board: {
        as_of: '2099-01-01',
        items: [{ code: 'USD', rate_cny: 6.7123, display_rate: '6.7123' }]
      }
    }
  };
  const newerHome = renderHomepage(newerPayload);
  const newerFx = newerHome.querySelector('[data-signal="sig-fx"]');
  assert.equal(newerFx.querySelector('h2').textContent, '1 USD = 6.7123 CNY');
  assert.equal(newerFx.querySelector('time').dateTime, '2099-01-01');
});

test('delayed and absent sources do not produce fresh or zero-valued home headlines', () => {
  const home = renderHomepage({
    market: { as_of: '2020-12-31', temperature: { score: null } },
    fx: { currencies: { USD: { percentile: null } } },
    indie: { as_of: '2021-01-01', items: [{ name: 'Example' }] }
  });
  assert.equal(home.querySelector('h1').textContent, '最新早报');
  assert.match(home.querySelector('[data-brief-date]').textContent, /2021 年 1 月 1 日/);
  assert.equal(home.querySelector('[data-signal="sig-market"] time').textContent, '2020-12-31');
  assert.match(home.querySelector('[data-signal="sig-builders"] h2').textContent, /Example/);
  for (const id of ['sig-market', 'sig-fx', 'sig-ai']) {
    assert.equal(home.querySelector('[data-signal="' + id + '"] h2').textContent, '暂无数据');
  }
  assert.equal(renderHomepage({}).querySelector('[data-brief-date]').textContent, '暂无更新日期');
});

test('incomplete market and indie data do not imply neutral weather or first place', () => {
  const signals = brief.deriveSignals({
    market: { temperature: { score: 88 } },
    indie: { spotlights: { top_debate: 'example' }, items: [{ id: 'example', name: 'Example' }] }
  });
  assert.equal(signals[0].headline, '市场温度 88.0°');
  assert.equal(signals[3].headline, '讨论最热：Example');
  assert.ok(brief.deriveSignals({}).every(signal => !signal.detail));
  assert.deepEqual(brief.computeBestT20Deals({
    currencies: { USD: { rate_cny: null } }, t20_subs: [{ currency: 'USD', amount: 20 }]
  }), []);
});

test('export uses the actual edition date and does not invent a date for missing data', () => {
  assert.match(brief.formatBriefText({}, 'markdown'), /^# 最新早报 · 暂无更新日期/);
  assert.match(brief.formatBriefText({ market: { as_of: '2020-02-30' } }, 'plain'), /^【最新早报 · 暂无更新日期】/);
  assert.match(brief.formatBriefText({ market: { as_of: '2020-02-29' } }, 'plain'), /^【最新早报 · 2020-02-29】/);
});

test('model changes use the event date and age out after seven days', () => {
  const change = { name: 'Example', provider_name: 'Acme', direction: 'down', change_pct: -15, date: '2026-10-01' };
  const payload = { models: {
    updated_at: '2026-10-07', price_changes: [change],
    recent: [{ name: 'New', provider_name: 'Acme', context: 1000000 }]
  } };
  const story = renderHomepage(payload).querySelector('[data-signal="sig-ai"]');
  assert.equal(story.querySelector('time').dateTime, change.date);
  assert.match(story.querySelector('h2').textContent, /Example/);
  payload.market = { as_of: '2026-10-08' };
  assert.match(brief.deriveSignals(payload)[2].headline, /New/);
  assert.doesNotMatch(brief.formatBriefText(payload, 'plain'), /Example/);
});
