#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const DEFAULT_TOOLS_PATH = path.join(ROOT_DIR, '_data', 'release_tools.yml');
const DEFAULT_CATEGORIES_PATH = path.join(ROOT_DIR, '_data', 'release_categories.yml');
const DEFAULT_OUTPUT_PATH = path.join(ROOT_DIR, '_data', 'release_radar.json');

export const GITHUB_API_BASE = 'https://api.github.com';
export const XCODE_RELEASES_URL = 'https://xcodereleases.com/data.json';
export const FLUTTER_RELEASES_URL = 'https://storage.googleapis.com/flutter_infra_release/releases/releases_macos.json';
export const GO_DL_URL = 'https://go.dev/dl/?mode=json';
export const ANTIGRAVITY_CHANGELOG_URL = 'https://antigravity.google/docs/changelog/';
export const CLAUDE_DESKTOP_CHANGELOG_URL = 'https://claude.com/docs/cowork/changelog';
export const CODEX_CHANGELOG_URL = 'https://developers.openai.com/codex/changelog/';

export const FETCH_CONCURRENCY = 4;
export const FETCH_RETRIES = 2;
export const FETCH_TIMEOUT_MS = 15000;
export const MAX_HIGHLIGHTS = 5;
export const MAX_RECENT_RELEASES = 3;
export const MAX_NOTES_EXCERPT_CHARS = 2400;

export const HOT_WINDOW_DAYS = 3;
export const RECENT_WINDOW_DAYS = 14;
export const MONTH_WINDOW_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const TRANSLATE_BATCH_SIZE = 6;
const TRANSLATE_MAX_ENCODED_CHARS = 1450;
const TRANSLATE_CONCURRENCY = 2;
const MYMEMORY_CIRCUIT_BREAKER_LIMIT = 5;

const PRERELEASE_TAG_RE =
  /(?:^|[._-])(alpha|beta|rc|canary|nightly|dev|pre|next|snapshot|insiders|preview|experimental)(?:[._-]|\d|$)/i;

const MYMEMORY_ERROR_RE =
  /(?:MYMEMORY WARNING|QUERY LENGTH LIMIT EXCEEDED|PLEASE SELECT TWO DISTINCT LANGUAGES|INVALID TARGET LANGUAGE|INVALID SOURCE LANGUAGE)/i;

function parseYamlRawValue(raw) {
  const trimmed = String(raw || '').trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed.slice(1, -1).replace(/\\\\/g, '\\').replace(/\\"/g, '"');
    }
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  const unquoted = trimmed.replace(/\s+#.*$/, '').trim();
  return parseYamlScalar(unquoted);
}

/**
 * Parse flat YAML sequence entries with optional indented scalar lists (e.g., tags).
 * Zero external dependencies.
 */
export function parseSimpleYamlList(content) {
  const records = [];
  let current = null;
  let activeArrayKey = null;

  for (const rawLine of String(content || '').split(/\r?\n/)) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line || /^\s*#/.test(line)) continue;

    const itemMatch = line.match(/^- ([a-z0-9_]+):\s*(.*)$/i);
    if (itemMatch) {
      if (current) records.push(current);
      current = {};
      activeArrayKey = null;
      current[itemMatch[1]] = parseYamlRawValue(itemMatch[2]);
      continue;
    }

    if (!current) continue;

    const listItemMatch = line.match(/^ {2,4}-\s+(.+)$/);
    if (listItemMatch && activeArrayKey) {
      if (!Array.isArray(current[activeArrayKey])) current[activeArrayKey] = [];
      current[activeArrayKey].push(String(parseYamlRawValue(listItemMatch[1])));
      continue;
    }

    const fieldMatch = line.match(/^  ([a-z0-9_]+):\s*(.*)$/i);
    if (fieldMatch) {
      const key = fieldMatch[1];
      const rawVal = fieldMatch[2];
      if (rawVal === '') {
        activeArrayKey = key;
        current[key] = [];
      } else {
        activeArrayKey = null;
        current[key] = parseYamlRawValue(rawVal);
      }
    }
  }

  if (current) records.push(current);
  return records;
}

function parseYamlScalar(val) {
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (val === 'null' || val === '~') return null;
  return val;
}

export function parseToolsYaml(content) {
  return parseSimpleYamlList(content).map((item) => ({
    id: String(item.id || '').trim(),
    name: String(item.name || '').trim(),
    family: item.family ? String(item.family).trim() : null,
    track: item.track ? String(item.track).trim() : null,
    category: String(item.category || '').trim(),
    source_type: String(item.source_type || 'github_release').trim(),
    repo: item.repo ? String(item.repo).trim() : null,
    tag_pattern: item.tag_pattern ? String(item.tag_pattern).trim() : null,
    upgrade_cmd: item.upgrade_cmd ? String(item.upgrade_cmd).trim() : null,
    summary: String(item.summary || '').trim(),
    docs_url: item.docs_url ? sanitizeHttpUrl(item.docs_url) : null,
    featured: Boolean(item.featured),
    tags: Array.isArray(item.tags) ? item.tags.map((t) => String(t).trim()).filter(Boolean) : []
  }));
}

export function parseCategoriesYaml(content) {
  return parseSimpleYamlList(content).map((cat) => ({
    id: String(cat.id || '').trim(),
    name: String(cat.name || '').trim(),
    icon: String(cat.icon || 'new_releases').trim(),
    tone: String(cat.tone || cat.id || 'ai').trim(),
    description: String(cat.description || '').trim()
  }));
}

export function sanitizeHttpUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  try {
    const parsed = new URL(s);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function formatDateUTC(date) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 10);
}

/**
 * Extract semantic version tuple from diverse tag conventions:
 * v2.1.358, rust-v0.180.0, ai@7.1.21, bun-v1.5.0, swift-6.4.4-RELEASE, go1.27.5, 27.3
 */
export function extractSemver(rawTag) {
  const tag = String(rawTag || '').trim();
  if (!tag) return null;
  const match = tag.match(/(?:^|[^0-9])(\d+)\.(\d+)(?:\.(\d+))?(?:$|[^0-9])/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: match[3] !== undefined ? Number(match[3]) : 0
  };
}

