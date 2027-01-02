#!/usr/bin/env node
/**
 * 同步全网「风向」八宫格极净热议看板（_data/pulse_radar.json）
 *
 * 8 大免登录高稳中文信源（每格精选 Top 6，共 48 条）：
 *   1. v2ex        — V2EX 真人热议（并发聚合 hot/latest/核心节点，硬过滤推广/交易/抽奖水帖）
 *   2. sspai       — 少数派（数字生活与效率深度体验）
 *   3. solidot     — 奇客 Solidot（开源极客与前沿科学奇闻）
 *   4. huxiu       — 虎嗅商业（商业江湖、消费账本与产业内幕，自动剥离转载套话）
 *   5. zhihu       — 知乎硬核好问（知乎日报科普与通识真问题，latest + before 补齐 6 条）
 *   6. weread      — 微信读书飙升榜（实时热读飙升图书，原生 MD5 直达网页详情页）
 *   7. douban_book — 豆瓣热门书评（深度长书评，清洗 Draft.js JSON 乱码，同书限 1 篇防刷屏）
 *   8. douban_movie— 豆瓣热门影评（院线与流媒体长影评，优选力荐/推荐/客观长评，同片限 1 篇）
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_OUTPUT_PATH = path.join(ROOT, '_data', 'pulse_radar.json');
const REQUEST_TIMEOUT_MS = 12000;
export const ITEMS_PER_BOARD = 6;

export const CATEGORIES = [
  { id: 'geek', name: '极客与职场', icon: 'terminal' },
  { id: 'biz', name: '商业与好问', icon: 'lightbulb' },
  { id: 'culture', name: '读书与书影', icon: 'auto_stories' }
];

export const BOARD_SPECS = [
  {
    id: 'v2ex',
    name: 'V2EX 热议',
    subtitle: '程序员、职场与创造者真实讨论',
    category: 'geek',
    icon: 'forum',
    tone: 'blue',
    home_url: 'https://www.v2ex.com/'
  },
  {
    id: 'sspai',
    name: '少数派',
    subtitle: '数字生活、效率方法与深度体验',
    category: 'geek',
    icon: 'explore',
    tone: 'coral',
    home_url: 'https://sspai.com/'
  },
  {
    id: 'solidot',
    name: '奇客 Solidot',
    subtitle: '开源极客、硬核科学与前沿奇闻',
    category: 'geek',
    icon: 'memory',
    tone: 'emerald',
    home_url: 'https://www.solidot.org/'
  },
  {
    id: 'huxiu',
    name: '虎嗅商业',
    subtitle: '商业江湖、消费账本与产业观察',
    category: 'biz',
    icon: 'storefront',
    tone: 'amber',
    home_url: 'https://www.huxiu.com/'
  },
  {
    id: 'zhihu',
    name: '知乎硬核好问',
    subtitle: '去情绪引战的通识与科普真问题',
    category: 'biz',
    icon: 'lightbulb',
    tone: 'blue',
    home_url: 'https://daily.zhihu.com/'
  },
  {
    id: 'weread',
    name: '微信读书飙升',
    subtitle: '当下正在飙升热读的书籍风向',
    category: 'culture',
    icon: 'menu_book',
    tone: 'violet',
    home_url: 'https://weread.qq.com/'
  },
  {
    id: 'douban_book',
    name: '豆瓣热门书评',
    subtitle: '近期高价值长书评与阅读切面',
    category: 'culture',
    icon: 'auto_stories',
    tone: 'emerald',
    home_url: 'https://book.douban.com/review/best/'
  },
  {
    id: 'douban_movie',
    name: '豆瓣热门影评',
    subtitle: '近期热映与流媒体深度影评',
    category: 'culture',
    icon: 'movie',
    tone: 'coral',
    home_url: 'https://movie.douban.com/review/best/'
  }
];

const V2EX_BLOCKED_NODES = new Set([
  'promotions',
  'all4all',
  'deals',
  'free',
  'cv',
  'jobs',
  'outsourcing',
  'flamewar',
  'chamber',
  'solana',
  'bitcoin',
  'crypto',
  'ton',
  'web3',
  'aff',
  'invite',
  'lottery',
  'tuan'
]);

const V2EX_SPAM_RE =
  /抽奖|送码|送兑换码|送激活码|送会员|发码|评论送|回帖送|盖楼|免费领|白嫖额度|送\s*\$?\d+\s*(?:刀|额度|美元|USD)|邀请码|返利|拼车|合租|出个|出一台|收一台|明盘|包邮|走闲鱼|闲鱼链接|机场推荐|求推荐梯子|VPN\s*推荐|代充|接单|外包私活/i;

const GENERIC_AD_NOISE_RE =
  /限时特惠|领券立减|券后价|满减大促|派商店大促|峰会购票|付费报告购买|买一送一|直播带货|官方旗舰店/i;

function safeCodePoint(code) {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return '';
  if (code >= 0xd800 && code <= 0xdfff) return '';
  return String.fromCodePoint(code);
}

export function decodeEntities(raw) {
  if (!raw) return '';
  return String(raw)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

export function stripHtml(raw) {
  if (!raw) return '';
  // First unwrap CDATA & HTML entities (handles double-escaped RSS descriptions like SSPai)
  const once = decodeEntities(raw).replace(/<[^>]+>/g, ' ');
  return decodeEntities(once)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function safeHttpUrl(raw) {
  if (!raw) return '';
  const cleaned = decodeEntities(String(raw)).trim();
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(cleaned)) return '';
  return cleaned;
}

export function truncateClean(text, maxLen = 110) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen - 1).trimEnd() + '…';
}

export function formatShanghaiDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function formatShortTime(epochSec) {
  const sec = Number(epochSec);
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const ms = sec > 1e12 ? sec : sec * 1000;
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  })
    .format(new Date(ms))
    .replace(/\//g, '-');
}

/**
 * 微信读书网页版 bookDetail/{hash} 官方 MD5 编码（零外部依赖，支持数字与字母混合 bookId）
 */
