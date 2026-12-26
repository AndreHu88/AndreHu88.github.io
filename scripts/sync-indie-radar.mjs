#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_OUTPUT_PATH = path.join(ROOT_DIR, '_data', 'indie_radar.json');

const FETCH_TIMEOUT_MS = 12000;
const TRANSLATE_BATCH_SIZE = 6;
const TRANSLATE_MAX_ENCODED_CHARS = 1450;
const TRANSLATE_CONCURRENCY = 2;
const MYMEMORY_CIRCUIT_BREAKER_LIMIT = 5;
const MIN_WILD_ITEMS_GUARD = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_ITEMS = 90;

export const CATEGORIES = [
  { id: 'alt', name: '开源平替', icon: 'swap_horiz', tone: 'alt' },
  { id: 'hardware', name: '硬件折腾', icon: 'memory', tone: 'hardware' },
  { id: 'creative', name: '创意与游戏', icon: 'palette', tone: 'creative' },
  { id: 'native', name: '桌面与本地', icon: 'desktop_mac', tone: 'native' },
  { id: 'devtools', name: '开发工具', icon: 'terminal', tone: 'devtools' },
  { id: 'ai', name: 'AI 应用', icon: 'auto_awesome', tone: 'ai' },
  { id: 'life', name: '生活效率', icon: 'explore', tone: 'life' }
];

const TRACKING_QUERY_PARAM_RE =
  /^(?:utm_[a-z0-9_]+|ref|ref_src|ref_url|source|from|fbclid|gclid|igshid|mc_cid|mc_eid|si|s|t|spm|ved|yclid|_hsenc|_hsmi)$/i;

const BIGTECH_ORGS = new Set([
  'google', 'googleapis', 'google-deepmind', 'google-gemini', 'google-research',
  'googlecloudplatform', 'cloudspannerecosystem', 'android', 'chromium',
  'openai', 'anthropics', 'anthropic', 'microsoft', 'azure', 'meta', 'facebook',
  'facebookresearch', 'apple', 'aws', 'aws-samples', 'amazon', 'amzn', 'nvidia',
  'figma', 'vercel', 'vercel-labs', 'cloudflare', 'bytedance', 'alibaba', 'aliyun',
  'tencent', 'baidu', 'huawei', 'deepseek-ai', 'xai-org', 'mistralai', 'huggingface',
  'stripe', 'notion', 'linear', 'adobe', 'jetbrains', 'shopify', 'docker', 'hashicorp',
  'supabase', 'netflix', 'uber', 'airbnb', 'slack', 'atlassian', 'salesforce',
  'oracle', 'ibm', 'intel', 'amd', 'qualcomm', 'samsung', 'sony', 'mozilla',
  'the-shop'
]);

const BIGTECH_ORG_PATTERN_RE =
  /(?:^google|^aws-|^azure-|^microsoft-|^openai-|^anthropic|^nvidia-|ecosystem$|official$|labs$|inc$|corp$)/i;

const BIGTECH_BRAND_LEADING_RE =
  /^(?:google|openai|anthropic|claude\b(?!\s*(?:code|skill|mcp|memory|plugin|hook|wrapper))|gpt-\d|chatgpt\b(?!\s*(?:wrapper|exporter|backup|plugin))|figma\s+for|microsoft|azure|meta\s+(?:ai|llama)|apple\b|amazon|aws\b|nvidia|adobe|canva|notion\s+(?:ai|\d)|stripe\b|vercel\b|cloudflare\b|cursor\s+\d|github\s+copilot)/i;

const NOISE_REPO_RE =
  /(?:^|[\s/_-])(awesome|curated[\s-]list|interview|roadmap|cheatsheet|cheat[\s-]sheet|tutorials?|free[\s-]programming|system[\s-]prompts?|leaked[\s-]prompts?|prompts?[\s-]collection|jailbreak[\s-]?prompts?|codex[\s-]?jailbreak|study[\s-]notes?|course[\s-]notes?|books?[\s-]list|job[\s-]board|hiring|resume[\s-]template)(?:$|[\s/_-])/i;

const NOISE_TAGLINE_RE =
  /\b(?:curated\s+list\s+of|jailbreak\s+prompts?|system\s+prompts?\s+(?:and|for|leaked|collection)|leaked\s+system\s+prompts?|interview\s+questions?\s+and\s+answers?|free\s+programming\s+books?)\b/i;

const AI_SIGNAL_RE =
  /(?<![a-z0-9])(ai|llm|llms|gpt|gpt-\d|chatgpt|claude|gemini|deepseek|mistral|qwen|llama|openai|anthropic|ai[\s-]agents?|coding[\s-]agents?|autonomous[\s-]agents?|voice[\s-]agents?|agentic|mcp|rag|vibe[\s-]coding|system[\s-]prompts?|prompt[\s-]engineering|diffusion|fine-?tun(?:e|ed|ing)|open-weight|open[\s-]weights|model[\s-]weights|tensor[\s-]parallel|transformer|embeddings?|ollama|vllm|gguf|mlx|moe|tok\/s|copilot|cursor\s+(?:ide|ai|rules?)|neural[\s-]net|model[\s-]context|voice[\s-]ai|lora\s+(?:adapter|training|fine-?tun|weights)|language[\s-]models?)(?![a-z0-9])/i;

const ALT_SIGNAL_RE =
  /(?<!not\s+a\s+)(?<!not\s+an\s+)(?<!not\s+)(?:open[\s-]?source\s+alternative\s+to|alternative\s+to|open[\s-]?source\s+replacement\s+for|drop[\s-]?in\s+replacement\s+for|replacement\s+for|self[\s-]?hosted\s+alternative\s+to|clone\s+of|native\s+\w+\s+alternative\s+to)\s+([A-Za-z0-9][A-Za-z0-9.+/\- ]{1,32})/i;

const ALT_GENERIC_RE =
  /(?<!not\s+a\s+)(?<!not\s+)\b(open[\s-]?source\s+alternative|self[\s-]?hosted|alternative\s+to|drop[\s-]?in\s+replacement|free\s+alternative|local\s+alternative)\b/i;

const HARDWARE_RE =
  /\b(esp32|esphome|lvgl|arduino|raspberry\s*pi|fpga|hardware|firmware|embedded|iot|home\s+assistant|lego|technic|modem|lte|sim\s+card|rf|radio|pcb|microcontroller|synth|eurorack|e-?ink|kindle|3d\s+print|robotics?|drone|sensor|bluetooth|ble|usb-?c|keyboard\s+firmware)\b/i;