export function compareSemver(aTag, bTag) {
  const a = extractSemver(aTag);
  const b = extractSemver(bTag);
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

export function normalizeDisplayVersion(rawTag, sourceType = 'github_release') {
  const tag = String(rawTag || '').trim();
  if (!tag) return '';
  if (sourceType === 'go_dl') {
    return tag.startsWith('go') ? tag : `go${tag}`;
  }
  if (sourceType === 'xcode_releases') {
    return tag.replace(/^Xcode\s+/i, 'v');
  }
  const exactMatch = tag.match(/(\d+\.\d+(?:\.\d+)?)/);
  if (exactMatch) return `v${exactMatch[1]}`;
  return tag;
}

export function normalizePrereleaseVersion(rawTag) {
  const tag = String(rawTag || '').trim();
  if (!tag) return '';
  const match = tag.match(/(\d+\.\d+(?:\.\d+)?(?:[-.](?:alpha|beta|rc|canary|nightly|dev|pre|next|preview|insiders)[0-9a-z.-]*)?)/i);
  const formatted = match ? `v${match[1]}` : tag;
  return formatted.length > 24 ? `${formatted.slice(0, 23)}…` : formatted;
}

/**
 * Determine semantic version bump type while enforcing SemVer invariants so comparing
 * against an older maintenance branch (e.g., v7.1.21 vs v6.0.354 or go1.27.5 vs go1.26.12)
 * never misclassifies a patch release as a major/minor bump.
 */
export function detectVersionBump(currentTag, previousTag) {
  const curr = extractSemver(currentTag);
  if (!curr) return 'other';
  if (curr.patch > 0) return 'patch';

  const prev = extractSemver(previousTag);
  if (!prev) {
    if (curr.minor > 0) return 'minor';
    if (curr.major > 0) return 'major';
    return 'other';
  }
  if (curr.major > prev.major) {
    return curr.minor === 0 ? 'major' : 'minor';
  }
  if (curr.major === prev.major && curr.minor > prev.minor) return 'minor';
  if (curr.major === prev.major && curr.minor === prev.minor && curr.patch > prev.patch) return 'patch';
  return 'other';
}

export function isPrereleaseTag(tagName) {
  const tag = String(tagName || '').trim();
  if (!tag) return false;
  return PRERELEASE_TAG_RE.test(tag);
}

function extractTagPrefix(tagPattern) {
  if (!tagPattern) return null;
  const stripped = String(tagPattern).replace(/^\^/, '');
  const m = stripped.match(/^([a-z0-9._/@-]+?)(?:\\d|v\\d)/i);
  if (!m) return null;
  const prefix = m[1];
  // Ignore bare optional 'v?' prefix
  if (/^v\??$/i.test(prefix)) return null;
  return prefix;
}

/**
 * Select stable releases (sorted by semver desc so older LTS backports never shadow the latest line)
 * and optional strictly-higher prerelease from GitHub Releases array.
 */
export function selectStableReleases(releases, tagPattern = null) {
  const list = Array.isArray(releases) ? releases : [];
  let regex = null;
  if (tagPattern) {
    try {
      regex = new RegExp(tagPattern);
    } catch {
      regex = null;
    }
  }

  const nonDraft = list
    .filter((r) => r && !r.draft && r.tag_name)
    .sort((a, b) => Date.parse(b.published_at || b.created_at || 0) - Date.parse(a.published_at || a.created_at || 0));

  const stable = [];
  const seenTags = new Set();

  for (const rel of nonDraft) {
    const tag = String(rel.tag_name).trim();
    if (seenTags.has(tag)) continue;
    if (rel.prerelease || isPrereleaseTag(tag)) continue;
    if (regex && !regex.test(tag)) continue;
    seenTags.add(tag);
    stable.push(rel);
  }

  // Sort stable releases by semver descending (published_at desc as tie-breaker)
  stable.sort((a, b) => {
    const cmp = compareSemver(b.tag_name, a.tag_name);
    if (cmp !== 0) return cmp;
    return Date.parse(b.published_at || b.created_at || 0) - Date.parse(a.published_at || a.created_at || 0);
  });

  // Track latest prerelease only if strictly higher semver than latest stable & newer
  const latestStable = stable[0] || null;
  const latestStableTs = latestStable ? Date.parse(latestStable.published_at || latestStable.created_at || 0) : 0;
  const requiredPrefix = extractTagPrefix(tagPattern);
  let latestPrerelease = null;
  for (const rel of nonDraft) {
    const tag = String(rel.tag_name).trim();
    const isPre = Boolean(rel.prerelease || isPrereleaseTag(tag));
    if (!isPre) continue;
    if (requiredPrefix && !tag.startsWith(requiredPrefix)) continue;
    const ts = Date.parse(rel.published_at || rel.created_at || 0);
    const strictlyHigher = !latestStable || compareSemver(tag, latestStable.tag_name) > 0;
    if (strictlyHigher && Number.isFinite(ts) && ts > latestStableTs) {
      latestPrerelease = rel;
      break;
    }
  }

  return { stable, latestPrerelease };
}

export function computeFreshness(publishedAt, now = new Date()) {
  if (!publishedAt) return 'quiet';
  const pubMs = Date.parse(publishedAt);
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  if (!Number.isFinite(pubMs) || !Number.isFinite(nowMs)) return 'quiet';
  const ageDays = Math.max(0, (nowMs - pubMs) / DAY_MS);
  if (ageDays <= HOT_WINDOW_DAYS) return 'hot';
  if (ageDays <= RECENT_WINDOW_DAYS) return 'recent';
  if (ageDays <= MONTH_WINDOW_DAYS) return 'month';
  return 'quiet';
}

const HEADING_KIND_RULES = [
  { kind: 'breaking', re: /\b(breaking|deprecat|migration|removed|incompatible|major\s+change)/i },
  { kind: 'perf', re: /\b(perf|performance|speed|benchmark|memory|optimi[sz])/i },
  { kind: 'feat', re: /\b(highlight|feature|new\b|enhancement|improv|added|what'?s\s+new|core\s+change)/i },
  { kind: 'fix', re: /\b(fix|bug|security|patch|regression|stabil)/i }
];

const NOISE_SECTION_RE =
  /^(?:new\s+contributors?|contributors?|full\s+changelog|checksums?|sha256|assets?|downloads?|install(?:ation)?|verification|sponsors?|acknowledgements?|thanks\s+to)\b/i;

const NOISE_BULLET_RE =
  /^(?:full\s+changelog|chore(?:\(deps(?:-dev)?\))?:|build\(deps\):|bump\s+\S+\s+from\s+|updated\s+dependencies|(?:@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+(?:[-+][\w.-]+)?$|merge\s+pull\s+request|merge\s+branch|release\s+v?\d|update\s+changelog|@[\w-]+(?:\s+made\s+their\s+first\s+contribution|\s*$)|thanks\s+to\s+@|see\s+the\s+full\s+changelog|co-authored-by:)/i;

const KIND_PRIORITY = { breaking: 0, feat: 1, perf: 2, fix: 3, other: 4 };

function classifyHeading(headingText) {
  const clean = headingText.replace(/[^\w\s'-]/g, ' ').trim();
  for (const rule of HEADING_KIND_RULES) {
    if (rule.re.test(clean)) return rule.kind;
  }
  return 'other';
}

function classifyBullet(text, sectionKind) {
  if (
    /(?:^|\b)(?:breaking\s+change|breaking:|\[breaking\]|⚠️|🚨|deprecat(?:ed|ion)|removed\s+support|no\s+longer\s+support)/i.test(
      text
    )
  ) {
    return 'breaking';
  }
  if (/^(?:feat(?:\([^)]*\))?:|✨|🚀|add(?:ed|s)?\b|support\b|introduc(?:e|ed|ing)\b|new\b)/i.test(text)) {
    return 'feat';
  }
  if (/^(?:perf(?:\([^)]*\))?:|⚡|improv(?:e|ed)\s+(?:perf|speed|memory|startup|build)|faster\b|optimi[sz])/i.test(text)) {
    return 'perf';
  }
  if (/^(?:fix(?:\([^)]*\))?:|🐛|🔒|security:|resolv(?:e|ed)\b|fix(?:ed|es)?\b|prevent\b)/i.test(text)) {
    return 'fix';
  }
  return sectionKind || 'other';
}

function cleanMarkdownLine(raw) {
  return String(raw || '')
    // Strip HTML comments and tags
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    // Strip markdown images
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    // Unwrap escaped markdown brackets like \[`sha`] first
    .replace(/\\([[\]()*_`])/g, '$1')
    // Unwrap markdown links [label](url) -> label BEFORE simplifying bare GitHub URLs
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    // Strip Node.js style leading commit sha prefix "[`e849f9ed85`] - " or "[e849f9ed85] - "
    .replace(/^\[`?[0-9a-f]{7,12}`?\]\s*[-–—:]\s*/i, '')
    // Convert "by @user in https://github.com/owner/repo/pull/123" -> "(#123)"
    .replace(/\s+by\s+@[\w.-]+\s+in\s+https?:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/(\d+)\b/gi, ' (#$1)')
    // Strip trailing "by @user"
    .replace(/\s+by\s+@[\w.-]+\s*$/i, '')
    // Convert bare GitHub PR/issue URLs to (#123)
    .replace(/https?:\/\/github\.com\/[^/\s]+\/[^/\s]+\/(?:pull|issues)\/(\d+)\b/gi, '(#$1)')
    // Strip bold/italic emphasis wrappers while keeping backticks
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/(^|[\s(])__([^_]+)__([\s).,;:]|$)/g, '$1$2$3')
    // Normalize leading emoji clutter
    .replace(/^[\u{1F300}-\u{1FAFF}\u2600-\u27BF\uFE0F]+\s*/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateClean(text, maxLen = 200) {
  const s = String(text || '').trim();
  if (s.length <= maxLen) return s;
  const slice = s.slice(0, maxLen - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > maxLen * 0.65 ? slice.slice(0, lastSpace) : slice;
  return `${cut.replace(/[,:;.\s-]+$/, '')}…`;
}

/**
 * Parse GitHub Release Markdown body into structured highlights + cleaned excerpt.
 */
export function extractReleaseHighlights(markdownBody, options = {}) {
  const maxHighlights = options.maxHighlights || MAX_HIGHLIGHTS;
  const maxExcerpt = options.maxExcerpt || MAX_NOTES_EXCERPT_CHARS;
  const raw = String(markdownBody || '').replace(/\r\n/g, '\n');

  if (!raw.trim()) {
    return { highlights: [], has_breaking: false, notes_excerpt: '' };
  }

  const stripped = raw
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*$/gim, '')
    .trim();

  const lines = stripped.split('\n');
  let sectionKind = 'other';
  let skipSection = false;
  let inCodeFence = false;
  const candidates = [];
  const proseFallback = [];
  const excerptLines = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (/^```/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;
    if (!trimmed) continue;

    // Heading line
    const headingMatch = trimmed.match(/^#{1,6}\s+(.+)$/);
    if (headingMatch) {
      const headingText = cleanMarkdownLine(headingMatch[1]);
      if (NOISE_SECTION_RE.test(headingText)) {
        skipSection = true;
        continue;
      }
      skipSection = false;
      sectionKind = classifyHeading(headingText);
      excerptLines.push(`## ${headingText}`);
      continue;
    }

    if (skipSection) continue;
    if (/^[-*_]{3,}$/.test(trimmed)) continue;
    if (/^\*\*Full Changelog\*\*:/i.test(trimmed) || /^Full Changelog:/i.test(trimmed)) continue;

    // Bullet item (including lightly nested sub-bullets under label-only bullets like "- Deprecations:")
    const bulletMatch = rawLine.match(/^\s{0,6}(?:[-*•]|\d+\.)\s+(.+)$/);
    if (bulletMatch) {
      const cleaned = cleanMarkdownLine(bulletMatch[1]);
      if (cleaned.length < 28 && /[:：]$/.test(cleaned)) {
        const subKind = classifyHeading(cleaned);
        if (subKind !== 'other') sectionKind = subKind;
        continue;
      }
      if (cleaned.length < 14 || NOISE_BULLET_RE.test(cleaned)) continue;
      if (/^@[\w.-]+(?:\s*,\s*@[\w.-]+)*$/.test(cleaned)) continue;
      const kind = classifyBullet(cleaned, sectionKind);
      candidates.push({
        kind,
        text: truncateClean(cleaned, 200),
        order: candidates.length
      });
      excerptLines.push(`- ${cleaned}`);
      continue;
    }

    // Non-bullet prose line
    const prose = cleanMarkdownLine(trimmed.replace(/^>\s*/, ''));
    if (prose.length >= 18 && !NOISE_BULLET_RE.test(prose)) {
      excerptLines.push(prose);
      if (proseFallback.length < 3 && !/^https?:\/\//i.test(prose)) {
        proseFallback.push({
          kind: classifyBullet(prose, sectionKind),
          text: truncateClean(prose, 200),
          order: proseFallback.length
        });
      }
    }
  }

  // Deduplicate and rank candidates
  const sourcePool = candidates.length > 0 ? candidates : proseFallback;
  const deduped = [];
  const seenKeys = new Set();
  for (const item of sourcePool) {
    const normKey = item.text.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '').slice(0, 64);
    if (!normKey || seenKeys.has(normKey)) continue;
    seenKeys.add(normKey);
    deduped.push(item);
  }

  deduped.sort((a, b) => {
    const pa = KIND_PRIORITY[a.kind] ?? 4;
    const pb = KIND_PRIORITY[b.kind] ?? 4;
    if (pa !== pb) return pa - pb;
    return a.order - b.order;
  });

  const highlights = deduped.slice(0, maxHighlights).map(({ kind, text }) => ({
    kind,
    text,
    text_zh: null
  }));

  const hasBreaking = deduped.some((item) => item.kind === 'breaking');
  const notesExcerpt = truncateClean(excerptLines.join('\n'), maxExcerpt);

  return {
    highlights,
    has_breaking: hasBreaking,
    notes_excerpt: notesExcerpt
  };
}

function hasCjk(text) {
  return /[\u3400-\u9fff]/.test(String(text || ''));
}

function isValidTranslation(translated, source) {
  const zh = String(translated || '').trim();
  const src = String(source || '').trim();
  if (!zh || zh.length < 2) return false;
  if (MYMEMORY_ERROR_RE.test(zh)) return false;
  if (zh.toLowerCase() === src.toLowerCase()) return false;
  return hasCjk(zh);
}

function buildEncodedTranslationBatches(texts) {
  const batches = [];
  let current = [];
  let encodedLen = 0;

  for (const text of texts) {
    const cost = encodeURIComponent(text).length + 4;
    if (current.length > 0 && (current.length >= TRANSLATE_BATCH_SIZE || encodedLen + cost > TRANSLATE_MAX_ENCODED_CHARS)) {
      batches.push(current);
      current = [];
      encodedLen = 0;
    }
    current.push(text);
    encodedLen += cost;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

async function fetchText(url, { headers = {}, timeoutMs = FETCH_TIMEOUT_MS, fetchImpl = globalThis.fetch } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { headers, signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status} for ${url}`);
      err.status = res.status;
      throw err;
    }
    return await res.text();
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function translateChunkClients5(texts, { fetchImpl = globalThis.fetch } = {}) {
  const params = new URLSearchParams();
  params.set('client', 'dict-chrome-ex');
  params.set('sl', 'auto');
  params.set('tl', 'zh-CN');
  for (const t of texts) params.append('q', t);

  const url = `https://clients5.google.com/translate_a/t?${params.toString()}`;
  const raw = await fetchText(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; sohod-release-radar/1.0)',
      Accept: 'application/json'
    },
    timeoutMs: 10000,
    fetchImpl
  });
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length !== texts.length) {
    throw new Error('Unexpected clients5 translate response shape');
  }
  return parsed.map((entry) => {
    if (typeof entry === 'string') return entry.trim();
    if (Array.isArray(entry) && typeof entry[0] === 'string') return entry[0].trim();
    return '';
  });
}

async function translateSingleMyMemory(text, { fetchImpl = globalThis.fetch } = {}) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.slice(0, 480))}&langpair=en|zh-CN`;
  const raw = await fetchText(url, {
    headers: { Accept: 'application/json' },
    timeoutMs: 10000,
    fetchImpl
  });
  const parsed = JSON.parse(raw);
  const translated = parsed && parsed.responseData && parsed.responseData.translatedText;
  return typeof translated === 'string' ? translated.trim() : '';
}

/**
 * Translate highlight bullets into Chinese in place with incremental cache from prevSnapshot.
 */
export async function translateHighlightsInPlace(
  tools,
  { prevSnapshot = null, fetchImpl = globalThis.fetch, translateBatchImpl, fallbackSingleImpl, skipTranslation = false } = {}
) {
  const cacheByText = new Map();
  if (prevSnapshot && Array.isArray(prevSnapshot.tools)) {
    for (const oldTool of prevSnapshot.tools) {
      if (!Array.isArray(oldTool.highlights)) continue;
      for (const h of oldTool.highlights) {
        if (h && h.text && isValidTranslation(h.text_zh, h.text)) {
          cacheByText.set(h.text, String(h.text_zh).trim());
        }
      }
    }
  }

  const pendingSet = new Set();
  for (const tool of tools) {
    if (!Array.isArray(tool.highlights)) continue;
    for (const h of tool.highlights) {
      if (!h || !h.text) continue;
      if (hasCjk(h.text)) {
        h.text_zh = h.text;
        continue;
      }
      if (h.text_zh && isValidTranslation(h.text_zh, h.text)) {
        cacheByText.set(h.text, h.text_zh);
        continue;
      }
      if (cacheByText.has(h.text)) {
        h.text_zh = cacheByText.get(h.text);
      } else if (!skipTranslation) {
        pendingSet.add(h.text);
      }
    }
  }

  if (skipTranslation || pendingSet.size === 0) {
    return { cached: cacheByText.size, translated: 0, failed: 0 };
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
        batch.forEach((src, idx) => {
          const zh = results && results[idx] ? String(results[idx]).trim() : '';
          if (isValidTranslation(zh, src)) {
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
            if (isValidTranslation(zh, src)) {
              translatedMap.set(src, zh);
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

  await Promise.all(Array.from({ length: Math.min(TRANSLATE_CONCURRENCY, batches.length) }, () => worker()));

  for (const tool of tools) {
    if (!Array.isArray(tool.highlights)) continue;
    for (const h of tool.highlights) {
      if (h && !h.text_zh && translatedMap.has(h.text)) {
        h.text_zh = translatedMap.get(h.text);
      }
    }
  }

  return { cached: cacheByText.size, translated: translatedCount, failed: failedCount };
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

async function fetchJsonWithRetry(url, { headers = {}, fetchImpl = globalThis.fetch } = {}) {
  let lastErr = null;
  for (let attempt = 0; attempt <= FETCH_RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetchImpl(url, { headers, signal: controller.signal });
      clearTimeout(timer);
      if (res.status === 404) return { status: 404, data: null };
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const err = new Error(`HTTP ${res.status} for ${url}: ${text.slice(0, 140)}`);
        err.status = res.status;
        if ((res.status >= 500 || res.status === 429) && attempt < FETCH_RETRIES) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          continue;
        }
        throw err;
      }
      return { status: res.status, data: await res.json() };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (err && typeof err.status === 'number' && err.status >= 400 && err.status < 500 && err.status !== 429) {
        throw err;
      }
      if (attempt < FETCH_RETRIES) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      throw lastErr;
    }
  }
  throw lastErr;
}

function buildGitHubHeaders(token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'sohod-release-radar-sync/1.0',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function fetchGitHubStars(repo, token, fetchImpl) {
  if (!repo) return { stars: 0, archived: false, repoUrl: null };
  try {
    const resp = await fetchJsonWithRetry(`${GITHUB_API_BASE}/repos/${repo}`, {
      headers: buildGitHubHeaders(token),
      fetchImpl
    });
    if (resp.status === 200 && resp.data) {
      return {
        stars: typeof resp.data.stargazers_count === 'number' ? resp.data.stargazers_count : 0,
        archived: Boolean(resp.data.archived || resp.data.disabled),
        repoUrl: sanitizeHttpUrl(resp.data.html_url) || `https://github.com/${repo}`
      };
    }
  } catch {
    // Non-fatal for external-feed tools
  }
  return { stars: 0, archived: false, repoUrl: `https://github.com/${repo}` };
}

