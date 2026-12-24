#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const DEFAULT_JARGON_PATH = path.join(PROJECT_ROOT, '_data/ai_jargon.yml');
const DEFAULT_OUTPUT_PATH = path.join(PROJECT_ROOT, '_data/ai_jargon_radar.json');

export const MAX_WEEKLY_HISTORY = 12;
export const MAX_EMERGING_TERMS = 12;
export const MAX_EVIDENCE_PER_TERM = 3;

const FETCH_TIMEOUT_MS = 8000;

const STOP_WORDS = new Set([
  'a', 'an', 'as', 'at', 'be', 'by', 'do', 'go', 'if', 'in', 'is', 'it', 'my', 'no', 'of',
  'on', 'or', 'so', 'to', 'up', 'us', 'we', 'via',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'you', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'can', 'will', 'all', 'any', 'out', 'into', 'over',
  'about', 'more', 'most', 'very', 'just', 'like', 'how', 'why', 'what', 'when', 'where',
  'who', 'using', 'used', 'uses', 'use', 'new', 'open', 'source', 'free', 'fast',
  'simple', 'easy', 'best', 'better', 'next', 'first', 'real', 'time', 'built', 'build',
  'building', 'made', 'make', 'making', 'app', 'apps', 'tool', 'tools', 'project', 'code',
  'system', 'systems', 'platform', 'framework', 'library', 'server', 'client', 'web', 'api',
  'apis', 'data', 'model', 'models', 'llm', 'llms', 'ai', 'agent', 'agents', 'show', 'hn',
  'ask', 'tell', 'github', 'repo', 'paper', 'papers', 'based', 'powered', 'driven', 'native',
  'local', 'cloud', 'full', 'stack', 'end', 'high', 'low', 'large', 'small', 'multi', 'auto',
  'autonomous', 'smart', 'modern', 'lightweight', 'production', 'enterprise', 'developer',
  'developers', 'dev', 'cli', 'sdk', 'ui', 'ux', 'python', 'typescript', 'rust', 'go', 'js',
  'node', 'react', 'docker', 'linux', 'mac', 'macos', 'ios', 'android', 'windows', 'google',
  'openai', 'anthropic', 'claude', 'gemini', 'gpt', 'llama', 'qwen', 'deepseek', 'meta',
  'microsoft', 'apple', 'nvidia', 'hugging', 'face', 'huggingface', 'towards', 'beyond',
  'without', 'through', 'under', 'between', 'within', 'their', 'our', 'its', 'one', 'two',
  'three', 'than', 'then', 'only', 'also', 'still', 'now', 'here', 'there', 'work', 'works',
  'working', 'run', 'running', 'write', 'writing', 'read', 'reading', 'search', 'chat',
  'assistant', 'copilot', 'bot', 'workflow', 'workflows', 'engine', 'studio', 'kit', 'hub',
  'lab', 'labs', 'pro', 'plus', 'mini', 'nano', 'flash', 'ultra', 'max', 'preview', 'beta',
  'release', 'update', 'version', 'support', 'supports', 'guide', 'awesome', 'list', 'curated',
  'collection', 'learning', 'deep', 'machine', 'neural', 'language', 'large language',
  'open source', 'real time', 'show hn', 'ask hn', 'ai agent', 'ai agents', 'ai powered',
  'language model', 'language models', 'coding assistant', 'developer tools', 'github com',
  'http', 'https', 'www', 'com', 'org', 'io', 'dev', '2024', '2025', '2026', '2027',
  'gpu', 'gpus', 'cpu', 'cpus', 'ram', 'tpu', 'sql', 'css', 'html', 'json', 'yaml', 'xml', 'pdf', 'csv', 'ssh', 'git', 'ide', 'tui', 'gui', 'url', 'uri', 'rest', 'real-world', 'real world'
]);

const EMERGING_ALLOW_TECH_HINTS =
  /(agent|eval|rag|mcp|rl|lora|kv|moe|token|context|prompt|spec|skill|harness|memory|graph|world|vision|audio|voice|video|code|coding|sandbox|router|gateway|bench|cache|quant|distill|reason|think|align|guard|inject|jailbreak|slop|vibe|swarm|subagent|workflow|protocol|tensor|cuda|mlx|onnx|vllm|sglang|triton|gguf|diffusion|multimodal|embodied|robot|browser|computer|canvas|orchestr|observab|trace|telemetry|synthetic|fine-?tun|post-?train|pre-?train|test-?time|inference|serving|compiler|runtime|kernel)/i;

