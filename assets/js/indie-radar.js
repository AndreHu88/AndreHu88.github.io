(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.JackIndieRadar = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STORAGE_VAULT_KEY = 'sohod.indie.vault.v1';
  var STORAGE_LANG_KEY = 'sohod.indie.lang.v1';

  var DEFAULT_CATEGORY_META = {
    alt: { name: '开源平替', icon: 'swap_horiz' },
    hardware: { name: '硬件折腾', icon: 'memory' },
    creative: { name: '创意与游戏', icon: 'palette' },
    native: { name: '桌面与本地', icon: 'desktop_mac' },
    devtools: { name: '开发工具', icon: 'terminal' },
    ai: { name: 'AI 应用', icon: 'auto_awesome' },
    life: { name: '生活效率', icon: 'explore' }
  };

  var SOURCE_LABELS = {
    hn: 'Show HN',
    github: 'GitHub',
    ph: 'Product Hunt'
  };

  function hasOwn(obj, key) {
    return Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>'"]/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[ch];
    });
  }

  function safeUrl(url) {
    if (!url) return '';
    var trimmed = String(url).trim();
    return /^https?:\/\/[^\s]+$/i.test(trimmed) ? trimmed : '';
  }

  function safeNumber(value, fallback) {
    var n = Number(value);
    return Number.isFinite(n) ? n : (fallback || 0);
  }

  function formatCompactNumber(num) {
    var n = safeNumber(num, 0);
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(Math.round(n));
  }

  function formatAgeLabel(days) {
    var d = Math.max(1, Math.round(safeNumber(days, 1)));
    if (d <= 1) return '今天';
    if (d === 2) return '昨天';
    return d + ' 天前';
  }

  function computeDebateHeat(item) {
    var comments = safeNumber(item && item.hn_comments, 0);
    var ratio = safeNumber(item && item.debate_ratio, 0);
    return (comments >= 10 ? ratio * 50 : 0) + comments * 0.9;
  }

  function buildCategoryLookup(categories) {
    var lookup = Object.create(null);
    Object.keys(DEFAULT_CATEGORY_META).forEach(function (id) {
      lookup[id] = DEFAULT_CATEGORY_META[id];
    });
    if (Array.isArray(categories)) {
      categories.forEach(function (cat) {
        if (cat && cat.id) {
          lookup[cat.id] = {
            name: cat.name || (lookup[cat.id] && lookup[cat.id].name) || cat.id,
            icon: cat.icon || (lookup[cat.id] && lookup[cat.id].icon) || 'explore'
          };
        }
      });
    }
    return lookup;
  }

  function buildArchivedVaultItem(id, entry) {
    var snap = entry && entry.snapshot;
    if (!snap || !snap.name) return null;
    return {
      id: id,
      name: snap.name,
      name_zh: snap.name_zh || null,
      tagline: snap.tagline || '',
      tagline_zh: snap.tagline_zh || null,
      zh_digest: snap.zh_digest || '历史收藏项目（已从近期榜单滚动下架）',
      url: snap.url || '',
      hn_url: snap.hn_url || null,
      hn_points: safeNumber(snap.hn_points, 0),
      hn_comments: safeNumber(snap.hn_comments, 0),
      github_url: snap.github_url || null,
      github_stars: safeNumber(snap.github_stars, 0),
      category: snap.category || 'life',
      primary_source: snap.primary_source || 'hn',
      sources: Array.isArray(snap.sources) && snap.sources.length ? snap.sources : [snap.primary_source || 'hn'],
      indie_score: safeNumber(snap.indie_score, 0),
      age_days: safeNumber(snap.age_days, 30),
      is_ai: Boolean(snap.is_ai),
      is_bigtech: Boolean(snap.is_bigtech),
      language: snap.language || null,
      badges: Array.isArray(snap.badges) ? snap.badges : [],
      _archivedVault: true
    };
  }

  function resolveVaultItems(allItems, vaultMap) {
    var list = Array.isArray(allItems) ? allItems : [];
    var vault = vaultMap && typeof vaultMap === 'object' ? vaultMap : {};
    var seen = Object.create(null);
    var resolved = [];

    list.forEach(function (item) {
      if (item && hasOwn(vault, item.id)) {
        seen[item.id] = true;
        resolved.push(item);
      }
    });

    Object.keys(vault).forEach(function (id) {
      if (seen[id]) return;
      var archived = buildArchivedVaultItem(id, vault[id]);
      if (archived) resolved.push(archived);
    });

    return resolved;
  }

  function filterItems(items, options) {
    var opts = options || {};
    var windowDays = safeNumber(opts.windowDays, 30);
    var category = opts.category || 'all';
    var wildOnly = opts.wildOnly !== false;
    var noAi = Boolean(opts.noAi);
    var vaultOnly = Boolean(opts.vaultOnly);
    var vaultMap = opts.vaultMap || {};
    var catLookup = opts.categoryLookup || DEFAULT_CATEGORY_META;
    var query = String(opts.query || '').trim().toLowerCase();
    var terms = query ? query.split(/\s+/).filter(Boolean) : [];

    var sourceList = vaultOnly ? resolveVaultItems(items, vaultMap) : (Array.isArray(items) ? items : []);

    return sourceList.filter(function (item) {
      if (!item) return false;
      if (!vaultOnly) {
        if (windowDays < 30 && safeNumber(item.age_days, 999) > windowDays) return false;
        if (wildOnly && item.is_bigtech) return false;
        if (noAi && item.is_ai) return false;
        if (category !== 'all' && item.category !== category) return false;
      }

      if (terms.length) {
        var vaultEntry = hasOwn(vaultMap, item.id) ? vaultMap[item.id] : null;
        var noteText = vaultEntry ? (vaultEntry.note || '') + ' ' + (vaultEntry.tag || '') : '';
        var catName = (catLookup[item.category] && catLookup[item.category].name) || item.category || '';
        var haystack = [
          item.name,
          item.name_zh,
          item.tagline,
          item.tagline_zh,
          item.maker_story_zh,
          item.zh_digest,
          item.language,
          item.author,
          item.alternative_to,
          catName,
          (item.topics || []).join(' '),
          (item.badges || []).map(function (b) { return b.label; }).join(' '),
          noteText
        ].join(' ').toLowerCase();

        return terms.every(function (kw) { return haystack.indexOf(kw) !== -1; });
      }
      return true;
    });
  }

  function sortItems(items, sortKey) {
    var copy = Array.isArray(items) ? items.slice() : [];
    if (sortKey === 'debate') {
      return copy.sort(function (a, b) {
        return computeDebateHeat(b) - computeDebateHeat(a) ||
          safeNumber(b.hn_comments) - safeNumber(a.hn_comments) ||
          safeNumber(b.indie_score) - safeNumber(a.indie_score);
      });
    }
    if (sortKey === 'stars') {
      return copy.sort(function (a, b) {
        return safeNumber(b.github_stars) - safeNumber(a.github_stars) ||
          safeNumber(b.stars_per_day) - safeNumber(a.stars_per_day) ||
          safeNumber(b.indie_score) - safeNumber(a.indie_score);
      });
    }
    if (sortKey === 'recent') {
      return copy.sort(function (a, b) {
        return safeNumber(Date.parse(b.created_at || ''), 0) - safeNumber(Date.parse(a.created_at || ''), 0) ||
          safeNumber(b.indie_score) - safeNumber(a.indie_score);
      });
    }
    return copy.sort(function (a, b) {
      return safeNumber(b.indie_score) - safeNumber(a.indie_score) ||
        safeNumber(b.hn_points) - safeNumber(a.hn_points) ||
        safeNumber(b.github_stars) - safeNumber(a.github_stars);
    });
  }

  function pickRandomIndie(items, excludeId, randFn) {
    var pool = Array.isArray(items) ? items.filter(Boolean) : [];
    if (!pool.length) return null;
    var candidates = pool.length > 1 && excludeId
      ? pool.filter(function (x) { return x.id !== excludeId; })
      : pool;
    var rng = typeof randFn === 'function' ? randFn : Math.random;
    var idx = Math.floor(rng() * candidates.length) % candidates.length;
    return candidates[Math.max(0, idx)] || pool[0];
  }

  function getDisplayPair(zhText, enText, langMode) {
    var zh = String(zhText || '').trim();
    var en = String(enText || '').trim();
    if (langMode === 'en') {
      return { primary: en || zh, secondary: '' };
    }
    if (langMode === 'zh') {
      return { primary: zh || en, secondary: '' };
    }
    if (zh && en && zh.toLowerCase() !== en.toLowerCase()) {
      return { primary: zh, secondary: en };
    }
    return { primary: zh || en, secondary: '' };
  }

  function isTaglineDuplicateOfStory(tagline, story) {
    var normTag = String(tagline || '').trim().toLowerCase();
    var normStory = String(story || '').trim().toLowerCase();
    return Boolean(normTag && normStory && (normStory === normTag || normStory.indexOf(normTag) === 0));
  }

  function formatIndieBrief(snapshot, items) {
    if (!snapshot) return '';
    var s = snapshot.summary || {};
    var pool = Array.isArray(items) && items.length
      ? items
      : (snapshot.items || []).filter(function (x) { return !x.is_bigtech; });
    var lines = [
      '【独立产品每日速报 · ' + (snapshot.as_of || '') + '】',
      '共扫描 ' + safeNumber(s.scanned_raw) + ' 条 → 留存 ' + safeNumber(s.wild_count) + ' 个独立项目（AI 占比 ' + safeNumber(s.ai_ratio_pct) + '% · 非 AI ' + (100 - safeNumber(s.ai_ratio_pct)) + '%）'
    ];
    pool.slice(0, 8).forEach(function (item, idx) {
      var metric = safeNumber(item.github_stars) >= 40
        ? formatCompactNumber(item.github_stars) + '★'
        : (safeNumber(item.hn_points) > 0 ? 'HN ' + safeNumber(item.hn_points) + '▲/' + safeNumber(item.hn_comments) + '评' : 'PH 精选');
      var titleStr = item.name_zh ? item.name_zh + '（' + item.name + '）' : item.name;
      var descStr = item.tagline_zh || item.tagline || item.zh_digest;
      var linkStr = safeUrl(item.url);
      lines.push((idx + 1) + '. ' + titleStr + '（' + metric + '）— ' + descStr + (linkStr ? ' ' + linkStr : ''));
    });
    return lines.join('\n');
  }

  function exportVaultMarkdown(items, vaultMap, asOf) {
    var saved = resolveVaultItems(items, vaultMap);
    if (!saved.length) return '';
    var lines = ['# 我的独立产品收藏清单（导出于 ' + (asOf || new Date().toISOString().slice(0, 10)) + '）', ''];
    saved.forEach(function (item) {
      var entry = (vaultMap && hasOwn(vaultMap, item.id) && vaultMap[item.id]) || {};
      var tagPrefix = entry.tag ? '[' + entry.tag + '] ' : '';
      var titleStr = item.name_zh ? item.name_zh + ' (' + item.name + ')' : item.name;
      var descStr = item.tagline_zh ? item.tagline_zh + (item.tagline ? ' / ' + item.tagline : '') : (item.tagline || item.zh_digest);
      lines.push('- **' + tagPrefix + titleStr + '** — ' + descStr);
      if (safeUrl(item.url)) lines.push('  - 链接：' + safeUrl(item.url));
      if (safeUrl(item.hn_url)) lines.push('  - HN 讨论：' + safeUrl(item.hn_url) + '（' + safeNumber(item.hn_points) + '▲ / ' + safeNumber(item.hn_comments) + ' 评）');
      if (entry.note) lines.push('  - 备注：' + entry.note);
    });
    return lines.join('\n');
  }

  function computeWindowStats(items, windowDays, wildOnly, categoryLookup) {
    var lookup = categoryLookup || DEFAULT_CATEGORY_META;
    var scoped = (Array.isArray(items) ? items : []).filter(function (item) {
      if (!item) return false;
      if (windowDays < 30 && safeNumber(item.age_days, 999) > windowDays) return false;
      if (wildOnly && item.is_bigtech) return false;
      return true;
    });
    var total = scoped.length;
    var aiCount = scoped.filter(function (x) { return x.is_ai; }).length;
    var aiPct = total > 0 ? Math.round((aiCount / total) * 100) : 0;
    var debateCount = scoped.filter(function (x) {
      return (x.badges || []).some(function (b) { return b.id === 'hot_debate'; });
    }).length;
    var altCount = scoped.filter(function (x) {
      return x.category === 'alt' || Boolean(x.alternative_to);
    }).length;
    var catCounts = Object.create(null);
    Object.keys(lookup).forEach(function (k) { catCounts[k] = 0; });
    scoped.forEach(function (x) {
      if (hasOwn(catCounts, x.category)) catCounts[x.category] += 1;
    });
    return {
      total: total,
      aiCount: aiCount,
      nonAiCount: total - aiCount,
      aiPct: aiPct,
      debateCount: debateCount,
      altCount: altCount,
      catCounts: catCounts
    };
  }

  function extractVaultSnapshot(item) {
    if (!item) return null;
    return {
      name: item.name,
      name_zh: item.name_zh || null,
      tagline: item.tagline || '',
      tagline_zh: item.tagline_zh || null,
      zh_digest: item.zh_digest || '',
      url: safeUrl(item.url),
      hn_url: safeUrl(item.hn_url) || null,
      hn_points: safeNumber(item.hn_points, 0),
      hn_comments: safeNumber(item.hn_comments, 0),
      github_url: safeUrl(item.github_url) || null,
      github_stars: safeNumber(item.github_stars, 0),
      category: item.category || 'life',
      primary_source: item.primary_source || 'hn',
      sources: Array.isArray(item.sources) ? item.sources.slice(0, 3) : ['hn'],
      indie_score: safeNumber(item.indie_score, 0),
      age_days: safeNumber(item.age_days, 1),
      is_ai: Boolean(item.is_ai),
      language: item.language || null,
      badges: Array.isArray(item.badges) ? item.badges.slice(0, 3) : []
    };
  }

  function decodeHashId(hashStr) {
    if (!hashStr || hashStr.length <= 1) return '';
    try {
      return decodeURIComponent(hashStr.slice(1)).trim();
    } catch (err) {
      return '';
    }
  }

  function loadLangMode() {
    try {
      var saved = window.localStorage.getItem(STORAGE_LANG_KEY);
      if (saved === 'bilingual' || saved === 'zh' || saved === 'en') return saved;
    } catch (err) {
      // ignore
    }
    return 'bilingual';
  }

  function saveLangMode(mode) {
    try {
      window.localStorage.setItem(STORAGE_LANG_KEY, mode);
    } catch (err) {
      // ignore
    }
  }

  function loadVault() {
    try {
      var raw = window.localStorage.getItem(STORAGE_VAULT_KEY);
      if (!raw) return Object.create(null);
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return Object.create(null);
      var safeMap = Object.create(null);
      Object.keys(parsed).forEach(function (k) {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
        safeMap[k] = parsed[k];
      });
      return safeMap;
    } catch (err) {
      return Object.create(null);
    }
  }

  function saveVault(vaultMap) {
    try {
      var plain = {};
      Object.keys(vaultMap).forEach(function (k) { plain[k] = vaultMap[k]; });
      window.localStorage.setItem(STORAGE_VAULT_KEY, JSON.stringify(plain));
    } catch (err) {
      // Ignore storage quota or private mode restrictions
    }
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var area = document.createElement('textarea');
        area.value = text;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
        resolve();
      } catch (err) {
        reject(err);
      }
    });
  }

  function sourceBadgeHtml(item) {
    if (item.sources && item.sources.length >= 2) {
      return '<span class="ir-src-badge ir-src-badge--dual">多平台热门</span>';
    }
    var src = item.primary_source || 'hn';
    return '<span class="ir-src-badge ir-src-badge--' + escapeHtml(src) + '">' + escapeHtml(SOURCE_LABELS[src] || src) + '</span>';
  }

  function metricChipsHtml(item) {
    var parts = [];
    var hnPoints = safeNumber(item.hn_points, 0);
    var hnComments = safeNumber(item.hn_comments, 0);
    var ghStars = safeNumber(item.github_stars, 0);
    var phRank = safeNumber(item.ph_rank, 0);

    if (hnPoints > 0) {
      parts.push('<span class="ir-metric"><i class="material-symbols-rounded" aria-hidden="true">arrow_upward</i>' + hnPoints + '</span>');
      parts.push('<span class="ir-metric"><i class="material-symbols-rounded" aria-hidden="true">chat_bubble_outline</i>' + hnComments + '</span>');
    }
    if (ghStars >= 40) {
      parts.push('<span class="ir-metric"><i class="material-symbols-rounded" aria-hidden="true">star</i>' + formatCompactNumber(ghStars) + '</span>');
    }
    if (phRank > 0 && !hnPoints && !ghStars) {
      parts.push('<span class="ir-metric"><i class="material-symbols-rounded" aria-hidden="true">workspace_premium</i>PH #' + phRank + '</span>');
    }
    if (item.language) {
      parts.push('<span class="ir-metric ir-metric--lang">' + escapeHtml(item.language) + '</span>');
    }
    return parts.join('');
  }

  function initBrowser() {
    var rootEl = document.querySelector('[data-indie-hub]');
    var dataEl = document.getElementById('indie-radar-data');
    if (!rootEl || !dataEl) return;

    var snapshot;
    try {
      snapshot = JSON.parse(dataEl.textContent || '{}');
    } catch (err) {
      return;
    }

    var allItems = Array.isArray(snapshot.items) ? snapshot.items : [];
    var categoryLookup = buildCategoryLookup(snapshot.categories);
    var itemById = Object.create(null);
    allItems.forEach(function (it) {
      if (it && it.id) itemById[it.id] = it;
    });

    var state = {
      windowDays: 30,
      langMode: loadLangMode(),
      category: 'all',
      wildOnly: true,
      noAi: false,
      vaultOnly: false,
      sortBy: 'score',
      viewMode: 'cards',
      query: '',
      vault: loadVault(),
      activeModalId: null,
      lastModalTriggerId: null
    };

    var flashTimers = typeof WeakMap === 'function' ? new WeakMap() : null;

    var pulseEl = rootEl.querySelector('[data-ir-pulse]');
    var spotlightsSectionEl = rootEl.querySelector('[aria-labelledby="ir-spotlight-title"]');
    var spotlightsEl = rootEl.querySelector('[data-ir-spotlights]');
    var catsEl = rootEl.querySelector('[data-ir-cats]');
    var feedEl = rootEl.querySelector('[data-ir-feed]');
    var statusEl = rootEl.querySelector('[data-ir-status]');
    var emptyEl = rootEl.querySelector('[data-ir-empty]');
    var emptyTextEl = rootEl.querySelector('[data-ir-empty-text]');
    var searchInput = rootEl.querySelector('[data-ir-search]');
    var searchClear = rootEl.querySelector('[data-ir-search-clear]');
    var wildToggle = rootEl.querySelector('[data-ir-wild-only]');
    var noAiToggle = rootEl.querySelector('[data-ir-no-ai]');
    var modeBannerEl = rootEl.querySelector('[data-ir-mode-banner]');
    var vaultToggle = rootEl.querySelector('[data-ir-vault-toggle]');
    var vaultCountEl = rootEl.querySelector('[data-ir-vault-count]');
    var vaultBarEl = rootEl.querySelector('[data-ir-vault-bar]');
    var vaultSummaryEl = rootEl.querySelector('[data-ir-vault-summary]');
    var copyBriefBtn = rootEl.querySelector('[data-ir-copy-brief]');
    var randomBtn = rootEl.querySelector('[data-ir-random]');
    var exportMdBtn = rootEl.querySelector('[data-ir-export-md]');
    var vaultExitBtn = rootEl.querySelector('[data-ir-vault-exit]');
    var resetBtn = rootEl.querySelector('[data-ir-reset]');

    var modalEl = rootEl.querySelector('[data-ir-modal]');
    var modalMeta = modalEl && modalEl.querySelector('[data-modal-meta]');
    var modalTitle = modalEl && modalEl.querySelector('[data-modal-title]');
    var modalTitleEn = modalEl && modalEl.querySelector('[data-modal-title-en]');
    var modalTagline = modalEl && modalEl.querySelector('[data-modal-tagline]');
    var modalDigest = modalEl && modalEl.querySelector('[data-modal-digest]');
    var modalBadges = modalEl && modalEl.querySelector('[data-modal-badges]');
    var modalStory = modalEl && modalEl.querySelector('[data-modal-story]');
    var modalStoryBody = modalEl && modalEl.querySelector('[data-modal-story-body]');
    var modalMetrics = modalEl && modalEl.querySelector('[data-modal-metrics]');
    var modalNoteInput = modalEl && modalEl.querySelector('[data-modal-note-input]');
    var modalNoteTags = modalEl && modalEl.querySelector('[data-modal-note-tags]');
    var modalLinks = modalEl && modalEl.querySelector('[data-modal-links]');
    var modalSaveBtn = modalEl && modalEl.querySelector('[data-modal-save]');
    var modalCloseBtn = modalEl && modalEl.querySelector('[data-modal-close]');
    var modalNextRandomBtn = modalEl && modalEl.querySelector('[data-modal-next-random]');

    function lookupItem(id) {
      if (!id) return null;
      if (hasOwn(itemById, id)) return itemById[id];
      if (hasOwn(state.vault, id)) return buildArchivedVaultItem(id, state.vault[id]);
      return null;
    }

    function vaultSize() {
      return resolveVaultItems(allItems, state.vault).length;
    }

    function toggleSaveItem(id) {
      var target = lookupItem(id);
      if (!target) return false;
      if (hasOwn(state.vault, id)) {
        delete state.vault[id];
      } else {
        state.vault[id] = {
          savedAt: new Date().toISOString().slice(0, 10),
          tag: '',
          note: '',
          snapshot: extractVaultSnapshot(target)
        };
      }
      saveVault(state.vault);
      updateVaultBadge();
      if (state.activeModalId === id) {
        syncModalSaveState(target);
      }
      renderFeed();
      return hasOwn(state.vault, id);
    }

    function updateVaultNote(id, patch) {
      var target = lookupItem(id);
      if (!target) return;
      var current = hasOwn(state.vault, id)
        ? state.vault[id]
        : { savedAt: new Date().toISOString().slice(0, 10), tag: '', note: '', snapshot: extractVaultSnapshot(target) };
      var nextEntry = Object.assign({}, current, patch);
      if (!nextEntry.snapshot) nextEntry.snapshot = extractVaultSnapshot(target);
      state.vault[id] = nextEntry;
      saveVault(state.vault);
      updateVaultBadge();
      syncModalSaveState(target);
      renderFeed();
    }

    function updateVaultBadge() {
      var count = vaultSize();
      if (vaultCountEl) {
        vaultCountEl.textContent = String(count);
        vaultCountEl.classList.toggle('has-items', count > 0);
      }
      if (vaultSummaryEl) {
        vaultSummaryEl.textContent = '已收藏 ' + count + ' 个项目（保存在当前浏览器本地）';
      }
      if (vaultToggle) {
        vaultToggle.classList.toggle('is-active', state.vaultOnly);
        vaultToggle.setAttribute('aria-pressed', String(state.vaultOnly));
      }
      if (vaultBarEl) {
        vaultBarEl.hidden = !state.vaultOnly;
      }
      if (exportMdBtn) {
        exportMdBtn.disabled = count === 0;
        exportMdBtn.setAttribute('aria-disabled', String(count === 0));
      }
    }

    function renderPulse() {
      if (!pulseEl) return;
      var stats = computeWindowStats(allItems, state.windowDays, state.wildOnly, categoryLookup);
      var nonAiPct = stats.total > 0 ? 100 - stats.aiPct : 0;
      var bigtechCount = safeNumber(snapshot.summary && snapshot.summary.bigtech_filtered_count, 0);
      var rawScanned = safeNumber(snapshot.summary && snapshot.summary.scanned_raw, allItems.length);

      var orderedCats = (snapshot.categories || []).slice().sort(function (a, b) {
        return safeNumber(stats.catCounts[b.id]) - safeNumber(stats.catCounts[a.id]);
      });

      var segsHtml = orderedCats.map(function (cat) {
        var c = safeNumber(stats.catCounts[cat.id]);
        var pct = stats.total > 0 ? (c / stats.total) * 100 : 0;
        if (pct <= 0) return '';
        var active = state.category === cat.id;
        return '<button type="button" class="ir-stack-seg ir-tone--' + escapeHtml(cat.id) + (active ? ' is-active' : '') + '" style="width:' + pct.toFixed(1) + '%" data-ir-cat-jump="' + escapeHtml(cat.id) + '" aria-pressed="' + active + '" title="' + escapeHtml(cat.name) + '：' + c + ' 个（点击筛选）" aria-label="筛选' + escapeHtml(cat.name) + '"></button>';
      }).join('');

      var topLegendHtml = orderedCats.slice(0, 3).map(function (cat) {
        var c = safeNumber(stats.catCounts[cat.id]);
        var active = state.category === cat.id;
        return '<button type="button" class="ir-legend-chip' + (active ? ' is-active' : '') + '" data-ir-cat-jump="' + escapeHtml(cat.id) + '" aria-pressed="' + active + '"><i class="ir-dot ir-tone--' + escapeHtml(cat.id) + '"></i>' + escapeHtml(cat.name) + ' ' + c + '</button>';
      }).join('');

      pulseEl.innerHTML =
        '<div class="ir-pulse-card">' +
          '<div class="ir-pulse-card__head"><span>独立新作</span><small>' + state.windowDays + '天内</small></div>' +
          '<div class="ir-pulse-card__value"><strong>' + stats.total + '</strong><span>个项目</span></div>' +
          '<p class="ir-pulse-card__sub">共扫描 ' + rawScanned + ' 条 · 已过滤 ' + bigtechCount + ' 条大厂发布</p>' +
        '</div>' +

        '<button type="button" class="ir-pulse-card ir-pulse-card--interactive' + (state.noAi ? ' is-engaged' : '') + '" data-ir-pulse-noai aria-pressed="' + state.noAi + '">' +
          '<div class="ir-pulse-card__head"><span>AI 项目占比</span><small>' + (state.noAi ? '已只看非 AI' : '点此只看非 AI') + '</small></div>' +
          '<div class="ir-pulse-card__value"><strong>' + stats.aiPct + '%</strong><span>含 AI · ' + nonAiPct + '% 非 AI</span></div>' +
          '<div class="ir-meter" aria-hidden="true"><span class="ir-meter__ai" style="width:' + stats.aiPct + '%"></span><span class="ir-meter__craft" style="width:' + nonAiPct + '%"></span></div>' +
        '</button>' +

        '<button type="button" class="ir-pulse-card ir-pulse-card--interactive" data-ir-pulse-debate aria-pressed="' + (state.sortBy === 'debate' && !state.vaultOnly) + '">' +
          '<div class="ir-pulse-card__head"><span>热议与平替</span><small>点击看讨论榜</small></div>' +
          '<div class="ir-pulse-card__value"><strong>' + stats.debateCount + '</strong><span>个热议 · ' + stats.altCount + ' 个开源平替</span></div>' +
          '<p class="ir-pulse-card__sub">社区评论区讨论最激烈的独立项目</p>' +
        '</button>' +

        '<div class="ir-pulse-card">' +
          '<div class="ir-pulse-card__head"><span>热门领域分布</span><small>点击筛选</small></div>' +
          '<div class="ir-stack-bar" role="group" aria-label="各领域占比条">' + segsHtml + '</div>' +
          '<div class="ir-legend-row">' + topLegendHtml + '</div>' +
        '</div>';
    }

    function renderTitleBlockHtml(it, headingTag) {
      var tag = headingTag || 'h3';
      var pair = getDisplayPair(it.name_zh, it.name, state.langMode);
      return '<' + tag + '>' + escapeHtml(pair.primary) + '</' + tag + '>' +
        (pair.secondary ? '<p class="ir-en-title">' + escapeHtml(pair.secondary) + '</p>' : '');
    }

    function renderDescBlockHtml(it, baseClass) {
      var hasDesc = (it.tagline && it.tagline.toLowerCase() !== String(it.name || '').toLowerCase()) || Boolean(it.tagline_zh);
      if (!hasDesc) return '';
      var pair = getDisplayPair(it.tagline_zh, it.tagline, state.langMode);
      if (!pair.primary) return '';
      return '<div class="' + baseClass + '">' +
        '<p class="ir-desc-primary">' + escapeHtml(pair.primary) + '</p>' +
        (pair.secondary ? '<p class="ir-desc-en">' + escapeHtml(pair.secondary) + '</p>' : '') +
      '</div>';
    }

    function renderSpotlights() {
      if (!spotlightsEl) return;
      var spots = snapshot.spotlights || {};
      var defs = [
        {
          key: 'top_rocket',
          kicker: '今日最火',
          icon: 'bolt',
          tone: 'gold',
          item: lookupItem(spots.top_rocket)
        },
        {
          key: 'top_debate',
          kicker: '讨论最热',
          icon: 'local_fire_department',
          tone: 'coral',
          item: lookupItem(spots.top_debate)
        },
        {
          key: 'top_weird',
          kicker: '有趣脑洞',
          icon: 'science',
          tone: 'emerald',
          item: lookupItem(spots.top_weird)
        }
      ].filter(function (d) { return Boolean(d.item); });

      if (spotlightsSectionEl) {
        spotlightsSectionEl.hidden = defs.length === 0;
      }

      spotlightsEl.innerHTML = defs.map(function (def) {
        var it = def.item;
        var catInfo = categoryLookup[it.category] || { name: '独立新品' };
        var scoreVal = safeNumber(it.indie_score, 0);
        return (
          '<article class="ir-spot-card ir-spot-card--' + def.tone + '" data-spotlight data-ir-open="' + escapeHtml(it.id) + '" tabindex="0" role="button" aria-label="查看详情：' + escapeHtml(it.name_zh || it.name) + '">' +
            '<div class="ir-spot-card__top">' +
              '<span class="ir-spot-kicker"><i class="material-symbols-rounded" aria-hidden="true">' + def.icon + '</i>' + def.kicker + '</span>' +
              '<span class="ir-score-pill">热度 ' + scoreVal + '</span>' +
            '</div>' +
            renderTitleBlockHtml(it, 'h3') +
            renderDescBlockHtml(it, 'ir-spot-card__tagline') +
            '<p class="ir-spot-card__digest">' + escapeHtml(it.zh_digest) + '</p>' +
            '<div class="ir-spot-card__foot">' +
              '<div class="ir-metrics-row">' + sourceBadgeHtml(it) + '<span class="ir-cat-mini">' + escapeHtml(catInfo.name) + '</span>' + metricChipsHtml(it) + '</div>' +
              '<span class="ir-spot-cta">看详情 <i class="material-symbols-rounded" aria-hidden="true">arrow_forward</i></span>' +
            '</div>' +
          '</article>'
        );
      }).join('');
    }

    function renderCategoryChips() {
      if (!catsEl) return;
      var baseItems = filterItems(allItems, {
        windowDays: state.windowDays,
        category: 'all',
        wildOnly: state.wildOnly,
        noAi: state.noAi,
        vaultOnly: false,
        categoryLookup: categoryLookup,
        query: state.query
      });

      var counts = Object.create(null);
      counts.all = baseItems.length;
      Object.keys(categoryLookup).forEach(function (k) { counts[k] = 0; });
      baseItems.forEach(function (it) {
        if (hasOwn(counts, it.category)) counts[it.category] += 1;
      });

      var buttons = [
        '<button type="button" class="ir-cat-chip' + (state.category === 'all' ? ' is-active' : '') + '" data-ir-cat="all" aria-pressed="' + (state.category === 'all') + '">全部 <span>' + counts.all + '</span></button>'
      ];
      (snapshot.categories || []).forEach(function (cat) {
        var count = safeNumber(counts[cat.id], 0);
        var active = state.category === cat.id;
        buttons.push(
          '<button type="button" class="ir-cat-chip' + (active ? ' is-active' : '') + (count === 0 ? ' is-zero' : '') + '" data-ir-cat="' + escapeHtml(cat.id) + '" aria-pressed="' + active + '">' +
            '<i class="ir-dot ir-tone--' + escapeHtml(cat.id) + '" aria-hidden="true"></i>' +
            escapeHtml(cat.name) + ' <span>' + count + '</span>' +
          '</button>'
        );
      });
      catsEl.innerHTML = buttons.join('');
    }

    function renderModeBanner() {
      if (!modeBannerEl) return;
      var notices = [];
      if (state.noAi && !state.vaultOnly) {
        notices.push('<strong>已开启「只看非 AI」</strong>：已隐藏 AI 与大模型相关项目，只看传统软件、硬件与创意作品。');
      }
      if (!state.wildOnly && !state.vaultOnly) {
        notices.push('<strong>已包含大厂发布</strong>：当前同时展示 Google / OpenAI / Figma 等大厂新品。');
      }
      if (!notices.length) {
        modeBannerEl.hidden = true;
        modeBannerEl.innerHTML = '';
        return;
      }
      modeBannerEl.hidden = false;
      modeBannerEl.innerHTML = notices.join(' · ');
    }

    function renderCardsView(items) {
      return '<div class="ir-card-grid">' + items.map(function (it) {
        var catInfo = categoryLookup[it.category] || { name: '独立新品' };
        var saved = hasOwn(state.vault, it.id);
        var savedEntry = saved ? state.vault[it.id] : null;
        var badgesHtml = (it.badges || []).slice(0, 3).map(function (b) {
          return '<span class="ir-badge ir-badge--' + escapeHtml(b.tone || 'neutral') + '">' + escapeHtml(b.label) + '</span>';
        }).join('');
        var bigtechTag = it.is_bigtech ? '<span class="ir-badge ir-badge--bigtech">大厂出品</span>' : '';
        var archivedTag = it._archivedVault ? '<span class="ir-badge ir-badge--neutral">历史收藏</span>' : '';
        var noteChip = savedEntry && (savedEntry.tag || savedEntry.note)
          ? '<div class="ir-card__note">' +
              (savedEntry.tag ? '<b>' + escapeHtml(savedEntry.tag) + '</b>' : '') +
              (savedEntry.note ? '<span>' + escapeHtml(savedEntry.note) + '</span>' : '') +
            '</div>'
          : '';
        var href = safeUrl(it.url);
        var hnHref = safeUrl(it.hn_url);
        var scoreVal = safeNumber(it.indie_score, 0);

        return (
          '<article class="ir-card' + (saved ? ' is-saved' : '') + (it.is_bigtech ? ' is-bigtech' : '') + '" data-spotlight data-ir-card="' + escapeHtml(it.id) + '">' +
            '<div class="ir-card__head">' +
              '<div class="ir-card__meta-left">' +
                sourceBadgeHtml(it) +
                '<span class="ir-cat-mini"><i class="ir-dot ir-tone--' + escapeHtml(it.category) + '" aria-hidden="true"></i>' + escapeHtml(catInfo.name) + '</span>' +
              '</div>' +
              '<div class="ir-card__meta-right">' +
                '<span class="ir-score-pill" title="综合热度分">' + scoreVal + '</span>' +
                '<button type="button" class="ir-save-btn' + (saved ? ' is-saved' : '') + '" data-ir-save="' + escapeHtml(it.id) + '" aria-label="' + (saved ? '取消收藏' : '加入收藏') + '" aria-pressed="' + saved + '">' +
                  '<span class="material-symbols-rounded" aria-hidden="true">' + (saved ? 'bookmark' : 'bookmark_border') + '</span>' +
                '</button>' +
              '</div>' +
            '</div>' +

            '<div class="ir-card__body" data-ir-open="' + escapeHtml(it.id) + '" role="button" tabindex="0" aria-label="查看详情：' + escapeHtml(it.name_zh || it.name) + '">' +
              renderTitleBlockHtml(it, 'h3') +
              renderDescBlockHtml(it, 'ir-card__tagline') +
              '<p class="ir-card__digest">' + escapeHtml(it.zh_digest) + '</p>' +
              noteChip +
              ((badgesHtml || bigtechTag || archivedTag) ? '<div class="ir-card__badges">' + archivedTag + bigtechTag + badgesHtml + '</div>' : '') +
            '</div>' +

            '<div class="ir-card__foot">' +
              '<div class="ir-metrics-row">' + metricChipsHtml(it) + '<span class="ir-age">' + formatAgeLabel(it.age_days) + '</span></div>' +
              '<div class="ir-card__links">' +
                (hnHref ? '<a class="ir-mini-link" href="' + escapeHtml(hnHref) + '" target="_blank" rel="noopener noreferrer" title="看 HN 讨论">HN</a>' : '') +
                (href ? '<a class="ir-mini-link ir-mini-link--primary" href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer">访问 <i class="material-symbols-rounded" aria-hidden="true">north_east</i></a>' : '') +
              '</div>' +
            '</div>' +
          '</article>'
        );
      }).join('') + '</div>';
    }

    function renderTableView(items) {
      var rows = items.map(function (it, idx) {
        var catInfo = categoryLookup[it.category] || { name: '独立新品' };
        var saved = hasOwn(state.vault, it.id);
        var href = safeUrl(it.url);
        var ghStars = safeNumber(it.github_stars, 0);
        var hnPoints = safeNumber(it.hn_points, 0);
        var hnComments = safeNumber(it.hn_comments, 0);
        var phRank = safeNumber(it.ph_rank, 0);
        var heat = ghStars >= 40
          ? formatCompactNumber(ghStars) + '★'
          : (hnPoints > 0 ? hnPoints + '▲ / ' + hnComments + '评' : (phRank > 0 ? 'PH #' + phRank : '—'));

        var titlePair = getDisplayPair(it.name_zh, it.name, state.langMode);
        var descPair = getDisplayPair(it.tagline_zh, it.tagline, state.langMode);
        var subLine = descPair.primary || it.zh_digest;
        var subEn = descPair.secondary || titlePair.secondary;

        return (
          '<tr class="ir-table__row' + (saved ? ' is-saved' : '') + '">' +
            '<td class="ir-table__rank">#' + String(idx + 1).padStart(2, '0') + '</td>' +
            '<td class="ir-table__main">' +
              '<button type="button" class="ir-table__title" data-ir-open="' + escapeHtml(it.id) + '">' + escapeHtml(titlePair.primary) + '</button>' +
              '<div class="ir-table__sub">' + escapeHtml(subLine) + '</div>' +
              (subEn ? '<div class="ir-table__sub-en">' + escapeHtml(subEn) + '</div>' : '') +
            '</td>' +
            '<td><span class="ir-cat-mini"><i class="ir-dot ir-tone--' + escapeHtml(it.category) + '"></i>' + escapeHtml(catInfo.name) + '</span></td>' +
            '<td class="ir-table__mono">' + escapeHtml(heat) + '</td>' +
            '<td>' + sourceBadgeHtml(it) + (it.is_ai ? '' : ' <span class="ir-badge ir-badge--emerald">非 AI</span>') + '</td>' +
            '<td class="ir-table__mono"><strong>' + safeNumber(it.indie_score, 0) + '</strong></td>' +
            '<td class="ir-table__ops">' +
              '<button type="button" class="ir-save-btn' + (saved ? ' is-saved' : '') + '" data-ir-save="' + escapeHtml(it.id) + '" aria-label="收藏" aria-pressed="' + saved + '"><span class="material-symbols-rounded" aria-hidden="true">' + (saved ? 'bookmark' : 'bookmark_border') + '</span></button>' +
              (href ? '<a class="ir-mini-link" href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer" aria-label="直达外链"><i class="material-symbols-rounded" aria-hidden="true">north_east</i></a>' : '') +
            '</td>' +
          '</tr>'
        );
      }).join('');

      return (
        '<div class="ir-table-wrap"><table class="ir-table">' +
          '<thead><tr><th>#</th><th>项目与简介</th><th>领域</th><th>热度</th><th>来源</th><th>评分</th><th>操作</th></tr></thead>' +
          '<tbody>' + rows + '</tbody>' +
        '</table></div>'
      );
    }

    function getCurrentVisibleItems() {
      var filtered = filterItems(allItems, {
        windowDays: state.windowDays,
        category: state.category,
        wildOnly: state.wildOnly,
        noAi: state.noAi,
        vaultOnly: state.vaultOnly,
        vaultMap: state.vault,
        categoryLookup: categoryLookup,
        query: state.query
      });
      return sortItems(filtered, state.sortBy);
    }

    function renderFeed() {
      var list = getCurrentVisibleItems();
      renderCategoryChips();
      renderModeBanner();
      updateVaultBadge();

      if (statusEl) {
        if (state.vaultOnly) {
          statusEl.textContent = '我的收藏 · 共 ' + list.length + ' 个项目';
        } else {
          var suffix = state.noAi ? '（只看非 AI）' : '';
          statusEl.textContent = '当前显示 ' + list.length + ' 个项目' + suffix + ' · 点击任意卡片查看简介与作者自述';
        }
      }

      if (!list.length) {
        if (feedEl) feedEl.innerHTML = '';
        if (emptyEl) emptyEl.hidden = false;
        if (emptyTextEl) {
          emptyTextEl.textContent = state.vaultOnly
            ? '你还没有收藏任何项目——点击卡片右上角书签即可保存到本地。'
            : '当前筛选条件下没有找到匹配项目，试试放宽时间范围或清空关键词。';
        }
        return;
      }

      if (emptyEl) emptyEl.hidden = true;
      if (feedEl) {
        feedEl.innerHTML = state.viewMode === 'table' ? renderTableView(list) : renderCardsView(list);
      }
    }

    function syncModalSaveState(item) {
      if (!modalEl || !item) return;
      var saved = hasOwn(state.vault, item.id);
      var entry = saved ? state.vault[item.id] : {};
      if (modalSaveBtn) {
        modalSaveBtn.classList.toggle('is-saved', saved);
        modalSaveBtn.setAttribute('aria-pressed', String(saved));
        var icon = modalSaveBtn.querySelector('.material-symbols-rounded');
        if (icon) icon.textContent = saved ? 'bookmark' : 'bookmark_border';
      }
      if (modalNoteInput && document.activeElement !== modalNoteInput) {
        modalNoteInput.value = entry.note || '';
      }
      if (modalNoteTags) {
        modalNoteTags.querySelectorAll('[data-note-tag]').forEach(function (btn) {
          var active = entry.tag === btn.getAttribute('data-note-tag');
          btn.classList.toggle('is-active', active);
          btn.setAttribute('aria-pressed', String(active));
        });
      }
    }

    function openModal(item, triggerId) {
      if (!modalEl || !item) return;
      state.activeModalId = item.id;
      if (triggerId !== undefined) {
        state.lastModalTriggerId = triggerId;
      }
      var catInfo = categoryLookup[item.category] || { name: '独立新品' };
      var scoreVal = safeNumber(item.indie_score, 0);

      if (modalMeta) {
        modalMeta.innerHTML =
          sourceBadgeHtml(item) +
          '<span class="ir-cat-mini"><i class="ir-dot ir-tone--' + escapeHtml(item.category) + '"></i>' + escapeHtml(catInfo.name) + '</span>' +
          '<span class="ir-score-pill">热度 ' + scoreVal + '</span>' +
          '<span class="ir-age">' + formatAgeLabel(item.age_days) + (item.author ? ' · by ' + escapeHtml(item.author) : '') + '</span>';
      }

      var titlePair = getDisplayPair(item.name_zh, item.name, state.langMode);
      if (modalTitle) modalTitle.textContent = titlePair.primary;
      if (modalTitleEn) {
        modalTitleEn.textContent = titlePair.secondary;
        modalTitleEn.hidden = !titlePair.secondary;
      }

      if (modalTagline) {
        var normTag = String(item.tagline || '').trim().toLowerCase();
        var taglineDuplicatesStory = isTaglineDuplicateOfStory(item.tagline, item.maker_story);
        var hasDesc = !taglineDuplicatesStory && ((item.tagline && normTag !== String(item.name || '').trim().toLowerCase()) || Boolean(item.tagline_zh));
        var descPair = hasDesc ? getDisplayPair(item.tagline_zh, item.tagline, state.langMode) : { primary: '', secondary: '' };
        modalTagline.hidden = !descPair.primary;
        modalTagline.innerHTML = descPair.primary
          ? '<p class="ir-modal__desc-primary">' + escapeHtml(descPair.primary) + '</p>' +
            (descPair.secondary ? '<p class="ir-modal__desc-en">' + escapeHtml(descPair.secondary) + '</p>' : '')
          : '';
      }

      if (modalDigest) modalDigest.textContent = item.zh_digest || '';

      if (modalBadges) {
        var allBadges = (item._archivedVault ? [{ label: '历史收藏', tone: 'neutral' }] : [])
          .concat(item.is_bigtech ? [{ label: '大厂出品', tone: 'bigtech' }] : [])
          .concat(item.badges || []);
        modalBadges.innerHTML = allBadges.map(function (b) {
          return '<span class="ir-badge ir-badge--' + escapeHtml(b.tone || 'neutral') + '">' + escapeHtml(b.label) + '</span>';
        }).join('');
      }

      if (modalStory && modalStoryBody) {
        if (item.maker_story || item.maker_story_zh) {
          var storyPair = getDisplayPair(item.maker_story_zh, item.maker_story, state.langMode);
          modalStory.hidden = false;
          modalStoryBody.innerHTML =
            '<p class="ir-modal__story-primary">' + escapeHtml(storyPair.primary) + '</p>' +
            (storyPair.secondary ? '<p class="ir-modal__story-en">' + escapeHtml(storyPair.secondary) + '</p>' : '');
        } else {
          modalStory.hidden = true;
          modalStoryBody.innerHTML = '';
        }
      }

      if (modalMetrics) {
        var ghStars = safeNumber(item.github_stars, 0);
        var hnPoints = safeNumber(item.hn_points, 0);
        var hnComments = safeNumber(item.hn_comments, 0);
        var phRank = safeNumber(item.ph_rank, 0);
        var metricCards = [
          {
            label: '社区热度',
            value: ghStars >= 40
              ? formatCompactNumber(ghStars) + '★'
              : (hnPoints > 0 ? hnPoints + ' 赞' : (phRank > 0 ? 'PH #' + phRank : '—'))
          },
          {
            label: hnPoints > 0 ? '评论 / 热度比' : '日均增星',
            value: hnPoints > 0
              ? hnComments + ' 评（' + Math.round(safeNumber(item.debate_ratio, 0) * 100) + '%）'
              : (safeNumber(item.stars_per_day, 0) > 0 ? '+' + safeNumber(item.stars_per_day, 0) + '/天' : '新品上线')
          },
          {
            label: '技术 / 形态',
            value: item.language || (item.is_open_source ? '开源项目' : '独立 Web / App')
          },
          {
            label: '是否含 AI',
            value: item.is_ai ? 'AI 相关' : '非 AI 项目'
          }
        ];
        modalMetrics.innerHTML = metricCards.map(function (m) {
          return '<div><span>' + escapeHtml(m.label) + '</span><strong>' + escapeHtml(m.value) + '</strong></div>';
        }).join('');
      }

      if (modalLinks) {
        var links = [];
        var mainUrl = safeUrl(item.url);
        var hnHref = safeUrl(item.hn_url);
        var ghHref = safeUrl(item.github_url);
        if (mainUrl) {
          links.push('<a class="button button--primary" href="' + escapeHtml(mainUrl) + '" target="_blank" rel="noopener noreferrer">访问产品 <span class="material-symbols-rounded" aria-hidden="true">north_east</span></a>');
        }
        if (hnHref) {
          links.push('<a class="button button--ghost" href="' + escapeHtml(hnHref) + '" target="_blank" rel="noopener noreferrer">看 HN 讨论 (' + safeNumber(item.hn_comments, 0) + ')</a>');
        }
        if (ghHref && ghHref !== mainUrl) {
          links.push('<a class="button button--ghost" href="' + escapeHtml(ghHref) + '" target="_blank" rel="noopener noreferrer">GitHub 源码</a>');
        }
        modalLinks.innerHTML = links.join('');
      }

      syncModalSaveState(item);
      modalEl.scrollTop = 0;
      if (typeof modalEl.showModal === 'function' && !modalEl.open) {
        modalEl.showModal();
      }
    }

    function openRandomPick() {
      var pool = getCurrentVisibleItems();
      if (!pool.length) {
        pool = allItems.filter(function (x) { return !x.is_bigtech; });
      }
      var picked = pickRandomIndie(pool, state.activeModalId);
      if (picked) openModal(picked, state.lastModalTriggerId || null);
    }

    function flashButton(btn, label) {
      if (!btn) return;
      var span = btn.querySelector('span:last-of-type') || btn;
      var defaultLabel = btn.getAttribute('data-default-label');
      if (!defaultLabel) {
        defaultLabel = span.textContent;
        btn.setAttribute('data-default-label', defaultLabel);
      }
      if (flashTimers && flashTimers.has(btn)) {
        window.clearTimeout(flashTimers.get(btn));
      }
      span.textContent = label;
      btn.classList.add('is-copied');
      var timerId = window.setTimeout(function () {
        span.textContent = defaultLabel;
        btn.classList.remove('is-copied');
        if (flashTimers) flashTimers.delete(btn);
      }, 1700);
      if (flashTimers) flashTimers.set(btn, timerId);
    }

    function openFromLocationHash() {
      if (!window.location) return;
      var hashId = decodeHashId(window.location.hash);
      if (!hashId) return;
      var matched = lookupItem(hashId);
      if (matched) openModal(matched, hashId);
    }

    function syncLangButtons() {
      rootEl.querySelectorAll('[data-ir-lang]').forEach(function (b) {
        var active = b.getAttribute('data-ir-lang') === state.langMode;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
    }

    rootEl.querySelectorAll('[data-ir-lang]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.langMode = btn.getAttribute('data-ir-lang') || 'bilingual';
        saveLangMode(state.langMode);
        syncLangButtons();
        renderSpotlights();
        renderFeed();
        if (modalEl && modalEl.open && state.activeModalId) {
          var activeItem = lookupItem(state.activeModalId);
          if (activeItem) openModal(activeItem);
        }
      });
    });

    rootEl.querySelectorAll('[data-ir-window]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.windowDays = safeNumber(btn.getAttribute('data-ir-window'), 30);
        rootEl.querySelectorAll('[data-ir-window]').forEach(function (b) {
          var active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        renderPulse();
        renderFeed();
      });
    });

    rootEl.querySelectorAll('[data-ir-sort]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.sortBy = btn.getAttribute('data-ir-sort') || 'score';
        rootEl.querySelectorAll('[data-ir-sort]').forEach(function (b) {
          var active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        renderPulse();
        renderFeed();
      });
    });

    rootEl.querySelectorAll('[data-ir-view]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.viewMode = btn.getAttribute('data-ir-view') || 'cards';
        rootEl.querySelectorAll('[data-ir-view]').forEach(function (b) {
          var active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        renderFeed();
      });
    });

    if (wildToggle) {
      wildToggle.addEventListener('click', function () {
        state.wildOnly = !state.wildOnly;
        state.vaultOnly = false;
        wildToggle.classList.toggle('is-active', state.wildOnly);
        wildToggle.setAttribute('aria-pressed', String(state.wildOnly));
        renderPulse();
        renderFeed();
      });
    }

    if (noAiToggle) {
      noAiToggle.addEventListener('click', function () {
        state.noAi = !state.noAi;
        state.vaultOnly = false;
        noAiToggle.classList.toggle('is-active', state.noAi);
        noAiToggle.setAttribute('aria-pressed', String(state.noAi));
        renderPulse();
        renderFeed();
      });
    }

    if (vaultToggle) {
      vaultToggle.addEventListener('click', function () {
        state.vaultOnly = !state.vaultOnly;
        renderPulse();
        renderFeed();
      });
    }

    if (vaultExitBtn) {
      vaultExitBtn.addEventListener('click', function () {
        state.vaultOnly = false;
        renderPulse();
        renderFeed();
      });
    }

    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.query = searchInput.value;
        if (searchClear) searchClear.hidden = !state.query;
        renderFeed();
      });
    }

    if (searchClear) {
      searchClear.addEventListener('click', function () {
        state.query = '';
        if (searchInput) {
          searchInput.value = '';
          searchInput.focus();
        }
        searchClear.hidden = true;
        renderFeed();
      });
    }

    if (randomBtn) randomBtn.addEventListener('click', openRandomPick);
    if (modalNextRandomBtn) modalNextRandomBtn.addEventListener('click', openRandomPick);

    if (copyBriefBtn) {
      copyBriefBtn.addEventListener('click', function () {
        var text = formatIndieBrief(snapshot, getCurrentVisibleItems());
        copyToClipboard(text).then(function () { flashButton(copyBriefBtn, '已复制'); }).catch(function () {});
      });
    }

    if (exportMdBtn) {
      exportMdBtn.addEventListener('click', function () {
        var md = exportVaultMarkdown(allItems, state.vault, snapshot.as_of);
        if (!md) {
          flashButton(exportMdBtn, '暂无收藏');
          return;
        }
        copyToClipboard(md).then(function () { flashButton(exportMdBtn, '已复制 Markdown'); }).catch(function () {});
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        state.category = 'all';
        state.noAi = false;
        state.wildOnly = true;
        state.vaultOnly = false;
        state.windowDays = 30;
        state.query = '';
        if (searchInput) searchInput.value = '';
        if (searchClear) searchClear.hidden = true;
        if (wildToggle) { wildToggle.classList.add('is-active'); wildToggle.setAttribute('aria-pressed', 'true'); }
        if (noAiToggle) { noAiToggle.classList.remove('is-active'); noAiToggle.setAttribute('aria-pressed', 'false'); }
        rootEl.querySelectorAll('[data-ir-window]').forEach(function (b) {
          var active = b.getAttribute('data-ir-window') === '30';
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        renderPulse();
        renderFeed();
      });
    }

    rootEl.addEventListener('click', function (event) {
      var saveTrigger = event.target.closest('[data-ir-save]');
      if (saveTrigger) {
        event.stopPropagation();
        toggleSaveItem(saveTrigger.getAttribute('data-ir-save'));
        return;
      }

      var catTrigger = event.target.closest('[data-ir-cat], [data-ir-cat-jump]');
      if (catTrigger) {
        var nextCat = catTrigger.getAttribute('data-ir-cat') || catTrigger.getAttribute('data-ir-cat-jump');
        state.category = state.category === nextCat && nextCat !== 'all' ? 'all' : nextCat;
        state.vaultOnly = false;
        renderPulse();
        renderFeed();
        return;
      }

      if (event.target.closest('[data-ir-pulse-noai]')) {
        if (noAiToggle) noAiToggle.click();
        return;
      }

      if (event.target.closest('[data-ir-pulse-debate]')) {
        state.vaultOnly = false;
        var debateBtn = rootEl.querySelector('[data-ir-sort="debate"]');
        if (debateBtn) debateBtn.click();
        return;
      }

      var openTrigger = event.target.closest('[data-ir-open]');
      if (openTrigger && !event.target.closest('a')) {
        var targetId = openTrigger.getAttribute('data-ir-open');
        var targetItem = lookupItem(targetId);
        if (targetItem) openModal(targetItem, targetId);
      }
    });

    rootEl.addEventListener('keydown', function (event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      var openTrigger = event.target.closest('[data-ir-open]');
      if (openTrigger && openTrigger.tagName !== 'BUTTON' && openTrigger.tagName !== 'A') {
        event.preventDefault();
        var targetId = openTrigger.getAttribute('data-ir-open');
        var targetItem = lookupItem(targetId);
        if (targetItem) openModal(targetItem, targetId);
      }
    });

    if (modalEl) {
      if (modalCloseBtn) modalCloseBtn.addEventListener('click', function () { modalEl.close(); });
      modalEl.addEventListener('click', function (event) {
        if (event.target === modalEl) modalEl.close();
      });
      modalEl.addEventListener('close', function () {
        var restoreId = state.lastModalTriggerId;
        state.activeModalId = null;
        state.lastModalTriggerId = null;
        if (restoreId) {
          var candidates = rootEl.querySelectorAll('[data-ir-open]');
          for (var i = 0; i < candidates.length; i += 1) {
            if (candidates[i].getAttribute('data-ir-open') === restoreId && typeof candidates[i].focus === 'function') {
              candidates[i].focus();
              break;
            }
          }
        }
      });
      if (modalSaveBtn) {
        modalSaveBtn.addEventListener('click', function () {
          if (state.activeModalId) toggleSaveItem(state.activeModalId);
        });
      }
      if (modalNoteInput) {
        modalNoteInput.addEventListener('input', function () {
          if (!state.activeModalId) return;
          updateVaultNote(state.activeModalId, { note: modalNoteInput.value });
        });
      }
      if (modalNoteTags) {
        modalNoteTags.addEventListener('click', function (event) {
          var tagBtn = event.target.closest('[data-note-tag]');
          if (!tagBtn || !state.activeModalId) return;
          var chosen = tagBtn.getAttribute('data-note-tag');
          var current = hasOwn(state.vault, state.activeModalId) ? state.vault[state.activeModalId] : {};
          updateVaultNote(state.activeModalId, { tag: current.tag === chosen ? '' : chosen });
        });
      }
    }

    if (typeof window.addEventListener === 'function') {
      window.addEventListener('hashchange', openFromLocationHash);
    }

    syncLangButtons();
    renderPulse();
    renderSpotlights();
    renderFeed();
    openFromLocationHash();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initBrowser);
    } else {
      initBrowser();
    }
  }

  return {
    CATEGORY_META: DEFAULT_CATEGORY_META,
    computeDebateHeat: computeDebateHeat,
    decodeHashId: decodeHashId,
    isTaglineDuplicateOfStory: isTaglineDuplicateOfStory,
    resolveVaultItems: resolveVaultItems,
    getDisplayPair: getDisplayPair,
    filterItems: filterItems,
    sortItems: sortItems,
    pickRandomIndie: pickRandomIndie,
    formatIndieBrief: formatIndieBrief,
    exportVaultMarkdown: exportVaultMarkdown,
    computeWindowStats: computeWindowStats
  };
});