async function fetchGitHubReleaseTool(tool, categoryMap, token, now, fetchImpl) {
  const headers = buildGitHubHeaders(token);
  const baseUrl = `${GITHUB_API_BASE}/repos/${tool.repo}`;

  const [repoResp, relListResp] = await Promise.all([
    fetchJsonWithRetry(baseUrl, { headers, fetchImpl }),
    fetchJsonWithRetry(`${baseUrl}/releases?per_page=100`, { headers, fetchImpl })
  ]);

  if (repoResp.status === 404 || !repoResp.data) {
    throw new Error(`Repository not found: ${tool.repo}`);
  }

  let rawReleases = Array.isArray(relListResp.data) ? relListResp.data : [];
  let { stable, latestPrerelease } = selectStableReleases(rawReleases, tool.tag_pattern);

  // Fallback to /releases/latest if the first 25 entries were all canary/alpha prereleases
  if (stable.length === 0) {
    const latestResp = await fetchJsonWithRetry(`${baseUrl}/releases/latest`, { headers, fetchImpl });
    if (latestResp.status === 200 && latestResp.data && latestResp.data.tag_name) {
      rawReleases = [latestResp.data, ...rawReleases];
      ({ stable, latestPrerelease } = selectStableReleases(rawReleases, tool.tag_pattern));
      // If tag_pattern still filtered it out, accept /releases/latest directly when non-prerelease
      if (stable.length === 0 && !latestResp.data.prerelease && !isPrereleaseTag(latestResp.data.tag_name)) {
        stable = [latestResp.data];
      }
    }
  }

  const latest = stable[0] || null;
  const previous = stable[1] || null;

  if (!latest) {
    throw new Error(`No stable release found for ${tool.repo}`);
  }

  const latestTag = String(latest.tag_name).trim();
  const prevTag = previous ? String(previous.tag_name).trim() : null;
  const publishedAt = latest.published_at || latest.created_at || null;
  const releaseUrl = sanitizeHttpUrl(latest.html_url) || `https://github.com/${tool.repo}/releases`;
  const parsedNotes = extractReleaseHighlights(latest.body || '');

  const recentReleases = stable.slice(0, MAX_RECENT_RELEASES).map((rel, idx) => {
    const tag = String(rel.tag_name).trim();
    const nextOlder = stable[idx + 1] ? String(stable[idx + 1].tag_name).trim() : null;
    const relNotes = idx === 0 ? parsedNotes : extractReleaseHighlights(rel.body || '', { maxHighlights: 3, maxExcerpt: 400 });
    return {
      tag,
      version: normalizeDisplayVersion(tag, tool.source_type),
      published_at: rel.published_at || rel.created_at || null,
      url: sanitizeHttpUrl(rel.html_url) || releaseUrl,
      bump_type: detectVersionBump(tag, nextOlder),
      highlight_count: relNotes.highlights.length
    };
  });

  const catObj = categoryMap.get(tool.category);
  return {
    id: tool.id,
    name: tool.name,
    category: tool.category,
    category_name: catObj ? catObj.name : tool.category,
    source_type: tool.source_type,
    repo: tool.repo,
    repo_url: sanitizeHttpUrl(repoResp.data.html_url) || `https://github.com/${tool.repo}`,
    docs_url: tool.docs_url || null,
    upgrade_cmd: tool.upgrade_cmd,
    summary: tool.summary,
    featured: tool.featured,
    tags: tool.tags,
    stars: typeof repoResp.data.stargazers_count === 'number' ? repoResp.data.stargazers_count : 0,
    archived: Boolean(repoResp.data.archived || repoResp.data.disabled),
    latest_version: latestTag,
    display_version: normalizeDisplayVersion(latestTag, tool.source_type),
    prev_version: prevTag ? normalizeDisplayVersion(prevTag, tool.source_type) : null,
    bump_type: detectVersionBump(latestTag, prevTag),
    published_at: publishedAt,
    release_url: releaseUrl,
    latest_prerelease: latestPrerelease ? normalizePrereleaseVersion(latestPrerelease.tag_name) : null,
    prerelease_url: latestPrerelease ? sanitizeHttpUrl(latestPrerelease.html_url) : null,
    freshness: computeFreshness(publishedAt, now),
    has_breaking: parsedNotes.has_breaking,
    highlights: parsedNotes.highlights,
    notes_excerpt: parsedNotes.notes_excerpt,
    recent_releases: recentReleases
  };
}

