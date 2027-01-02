#!/usr/bin/env node
/**
 * 同步全网「风向」V2 六宫格高信噪比看板（_data/pulse_radar.json）
 *
 * 首屏 3 张「今日焦点导读卡」（spotlights） + 6 大免登录高稳中文信源（每格 Top 6，共 36 条）：
 *   1. v2ex          — V2EX 热议（并发聚合 hot/latest/核心节点，硬过滤推广/交易/抽奖水帖）
 *   2. xueqiu        — 雪球热帖（公开访客会话拉取今日热门投资长帖与实盘讨论，过滤吸粉引流）
 *   3. huxiu         — 虎嗅商业（商业江湖、消费账本与产业观察，自动剥离转载套话）
 *   4. zhihu         — 知乎硬核好问（通识与硬核科普真问题，并发抓取详情提炼高赞回答核心结论）
 *   5. weread        — 微信读书飙升（当下飙升热读书籍，原生 MD5 直达网页详情页）
 *   6. douban_screen — 豆瓣高分影视（官方热门电影+新剧接口，硬筛近两年 ≥7.5 分佳作并附短评）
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
export const DOUBAN_MIN_RATE = 7.5;
export const FETCH_CONCURRENCY = 4;

export const BOARD_SPECS = [
  {
    id: 'v2ex',
    name: 'V2EX 热议',
    subtitle: '程序员、职场与创造者真实讨论',
    icon: 'forum',
    tone: 'blue',
    home_url: 'https://www.v2ex.com/'
  },
  {
    id: 'xueqiu',
    name: '雪球热帖',
    subtitle: '实盘复盘、公司深扒与多空激辩',
    icon: 'trending_up',
    tone: 'coral',
    home_url: 'https://www.xueqiu.com/today'
  },
  {
    id: 'huxiu',
    name: '虎嗅商业',
    subtitle: '商业江湖、消费账本与产业观察',
    icon: 'storefront',
    tone: 'amber',
    home_url: 'https://www.huxiu.com/'
  },
  {
    id: 'zhihu',
    name: '知乎硬核好问',
    subtitle: '去引战的通识与科普真问题',
    icon: 'lightbulb',
    tone: 'blue',
    home_url: 'https://daily.zhihu.com/'
  },
  {
    id: 'weread',
    name: '微信读书飙升',
    subtitle: '当下正在飙升热读的书籍风向',
    icon: 'menu_book',
    tone: 'violet',
    home_url: 'https://weread.qq.com/'
  },
  {
    id: 'douban_screen',
    name: '豆瓣高分影视',
    subtitle: '近期热映电影与新剧 · 硬筛 ≥7.5 分',
    icon: 'movie',
    tone: 'emerald',
    home_url: 'https://movie.douban.com/'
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

const XUEQIU_SPAM_RE =
  /加微|加\s*V|公众号[：:]|私信领|知识星球|付费专栏|免费领资料|直播间见|点击预约直播|吸粉一波|跟单群|带单/i;

const XUEQIU_TICKER_RE = /\$([^$()]{1,20})(?:\([A-Za-z0-9._-]+\))?\$/g;

/**
 * 2. 解析雪球今日热帖（支持无标题短长帖自动提炼「股票名：核心首句」标题，剥离重复代码标签与福利分隔符）
 */
