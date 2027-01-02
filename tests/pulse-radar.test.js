const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { readNavigation } = require('./navigation');

const ROOT = path.resolve(__dirname, '..');
const pulseApp = require('../assets/js/pulse-radar.js');

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

async function loadSyncModule() {
  return import(pathToFileURL(path.join(ROOT, 'scripts', 'sync-pulse-radar.mjs')).href);
}

function createSyntheticSnapshot(sync, asOf = '2027-01-01') {
  const map = {};
  for (const spec of sync.BOARD_SPECS) {
    map[spec.id] = Array.from({ length: sync.ITEMS_PER_BOARD }, (_, idx) => ({
      id: `${spec.id}-seed-${idx + 1}`,
      title: `${spec.name} 历史条目 ${idx + 1}`,
      url: `https://example.com/${spec.id}/${idx + 1}`,
      badge: '基线',
      metric: `${10 + idx} 热度`,
      summary: `基线摘要 ${idx + 1}`
    }));
  }
  return sync.buildPulseSnapshot(map, {
    existing: null,
    now: new Date(`${asOf}T04:00:00Z`)
  });
}

test('pulse_radar.json production snapshot contains 8 clean boards without raw JSON or ad noise', () => {
  const snapshot = JSON.parse(readFile('_data/pulse_radar.json'));
  assert.equal(snapshot.schema_version, 1);
  assert.match(snapshot.as_of, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(snapshot.boards.length, 8);
  assert.equal(snapshot.summary.total_boards, 8);
  assert.equal(snapshot.summary.active_boards, 8);
  assert.equal(snapshot.summary.total_items, 48);

  for (const board of snapshot.boards) {
    assert.ok(board.id && board.name && board.category && board.home_url);
    assert.match(board.home_url, /^https:\/\//);
    assert.equal(board.items.length, 6, `expected 6 items for board ${board.id}`);
    for (const item of board.items) {
      assert.ok(item.id && item.title, `missing id/title in ${board.id}`);
      assert.match(item.url, /^https?:\/\//, `invalid url in ${board.id}: ${item.url}`);
      assert.doesNotMatch(item.summary || '', /"entityMap"|"blocks"\s*:|\\u[0-9a-fA-F]{2,4}/);
      assert.doesNotMatch(item.summary || '', /知乎日报精选问答/);
    }
  }
});

test('sync-pulse-radar parsers filter V2EX spam, clean Huxiu/Douban artifacts, and encode WeRead IDs', async () => {
  const sync = await loadSyncModule();

  // 1. WeRead MD5 web bookDetail encoder (numeric & string IDs)
  assert.equal(sync.encodeWereadBookId('35325277'), 'b8b32f90721b055db8bfd61');
  assert.ok(sync.encodeWereadBookId('CB_abc123').length >= 23);

  // 2. V2EX spam/blocked-node filtering & reply sorting
  const v2Items = sync.parseV2exTopics([
    [
      {
        id: 1,
        title: '[Opus 免费用] 评论送 $100 额度',
        replies: 200,
        node: { name: 'promotions', title: '推广' },
        url: 'https://www.v2ex.com/t/1',
        content: '新年福利'
      },
      {
        id: 2,
        title: '做了一个新工具，回帖送兑换码',
        replies: 80,
        node: { name: 'create', title: '分享创造' },
        url: 'https://www.v2ex.com/t/2',
        content: '评论抽 20 个码'
      },
      {
        id: 3,
        title: '大厂转独立开发半年复盘',
        replies: 42,
        node: { name: 'career', title: '职场话题' },
        url: 'https://www.v2ex.com/t/3#reply42',
        content: '半年真实收入与踩坑记录 https://example.com'
      }
    ],
    [
      {
        id: 3,
        title: '大厂转独立开发半年复盘',
        replies: 55,
        node: { name: 'career', title: '职场话题' },
        url: 'https://www.v2ex.com/t/3',
        content: '半年真实收入与踩坑记录'
      },
      {
        id: 4,
        title: 'Rust 重写同步盘的架构取舍',
        replies: 28,
        node: { name: 'programmer', title: '程序员' },
        url: 'https://www.v2ex.com/t/4',
        content: '主要解决了跨平台文件锁冲突'
      }
    ]
  ]);
  assert.equal(v2Items.length, 2);
  assert.equal(v2Items[0].id, 'v2ex-3');
  assert.equal(v2Items[0].metric, '55 回复');
  assert.equal(v2Items[0].url, 'https://www.v2ex.com/t/3');
  assert.equal(v2Items[1].id, 'v2ex-4');

  // 3. Huxiu boilerplate cleaner
  const cleanedHx = sync.cleanHuxiuSummary(
    '<p>本文来自微信公众号：某某商业评论，作者：张三，原文标题：《AI文案的悖论：越顺滑，越无效》，头图来自：视觉中国</p><p>他们公司花了几万块找外包写详情页。</p>'
  );
  assert.match(cleanedHx, /^他们公司花了几万块/);
  assert.doesNotMatch(cleanedHx, /本文来自微信公众号|视觉中国/);

  // 4. Zhihu Daily merges payloads without duplicating badge/metric in summary
  const zhItems = sync.parseZhihuDailyStories(
    [
      {
        date: '20270102',
        stories: [
          { id: 101, title: '百草枯致死的原理是什么？', url: 'https://daily.zhihu.com/story/101', hint: '比卡丘 · 2 分钟阅读' },
          { id: 102, title: '为什么葡萄酒在中国火不起来？', url: 'https://daily.zhihu.com/story/102', hint: '酒客 · 5 分钟阅读' }
        ]
      },
      {
        date: '20270101',
        stories: [
          { id: 102, title: '为什么葡萄酒在中国火不起来？', url: 'https://daily.zhihu.com/story/102', hint: '酒客 · 5 分钟阅读' },
          { id: 103, title: '0℃到1℃和99℃到100℃的一度为什么相等？', url: 'https://daily.zhihu.com/story/103', hint: '物理君 · 3 分钟阅读' }
        ]
      }
    ],
    6
  );
  assert.equal(zhItems.length, 3);
  assert.equal(zhItems[0].badge, '比卡丘');
  assert.equal(zhItems[0].metric, '2 分钟阅读');
  assert.equal(zhItems[0].summary, '');

  // 5. Douban RSS Draft.js JSON & truncated ellipsis + plain braces safety + no redundant fallback summary
  const doubanXml = `
    <rss><channel>
      <item>
        <title>情绪宣泄一星帖 (评论: 争议电影)</title>
        <link>https://movie.douban.com/review/1001/</link>
        <dc:creator>路人甲</dc:creator>
        <description><![CDATA[路人甲评论: 争议电影 评价: 很差 {&#34;entityMap&#34;: {&#34;0&#34;: {&#34;type&#34;: &#34;SEPARATOR&#34;...]]></description>
      </item>
      <item>
        <title>叙事结构的精密拆解 (评论: 镜子)</title>
        <link>https://movie.douban.com/review/1002/</link>
        <dc:creator>影迷乙</dc:creator>
        <description><![CDATA[影迷乙评论: 镜子 评价: 力荐 {&#34;blocks&#34;:[{&#34;key&#34;:&#34;a1&#34;,&#34;text&#34;:&#34;塔可夫斯基镜头里的时间质感\\u77...]]></description>
      </item>
      <item>
        <title>普通大括号文本不被误判 (评论: 集合论导引)</title>
        <link>https://movie.douban.com/review/1004/</link>
        <dc:creator>数学迷</dc:creator>
        <description><![CDATA[数学迷评论: 集合论导引 评价: 推荐 书中用集合 {a, b, c} 解释了公理化直觉。]]></description>
      </item>
    </channel></rss>
  `;
  const dbReviews = sync.parseDoubanReviews(doubanXml, 'movie', 3);
  assert.equal(dbReviews.length, 3);
  assert.equal(dbReviews[0].badge, '《镜子》');
  assert.equal(dbReviews[0].summary, '塔可夫斯基镜头里的时间质感…');
  assert.equal(dbReviews[1].badge, '《集合论导引》');
  assert.match(dbReviews[1].summary, /\{a, b, c\}/);
  // Truncated entityMap without blocks yields empty summary rather than repeating badge/metric
  assert.equal(dbReviews[2].badge, '《争议电影》');
  assert.equal(dbReviews[2].summary, '');
});

test('buildPulseSnapshot & syncPulseRadar preserve as_of on cross-day empty failures, backfill partial boards, and chase Zhihu history', async () => {
  const sync = await loadSyncModule();
  const baseline = createSyntheticSnapshot(sync, '2027-01-01');

  // 1. Cross-day total network failure (0 fresh items) MUST preserve baseline as_of and stay materially equal
  const crossDayEmpty = sync.buildPulseSnapshot(
    { v2ex: [] },
    { existing: baseline, now: new Date('2099-06-15T08:00:00Z'), offline: false }
  );
  assert.equal(crossDayEmpty.as_of, '2027-01-01');
  assert.equal(sync.isMateriallyEqual(baseline, crossDayEmpty), true);

  // 2. Partial degradation (only 2 fresh items returned) backfills 4 non-duplicate items from baseline to keep 6
  const partialBoard = sync.buildPulseSnapshot(
    {
      v2ex: [
        { id: 'v2ex-new-1', title: '全新热帖 1', url: 'https://www.v2ex.com/t/9001', badge: '程序员', metric: '88 回复', summary: '新摘要' },
        { id: 'v2ex-seed-1', title: 'V2EX 热议 历史条目 1', url: 'https://example.com/v2ex/1', badge: '基线', metric: '15 热度', summary: '基线摘要 1' }
      ]
    },
    { existing: baseline, now: new Date('2099-06-15T08:00:00Z'), offline: false }
  );
  const mergedV2 = partialBoard.boards.find((b) => b.id === 'v2ex');
  assert.equal(mergedV2.items.length, 6);
  assert.equal(mergedV2.items[0].id, 'v2ex-new-1');
  assert.equal(partialBoard.as_of, '2099-06-15');
  assert.equal(sync.isMateriallyEqual(baseline, partialBoard), false);

  // 3. Offline mode & online stubbed fetchImpl orchestration (with 2-hop Zhihu backfill & temp dir cleanup)
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-radar-test-'));
  try {
    const tmpOut = path.join(tmpDir, 'pulse_radar.json');
    fs.writeFileSync(tmpOut, JSON.stringify(baseline, null, 2) + '\n', 'utf8');

    const offlineRes = await sync.syncPulseRadar({
      offline: true,
      outputPath: tmpOut,
      now: new Date('2099-08-01T00:00:00Z')
    });
    assert.equal(offlineRes.changed, false);
    assert.equal(offlineRes.snapshot.as_of, '2027-01-01');

    const requestedUrls = [];
    const stubFetch = async (url) => {
      requestedUrls.push(url);
      if (url.includes('news-at.zhihu.com/api/4/news/latest')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              date: '20270103',
              stories: [
                { id: 1, title: '知乎问题 1', url: 'https://daily.zhihu.com/story/1', hint: '作者A · 2 分钟' },
                { id: 2, title: '限时特惠领券立减软广', url: 'https://daily.zhihu.com/story/2', hint: '广告' }
              ]
            })
        };
      }
      if (url.includes('news-at.zhihu.com/api/4/news/before/20270103')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              date: '20270102',
              stories: [
                { id: 3, title: '知乎问题 3', url: 'https://daily.zhihu.com/story/3', hint: '作者B · 3 分钟' },
                { id: 4, title: '知乎问题 4', url: 'https://daily.zhihu.com/story/4', hint: '作者C · 3 分钟' }
              ]
            })
        };
      }
      if (url.includes('news-at.zhihu.com/api/4/news/before/20270102')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              date: '20270101',
              stories: [
                { id: 5, title: '知乎问题 5', url: 'https://daily.zhihu.com/story/5', hint: '作者D · 4 分钟' },
                { id: 6, title: '知乎问题 6', url: 'https://daily.zhihu.com/story/6', hint: '作者E · 4 分钟' },
                { id: 7, title: '知乎问题 7', url: 'https://daily.zhihu.com/story/7', hint: '作者F · 5 分钟' }
              ]
            })
        };
      }
      // Simulate transient upstream outage on remaining sources -> must preserve baseline items cleanly
      return { ok: false, status: 503, text: async () => 'Service Unavailable' };
    };

    const onlineRes = await sync.syncPulseRadar({
      outputPath: tmpOut,
      now: new Date('2027-01-03T01:00:00Z'),
      fetchImpl: stubFetch
    });
    assert.equal(onlineRes.changed, true);
    assert.equal(onlineRes.snapshot.as_of, '2027-01-03');
    assert.ok(requestedUrls.some((u) => u.endsWith('/before/20270103')));
    assert.ok(requestedUrls.some((u) => u.endsWith('/before/20270102')));
    const zhBoard = onlineRes.snapshot.boards.find((b) => b.id === 'zhihu');
    assert.equal(zhBoard.items.length, 6);
    assert.equal(zhBoard.items[0].title, '知乎问题 1');
    // Outage boards preserved 6 baseline items each
    assert.equal(onlineRes.snapshot.summary.total_items, 48);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('pulse-radar client pure helpers & initPulsePage controller handle single-item collapse, unread clearing, and filtering', async () => {
  const sampleBoards = [
    {
      id: 'v2ex',
      name: 'V2EX 热议',
      subtitle: '程序员讨论',
      category: 'geek',
      icon: 'forum',
      tone: 'blue',
      home_url: 'javascript:alert(1)',
      items: [
        {
          id: 'v2ex-10',
          title: '<script>alert("xss")</script>架构讨论',
          url: 'https://www.v2ex.com/t/10',
          badge: '程序员',
          metric: '42 回复',
          summary: '第一条摘要内容'
        },
        {
          id: 'v2ex-11',
          title: '第二条技术帖',
          url: 'https://www.v2ex.com/t/11',
          badge: '职场话题',
          metric: '19 回复',
          summary: '第二条摘要内容'
        }
      ]
    },
    {
      id: 'weread',
      name: '微信读书飙升',
      subtitle: '热读书籍',
      category: 'culture',
      icon: 'menu_book',
      tone: 'violet',
      home_url: 'https://weread.qq.com/',
      items: [
        {
          id: 'weread-99',
          title: '我们生活在南京',
          url: 'https://weread.qq.com/web/bookDetail/abc',
          badge: '天瑞说符',
          metric: '好评 83.2%',
          summary: '科幻小说简介'
        }
      ]
    }
  ];

  // 1. Capacity eviction at MAX_SEEN_IDS = 400
  const oldIds = Array.from({ length: 399 }, (_, i) => `old-${i}`);
  const mergedSeen = pulseApp.mergeSeenIds(oldIds, ['fresh-1', 'fresh-2', 'old-0']);
  assert.equal(mergedSeen.length, 400);
  assert.equal(mergedSeen[0], 'fresh-1');
  assert.equal(mergedSeen[1], 'fresh-2');

  // 2. XSS & anchor ID checks
  const html = pulseApp.renderBoardCardHtml(sampleBoards[0], { showAllSummaries: true, unreadSet: new Set(['v2ex-10']) });
  assert.match(html, /id="pl-board-v2ex"/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.doesNotMatch(html, /javascript:alert/);
  assert.match(html, /&lt;script&gt;alert/);

  // 3. Full DOM controller state machine via lightweight harness
  function makeClassList(initial = []) {
    const set = new Set(initial);
    return {
      add(c) { set.add(c); },
      remove(c) { set.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return Boolean(force);
      },
      contains(c) { return set.has(c); }
    };
  }

  function makeStubEl(attrs = {}) {
    const listeners = {};
    const attrMap = { ...attrs };
    return {
      hidden: Boolean(attrs.hidden),
      value: '',
      textContent: attrs.textContent || '',
      innerHTML: '',
      classList: makeClassList(attrs.classes || []),
      addEventListener(type, fn) { listeners[type] = fn; },
      dispatch(type, extra = {}) { if (listeners[type]) listeners[type](extra); },
      getAttribute(k) { return attrMap[k] ?? null; },
      setAttribute(k, v) { attrMap[k] = String(v); }
    };
  }

  const storage = new Map([
    ['sohod.pulse.seen.v1', JSON.stringify(['v2ex-10', 'v2ex-11'])] // weread-99 is unread!
  ]);
  let copiedText = '';

  const gridEl = makeStubEl();
  const emptyEl = makeStubEl({ hidden: true });
  const catAllBtn = makeStubEl({ 'data-pl-cat': 'all', classes: ['is-active'] });
  const catCultureBtn = makeStubEl({ 'data-pl-cat': 'culture' });
  const unreadFilterBtn = makeStubEl({ hidden: true });
  const unreadCountEl = makeStubEl();
  const markReadBtn = makeStubEl({ hidden: true });
  const searchInput = makeStubEl();
  const summaryBtn = makeStubEl();
  const summaryLabel = makeStubEl({ textContent: '展开摘要' });
  const copyBtn = makeStubEl();
  const copyLabel = makeStubEl({ textContent: '复制速报' });
  const resetBtn = makeStubEl();

  const rootEl = {
    querySelector(sel) {
      const map = {
        '[data-pl-grid]': gridEl,
        '[data-pl-empty]': emptyEl,
        '[data-pl-unread-filter]': unreadFilterBtn,
        '[data-pl-unread-count]': unreadCountEl,
        '[data-pl-mark-read]': markReadBtn,
        '[data-pl-search]': searchInput,
        '[data-pl-toggle-summary]': summaryBtn,
        '[data-pl-summary-label]': summaryLabel,
        '[data-pl-copy-brief]': copyBtn,
        '[data-pl-copy-label]': copyLabel,
        '[data-pl-reset]': resetBtn
      };
      return map[sel] || null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-pl-cat]') return [catAllBtn, catCultureBtn];
      return [];
    }
  };

  const doc = {
    readyState: 'complete',
    querySelector(sel) { return sel === '[data-pulse-radar]' ? rootEl : null; },
    getElementById(id) {
      if (id === 'pulse-radar-data') {
        return { textContent: JSON.stringify({ as_of: '2027-01-02', boards: sampleBoards }) };
      }
      return null;
    }
  };

  const sandbox = {
    module: { exports: {} },
    exports: {},
    localStorage: {
      getItem(k) { return storage.has(k) ? storage.get(k) : null; },
      setItem(k, v) { storage.set(k, String(v)); }
    },
    navigator: {
      clipboard: {
        writeText(t) {
          copiedText = t;
          return Promise.resolve();
        }
      }
    },
    setTimeout() { return 1; },
    clearTimeout() {}
  };
  vm.runInNewContext(readFile('assets/js/pulse-radar.js'), sandbox);
  sandbox.module.exports.initPulsePage(doc);

  // Initial state: 1 unread item (weread-99) detected
  assert.equal(unreadCountEl.textContent, '1');
  assert.equal(unreadFilterBtn.hidden, false);

  // Click global "展开摘要" -> all 3 summaries visible (none have `<p class="pl-item__summary" hidden>`)
  summaryBtn.dispatch('click');
  assert.equal(summaryLabel.textContent, '收起摘要');
  assert.equal((gridEl.innerHTML.match(/class="pl-item__summary">/g) || []).length, 3);

  // Click single item toggle on `v2ex-10` -> ONLY `v2ex-10` collapses; `v2ex-11` and `weread-99` remain expanded!
  gridEl.dispatch('click', {
    target: {
      closest(sel) {
        if (sel === '[data-pl-item-toggle]') return { getAttribute: () => 'v2ex-10' };
        return null;
      }
    }
  });
  assert.equal(summaryLabel.textContent, '展开摘要');
  assert.equal((gridEl.innerHTML.match(/class="pl-item__summary">/g) || []).length, 2);
  assert.equal((gridEl.innerHTML.match(/class="pl-item__summary" hidden>/g) || []).length, 1);

  // Copy brief copies formatted digest
  copyBtn.dispatch('click');
  await Promise.resolve();
  assert.match(copiedText, /【风向速报 · 2027-01-02】/);
  assert.equal(copyLabel.textContent, '已复制');

  // Search non-matching text -> empty state shown, then reset restores all boards
  searchInput.value = '不存在的关键词xyz';
  searchInput.dispatch('input');
  assert.equal(gridEl.hidden, true);
  assert.equal(emptyEl.hidden, false);

  resetBtn.dispatch('click');
  assert.equal(gridEl.hidden, false);
  assert.equal(emptyEl.hidden, true);

  // Mark all read clears unread count and persists all IDs
  markReadBtn.dispatch('click');
  assert.equal(unreadCountEl.textContent, '0');
  assert.equal(markReadBtn.hidden, true);
  assert.ok(JSON.parse(storage.get('sohod.pulse.seen.v1')).includes('weread-99'));
});