function formatXcodeDate(dateObj) {
  if (!dateObj || !dateObj.year || !dateObj.month || !dateObj.day) return null;
  const y = String(dateObj.year).padStart(4, '0');
  const m = String(dateObj.month).padStart(2, '0');
  const d = String(dateObj.day).padStart(2, '0');
  return `${y}-${m}-${d}T00:00:00Z`;
}

function describeXcodePrerelease(relObj) {
  if (!relObj || typeof relObj !== 'object') return '';
  if (relObj.rc) return `RC ${relObj.rc}`;
  if (relObj.beta) return `Beta ${relObj.beta}`;
  if (relObj.gmSeed) return `GM Seed ${relObj.gmSeed}`;
  return 'Beta';
}

async function fetchXcodeReleaseTool(tool, categoryMap, now, fetchImpl) {
  const resp = await fetchJsonWithRetry(XCODE_RELEASES_URL, {
    headers: { Accept: 'application/json', 'User-Agent': 'sohod-release-radar-sync/1.0' },
    fetchImpl
  });
  const list = Array.isArray(resp.data) ? resp.data : [];
  if (list.length === 0) throw new Error('Empty xcodereleases.com response');

  const stableList = [];
  const seenStable = new Set();
  for (const item of list) {
    const isStable = Boolean(item && item.version && item.version.release && item.version.release.release === true);
    if (!isStable) continue;
    const verNum = String(item.version.number || '').trim();
    if (!verNum || seenStable.has(verNum)) continue;
    seenStable.add(verNum);
    stableList.push(item);
    if (stableList.length >= MAX_RECENT_RELEASES + 1) break;
  }

  const latest = stableList[0];
  const prev = stableList[1] || null;
  if (!latest) throw new Error('No stable Xcode release found');

  const latestDate = formatXcodeDate(latest.date);
  const latestTs = latestDate ? Date.parse(latestDate) : 0;

  // Check if there is a newer Beta / RC
  let latestPre = null;
  for (const item of list) {
    const rel = item && item.version && item.version.release;
    if (!rel || rel.release === true) continue;
    const preDate = formatXcodeDate(item.date);
    const preTs = preDate ? Date.parse(preDate) : 0;
    if (
      preTs >= latestTs &&
      compareSemver(item.version.number, latest.version.number) > 0
    ) {
      latestPre = item;
      break;
    }
  }

  const sdks = latest.sdks || {};
  const sdkParts = [];
  if (Array.isArray(sdks.iOS) && sdks.iOS[0]) sdkParts.push(`iOS ${sdks.iOS[0].number}`);
  if (Array.isArray(sdks.macOS) && sdks.macOS[0]) sdkParts.push(`macOS ${sdks.macOS[0].number}`);
  if (Array.isArray(sdks.visionOS) && sdks.visionOS[0]) sdkParts.push(`visionOS ${sdks.visionOS[0].number}`);
  if (Array.isArray(sdks.watchOS) && sdks.watchOS[0]) sdkParts.push(`watchOS ${sdks.watchOS[0].number}`);

  const swiftVer =
    latest.compilers && Array.isArray(latest.compilers.swift) && latest.compilers.swift[0]
      ? latest.compilers.swift[0].number
      : null;

  const highlights = [];
  if (latest.version.build) {
    highlights.push({
      kind: 'feat',
      text: `Xcode ${latest.version.number} stable release (Build ${latest.version.build}).`,
      text_zh: `Xcode ${latest.version.number} 正式版发布（构建号 ${latest.version.build}）。`
    });
  }
  if (sdkParts.length > 0) {
    highlights.push({
      kind: 'feat',
      text: `Bundled SDKs: ${sdkParts.join(', ')}.`,
      text_zh: `内置系统 SDK：${sdkParts.join('、')}。`
    });
  }
  if (swiftVer) {
    highlights.push({
      kind: 'feat',
      text: `Ships with Swift ${swiftVer} compiler toolchain.`,
      text_zh: `内置 Swift ${swiftVer} 编译器工具链。`
    });
  }
  if (latest.requires) {
    highlights.push({
      kind: 'other',
      text: `Minimum host requirement: macOS ${latest.requires} or later.`,
      text_zh: `最低系统要求：macOS ${latest.requires} 及以上版本。`
    });
  }

  const notesUrl =
    sanitizeHttpUrl(latest.links && latest.links.notes && latest.links.notes.url) ||
    tool.docs_url ||
    'https://developer.apple.com/documentation/xcode-release-notes';

  const recentReleases = stableList.slice(0, MAX_RECENT_RELEASES).map((item, idx) => {
    const nextOlder = stableList[idx + 1] ? stableList[idx + 1].version.number : null;
    return {
      tag: `Xcode-${item.version.number}`,
      version: `v${item.version.number}`,
      published_at: formatXcodeDate(item.date),
      url: sanitizeHttpUrl(item.links && item.links.notes && item.links.notes.url) || notesUrl,
      bump_type: detectVersionBump(item.version.number, nextOlder),
      highlight_count: idx === 0 ? highlights.length : 1
    };
  });

  const catObj = categoryMap.get(tool.category);
  return {
    id: tool.id,
    name: tool.name,
    category: tool.category,
    category_name: catObj ? catObj.name : tool.category,
    source_type: tool.source_type,
    repo: null,
    repo_url: 'https://xcodereleases.com/',
    docs_url: notesUrl,
    upgrade_cmd: tool.upgrade_cmd,
    summary: tool.summary,
    featured: tool.featured,
    tags: tool.tags,
    stars: 0,
    archived: false,
    latest_version: `Xcode ${latest.version.number}`,
    display_version: `v${latest.version.number}`,
    prev_version: prev ? `v${prev.version.number}` : null,
    bump_type: detectVersionBump(latest.version.number, prev ? prev.version.number : null),
    published_at: latestDate,
    release_url: notesUrl,
    latest_prerelease: latestPre ? `v${latestPre.version.number} ${describeXcodePrerelease(latestPre.version.release)}` : null,
    prerelease_url: latestPre
      ? sanitizeHttpUrl(latestPre.links && latestPre.links.notes && latestPre.links.notes.url) || notesUrl
      : null,
    freshness: computeFreshness(latestDate, now),
    has_breaking: false,
    highlights,
    notes_excerpt: highlights.map((h) => `- ${h.text}`).join('\n'),
    recent_releases: recentReleases
  };
}