export function parseXueqiuHotPosts(payload, limit = ITEMS_PER_BOARD) {
  const rows = Array.isArray(payload?.items) ? payload.items : Array.isArray(payload?.list) ? payload.list : [];
  const candidates = [];
  const seenIds = new Set();
  const seenTitles = new Set();

  for (const row of rows) {
    const st = row?.original_status || row;
    if (!st || !st.id) continue;
    const id = String(st.id);
    if (seenIds.has(id)) continue;

    // 提取股票标签 $长城汽车(02333)$ -> 长城汽车（同名 A/H 股去重）
    const rawDescHtml = String(st.description || st.text || '');
    const tickerNames = [];
    const seenTickers = new Set();
    rawDescHtml.replace(XUEQIU_TICKER_RE, (_, name) => {
      const cleanName = stripHtml(name);
      if (cleanName && !seenTickers.has(cleanName)) {
        seenTickers.add(cleanName);
        tickerNames.push(cleanName);
      }
      return '';
    });

    // 正文剥离股票代码串与分隔符套话
    const bodyClean = stripHtml(rawDescHtml.replace(XUEQIU_TICKER_RE, ' '))
      .replace(/^(?:文章末有福利|文末有福利|文末有彩蛋)\s*/i, '')
      .replace(/[+=*~—_-]{4,}/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const explicitTitle = stripHtml(st.title || '');
    if (XUEQIU_SPAM_RE.test(explicitTitle) || XUEQIU_SPAM_RE.test(bodyClean)) continue;

    let title = explicitTitle;
    let summarySource = bodyClean;
    if (!title) {
      if (!bodyClean) continue;
      const sentences = bodyClean.split(/(?<=[。！？!?；;])/).map((s) => s.trim()).filter(Boolean);
      const leadIdx = sentences.findIndex((s) => s.replace(/[。！？!?；;]+$/, '').length >= 8);
      const firstRaw = leadIdx >= 0 ? sentences[leadIdx].replace(/[。！？!?；;]+$/, '').trim() : bodyClean;
      const prefix = tickerNames[0] && !firstRaw.includes(tickerNames[0]) ? `${tickerNames[0]}：` : '';
      title = truncateClean(`${prefix}${firstRaw}`, 40);
      if (leadIdx >= 0 && sentences.length > leadIdx + 1) {
        summarySource = sentences.slice(leadIdx + 1).join(' ').trim();
      }
    }

    if (!title || seenTitles.has(title)) continue;

    const targetPath = String(st.target || '').trim();
    const url = targetPath.startsWith('/')
      ? `https://xueqiu.com${targetPath}`
      : safeHttpUrl(targetPath) || `https://xueqiu.com/${encodeURIComponent(st.user_id || 'status')}/${encodeURIComponent(id)}`;
    if (!safeHttpUrl(url)) continue;

    seenIds.add(id);
    seenTitles.add(title);

    const author = truncateClean(stripHtml(st.user?.screen_name || ''), 10);
    const replies = Math.max(0, Number(st.reply_count) || 0);
    const likes = Math.max(0, Number(st.like_count) || 0);
    const primaryBadge = tickerNames[0] || (author ? `@${author}` : '雪球热议');

    let summary = truncateClean(summarySource, 120);
    if (summary === title) summary = '';

    candidates.push({
      id: `xueqiu-${id}`,
      title,
      url,
      badge: primaryBadge,
      metric: replies > 0 ? `${replies} 评论 · ${likes} 赞` : `${likes} 赞`,
      compact_meta: replies > 0 ? `${replies}评` : likes > 0 ? `${likes}赞` : author || '热帖',
      summary,
      _heat: replies * 2 + likes
    });
  }

  candidates.sort((a, b) => b._heat - a._heat);
  return candidates.slice(0, limit).map(({ _heat: _h, ...clean }) => clean);
}

/**
 * 雪球标准公开访客握手：先请求 /today 获取匿名访客 Cookie，再拉取今日热帖 JSON
 */
async function fetchXueqiuHotPayload(fetchImpl = globalThis.fetch) {
  const landingRes = await fetchImpl('https://www.xueqiu.com/today', {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml'
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!landingRes.ok) {
    throw new Error(`HTTP ${landingRes.status} (xueqiu /today)`);
  }

  let cookieHeader = '';
  if (landingRes.headers && typeof landingRes.headers.getSetCookie === 'function') {
    cookieHeader = landingRes.headers
      .getSetCookie()
      .map((c) => String(c).split(';')[0].trim())
      .filter(Boolean)
      .join('; ');
  } else if (landingRes.headers && typeof landingRes.headers.get === 'function') {
    const raw = landingRes.headers.get('set-cookie') || '';
    cookieHeader = raw
      .split(/,(?=\s*[a-zA-Z0-9_]+=)/)
      .map((c) => c.split(';')[0].trim())
      .filter(Boolean)
      .join('; ');
  }

  const listRes = await fetchImpl('https://www.xueqiu.com/statuses/hot/listV2.json?since_id=-1&max_id=-1&size=20', {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'application/json',
      Referer: 'https://www.xueqiu.com/today',
      ...(cookieHeader ? { Cookie: cookieHeader } : {})
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!listRes.ok) {
    throw new Error(`HTTP ${listRes.status} (xueqiu listV2)`);
  }
  return JSON.parse(await listRes.text());
}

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

export function truncateClean(text, maxLen = 115) {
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

export function formatShortTime(epochSec, now = new Date()) {
  const sec = Number(epochSec);
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const ms = sec > 1e12 ? sec : sec * 1000;
  const target = new Date(ms);
  const sameDay = formatShanghaiDate(target) === formatShanghaiDate(now);
  if (sameDay) {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).format(target);
  }
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit'
  })
    .format(target)
    .replace(/\//g, '-');
}

/**
 * 微信读书网页版 bookDetail/{hash} 官方 MD5 编码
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
    const summary = truncateClean(stripHtml(rawContent), 120);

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
      compact_meta: replies > 0 ? `${replies}评` : '新帖',
      summary,
      replies,
      created: Number(t.created) || 0
    });
  }

  candidates.sort((a, b) => b.replies - a.replies || b.created - a.created);
  return candidates.slice(0, limit).map(({ replies: _r, created: _c, ...rest }) => rest);
}

/**
 * 清洗虎嗅导语里的公众号转载与作者头图套话前缀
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

  const text = (bodyLines.length > 0 ? bodyLines.join(' ') : paragraphs.join(' '))
    .replace(/^本文来自微信公众号[：:]\s*(?:《[^》]*》|[^，,。\s])+(?:[，,]\s*(?:作者|编辑|原文标题|题图|头图(?:来自)?)[：:]\s*(?:《[^》]*》|[^，,。\s])+)*[，,。\s]*/i, '')
    .trim();
  return truncateClean(text, 120);
}