export function getIsoWeekId(date = new Date()) {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc - yearStart) / 86400000 + 1) / 7);
  return `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function formatIsoDateUtc(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function unquoteYamlScalar(raw) {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).replace(/\\"/g, '"').replace(/\\n/g, '\n');
  }
  return trimmed;
}

export function parseJargonYaml(yamlText) {
  const items = [];
  let current = null;
  let activeListKey = null;

  const lines = String(yamlText || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (rawLine.startsWith('- ')) {
      if (current) items.push(current);
      current = { aliases: [], case_sensitive_aliases: [] };
      activeListKey = null;
      const rest = rawLine.slice(2).trim();
      const colonIdx = rest.indexOf(':');
      if (colonIdx !== -1) {
        const key = rest.slice(0, colonIdx).trim();
        const val = unquoteYamlScalar(rest.slice(colonIdx + 1));
        current[key] = key === 'hype_level' ? Number(val) : val;
      }
      continue;
    }

    if (!current) continue;

    const listMatch = /^\s+-\s+(.+)$/.exec(rawLine);
    if (listMatch && activeListKey) {
      current[activeListKey].push(unquoteYamlScalar(listMatch[1]));
      continue;
    }

    const kvMatch = /^\s+([a-zA-Z0-9_]+):(.*)$/.exec(rawLine);
    if (kvMatch) {
      const key = kvMatch[1];
      const rest = kvMatch[2].trim();
      if (!rest) {
        current[key] = current[key] || [];
        activeListKey = key;
      } else {
        activeListKey = null;
        current[key] = key === 'hype_level' ? Number(unquoteYamlScalar(rest)) : unquoteYamlScalar(rest);
      }
    }
  }

  if (current) items.push(current);
  return items;
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function compileTermMatchers(terms) {
  return terms.map((item) => {
    const csSet = new Set((item.case_sensitive_aliases || []).map((a) => a.trim()));
    const rawAliases = [
      ...(Array.isArray(item.aliases) ? item.aliases : []),
      item.term.replace(/\s*\([^)]*\)\s*/g, '').trim()
    ].filter(Boolean);

    const uniqueAliases = [...new Set(rawAliases)];
    const regexes = uniqueAliases.map((alias) => {
      const escaped = escapeRegExp(alias).replace(/\s+/g, '[\\s-]+');
      // Use ASCII word boundaries for Latin aliases to avoid false matches like "drag" for "RAG"
      const isAsciiStart = /^[A-Za-z0-9]/.test(alias);
      const isAsciiEnd = /[A-Za-z0-9]$/.test(alias);
      const prefix = isAsciiStart ? '(?<![A-Za-z0-9])' : '';
      const suffix = isAsciiEnd ? '(?![A-Za-z0-9])' : '';
      const flags = csSet.has(alias) ? '' : 'i';
      return new RegExp(`${prefix}${escaped}${suffix}`, flags);
    });

    return {
      ...item,
      _regexes: regexes
    };
  });
}

async function fetchJsonWithTimeout(url, { headers = {}, fetchImpl = globalThis.fetch, timeoutMs = FETCH_TIMEOUT_MS } = {}) {
  const isCustomFetch = fetchImpl !== globalThis.fetch;
  let lastError;

  for (let attempt = 0; attempt <= (isCustomFetch ? 0 : 1); attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'sohod-ai-jargon-radar/1.0',
          Accept: 'application/json',
          ...headers
        }
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return await res.json();
    } catch (err) {
      lastError = err;
    } finally {
      clearTimeout(timer);
    }
  }

  if (isCustomFetch) {
    throw lastError;
  }

  // Fallback to curl (respects macOS / CI proxy & TLS stack when Node fetch fails)
  const curlArgs = ['-fsSL', '--max-time', String(Math.ceil(timeoutMs / 1000)), '-H', 'User-Agent: sohod-ai-jargon-radar/1.0', '-H', 'Accept: application/json'];
  for (const [k, v] of Object.entries(headers)) {
    curlArgs.push('-H', `${k}: ${v}`);
  }
  curlArgs.push(url);

  try {
    const stdout = execFileSync('curl', curlArgs, {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    return JSON.parse(stdout);
  } catch (curlErr) {
    throw new Error(`${lastError?.message || 'fetch failed'} (curl fallback: ${curlErr.message.split('\n')[0]})`);
  }
}

export async function fetchGitHubSignals({ now = new Date(), token = process.env.GITHUB_TOKEN, fetchImpl = globalThis.fetch } = {}) {
  const sinceDate = formatIsoDateUtc(new Date(now.getTime() - 7 * 86400000));
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const queries = [
    `topic:ai pushed:>${sinceDate}`,
    `topic:llm pushed:>${sinceDate}`,
    `topic:ai-agents pushed:>${sinceDate}`
  ];

  const seen = new Set();
  const docs = [];
  let succeeded = 0;
  let lastErr = null;

  for (const q of queries) {
    try {
      const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=50`;
      const json = await fetchJsonWithTimeout(url, { headers, fetchImpl });
      succeeded += 1;
      for (const repo of json.items || []) {
        if (!repo || !repo.full_name || seen.has(repo.full_name)) continue;
        seen.add(repo.full_name);
        const topics = Array.isArray(repo.topics) ? repo.topics.join(' ') : '';
        docs.push({
          source: 'github',
          title: repo.full_name,
          text: `${repo.name || ''} ${repo.description || ''} ${topics}`.trim(),
          url: repo.html_url,
          score: Number(repo.stargazers_count) || 0
        });
      }
    } catch (err) {
      lastErr = err;
    }
  }

  if (succeeded === 0 && lastErr) {
    throw lastErr;
  }

  return docs;
}