const CREATIVE_RE =
  /\b(game\s+engine|pixel\s+art|godot|phaser|unity|unreal|shader|3d\b|sculpt|blender|music|audio|daw|midi|drum|piano|guitar|drawing|paint|canvas|vector|svg\b|animation|video\s+editor|film|cinema|photo|camera|typography|font|sans\b|serif\b|color\s+palette|retro|emulator|chess|puzzle|roguelike|rpg|sprite|lua|graffiti|voxel)\b/i;

const NATIVE_RE =
  /\b(macos|mac\s+app|ios\s+app|swiftui|swift\s+native|menubar|menu\s+bar|desktop\s+app|native\s+app|text\s+editor|note[\s-]?taking|markdown|browser|email\s+client|calendar\s+app|offline[\s-]?first|local[\s-]?first|window\s+manager|window\s+switcher|windows\s+11|launcher|screenshot|clipboard|finder|terminal\s+emulator|tui|taskbar|dock\b)\b/i;

const DEVTOOLS_RE =
  /\b(compiler|interpreter|debugger|profiler|linter|formatter|cli\b|sdk\b|database|sqlite|postgres|redis|sql\b|git\b|docker|kubernetes|k8s|ssh\b|proxy|vpn|dns|http|grpc|graphql|websocket|wasm|webassembly|runtime|framework|benchmark|parser|regex|json|yaml|devops|ci\/cd|testing|sandbox|container|kernel|shell|tmux|vim|neovim|api\b)\b/i;

const MYMEMORY_ERROR_RE =
  /(?:MYMEMORY WARNING|QUERY LENGTH LIMIT EXCEEDED|PLEASE SELECT TWO DISTINCT LANGUAGES|INVALID TARGET LANGUAGE|INVALID SOURCE LANGUAGE)/i;

function safeCodePoint(code) {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return '';
  // Reject UTF-16 surrogate halves
  if (code >= 0xd800 && code <= 0xdfff) return '';
  return String.fromCodePoint(code);
}

export function decodeHtmlEntities(input) {
  if (!input) return '';
  return String(input)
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

export function stripHtmlToText(html, maxLen = 600) {
  if (!html) return '';
  const withBreaks = String(html)
    .replace(/<p\b[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href, label) => {
      const cleanLabel = label.replace(/<[^>]+>/g, '').trim();
      return cleanLabel || href;
    })
    .replace(/<[^>]+>/g, ' ');
  const decoded = decodeHtmlEntities(withBreaks)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
  return decoded.length > maxLen ? `${decoded.slice(0, maxLen - 1).trimEnd()}…` : decoded;
}

export function sanitizeHttpUrl(rawUrl, { allowBareDomain = false } = {}) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(candidate)) {
    if (!allowBareDomain) return null;
    if (!/^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+(?:\/.*)?$/.test(candidate)) return null;
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function formatIsoDateUtc(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 10);
}

export function cleanTitleAndSplit(rawTitle, fallbackDesc = '') {
  const cleaned = decodeHtmlEntities(String(rawTitle || ''))
    .replace(/^(?:show|launch|tell)\s+hn\s*[:\-–—]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return { name: 'Untitled', tagline: String(fallbackDesc || '').trim() };
  }

  const dashMatch = cleaned.match(/^(.{2,42}?)\s+[–—-]\s+(.{4,})$/);
  if (dashMatch) {
    return {
      name: dashMatch[1].trim(),
      tagline: dashMatch[2].trim()
    };
  }

  const colonMatch = cleaned.match(/^([A-Za-z0-9][A-Za-z0-9 ._/+&-]{1,34}?):\s+(.{4,})$/);
  if (colonMatch && colonMatch[1].split(/\s+/).length <= 4) {
    return {
      name: colonMatch[1].trim(),
      tagline: colonMatch[2].trim()
    };
  }

  if (fallbackDesc && fallbackDesc.trim() && cleaned.length <= 42) {
    return {
      name: cleaned,
      tagline: decodeHtmlEntities(fallbackDesc).replace(/\s+/g, ' ').trim()
    };
  }

  return {
    name: cleaned,
    tagline: ''
  };
}

export function extractGitHubRepoKey(urlStr) {
  const safe = sanitizeHttpUrl(urlStr);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    if (!/^(?:www\.)?github\.com$/i.test(parsed.hostname)) return null;
    const parts = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
    if (parts.length < 2) return null;
    const owner = parts[0].toLowerCase();
    const repo = parts[1].replace(/\.git$/i, '').toLowerCase();
    if (!owner || !repo) return null;
    return `${owner}/${repo}`;
  } catch {
    return null;
  }
}

export function normalizeCanonicalKey(item) {
  const ghFromRepo = item.github_repo ? String(item.github_repo).trim().toLowerCase() : null;
  const ghFromUrl = extractGitHubRepoKey(item.url) || extractGitHubRepoKey(item.github_url);
  if (ghFromRepo || ghFromUrl) {
    return `gh:${ghFromRepo || ghFromUrl}`;
  }

  const rawUrl = sanitizeHttpUrl(item.url);
  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      const host = u.hostname.replace(/^www\./i, '').toLowerCase();
      const pathname = u.pathname.replace(/\/+$/, '').toLowerCase();

      // Show HN self-posts (news.ycombinator.com/item?id=...) must never collapse into one key
      if (host === 'news.ycombinator.com' && pathname === '/item') {
        const hnId = String(item.hn_id || u.searchParams.get('id') || '').trim();
        if (hnId) return `hn:${hnId}`;
      }

      // Preserve meaningful query parameters (e.g., ?v=..., ?id=...) while stripping tracking noise
      const keptParams = [];
      for (const [k, v] of u.searchParams.entries()) {
        if (!TRACKING_QUERY_PARAM_RE.test(k)) {
          keptParams.push([k.toLowerCase(), v]);
        }
      }
      keptParams.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
      const queryPart = keptParams.length
        ? `?${keptParams.map(([k, v]) => `${k}=${v}`).join('&')}`
        : '';

      return `url:${host}${pathname}${queryPart}`;
    } catch {
      // fall through
    }
  }

  if (item.hn_id) {
    return `hn:${String(item.hn_id).trim()}`;
  }

  const slug = String(item.name || item.raw_title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `name:${slug || 'unknown'}`;
}