test('pulse route, navigation pin, homepage, about, footer, search index, styles, and workflow are wired cleanly', () => {
  const page = readFile('pulse/index.html');
  assert.match(page, /permalink: \/pulse\//);
  assert.match(page, /data-pulse-radar/);
  assert.match(page, /for cat in pr\.categories/);
  assert.match(page, /id="pulse-radar-data"/);
  assert.match(page, /assets\/js\/pulse-radar\.js/);
  assert.doesNotMatch(page, /hs-source-note/);

  const nav = readNavigation();
  const pulseNav = nav.find((item) => item.url === '/pulse/');
  assert.ok(pulseNav, 'missing /pulse/ in _config.yml navigation');
  assert.equal(pulseNav.name, '风向');
  assert.equal(pulseNav.group, '雷达');
  assert.equal(pulseNav.pin, 3);

  assert.match(readFile('index.html'), /\/pulse\/">社区风向</);
  assert.match(readFile('about.md'), /href="\/pulse\/"/);
  assert.match(readFile('_includes/footer.html'), /\/pulse\/">风向</);
  assert.match(readFile('search.json'), /"url": \{\{ "\/pulse\/"/);
  assert.match(readFile('search.json'), /\/pulse\/#pl-board-/);
  assert.match(readFile('style.scss'), /@use "pulse-radar";/);

  const wf = readFile('.github/workflows/sync-pulse-radar.yml');
  assert.match(wf, /node scripts\/sync-pulse-radar\.mjs/);
  assert.match(wf, /node --test tests\/\*\.test\.js/);
});