export async function fetchHackerNewsSignals({ now = new Date(), fetchImpl = globalThis.fetch } = {}) {
  const sinceSec = Math.floor((now.getTime() - 7 * 86400000) / 1000);
  const queries = ['AI', 'LLM', 'agent', 'MCP', 'coding'];
  const seen = new Set();
  const docs = [];
  let succeeded = 0;
  let lastErr = null;

  for (const q of queries) {
    try {
      const numeric = encodeURIComponent(`created_at_i>${sinceSec},points>=20`);
      const url =
        `https://hn.algolia.com/api/v1/search?tags=story&query=${encodeURIComponent(q)}` +
        `&numericFilters=${numeric}&hitsPerPage=50`;
      const json = await fetchJsonWithTimeout(url, { fetchImpl });
      succeeded += 1;
      for (const hit of json.hits || []) {
        if (!hit || !hit.objectID || seen.has(hit.objectID)) continue;
        seen.add(hit.objectID);
        docs.push({
          source: 'hn',
          title: hit.title || '',
          text: hit.title || '',
          url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
          score: Number(hit.points) || 0
        });
      }
    } catch (err) {
      lastErr = err;
    }
  }

  if (succeeded === 0 && lastErr) {
    throw lastErr;
  }

  return docs;
}

export async function fetchHuggingFaceSignals({ fetchImpl = globalThis.fetch } = {}) {
  const url = 'https://huggingface.co/api/daily_papers?limit=100';
  const json = await fetchJsonWithTimeout(url, { fetchImpl });
  const list = Array.isArray(json) ? json : [];
  const seen = new Set();
  const docs = [];

  for (const item of list) {
    const paper = item?.paper || item;
    const id = paper?.id || item?.title;
    const title = paper?.title || item?.title || '';
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const summary = paper?.ai_summary || paper?.summary || '';
    const keywords = Array.isArray(paper?.ai_keywords) ? paper.ai_keywords.join(' ') : '';
    docs.push({
      source: 'hf',
      title,
      text: `${title} ${keywords} ${summary.slice(0, 260)}`.trim(),
      url: paper?.id ? `https://huggingface.co/papers/${paper.id}` : 'https://huggingface.co/papers',
      score: Number(paper?.upvotes) || 0
    });
  }

  return docs;
}