export function detectBigTechOrNoise(item) {
  const title = String(item.name || item.raw_title || '').trim();
  const tagline = String(item.tagline || '').trim();
  const repoFull = String(item.github_repo || '').toLowerCase();
  const owner = repoFull ? repoFull.split('/')[0] : String(item.author || '').toLowerCase();

  if (NOISE_REPO_RE.test(title) || NOISE_REPO_RE.test(repoFull) || NOISE_TAGLINE_RE.test(tagline)) {
    return { is_noise: true, is_bigtech: false, reason: 'curated-list-or-tutorial' };
  }
  if (item.primary_source === 'github' && !tagline && !item.hn_points) {
    return { is_noise: true, is_bigtech: false, reason: 'empty-description' };
  }
  if (/\b(?:license|mitnc)\b/i.test(title) && /\b(?:mit-style|license)\b/i.test(tagline)) {
    return { is_noise: true, is_bigtech: false, reason: 'non-product-license' };
  }

  let isBigTech = false;
  if (owner && BIGTECH_ORGS.has(owner)) {
    isBigTech = true;
  } else if (item.owner_type === 'Organization' && item.github_repo) {
    if (BIGTECH_ORGS.has(owner) || BIGTECH_ORG_PATTERN_RE.test(owner)) {
      isBigTech = true;
    }
  }

  if (!isBigTech && BIGTECH_BRAND_LEADING_RE.test(title)) {
    if (!/\b(?:for|to|alternative|wrapper|plugin|client|unofficial)\b/i.test(title.slice(0, 24))) {
      isBigTech = true;
    }
  }
  if (!isBigTech && item.primary_source === 'ph') {
    if (/\b(?:openai's|google's|anthropic's|microsoft's|figma's|meta's)\b/i.test(tagline)) {
      isBigTech = true;
    }
  }

  if (isBigTech && item.owner_type === 'User' && !BIGTECH_ORGS.has(owner)) {
    isBigTech = false;
  }

  return { is_noise: false, is_bigtech: isBigTech, reason: isBigTech ? 'bigtech' : null };
}

export function extractAlternativeTarget(text) {
  const m = String(text || '').match(ALT_SIGNAL_RE);
  if (!m || !m[1]) return null;
  const cleaned = m[1]
    .replace(/\s+(?:for|on|in|with|that|written|built|using|under|via|and|or|which|without)\b.*$/i, '')
    // Stop at sentence boundary (". " or trailing punctuation) while preserving product names like Next.js / Draw.io
    .replace(/\.\s+.*$/, '')
    .replace(/[,;:!?()[\]].*$/, '')
    .replace(/\.+$/, '')
    .trim();
  if (!cleaned || cleaned.length < 2 || cleaned.length > 28) return null;
  if (/^(?:a|an|the|your|my|any|our|some|most|all)\b/i.test(cleaned)) return null;
  return cleaned;
}

export function computeDebateHeat(item) {
  const comments = Number(item && item.hn_comments) || 0;
  const ratio = Number(item && item.debate_ratio) || 0;
  return (comments >= 10 ? ratio * 50 : 0) + comments * 0.9;
}

function buildZhDigest(enriched) {
  const parts = [];
  const catObj = CATEGORIES.find((c) => c.id === enriched.category);
  const catName = catObj ? catObj.name : '独立新品';

  if (enriched.alternative_to) {
    parts.push(`对标 ${enriched.alternative_to} 的开源平替`);
  } else if (enriched.is_bigtech) {
    parts.push(`大厂发布 · ${catName}`);
  } else if (enriched.sources.length >= 2) {
    parts.push(`多平台热门 · ${catName}`);
  } else if (enriched.primary_source === 'github') {
    parts.push(`GitHub 个人新项目 · ${catName}`);
  } else if (enriched.primary_source === 'hn') {
    parts.push(`Show HN 独立新作 · ${catName}`);
  } else {
    parts.push(`Product Hunt 精选 · ${catName}`);
  }

  if (enriched.github_stars >= 1000) {
    parts.push(`${(enriched.github_stars / 1000).toFixed(1)}k★`);
  } else if (enriched.github_stars >= 40) {
    parts.push(`${enriched.github_stars}★`);
  }

  if (enriched.hn_points > 0) {
    if (enriched.debate_ratio >= 0.55 && enriched.hn_comments >= 15) {
      parts.push(`HN ${enriched.hn_points} 赞 / ${enriched.hn_comments} 评热议`);
    } else {
      parts.push(`HN ${enriched.hn_points} 赞 / ${enriched.hn_comments} 评`);
    }
  }

  if (enriched.language) {
    parts.push(`${enriched.language} 编写`);
  } else if (!enriched.is_ai) {
    parts.push('非 AI 项目');
  }

  if (enriched.maker_story) {
    parts.push('含作者自述');
  }

  return parts.join(' · ');
}