export function encodeWereadBookId(bookId) {
  const id = String(bookId || '').trim();
  if (!id) return '';
  const hash = crypto.createHash('md5').update(id).digest('hex');
  let str = hash.slice(0, 3);
  let type;
  let sub;
  if (/^\d+$/.test(id)) {
    type = '3';
    sub = [];
    for (let i = 0; i < id.length; i += 9) {
      sub.push(parseInt(id.slice(i, i + 9), 10).toString(16));
    }
  } else {
    type = '4';
    sub = [Buffer.from(id, 'utf8').toString('hex')];
  }
  str += type + '2' + hash.slice(-2);
  for (let i = 0; i < sub.length; i++) {
    const hexLen = sub[i].length.toString(16).padStart(2, '0');
    str += hexLen + sub[i];
    if (i < sub.length - 1) str += 'g';
  }
  if (str.length < 20) {
    str += hash.slice(0, 20 - str.length);
  }
  str += crypto.createHash('md5').update(str).digest('hex').slice(0, 3);
  return str;
}

/**
 * 1. 解析 V2EX 多源聚合话题列表
 */
export function parseV2exTopics(topicLists = [], limit = ITEMS_PER_BOARD) {
  const byId = new Map();
  for (const list of topicLists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || !item.id || !item.title) continue;
      const prev = byId.get(item.id);
      if (!prev || Number(item.replies || 0) >= Number(prev.replies || 0)) {
        byId.set(item.id, item);
      }
    }
  }

  const candidates = [];
  const seenTitles = new Set();

  for (const t of byId.values()) {
    const nodeName = String(t.node?.name || '').toLowerCase();
    const nodeTitle = stripHtml(t.node?.title || '');
    if (V2EX_BLOCKED_NODES.has(nodeName)) continue;

    const title = stripHtml(t.title);
    const rawContent = String(t.content || '')
      .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
      .replace(/https?:\/\/[^\s)]+/g, '')
      .replace(/[`#*>-]+/g, ' ');
    const summary = truncateClean(stripHtml(rawContent), 115);

    if (!title || seenTitles.has(title)) continue;
    if (V2EX_SPAM_RE.test(title) || V2EX_SPAM_RE.test(summary)) continue;

    const rawUrl = safeHttpUrl(String(t.url || '').split('#')[0]) || `https://www.v2ex.com/t/${encodeURIComponent(t.id)}`;
    const replies = Math.max(0, Number(t.replies) || 0);
    seenTitles.add(title);

    candidates.push({
      id: `v2ex-${t.id}`,
      title,
      url: rawUrl,
      badge: nodeTitle || '热议',
      metric: replies > 0 ? `${replies} 回复` : '新帖',
      summary,
      replies,
      created: Number(t.created) || 0
    });
  }

  candidates.sort((a, b) => b.replies - a.replies || b.created - a.created);

  return candidates.slice(0, limit).map(({ replies: _r, created: _c, ...rest }) => rest);
}

