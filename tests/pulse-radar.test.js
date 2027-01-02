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
      compact_meta: `${10 + idx}评`,
      summary: `这是用于回归测试的确定性基线摘要文本 ${idx + 1}`
    }));
  }
  return sync.buildPulseSnapshot(map, {
    existing: null,
    now: new Date(`${asOf}T04:00:00Z`)
  });
}

test('pulse_radar.json V2 production snapshot contains 3 spotlights and 6 clean boards (36 items)', () => {
  const snapshot = JSON.parse(readFile('_data/pulse_radar.json'));
  assert.equal(snapshot.schema_version, 2);
  assert.match(snapshot.as_of, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(snapshot.boards.length, 6);
  assert.equal(snapshot.summary.total_boards, 6);
  assert.equal(snapshot.summary.active_boards, 6);
  assert.equal(snapshot.summary.total_items, 36);
  assert.equal(snapshot.spotlights.length, 3);

  const spotIds = new Set();
  for (const spot of snapshot.spotlights) {
    assert.ok(spot.kicker && spot.title && spot.summary && spot.source_label);
    assert.match(spot.url, /^https?:\/\//);
    assert.ok(!spotIds.has(spot.id), `duplicate spotlight id ${spot.id}`);
    spotIds.add(spot.id);
  }

  for (const board of snapshot.boards) {
    assert.ok(board.id && board.name && board.home_url);
    assert.match(board.home_url, /^https:\/\//);
    assert.equal(board.items.length, 6, `expected 6 items for board ${board.id}`);
    for (const item of board.items) {
      assert.ok(item.id && item.title, `missing id/title in ${board.id}`);
      assert.match(item.url, /^https?:\/\//, `invalid url in ${board.id}: ${item.url}`);
      assert.doesNotMatch(item.title, /^派早报[：:｜|\s]/);
      assert.doesNotMatch(item.summary || '', /Matrix\s*是少数派的写作社区|文章代表作者个人观点/);
      if (board.id === 'douban_screen') {
        assert.match(item.compact_meta, /^★\s*[789]\.\d$/);
      }
    }
  }
});

test('sync-pulse-radar V2 parsers filter spam/morning-roundups, extract Zhihu answers, and screen ≥7.5 Douban works', async () => {
  const sync = await loadSyncModule();

  // 1. WeRead MD5 web bookDetail encoder
  assert.equal(sync.encodeWereadBookId('35325277'), 'b8b32f90721b055db8bfd61');

  // 2. V2EX spam filtering & compact_meta formatting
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
        id: 3,
        title: '大厂转独立开发半年复盘',
        replies: 55,
        node: { name: 'career', title: '职场话题' },
        url: 'https://www.v2ex.com/t/3#reply55',
        content: '半年真实收入与踩坑记录 https://example.com'
      }
    ]
  ]);
  assert.equal(v2Items.length, 1);
  assert.equal(v2Items[0].compact_meta, '55评');
  assert.equal(v2Items[0].url, 'https://www.v2ex.com/t/3');

  // 3. Xueqiu hot posts parser extracts tickers, synthesizes headlines for titleless posts, and blocks follower-bait spam
  const xqItems = sync.parseXueqiuHotPosts({
    items: [
      {
        original_status: {
          id: 901,
          title: '',
          description: '$智谱(02513)$ 趁解禁前我来吸粉一波，加V进群领资料',
          reply_count: 99,
          like_count: 10,
          target: '/100/901',
          user: { screen_name: '引流号' }
        }
      },
      {
        original_status: {
          id: 902,
          title: '2026年美团投资感受',
          description: '文章末有福利 ++++++++++ 2026年是我投资美团的第二年，全年下跌32%，但核心壁垒仍在。',
          reply_count: 24,
          like_count: 35,
          target: '/101/902',
          user: { screen_name: '水木心台' }
        }
      },
      {
        original_status: {
          id: 903,
          title: '',
          description: '<a href="#">$长城汽车(02333)$</a> <a href="#">$长城汽车(SH601633)$</a> 12月销量13.5万辆，海外7万国内6.4万。新能源环比大幅增长。',
          reply_count: 18,
          like_count: 12,
          target: '/102/903',
          user: { screen_name: '老雷' }
        }
      }
    ]
  });
  assert.equal(xqItems.length, 2);
  assert.equal(xqItems[0].title, '2026年美团投资感受');
  assert.equal(xqItems[0].compact_meta, '24评');
  assert.doesNotMatch(xqItems[0].summary, /文章末有福利|\+{4,}/);
  assert.equal(xqItems[1].badge, '长城汽车');
  assert.match(xqItems[1].title, /^长城汽车：12月销量13\.5万辆/);

  // 4. Zhihu answer excerpt extraction survives nested <div>/<figure> blocks and strips greeting/利益相关 fluff
  const zhExcerpt = sync.extractZhihuAnswerExcerpt({
    body: '<div class="main-wrap"><div class="content"><p>谢邀。利益相关：前急诊科医生。</p><figure><img src="a.jpg"><figcaption>这是你的肺泡图注</figcaption></figure><div class="highlight"><pre>code</pre></div><p>肺泡腔与毛细血管之间是极薄的气血屏障。</p><p>百草枯会在此持续产生超氧阴离子破坏肺组织。</p></div><div class="view-more"><a href="#">查看知乎讨论</a></div></div>'
  });
  assert.match(zhExcerpt, /^肺泡腔与毛细血管之间/);
  assert.doesNotMatch(zhExcerpt, /谢邀|利益相关|肺泡图注|查看知乎讨论/);
  assert.equal(
    sync.extractZhihuAnswerExcerpt({ body: '<div class="content"><p>谢邀。</p></div>' }),
    ''
  );

  // 5. Douban high-rated screen strictly enforces release_year >= minYear and blocks unverified old classics
  const screenItems = sync.parseDoubanScreenSubjects(
    [
      { id: '10', title: '低分烂片', rate: '6.2', is_new: true, url: 'https://movie.douban.com/subject/10/' },
      { id: '11', title: '以他人之名', rate: '8.4', is_new: false, url: 'https://movie.douban.com/subject/11/' },
      { id: '12', title: '未拉取年份的9.5分老片', rate: '9.5', is_new: false, url: 'https://movie.douban.com/subject/12/' }
    ],
    [
      { id: '20', title: '2016经典老剧重排', rate: '9.2', is_new: false, url: 'https://movie.douban.com/subject/20/' },
      { id: '21', title: '库比蒂诺 第一季', rate: '8.7', is_new: true, url: 'https://movie.douban.com/subject/21/' }
    ],
    {
      minRate: 7.5,
      minYear: 2026,
      limit: 6,
      abstractsById: {
        '11': { subject: { subtype: 'Movie', release_year: '2026', region: '西班牙', types: ['悬疑', '犯罪'], directors: ['保罗'], short_comment: { content: '反转干净利落' } } },
        '20': { subject: { subtype: 'TV', release_year: '2016', region: '韩国', types: ['犯罪'], directors: ['金元锡'], short_comment: { content: '神剧' } } },
        '21': { subject: { subtype: 'TV', release_year: '2026', region: '美国', types: ['剧情'], directors: ['罗伯特·金'], short_comment: { content: '年度最佳科技剧' } } }
      }
    }
  );
  assert.equal(screenItems.length, 2);
  assert.equal(screenItems[0].title, '库比蒂诺 第一季');
  assert.equal(screenItems[1].title, '以他人之名');
  assert.ok(!screenItems.some((x) => x.title.includes('2016经典') || x.title.includes('未拉取年份')));

  // 6. selectPulseSpotlights falls back across boards when primary board has empty summaries
  const fallbackSpots = sync.selectPulseSpotlights([
    { id: 'v2ex', name: 'V2EX 热议', tone: 'blue', items: [{ id: 'v1', title: 'V2热帖', url: 'https://www.v2ex.com/t/1', summary: '超过十四个字的一楼完整背景描述文本' }] },
    { id: 'xueqiu', name: '雪球热帖', tone: 'coral', items: [{ id: 'x1', title: '单句短帖无摘要', url: 'https://xueqiu.com/1/1', summary: '' }] },
    { id: 'huxiu', name: '虎嗅商业', tone: 'amber', items: [{ id: 'h1', title: '虎嗅深度长文', url: 'https://www.huxiu.com/article/1.html', summary: '包含详实产业调研数据的虎嗅导语摘要' }] },
    { id: 'zhihu', name: '知乎硬核好问', tone: 'blue', items: [{ id: 'z1', title: '详情超时的知乎问题', url: 'https://daily.zhihu.com/story/1', summary: '' }] },
    { id: 'douban_screen', name: '豆瓣高分影视', tone: 'emerald', items: [{ id: 'd1', title: '万物生灵特别集', url: 'https://movie.douban.com/subject/1/', compact_meta: '★ 9.0', summary: '2026 · 英国 · 剧情｜热评：“年度最温暖英剧特别篇”' }] }
  ]);
  assert.equal(fallbackSpots.length, 3);
  assert.equal(fallbackSpots[1].id, 'h1');
  assert.equal(fallbackSpots[2].id, 'd1');
  assert.equal(fallbackSpots[2].kicker, '高分新片');
});