export function classifyIndieItem(item, now = new Date()) {
  const headlineText = `${item.name || ''} ${item.tagline || ''} ${(item.topics || []).join(' ')}`;
  const fullText = `${headlineText} ${(item.maker_story || '').slice(0, 220)}`;
  const altTarget = extractAlternativeTarget(headlineText);
  const isAlt = Boolean(altTarget) || ALT_GENERIC_RE.test(headlineText);
  const isAi = AI_SIGNAL_RE.test(fullText);

  let category = 'life';
  if (isAlt && (altTarget || item.github_url)) {
    category = 'alt';
  } else if (HARDWARE_RE.test(headlineText)) {
    category = 'hardware';
  } else if (CREATIVE_RE.test(headlineText)) {
    category = 'creative';
  } else if (NATIVE_RE.test(headlineText)) {
    category = 'native';
  } else if (DEVTOOLS_RE.test(headlineText)) {
    category = 'devtools';
  } else if (isAi) {
    category = 'ai';
  }

  const createdMs = Date.parse(item.created_at || '');
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const ageDays = Number.isFinite(createdMs) && Number.isFinite(nowMs)
    ? Math.max(1, Math.round((nowMs - createdMs) / DAY_MS))
    : 7;

  const hnPoints = Number(item.hn_points) || 0;
  const hnComments = Number(item.hn_comments) || 0;
  const ghStars = Number(item.github_stars) || 0;
  const debateRatio = hnPoints > 0 ? Math.round((hnComments / hnPoints) * 100) / 100 : 0;
  const starsPerDay = ghStars > 0 ? Math.round((ghStars / ageDays) * 10) / 10 : 0;

  const badges = [];
  if (item.sources.length >= 2) {
    badges.push({ id: 'dual_verified', label: '多平台热门', tone: 'gold' });
  }
  if ((debateRatio >= 0.55 && hnComments >= 15) || hnComments >= 60) {
    badges.push({ id: 'hot_debate', label: '讨论热烈', tone: 'coral' });
  }
  if (ghStars >= 500 && ageDays <= 18) {
    badges.push({ id: 'rocket_star', label: '涨星很快', tone: 'gold' });
  }
  if (altTarget) {
    badges.push({ id: 'open_alt', label: `平替 ${altTarget}`, tone: 'indigo' });
  } else if (isAlt) {
    badges.push({ id: 'open_alt', label: '开源平替', tone: 'indigo' });
  }
  if (!isAi && !item.is_bigtech) {
    badges.push({ id: 'wild_craft', label: '非 AI', tone: 'emerald' });
  }
  if (item.maker_story && item.maker_story.length >= 40) {
    badges.push({ id: 'maker_story', label: '有作者自述', tone: 'neutral' });
  }

  const hnScore = hnPoints > 0 ? Math.min(72, Math.log10(hnPoints + 1) * 20.5 + Math.min(18, hnComments * 0.14)) : 0;
  const ghScore = ghStars > 0 ? Math.min(72, Math.log10(ghStars + 1) * 14.5 + Math.min(18, Math.log10(starsPerDay + 1) * 7.2)) : 0;
  const phScore = item.ph_rank ? Math.max(36, 62 - item.ph_rank * 0.7) : 0;
  const dualBonus = item.sources.length >= 2 ? 14 : 0;
  const freshnessBonus = ageDays <= 2 ? 12 : ageDays <= 5 ? 9 : ageDays <= 10 ? 6 : ageDays <= 18 ? 3 : 0;
  const storyBonus = item.maker_story ? 3 : 0;
  const bigtechPenalty = item.is_bigtech ? -12 : 0;

  const indieScore = Math.max(
    18,
    Math.min(99, Math.round(hnScore + ghScore + phScore + dualBonus + freshnessBonus + storyBonus + bigtechPenalty))
  );

  const enriched = {
    ...item,
    category,
    is_ai: isAi,
    is_open_source: Boolean(item.github_url || item.github_repo || /\bopen[\s-]?source\b/i.test(fullText)),
    alternative_to: altTarget,
    age_days: ageDays,
    debate_ratio: debateRatio,
    stars_per_day: starsPerDay,
    indie_score: indieScore,
    badges: badges.slice(0, 4)
  };
  enriched.zh_digest = buildZhDigest(enriched);
  return enriched;
}

function pickEarlierValidIso(a, b) {
  const ma = Date.parse(a || '');
  const mb = Date.parse(b || '');
  if (Number.isFinite(ma) && Number.isFinite(mb)) {
    return ma <= mb ? new Date(ma).toISOString() : new Date(mb).toISOString();
  }
  if (Number.isFinite(ma)) return new Date(ma).toISOString();
  if (Number.isFinite(mb)) return new Date(mb).toISOString();
  return a || b || new Date().toISOString();
}

function allocateUniqueId(canonicalKey, usedIds, fallbackIndex) {
  const base = String(canonicalKey || '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56) || `indie-${fallbackIndex}`;

  if (!usedIds.has(base)) {
    usedIds.add(base);
    return base;
  }

  let suffix = 2;
  while (usedIds.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  const uniqueId = `${base}-${suffix}`;
  usedIds.add(uniqueId);
  return uniqueId;
}

export function mergeAndDedupeItems(rawItems, now = new Date()) {
  const byKey = new Map();

  for (const raw of rawItems) {
    const key = normalizeCanonicalKey(raw);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, {
        ...raw,
        canonical_key: key,
        sources: Array.from(new Set(raw.sources || [raw.primary_source]))
      });
      continue;
    }

    const sources = Array.from(new Set([...existing.sources, ...(raw.sources || [raw.primary_source])]));
    const preferNewTitle =
      existing.primary_source === 'github' && raw.primary_source === 'hn' && raw.tagline && raw.tagline.length > 10;

    byKey.set(key, {
      ...existing,
      name: preferNewTitle ? raw.name : existing.name,
      tagline:
        (raw.tagline && raw.tagline.length > (existing.tagline || '').length && raw.tagline.length <= 180)
          ? raw.tagline
          : existing.tagline,
      url: existing.url || raw.url,
      homepage_url: existing.homepage_url || raw.homepage_url || null,
      sources,
      hn_id: existing.hn_id || raw.hn_id || null,
      hn_url: existing.hn_url || raw.hn_url || null,
      hn_points: Math.max(existing.hn_points || 0, raw.hn_points || 0),
      hn_comments: Math.max(existing.hn_comments || 0, raw.hn_comments || 0),
      github_repo: existing.github_repo || raw.github_repo || null,
      github_url: existing.github_url || raw.github_url || null,
      github_stars: Math.max(existing.github_stars || 0, raw.github_stars || 0),
      language: existing.language || raw.language || null,
      license: existing.license || raw.license || null,
      owner_type: existing.owner_type || raw.owner_type || null,
      topics: Array.from(new Set([...(existing.topics || []), ...(raw.topics || [])])).slice(0, 6),
      ph_url: existing.ph_url || raw.ph_url || null,
      ph_rank: existing.ph_rank || raw.ph_rank || null,
      maker_story: existing.maker_story || raw.maker_story || null,
      author: existing.author || raw.author || null,
      created_at: pickEarlierValidIso(existing.created_at, raw.created_at),
      is_bigtech: Boolean(existing.is_bigtech || raw.is_bigtech)
    });
  }

  const results = [];
  const usedIds = new Set();
  for (const merged of byKey.values()) {
    const filterCheck = detectBigTechOrNoise(merged);
    if (filterCheck.is_noise) continue;
    merged.is_bigtech = Boolean(merged.is_bigtech || filterCheck.is_bigtech);

    const enriched = classifyIndieItem(merged, now);
    enriched.id = allocateUniqueId(merged.canonical_key, usedIds, results.length + 1);
    results.push(enriched);
  }

  results.sort((a, b) => b.indie_score - a.indie_score || b.hn_points - a.hn_points || b.github_stars - a.github_stars);
  return results;
}