/**
 * 清洗虎嗅导语里的「本文来自微信公众号：xxx，作者：xxx，头图来自：xxx」套话前缀
 */
export function cleanHuxiuSummary(rawHtml) {
  const paragraphs = decodeEntities(rawHtml || '')
    .split(/<\/p>|<br\s*\/?>|\n+/i)
    .map((chunk) => stripHtml(chunk))
    .filter(Boolean);

  const bodyLines = paragraphs.filter(
    (line) =>
      !/^(?:本文来自微信公众号|原文标题[：:]|头图来自[：:]|题图来自[：:]|(?:作者|文|编辑|出品)\s*[|｜:：/])/i.test(line)
  );

  let text = (bodyLines.length > 0 ? bodyLines.join(' ') : paragraphs.join(' '))
    .replace(/^本文来自微信公众号[：:]\s*(?:《[^》]*》|[^，,。\s])+(?:[，,]\s*(?:作者|编辑|原文标题|题图|头图(?:来自)?)[：:]\s*(?:《[^》]*》|[^，,。\s])+)*[，,。\s]*/i, '')
    .trim();
  return truncateClean(text, 115);
}

/**
 * 2-4. 通用 RSS 解析器（少数派 / Solidot / 虎嗅）
 */
export function parseRssBoardItems(xml, boardId, limit = ITEMS_PER_BOARD) {
  const blocks = String(xml || '').match(/<item\b[\s\S]*?<\/item>/gi) || [];
  const out = [];
  const seen = new Set();

  for (const block of blocks) {
    const rawTitle = (block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const rawLink =
      (block.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] ||
      (block.match(/<guid[^>]*>(https?:\/\/[\s\S]*?)<\/guid>/i) || [])[1] ||
      '';
    const rawDesc = (block.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || '';
    const rawAuthor =
      (block.match(/<author>([\s\S]*?)<\/author>/i) || [])[1] ||
      (block.match(/<dc:creator>([\s\S]*?)<\/dc:creator>/i) || [])[1] ||
      '';
    const rawDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || '';

    const title = stripHtml(rawTitle);
    let url = safeHttpUrl(stripHtml(rawLink));
    if (boardId === 'huxiu' && url) {
      url = url.replace(/\?f=rss$/i, '');
    }
    if (!title || !url || seen.has(title) || GENERIC_AD_NOISE_RE.test(title)) continue;
    seen.add(title);

    let summary = '';
    if (boardId === 'huxiu') {
      summary = cleanHuxiuSummary(rawDesc);
    } else if (boardId === 'sspai') {
      const cleaned = stripHtml(rawDesc)
        .replace(/^Matrix\s*首页推荐\s*Matrix\s*是少数派的写作社区，我们主张分享真实的产品体验，有实用价值的经验与思考。\s*/i, '')
        .replace(/^☕️?\s*TL;DR\s*/i, '')
        .replace(/\s*查看全文\s*$/i, '');
      summary = truncateClean(cleaned, 115);
    } else {
      summary = truncateClean(stripHtml(rawDesc), 115);
    }

    const ts = rawDate ? Math.floor(Date.parse(decodeEntities(rawDate).trim()) / 1000) : 0;
    const author = truncateClean(stripHtml(rawAuthor), 14);
    const badge =
      boardId === 'sspai'
        ? author || '精选'
        : boardId === 'solidot'
          ? '极客奇闻'
          : '商业观察';
    const metric = ts > 0 ? formatShortTime(ts) : '';

    const slugSeed = crypto.createHash('md5').update(url).digest('hex').slice(0, 8);
    out.push({
      id: `${boardId}-${slugSeed}`,
      title,
      url,
      badge,
      metric,
      summary
    });
    if (out.length >= limit) break;
  }

  return out;
}

/**
 * 5. 解析知乎日报（合并 latest + before 补足 6 条硬核科普好问）
 */
export function parseZhihuDailyStories(payloads = [], limit = ITEMS_PER_BOARD) {
  const out = [];
  const seenIds = new Set();
  const seenTitles = new Set();

  for (const payload of payloads) {
    const stories = Array.isArray(payload?.stories) ? payload.stories : [];
    for (const s of stories) {
      if (!s || !s.title) continue;
      const id = String(s.id || '');
      const title = stripHtml(s.title);
      if (!title || (id && seenIds.has(id)) || seenTitles.has(title)) continue;
      if (GENERIC_AD_NOISE_RE.test(title)) continue;

      const url = safeHttpUrl(s.url) || (id ? `https://daily.zhihu.com/story/${encodeURIComponent(id)}` : '');
      if (!url) continue;

      if (id) seenIds.add(id);
      seenTitles.add(title);

      const hint = stripHtml(s.hint || '');
      const hintParts = hint.split(/\s*[·•]\s*/).filter(Boolean);
      const author = hintParts[0] || '知乎精选';
      const readTime = hintParts[1] || '';

      out.push({
        id: `zhihu-${id || out.length + 1}`,
        title,
        url,
        badge: truncateClean(author, 14),
        metric: readTime,
        summary: ''
      });

      if (out.length >= limit) return out;
    }
  }

  return out;
}

/**
 * 6. 解析微信读书实时飙升榜
 */
export function parseWereadBooks(payload, limit = ITEMS_PER_BOARD) {
  const books = Array.isArray(payload?.books) ? payload.books : [];
  const out = [];
  const seen = new Set();

  for (const entry of books) {
    const info = entry?.bookInfo;
    if (!info || !info.title || !info.bookId) continue;

    const rawTitle = stripHtml(info.title);
    if (!rawTitle || seen.has(rawTitle)) continue;
    seen.add(rawTitle);

    const encodedId = encodeWereadBookId(info.bookId);
    const url = encodedId
      ? `https://weread.qq.com/web/bookDetail/${encodedId}`
      : 'https://weread.qq.com/';

    const author = truncateClean(stripHtml(info.author || ''), 14) || '微信读书';
    const ratingNum = Number(info.newRating);
    const ratingPct = Number.isFinite(ratingNum) && ratingNum > 0 ? `${(ratingNum / 10).toFixed(1)}%` : '';
    const readingCount = Number(entry.readingCount) || 0;

    const metricParts = [];
    if (ratingPct) metricParts.push(`好评 ${ratingPct}`);
    if (readingCount > 0) metricParts.push(`${readingCount}人在读`);

    out.push({
      id: `weread-${String(info.bookId)}`,
      title: rawTitle,
      url,
      badge: author,
      metric: metricParts.join(' · '),
      summary: truncateClean(stripHtml(info.intro || ''), 115)
    });

    if (out.length >= limit) break;
  }

  return out;
}

/**
 * 从豆瓣 RSS <description> 中干净提取评级与正文（剥离 Draft.js 原始 JSON / entityMap 乱码）
 */
export function extractDoubanReviewMeta(rawDesc) {
  const decoded = decodeEntities(rawDesc || '');
  const ratingMatch = decoded.match(/评价:\s*(力荐|推荐|还行|较差|很差)/);
  const rating = ratingMatch ? ratingMatch[1] : '';

  let bodyText = '';
  let truncatedByFeed = false;
  const draftMatch = decoded.match(/\{\s*"(?:blocks|entityMap)"/);
  const jsonStart = draftMatch ? draftMatch.index : -1;
  if (jsonStart !== -1) {
    const jsonSlice = decoded.slice(jsonStart);
    const segments = [];
    const textKeyRe = /"text"\s*:\s*"((?:\\.|[^"\\])*)("|$)/g;
    let match;
    while ((match = textKeyRe.exec(jsonSlice)) !== null) {
      const rawCapture = match[1];
      const closedQuote = match[2] === '"';
      if (!closedQuote || /(?:\.\.\.|…)\s*$/.test(rawCapture)) {
        truncatedByFeed = true;
      }
      let piece = rawCapture
        .replace(/\s*(?:\.\.\.|…)?\s*$/, '')
        .replace(/\\u[0-9a-fA-F]{0,3}$/, '')
        .replace(/\\+$/, '');
      try {
        piece = JSON.parse(`"${piece}"`);
      } catch {
        piece = piece
          .replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
          .replace(/\\u[0-9a-fA-F]{0,3}/g, '')
          .replace(/\\n/g, ' ')
          .replace(/\\"/g, '"');
      }
      const cleaned = piece.replace(/https?:\/\/[^\s]+/g, '').replace(/\s+/g, ' ').trim();
      if (cleaned && !/^(?:作者|出处|原载于)[：:]/.test(cleaned)) {
        segments.push(cleaned);
      }
    }
    bodyText = segments.join(' ');
  } else {
    const afterRating = ratingMatch
      ? decoded.slice(decoded.indexOf(ratingMatch[0]) + ratingMatch[0].length)
      : decoded;
    bodyText = stripHtml(afterRating);
  }

  let excerpt = truncateClean(bodyText, 110);
  if (excerpt && truncatedByFeed && !/[。！？!?…]$/.test(excerpt)) {
    excerpt = excerpt.replace(/[，,、；;：:\s]+$/, '') + '…';
  }

  return {
    rating,
    excerpt
  };
}

const DOUBAN_RATING_SCORE = {
  力荐: 5,
  推荐: 4,
  还行: 3,
  较差: 2,
  很差: 1
};

/**
 * 7-8. 解析豆瓣热门长书评 / 长影评（同书/同片最多保留 1 篇防刷屏，过滤一星纯情绪骂战帖）
 */
export function parseDoubanReviews(xml, kind = 'book', limit = ITEMS_PER_BOARD) {
  const blocks = String(xml || '').match(/<item\b[\s\S]*?<\/item>/gi) || [];
  const parsed = [];

  for (const block of blocks) {
    const rawTitle = (block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const rawLink = (block.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '';
    const rawDesc = (block.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || '';
    const rawCreator = (block.match(/<dc:creator>([\s\S]*?)<\/dc:creator>/i) || [])[1] || '';

    const fullTitle = stripHtml(rawTitle);
    const url = safeHttpUrl(stripHtml(rawLink));
    if (!fullTitle || !url) continue;

    // 拆分 "评论标题 (评论: 作品名)"
    let reviewTitle = fullTitle;
    let subject = '';
    const subjectMatch = fullTitle.match(/^(.*?)\s*\(评论:\s*(.+)\)\s*$/);
    if (subjectMatch) {
      reviewTitle = subjectMatch[1].trim() || fullTitle;
      subject = subjectMatch[2].trim();
    }

    const creator = truncateClean(stripHtml(rawCreator), 12);
    const { rating, excerpt } = extractDoubanReviewMeta(rawDesc);
    const score = DOUBAN_RATING_SCORE[rating] || 3;

    parsed.push({
      reviewTitle,
      subject,
      url,
      creator,
      rating,
      score,
      excerpt
    });
  }

  // 优先展示有实质观点（力荐/推荐/还行）且带有效正文摘要的长评；若不足 6 篇再回退补齐
  const qualityFirst = [
    ...parsed.filter((x) => x.score >= 3),
    ...parsed.filter((x) => x.score < 3)
  ];

  const out = [];
  const seenSubjects = new Set();
  const seenUrls = new Set();

  // 第一轮：同一部书/电影最多占 1 个坑，保证 6 条覆盖 6 部不同作品
  for (const item of qualityFirst) {
    if (seenUrls.has(item.url)) continue;
    const subjKey = item.subject.toLowerCase();
    if (subjKey && seenSubjects.has(subjKey)) continue;
    seenUrls.add(item.url);
    if (subjKey) seenSubjects.add(subjKey);
    out.push(item);
    if (out.length >= limit) break;
  }

  // 若不同作品不足 6 部，允许补齐剩余高分评论
  if (out.length < limit) {
    for (const item of qualityFirst) {
      if (seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      out.push(item);
      if (out.length >= limit) break;
    }
  }

  return out.map((item) => {
    const idMatch = item.url.match(/\/review\/(\d+)/);
    const revId = idMatch ? idMatch[1] : crypto.createHash('md5').update(item.url).digest('hex').slice(0, 8);
    const badge = item.subject ? `《${truncateClean(item.subject, 14)}》` : kind === 'book' ? '书评' : '影评';
    const metric = item.rating || (item.creator ? `@${item.creator}` : '');
    return {
      id: `douban-${kind}-${revId}`,
      title: item.reviewTitle,
      url: item.url,
      badge,
      metric,
      summary: item.excerpt || ''
    };
  });
}

async function fetchText(url, headers = {}, fetchImpl = globalThis.fetch) {
  const res = await fetchImpl(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      ...headers
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} (${url})`);
  return res.text();
}

async function fetchJson(url, fetchImpl = globalThis.fetch) {
  const text = await fetchText(url, { Accept: 'application/json' }, fetchImpl);
  return JSON.parse(text);
}

function readExisting(outputPath) {
  if (!fs.existsSync(outputPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(outputPath, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * 合并单板块新旧条目：新数据优先，当部分降级返回 1..5 条时从历史已核验条目去重回填至 limit
 */
export function mergeBoardItems(freshItems = [], prevItems = [], limit = ITEMS_PER_BOARD) {
  const fresh = Array.isArray(freshItems) ? freshItems.filter((x) => x && x.title && x.url) : [];
  const prev = Array.isArray(prevItems) ? prevItems.filter((x) => x && x.title && x.url) : [];
  if (fresh.length === 0) return prev.slice(0, limit);
  if (fresh.length >= limit) return fresh.slice(0, limit);

  const merged = [];
  const seenIds = new Set();
  const seenUrls = new Set();
  const seenTitles = new Set();

  for (const item of [...fresh, ...prev]) {
    const idKey = String(item.id || '');
    const urlKey = String(item.url || '').toLowerCase();
    const titleKey = String(item.title || '').trim().toLowerCase();
    if ((idKey && seenIds.has(idKey)) || (urlKey && seenUrls.has(urlKey)) || (titleKey && seenTitles.has(titleKey))) {
      continue;
    }
    if (idKey) seenIds.add(idKey);
    if (urlKey) seenUrls.add(urlKey);
    if (titleKey) seenTitles.add(titleKey);
    merged.push(item);
    if (merged.length >= limit) break;
  }

  return merged;
}

export function buildPulseSnapshot(boardItemsMap = {}, { existing = null, now = new Date(), offline = false, warnings = [] } = {}) {
  const prevBoards = new Map(
    (Array.isArray(existing?.boards) ? existing.boards : []).map((b) => [b.id, b])
  );

  let hasAnyFresh = false;
  const boards = BOARD_SPECS.map((spec) => {
    const freshItems = Array.isArray(boardItemsMap[spec.id]) ? boardItemsMap[spec.id] : [];
    const prev = prevBoards.get(spec.id);
    const useFresh = freshItems.length > 0;
    if (useFresh) hasAnyFresh = true;
    const items = mergeBoardItems(freshItems, prev?.items, ITEMS_PER_BOARD);

    return {
      ...spec,
      updated_at: useFresh ? now.toISOString() : prev?.updated_at || now.toISOString(),
      items
    };
  });

  const stripBoardTimestamps = (list) => list.map(({ updated_at: _bu, ...rest }) => rest);
  const prevComparableBoards = Array.isArray(existing?.boards)
    ? JSON.stringify(stripBoardTimestamps(existing.boards))
    : '';
  const nextComparableBoards = JSON.stringify(stripBoardTimestamps(boards));
  const boardsChanged = prevComparableBoards !== nextComparableBoards;

  const preserveAsOf = Boolean(existing?.as_of && (offline || !hasAnyFresh || !boardsChanged));
  const totalItems = boards.reduce((sum, b) => sum + b.items.length, 0);
  const activeBoards = boards.filter((b) => b.items.length > 0).length;

  return {
    schema_version: 1,
    as_of: preserveAsOf ? existing.as_of : formatShanghaiDate(now),
    updated_at: now.toISOString(),
    summary: {
      total_boards: boards.length,
      active_boards: activeBoards,
      total_items: totalItems,
      items_per_board: ITEMS_PER_BOARD
    },
    categories: CATEGORIES,
    boards,
    warnings
  };
}

export function stripVolatileFields(snapshot) {
  if (!snapshot) return null;
  const { updated_at: _u, warnings: _w, boards = [], ...rest } = snapshot;
  return {
    ...rest,
    boards: boards.map(({ updated_at: _bu, ...bRest }) => bRest)
  };
}

export function isMateriallyEqual(a, b) {
  if (!a || !b) return false;
  return JSON.stringify(stripVolatileFields(a)) === JSON.stringify(stripVolatileFields(b));
}

export async function syncPulseRadar({
  force = false,
  offline = false,
  outputPath = DEFAULT_OUTPUT_PATH,
  now = new Date(),
  fetchImpl = globalThis.fetch
} = {}) {
  const existing = readExisting(outputPath);
  const warnings = [];
  const boardItemsMap = {};

  if (!offline) {
    const [
      v2HotRes,
      v2LatestRes,
      v2CareerRes,
      v2ProgRes,
      v2CreateRes,
      v2InvestRes,
      sspaiRes,
      solidotRes,
      huxiuRes,
      zhLatestRes,
      wereadRes,
      dbBookRes,
      dbMovieRes
    ] = await Promise.allSettled([
      fetchJson('https://www.v2ex.com/api/topics/hot.json', fetchImpl),
      fetchJson('https://www.v2ex.com/api/topics/latest.json', fetchImpl),
      fetchJson('https://www.v2ex.com/api/topics/show.json?node_name=career', fetchImpl),
      fetchJson('https://www.v2ex.com/api/topics/show.json?node_name=programmer', fetchImpl),
      fetchJson('https://www.v2ex.com/api/topics/show.json?node_name=create', fetchImpl),
      fetchJson('https://www.v2ex.com/api/topics/show.json?node_name=invest', fetchImpl),
      fetchText('https://sspai.com/feed', {}, fetchImpl),
      fetchText('https://www.solidot.org/index.rss', {}, fetchImpl),
      fetchText('https://rss.huxiu.com/', {}, fetchImpl),
      fetchJson('https://news-at.zhihu.com/api/4/news/latest', fetchImpl),
      fetchJson('https://weread.qq.com/web/bookListInCategory/rising?rank=1', fetchImpl),
      fetchText('https://www.douban.com/feed/review/book', {}, fetchImpl),
      fetchText('https://www.douban.com/feed/review/movie', {}, fetchImpl)
    ]);

    // 1. V2EX
    const v2Lists = [];
    for (const [label, res] of [
      ['V2EX_HOT', v2HotRes],
      ['V2EX_LATEST', v2LatestRes],
      ['V2EX_CAREER', v2CareerRes],
      ['V2EX_PROG', v2ProgRes],
      ['V2EX_CREATE', v2CreateRes],
      ['V2EX_INVEST', v2InvestRes]
    ]) {
      if (res.status === 'fulfilled') v2Lists.push(res.value);
      else warnings.push(`${label}: ${res.reason?.message}`);
    }
    if (v2Lists.length > 0) {
      boardItemsMap.v2ex = parseV2exTopics(v2Lists, ITEMS_PER_BOARD);
    }

    // 2. 少数派
    if (sspaiRes.status === 'fulfilled') {
      boardItemsMap.sspai = parseRssBoardItems(sspaiRes.value, 'sspai', ITEMS_PER_BOARD);
    } else {
      warnings.push(`SSPAI: ${sspaiRes.reason?.message}`);
    }

    // 3. Solidot
    if (solidotRes.status === 'fulfilled') {
      boardItemsMap.solidot = parseRssBoardItems(solidotRes.value, 'solidot', ITEMS_PER_BOARD);
    } else {
      warnings.push(`SOLIDOT: ${solidotRes.reason?.message}`);
    }

    // 4. 虎嗅
    if (huxiuRes.status === 'fulfilled') {
      boardItemsMap.huxiu = parseRssBoardItems(huxiuRes.value, 'huxiu', ITEMS_PER_BOARD);
    } else {
      warnings.push(`HUXIU: ${huxiuRes.reason?.message}`);
    }

    // 5. 知乎日报（先按有效过滤条数判定，若不足 6 条最多向前追补 2 日）
    if (zhLatestRes.status === 'fulfilled') {
      const zhPayloads = [zhLatestRes.value];
      let parsedZh = parseZhihuDailyStories(zhPayloads, ITEMS_PER_BOARD);
      let cursorDate = String(zhLatestRes.value?.date || '');
      let hops = 0;
      while (parsedZh.length < ITEMS_PER_BOARD && /^\d{8}$/.test(cursorDate) && hops < 2) {
        hops += 1;
        try {
          const prevPayload = await fetchJson(`https://news-at.zhihu.com/api/4/news/before/${cursorDate}`, fetchImpl);
          zhPayloads.push(prevPayload);
          parsedZh = parseZhihuDailyStories(zhPayloads, ITEMS_PER_BOARD);
          const nextDate = String(prevPayload?.date || '');
          if (!nextDate || nextDate === cursorDate) break;
          cursorDate = nextDate;
        } catch (err) {
          warnings.push(`ZHIHU_BEFORE: ${err?.message}`);
          break;
        }
      }
      boardItemsMap.zhihu = parsedZh;
    } else {
      warnings.push(`ZHIHU: ${zhLatestRes.reason?.message}`);
    }

    // 6. 微信读书飙升榜
    if (wereadRes.status === 'fulfilled') {
      boardItemsMap.weread = parseWereadBooks(wereadRes.value, ITEMS_PER_BOARD);
    } else {
      warnings.push(`WEREAD: ${wereadRes.reason?.message}`);
    }

    // 7. 豆瓣热门书评
    if (dbBookRes.status === 'fulfilled') {
      boardItemsMap.douban_book = parseDoubanReviews(dbBookRes.value, 'book', ITEMS_PER_BOARD);
    } else {
      warnings.push(`DOUBAN_BOOK: ${dbBookRes.reason?.message}`);
    }

    // 8. 豆瓣热门影评
    if (dbMovieRes.status === 'fulfilled') {
      boardItemsMap.douban_movie = parseDoubanReviews(dbMovieRes.value, 'movie', ITEMS_PER_BOARD);
    } else {
      warnings.push(`DOUBAN_MOVIE: ${dbMovieRes.reason?.message}`);
    }
  } else if (!existing) {
    throw new Error(`Offline mode requires an existing snapshot at ${outputPath}`);
  }

  const snapshot = buildPulseSnapshot(boardItemsMap, { existing, now, offline, warnings });

  if (!force && isMateriallyEqual(existing, snapshot)) {
    console.log(`Pulse radar already up to date (${snapshot.as_of}, items=${snapshot.summary.total_items}).`);
    return { changed: false, snapshot, warnings };
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  console.log(
    `Synced pulse_radar.json (${snapshot.as_of}: boards=${snapshot.summary.active_boards}/${snapshot.summary.total_boards}, items=${snapshot.summary.total_items}).`
  );
  if (warnings.length > 0) {
    console.warn('Warnings:', warnings.join(' | '));
  }
  return { changed: true, snapshot, warnings };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const force = process.argv.includes('--force');
  const offline = process.argv.includes('--offline');
  syncPulseRadar({ force, offline }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