async function fetchFlutterReleaseTool(tool, categoryMap, token, now, fetchImpl) {
  const [flResp, ghMeta] = await Promise.all([
    fetchJsonWithRetry(FLUTTER_RELEASES_URL, {
      headers: { Accept: 'application/json', 'User-Agent': 'sohod-release-radar-sync/1.0' },
      fetchImpl
    }),
    fetchGitHubStars(tool.repo, token, fetchImpl)
  ]);

  const payload = flResp.data;
  if (!payload || !Array.isArray(payload.releases)) {
    throw new Error('Invalid Flutter releases JSON');
  }

  const stableUnique = [];
  const seenVer = new Set();
  for (const rel of payload.releases) {
    if (!rel || rel.channel !== 'stable' || !rel.version) continue;
    if (seenVer.has(rel.version)) continue;
    seenVer.add(rel.version);
    stableUnique.push(rel);
    if (stableUnique.length >= MAX_RECENT_RELEASES + 1) break;
  }

  const latest = stableUnique[0];
  const prev = stableUnique[1] || null;
  if (!latest) throw new Error('No stable Flutter release found');

  const betaFirst = payload.releases.find(
    (r) =>
      r &&
      r.channel === 'beta' &&
      compareSemver(r.version, latest.version) > 0 &&
      Date.parse(r.release_date || 0) > Date.parse(latest.release_date || 0)
  );

  const highlights = [
    {
      kind: 'feat',
      text: `Flutter ${latest.version} stable channel release.`,
      text_zh: `Flutter ${latest.version} 稳定通道正式发布。`
    }
  ];
  if (latest.dart_sdk_version) {
    highlights.push({
      kind: 'feat',
      text: `Bundled Dart SDK ${latest.dart_sdk_version}.`,
      text_zh: `内置 Dart SDK ${latest.dart_sdk_version}。`
    });
  }
  if (prev) {
    highlights.push({
      kind: 'other',
      text: `Compare commits from ${prev.version} to ${latest.version} on GitHub.`,
      text_zh: `可在 GitHub 对比 ${prev.version} → ${latest.version} 的完整变更提交。`
    });
  }

  const releaseUrl = `https://github.com/${tool.repo}/releases/tag/${encodeURIComponent(latest.version)}`;
  const recentReleases = stableUnique.slice(0, MAX_RECENT_RELEASES).map((rel, idx) => {
    const nextOlder = stableUnique[idx + 1] ? stableUnique[idx + 1].version : null;
    return {
      tag: rel.version,
      version: `v${rel.version}`,
      published_at: rel.release_date || null,
      url: `https://github.com/${tool.repo}/releases/tag/${encodeURIComponent(rel.version)}`,
      bump_type: detectVersionBump(rel.version, nextOlder),
      highlight_count: idx === 0 ? highlights.length : 1
    };
  });

  const catObj = categoryMap.get(tool.category);
  return {
    id: tool.id,
    name: tool.name,
    category: tool.category,
    category_name: catObj ? catObj.name : tool.category,
    source_type: tool.source_type,
    repo: tool.repo,
    repo_url: ghMeta.repoUrl,
    docs_url: tool.docs_url || 'https://docs.flutter.dev/release/release-notes',
    upgrade_cmd: tool.upgrade_cmd,
    summary: tool.summary,
    featured: tool.featured,
    tags: tool.tags,
    stars: ghMeta.stars,
    archived: ghMeta.archived,
    latest_version: latest.version,
    display_version: `v${latest.version}`,
    prev_version: prev ? `v${prev.version}` : null,
    bump_type: detectVersionBump(latest.version, prev ? prev.version : null),
    published_at: latest.release_date || null,
    release_url: tool.docs_url || releaseUrl,
    latest_prerelease: betaFirst ? `v${betaFirst.version}` : null,
    prerelease_url: betaFirst ? `https://docs.flutter.dev/release/archive` : null,
    freshness: computeFreshness(latest.release_date, now),
    has_breaking: false,
    highlights,
    notes_excerpt: highlights.map((h) => `- ${h.text}`).join('\n'),
    recent_releases: recentReleases
  };
}

async function fetchGitHubTagDate(repo, tagName, token, fetchImpl) {
  try {
    const headers = buildGitHubHeaders(token);
    const refResp = await fetchJsonWithRetry(
      `${GITHUB_API_BASE}/repos/${repo}/git/ref/tags/${encodeURIComponent(tagName)}`,
      { headers, fetchImpl }
    );
    const obj = refResp.data && refResp.data.object;
    if (!obj || !obj.url) return null;
    const targetResp = await fetchJsonWithRetry(obj.url, { headers, fetchImpl });
    const d = targetResp.data;
    if (!d) return null;
    return (
      (d.tagger && d.tagger.date) ||
      (d.committer && d.committer.date) ||
      (d.author && d.author.date) ||
      null
    );
  } catch {
    return null;
  }
}