export function matchTermMentions(docs, compiledTerms) {
  const stats = {};

  for (const term of compiledTerms) {
    const bySource = { github: 0, hn: 0, hf: 0 };
    const evidencePool = [];

    for (const doc of docs) {
      const hay = `${doc.title || ''} ${doc.text || ''}`;
      const matched = term._regexes.some((re) => re.test(hay));
      if (!matched) continue;

      if (bySource[doc.source] !== undefined) {
        bySource[doc.source] += 1;
      }
      evidencePool.push({
        source: doc.source,
        title: (doc.title || '').slice(0, 120),
        url: doc.url,
        score: doc.score || 0
      });
    }

    evidencePool.sort((a, b) => b.score - a.score);
    const evidence = evidencePool.slice(0, MAX_EVIDENCE_PER_TERM);
    const mentions7d = bySource.github + bySource.hn + bySource.hf;

    stats[term.id] = {
      mentions_7d: mentions7d,
      by_source: bySource,
      evidence
    };
  }

  return stats;
}

export function mergeWeeklyWindow(prevHistory = {}, weekId, count, maxWeeks = MAX_WEEKLY_HISTORY) {
  const merged = { ...(prevHistory && typeof prevHistory === 'object' ? prevHistory : {}) };
  merged[weekId] = Number(count) || 0;

  const sortedWeeks = Object.keys(merged).sort();
  const trimmedWeeks = sortedWeeks.slice(-maxWeeks);
  const nextHistory = {};
  for (const w of trimmedWeeks) {
    nextHistory[w] = merged[w];
  }

  const prevWeek = trimmedWeeks.length >= 2 ? trimmedWeeks[trimmedWeeks.length - 2] : null;
  const prevCount = prevWeek !== null ? nextHistory[prevWeek] : null;
  const deltaWow = prevCount === null ? null : nextHistory[weekId] - prevCount;

  let deltaPct = null;
  if (prevCount !== null && prevCount > 0) {
    deltaPct = Math.round(((nextHistory[weekId] - prevCount) / prevCount) * 100);
  } else if (prevCount === 0 && nextHistory[weekId] > 0) {
    deltaPct = 100;
  }

  let trendStatus = 'new';
  if (prevCount !== null) {
    if ((deltaPct !== null && deltaPct >= 50 && nextHistory[weekId] >= 3) || (deltaWow !== null && deltaWow >= 5)) {
      trendStatus = 'surging';
    } else if (deltaWow > 0) {
      trendStatus = 'rising';
    } else if (deltaWow < 0) {
      trendStatus = 'cooling';
    } else {
      trendStatus = 'steady';
    }
  }

  return {
    weekly_history: nextHistory,
    delta_wow: deltaWow,
    delta_pct: deltaPct,
    trend_status: trendStatus
  };
}

function normalizeCandidateToken(token) {
  return token.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
}