/**
 * 3. 解析虎嗅商业 RSS
 */
export function parseRssBoardItems(xml, boardId = 'huxiu', { limit = ITEMS_PER_BOARD, now = new Date() } = {}) {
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
    const rawDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || '';

    const title = stripHtml(rawTitle);
    const url = safeHttpUrl(stripHtml(rawLink)).replace(/\?f=rss$/i, '');
    if (!title || !url || seen.has(title) || GENERIC_AD_NOISE_RE.test(title)) continue;
    seen.add(title);

    const summary = cleanHuxiuSummary(rawDesc);
    const ts = rawDate ? Math.floor(Date.parse(decodeEntities(rawDate).trim()) / 1000) : 0;
    const shortTime = ts > 0 ? formatShortTime(ts, now) : '';

    const slugSeed = crypto.createHash('md5').update(url).digest('hex').slice(0, 8);
    out.push({
      id: `${boardId}-${slugSeed}`,
      title,
      url,
      badge: '商业观察',
      metric: shortTime,
      compact_meta: shortTime,
      summary
    });
    if (out.length >= limit) break;
  }

  return out;
}

/**
 * 从知乎日报单篇详情接口 JSON 的 body HTML 中提炼高赞回答前 2~3 句核心结论
 * （剥离 <figure> 图注、免疫嵌套 <div> 截断，并清洗谢邀/利益相关/多图预警套话）
 */
const ZHIHU_GREETING_ONLY_RE =
  /^(?:谢邀[。，,！!]*|泻药[。，,！!]*|以上[。！!]*|参考文献[：:]?|多图预警[。，,！!]*|利益相关[：:]?)$/i;
const ZHIHU_LEADING_FLUFF_RE =
  /^(?:(?:谢邀|泻药)[，,。！!\s]*|(?:利益相关|多图预警|流量预警)[：:，,]?[^。！？!?\n]*[。！？!?\s]*)+/i;