async function fetchGoReleaseTool(tool, categoryMap, token, now, fetchImpl, prevRecord = null) {
  const [goResp, ghMeta] = await Promise.all([
    fetchJsonWithRetry(GO_DL_URL, {
      headers: { Accept: 'application/json', 'User-Agent': 'sohod-release-radar-sync/1.0' },
      fetchImpl
    }),
    fetchGitHubStars(tool.repo, token, fetchImpl)
  ]);

  const list = Array.isArray(goResp.data) ? goResp.data : [];
  const stableList = list.filter((x) => x && x.stable && x.version);
  const latest = stableList[0];
  const prev = stableList[1] || null;
  if (!latest) throw new Error('No stable Go release found on go.dev');

  const tagDates = await Promise.all(
    stableList.slice(0, MAX_RECENT_RELEASES).map((entry) => fetchGitHubTagDate(tool.repo, entry.version, token, fetchImpl))
  );
  const publishedAt =
    tagDates[0] ||
    (prevRecord && prevRecord.latest_version === latest.version ? prevRecord.published_at || null : null);
  const releaseUrl = `https://go.dev/doc/devel/release#${encodeURIComponent(latest.version)}`;

  const sv = extractSemver(latest.version);
  const minorSeries = sv ? `go${sv.major}.${sv.minor}` : latest.version;
  const highlights = [
    {
      kind: 'feat',
      text: `${latest.version} official stable release (${minorSeries} series).`,
      text_zh: `${latest.version} 官方稳定版发布（${minorSeries} 分支系列）。`
    }
  ];
  if (prev) {
    highlights.push({
      kind: 'other',
      text: `Parallel supported maintenance branch: ${prev.version}.`,
      text_zh: `并行维护的上一稳定分支：${prev.version}。`
    });
  }
  highlights.push({
    kind: 'fix',
    text: `Includes standard library, compiler, and runtime security/bug fixes — see go.dev release history.`,
    text_zh: `包含标准库、编译器与运行时安全及缺陷修复，详情见 go.dev 官方发布记录。`
  });

  const recentReleases = stableList.slice(0, MAX_RECENT_RELEASES).map((entry, idx) => {
    const nextOlder = stableList[idx + 1] ? stableList[idx + 1].version : null;
    return {
      tag: entry.version,
      version: entry.version,
      published_at: tagDates[idx] || null,
      url: `https://go.dev/doc/devel/release#${encodeURIComponent(entry.version)}`,
      bump_type: detectVersionBump(entry.version, nextOlder),
      highlight_count: idx === 0 ? highlights.length : 1
    };
  });

  const catObj = categoryMap.get(tool.category);
  return {
    id: tool.id,
    name: tool.name,
    category: tool.category,
    category_name: catObj ? catObj.name : tool.category,
    source_type: tool.source_type,
    repo: tool.repo,
    repo_url: ghMeta.repoUrl,
    docs_url: tool.docs_url || 'https://go.dev/doc/devel/release',
    upgrade_cmd: tool.upgrade_cmd,
    summary: tool.summary,
    featured: tool.featured,
    tags: tool.tags,
    stars: ghMeta.stars,
    archived: ghMeta.archived,
    latest_version: latest.version,
    display_version: latest.version,
    prev_version: prev ? prev.version : null,
    bump_type: detectVersionBump(latest.version, prev ? prev.version : null),
    published_at: publishedAt,
    release_url: releaseUrl,
    latest_prerelease: null,
    prerelease_url: null,
    freshness: computeFreshness(publishedAt, now),
    has_breaking: false,
    highlights,
    notes_excerpt: highlights.map((h) => `- ${h.text}`).join('\n'),
    recent_releases: recentReleases
  };
}

function stripHtmlToLines(htmlSnippet) {
  return String(htmlSnippet || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<(?:li|p|h[1-6]|div|tr|br)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/<[^>]*$/g, ' ')
    .replace(/^[^<\n]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length >= 8 && !/^data-[a-z0-9-]+=/i.test(line));
}

function parseFlexibleDateIso(raw) {
  if (!raw) return null;
  const trimmed = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return `${trimmed}T00:00:00Z`;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  return `${formatDateUTC(new Date(ms))}T00:00:00Z`;
}

export function parseAntigravityAppHtml(html, baseUrl = ANTIGRAVITY_CHANGELOG_URL) {
  const source = String(html || '');
  const markerRe = /id="(rel-hub-(\d+\.\d+\.\d+))"(?:\s+[^>]*?data-release-time="(\d+)")?[^>]*>/gi;
  const matches = [...source.matchAll(markerRe)];
  const entries = [];
  const seen = new Set();

  for (let i = 0; i < matches.length && entries.length < 6; i += 1) {
    const m = matches[i];
    const anchor = m[1];
    const ver = `v${m[2]}`;
    if (seen.has(ver)) continue;
    seen.add(ver);

    const start = m.index + m[0].length;
    const rawEnd = i + 1 < matches.length ? matches[i + 1].index : Math.min(source.length, start + 9000);
    const chunk = source.slice(start, Math.min(rawEnd, start + 9000));

    let publishedAt = null;
    if (m[3] && Number.isFinite(Number(m[3]))) {
      publishedAt = `${formatDateUTC(new Date(Number(m[3])))}T00:00:00Z`;
    } else {
      const dateMatch = chunk.match(/\b((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4})\b/i);
      if (dateMatch) publishedAt = parseFlexibleDateIso(dateMatch[1]);
    }

    const lines = stripHtmlToLines(chunk).filter(
      (line) => !/^v?\d+\.\d+\.\d+(?:\s+Latest)?(?:\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4})?$/i.test(line) &&
        !/^(Latest|Fixes|Improvements|New|Overview)\s*(\(\d+\))?$/i.test(line) &&
        !/^(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}$/i.test(line)
    );
    const body = lines.slice(0, 12).map((l) => `- ${l}`).join('\n');
    entries.push({
      version: ver,
      published_at: publishedAt,
      release_url: `${baseUrl.replace(/#.*$/, '')}#${anchor}`,
      body
    });
  }
  return entries;
}

export function parseClaudeDesktopHtml(html, baseUrl = CLAUDE_DESKTOP_CHANGELOG_URL) {
  const source = String(html || '');
  const markerRe = /id="(v(\d+(?:-\d+){1,3}))"[^>]*>/gi;
  const matches = [...source.matchAll(markerRe)];
  const entries = [];
  const seen = new Set();

  for (let i = 0; i < matches.length && entries.length < 6; i += 1) {
    const m = matches[i];
    const anchor = m[1];
    const ver = `v${m[2].replace(/-/g, '.')}`;
    if (seen.has(ver)) continue;
    seen.add(ver);

    const start = m.index + m[0].length;
    const rawEnd = i + 1 < matches.length ? matches[i + 1].index : Math.min(source.length, start + 9000);
    const chunk = source.slice(start, Math.min(rawEnd, start + 9000));

    const dateMatch = chunk.match(/\b(\d{4}-\d{2}-\d{2})\b/) ||
      chunk.match(/\b((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4})\b/i);
    const publishedAt = dateMatch ? parseFlexibleDateIso(dateMatch[1]) : null;

    const lines = stripHtmlToLines(chunk).filter(
      (line) => !/^v?\d+(?:\.\d+){1,3}$/i.test(line) && !/^\d{4}-\d{2}-\d{2}$/.test(line) && !/^(General|For administrators of SSH hosts:)$/i.test(line)
    );
    const body = lines.slice(0, 12).map((l) => `- ${l}`).join('\n');
    entries.push({
      version: ver,
      published_at: publishedAt,
      release_url: `${baseUrl.replace(/#.*$/, '')}#${anchor}`,
      body
    });
  }
  return entries;
}

export function parseCodexAppHtml(html, baseUrl = CODEX_CHANGELOG_URL) {
  const source = String(html || '');
  const markerRe = /data-codex-topics="([^"]*codex-app[^"]*)"[^>]*>/gi;
  const matches = [...source.matchAll(markerRe)];
  const entries = [];
  const seen = new Set();

  for (let i = 0; i < matches.length && entries.length < 6; i += 1) {
    const m = matches[i];
    const start = m.index + m[0].length;
    const nextTopicIdx = source.indexOf('data-codex-topics="', start);
    const end = nextTopicIdx !== -1 ? Math.min(nextTopicIdx, start + 9000) : Math.min(source.length, start + 9000);
    const chunk = source.slice(start, end);

    const timeMatch = chunk.match(/<time[^>]*>([^<]+)<\/time>/i);
    const publishedAt = timeMatch ? parseFlexibleDateIso(timeMatch[1]) : null;

    const headingMatch = chunk.match(/<h[23][^>]*>([\s\S]*?)<\/h[23]>/i);
    const headingText = headingMatch ? headingMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';
    const verMatch = headingText.match(/\b(\d+\.\d+(?:\.\d+)?)\b/);
    const ver = verMatch ? `v${verMatch[1]}` : (publishedAt ? `v${publishedAt.slice(0, 10).replace(/-/g, '.')}` : null);
    if (!ver || seen.has(ver)) continue;
    seen.add(ver);

    const lines = stripHtmlToLines(chunk).filter(
      (line) => !/^\d{4}-\d{2}-\d{2}$/.test(line) && line !== headingText && !/^Codex app\s+\d/i.test(line)
    );
    const summaryLines = headingText && !/^Codex app\s+\d/i.test(headingText)
      ? [headingText, ...lines]
      : lines;
    const body = summaryLines.slice(0, 12).map((l) => `- ${l}`).join('\n');
    entries.push({
      version: ver,
      published_at: publishedAt,
      release_url: baseUrl,
      body
    });
  }
  return entries;
}