export function selectSpotlights(items) {
  const wild = items.filter((item) => !item.is_bigtech);
  const pool = wild.length >= 3 ? wild : items;
  if (!pool.length) return { top_rocket: null, top_debate: null, top_weird: null };

  const used = new Set();

  const topRocket =
    pool.slice().sort((a, b) => {
      const aBoost = (a.age_days <= 7 ? 10 : 0) + (a.sources.length >= 2 ? 8 : 0);
      const bBoost = (b.age_days <= 7 ? 10 : 0) + (b.sources.length >= 2 ? 8 : 0);
      return (b.indie_score + bBoost) - (a.indie_score + aBoost);
    })[0] || null;
  if (topRocket) used.add(topRocket.id);

  const debateCandidates = pool.filter((x) => !used.has(x.id) && x.hn_comments >= 10);
  const topDebate =
    debateCandidates.sort((a, b) => computeDebateHeat(b) - computeDebateHeat(a))[0] ||
    pool.find((x) => !used.has(x.id)) ||
    null;
  if (topDebate) used.add(topDebate.id);

  const weirdCandidates = pool.filter(
    (x) => !used.has(x.id) && !x.is_ai && ['hardware', 'creative', 'life', 'native'].includes(x.category)
  );
  const nonAiFallback = pool.filter((x) => !used.has(x.id) && !x.is_ai);
  const topWeird =
    weirdCandidates.sort((a, b) => {
      const aPref = (a.category === 'hardware' || a.category === 'creative' ? 12 : 0) + (a.maker_story ? 6 : 0);
      const bPref = (b.category === 'hardware' || b.category === 'creative' ? 12 : 0) + (b.maker_story ? 6 : 0);
      return (b.indie_score + bPref) - (a.indie_score + aPref);
    })[0] ||
    nonAiFallback[0] ||
    pool.find((x) => !used.has(x.id)) ||
    null;

  return {
    top_rocket: topRocket ? topRocket.id : null,
    top_debate: topDebate ? topDebate.id : null,
    top_weird: topWeird ? topWeird.id : null
  };
}

export function buildIndieSnapshot(allItems, { now = new Date(), sourceStatus = {}, scannedRaw = 0 } = {}) {
  const wildItems = allItems.filter((x) => !x.is_bigtech);
  const bigtechItems = allItems.filter((x) => x.is_bigtech).slice(0, 12);
  const keptWild = wildItems.slice(0, MAX_ITEMS - bigtechItems.length);
  const items = [...keptWild, ...bigtechItems].sort((a, b) => b.indie_score - a.indie_score);

  const wildTotal = keptWild.length;
  const wildAiCount = keptWild.filter((x) => x.is_ai).length;
  const aiRatioPct = wildTotal > 0 ? Math.round((wildAiCount / wildTotal) * 100) : 0;
  const openSourceCount = keptWild.filter((x) => x.is_open_source).length;
  const openAltCount = keptWild.filter((x) => x.category === 'alt' || Boolean(x.alternative_to)).length;
  const dualVerifiedCount = keptWild.filter((x) => x.sources.length >= 2).length;
  const hotDebateCount = keptWild.filter((x) => x.badges.some((b) => b.id === 'hot_debate')).length;
  const window7dCount = keptWild.filter((x) => x.age_days <= 7).length;

  const catCounts = Object.fromEntries(CATEGORIES.map((c) => [c.id, 0]));
  for (const item of keptWild) {
    if (catCounts[item.category] !== undefined) {
      catCounts[item.category] += 1;
    }
  }
  const categoryBreakdown = CATEGORIES.map((c) => ({
    ...c,
    count: catCounts[c.id] || 0,
    pct: wildTotal > 0 ? Math.round(((catCounts[c.id] || 0) / wildTotal) * 100) : 0
  }));

  const spotlights = selectSpotlights(items);

  return {
    schema_version: 1,
    as_of: formatIsoDateUtc(now),
    updated_at: now.toISOString(),
    sources: sourceStatus,
    summary: {
      scanned_raw: scannedRaw,
      total_items: items.length,
      wild_count: wildTotal,
      bigtech_filtered_count: bigtechItems.length,
      window_7d_count: window7dCount,
      ai_count: wildAiCount,
      non_ai_count: wildTotal - wildAiCount,
      ai_ratio_pct: aiRatioPct,
      open_source_count: openSourceCount,
      open_alt_count: openAltCount,
      dual_verified_count: dualVerifiedCount,
      hot_debate_count: hotDebateCount
    },
    categories: categoryBreakdown,
    spotlights,
    items
  };
}

