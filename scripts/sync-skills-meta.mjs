#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_SKILLS_PATH = path.resolve(__dirname, '../_data/skills.yml');
const DEFAULT_OUTPUT_PATH = path.resolve(__dirname, '../_data/skills_meta.json');

export const GITHUB_API_BASE = 'https://api.github.com';
export const HISTORY_MAX_DAYS = 14;
export const NEW_RELEASE_WINDOW_DAYS = 14;
export const ACTIVE_WINDOW_DAYS = 7;
export const STALE_WINDOW_DAYS = 180;
export const FETCH_CONCURRENCY = 4;
export const FETCH_RETRIES = 2;
export const FETCH_TIMEOUT_MS = 15000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Parse flat YAML sequence entries from _data/skills.yml (zero external deps).
 */
export function parseSkillsYaml(content) {
  const records = [];
  let current = null;

  for (const rawLine of String(content || '').split(/\r?\n/)) {
    const line = rawLine.replace(/\s+$/, '');
    if (!line || /^\s*#/.test(line)) continue;

    const itemMatch = line.match(/^- ([a-z0-9_]+):\s*(.*)$/i);
    if (itemMatch) {
      if (current) records.push(current);
      current = {};
      current[itemMatch[1]] = stripYamlQuotes(itemMatch[2]);
      continue;
    }

    if (!current) continue;
    const fieldMatch = line.match(/^  ([a-z0-9_]+):\s*(.*)$/i);
    if (fieldMatch && fieldMatch[2] !== '') {
      current[fieldMatch[1]] = stripYamlQuotes(fieldMatch[2]);
    }
  }
  if (current) records.push(current);
  return records;
}

function stripYamlQuotes(raw) {
  const trimmed = String(raw || '').trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Extract GitHub owner, repo, and optional monorepo subpath from a skill entry.
 */
export function parseGitHubTarget(skill) {
  const urlStr = String((skill && skill.github_url) || '').trim();
  if (urlStr) {
    try {
      const parsed = new URL(urlStr);
      if (/^(?:www\.)?github\.com$/i.test(parsed.hostname)) {
        const parts = parsed.pathname.replace(/^\/+|\/+$/g, '').split('/').filter(Boolean);
        if (parts.length >= 2) {
          const owner = parts[0];
          const repo = parts[1].replace(/\.git$/i, '');
          let subpath = null;
          if (parts.length >= 5 && (parts[2] === 'tree' || parts[2] === 'blob')) {
            subpath = parts.slice(4).join('/');
          }
          return { owner, repo, fullName: `${owner}/${repo}`, subpath };
        }
      }
    } catch {
      // Fallback to repo field below
    }
  }

  const repoStr = String((skill && skill.repo) || '').trim().replace(/^\/+|\/+$/g, '');
  const parts = repoStr.split('/').filter(Boolean);
  if (parts.length >= 2) {
    const owner = parts[0];
    const repo = parts[1].replace(/\.git$/i, '');
    const subpath = parts.length > 2 ? parts.slice(2).join('/') : null;
    return { owner, repo, fullName: `${owner}/${repo}`, subpath };
  }
  return null;
}

export function formatDateUTC(date) {
  const d = date instanceof Date ? date : new Date(date);
  return d.toISOString().slice(0, 10);
}

function parseIsoDayMs(dayStr) {
  const ms = Date.parse(`${dayStr}T00:00:00.000Z`);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Roll up to HISTORY_MAX_DAYS of daily star snapshots and compute 7d (or cold-start) delta.
 */
export function computeStarDelta(prevHistory, todayStr, currentStars) {
  const normalized = {};
  const todayMs = parseIsoDayMs(todayStr);

  if (prevHistory && typeof prevHistory === 'object') {
    for (const [day, count] of Object.entries(prevHistory)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
      if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) continue;
      const dayMs = parseIsoDayMs(day);
      if (dayMs === null || todayMs === null) continue;
      const ageDays = Math.round((todayMs - dayMs) / DAY_MS);
      if (ageDays >= 0 && ageDays < HISTORY_MAX_DAYS) {
        normalized[day] = Math.round(count);
      }
    }
  }

  if (typeof currentStars === 'number' && Number.isFinite(currentStars) && currentStars >= 0) {
    normalized[todayStr] = Math.round(currentStars);
  }

  const sortedDays = Object.keys(normalized).sort();
  const prunedHistory = {};
  for (const day of sortedDays.slice(-HISTORY_MAX_DAYS)) {
    prunedHistory[day] = normalized[day];
  }

  const days = Object.keys(prunedHistory).sort();
  if (days.length < 2 || todayMs === null || typeof currentStars !== 'number') {
    return {
      star_history: prunedHistory,
      stars_7d_delta: null,
      delta_days: 0
    };
  }

  const targetMs = todayMs - 7 * DAY_MS;
  let baselineDay = null;

  // Prefer the closest snapshot at or before (today - 7d)
  for (const day of days) {
    const dayMs = parseIsoDayMs(day);
    if (dayMs !== null && dayMs <= targetMs) {
      baselineDay = day;
    }
  }

  // Cold start (< 7 days of history): pick earliest available day before today
  if (!baselineDay) {
    const earlierDays = days.filter((d) => d < todayStr);
    if (earlierDays.length > 0) {
      baselineDay = earlierDays[0];
    }
  }

  if (!baselineDay) {
    return {
      star_history: prunedHistory,
      stars_7d_delta: null,
      delta_days: 0
    };
  }

  const baselineMs = parseIsoDayMs(baselineDay);
  const deltaDays = Math.max(1, Math.round((todayMs - baselineMs) / DAY_MS));
  const delta = Math.round(currentStars) - prunedHistory[baselineDay];

  return {
    star_history: prunedHistory,
    stars_7d_delta: delta,
    delta_days: deltaDays
  };
}

/**
 * Determine activity status badge for a repository record.
 */
export function computeActivityStatus(record, now = new Date()) {
  if (!record) return 'steady';
  if (record.archived) return 'archived';

  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  if (!Number.isFinite(nowMs)) return 'steady';

  if (record.release_published_at) {
    const relMs = Date.parse(record.release_published_at);
    if (Number.isFinite(relMs) && nowMs - relMs <= NEW_RELEASE_WINDOW_DAYS * DAY_MS) {
      return 'new_release';
    }
  }

  if (record.last_commit_at) {
    const commitMs = Date.parse(record.last_commit_at);
    if (Number.isFinite(commitMs)) {
      const ageMs = nowMs - commitMs;
      if (ageMs <= ACTIVE_WINDOW_DAYS * DAY_MS) return 'active';
      if (ageMs > STALE_WINDOW_DAYS * DAY_MS) return 'stale';
    }
  }

  return 'steady';
}

export function buildSummary(skills, reposMap, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const totalRepos = skills.length;
  let trackedRepos = 0;
  let totalStars = 0;
  let newReleaseCount = 0;
  let active7dCount = 0;
  let staleCount = 0;
  let archivedCount = 0;

  let topRelease = null;
  let topRising = null;
  let topStarred = null;

  for (const skill of skills) {
    const meta = reposMap[skill.id];
    if (!meta) continue;
    trackedRepos += 1;
    const stars = typeof meta.stars === 'number' ? meta.stars : 0;
    totalStars += stars;

    if (meta.status === 'new_release') newReleaseCount += 1;
    if (meta.archived) archivedCount += 1;
    if (meta.status === 'stale') staleCount += 1;

    if (!meta.archived && meta.last_commit_at) {
      const commitMs = Date.parse(meta.last_commit_at);
      if (Number.isFinite(commitMs) && Number.isFinite(nowMs) && nowMs - commitMs <= ACTIVE_WINDOW_DAYS * DAY_MS) {
        active7dCount += 1;
      }
    }

    if (!meta.archived && meta.status === 'new_release' && meta.release_published_at) {
      const relMs = Date.parse(meta.release_published_at);
      if (!topRelease || relMs > topRelease.ms) {
        topRelease = { id: skill.id, ms: relMs };
      }
    }

    if (!meta.archived && typeof meta.stars_7d_delta === 'number' && meta.stars_7d_delta > 0) {
      if (!topRising || meta.stars_7d_delta > topRising.delta || (meta.stars_7d_delta === topRising.delta && stars > topRising.stars)) {
        topRising = { id: skill.id, delta: meta.stars_7d_delta, stars };
      }
    }

    if (!meta.archived) {
      if (!topStarred || stars > topStarred.stars) {
        topStarred = { id: skill.id, stars };
      }
    }
  }

  return {
    total_repos: totalRepos,
    tracked_repos: trackedRepos,
    total_stars: totalStars,
    new_release_count: newReleaseCount,
    active_7d_count: active7dCount,
    stale_count: staleCount,
    archived_count: archivedCount,
    top_release_id: topRelease ? topRelease.id : null,
    top_rising_id: topRising ? topRising.id : null,
    top_starred_id: topStarred ? topStarred.id : null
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
    // Unauthenticated fallback (60 req/hr)
  }
  return '';
}

async function fetchJson(url, token) {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'blog-skills-radar-sync/1.0',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let lastErr = null;
  for (let attempt = 0; attempt <= FETCH_RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(url, { headers, signal: controller.signal });
      clearTimeout(timer);
      if (res.status === 404) {
        return { status: 404, data: null };
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const err = new Error(`GitHub API ${res.status} for ${url}: ${text.slice(0, 160)}`);
        err.status = res.status;
        if ((res.status >= 500 || res.status === 429) && attempt < FETCH_RETRIES) {
          lastErr = err;
          await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
          continue;
        }
        throw err;
      }
      const data = await res.json();
      return { status: res.status, data };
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

async function fetchRepoSnapshot(skill, prevRecord, todayStr, token, now) {
  const target = parseGitHubTarget(skill);
  if (!target) {
    throw new Error(`Invalid GitHub target for skill "${skill.id}"`);
  }

  const baseRepoUrl = `${GITHUB_API_BASE}/repos/${target.owner}/${target.repo}`;
  const repoResp = await fetchJson(baseRepoUrl, token);
  if (repoResp.status === 404 || !repoResp.data) {
    throw new Error(`Repository not found: ${target.fullName}`);
  }
  const repoData = repoResp.data;

  // Latest release (404 is normal when repo does not use GitHub Releases)
  let latestRelease = null;
  let releasePublishedAt = null;
  let releaseUrl = null;
  try {
    const relResp = await fetchJson(`${baseRepoUrl}/releases/latest`, token);
    if (relResp.status === 200 && relResp.data && relResp.data.tag_name) {
      latestRelease = String(relResp.data.tag_name);
      releasePublishedAt = relResp.data.published_at || relResp.data.created_at || null;
      const rawReleaseUrl = typeof relResp.data.html_url === 'string' ? relResp.data.html_url.trim() : '';
      releaseUrl = /^https:\/\/github\.com\//i.test(rawReleaseUrl) ? rawReleaseUrl : null;
    }
  } catch (err) {
    // Non-fatal: keep previous release info if rate-limited transiently
    if (prevRecord) {
      latestRelease = prevRecord.latest_release || null;
      releasePublishedAt = prevRecord.release_published_at || null;
      releaseUrl = prevRecord.release_url || null;
    }
  }

  // Subpath commit date for monorepo skills
  let lastCommitAt = repoData.pushed_at || repoData.updated_at || null;
  if (target.subpath) {
    try {
      const commitUrl = `${baseRepoUrl}/commits?path=${encodeURIComponent(target.subpath)}&per_page=1`;
      const commitResp = await fetchJson(commitUrl, token);
      const firstCommit = Array.isArray(commitResp.data) ? commitResp.data[0] : null;
      const commitDate =
        firstCommit &&
        firstCommit.commit &&
        ((firstCommit.commit.committer && firstCommit.commit.committer.date) ||
          (firstCommit.commit.author && firstCommit.commit.author.date));
      if (commitDate) {
        lastCommitAt = commitDate;
      }
    } catch {
      // Gracefully fall back to repo.pushed_at
    }
  }

  const stars = typeof repoData.stargazers_count === 'number' ? repoData.stargazers_count : 0;
  const { star_history, stars_7d_delta, delta_days } = computeStarDelta(
    prevRecord && prevRecord.star_history,
    todayStr,
    stars
  );

  const record = {
    id: skill.id,
    repo: target.fullName,
    subpath: target.subpath,
    stars,
    stars_7d_delta,
    delta_days,
    last_commit_at: lastCommitAt,
    latest_release: latestRelease,
    release_published_at: releasePublishedAt,
    release_url: releaseUrl,
    archived: Boolean(repoData.archived || repoData.disabled),
    status: 'steady',
    star_history
  };
  record.status = computeActivityStatus(record, now);
  return record;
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

  const runners = Array.from({ length: Math.min(concurrency, items.length) }, () => next());
  await Promise.all(runners);
  return results;
}

export function stripVolatileFields(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  return {
    schema_version: snapshot.schema_version,
    summary: snapshot.summary,
    repos: snapshot.repos
  };
}

export async function syncSkillsMeta(options = {}) {
  const skillsPath = options.skillsPath || DEFAULT_SKILLS_PATH;
  const outputPath = options.outputPath || DEFAULT_OUTPUT_PATH;
  const force = Boolean(options.force);
  const now = options.now ? new Date(options.now) : new Date();
  const todayStr = formatDateUTC(now);
  const token = options.token !== undefined ? options.token : resolveGitHubToken();

  const skillsRaw = fs.readFileSync(skillsPath, 'utf8');
  const skills = parseSkillsYaml(skillsRaw);
  if (skills.length === 0) {
    throw new Error(`No skills found in ${skillsPath}`);
  }

  let prevSnapshot = null;
  if (fs.existsSync(outputPath)) {
    try {
      prevSnapshot = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
    } catch {
      prevSnapshot = null;
    }
  }
  const prevRepos = (prevSnapshot && prevSnapshot.repos) || {};

  let successCount = 0;
  let fallbackCount = 0;
  const failures = [];

  const entries = await runPool(skills, FETCH_CONCURRENCY, async (skill) => {
    const prevRecord = prevRepos[skill.id] || null;
    try {
      const record = await fetchRepoSnapshot(skill, prevRecord, todayStr, token, now);
      successCount += 1;
      return [skill.id, record];
    } catch (err) {
      failures.push(`${skill.id}: ${err.message}`);
      if (prevRecord) {
        fallbackCount += 1;
        const retained = { ...prevRecord };
        retained.status = computeActivityStatus(retained, now);
        return [skill.id, retained];
      }
      return [
        skill.id,
        {
          id: skill.id,
          repo: (parseGitHubTarget(skill) || {}).fullName || skill.repo || '',
          subpath: (parseGitHubTarget(skill) || {}).subpath || null,
          stars: 0,
          stars_7d_delta: null,
          delta_days: 0,
          last_commit_at: null,
          latest_release: null,
          release_published_at: null,
          release_url: null,
          archived: false,
          status: 'steady',
          star_history: {}
        }
      ];
    }
  });

  if (successCount === 0) {
    throw new Error(`All GitHub API requests failed (${failures.slice(0, 3).join('; ')})`);
  }

  const reposMap = Object.fromEntries(entries);
  const summary = buildSummary(skills, reposMap, now);
  const nextSnapshot = {
    schema_version: 1,
    updated_at: now.toISOString(),
    snapshot_date: todayStr,
    summary,
    repos: reposMap
  };

  const prevComparable = JSON.stringify(stripVolatileFields(prevSnapshot));
  const nextComparable = JSON.stringify(stripVolatileFields(nextSnapshot));
  const changed = force || !prevSnapshot || prevComparable !== nextComparable;

  if (changed) {
    fs.writeFileSync(outputPath, `${JSON.stringify(nextSnapshot, null, 2)}\n`, 'utf8');
  }

  return {
    changed,
    successCount,
    fallbackCount,
    failures,
    snapshot: nextSnapshot
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const force = process.argv.includes('--force');
  syncSkillsMeta({ force })
    .then((res) => {
      console.log(
        `[sync-skills-meta] synced ${res.successCount}/${res.snapshot.summary.total_repos} repos` +
          ` (fallback=${res.fallbackCount}, changed=${res.changed}, total_stars=${res.snapshot.summary.total_stars})`
      );
      if (res.failures.length > 0) {
        console.warn(`[sync-skills-meta] warnings:\n- ${res.failures.join('\n- ')}`);
      }
    })
    .catch((err) => {
      console.error('[sync-skills-meta] failed:', err.message);
      process.exitCode = 1;
    });
}