async function fetchWebChangelogTool(tool, categoryMap, now, fetchImpl, url, parserFn) {
  const html = await fetchText(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ReleaseRadar/1.0)', Accept: 'text/html' },
    timeoutMs: FETCH_TIMEOUT_MS,
    fetchImpl
  });
  const entries = parserFn(html, url);
  if (!entries.length) {
    throw new Error(`${tool.id}: no releases parsed from ${url}`);
  }

  const latest = entries[0];
  const prev = entries[1] || null;
  const extracted = extractReleaseHighlights(latest.body, { maxHighlights: MAX_HIGHLIGHTS });
  const highlights = extracted.highlights.length
    ? extracted.highlights
    : [{ kind: 'other', text: `${tool.name} ${latest.version} updated`, text_zh: `${tool.name} ${latest.version} 已发布更新` }];

  const recentReleases = entries.slice(0, MAX_RECENT_RELEASES).map((entry, idx) => {
    const info = idx === 0 ? extracted : extractReleaseHighlights(entry.body, { maxHighlights: 3 });
    return {
      version: entry.version,
      tag: entry.version,
      published_at: entry.published_at,
      url: entry.release_url || url,
      bump_type: detectVersionBump(entry.version, entries[idx + 1] ? entries[idx + 1].version : null),
      has_breaking: info.has_breaking,
      highlight_count: info.highlights.length || 1
    };
  });

  const catObj = categoryMap.get(tool.category);
  return {
    id: tool.id,
    name: tool.name,
    family: tool.family,
    track: tool.track,
    category: tool.category,
    category_name: catObj ? catObj.name : tool.category,
    source_type: tool.source_type,
    repo: tool.repo,
    repo_url: null,
    docs_url: tool.docs_url || url,
    upgrade_cmd: tool.upgrade_cmd,
    summary: tool.summary,
    featured: tool.featured,
    tags: tool.tags,
    stars: null,
    archived: false,
    latest_version: latest.version,
    display_version: latest.version,
    prev_version: prev ? prev.version : null,
    bump_type: detectVersionBump(latest.version, prev ? prev.version : null),
    published_at: latest.published_at,
    release_url: latest.release_url || url,
    latest_prerelease: null,
    prerelease_url: null,
    freshness: computeFreshness(latest.published_at, now),
    has_breaking: extracted.has_breaking,
    highlights,
    notes_excerpt: String(latest.body || '').slice(0, MAX_NOTES_EXCERPT_CHARS),
    recent_releases: recentReleases
  };
}

async function fetchToolReleaseSnapshot(tool, categoryMap, token, now, fetchImpl, prevRecord = null) {
  let record;
  switch (tool.source_type) {
    case 'xcode_releases':
      record = await fetchXcodeReleaseTool(tool, categoryMap, now, fetchImpl);
      break;
    case 'flutter_releases':
      record = await fetchFlutterReleaseTool(tool, categoryMap, token, now, fetchImpl);
      break;
    case 'go_dl':
      record = await fetchGoReleaseTool(tool, categoryMap, token, now, fetchImpl, prevRecord);
      break;
    case 'antigravity_app_changelog':
      record = await fetchWebChangelogTool(tool, categoryMap, now, fetchImpl, tool.docs_url || ANTIGRAVITY_CHANGELOG_URL, parseAntigravityAppHtml);
      break;
    case 'claude_desktop_changelog':
      record = await fetchWebChangelogTool(tool, categoryMap, now, fetchImpl, tool.docs_url || CLAUDE_DESKTOP_CHANGELOG_URL, parseClaudeDesktopHtml);
      break;
    case 'codex_app_changelog':
      record = await fetchWebChangelogTool(tool, categoryMap, now, fetchImpl, tool.docs_url || CODEX_CHANGELOG_URL, parseCodexAppHtml);
      break;
    case 'github_release':
    default:
      record = await fetchGitHubReleaseTool(tool, categoryMap, token, now, fetchImpl);
      break;
  }
  return {
    ...record,
    family: tool.family || null,
    track: tool.track || null
  };
}

export function buildSummary(tools, categories, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  let released7d = 0;
  let released30d = 0;
  let breakingCount = 0;
  let majorMinorCount = 0;
  let latestTool = null;

  const categoryCounts = Object.fromEntries(categories.map((c) => [c.id, 0]));

  for (const t of tools) {
    if (Object.prototype.hasOwnProperty.call(categoryCounts, t.category)) {
      categoryCounts[t.category] += 1;
    }
    if (t.has_breaking) breakingCount += 1;
    if (t.bump_type === 'major' || t.bump_type === 'minor') majorMinorCount += 1;

    if (t.published_at) {
      const pubMs = Date.parse(t.published_at);
      if (Number.isFinite(pubMs) && Number.isFinite(nowMs)) {
        const ageDays = (nowMs - pubMs) / DAY_MS;
        if (ageDays <= 7) released7d += 1;
        if (ageDays <= 30) released30d += 1;
        if (!latestTool || pubMs > latestTool.ms) {
          latestTool = { id: t.id, ms: pubMs };
        }
      }
    }
  }

  return {
    total_tools: tools.length,
    tracked_tools: tools.filter((t) => Boolean(t.latest_version)).length,
    released_7d_count: released7d,
    released_30d_count: released30d,
    breaking_count: breakingCount,
    major_minor_count: majorMinorCount,
    latest_tool_id: latestTool ? latestTool.id : null,
    category_counts: categoryCounts
  };
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
  return results;
}

export const TRENDING_WINDOW_DAYS = 120;
export const TRENDING_MIN_STARS = 500;
export const TRENDING_MAX_ITEMS = 6;
const TRENDING_NOISE_RE =
  /(?:^|[\s/_-])(awesome|free[-_\s]?model|free[-_\s]?api|unlimited[-_\s]?free|papers|paper[-_\s]?list|roadmap|interview|tutorial|course|cheatsheet|handbook|curated[-_\s]?list|collection[-_\s]?of|免费使用|完全免费|不限量|白嫖)(?:$|[\s/_-])/i;

export function filterTrendingRepos(items, excludeRepos = new Set(), limit = TRENDING_MAX_ITEMS) {
  const excluded = new Set(Array.from(excludeRepos || []).map((r) => String(r || '').toLowerCase()));
  const seen = new Set();
  const out = [];

  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== 'object') continue;
    if (item.fork || item.archived) continue;
    const fullName = String(item.full_name || item.repo || '').trim();
    if (!fullName || !fullName.includes('/')) continue;
    const key = fullName.toLowerCase();
    if (excluded.has(key) || seen.has(key)) continue;

    const stars = Number(item.stargazers_count ?? item.stars ?? 0);
    if (!Number.isFinite(stars) || stars < TRENDING_MIN_STARS) continue;

    const desc = String(item.description || '').replace(/\s+/g, ' ').trim();
    if (desc.length < 10) continue;
    if (TRENDING_NOISE_RE.test(fullName) || TRENDING_NOISE_RE.test(desc)) continue;

    const url = sanitizeHttpUrl(item.html_url || item.url || `https://github.com/${fullName}`);
    if (!url) continue;

    seen.add(key);
    out.push({
      repo: fullName,
      name: String(item.name || fullName.split('/')[1] || fullName).trim(),
      description: desc.slice(0, 220),
      description_zh: '',
      stars: Math.round(stars),
      language: item.language ? String(item.language).trim() : null,
      created_at: item.created_at ? String(item.created_at).slice(0, 10) : null,
      pushed_at: item.pushed_at ? String(item.pushed_at).slice(0, 10) : null,
      url,
      topics: Array.isArray(item.topics) ? item.topics.slice(0, 4).map((t) => String(t).trim()).filter(Boolean) : []
    });

    if (out.length >= limit) break;
  }

  return out;
}