function resolveGitHubToken() {
  const envToken = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim();
  if (envToken) return envToken;
  try {
    const out = execFileSync('gh', ['auth', 'token'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    if (out) return out;
  } catch {
    // Unauthenticated fallback
  }
  return '';
}

function isNonRetryableHttpStatus(status) {
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

async function curlFallbackAsync(url, headers, timeoutMs) {
  // Pass headers via stdin (-K -) so sensitive tokens never appear in process argv
  const configLines = Object.entries(headers).map(([k, v]) => {
    const safeVal = String(v).replace(/["\r\n]/g, '');
    return `header = "${k}: ${safeVal}"`;
  });
  const child = execFileAsync(
    'curl',
    ['-fsSL', '--max-time', String(Math.ceil(timeoutMs / 1000)), '-K', '-', url],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  );
  if (child.child && child.child.stdin) {
    child.child.stdin.end(`${configLines.join('\n')}\n`);
  }
  const { stdout } = await child;
  return stdout;
}

async function fetchTextWithFallback(url, { headers = {}, fetchImpl = globalThis.fetch, timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  const isCustomFetch = fetchImpl !== globalThis.fetch;
  const finalHeaders = {
    'User-Agent': 'sohod-indie-radar/1.0',
    ...headers
  };

  let lastError;
  for (let attempt = 0; attempt <= (isCustomFetch ? 0 : 1); attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, { signal: controller.signal, headers: finalHeaders });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return await res.text();
    } catch (err) {
      lastError = err;
      if (isNonRetryableHttpStatus(err && err.status)) {
        throw err;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  // Only invoke curl fallback for transport/TLS/timeout failures (not explicit HTTP 4xx/429 rejections)
  if (isCustomFetch || (lastError && typeof lastError.status === 'number')) {
    throw lastError;
  }

  try {
    return await curlFallbackAsync(url, finalHeaders, timeoutMs);
  } catch (curlErr) {
    throw new Error(`${lastError?.message || 'fetch failed'} (curl fallback: ${curlErr.message.split('\n')[0]})`);
  }
}

export async function fetchShowHnSignals({ now = new Date(), fetchImpl = globalThis.fetch } = {}) {
  const nowSec = Math.floor(now.getTime() / 1000);
  const since7d = nowSec - 7 * 86400;
  const since30d = nowSec - 30 * 86400;

  const urls = [
    `https://hn.algolia.com/api/v1/search_by_date?tags=show_hn&numericFilters=${encodeURIComponent(`created_at_i>${since7d},points>=15`)}&hitsPerPage=60`,
    `https://hn.algolia.com/api/v1/search?tags=show_hn&numericFilters=${encodeURIComponent(`created_at_i>${since30d},points>=60`)}&hitsPerPage=50`
  ];

  const seen = new Set();
  const items = [];
  let succeeded = 0;
  let lastErr = null;

  for (const url of urls) {
    try {
      const text = await fetchTextWithFallback(url, { headers: { Accept: 'application/json' }, fetchImpl });
      const json = JSON.parse(text);
      succeeded += 1;
      for (const hit of json.hits || []) {
        if (!hit || !hit.objectID || seen.has(hit.objectID)) continue;
        seen.add(hit.objectID);
        const hnUrl = `https://news.ycombinator.com/item?id=${hit.objectID}`;
        const safeExtUrl = sanitizeHttpUrl(hit.url);
        const rawUrl = safeExtUrl || hnUrl;
        const ghRepo = extractGitHubRepoKey(rawUrl);
        const storyText = stripHtmlToText(hit.story_text || '', 480);
        const { name, tagline } = cleanTitleAndSplit(hit.title || '', storyText.split('\n')[0] || '');

        items.push({
          primary_source: 'hn',
          sources: ['hn'],
          raw_title: hit.title || '',
          name,
          tagline,
          url: rawUrl,
          homepage_url: ghRepo ? null : safeExtUrl,
          hn_id: String(hit.objectID),
          hn_url: hnUrl,
          hn_points: Number(hit.points) || 0,
          hn_comments: Number(hit.num_comments) || 0,
          github_repo: ghRepo,
          github_url: ghRepo ? `https://github.com/${ghRepo}` : null,
          github_stars: 0,
          language: null,
          license: null,
          owner_type: null,
          topics: [],
          ph_url: null,
          ph_rank: null,
          maker_story: storyText || null,
          author: hit.author || null,
          created_at: hit.created_at || now.toISOString(),
          is_bigtech: false
        });
      }
    } catch (err) {
      lastErr = err;
    }
  }

  if (succeeded === 0 && lastErr) throw lastErr;
  return items;
}

export async function fetchGitHubIndieSignals({ now = new Date(), token, fetchImpl = globalThis.fetch } = {}) {
  const resolvedToken = token !== undefined ? token : resolveGitHubToken();
  const since14d = formatIsoDateUtc(new Date(now.getTime() - 14 * DAY_MS));
  const since30d = formatIsoDateUtc(new Date(now.getTime() - 30 * DAY_MS));

  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (resolvedToken) {
    headers.Authorization = `Bearer ${resolvedToken}`;
  }

  const queries = [
    `created:>${since14d} stars:>=50 fork:false archived:false`,
    `created:>${since30d} stars:>=180 fork:false archived:false`
  ];

  const seen = new Set();
  const items = [];
  let succeeded = 0;
  let lastErr = null;

  for (const q of queries) {
    try {
      const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=45`;
      const text = await fetchTextWithFallback(url, { headers, fetchImpl });
      const json = JSON.parse(text);
      succeeded += 1;
      for (const repo of json.items || []) {
        if (!repo || !repo.full_name) continue;
        const key = repo.full_name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);

        const safeHome = sanitizeHttpUrl(repo.homepage, { allowBareDomain: true });
        const safeRepoUrl = sanitizeHttpUrl(repo.html_url);
        if (!safeRepoUrl) continue;
        const cleanDesc = decodeHtmlEntities(repo.description || '').replace(/\s+/g, ' ').trim();
        const prettyName = repo.name || repo.full_name.split('/')[1];

        items.push({
          primary_source: 'github',
          sources: ['github'],
          raw_title: repo.full_name,
          name: prettyName,
          tagline: cleanDesc,
          url: safeHome || safeRepoUrl,
          homepage_url: safeHome,
          hn_id: null,
          hn_url: null,
          hn_points: 0,
          hn_comments: 0,
          github_repo: repo.full_name,
          github_url: safeRepoUrl,
          github_stars: Number(repo.stargazers_count) || 0,
          language: repo.language || null,
          license: repo.license && repo.license.spdx_id && repo.license.spdx_id !== 'NOASSERTION'
            ? repo.license.spdx_id
            : null,
          owner_type: repo.owner && repo.owner.type ? repo.owner.type : null,
          topics: Array.isArray(repo.topics) ? repo.topics.slice(0, 6) : [],
          ph_url: null,
          ph_rank: null,
          maker_story: null,
          author: repo.owner && repo.owner.login ? repo.owner.login : null,
          created_at: repo.created_at || now.toISOString(),
          is_bigtech: false
        });
      }
    } catch (err) {
      lastErr = err;
    }
  }

  if (succeeded === 0 && lastErr) throw lastErr;
  return items;
}

export function parseProductHuntAtom(xmlText, now = new Date()) {
  const entries = [...String(xmlText || '').matchAll(/<entry>([\s\S]*?)<\/entry>/g)];
  const items = [];

  entries.forEach((match, idx) => {
    const block = match[1];
    const titleRaw = (block.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1] || '';
    const linkMatch = block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/) ||
      block.match(/<link[^>]*href=["']([^"']+)["']/);
    const link = sanitizeHttpUrl(linkMatch ? decodeHtmlEntities(linkMatch[1]) : '');
    const published = (block.match(/<published>([\s\S]*?)<\/published>/) || [])[1] ||
      (block.match(/<updated>([\s\S]*?)<\/updated>/) || [])[1] ||
      now.toISOString();
    const author = decodeHtmlEntities(((block.match(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>/) || [])[1] || '').trim());
    const contentRaw = (block.match(/<content[^>]*>([\s\S]*?)<\/content>/) || [])[1] || '';
    const decodedContent = decodeHtmlEntities(contentRaw);
    const firstParagraph = (decodedContent.match(/<p>([\s\S]*?)<\/p>/i) || [])[1] || '';
    const tagline = stripHtmlToText(firstParagraph, 180);
    const name = decodeHtmlEntities(titleRaw).replace(/\s+/g, ' ').trim();

    if (!name || !link) return;

    items.push({
      primary_source: 'ph',
      sources: ['ph'],
      raw_title: name,
      name,
      tagline: tagline || name,
      url: link,
      homepage_url: link,
      hn_id: null,
      hn_url: null,
      hn_points: 0,
      hn_comments: 0,
      github_repo: null,
      github_url: null,
      github_stars: 0,
      language: null,
      license: null,
      owner_type: null,
      topics: [],
      ph_url: link,
      ph_rank: idx + 1,
      maker_story: null,
      author: author || null,
      created_at: published.trim(),
      is_bigtech: false
    });
  });

  return items;
}

export async function fetchProductHuntSignals({ now = new Date(), fetchImpl = globalThis.fetch } = {}) {
  const url = 'https://www.producthunt.com/feed';
  const xml = await fetchTextWithFallback(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; sohod-indie-radar/1.0)',
      Accept: 'application/atom+xml, application/xml, text/xml'
    },
    fetchImpl
  });
  return parseProductHuntAtom(xml, now).slice(0, 35);
}

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

export function stripVolatileFields(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const { updated_at: _u, ...rest } = snapshot;
  return rest;
}

export function hasMajorityChinese(text) {
  const s = String(text || '').trim();
  if (!s) return false;
  const zhMatches = s.match(/[\u4e00-\u9fff]/g) || [];
  const latinMatches = s.match(/[A-Za-z]/g) || [];
  return zhMatches.length >= 4 && zhMatches.length * 2 >= latinMatches.length;
}

export function shouldTranslateTitle(name) {
  const s = String(name || '').trim();
  if (!s || hasMajorityChinese(s)) return false;
  const words = s.split(/\s+/).filter(Boolean);
  if (words.length >= 4) return true;
  if (words.length >= 3 && s.length >= 24) return true;
  return false;
}

export function shouldTranslateText(text) {
  const s = String(text || '').trim();
  if (!s || s.length < 4 || hasMajorityChinese(s)) return false;
  return /[A-Za-z]{2,}/.test(s);
}

function isValidCachedTranslation(zh, src) {
  if (typeof zh !== 'string') return false;
  const trimmed = zh.trim();
  if (!trimmed || trimmed.toLowerCase() === String(src || '').trim().toLowerCase()) return false;
  if (MYMEMORY_ERROR_RE.test(trimmed)) return false;
  return true;
}

export function buildEncodedTranslationBatches(texts, { maxItems = TRANSLATE_BATCH_SIZE, maxEncodedChars = TRANSLATE_MAX_ENCODED_CHARS } = {}) {
  const batches = [];
  let currentBatch = [];
  let currentEncoded = 0;

  for (const raw of texts) {
    const str = String(raw || '');
    const encodedLen = encodeURIComponent(str).length + 4; // "&q=" overhead
    if (
      currentBatch.length >= maxItems ||
      (currentBatch.length > 0 && currentEncoded + encodedLen > maxEncodedChars)
    ) {
      batches.push(currentBatch);
      currentBatch = [];
      currentEncoded = 0;
    }
    currentBatch.push(str);
    currentEncoded += encodedLen;
  }
  if (currentBatch.length > 0) batches.push(currentBatch);
  return batches;
}

async function translateChunkClients5(texts, { fetchImpl = globalThis.fetch } = {}) {
  const params = new URLSearchParams();
  params.set('client', 'dict-chrome-ex');
  params.set('sl', 'auto');
  params.set('tl', 'zh-CN');
  for (const t of texts) {
    params.append('q', t);
  }
  const url = `https://clients5.google.com/translate_a/t?${params.toString()}`;
  const raw = await fetchTextWithFallback(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; sohod-indie-radar/1.0)',
      Accept: 'application/json'
    },
    fetchImpl,
    timeoutMs: 10000
  });
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length !== texts.length) {
    throw new Error(`Unexpected clients5 response length (${Array.isArray(parsed) ? parsed.length : 'non-array'} vs ${texts.length})`);
  }
  return parsed.map((entry) => {
    if (typeof entry === 'string') return entry.trim();
    if (Array.isArray(entry) && typeof entry[0] === 'string') return entry[0].trim();
    return '';
  });
}

async function translateSingleMyMemory(text, { fetchImpl = globalThis.fetch } = {}) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=en|zh-CN`;
  const raw = await fetchTextWithFallback(url, {
    headers: { Accept: 'application/json' },
    fetchImpl,
    timeoutMs: 10000
  });
  const parsed = JSON.parse(raw);
  const translated = parsed && parsed.responseData && parsed.responseData.translatedText;
  if (typeof translated === 'string' && isValidCachedTranslation(translated, text)) {
    return decodeHtmlEntities(translated.trim());
  }
  return '';
}

export async function translateItemsInPlace(items, { prevSnapshot = null, fetchImpl = globalThis.fetch, translateBatchImpl, fallbackSingleImpl } = {}) {
  const cacheByText = new Map();
  if (prevSnapshot && Array.isArray(prevSnapshot.items)) {
    for (const old of prevSnapshot.items) {
      if (old.name && isValidCachedTranslation(old.name_zh, old.name)) cacheByText.set(old.name, old.name_zh.trim());
      if (old.tagline && isValidCachedTranslation(old.tagline_zh, old.tagline)) cacheByText.set(old.tagline, old.tagline_zh.trim());
      if (old.maker_story && isValidCachedTranslation(old.maker_story_zh, old.maker_story)) cacheByText.set(old.maker_story, old.maker_story_zh.trim());
    }
  }

  const pendingSet = new Set();
  for (const item of items) {
    item.name_zh = null;
    item.tagline_zh = null;
    item.maker_story_zh = null;

    if (shouldTranslateTitle(item.name)) {
      if (cacheByText.has(item.name)) item.name_zh = cacheByText.get(item.name);
      else pendingSet.add(item.name);
    }
    if (shouldTranslateText(item.tagline) && item.tagline !== item.name) {
      if (cacheByText.has(item.tagline)) item.tagline_zh = cacheByText.get(item.tagline);
      else pendingSet.add(item.tagline);
    }
    if (shouldTranslateText(item.maker_story)) {
      if (cacheByText.has(item.maker_story)) item.maker_story_zh = cacheByText.get(item.maker_story);
      else pendingSet.add(item.maker_story);
    }
  }

  const pendingList = Array.from(pendingSet);
  const translatedMap = new Map(cacheByText);
  let translatedCount = 0;
  let failedCount = 0;
  let consecutiveFallbackFailures = 0;
  let circuitOpen = false;

  const batches = buildEncodedTranslationBatches(pendingList);
  const allowRealFallback = !translateBatchImpl || Boolean(fallbackSingleImpl);

  let cursor = 0;
  async function worker() {
    while (cursor < batches.length) {
      const batch = batches[cursor++];
      try {
        const results = translateBatchImpl
          ? await translateBatchImpl(batch)
          : await translateChunkClients5(batch, { fetchImpl });
        batch.forEach((src, i) => {
          const zh = results && results[i] ? String(results[i]).trim() : '';
          if (isValidCachedTranslation(zh, src)) {
            translatedMap.set(src, zh);
            translatedCount += 1;
          } else {
            failedCount += 1;
          }
        });
      } catch {
        if (!allowRealFallback || circuitOpen) {
          failedCount += batch.length;
          continue;
        }
        for (const src of batch) {
          if (circuitOpen) {
            failedCount += 1;
            continue;
          }
          try {
            const zh = fallbackSingleImpl
              ? await fallbackSingleImpl(src)
              : await translateSingleMyMemory(src, { fetchImpl });
            if (isValidCachedTranslation(zh, src)) {
              translatedMap.set(src, zh.trim());
              translatedCount += 1;
              consecutiveFallbackFailures = 0;
            } else {
              failedCount += 1;
              consecutiveFallbackFailures += 1;
            }
          } catch {
            failedCount += 1;
            consecutiveFallbackFailures += 1;
          }
          if (consecutiveFallbackFailures >= MYMEMORY_CIRCUIT_BREAKER_LIMIT) {
            circuitOpen = true;
          }
        }
      }
    }
  }

  if (batches.length > 0) {
    await Promise.all(Array.from({ length: Math.min(TRANSLATE_CONCURRENCY, batches.length) }, () => worker()));
  }

  for (const item of items) {
    if (shouldTranslateTitle(item.name) && !item.name_zh && translatedMap.has(item.name)) {
      item.name_zh = translatedMap.get(item.name);
    }
    if (shouldTranslateText(item.tagline) && item.tagline !== item.name && !item.tagline_zh && translatedMap.has(item.tagline)) {
      item.tagline_zh = translatedMap.get(item.tagline);
    }
    if (shouldTranslateText(item.maker_story) && !item.maker_story_zh && translatedMap.has(item.maker_story)) {
      item.maker_story_zh = translatedMap.get(item.maker_story);
    }
  }

  return {
    cached: cacheByText.size,
    requested: pendingList.length,
    translated: translatedCount,
    failed: failedCount,
    circuit_tripped: circuitOpen
  };
}

function retainPreviousSourceItems(prevSnapshot, sourceKey) {
  if (!prevSnapshot || !Array.isArray(prevSnapshot.items)) return [];
  return prevSnapshot.items
    .filter((item) => item && (item.primary_source === sourceKey || (Array.isArray(item.sources) && item.sources.includes(sourceKey))))
    .map((item) => ({
      ...item,
      sources: Array.isArray(item.sources) && item.sources.length ? item.sources.slice() : [sourceKey]
    }));
}

export async function syncIndieRadar({
  now = new Date(),
  force = false,
  outputPath = DEFAULT_OUTPUT_PATH,
  token,
  fetchImpl = globalThis.fetch,
  translate = true,
  translateBatchImpl,
  fallbackSingleImpl,
  sourceFetchersOverride
} = {}) {
  const prevSnapshot = readJsonSafe(outputPath);

  const sourceFetchers = sourceFetchersOverride || [
    ['hn', () => fetchShowHnSignals({ now, fetchImpl })],
    ['github', () => fetchGitHubIndieSignals({ now, token, fetchImpl })],
    ['ph', () => fetchProductHuntSignals({ now, fetchImpl })]
  ];

  const settled = await Promise.allSettled(sourceFetchers.map(([, fn]) => fn()));
  const rawItems = [];
  const sourceStatus = {};
  const warnings = [];
  let succeededSources = 0;

  settled.forEach((res, idx) => {
    const key = sourceFetchers[idx][0];
    if (res.status === 'fulfilled') {
      succeededSources += 1;
      const list = res.value || [];
      sourceStatus[key] = { ok: true, count: list.length };
      rawItems.push(...list);
    } else {
      const reason = res.reason?.message || String(res.reason);
      const retained = retainPreviousSourceItems(prevSnapshot, key);
      sourceStatus[key] = { ok: false, count: retained.length, fallback: retained.length > 0, error: reason };
      warnings.push(`${key}: ${reason}${retained.length ? ` (retained ${retained.length} cached items)` : ''}`);
      rawItems.push(...retained);
    }
  });

  if (succeededSources === 0) {
    throw new Error(`All indie radar sources failed (${warnings.join('; ')})`);
  }

  const merged = mergeAndDedupeItems(rawItems, now);
  const nextSnapshot = buildIndieSnapshot(merged, {
    now,
    sourceStatus,
    scannedRaw: rawItems.length
  });

  // Guard against overwriting a healthy historical snapshot with a severely degraded sample
  if (
    prevSnapshot &&
    prevSnapshot.summary &&
    prevSnapshot.summary.wild_count >= MIN_WILD_ITEMS_GUARD &&
    nextSnapshot.summary.wild_count < MIN_WILD_ITEMS_GUARD
  ) {
    throw new Error(
      `Refusing to overwrite snapshot: wild_count dropped to ${nextSnapshot.summary.wild_count} (< ${MIN_WILD_ITEMS_GUARD})`
    );
  }

  let translationStats = { cached: 0, requested: 0, translated: 0, failed: 0, circuit_tripped: false };
  if (translate) {
    translationStats = await translateItemsInPlace(nextSnapshot.items, {
      prevSnapshot,
      fetchImpl,
      translateBatchImpl,
      fallbackSingleImpl
    });
    if (translationStats.failed > 0) {
      warnings.push(`translate: ${translationStats.failed}/${translationStats.requested} strings skipped`);
    }
  }

  const changed =
    force ||
    !prevSnapshot ||
    JSON.stringify(stripVolatileFields(prevSnapshot)) !== JSON.stringify(stripVolatileFields(nextSnapshot));

  if (changed) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(nextSnapshot, null, 2)}\n`, 'utf8');
  }

  return {
    changed,
    warnings,
    translationStats,
    snapshot: nextSnapshot
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const force = process.argv.includes('--force');
  syncIndieRadar({ force })
    .then((res) => {
      const s = res.snapshot.summary;
      console.log(
        `[sync-indie-radar] date=${res.snapshot.as_of} raw=${s.scanned_raw} kept=${s.total_items} ` +
          `wild=${s.wild_count} bigtech=${s.bigtech_filtered_count} ai_pct=${s.ai_ratio_pct}% ` +
          `dual=${s.dual_verified_count} translated=${res.translationStats.translated}/${res.translationStats.requested} ` +
          `changed=${res.changed}`
      );
      if (res.warnings.length > 0) {
        console.warn(`[sync-indie-radar] warnings:\n- ${res.warnings.join('\n- ')}`);
      }
    })
    .catch((err) => {
      console.error('[sync-indie-radar] failed:', err.message);
      process.exitCode = 1;
    });
}