export function extractEmergingPhrases(docs, compiledTerms, maxTerms = MAX_EMERGING_TERMS) {
  const knownLower = new Set();
  for (const term of compiledTerms) {
    knownLower.add(term.id.toLowerCase());
    knownLower.add(term.term.toLowerCase());
    for (const alias of term.aliases || []) {
      knownLower.add(alias.toLowerCase());
    }
  }

  const counts = new Map();

  function canonicalKey(key) {
    return key.toLowerCase().replace(/-/g, ' ').replace(/\b(models|agents|systems)\b/g, (m) => m.slice(0, -1)).trim();
  }

  function recordPhrase(display, key, doc) {
    const norm = canonicalKey(key);
    if (!norm || norm.length < 3 || STOP_WORDS.has(norm)) return;
    if (knownLower.has(norm) || knownLower.has(key)) return;
    if (/^\d+$/.test(norm)) return;
    // Filter out phrases that already match any known curated term regex (or stem overlap like "world modeling")
    if (compiledTerms.some((t) => t._regexes.some((re) => re.test(display) || re.test(norm)))) return;
    if (norm.startsWith('world model') || norm.endsWith('ing agent') && norm.length < 14) return;

    let bucket = counts.get(norm);
    if (!bucket) {
      bucket = {
        phrase: display,
        count: 0,
        sources: new Set(),
        samples: []
      };
      counts.set(norm, bucket);
    }
    bucket.count += 1;
    bucket.sources.add(doc.source);
    if (bucket.samples.length < 2 && !bucket.samples.some((s) => s.url === doc.url)) {
      bucket.samples.push({
        source: doc.source,
        title: (doc.title || '').slice(0, 110),
        url: doc.url
      });
    }
  }

  for (const doc of docs) {
    // Only extract from titles + concise description so signal stays clean
    const sourceText = `${doc.title || ''} ${(doc.text || '').slice(0, 140)}`;
    const rawTokens = sourceText.split(/[\s/,|:;()[\]{}"'!?]+/).map(normalizeCandidateToken).filter(Boolean);
    const seenInDoc = new Set();

    // 1. Unigram technical acronyms / CamelCase / hyphenated compounds
    for (const tok of rawTokens) {
      const lower = tok.toLowerCase();
      if (STOP_WORDS.has(lower) || seenInDoc.has(lower)) continue;
      const isAcronym = /^[A-Z][A-Z0-9-]{2,7}$/.test(tok);
      const isCompound = /^[A-Za-z][a-z0-9]+-[A-Za-z][a-z0-9-]+$/.test(tok) && EMERGING_ALLOW_TECH_HINTS.test(tok);
      const isCamel = /^[A-Z][a-z]+[A-Z][A-Za-z0-9]+$/.test(tok) && EMERGING_ALLOW_TECH_HINTS.test(tok);
      if (isAcronym || isCompound || isCamel) {
        seenInDoc.add(lower);
        recordPhrase(tok, lower, doc);
      }
    }

    // 2. Technical 2-grams (e.g., "Memory Graph", "Skill Router", "Voice Agent")
    for (let i = 0; i < rawTokens.length - 1; i += 1) {
      const a = rawTokens[i];
      const b = rawTokens[i + 1];
      if (!/^[A-Za-z][A-Za-z0-9-]{1,}$/.test(a) || !/^[A-Za-z][A-Za-z0-9-]{1,}$/.test(b)) continue;
      const la = a.toLowerCase();
      const lb = b.toLowerCase();
      if (la === lb || la.includes(lb) || lb.includes(la)) continue;
      if (STOP_WORDS.has(la) && STOP_WORDS.has(lb)) continue;
      if (STOP_WORDS.has(la) || STOP_WORDS.has(lb)) {
        // Allow one common tech anchor like "agent" / "context" only if paired with a meaningful non-stop word
        const allowedAnchor = new Set(['agent', 'agents', 'context', 'memory', 'model', 'models', 'coding', 'prompt', 'eval', 'voice', 'video', 'world', 'reasoning']);
        if (!allowedAnchor.has(la) && !allowedAnchor.has(lb)) continue;
      }
      const phraseKey = `${la} ${lb}`;
      if (STOP_WORDS.has(phraseKey) || seenInDoc.has(phraseKey)) continue;
      if (!EMERGING_ALLOW_TECH_HINTS.test(phraseKey)) continue;
      seenInDoc.add(phraseKey);
      const display = `${a[0].toUpperCase()}${a.slice(1)} ${b[0].toUpperCase()}${b.slice(1)}`;
      recordPhrase(display, phraseKey, doc);
    }
  }

  const ranked = [...counts.values()]
    .filter((item) => item.count >= 2)
    .map((item) => ({
      phrase: item.phrase,
      _norm: canonicalKey(item.phrase),
      count: item.count,
      score: item.count * (item.sources.size >= 2 ? 2 : 1),
      sources: [...item.sources].sort(),
      samples: item.samples
    }))
    .sort((a, b) => b.score - a.score || b.count - a.count || a.phrase.localeCompare(b.phrase));

  // Deduplicate substring overlaps (e.g., keep "Vision-language Models" over bare "vision-language")
  const deduped = [];
  for (const item of ranked) {
    const redundant = deduped.some(
      (kept) => kept._norm.includes(item._norm) || item._norm.includes(kept._norm)
    );
    if (redundant) continue;
    deduped.push(item);
    if (deduped.length >= maxTerms) break;
  }

  return deduped.map(({ _norm, ...rest }) => rest);
}

function readJsonSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function stripVolatileFields(snapshot) {
  if (!snapshot) return null;
  const { updated_at: _ignored, ...rest } = snapshot;
  return rest;
}

export async function syncAiJargon({
  now = new Date(),
  force = false,
  jargonPath = DEFAULT_JARGON_PATH,
  outputPath = DEFAULT_OUTPUT_PATH,
  token = process.env.GITHUB_TOKEN,
  fetchImpl = globalThis.fetch
} = {}) {
  const jargonRaw = fs.readFileSync(jargonPath, 'utf8');
  const terms = parseJargonYaml(jargonRaw);
  const compiledTerms = compileTermMatchers(terms);
  const prevSnapshot = readJsonSafe(outputPath);
  const weekId = getIsoWeekId(now);

  const sourceFetchers = [
    ['github', () => fetchGitHubSignals({ now, token, fetchImpl })],
    ['hn', () => fetchHackerNewsSignals({ now, fetchImpl })],
    ['hf', () => fetchHuggingFaceSignals({ fetchImpl })]
  ];

  const results = await Promise.allSettled(sourceFetchers.map(([, fn]) => fn()));
  const allDocs = [];
  const sourceStatus = {};
  const warnings = [];
  let succeededSources = 0;

  results.forEach((result, idx) => {
    const key = sourceFetchers[idx][0];
    if (result.status === 'fulfilled') {
      succeededSources += 1;
      const list = result.value || [];
      sourceStatus[key] = { ok: true, docs: list.length };
      allDocs.push(...list);
    } else {
      const reason = result.reason?.message || String(result.reason);
      sourceStatus[key] = { ok: false, docs: 0, error: reason };
      warnings.push(`${key}: ${reason}`);
    }
  });

  if (succeededSources === 0) {
    throw new Error(`All signal sources failed (${warnings.join('; ')})`);
  }

  const matched = matchTermMentions(allDocs, compiledTerms);
  const termsMap = {};
  let totalMentions = 0;
  let topHotId = null;
  let topHotMentions = -1;
  let topRisingId = null;
  let topRisingDelta = 0;

  for (const term of compiledTerms) {
    const prevTerm = prevSnapshot?.terms?.[term.id];
    const current = matched[term.id];
    const windowStats = mergeWeeklyWindow(prevTerm?.weekly_history, weekId, current.mentions_7d);

    termsMap[term.id] = {
      mentions_7d: current.mentions_7d,
      by_source: current.by_source,
      delta_wow: windowStats.delta_wow,
      delta_pct: windowStats.delta_pct,
      trend_status: windowStats.trend_status,
      weekly_history: windowStats.weekly_history,
      evidence: current.evidence
    };

    totalMentions += current.mentions_7d;
    if (current.mentions_7d > topHotMentions) {
      topHotMentions = current.mentions_7d;
      topHotId = term.id;
    }
    if (windowStats.delta_wow !== null && windowStats.delta_wow > topRisingDelta) {
      topRisingDelta = windowStats.delta_wow;
      topRisingId = term.id;
    }
  }

  const emerging = extractEmergingPhrases(allDocs, compiledTerms, MAX_EMERGING_TERMS);

  const nextSnapshot = {
    schema_version: 1,
    updated_at: now.toISOString(),
    snapshot_date: formatIsoDateUtc(now),
    week_id: weekId,
    sources: sourceStatus,
    summary: {
      total_terms: terms.length,
      scanned_docs: allDocs.length,
      succeeded_sources: succeededSources,
      total_mentions_7d: totalMentions,
      top_hot_id: topHotId,
      top_rising_id: topRisingId || topHotId,
      emerging_count: emerging.length
    },
    terms: termsMap,
    emerging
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
    warnings,
    snapshot: nextSnapshot
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const force = process.argv.includes('--force');
  syncAiJargon({ force })
    .then((res) => {
      const s = res.snapshot.summary;
      console.log(
        `[sync-ai-jargon] week=${res.snapshot.week_id} sources=${s.succeeded_sources}/3 ` +
          `docs=${s.scanned_docs} mentions=${s.total_mentions_7d} emerging=${s.emerging_count} ` +
          `top_hot=${s.top_hot_id} changed=${res.changed}`
      );
      if (res.warnings.length > 0) {
        console.warn(`[sync-ai-jargon] source warnings:\n- ${res.warnings.join('\n- ')}`);
      }
    })
    .catch((err) => {
      console.error('[sync-ai-jargon] failed:', err.message);
      process.exitCode = 1;
    });
}