export async function fetchTrendingAiRepos({ token, now, fetchImpl, excludeRepos, prevTrending = [] }) {
  const refMs = now instanceof Date ? now.getTime() : Date.now();
  const sinceStr = formatDateUTC(new Date(refMs - TRENDING_WINDOW_DAYS * DAY_MS));
  const query = `ai agent created:>=${sinceStr} stars:>=${TRENDING_MIN_STARS} fork:false archived:false`;
  const url = `${GITHUB_API_BASE}/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=25`;

  const headers = buildGitHubHeaders(token);

  const res = await fetchJsonWithRetry(url, { headers, fetchImpl });
  const payload = res && res.data ? res.data : res;
  const filtered = filterTrendingRepos(payload && payload.items, excludeRepos, TRENDING_MAX_ITEMS);
  if (filtered.length === 0) {
    return Array.isArray(prevTrending) ? prevTrending : [];
  }

  const prevMap = new Map(
    (Array.isArray(prevTrending) ? prevTrending : []).map((r) => [String(r.repo || '').toLowerCase(), r])
  );
  return filtered.map((repo) => {
    const prev = prevMap.get(repo.repo.toLowerCase());
    if (prev && prev.description === repo.description && prev.description_zh) {
      return { ...repo, description_zh: prev.description_zh };
    }
    return repo;
  });
}

export function stripVolatileFields(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  return {
    schema_version: snapshot.schema_version,
    summary: snapshot.summary,
    categories: snapshot.categories,
    tools: snapshot.tools,
    trending_repos: Array.isArray(snapshot.trending_repos) ? snapshot.trending_repos : []
  };
}

export async function syncReleaseRadar(options = {}) {
  const toolsPath = options.toolsPath || DEFAULT_TOOLS_PATH;
  const categoriesPath = options.categoriesPath || DEFAULT_CATEGORIES_PATH;
  const outputPath = options.outputPath || DEFAULT_OUTPUT_PATH;
  const force = Boolean(options.force);
  const offline = Boolean(options.offline);
  const skipTranslation = Boolean(options.skipTranslation || offline);
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const now = options.now ? new Date(options.now) : new Date();
  const todayStr = formatDateUTC(now);
  const token = options.token !== undefined ? options.token : resolveGitHubToken();

  const categories = parseCategoriesYaml(fs.readFileSync(categoriesPath, 'utf8'));
  const toolConfigs = parseToolsYaml(fs.readFileSync(toolsPath, 'utf8'));
  if (toolConfigs.length === 0) {
    throw new Error(`No tools found in ${toolsPath}`);
  }
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  let prevSnapshot = null;
  if (fs.existsSync(outputPath)) {
    try {
      prevSnapshot = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
    } catch {
      prevSnapshot = null;
    }
  }
  const prevById = new Map(
    (prevSnapshot && Array.isArray(prevSnapshot.tools) ? prevSnapshot.tools : []).map((t) => [t.id, t])
  );
  const prevTrending =
    prevSnapshot && Array.isArray(prevSnapshot.trending_repos) ? prevSnapshot.trending_repos : [];

  let successCount = 0;
  let fallbackCount = 0;
  const failures = [];

  const tools = await runPool(toolConfigs, FETCH_CONCURRENCY, async (tool) => {
    const prevRecord = prevById.get(tool.id) || null;
    if (offline) {
      if (prevRecord) {
        successCount += 1;
        return {
          ...prevRecord,
          name: tool.name,
          family: tool.family || null,
          track: tool.track || null,
          category: tool.category,
          category_name: (categoryMap.get(tool.category) || {}).name || tool.category,
          upgrade_cmd: tool.upgrade_cmd,
          summary: tool.summary,
          featured: tool.featured,
          tags: tool.tags,
          freshness: computeFreshness(prevRecord.published_at, now)
        };
      }
      failures.push(`${tool.id}: missing in offline snapshot`);
    }
    try {
      if (offline) throw new Error('offline mode');
      const record = await fetchToolReleaseSnapshot(tool, categoryMap, token, now, fetchImpl, prevRecord);
      successCount += 1;
      return record;
    } catch (err) {
      if (!offline) failures.push(`${tool.id}: ${err.message}`);
      if (prevRecord) {
        fallbackCount += 1;
        return {
          ...prevRecord,
          name: tool.name,
          family: tool.family || null,
          track: tool.track || null,
          category: tool.category,
          category_name: (categoryMap.get(tool.category) || {}).name || tool.category,
          upgrade_cmd: tool.upgrade_cmd,
          summary: tool.summary,
          featured: tool.featured,
          tags: tool.tags,
          freshness: computeFreshness(prevRecord.published_at, now)
        };
      }
      const catObj = categoryMap.get(tool.category);
      return {
        id: tool.id,
        name: tool.name,
        family: tool.family || null,
        track: tool.track || null,
        category: tool.category,
        category_name: catObj ? catObj.name : tool.category,
        source_type: tool.source_type,
        repo: tool.repo,
        repo_url: tool.repo ? `https://github.com/${tool.repo}` : tool.docs_url || null,
        docs_url: tool.docs_url || null,
        upgrade_cmd: tool.upgrade_cmd,
        summary: tool.summary,
        featured: tool.featured,
        tags: tool.tags,
        stars: 0,
        archived: false,
        latest_version: null,
        display_version: '',
        prev_version: null,
        bump_type: 'other',
        published_at: null,
        release_url: tool.docs_url || (tool.repo ? `https://github.com/${tool.repo}/releases` : null),
        latest_prerelease: null,
        prerelease_url: null,
        freshness: 'quiet',
        has_breaking: false,
        highlights: [],
        notes_excerpt: '',
        recent_releases: []
      };
    }
  });

  if (successCount === 0) {
    throw new Error(`All release source requests failed (${failures.slice(0, 3).join('; ')})`);
  }

  // Sort by latest release date desc, then stars desc
  tools.sort((a, b) => {
    const tsA = a.published_at ? Date.parse(a.published_at) : 0;
    const tsB = b.published_at ? Date.parse(b.published_at) : 0;
    if (tsB !== tsA) return tsB - tsA;
    return (b.stars || 0) - (a.stars || 0);
  });

  const translationStats = await translateHighlightsInPlace(tools, {
    prevSnapshot,
    fetchImpl,
    skipTranslation
  });

  const trackedRepos = new Set(toolConfigs.map((t) => t.repo).filter(Boolean));
  let trendingRepos = prevTrending;
  if (!offline) {
    try {
      trendingRepos = await fetchTrendingAiRepos({
        token,
        now,
        fetchImpl,
        excludeRepos: trackedRepos,
        prevTrending
      });
    } catch (err) {
      failures.push(`trending_repos: ${err.message}`);
      trendingRepos = prevTrending;
    }
  }

  const summary = buildSummary(tools, categories, now);
  const nextSnapshot = {
    schema_version: 1,
    updated_at: now.toISOString(),
    as_of: todayStr,
    summary,
    categories,
    tools,
    trending_repos: trendingRepos
  };

  const prevComparable = JSON.stringify(stripVolatileFields(prevSnapshot));
  const nextComparable = JSON.stringify(stripVolatileFields(nextSnapshot));
  const changed = force || !prevSnapshot || prevComparable !== nextComparable;

  if (changed) {
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, `${JSON.stringify(nextSnapshot, null, 2)}\n`, 'utf8');
  }

  return {
    changed,
    successCount,
    fallbackCount,
    failures,
    translationStats,
    snapshot: nextSnapshot
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const force = process.argv.includes('--force');
  const offline = process.argv.includes('--offline');
  const skipTranslation = process.argv.includes('--no-translate');
  syncReleaseRadar({ force, offline, skipTranslation })
    .then((res) => {
      console.log(
        `[sync-release-radar] synced ${res.successCount}/${res.snapshot.summary.total_tools} tools` +
          ` (fallback=${res.fallbackCount}, trending=${(res.snapshot.trending_repos || []).length},` +
          ` changed=${res.changed}, 7d=${res.snapshot.summary.released_7d_count},` +
          ` 30d=${res.snapshot.summary.released_30d_count}, translated=${res.translationStats.translated})`
      );
      if (res.failures.length > 0) {
        console.warn(`[sync-release-radar] warnings:\n- ${res.failures.join('\n- ')}`);
      }
    })
    .catch((err) => {
      console.error('[sync-release-radar] failed:', err.message);
      process.exitCode = 1;
    });
}