export function extractZhihuAnswerExcerpt(detailPayload) {
  const bodyHtml = String(detailPayload?.body || '');
  if (!bodyHtml) return '';

  const startMatch = bodyHtml.match(/<div\s+class=["'][^"']*\bcontent\b[^"']*["'][^>]*>/i);
  let scopeHtml = startMatch ? bodyHtml.slice(startMatch.index + startMatch[0].length) : bodyHtml;
  const endMatch = scopeHtml.match(/<div\s+class=["'][^"']*\b(?:view-more|question)\b[^"']*["']/i);
  if (endMatch) {
    scopeHtml = scopeHtml.slice(0, endMatch.index);
  }
  scopeHtml = scopeHtml
    .replace(/<figure\b[\s\S]*?<\/figure>/gi, ' ')
    .replace(/<figcaption\b[\s\S]*?<\/figcaption>/gi, ' ');

  const pBlocks = scopeHtml.match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || [];
  const sentences = [];
  for (const p of pBlocks) {
    const text = stripHtml(p).replace(/\[图片\]/g, '').trim();
    if (!text || ZHIHU_GREETING_ONLY_RE.test(text)) continue;
    const cleaned = text.replace(ZHIHU_LEADING_FLUFF_RE, '').trim();
    if (!cleaned || ZHIHU_GREETING_ONLY_RE.test(cleaned)) continue;
    sentences.push(cleaned);
    if (sentences.join(' ').length >= 125) break;
  }

  if (sentences.length === 0) {
    const fallback = stripHtml(scopeHtml).replace(/\[图片\]/g, '').replace(ZHIHU_LEADING_FLUFF_RE, '').trim();
    if (!fallback || ZHIHU_GREETING_ONLY_RE.test(fallback)) return '';
    return truncateClean(fallback, 120);
  }
  return truncateClean(sentences.join(' '), 120);
}

/**
 * 收集知乎日报有效候选的真实数字 story ID（不经由展示 ID 字符串反解）
 */
export function collectZhihuStoryIds(payloads = [], limit = ITEMS_PER_BOARD) {
  const ids = [];
  const seenIds = new Set();
  const seenTitles = new Set();

  for (const payload of payloads) {
    const stories = Array.isArray(payload?.stories) ? payload.stories : [];
    for (const s of stories) {
      if (!s || !s.title || s.id == null) continue;
      const rawId = String(s.id).trim();
      const title = stripHtml(s.title);
      if (!/^\d+$/.test(rawId) || !title || seenIds.has(rawId) || seenTitles.has(title)) continue;
      if (GENERIC_AD_NOISE_RE.test(title)) continue;
      seenIds.add(rawId);
      seenTitles.add(title);
      ids.push(rawId);
      if (ids.length >= limit) return ids;
    }
  }
  return ids;
}

/**
 * 4. 解析知乎日报列表（支持注入 detailsById 填入真实高赞回答摘要）
 */
export function parseZhihuDailyStories(payloads = [], { detailsById = {}, limit = ITEMS_PER_BOARD } = {}) {
  const out = [];
  const seenIds = new Set();
  const seenTitles = new Set();

  for (const payload of payloads) {
    const stories = Array.isArray(payload?.stories) ? payload.stories : [];
    for (const s of stories) {
      if (!s || !s.title) continue;
      const rawId = s.id != null ? String(s.id).trim() : '';
      const title = stripHtml(s.title);
      if (!title || (rawId && seenIds.has(rawId)) || seenTitles.has(title)) continue;
      if (GENERIC_AD_NOISE_RE.test(title)) continue;

      const url = safeHttpUrl(s.url) || (rawId ? `https://daily.zhihu.com/story/${encodeURIComponent(rawId)}` : '');
      if (!url) continue;

      if (rawId) seenIds.add(rawId);
      seenTitles.add(title);

      const hint = stripHtml(s.hint || '');
      const hintParts = hint.split(/\s*[·•]\s*/).filter(Boolean);
      const author = truncateClean(hintParts[0] || '知乎精选', 10);
      const readTime = hintParts[1] || '';
      const compactTime = readTime.replace(/阅读$/, '').replace(/\s+/g, '');

      const detail = rawId ? detailsById[rawId] : null;
      const summary = detail ? extractZhihuAnswerExcerpt(detail) : '';

      out.push({
        id: `zhihu-${rawId || out.length + 1}`,
        title,
        url,
        badge: author,
        metric: readTime,
        compact_meta: compactTime || author,
        summary
      });

      if (out.length >= limit) return out;
    }
  }

  return out;
}

/**
 * 5. 解析微信读书实时飙升榜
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

    const author = truncateClean(stripHtml(info.author || ''), 12) || '微信读书';
    const ratingNum = Number(info.newRating);
    const ratingPct = Number.isFinite(ratingNum) && ratingNum > 0 ? `${(ratingNum / 10).toFixed(1)}%` : '';
    const readingCount = Number(entry.readingCount) || 0;

    const metricParts = [];
    if (ratingPct) metricParts.push(`好评 ${ratingPct}`);
    if (readingCount > 0) metricParts.push(`${readingCount}人在读`);

    const intro = stripHtml(info.intro || '');
    const summaryText = intro ? `${author} 著 · ${intro}` : '';

    out.push({
      id: `weread-${String(info.bookId)}`,
      title: rawTitle,
      url,
      badge: author,
      metric: metricParts.join(' · '),
      compact_meta: ratingPct ? `${ratingPct}好评` : readingCount > 0 ? `${readingCount}人` : author,
      summary: truncateClean(summaryText, 120)
    });

    if (out.length >= limit) break;
  }

  return out;
}

/**
 * 单一事实源：电影与剧集交替混排、去重并筛选评分 >= minRate 的豆瓣高分候选
 */
export function collectDoubanScreenCandidates(movieSubjects = [], tvSubjects = [], minRate = DOUBAN_MIN_RATE) {
  const movies = Array.isArray(movieSubjects) ? movieSubjects : [];
  const tvs = Array.isArray(tvSubjects) ? tvSubjects : [];
  const maxLen = Math.max(movies.length, tvs.length);
  const interleaved = [];
  for (let i = 0; i < maxLen; i++) {
    if (i < movies.length) interleaved.push({ ...movies[i], _kind: '电影' });
    if (i < tvs.length) interleaved.push({ ...tvs[i], _kind: '剧集' });
  }

  const seenIds = new Set();
  const seenTitles = new Set();
  const candidates = [];

  for (const raw of interleaved) {
    if (!raw || !raw.id || !raw.title) continue;
    const id = String(raw.id);
    const title = stripHtml(raw.title);
    if (!title || seenIds.has(id) || seenTitles.has(title)) continue;
    const rateNum = Number(raw.rate);
    if (!Number.isFinite(rateNum) || rateNum < minRate) continue;
    seenIds.add(id);
    seenTitles.add(title);
    candidates.push({ ...raw, _id: id, _title: title, _rate: rateNum });
  }

  return candidates;
}

/**
 * 6. 解析豆瓣高分近期电影与剧集（严守评分 >= minRate 且已核验年份 >= minYear 硬门禁；
 *    若二级详情偶发超时则仅放行已在历史快照 prevVerifiedIds 中核验过的近期作品，绝不放行未核验老片覆盖历史快照）
 */
export function parseDoubanScreenSubjects(
  movieSubjects = [],
  tvSubjects = [],
  {
    abstractsById = {},
    prevVerifiedIds = new Set(),
    minRate = DOUBAN_MIN_RATE,
    minYear = new Date().getFullYear() - 1,
    limit = ITEMS_PER_BOARD
  } = {}
) {
  const candidates = collectDoubanScreenCandidates(movieSubjects, tvSubjects, minRate);
  const verifiedSet = prevVerifiedIds instanceof Set ? prevVerifiedIds : new Set(prevVerifiedIds);
  const qualified = [];

  for (const raw of candidates) {
    const id = raw._id;
    const itemId = `douban-screen-${id}`;
    const title = raw._title;
    const rateNum = raw._rate;
    const url = safeHttpUrl(raw.url) || `https://movie.douban.com/subject/${encodeURIComponent(id)}/`;

    const abs = abstractsById[id]?.subject || abstractsById[id] || null;
    const releaseYear = Number(abs?.release_year) || 0;
    const previouslyVerified = verifiedSet.has(itemId) || verifiedSet.has(id);

    // 严守近两年硬门禁：年份必须已核验 >= minYear，或该条目此前已通过年份核验进入过快照
    if (releaseYear > 0 && releaseYear < minYear) continue;
    if (releaseYear === 0 && !previouslyVerified) continue;

    const kind = abs?.subtype === 'TV' ? '剧集' : raw._kind || '电影';
    const region = stripHtml(abs?.region || '');
    const types = Array.isArray(abs?.types) ? abs.types.slice(0, 2).map(stripHtml).filter(Boolean).join('/') : '';
    const director = Array.isArray(abs?.directors) && abs.directors[0] ? stripHtml(abs.directors[0]) : '';
    const shortComment = stripHtml(abs?.short_comment?.content || '');

    const metaBits = [
      releaseYear > 0 ? String(releaseYear) : '',
      kind,
      region,
      types,
      director ? `${director} 执导` : ''
    ].filter(Boolean);

    const summaryParts = [];
    if (metaBits.length > 0) summaryParts.push(metaBits.join(' · '));
    if (shortComment) summaryParts.push(`热评：“${shortComment}”`);

    const formattedRate = rateNum.toFixed(1);
    qualified.push({
      id: itemId,
      title,
      url,
      badge: [region, kind].filter(Boolean).join(' · ') || kind,
      metric: `豆瓣 ${formattedRate}`,
      compact_meta: `★ ${formattedRate}`,
      summary: releaseYear > 0 || shortComment ? truncateClean(summaryParts.join('｜'), 125) : '',
      _rate: rateNum,
      _isNew: Boolean(raw.is_new)
    });
  }

  // 高分优先（同分新片优先），保证首条即为近期最高分佳作
  qualified.sort((a, b) => b._rate - a._rate || Number(b._isNew) - Number(a._isNew));
  return qualified.slice(0, limit).map(({ _rate, _isNew, ...clean }) => clean);
}

/**
 * 遴选首屏 3 张「今日焦点导读卡」（两阶段实质摘要优先，避免无摘要条目短路跨板块回退链）：
 *   1. 热议焦点   — V2EX 回复最高且带实质摘要的真人讨论
 *   2. 投资与商业 — 雪球热帖 / 虎嗅商业 中带实质观点的头牌内容
 *   3. 今日好问   — 知乎带高赞回答底牌的好问题（若知乎无摘要则跨板块回退至豆瓣高分影视最高分新作）
 */
export function selectPulseSpotlights(boards = []) {
  const byId = new Map((Array.isArray(boards) ? boards : []).map((b) => [b.id, b]));
  const usedIds = new Set();
  const spotlights = [];

  function hasSubstantiveSummary(it) {
    return Boolean(it && it.summary && String(it.summary).trim().length >= 14);
  }

  function pushSpot(board, chosen, kicker, fallbackTone) {
    usedIds.add(chosen.id);
    spotlights.push({
      slot: spotlights.length + 1,
      kicker,
      tone: board.tone || fallbackTone,
      board_id: board.id,
      board_name: board.name,
      id: chosen.id,
      title: chosen.title,
      url: chosen.url,
      summary: chosen.summary || `${board.name} · ${chosen.badge || ''} ${chosen.metric || ''}`.trim(),
      source_label: chosen.badge && chosen.badge !== board.name ? `${board.name} · ${chosen.badge}` : board.name,
      meta_label: chosen.compact_meta || chosen.metric || ''
    });
  }

  function pickSlot(specs, fallbackTone) {
    // 第一阶段：按优先级跨候选板块查找带实质摘要的条目
    for (const { boardId, kicker } of specs) {
      const board = byId.get(boardId);
      if (!board || !Array.isArray(board.items)) continue;
      const found = board.items.find((it) => it && !usedIds.has(it.id) && hasSubstantiveSummary(it));
      if (found) {
        pushSpot(board, found, kicker, fallbackTone);
        return true;
      }
    }
    // 第二阶段：若该槽位全部候选板块均无摘要，才降级选用首个有效标题条目
    for (const { boardId, kicker } of specs) {
      const board = byId.get(boardId);
      if (!board || !Array.isArray(board.items)) continue;
      const found = board.items.find((it) => it && !usedIds.has(it.id));
      if (found) {
        pushSpot(board, found, kicker, fallbackTone);
        return true;
      }
    }
    return false;
  }

  pickSlot([{ boardId: 'v2ex', kicker: '热议焦点' }], 'blue');
  pickSlot(
    [
      { boardId: 'xueqiu', kicker: '投资与商业' },
      { boardId: 'huxiu', kicker: '投资与商业' }
    ],
    'coral'
  );
  pickSlot(
    [
      { boardId: 'zhihu', kicker: '今日好问' },
      { boardId: 'douban_screen', kicker: '高分新片' }
    ],
    'emerald'
  );

  return spotlights;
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

const GENERIC_SCREEN_KINDS = new Set(['电影', '剧集']);

/**
 * 受控并发批量拉取键值映射（统一收敛同源节流、建表与失败告警）
 */
async function fetchKeyedDetailsMap(ids, urlBuilder, warningTag, { fetchImpl = globalThis.fetch, warnings = [], concurrency = FETCH_CONCURRENCY } = {}) {
  const map = {};
  const list = Array.isArray(ids) ? ids : [];
  if (list.length === 0) return map;

  let cursor = 0;
  const workerCount = Math.min(Math.max(1, concurrency), list.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < list.length) {
      const idx = cursor++;
      const id = list[idx];
      try {
        const payload = await fetchJson(urlBuilder(id), fetchImpl);
        if (payload) map[id] = payload;
      } catch (err) {
        warnings.push(`${warningTag}: ${err?.message}`);
      }
    }
  });
  await Promise.all(workers);
  return map;
}

/**
 * 独立导出的豆瓣高分近期影视两阶段抓取器
 */
export async function fetchDoubanHighRatedScreen({
  now = new Date(),
  prevItems = [],
  fetchImpl = globalThis.fetch,
  warnings = [],
  limit = ITEMS_PER_BOARD
} = {}) {
  const [dbMovieHotRes, dbTvHotRes] = await Promise.allSettled([
    fetchJson('https://movie.douban.com/j/search_subjects?type=movie&tag=%E7%83%AD%E9%97%A8&sort=recommend&page_limit=16&page_start=0', fetchImpl),
    fetchJson('https://movie.douban.com/j/search_subjects?type=tv&tag=%E7%83%AD%E9%97%A8&sort=recommend&page_limit=16&page_start=0', fetchImpl)
  ]);

  const movieSubjects = dbMovieHotRes.status === 'fulfilled' ? dbMovieHotRes.value?.subjects || [] : [];
  const tvSubjects = dbTvHotRes.status === 'fulfilled' ? dbTvHotRes.value?.subjects || [] : [];
  if (dbMovieHotRes.status !== 'fulfilled') warnings.push(`DOUBAN_MOVIE_HOT: ${dbMovieHotRes.reason?.message}`);
  if (dbTvHotRes.status !== 'fulfilled') warnings.push(`DOUBAN_TV_HOT: ${dbTvHotRes.reason?.message}`);
  if (movieSubjects.length === 0 && tvSubjects.length === 0) return [];

  const highRatedCandidates = collectDoubanScreenCandidates(movieSubjects, tvSubjects, DOUBAN_MIN_RATE);
  const highRatedIds = highRatedCandidates.slice(0, 18).map((c) => c._id);
  const abstractsById = await fetchKeyedDetailsMap(
    highRatedIds,
    (sid) => `https://movie.douban.com/j/subject_abstract?subject_id=${encodeURIComponent(sid)}`,
    'DOUBAN_ABSTRACT',
    { fetchImpl, warnings, concurrency: FETCH_CONCURRENCY }
  );

  const prevVerifiedIds = new Set(
    (Array.isArray(prevItems) ? prevItems : []).map((it) => String(it?.id || '')).filter(Boolean)
  );
  const currentYear = Number(formatShanghaiDate(now).slice(0, 4)) || now.getFullYear();

  return parseDoubanScreenSubjects(movieSubjects, tvSubjects, {
    abstractsById,
    prevVerifiedIds,
    minRate: DOUBAN_MIN_RATE,
    minYear: currentYear - 1,
    limit
  });
}

/**
 * 合并单板块新旧条目：
 *   1. 字段级单调保真（AGENTS.md §4.1）：同条目在二级详情失败时保留历史已核验的非空 summary / metric / compact_meta / 具体地域 badge；
 *   2. 条目级去重回填：当本次通过核验的新条目不足 limit 时从历史同板块已核验条目去重补齐。
 */
export function mergeBoardItems(freshItems = [], prevItems = [], limit = ITEMS_PER_BOARD) {
  const prev = Array.isArray(prevItems) ? prevItems.filter((x) => x && x.title && x.url) : [];
  const prevById = new Map();
  const prevByUrl = new Map();
  for (const p of prev) {
    if (p.id) prevById.set(String(p.id), p);
    if (p.url) prevByUrl.set(String(p.url).toLowerCase(), p);
  }

  const fresh = (Array.isArray(freshItems) ? freshItems.filter((x) => x && x.title && x.url) : []).map((item) => {
    const matchedPrev =
      (item.id && prevById.get(String(item.id))) ||
      (item.url && prevByUrl.get(String(item.url).toLowerCase())) ||
      null;
    if (!matchedPrev) return item;

    const nonEmptyOr = (nextVal, prevVal) =>
      nextVal && String(nextVal).trim() ? nextVal : prevVal || nextVal;

    const nextBadge = String(item.badge || '').trim();
    const prevBadge = String(matchedPrev.badge || '').trim();
    const preservedBadge =
      !nextBadge
        ? prevBadge
        : GENERIC_SCREEN_KINDS.has(nextBadge) && prevBadge && !GENERIC_SCREEN_KINDS.has(prevBadge)
          ? prevBadge
          : item.badge;

    return {
      ...item,
      badge: preservedBadge,
      metric: nonEmptyOr(item.metric, matchedPrev.metric),
      compact_meta: nonEmptyOr(item.compact_meta, matchedPrev.compact_meta),
      summary: nonEmptyOr(item.summary, matchedPrev.summary)
    };
  });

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
  const prevComparable =
    Array.isArray(existing?.boards) && existing.boards.length === boards.length
      ? JSON.stringify(stripBoardTimestamps(existing.boards))
      : '';
  const nextComparable = JSON.stringify(stripBoardTimestamps(boards));
  const boardsChanged = prevComparable !== nextComparable;

  const preserveAsOf = Boolean(existing?.as_of && (offline || !hasAnyFresh || !boardsChanged));
  const spotlights = selectPulseSpotlights(boards);
  const totalItems = boards.reduce((sum, b) => sum + b.items.length, 0);
  const activeBoards = boards.filter((b) => b.items.length > 0).length;

  return {
    schema_version: 2,
    as_of: preserveAsOf ? existing.as_of : formatShanghaiDate(now),
    updated_at: now.toISOString(),
    summary: {
      total_boards: boards.length,
      active_boards: activeBoards,
      total_items: totalItems,
      items_per_board: ITEMS_PER_BOARD,
      spotlight_count: spotlights.length
    },
    spotlights,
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
    const prevDoubanItems =
      (Array.isArray(existing?.boards) ? existing.boards.find((b) => b.id === 'douban_screen')?.items : null) || [];

    const v2Endpoints = [
      ['V2EX_HOT', 'https://www.v2ex.com/api/topics/hot.json'],
      ['V2EX_LATEST', 'https://www.v2ex.com/api/topics/latest.json'],
      ['V2EX_CAREER', 'https://www.v2ex.com/api/topics/show.json?node_name=career'],
      ['V2EX_PROG', 'https://www.v2ex.com/api/topics/show.json?node_name=programmer'],
      ['V2EX_CREATE', 'https://www.v2ex.com/api/topics/show.json?node_name=create'],
      ['V2EX_INVEST', 'https://www.v2ex.com/api/topics/show.json?node_name=invest']
    ];

    const fetchV2exWithCap = async () => {
      const lists = [];
      let cursor = 0;
      const workers = Array.from({ length: Math.min(3, v2Endpoints.length) }, async () => {
        while (cursor < v2Endpoints.length) {
          const [label, url] = v2Endpoints[cursor++];
          try {
            lists.push(await fetchJson(url, fetchImpl));
          } catch (err) {
            warnings.push(`${label}: ${err?.message}`);
          }
        }
      });
      await Promise.all(workers);
      return lists;
    };

    const [v2Lists, xueqiuRes, huxiuRes, zhLatestRes, wereadRes, doubanItems] = await Promise.all([
      fetchV2exWithCap(),
      fetchXueqiuHotPayload(fetchImpl).then(
        (value) => ({ status: 'fulfilled', value }),
        (reason) => ({ status: 'rejected', reason })
      ),
      fetchText('https://rss.huxiu.com/', {}, fetchImpl).then(
        (value) => ({ status: 'fulfilled', value }),
        (reason) => ({ status: 'rejected', reason })
      ),
      fetchJson('https://news-at.zhihu.com/api/4/news/latest', fetchImpl).then(
        (value) => ({ status: 'fulfilled', value }),
        (reason) => ({ status: 'rejected', reason })
      ),
      fetchJson('https://weread.qq.com/web/bookListInCategory/rising?rank=1', fetchImpl).then(
        (value) => ({ status: 'fulfilled', value }),
        (reason) => ({ status: 'rejected', reason })
      ),
      fetchDoubanHighRatedScreen({
        now,
        prevItems: prevDoubanItems,
        fetchImpl,
        warnings,
        limit: ITEMS_PER_BOARD
      })
    ]);

    // 1. V2EX
    if (v2Lists.length > 0) {
      boardItemsMap.v2ex = parseV2exTopics(v2Lists, ITEMS_PER_BOARD);
    }

    // 2. 雪球热帖
    if (xueqiuRes.status === 'fulfilled') {
      boardItemsMap.xueqiu = parseXueqiuHotPosts(xueqiuRes.value, ITEMS_PER_BOARD);
    } else {
      warnings.push(`XUEQIU: ${xueqiuRes.reason?.message}`);
    }

    // 3. 虎嗅商业
    if (huxiuRes.status === 'fulfilled') {
      boardItemsMap.huxiu = parseRssBoardItems(huxiuRes.value, 'huxiu', { limit: ITEMS_PER_BOARD, now });
    } else {
      warnings.push(`HUXIU: ${huxiuRes.reason?.message}`);
    }

    // 4. 知乎硬核好问（不足 6 条先向前追补最多 2 日，再受控并发拉取详情提炼回答底牌）
    if (zhLatestRes.status === 'fulfilled') {
      const zhPayloads = [zhLatestRes.value];
      let candidateIds = collectZhihuStoryIds(zhPayloads, ITEMS_PER_BOARD);
      let cursorDate = String(zhLatestRes.value?.date || '');
      let hops = 0;
      while (candidateIds.length < ITEMS_PER_BOARD && /^\d{8}$/.test(cursorDate) && hops < 2) {
        hops += 1;
        try {
          const prevPayload = await fetchJson(`https://news-at.zhihu.com/api/4/news/before/${cursorDate}`, fetchImpl);
          zhPayloads.push(prevPayload);
          candidateIds = collectZhihuStoryIds(zhPayloads, ITEMS_PER_BOARD);
          const nextDate = String(prevPayload?.date || '');
          if (!nextDate || nextDate === cursorDate) break;
          cursorDate = nextDate;
        } catch (err) {
          warnings.push(`ZHIHU_BEFORE: ${err?.message}`);
          break;
        }
      }

      const detailsById = await fetchKeyedDetailsMap(
        candidateIds,
        (sid) => `https://news-at.zhihu.com/api/4/news/${sid}`,
        'ZHIHU_DETAIL',
        { fetchImpl, warnings, concurrency: FETCH_CONCURRENCY }
      );

      boardItemsMap.zhihu = parseZhihuDailyStories(zhPayloads, { detailsById, limit: ITEMS_PER_BOARD });
    } else {
      warnings.push(`ZHIHU: ${zhLatestRes.reason?.message}`);
    }

    // 5. 微信读书飙升榜
    if (wereadRes.status === 'fulfilled') {
      boardItemsMap.weread = parseWereadBooks(wereadRes.value, ITEMS_PER_BOARD);
    } else {
      warnings.push(`WEREAD: ${wereadRes.reason?.message}`);
    }

    // 6. 豆瓣高分近期影视
    if (doubanItems.length > 0) {
      boardItemsMap.douban_screen = doubanItems;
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
    `Synced pulse_radar.json (${snapshot.as_of}: boards=${snapshot.summary.active_boards}/${snapshot.summary.total_boards}, items=${snapshot.summary.total_items}, spotlights=${snapshot.summary.spotlight_count}).`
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