test('buildPulseSnapshot & syncPulseRadar preserve cross-day as_of on empty failure, backfill partial boards, and hydrate Zhihu/Douban details', async () => {
  const sync = await loadSyncModule();
  const baseline = createSyntheticSnapshot(sync, '2027-01-01');

  // 1. Cross-day total failure preserves baseline as_of
  const crossDayEmpty = sync.buildPulseSnapshot(
    { v2ex: [] },
    { existing: baseline, now: new Date('2099-06-15T08:00:00Z'), offline: false }
  );
  assert.equal(crossDayEmpty.as_of, '2027-01-01');
  assert.equal(sync.isMateriallyEqual(baseline, crossDayEmpty), true);

  // 2. Partial degradation backfills from historical baseline up to 6
  const partial = sync.buildPulseSnapshot(
    {
      v2ex: [
        { id: 'v2ex-new-1', title: '全新热帖', url: 'https://www.v2ex.com/t/999', badge: '程序员', metric: '88 回复', compact_meta: '88评', summary: '最新架构复盘与详细实测数据记录' }
      ]
    },
    { existing: baseline, now: new Date('2099-06-15T08:00:00Z'), offline: false }
  );
  assert.equal(partial.boards.find((b) => b.id === 'v2ex').items.length, 6);
  assert.equal(partial.spotlights[0].id, 'v2ex-new-1');

  // 2.5 Field-level monotonic preservation when all 6 list items return but secondary detail fetch fails (summary: '', degraded badge)
  const degradedFullSix = Array.from({ length: 6 }, (_, idx) => ({
    id: `douban_screen-seed-${idx + 1}`,
    title: `豆瓣高分影视 历史条目 ${idx + 1}`,
    url: `https://example.com/douban_screen/${idx + 1}`,
    badge: '电影',
    metric: '豆瓣 8.8',
    compact_meta: '★ 8.8',
    summary: ''
  }));
  const baselineWithRegion = JSON.parse(JSON.stringify(baseline));
  baselineWithRegion.boards.find((b) => b.id === 'douban_screen').items[0].badge = '西班牙 · 电影';
  const fieldPreserved = sync.mergeBoardItems(
    degradedFullSix,
    baselineWithRegion.boards.find((b) => b.id === 'douban_screen').items,
    6
  );
  assert.equal(fieldPreserved.length, 6);
  assert.equal(fieldPreserved[0].badge, '西班牙 · 电影');
  assert.match(fieldPreserved[0].summary, /^这是用于回归测试的确定性基线摘要文本/);

  // 3. Online stubbed orchestration test with temp cleanup
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pulse-v2-test-'));
  try {
    const tmpOut = path.join(tmpDir, 'pulse_radar.json');
    fs.writeFileSync(tmpOut, JSON.stringify(baseline, null, 2) + '\n', 'utf8');

    let capturedXqCookie = '';
    const stubFetch = async (url, init = {}) => {
      if (url === 'https://www.xueqiu.com/today') {
        return {
          ok: true,
          status: 200,
          headers: { getSetCookie: () => ['xq_a_token=guest_tok_1; Path=/', 'u=123; Path=/'] },
          text: async () => '<html></html>'
        };
      }
      if (url.includes('xueqiu.com/statuses/hot/listV2.json')) {
        capturedXqCookie = init.headers?.Cookie || '';
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              items: [
                {
                  original_status: {
                    id: 777,
                    title: '2027年核心资产现金流复盘',
                    description: '详细拆解自由现金流与分红覆盖率。',
                    reply_count: 64,
                    like_count: 40,
                    target: '/888/777',
                    user: { screen_name: '价值猎手' }
                  }
                }
              ]
            })
        };
      }
      if (url.includes('news-at.zhihu.com/api/4/news/latest')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              date: '20270103',
              stories: [{ id: 501, title: '全新知乎科普问题', url: 'https://daily.zhihu.com/story/501', hint: '答主A · 3 分钟阅读' }]
            })
        };
      }
      if (url.includes('news-at.zhihu.com/api/4/news/501')) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ body: '<div class="content"><p>这是从详情接口抓回来的高赞回答核心结论。</p></div>' })
        };
      }
      // Simulate Douban hot list returning 9.5 classic old films while subject_abstract returns 503:
      // unverified old classics MUST NOT overwrite baseline verified recent works!
      if (url.includes('movie.douban.com/j/search_subjects')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              subjects: [
                { id: '9901', title: '1994肖申克的救赎', rate: '9.7', url: 'https://movie.douban.com/subject/9901/' },
                { id: '9902', title: '1993霸王别姬', rate: '9.6', url: 'https://movie.douban.com/subject/9902/' }
              ]
            })
        };
      }
      return { ok: false, status: 503, text: async () => 'Unavailable' };
    };

    const onlineRes = await sync.syncPulseRadar({
      outputPath: tmpOut,
      now: new Date('2027-01-03T01:00:00Z'),
      fetchImpl: stubFetch
    });
    assert.equal(onlineRes.changed, true);
    assert.equal(onlineRes.snapshot.as_of, '2027-01-03');
    assert.equal(capturedXqCookie, 'xq_a_token=guest_tok_1; u=123');
    const xqBoard = onlineRes.snapshot.boards.find((b) => b.id === 'xueqiu');
    assert.equal(xqBoard.items.length, 6);
    assert.equal(xqBoard.items[0].title, '2027年核心资产现金流复盘');
    const dbBoard = onlineRes.snapshot.boards.find((b) => b.id === 'douban_screen');
    assert.equal(dbBoard.items.length, 6);
    assert.ok(!dbBoard.items.some((x) => x.title.includes('肖申克') || x.title.includes('霸王别姬')));
    const zhBoard = onlineRes.snapshot.boards.find((b) => b.id === 'zhihu');
    assert.equal(zhBoard.items.length, 6);
    assert.equal(zhBoard.items[0].summary, '这是从详情接口抓回来的高赞回答核心结论。');
    assert.equal(onlineRes.snapshot.summary.total_items, 36);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('pulse-radar V2 client renders spotlights & arrow-free single-line rows, escapes XSS, and toggles compact/digest density', async () => {
  const sampleSpotlights = [
    {
      slot: 1,
      kicker: '热议焦点',
      tone: 'blue',
      board_id: 'v2ex',
      board_name: 'V2EX 热议',
      id: 'v2ex-10',
      title: '<img src=x onerror=alert(1)>架构讨论',
      url: 'https://www.v2ex.com/t/10',
      summary: '一楼核心观点摘要',
      source_label: 'V2EX 热议 · 程序员',
      meta_label: '42评'
    }
  ];

  const sampleBoards = [
    {
      id: 'douban_screen',
      name: '豆瓣高分影视',
      subtitle: '近期热映 · 硬筛 ≥7.5 分',
      icon: 'movie',
      tone: 'emerald',
      home_url: 'javascript:alert(1)',
      items: Array.from({ length: 6 }, (_, i) => ({
        id: `db-${i + 1}`,
        title: `高分作品 ${i + 1}`,
        url: `https://movie.douban.com/subject/${i + 1}/`,
        badge: '电影',
        metric: '豆瓣 8.8',
        compact_meta: '★ 8.8',
        summary: `2026 · 剧情｜热评 ${i + 1}`
      }))
    }
  ];

  const spotHtml = pulseApp.renderSpotlightsHtml(sampleSpotlights, { unreadSet: new Set(['v2ex-10']) });
  assert.doesNotMatch(spotHtml, /<img src=x/);
  assert.match(spotHtml, /&lt;img src=x/);
  assert.match(spotHtml, /pl-new-dot/);

  const cardHtml = pulseApp.renderBoardCardHtml(sampleBoards[0], { unreadSet: new Set(['db-6']) });
  assert.match(cardHtml, /id="pl-board-douban_screen"/);
  assert.doesNotMatch(cardHtml, /javascript:alert/);
  assert.doesNotMatch(cardHtml, /data-pl-item-toggle/);
  assert.match(cardHtml, /pl-item__meta--score/);
  assert.match(cardHtml, /pl-item__popover--up/);
  assert.match(cardHtml, /aria-describedby="pl-tip-db-1"/);
  assert.match(cardHtml, /id="pl-tip-db-1"/);

  // Controller state machine test (compact <-> digest density + unread clearing + brief copy)
  function makeClassList(initial = []) {
    const set = new Set(initial);
    return {
      add(c) { set.add(c); },
      remove(c) { set.delete(c); },
      toggle(c, force) {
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
      textContent: attrs.textContent || '',
      innerHTML: '',
      classList: makeClassList(attrs.classes || []),
      addEventListener(type, fn) { listeners[type] = fn; },
      dispatch(type, extra = {}) { if (listeners[type]) listeners[type](extra); },
      getAttribute(k) { return attrMap[k] ?? null; },
      setAttribute(k, v) { attrMap[k] = String(v); }
    };
  }

  const storage = new Map([['sohod.pulse.seen.v2', JSON.stringify(['db-1', 'db-2', 'db-3', 'db-4', 'db-5'])]]);
  let copiedText = '';

  const spotEl = makeStubEl();
  const gridEl = makeStubEl();
  const compactBtn = makeStubEl({ 'data-pl-density': 'compact', classes: ['is-active'] });
  const digestBtn = makeStubEl({ 'data-pl-density': 'digest' });
  const unreadFilterBtn = makeStubEl({ hidden: true });
  const unreadCountEl = makeStubEl();
  const markReadBtn = makeStubEl({ hidden: true });
  const copyBtn = makeStubEl();
  const copyLabel = makeStubEl({ textContent: '复制速报' });

  const rootListeners = {};
  const rootAttrs = { 'data-density': 'compact' };
  const rootEl = {
    setAttribute(k, v) { rootAttrs[k] = String(v); },
    getAttribute(k) { return rootAttrs[k] ?? null; },
    addEventListener(type, fn) { rootListeners[type] = fn; },
    querySelector(sel) {
      const map = {
        '[data-pl-spotlights]': spotEl,
        '[data-pl-grid]': gridEl,
        '[data-pl-unread-filter]': unreadFilterBtn,
        '[data-pl-unread-count]': unreadCountEl,
        '[data-pl-mark-read]': markReadBtn,
        '[data-pl-copy-brief]': copyBtn,
        '[data-pl-copy-label]': copyLabel
      };
      return map[sel] || null;
    },
    querySelectorAll(sel) {
      if (sel === '[data-pl-density]') return [compactBtn, digestBtn];
      return [];
    }
  };

  const doc = {
    readyState: 'complete',
    querySelector(sel) { return sel === '[data-pulse-radar]' ? rootEl : null; },
    getElementById(id) {
      if (id === 'pulse-radar-data') {
        return { textContent: JSON.stringify({ as_of: '2027-01-02', spotlights: sampleSpotlights, boards: sampleBoards }) };
      }
      return null;
    }
  };

  const timers = [];
  const winListeners = {};
  const sandbox = {
    module: { exports: {} },
    exports: {},
    window: {
      addEventListener(type, fn) { winListeners[type] = fn; }
    },
    localStorage: {
      getItem(k) { return storage.has(k) ? storage.get(k) : null; },
      setItem(k, v) { storage.set(k, String(v)); }
    },
    navigator: {
      clipboard: {
        writeText(t) { copiedText = t; return Promise.resolve(); }
      }
    },
    setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; },
    clearTimeout() {}
  };
  vm.runInNewContext(readFile('assets/js/pulse-radar.js'), sandbox);
  sandbox.module.exports.initPulsePage(doc);

  assert.equal(unreadCountEl.textContent, '1');
  assert.equal(rootEl.getAttribute('data-density'), 'compact');

  // Leaving before 5s timer MUST NOT auto-mark unread items as seen
  if (winListeners.pagehide) winListeners.pagehide();
  assert.ok(!JSON.parse(storage.get('sohod.pulse.seen.v2')).includes('db-6'));
  // After 5s dwell timer fires, pagehide advances seen baseline automatically
  const dwellTimer = timers.find((t) => t.ms === 5000);
  assert.ok(dwellTimer);
  dwellTimer.fn();
  winListeners.pagehide();
  assert.ok(JSON.parse(storage.get('sohod.pulse.seen.v2')).includes('db-6'));
  // Reset storage for subsequent twin-node click test
  storage.set('sohod.pulse.seen.v2', JSON.stringify(['db-1', 'db-2', 'db-3', 'db-4', 'db-5']));

  // Switch to digest mode
  digestBtn.dispatch('click');
  assert.equal(rootEl.getAttribute('data-density'), 'digest');
  assert.equal(JSON.parse(storage.get('sohod.pulse.density.v2')), 'digest');

  // Copy brief includes 今日焦点
  copyBtn.dispatch('click');
  await Promise.resolve();
  assert.match(copiedText, /▋ 今日焦点/);
  assert.equal(copyLabel.textContent, '已复制');

  // Single-item click clears twin unread nodes across BOTH spotlight card & board row
  let spotDotRemoved = false;
  let rowDotRemoved = false;
  const twinSpotNode = makeStubEl({ 'data-pl-item-id': 'db-6', classes: ['is-unread'] });
  twinSpotNode.querySelector = (s) => (s === '.pl-new-dot' ? { remove() { spotDotRemoved = true; } } : null);
  const twinRowNode = makeStubEl({ 'data-pl-item-id': 'db-6', classes: ['is-unread'] });
  twinRowNode.querySelector = (s) => (s === '.pl-new-dot' ? { remove() { rowDotRemoved = true; } } : null);
  rootEl.querySelectorAll = (sel) => {
    if (sel === '[data-pl-density]') return [compactBtn, digestBtn];
    if (sel === '[data-pl-item-id]') return [twinSpotNode, twinRowNode];
    return [];
  };
  rootListeners.click({
    target: {
      closest(sel) {
        return sel === '[data-pl-item-id]' ? twinSpotNode : null;
      }
    }
  });
  assert.equal(spotDotRemoved, true);
  assert.equal(rowDotRemoved, true);
  assert.equal(twinSpotNode.classList.contains('is-unread'), false);
  assert.equal(twinRowNode.classList.contains('is-unread'), false);
  assert.equal(unreadCountEl.textContent, '0');
  assert.equal(markReadBtn.hidden, true);
});

test('pulse V2 route, navigation pin, homepage, about, footer, search index, styles, and workflow are wired cleanly', () => {
  const page = readFile('pulse/index.html');
  assert.match(page, /permalink: \/pulse\//);
  assert.match(page, /data-pulse-radar/);
  assert.match(page, /data-pl-spotlights/);
  assert.match(page, /data-pl-density="compact"/);
  assert.match(page, /data-pl-density="digest"/);
  assert.doesNotMatch(page, /data-pl-search/);
  assert.doesNotMatch(page, /hs-source-note/);

  const nav = readNavigation();
  const pulseNav = nav.find((item) => item.url === '/pulse/');
  assert.ok(pulseNav, 'missing /pulse/ in _config.yml navigation');
  assert.equal(pulseNav.name, '风向');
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
