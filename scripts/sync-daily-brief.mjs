#!/usr/bin/env node
/**
 * 同步每日晨间情报流（_data/daily_brief_feed.json）
 * 数据源：
 *   1. 华尔街见闻（全球财经头条 + 7×24 重要快讯）
 *   2. IT之家 RSS（筛选 AI / 芯片 / 科技 / 开源高价值中文资讯）
 *   3. Hacker News Algolia（过去 36 小时高赞热议）
 *   4. GitHub Search（近 7 天新创建的高星爆火开源项目）
 *   5. Frankfurter / ECB（主要外汇兑人民币参考汇率：USD/EUR/GBP/HKD/JPY/TRY）
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const OUTPUT_PATH = path.join(ROOT, '_data', 'daily_brief_feed.json');
const REQUEST_TIMEOUT_MS = 12000;

const TECH_PRIORITY_RE = /AI|人工智能|大模型|OpenAI|Claude|Anthropic|Gemini|DeepSeek|Qwen|通义|豆包|芯片|GPU|英伟达|NVIDIA|台积电|算力|机器人|自动驾驶|苹果|Apple|微软|Google|谷歌|华为|鸿蒙|开源|GitHub|Linux|Rust|量子|航天|商业航天/i;
const TECH_NOISE_RE = /立减|券后|到手价|补贴|京东|天猫|淘宝|拼多多|大促|秒杀|包邮|好价|史低|领券|开启预订|开启预售|配色|跑分|渲染图|首销|官宣发布|开售|预约/i;

function safeHttpUrl(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  return /^https?:\/\/[^\s]+$/i.test(s) ? s : '';
}

function stripTags(html) {
  return String(html || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatShanghaiDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function formatTimeHM(epochSec) {
  const ms = Number(epochSec) > 1e12 ? Number(epochSec) : Number(epochSec) * 1000;
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(ms));
}

export function parseWscnArticles(payload) {
  const items = payload?.data?.items || [];
  const out = [];
  const seen = new Set();
  for (const row of items) {
    const res = row?.resource;
    if (!res || !res.title) continue;
    const title = stripTags(res.title);
    const url = safeHttpUrl(res.uri);
    if (!title || !url || seen.has(title)) continue;
    // 跳过纯付费会员锁文（保留公开要闻）
    if (url.includes('/member/articles/')) continue;
    seen.add(title);
    out.push({
      title,
      summary: stripTags(res.content_short || '').slice(0, 96),
      url,
      source: '华尔街见闻',
      time: formatTimeHM(res.display_time),
      timestamp: Number(res.display_time) || 0
    });
    if (out.length >= 6) break;
  }
  return out;
}

export function parseWscnLives(payload) {
  const items = payload?.data?.items || [];
  const out = [];
  const seen = new Set();
  for (const row of items) {
    const text = stripTags(row?.content_text || '');
    const title = stripTags(row?.title || '');
    const headline = title || text.slice(0, 56);
    if (!headline || seen.has(headline)) continue;
    seen.add(headline);
    out.push({
      title: headline,
      summary: title ? text.slice(0, 96) : text.slice(56, 140),
      url: safeHttpUrl(row?.uri) || 'https://wallstreetcn.com/live/global',
      source: '7×24 快讯',
      time: formatTimeHM(row?.display_time),
      timestamp: Number(row?.display_time) || 0,
      important: Number(row?.score) >= 2
    });
    if (out.length >= 6) break;
  }
  return out;
}

export function parseRssItems(xml, sourceName = 'IT之家', limit = 8) {
  const blocks = String(xml || '').match(/<item\b[\s\S]*?<\/item>/gi) || [];
  const scored = [];
  const seen = new Set();
  for (const block of blocks) {
    const rawTitle = (block.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const rawLink = (block.match(/<link>([\s\S]*?)<\/link>/i) || [])[1] || '';
    const rawDesc = (block.match(/<description>([\s\S]*?)<\/description>/i) || [])[1] || '';
    const rawDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i) || [])[1] || '';

    const title = stripTags(rawTitle);
    const url = safeHttpUrl(stripTags(rawLink));
    if (!title || !url || seen.has(title) || TECH_NOISE_RE.test(title)) continue;
    seen.add(title);

    const ts = rawDate ? Math.floor(Date.parse(rawDate) / 1000) : 0;
    const isPriority = TECH_PRIORITY_RE.test(title);
    scored.push({
      title,
      summary: stripTags(rawDesc).slice(0, 88),
      url,
      source: sourceName,
      time: ts > 0 ? formatTimeHM(ts) : '',
      timestamp: ts,
      priority: isPriority ? 1 : 0
    });
  }

  return scored
    .sort((a, b) => b.priority - a.priority || b.timestamp - a.timestamp)
    .slice(0, limit)
    .map(({ priority, ...item }) => item);
}

export function parseHnStories(payload, limit = 8) {
  const hits = payload?.hits || [];
  const out = [];
  for (const h of hits) {
    const title = stripTags(h?.title || '');
    if (!title) continue;
    const hnUrl = `https://news.ycombinator.com/item?id=${encodeURIComponent(h.objectID || '')}`;
    const url = safeHttpUrl(h.url) || hnUrl;
    out.push({
      title,
      url,
      hn_url: hnUrl,
      points: Number(h.points) || 0,
      comments: Number(h.num_comments) || 0,
      author: String(h.author || ''),
      created_at: String(h.created_at || '').slice(0, 10)
    });
    if (out.length >= limit) break;
  }
  return out;
}

export function parseGithubRepos(payload, limit = 6) {
  const items = payload?.items || [];
  const out = [];
  for (const r of items) {
    if (!r?.full_name) continue;
    const url = safeHttpUrl(r.html_url);
    if (!url) continue;
    out.push({
      name: String(r.full_name),
      description: stripTags(r.description || '').slice(0, 110),
      language: String(r.language || 'Other'),
      stars: Number(r.stargazers_count) || 0,
      url,
      created_at: String(r.created_at || '').slice(0, 10)
    });
    if (out.length >= limit) break;
  }
  return out;
}

export function parseOpenErApiFx(payload) {
  if (!payload || payload.result !== 'success' || !payload.rates) {
    return { as_of: '', items: [] };
  }
  const unix = Number(payload.time_last_update_unix);
  const dt = Number.isFinite(unix) && unix > 0 ? new Date(unix * 1000) : new Date();
  const asOf = formatShanghaiDate(dt);
  const parsed = parseFrankfurterFx({ date: asOf, rates: payload.rates });
  return { ...parsed, source: 'Open ER-API' };
}

export function parseFrankfurterFx(payload) {
  const rates = payload?.rates || {};
  const specs = [
    { code: 'USD', name: '美元', unit: 1, unit_label: '1 USD' },
    { code: 'EUR', name: '欧元', unit: 1, unit_label: '1 EUR' },
    { code: 'GBP', name: '英镑', unit: 1, unit_label: '1 GBP' },
    { code: 'HKD', name: '港币', unit: 1, unit_label: '1 HKD' },
    { code: 'JPY', name: '日元', unit: 100, unit_label: '100 JPY' },
    { code: 'TRY', name: '里拉', unit: 100, unit_label: '100 TRY' }
  ];
  const items = [];
  for (const sp of specs) {
    const perCny = Number(rates[sp.code]);
    if (!Number.isFinite(perCny) || perCny <= 0) continue;
    const cnyPerUnit = (1 / perCny) * sp.unit;
    items.push({
      code: sp.code,
      name: sp.name,
      unit: sp.unit,
      unit_label: sp.unit_label,
      rate_cny: Math.round(cnyPerUnit * 10000) / 10000,
      display_rate: cnyPerUnit.toFixed(sp.unit === 1 ? 4 : 2)
    });
  }
  return {
    as_of: String(payload?.date || ''),
    items
  };
}

async function fetchText(url, headers = {}) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; JackLabBrief/1.0)',
      ...headers
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

function readExisting() {
  if (!fs.existsSync(OUTPUT_PATH)) return null;
  try {
    return JSON.parse(fs.readFileSync(OUTPUT_PATH, 'utf8'));
  } catch {
    return null;
  }
}

export function isMateriallyEqual(a, b) {
  if (!a || !b) return false;
  const { updated_at: _a, warnings: _wa, ...restA } = a;
  const { updated_at: _b, warnings: _wb, ...restB } = b;
  return JSON.stringify(restA) === JSON.stringify(restB);
}

export async function syncDailyBrief({ force = false, offline = false } = {}) {
  const now = new Date();
  const existing = readExisting();
  const warnings = [];

  let financeNews = existing?.finance_news || [];
  let techAiNews = existing?.tech_ai_news || [];
  let githubHot = existing?.github_hot || [];
  let fxBoard = existing?.fx_board || { as_of: '', items: [] };

  if (!offline) {
    const since7d = new Date(now.getTime() - 7 * 86400000).toISOString().slice(0, 10);

    const [wscnArtRes, wscnLiveRes, wscnTechRes, wscnAiRes, itHomeRes, ghRes, erApiRes, fxRes] = await Promise.allSettled([
      fetchText('https://api-one-wscn.awtmt.com/apiv1/content/information-flow?channel=global&accept=article&limit=14', { Accept: 'application/json' }).then(JSON.parse),
      fetchText('https://api-one-wscn.awtmt.com/apiv1/content/lives?channel=global-channel&client=pc&limit=15', { Accept: 'application/json' }).then(JSON.parse),
      fetchText('https://api-one-wscn.awtmt.com/apiv1/content/information-flow?channel=technology&accept=article&limit=10', { Accept: 'application/json' }).then(JSON.parse),
      fetchText('https://api-one-wscn.awtmt.com/apiv1/content/information-flow?channel=ai&accept=article&limit=10', { Accept: 'application/json' }).then(JSON.parse),
      fetchText('https://www.ithome.com/rss/'),
      fetchText(`https://api.github.com/search/repositories?q=created:>${since7d}&sort=stars&order=desc&per_page=8`, { Accept: 'application/vnd.github+json' }).then(JSON.parse),
      fetchText('https://open.er-api.com/v6/latest/CNY', { Accept: 'application/json' }).then(JSON.parse),
      fetchText('https://api.frankfurter.app/latest?from=CNY&to=USD,EUR,GBP,HKD,JPY,TRY', { Accept: 'application/json' }).then(JSON.parse)
    ]);

    // 1. Build AI & Tech news first (WallstreetCN AI/Tech primary + filtered ITHome fallback)
    const mergedTech = [];
    if (wscnAiRes.status === 'fulfilled') {
      mergedTech.push(...parseWscnArticles(wscnAiRes.value).map((x) => ({ ...x, source: '见闻 AI' })));
    } else {
      warnings.push(`WSCN_AI: ${wscnAiRes.reason?.message}`);
    }
    if (wscnTechRes.status === 'fulfilled') {
      mergedTech.push(...parseWscnArticles(wscnTechRes.value).map((x) => ({ ...x, source: '见闻科技' })));
    } else {
      warnings.push(`WSCN_TECH: ${wscnTechRes.reason?.message}`);
    }
    if (itHomeRes.status === 'fulfilled') {
      mergedTech.push(...parseRssItems(itHomeRes.value, 'IT之家', 6));
    } else {
      warnings.push(`ITHOME: ${itHomeRes.reason?.message}`);
    }
    if (mergedTech.length > 0) {
      const dedupTech = new Map();
      mergedTech.forEach((item) => { if (!dedupTech.has(item.title)) dedupTech.set(item.title, item); });
      techAiNews = Array.from(dedupTech.values()).slice(0, 6);
    }
    const techTitles = new Set(techAiNews.map((x) => x.title));

    // 2. Build Finance & Macro news (deduplicated against Tech/AI column)
    const mergedFinance = [];
    if (wscnArtRes.status === 'fulfilled') {
      mergedFinance.push(...parseWscnArticles(wscnArtRes.value));
    } else {
      warnings.push(`WSCN_ART: ${wscnArtRes.reason?.message}`);
    }
    if (wscnLiveRes.status === 'fulfilled') {
      mergedFinance.push(...parseWscnLives(wscnLiveRes.value));
    } else {
      warnings.push(`WSCN_LIVE: ${wscnLiveRes.reason?.message}`);
    }
    if (mergedFinance.length > 0) {
      const dedupFin = new Map();
      mergedFinance.forEach((item) => {
        if (!techTitles.has(item.title) && !dedupFin.has(item.title)) {
          dedupFin.set(item.title, item);
        }
      });
      financeNews = Array.from(dedupFin.values()).slice(0, 6);
    }

    if (ghRes.status === 'fulfilled') {
      const parsed = parseGithubRepos(ghRes.value, 6);
      if (parsed.length > 0) githubHot = parsed;
    } else {
      warnings.push(`GH: ${ghRes.reason?.message}`);
    }

    let liveFxUpdated = false;
    if (erApiRes.status === 'fulfilled') {
      const parsedLive = parseOpenErApiFx(erApiRes.value);
      if (parsedLive.items.length >= 4) {
        fxBoard = parsedLive;
        liveFxUpdated = true;
      }
    } else {
      warnings.push(`ER_API: ${erApiRes.reason?.message}`);
    }
    if (!liveFxUpdated) {
      if (fxRes.status === 'fulfilled') {
        const parsed = parseFrankfurterFx(fxRes.value);
        if (parsed.items.length >= 4) fxBoard = parsed;
      } else {
        warnings.push(`FX: ${fxRes.reason?.message}`);
      }
    }
  } else if (!existing) {
    throw new Error('Offline mode requires an existing _data/daily_brief_feed.json snapshot');
  }

  const snapshot = {
    schema_version: 1,
    as_of: offline && existing?.as_of ? existing.as_of : formatShanghaiDate(now),
    updated_at: now.toISOString(),
    finance_news: financeNews,
    tech_ai_news: techAiNews,
    github_hot: githubHot,
    fx_board: fxBoard,
    warnings
  };

  if (!force && isMateriallyEqual(existing, snapshot)) {
    console.log(`Daily brief feed already up to date (${snapshot.as_of}).`);
    return { changed: false, snapshot, warnings };
  }

  fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(OUTPUT_PATH, JSON.stringify(snapshot, null, 2) + '\n', 'utf8');
  console.log(`Synced daily_brief_feed.json (${snapshot.as_of}: finance=${financeNews.length}, tech=${techAiNews.length}, gh=${githubHot.length}, fx=${fxBoard.items.length}).`);
  if (warnings.length) console.warn('Warnings:', warnings.join(' | '));
  return { changed: true, snapshot, warnings };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const force = process.argv.includes('--force');
  const offline = process.argv.includes('--offline');
  syncDailyBrief({ force, offline }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
