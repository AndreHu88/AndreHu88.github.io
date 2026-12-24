const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const projectRoot = path.resolve(__dirname, '..');

async function loadSyncModule() {
  return import(pathToFileURL(path.join(projectRoot, 'scripts/sync-skills-meta.mjs')).href);
}

test('skills_meta.json snapshot satisfies schema and covers every skill in skills.yml', async () => {
  const sync = await loadSyncModule();
  const skills = sync.parseSkillsYaml(fs.readFileSync(path.join(projectRoot, '_data/skills.yml'), 'utf8'));
  const data = JSON.parse(fs.readFileSync(path.join(projectRoot, '_data/skills_meta.json'), 'utf8'));

  assert.equal(data.schema_version, 1);
  assert.ok(data.updated_at && !Number.isNaN(Date.parse(data.updated_at)));
  assert.match(data.snapshot_date, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(data.summary.total_repos, skills.length);
  assert.equal(data.summary.tracked_repos, skills.length);
  assert.ok(data.summary.total_stars > 0, 'total_stars should be positive');

  const validStatuses = new Set(['new_release', 'active', 'steady', 'stale', 'archived']);
  let sumStars = 0;

  for (const skill of skills) {
    const meta = data.repos[skill.id];
    assert.ok(meta, `missing metadata for skill "${skill.id}"`);
    assert.equal(meta.id, skill.id);
    assert.equal(typeof meta.stars, 'number');
    assert.ok(meta.stars >= 0);
    assert.equal(typeof meta.archived, 'boolean');
    assert.ok(validStatuses.has(meta.status), `invalid status "${meta.status}" for ${skill.id}`);
    assert.ok(meta.star_history && typeof meta.star_history === 'object');
    sumStars += meta.stars;
  }

  assert.equal(data.summary.total_stars, sumStars);
});

test('parseGitHubTarget handles standard repos and monorepo subpath URLs', async () => {
  const sync = await loadSyncModule();

  assert.deepEqual(
    sync.parseGitHubTarget({
      repo: 'google/skills',
      github_url: 'https://github.com/google/skills'
    }),
    { owner: 'google', repo: 'skills', fullName: 'google/skills', subpath: null }
  );

  assert.deepEqual(
    sync.parseGitHubTarget({
      repo: 'cursor/plugins/pstack',
      github_url: 'https://github.com/cursor/plugins/tree/main/pstack'
    }),
    { owner: 'cursor', repo: 'plugins', fullName: 'cursor/plugins', subpath: 'pstack' }
  );

  assert.deepEqual(
    sync.parseGitHubTarget({
      repo: 'shadcn-ui/ui',
      github_url: 'https://github.com/shadcn-ui/ui/tree/main/skills'
    }),
    { owner: 'shadcn-ui', repo: 'ui', fullName: 'shadcn-ui/ui', subpath: 'skills' }
  );
});

test('computeStarDelta handles day-1 cold start, <7d warmup, 7d window, and 14d pruning', async () => {
  const sync = await loadSyncModule();

  // Day 1: no prior history
  const day1 = sync.computeStarDelta({}, '2026-12-25', 1000);
  assert.equal(day1.stars_7d_delta, null);
  assert.equal(day1.delta_days, 0);
  assert.deepEqual(day1.star_history, { '2026-12-25': 1000 });

  // Warmup: 3 days of history
  const warmup = sync.computeStarDelta({ '2026-12-22': 920, '2026-12-24': 980 }, '2026-12-25', 1000);
  assert.equal(warmup.stars_7d_delta, 80);
  assert.equal(warmup.delta_days, 3);

  // Full 7d window + pruning entries older than 14 days
  const fullHistory = {
    '2026-12-01': 500, // older than 14d -> pruned
    '2026-12-17': 810,
    '2026-12-18': 850, // exact today - 7d baseline
    '2026-12-24': 990
  };
  const full = sync.computeStarDelta(fullHistory, '2026-12-25', 1000);
  assert.equal(full.stars_7d_delta, 150);
  assert.equal(full.delta_days, 7);
  assert.equal(full.star_history['2026-12-01'], undefined);
  assert.equal(full.star_history['2026-12-25'], 1000);
});

test('computeActivityStatus prioritizes archived, 14d new_release, 7d active, and >180d stale', async () => {
  const sync = await loadSyncModule();
  const now = new Date('2026-12-25T12:00:00Z');

  assert.equal(
    sync.computeActivityStatus({ archived: true, release_published_at: '2026-12-24T00:00:00Z' }, now),
    'archived'
  );
  assert.equal(
    sync.computeActivityStatus({ archived: false, release_published_at: '2026-12-15T00:00:00Z', last_commit_at: '2026-11-01T00:00:00Z' }, now),
    'new_release'
  );
  assert.equal(
    sync.computeActivityStatus({ archived: false, release_published_at: '2026-10-01T00:00:00Z', last_commit_at: '2026-12-20T00:00:00Z' }, now),
    'active'
  );
  assert.equal(
    sync.computeActivityStatus({ archived: false, release_published_at: null, last_commit_at: '2026-05-01T00:00:00Z' }, now),
    'stale'
  );
  assert.equal(
    sync.computeActivityStatus({ archived: false, release_published_at: null, last_commit_at: '2026-11-20T00:00:00Z' }, now),
    'steady'
  );
});
