(function () {
  'use strict';

  var STORAGE_WATCHED = 'rr_watched_v1';
  var STORAGE_SEEN = 'rr_seen_versions_v1';
  var STORAGE_LANG = 'rr_lang_v1';
  var STORAGE_VIEW = 'rr_view_v1';
  var DAY_MS = 24 * 60 * 60 * 1000;

  var KIND_META = {
    breaking: { label: '破坏性', title: '破坏性变更与弃用', icon: 'warning', tone: 'breaking' },
    feat: { label: '新特性', title: '新特性与改进', icon: 'auto_awesome', tone: 'feat' },
    perf: { label: '性能', title: '性能优化', icon: 'bolt', tone: 'perf' },
    fix: { label: '修复', title: '修复与安全', icon: 'build', tone: 'fix' },
    other: { label: '变更', title: '其他变更', icon: 'notes', tone: 'other' }
  };

  var BUMP_META = {
    major: { label: 'MAJOR', weight: 4 },
    minor: { label: 'MINOR', weight: 3 },
    patch: { label: 'PATCH', weight: 2 },
    other: { label: 'RELEASE', weight: 1 }
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeUrl(raw) {
    var s = String(raw || '').trim();
    if (!s) return '#';
    try {
      var parsed = new URL(s);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '#';
      return parsed.href;
    } catch {
      return '#';
    }
  }

  function safeHref(raw) {
    return escapeHtml(sanitizeUrl(raw));
  }

  function formatInlineCode(text) {
    var escaped = escapeHtml(text);
    return escaped.replace(/`([^`]+)`/g, '<code class="rr-inline-code">$1</code>');
  }

  function formatCompactStars(num) {
    var n = Number(num);
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n >= 999950) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(Math.round(n));
  }

  function formatRelativeReleaseTime(isoStr, nowMs) {
    if (!isoStr) return '未知时间';
    var ts = Date.parse(isoStr);
    if (!Number.isFinite(ts)) return '未知时间';
    var ref = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
    var diffMs = Math.max(0, ref - ts);
    var hours = Math.floor(diffMs / (60 * 60 * 1000));
    var days = Math.floor(diffMs / DAY_MS);
    if (hours < 1) return '刚刚发布';
    if (hours < 24) return hours + ' 小时前';
    if (days === 1) return '昨天';
    if (days < 7) return days + ' 天前';
    if (days < 30) return Math.floor(days / 7) + ' 周前';
    if (days < 365) return Math.floor(days / 30) + ' 个月前';
    return Math.floor(days / 365) + ' 年前';
  }

  function formatShortDate(isoStr) {
    if (!isoStr) return '';
    return String(isoStr).slice(0, 10);
  }

  function getAgeDays(isoStr, nowMs) {
    if (!isoStr) return Infinity;
    var ts = Date.parse(isoStr);
    if (!Number.isFinite(ts)) return Infinity;
    var ref = typeof nowMs === 'number' && Number.isFinite(nowMs) ? nowMs : Date.now();
    return Math.max(0, (ref - ts) / DAY_MS);
  }

  function isToolUnread(tool, seenMap) {
    if (!tool || !tool.id || !tool.latest_version) return false;
    if (!seenMap || typeof seenMap !== 'object') return true;
    return seenMap[tool.id] !== tool.latest_version;
  }

  function getSourceFallbackLabel(tool) {
    return tool && tool.source_type === 'xcode_releases' ? 'Apple Official' : 'Official Release';
  }

  function getHighlightDisplay(h, lang) {
    var en = String((h && h.text) || '').trim();
    var zh = String((h && h.text_zh) || '').trim();
    var hasDistinctZh = Boolean(zh && zh !== en);

    if (lang === 'en') {
      return { primary: en || zh, secondary: '' };
    }
    if (lang === 'zh') {
      return { primary: zh || en, secondary: '' };
    }
    if (hasDistinctZh) {
      return { primary: zh, secondary: en };
    }
    return { primary: en || zh, secondary: '' };
  }

  function buildSearchHaystack(tool) {
    var parts = [
      tool.name,
      tool.id,
      tool.repo,
      tool.category_name,
      tool.summary,
      tool.display_version,
      tool.latest_version,
      tool.latest_prerelease,
      tool.upgrade_cmd,
      Array.isArray(tool.tags) ? tool.tags.join(' ') : ''
    ];
    if (Array.isArray(tool.highlights)) {
      for (var i = 0; i < tool.highlights.length; i += 1) {
        parts.push(tool.highlights[i].text || '');
        parts.push(tool.highlights[i].text_zh || '');
      }
    }
    return parts.filter(Boolean).join(' ').toLowerCase();
  }

  function filterAndSortTools(tools, state, options) {
    var list = Array.isArray(tools) ? tools : [];
    var nowMs = options && typeof options.nowMs === 'number' ? options.nowMs : Date.now();
    var watchedSet = options && options.watchedSet ? options.watchedSet : new Set();
    var seenMap = options && options.seenMap ? options.seenMap : {};
    var query = String((state && state.query) || '').trim().toLowerCase();
    var windowDays = state && state.window !== 'all' ? Number(state.window) : null;

    var filtered = list.filter(function (tool) {
      if (state.watchOnly && !watchedSet.has(tool.id)) return false;
      if (state.category && state.category !== 'all' && tool.category !== state.category) return false;
      if (windowDays && Number.isFinite(windowDays)) {
        if (getAgeDays(tool.published_at, nowMs) > windowDays) return false;
      }
      if (state.onlyUnread && !isToolUnread(tool, seenMap)) return false;
      if (state.onlyBreaking && !tool.has_breaking) return false;
      if (state.onlyMajorMinor && tool.bump_type !== 'major' && tool.bump_type !== 'minor' && !tool.has_breaking) {
        return false;
      }
      if (state.onlyPrerelease && !tool.latest_prerelease) return false;
      if (query) {
        var haystack = buildSearchHaystack(tool);
        var terms = query.split(/\s+/).filter(Boolean);
        for (var i = 0; i < terms.length; i += 1) {
          if (haystack.indexOf(terms[i]) === -1) return false;
        }
      }
      return true;
    });

    var sortKey = (state && state.sort) || 'recent';
    return filtered.slice().sort(function (a, b) {
      if (sortKey === 'bump') {
        var breakDiff = (b.has_breaking ? 1 : 0) - (a.has_breaking ? 1 : 0);
        if (breakDiff !== 0) return breakDiff;
        var wA = (BUMP_META[a.bump_type] && BUMP_META[a.bump_type].weight) || 0;
        var wB = (BUMP_META[b.bump_type] && BUMP_META[b.bump_type].weight) || 0;
        if (wB !== wA) return wB - wA;
      } else if (sortKey === 'stars') {
        var sDiff = (b.stars || 0) - (a.stars || 0);
        if (sDiff !== 0) return sDiff;
      }
      var tsA = a.published_at ? Date.parse(a.published_at) : 0;
      var tsB = b.published_at ? Date.parse(b.published_at) : 0;
      if (tsB !== tsA) return tsB - tsA;
      return (b.stars || 0) - (a.stars || 0);
    });
  }

  function buildMarkdownBrief(tools, meta) {
    var list = Array.isArray(tools) ? tools : [];
    var asOf = (meta && meta.as_of) || '';
    var windowLabel = meta && meta.window && meta.window !== 'all' ? '近 ' + meta.window + ' 天' : '全量追踪';
    var lines = ['# 核心工具链 Release Radar 速报（' + asOf + ' · ' + windowLabel + '）', ''];
    if (list.length === 0) {
      lines.push('当前筛选范围内暂无版本更新。');
      return lines.join('\n');
    }
    for (var i = 0; i < list.length; i += 1) {
      var t = list[i];
      var dateStr = formatShortDate(t.published_at) || '未知日期';
      var flags = [];
      if (t.has_breaking) flags.push('⚠️ Breaking');
      if (t.bump_type === 'major' || t.bump_type === 'minor') flags.push(t.bump_type.toUpperCase());
      var flagSuffix = flags.length ? ' [' + flags.join(' / ') + ']' : '';
      lines.push('- **' + t.name + '** `' + (t.display_version || t.latest_version) + '`' + flagSuffix + ' (' + dateStr + ') — ' + sanitizeUrl(t.release_url));
      var topH = Array.isArray(t.highlights) && t.highlights[0];
      if (topH) {
        lines.push('  - ' + (topH.text_zh || topH.text));
      }
      if (t.upgrade_cmd) {
        lines.push('  - 升级：`' + t.upgrade_cmd + '`');
      }
    }
    return lines.join('\n');
  }

  function groupToolsByFreshness(tools, nowMs) {
    var buckets = [
      { key: '7d', title: '近 7 天新发版', badge: 'HOT', items: [] },
      { key: '30d', title: '近 30 天更新', badge: 'RECENT', items: [] },
      { key: 'older', title: '更早稳定版', badge: 'STABLE', items: [] }
    ];
    for (var i = 0; i < tools.length; i += 1) {
      var age = getAgeDays(tools[i].published_at, nowMs);
      if (age <= 7) buckets[0].items.push(tools[i]);
      else if (age <= 30) buckets[1].items.push(tools[i]);
      else buckets[2].items.push(tools[i]);
    }
    return buckets.filter(function (b) {
      return b.items.length > 0;
    });
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      escapeHtml: escapeHtml,
      sanitizeUrl: sanitizeUrl,
      safeHref: safeHref,
      formatInlineCode: formatInlineCode,
      formatCompactStars: formatCompactStars,
      formatRelativeReleaseTime: formatRelativeReleaseTime,
      isToolUnread: isToolUnread,
      getHighlightDisplay: getHighlightDisplay,
      filterAndSortTools: filterAndSortTools,
      buildMarkdownBrief: buildMarkdownBrief,
      groupToolsByFreshness: groupToolsByFreshness
    };
  }

  if (typeof document === 'undefined') return;

  function loadJsonStorage(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      var parsed = JSON.parse(raw);
      return parsed == null ? fallback : parsed;
    } catch {
      return fallback;
    }
  }

  function saveJsonStorage(key, value) {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors
    }
  }

  function initReleaseRadar() {
    var root = document.querySelector('[data-release-radar]');
    var dataEl = document.getElementById('rr-data');
    if (!root || !dataEl) return;

    var snapshot = null;
    try {
      snapshot = JSON.parse(dataEl.textContent || '{}');
    } catch {
      return;
    }
    var allTools = Array.isArray(snapshot.tools) ? snapshot.tools : [];
    var categories = Array.isArray(snapshot.categories) ? snapshot.categories : [];
    var trendingRepos = Array.isArray(snapshot.trending_repos) ? snapshot.trending_repos : [];
    var toolById = new Map(allTools.map(function (t) { return [t.id, t]; }));

    var FLAGSHIP_FAMILIES = [
      { key: 'claude', title: 'Claude Code', vendor: 'Anthropic', appId: 'claude-desktop', cliId: 'claude-code', tone: 'claude', icon: 'auto_awesome' },
      { key: 'codex', title: 'Codex', vendor: 'OpenAI', appId: 'codex-app', cliId: 'codex-cli', tone: 'codex', icon: 'terminal' },
      { key: 'antigravity', title: 'Antigravity', vendor: 'Google', appId: 'antigravity-app', cliId: 'antigravity-cli', tone: 'antigravity', icon: 'rocket_launch' },
      { key: 'gemini', title: 'Gemini CLI', vendor: 'Google', appId: null, cliId: 'gemini-cli', tone: 'gemini', icon: 'bolt' },
      { key: 'opencode', title: 'OpenCode', vendor: 'Open Source', appId: null, cliId: 'opencode', tone: 'opencode', icon: 'code' },
      { key: 'cline', title: 'Cline', vendor: 'VS Code Agent', appId: null, cliId: 'cline', tone: 'cline', icon: 'smart_toy' }
    ];
    var FLAGSHIP_ID_SET = new Set();
    FLAGSHIP_FAMILIES.forEach(function (f) {
      if (f.appId) FLAGSHIP_ID_SET.add(f.appId);
      if (f.cliId) FLAGSHIP_ID_SET.add(f.cliId);
    });
    var ecoTools = allTools.filter(function (t) { return !FLAGSHIP_ID_SET.has(t.id); });

    var watchedArr = loadJsonStorage(STORAGE_WATCHED, []);
    var watchedSet = new Set(Array.isArray(watchedArr) ? watchedArr : []);
    var seenMap = loadJsonStorage(STORAGE_SEEN, {});
    if (!seenMap || typeof seenMap !== 'object' || Array.isArray(seenMap)) seenMap = {};

    var savedLang = loadJsonStorage(STORAGE_LANG, 'zh');
    if (savedLang !== 'zh' && savedLang !== 'bilingual') savedLang = 'zh';
    var savedView = 'cards';

    var state = {
      activeFlagship: 'claude',
      category: 'all',
      window: 'all',
      sort: 'recent',
      view: savedView,
      lang: savedLang,
      query: '',
      watchOnly: false,
      onlyUnread: false,
      onlyBreaking: false,
      onlyMajorMinor: false,
      onlyPrerelease: false
    };

    var flagshipEl = root.querySelector('[data-rr-flagship]');
    var pulseEl = root.querySelector('[data-rr-pulse]');
    var catsEl = root.querySelector('[data-rr-cats]');
    var feedEl = root.querySelector('[data-rr-feed]');
    var emptyEl = root.querySelector('[data-rr-empty]');
    var statusEl = root.querySelector('[data-rr-status]');
    var modeBannerEl = root.querySelector('[data-rr-mode-banner]');
    var trendingSectionEl = root.querySelector('[data-rr-trending-section]');
    var trendingEl = root.querySelector('[data-rr-trending]');
    var searchInput = root.querySelector('[data-rr-search]');
    var searchClearBtn = root.querySelector('[data-rr-search-clear]');
    var watchToggleBtn = root.querySelector('[data-rr-watch-toggle]');
    var watchCountEl = root.querySelector('[data-rr-watch-count]');
    var markAllReadBtn = root.querySelector('[data-rr-mark-all-read]');
    var unreadCountEl = root.querySelector('[data-rr-unread-count]');
    var toastEl = root.querySelector('[data-rr-toast]');

    var modal = root.querySelector('[data-rr-modal]');
    var modalMeta = modal && modal.querySelector('[data-modal-meta]');
    var modalTitle = modal && modal.querySelector('[data-modal-title]');
    var modalVersion = modal && modal.querySelector('[data-modal-version]');
    var modalSummary = modal && modal.querySelector('[data-modal-summary]');
    var modalStats = modal && modal.querySelector('[data-modal-stats]');
    var modalPre = modal && modal.querySelector('[data-modal-prerelease]');
    var modalUpgrade = modal && modal.querySelector('[data-modal-upgrade]');
    var modalUpgradeCmd = modal && modal.querySelector('[data-modal-upgrade-cmd]');
    var modalCopyCmdBtn = modal && modal.querySelector('[data-modal-copy-cmd]');
    var modalCopyLabel = modal && modal.querySelector('[data-modal-copy-label]');
    var modalHighlights = modal && modal.querySelector('[data-modal-highlights]');
    var modalHistoryWrap = modal && modal.querySelector('[data-modal-history-wrap]');
    var modalHistory = modal && modal.querySelector('[data-modal-history]');
    var modalRawWrap = modal && modal.querySelector('[data-modal-raw-wrap]');
    var modalRaw = modal && modal.querySelector('[data-modal-raw]');
    var modalLinks = modal && modal.querySelector('[data-modal-links]');
    var modalWatchBtn = modal && modal.querySelector('[data-modal-watch]');
    var modalCloseBtn = modal && modal.querySelector('[data-modal-close]');
    var modalToastEl = modal && modal.querySelector('[data-rr-modal-toast]');

    var activeModalToolId = null;
    var needsPostCloseRender = false;
    var toastTimer = null;
    var modalCopyTimer = null;

    function isModalOpen() {
      return Boolean(modal && (modal.open || modal.hasAttribute('open')));
    }

    function showToast(msg) {
      var targetEl = isModalOpen() && modalToastEl ? modalToastEl : toastEl;
      if (!targetEl) return;
      if (toastEl && targetEl !== toastEl) toastEl.hidden = true;
      if (modalToastEl && targetEl !== modalToastEl) modalToastEl.hidden = true;
      targetEl.textContent = msg;
      targetEl.hidden = false;
      if (toastTimer) window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(function () {
        targetEl.hidden = true;
      }, 2400);
    }

    function flashModalCopyButton() {
      if (!modalCopyLabel) return;
      modalCopyLabel.textContent = '已复制';
      if (modalCopyTimer) window.clearTimeout(modalCopyTimer);
      modalCopyTimer = window.setTimeout(function () {
        modalCopyLabel.textContent = '复制';
      }, 1600);
    }

    function copyText(text, successMsg, onSuccess) {
      if (!text) return;
      var handleOk = function () {
        showToast(successMsg || '已复制到剪贴板');
        if (typeof onSuccess === 'function') onSuccess();
      };
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(handleOk).catch(function () {
          fallbackCopy(text, successMsg, onSuccess);
        });
      } else {
        fallbackCopy(text, successMsg, onSuccess);
      }
    }

    function fallbackCopy(text, successMsg, onSuccess) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        showToast(successMsg || '已复制到剪贴板');
        if (typeof onSuccess === 'function') onSuccess();
      } catch {
        showToast('复制失败，请手动复制');
      }
    }

    function syncHeaderCounts() {
      if (watchCountEl) watchCountEl.textContent = String(watchedSet.size);
      var unreadCount = allTools.filter(function (t) { return isToolUnread(t, seenMap); }).length;
      if (unreadCountEl) {
        unreadCountEl.textContent = String(unreadCount);
        unreadCountEl.hidden = unreadCount === 0;
      }
      if (markAllReadBtn) {
        markAllReadBtn.disabled = unreadCount === 0;
      }
    }

    function syncControlActiveStates() {
      Array.from(root.querySelectorAll('[data-rr-lang]')).forEach(function (btn) {
        var active = btn.getAttribute('data-rr-lang') === state.lang;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      Array.from(root.querySelectorAll('[data-rr-window]')).forEach(function (btn) {
        var active = btn.getAttribute('data-rr-window') === state.window;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      Array.from(root.querySelectorAll('[data-rr-sort]')).forEach(function (btn) {
        var active = btn.getAttribute('data-rr-sort') === state.sort;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      Array.from(root.querySelectorAll('[data-rr-view]')).forEach(function (btn) {
        var active = btn.getAttribute('data-rr-view') === state.view;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });

      if (watchToggleBtn) {
        watchToggleBtn.classList.toggle('is-active', state.watchOnly);
        watchToggleBtn.setAttribute('aria-pressed', String(state.watchOnly));
      }
      var togglePairs = [
        ['[data-rr-only-unread]', state.onlyUnread],
        ['[data-rr-only-breaking]', state.onlyBreaking],
        ['[data-rr-only-major-minor]', state.onlyMajorMinor],
        ['[data-rr-only-prerelease]', state.onlyPrerelease]
      ];
      togglePairs.forEach(function (pair) {
        var el = root.querySelector(pair[0]);
        if (el) {
          el.classList.toggle('is-active', pair[1]);
          el.setAttribute('aria-pressed', String(pair[1]));
        }
      });
    }

    function renderPulse() {
      if (!pulseEl) return;
      var nowMs = Date.now();
      var summary = snapshot.summary || {};
      var total = allTools.length || summary.total_tools || 0;
      var r7 = allTools.filter(function (t) { return getAgeDays(t.published_at, nowMs) <= 7; }).length;
      var r30 = allTools.filter(function (t) { return getAgeDays(t.published_at, nowMs) <= 30; }).length;
      var pct30 = total > 0 ? Math.round((r30 * 100) / total) : 0;
      var breakingCount = allTools.filter(function (t) { return t.has_breaking; }).length;
      var majorMinorCount = allTools.filter(function (t) { return t.bump_type === 'major' || t.bump_type === 'minor'; }).length;
      var latestTool = toolById.get(summary.latest_tool_id) || allTools[0] || null;
      var isWin7 = state.window === '7';
      var isWin30 = state.window === '30';
      var isMajorOrBreaking = Boolean(state.onlyMajorMinor || state.onlyBreaking);

      var latestSub = latestTool
        ? escapeHtml(latestTool.name) + ' ' + escapeHtml(latestTool.display_version) + ' · ' + escapeHtml(formatRelativeReleaseTime(latestTool.published_at, nowMs))
        : '点击筛选近 7 天新发版';

      pulseEl.innerHTML =
        '<button type="button" class="rr-pulse-card rr-pulse-card--hot' + (isWin7 ? ' is-selected' : '') + '" data-pulse-action="window7" aria-pressed="' + String(isWin7) + '">' +
          '<div class="rr-pulse-card__label"><span class="rr-pulse-dot" aria-hidden="true"></span><span>近 7 天新发版</span></div>' +
          '<div class="rr-pulse-card__val"><strong>' + r7 + '</strong><span>个工具</span></div>' +
          '<div class="rr-pulse-card__sub">' + latestSub + '</div>' +
        '</button>' +

        '<button type="button" class="rr-pulse-card rr-pulse-card--month' + (isWin30 ? ' is-selected' : '') + '" data-pulse-action="window30" aria-pressed="' + String(isWin30) + '">' +
          '<div class="rr-pulse-card__label"><span class="material-symbols-rounded" aria-hidden="true">bolt</span><span>近 30 天发版覆盖</span></div>' +
          '<div class="rr-pulse-card__val"><strong>' + r30 + '</strong><span>/ ' + total + '</span></div>' +
          '<div class="rr-pulse-card__meter" aria-hidden="true"><span style="width:' + pct30 + '%"></span></div>' +
          '<div class="rr-pulse-card__sub">月活跃率 ' + pct30 + '% · 点击看本月更新</div>' +
        '</button>' +

        '<button type="button" class="rr-pulse-card rr-pulse-card--breaking' + (isMajorOrBreaking ? ' is-selected' : '') + '" data-pulse-action="breaking" aria-pressed="' + String(isMajorOrBreaking) + '">' +
          '<div class="rr-pulse-card__label"><span class="material-symbols-rounded" aria-hidden="true">warning</span><span>大版本 &amp; 破坏性</span></div>' +
          '<div class="rr-pulse-card__val"><strong>' + majorMinorCount + '</strong><span>大/中版本 · ' + breakingCount + ' 含 Breaking</span></div>' +
          '<div class="rr-pulse-card__sub">快速聚焦需要升级评估的关键发版</div>' +
        '</button>' +

        '<button type="button" class="rr-pulse-card rr-pulse-card--latest" data-pulse-action="latest"' + (latestTool ? ' data-tool-id="' + escapeHtml(latestTool.id) + '"' : '') + '>' +
          '<div class="rr-pulse-card__label"><span class="material-symbols-rounded" aria-hidden="true">new_releases</span><span>最近一次发版</span></div>' +
          '<div class="rr-pulse-card__val rr-pulse-card__val--text"><strong>' + escapeHtml(latestTool ? latestTool.name : '—') + '</strong><span>' + escapeHtml(latestTool ? latestTool.display_version : '') + '</span></div>' +
          '<div class="rr-pulse-card__sub">' + (latestTool ? escapeHtml(formatShortDate(latestTool.published_at)) + ' · 点击查看完整更新亮点' : '暂无记录') + '</div>' +
        '</button>';
    }

    function renderCategories() {
      if (!catsEl) return;
      var counts = {};
      ecoTools.forEach(function (t) {
        counts[t.category] = (counts[t.category] || 0) + 1;
      });
      var html =
        '<button type="button" class="rr-cat-chip' + (state.category === 'all' ? ' is-active' : '') + '" data-rr-cat="all" aria-pressed="' + String(state.category === 'all') + '">' +
          '<span>全部热门应用</span><em>' + ecoTools.length + '</em>' +
        '</button>';

      categories.forEach(function (cat) {
        var count = counts[cat.id] || 0;
        if (count === 0) return;
        var active = state.category === cat.id;
        html +=
          '<button type="button" class="rr-cat-chip' + (active ? ' is-active' : '') + '" data-rr-cat="' + escapeHtml(cat.id) + '" data-tone="' + escapeHtml(cat.tone || cat.id) + '" aria-pressed="' + String(active) + '">' +
            '<span class="rr-cat-dot" aria-hidden="true"></span>' +
            '<span>' + escapeHtml(cat.name) + '</span>' +
            '<em>' + count + '</em>' +
          '</button>';
      });
      catsEl.innerHTML = html;
    }

    function renderBumpBadge(tool) {
      var parts = [];
      if (tool.has_breaking) {
        parts.push('<span class="rr-badge rr-badge--breaking">BREAKING</span>');
      }
      var meta = BUMP_META[tool.bump_type] || BUMP_META.other;
      parts.push('<span class="rr-badge rr-badge--' + escapeHtml(tool.bump_type || 'other') + '">' + escapeHtml(meta.label) + '</span>');
      return parts.join('');
    }

    function renderHighlightItem(h) {
      var kindMeta = KIND_META[h.kind] || KIND_META.other;
      var disp = getHighlightDisplay(h, state.lang);
      return (
        '<li class="rr-hl-item">' +
          '<span class="rr-hl-tag rr-hl-tag--' + escapeHtml(kindMeta.tone) + '">' + escapeHtml(kindMeta.label) + '</span>' +
          '<div class="rr-hl-text">' +
            '<p class="rr-hl-primary">' + formatInlineCode(disp.primary) + '</p>' +
            (disp.secondary ? '<p class="rr-hl-secondary">' + formatInlineCode(disp.secondary) + '</p>' : '') +
          '</div>' +
        '</li>'
      );
    }

    function renderCard(tool, nowMs) {
      var relTime = formatRelativeReleaseTime(tool.published_at, nowMs);
      var dateStr = formatShortDate(tool.published_at);
      var starStr = formatCompactStars(tool.stars);
      var highlights = Array.isArray(tool.highlights) ? tool.highlights.slice(0, 3) : [];
      var extraCount = Math.max(0, (tool.highlights ? tool.highlights.length : 0) - highlights.length);

      return (
        '<article id="' + escapeHtml(tool.id) + '" class="rr-card" data-tone="' + escapeHtml(tool.category) + '" data-rr-card="' + escapeHtml(tool.id) + '">' +
          '<div class="rr-card__head">' +
            '<div class="rr-card__identity">' +
              '<div class="rr-card__title-row">' +
                '<button type="button" class="rr-card__title" data-open-tool="' + escapeHtml(tool.id) + '">' + escapeHtml(tool.name) + '</button>' +
                '<span class="rr-cat-pill" data-tone="' + escapeHtml(tool.category) + '">' + escapeHtml(tool.category_name) + '</span>' +
              '</div>' +
              '<div class="rr-card__submeta">' +
                (tool.repo
                  ? '<a class="rr-card__repo" href="' + safeHref(tool.repo_url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(tool.repo) + '</a>'
                  : '<span class="rr-card__repo">' + escapeHtml(getSourceFallbackLabel(tool)) + '</span>') +
                (starStr ? '<span class="rr-card__stars" title="GitHub Stars: ' + escapeHtml(tool.stars) + '"><span class="material-symbols-rounded" aria-hidden="true">star</span>' + escapeHtml(starStr) + '</span>' : '') +
                '<time class="rr-card__time" datetime="' + escapeHtml(tool.published_at || '') + '" title="发布于 ' + escapeHtml(dateStr) + '">' + escapeHtml(relTime) + (dateStr ? ' · ' + escapeHtml(dateStr) : '') + '</time>' +
              '</div>' +
            '</div>' +
            '<div class="rr-card__version-col">' +
              '<a class="rr-version-pill" href="' + safeHref(tool.release_url) + '" target="_blank" rel="noopener noreferrer" title="查看 ' + escapeHtml(tool.latest_version) + ' 发布页">' +
                escapeHtml(tool.display_version || tool.latest_version || '—') +
              '</a>' +
              '<div class="rr-card__badges">' + renderBumpBadge(tool) + '</div>' +
            '</div>' +
          '</div>' +

          '<p class="rr-card__summary">' + escapeHtml(tool.summary) + '</p>' +

          '<ul class="rr-hl-list">' +
            (highlights.length > 0
              ? highlights.map(renderHighlightItem).join('')
              : '<li class="rr-hl-empty">该版本未提供结构化日志，可点击右下方直达官方 Release Notes。</li>') +
          '</ul>' +

          '<div class="rr-card__foot">' +
            '<div class="rr-card__foot-left">' +
              (tool.upgrade_cmd
                ? '<button type="button" class="rr-copy-cmd" data-copy-cmd="' + escapeHtml(tool.upgrade_cmd) + '" title="点击复制：' + escapeHtml(tool.upgrade_cmd) + '" aria-label="复制 ' + escapeHtml(tool.name) + ' 升级命令">' +
                    '<span class="material-symbols-rounded" aria-hidden="true">terminal</span>' +
                    '<code>' + escapeHtml(tool.upgrade_cmd) + '</code>' +
                  '</button>'
                : '') +
            '</div>' +
            '<div class="rr-card__foot-right">' +
              '<button type="button" class="rr-card-btn" data-open-tool="' + escapeHtml(tool.id) + '">' +
                '<span>' + (extraCount > 0 ? '全部亮点 (+' + extraCount + ')' : '近 3 版详情') + '</span>' +
              '</button>' +
              '<a class="rr-card-btn rr-card-btn--link" href="' + safeHref(tool.release_url) + '" target="_blank" rel="noopener noreferrer" title="打开官方 Release Notes" aria-label="打开 ' + escapeHtml(tool.name) + ' 官方 Release Notes">' +
                '<span class="material-symbols-rounded" aria-hidden="true">open_in_new</span>' +
              '</a>' +
            '</div>' +
          '</div>' +
        '</article>'
      );
    }

    function renderTable(tools, nowMs) {
      var rows = tools.map(function (tool) {
        var unread = isToolUnread(tool, seenMap);
        var watched = watchedSet.has(tool.id);
        var firstH = Array.isArray(tool.highlights) && tool.highlights[0];
        var disp = firstH ? getHighlightDisplay(firstH, state.lang === 'bilingual' ? 'zh' : state.lang) : null;
        var kindMeta = firstH ? KIND_META[firstH.kind] || KIND_META.other : null;
        return (
          '<tr class="' + (unread ? 'is-unread' : '') + '" data-rr-row="' + escapeHtml(tool.id) + '">' +
            '<td class="rr-table__tool">' +
              '<div class="rr-table__tool-inner">' +
                (unread ? '<span class="rr-unread-dot" aria-label="未读"></span>' : '') +
                '<button type="button" class="rr-table__name" data-open-tool="' + escapeHtml(tool.id) + '">' + escapeHtml(tool.name) + '</button>' +
                '<span class="rr-cat-pill" data-tone="' + escapeHtml(tool.category) + '">' + escapeHtml(tool.category_name) + '</span>' +
              '</div>' +
              '<div class="rr-table__repo">' + escapeHtml(tool.repo || getSourceFallbackLabel(tool)) + '</div>' +
            '</td>' +
            '<td class="rr-table__ver">' +
              '<a class="rr-version-pill rr-version-pill--sm" href="' + safeHref(tool.release_url) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(tool.display_version || '—') + '</a>' +
              (tool.latest_prerelease ? '<div class="rr-table__pre">Pre: ' + escapeHtml(tool.latest_prerelease) + '</div>' : '') +
            '</td>' +
            '<td class="rr-table__bump">' + renderBumpBadge(tool) + '</td>' +
            '<td class="rr-table__date">' +
              '<strong>' + escapeHtml(formatRelativeReleaseTime(tool.published_at, nowMs)) + '</strong>' +
              '<span>' + escapeHtml(formatShortDate(tool.published_at)) + '</span>' +
            '</td>' +
            '<td class="rr-table__hl">' +
              (disp
                ? '<span class="rr-hl-tag rr-hl-tag--' + escapeHtml(kindMeta.tone) + '">' + escapeHtml(kindMeta.label) + '</span> ' + formatInlineCode(disp.primary)
                : '<span class="rr-muted">见官方 Release Notes</span>') +
            '</td>' +
            '<td class="rr-table__actions">' +
              (tool.upgrade_cmd
                ? '<button type="button" class="rr-card-btn" data-copy-cmd="' + escapeHtml(tool.upgrade_cmd) + '" title="复制升级命令：' + escapeHtml(tool.upgrade_cmd) + '" aria-label="复制 ' + escapeHtml(tool.name) + ' 升级命令">' +
                    '<span class="material-symbols-rounded" aria-hidden="true">content_copy</span>' +
                  '</button>'
                : '') +
              '<button type="button" class="rr-card-btn rr-card-btn--pin' + (watched ? ' is-active' : '') + '" data-toggle-watch="' + escapeHtml(tool.id) + '" aria-pressed="' + String(watched) + '" aria-label="' + (watched ? '取消关注 ' : '钉选关注 ') + escapeHtml(tool.name) + '" title="' + (watched ? '取消关注' : '钉选关注') + '">' +
                '<span class="material-symbols-rounded" aria-hidden="true">push_pin</span>' +
              '</button>' +
            '</td>' +
          '</tr>'
        );
      }).join('');

      return (
        '<div class="rr-table-wrap">' +
          '<table class="rr-table">' +
            '<thead><tr>' +
              '<th>工具链</th>' +
              '<th>最新稳定版</th>' +
              '<th>跃迁级别</th>' +
              '<th>发布时间</th>' +
              '<th>核心更新亮点</th>' +
              '<th>操作</th>' +
            '</tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
          '</table>' +
        '</div>'
      );
    }

    function renderModeBanner(filteredCount) {
      if (!modeBannerEl) return;
      var activeModes = [];
      if (state.watchOnly) activeModes.push('我的关注 (' + watchedSet.size + ')');
      if (state.window !== 'all') activeModes.push('近 ' + state.window + ' 天');
      if (state.category !== 'all') {
        var catObj = categories.find(function (c) { return c.id === state.category; });
        if (catObj) activeModes.push(catObj.name);
      }
      if (state.onlyUnread) activeModes.push('仅看未读');
      if (state.onlyBreaking) activeModes.push('含 Breaking');
      if (state.onlyMajorMinor) activeModes.push('仅大/中版本');
      if (state.onlyPrerelease) activeModes.push('有预发布');
      if (state.query) activeModes.push('搜索 "' + state.query + '"');

      if (activeModes.length === 0) {
        modeBannerEl.hidden = true;
        return;
      }
      modeBannerEl.hidden = false;
      modeBannerEl.innerHTML =
        '<span>当前筛选：' + escapeHtml(activeModes.join(' · ')) + '（命中 ' + filteredCount + ' 项）</span>' +
        '<button type="button" class="rr-banner-reset" data-rr-reset-inline>清除条件</button>';
    }

    function renderFlagship(nowMs) {
      if (!flagshipEl) return;

      var stripHtml = '<div class="rr-flag-strip" role="group" aria-label="主力 AI 编程 Agent 切换">' +
        FLAGSHIP_FAMILIES.map(function (fam) {
          var appTool = fam.appId ? toolById.get(fam.appId) : null;
          var cliTool = fam.cliId ? toolById.get(fam.cliId) : null;
          var isActive = fam.key === state.activeFlagship;
          var latestTs = Math.max(
            appTool && appTool.published_at ? Date.parse(appTool.published_at) || 0 : 0,
            cliTool && cliTool.published_at ? Date.parse(cliTool.published_at) || 0 : 0
          );
          var relStr = latestTs > 0 ? formatRelativeReleaseTime(new Date(latestTs).toISOString(), nowMs) : '—';
          var verHtml = appTool && cliTool
            ? '<span>App <b>' + escapeHtml(appTool.display_version || '—') + '</b></span>' +
              '<span>CLI <b>' + escapeHtml(cliTool.display_version || '—') + '</b></span>'
            : '<span><b>' + escapeHtml((cliTool && cliTool.display_version) || '—') + '</b></span>' +
              '<span class="rr-flag-tab__rel">' + escapeHtml(relStr) + '</span>';

          return '<button type="button" class="rr-flag-tab' + (isActive ? ' is-active' : '') + '" data-rr-flag-select="' + fam.key + '" aria-pressed="' + isActive + '">' +
            '<div class="rr-flag-tab__top">' +
              '<span class="rr-flag-card__icon material-symbols-rounded" aria-hidden="true">' + fam.icon + '</span>' +
              '<div><strong>' + escapeHtml(fam.title) + '</strong><small>' + escapeHtml(fam.vendor) + '</small></div>' +
              (appTool && cliTool ? '<span class="rr-flag-tab__rel rr-flag-tab__rel--top">' + escapeHtml(relStr) + '</span>' : '') +
            '</div>' +
            '<div class="rr-flag-tab__vers">' + verHtml + '</div>' +
          '</button>';
        }).join('') +
      '</div>';

      var activeFam = FLAGSHIP_FAMILIES.find(function (f) { return f.key === state.activeFlagship; }) || FLAGSHIP_FAMILIES[0];
      var appTool = activeFam.appId ? toolById.get(activeFam.appId) : null;
      var cliTool = activeFam.cliId ? toolById.get(activeFam.cliId) : null;

      function renderTrackPanel(label, iconName, tool) {
        if (!tool) {
          return '<div class="rr-flag-focus__track rr-flag-focus__track--empty"><strong>' + escapeHtml(label) + '</strong><p>暂无最新版本记录</p></div>';
        }
        var list = Array.isArray(tool.highlights) ? tool.highlights.slice(0, 4) : [];
        var listHtml = list.length
          ? '<ul class="rr-flag-focus__list">' + list.map(function (h) {
              var disp = getHighlightDisplay(h, state.lang);
              return '<li>' + formatInlineCode(disp.primary) + (disp.secondary ? '<span class="rr-flag-focus__en">' + formatInlineCode(disp.secondary) + '</span>' : '') + '</li>';
            }).join('') + '</ul>'
          : '<p class="rr-flag-focus__empty">暂无详细更新亮点，点击查看完整历史版本。</p>';

        var cmdHtml = tool.upgrade_cmd
          ? '<div class="rr-flag-cmd">' +
              '<button type="button" class="rr-copy-cmd" data-copy-cmd="' + escapeHtml(tool.upgrade_cmd) + '" title="点击复制升级命令">' +
                '<span class="material-symbols-rounded" aria-hidden="true">terminal</span>' +
                '<code>' + escapeHtml(tool.upgrade_cmd) + '</code>' +
                '<span class="rr-copy-cmd__tag">复制</span>' +
              '</button>' +
            '</div>'
          : '';

        return '<div class="rr-flag-focus__track">' +
          '<div class="rr-flag-focus__track-head">' +
            '<span class="rr-flag-track__tag"><span class="material-symbols-rounded" aria-hidden="true">' + iconName + '</span>' + escapeHtml(label) + '</span>' +
            '<strong class="rr-flag-track__ver">' + escapeHtml(tool.display_version || '—') + '</strong>' +
            '<span class="rr-flag-track__date">' + escapeHtml(formatShortDate(tool.published_at)) + '</span>' +
            '<button type="button" class="rr-flag-focus__more" data-open-tool="' + escapeHtml(tool.id) + '">历史版本 ↗</button>' +
          '</div>' +
          listHtml +
          cmdHtml +
        '</div>';
      }

      function renderRecentTimelinePanel(tool) {
        var recents = tool && Array.isArray(tool.recent_releases) ? tool.recent_releases.slice(0, 3) : [];
        if (!recents.length) {
          return '<div class="rr-flag-focus__track rr-flag-focus__track--empty"><strong>近期版本轨迹</strong><p>暂无更多历史版本</p></div>';
        }
        return '<div class="rr-flag-focus__track">' +
          '<div class="rr-flag-focus__track-head">' +
            '<span class="rr-flag-track__tag"><span class="material-symbols-rounded" aria-hidden="true">history</span>近期版本轨迹</span>' +
            (tool.stars > 0 ? '<span class="rr-flag-track__date">GitHub ★ ' + escapeHtml(formatCompactStars(tool.stars)) + '</span>' : '') +
          '</div>' +
          '<ol class="rr-flag-history">' +
            recents.map(function (r, idx) {
              var bMeta = BUMP_META[r.bump_type] || BUMP_META.other;
              return '<li>' +
                '<a href="' + safeHref(r.url) + '" target="_blank" rel="noopener noreferrer">' +
                  '<strong class="rr-flag-history__ver">' + escapeHtml(r.version || r.tag) + (idx === 0 ? '<em>最新</em>' : '') + '</strong>' +
                  '<span class="rr-badge rr-badge--' + escapeHtml(r.bump_type || 'other') + '">' + escapeHtml(bMeta.label) + '</span>' +
                  '<time>' + escapeHtml(formatShortDate(r.published_at) || '—') + '</time>' +
                '</a>' +
              '</li>';
            }).join('') +
          '</ol>' +
          (tool.summary ? '<p class="rr-flag-focus__summary">' + escapeHtml(tool.summary) + '</p>' : '') +
        '</div>';
      }

      var isDualTrack = Boolean(activeFam.appId && activeFam.cliId);
      var leadTool = appTool || cliTool;
      var extUrl = (leadTool && (leadTool.docs_url || leadTool.release_url || leadTool.repo_url)) || null;
      var colsHtml = isDualTrack
        ? renderTrackPanel('Desktop App', 'desktop_mac', appTool) + renderTrackPanel('CLI', 'terminal', cliTool)
        : renderTrackPanel('最新版本亮点', 'new_releases', cliTool) + renderRecentTimelinePanel(cliTool);

      var focusHtml = '<article class="rr-flag-card rr-flag-focus rr-flag-card--' + activeFam.tone + '">' +
        '<div class="rr-flag-card__head">' +
          '<span class="rr-flag-card__icon material-symbols-rounded" aria-hidden="true">' + activeFam.icon + '</span>' +
          '<div><h3>' + escapeHtml(activeFam.title) + (isDualTrack ? ' · 双轨最新动态' : ' · 最新发版动态') + '</h3><small>' + escapeHtml(activeFam.vendor) + (isDualTrack ? ' · Desktop App &amp; CLI' : ' · ' + escapeHtml((cliTool && cliTool.repo) || 'Official Release')) + '</small></div>' +
          (extUrl ? '<a class="rr-flag-card__ext" href="' + safeHref(extUrl) + '" target="_blank" rel="noopener noreferrer">官方更新日志 ↗</a>' : '') +
        '</div>' +
        '<div class="rr-flag-focus__cols">' + colsHtml + '</div>' +
      '</article>';

      flagshipEl.innerHTML = stripHtml + focusHtml;

      flagshipEl.querySelectorAll('[data-rr-flag-select]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var key = btn.getAttribute('data-rr-flag-select');
          if (!key || key === state.activeFlagship) return;
          state.activeFlagship = key;
          renderFlagship(Date.now());
        });
      });
    }

    function renderTrending() {
      if (!trendingSectionEl || !trendingEl) return;
      if (!Array.isArray(trendingRepos) || trendingRepos.length === 0) {
        trendingSectionEl.hidden = true;
        return;
      }
      trendingSectionEl.hidden = false;
      trendingEl.innerHTML = trendingRepos.map(function (repo) {
        var starStr = formatCompactStars(repo.stars);
        var desc = (state.lang === 'zh' && repo.description_zh) ? repo.description_zh : repo.description;
        return (
          '<a class="rr-trend-card" href="' + safeHref(repo.url) + '" target="_blank" rel="noopener noreferrer">' +
            '<div class="rr-trend-card__head">' +
              '<div class="rr-trend-card__title">' +
                '<strong>' + escapeHtml(repo.name) + '</strong>' +
                '<span>' + escapeHtml(repo.repo) + '</span>' +
              '</div>' +
              '<span class="rr-trend-card__stars"><span class="material-symbols-rounded" aria-hidden="true">star</span>' + escapeHtml(starStr || String(repo.stars)) + '</span>' +
            '</div>' +
            '<p class="rr-trend-card__desc">' + escapeHtml(desc || '') + '</p>' +
            '<div class="rr-trend-card__meta">' +
              (repo.language ? '<span class="rr-trend-pill">' + escapeHtml(repo.language) + '</span>' : '') +
              (repo.created_at ? '<span>创建于 ' + escapeHtml(repo.created_at) + '</span>' : '') +
              (repo.pushed_at ? '<span>活跃 ' + escapeHtml(repo.pushed_at) + '</span>' : '') +
              '<span class="rr-trend-card__arrow">GitHub ↗</span>' +
            '</div>' +
          '</a>'
        );
      }).join('');
    }

    function render() {
      var nowMs = Date.now();
      syncHeaderCounts();
      syncControlActiveStates();
      renderFlagship(nowMs);
      renderPulse();
      renderCategories();
      renderTrending();

      var feedPool = state.query && state.query.trim() ? allTools : ecoTools;
      var filtered = filterAndSortTools(feedPool, state, { nowMs: nowMs, watchedSet: watchedSet, seenMap: seenMap });
      renderModeBanner(filtered.length);

      if (statusEl) {
        statusEl.textContent = '共展示 ' + filtered.length + ' / ' + feedPool.length + ' 款热门 AI 开源应用 · 点击卡片查看完整亮点与近 3 版轨迹';
      }

      if (filtered.length === 0) {
        if (feedEl) feedEl.innerHTML = '';
        if (emptyEl) emptyEl.hidden = false;
        return;
      }
      if (emptyEl) emptyEl.hidden = true;

      var groups = groupToolsByFreshness(filtered, nowMs);
      feedEl.innerHTML = groups.map(function (grp) {
        return (
          '<div class="rr-group">' +
            '<div class="rr-group__head">' +
              '<h3>' + escapeHtml(grp.title) + '</h3>' +
              '<span>' + grp.items.length + ' 款</span>' +
            '</div>' +
            '<div class="rr-grid">' + grp.items.map(function (t) { return renderCard(t, nowMs); }).join('') + '</div>' +
          '</div>'
        );
      }).join('');
    }

    function clearUnreadIndicatorInPlace(toolId) {
      var nodes = root.querySelectorAll('[data-rr-card="' + toolId + '"], [data-rr-row="' + toolId + '"]');
      Array.from(nodes).forEach(function (node) {
        node.classList.remove('is-unread');
        var dot = node.querySelector('.rr-unread-dot');
        if (dot) dot.remove();
      });
    }

    function openToolModal(toolId) {
      var tool = toolById.get(toolId);
      if (!tool || !modal) return;
      activeModalToolId = tool.id;

      // Mark current version as seen without detaching DOM before showModal()
      if (tool.latest_version && seenMap[tool.id] !== tool.latest_version) {
        seenMap[tool.id] = tool.latest_version;
        saveJsonStorage(STORAGE_SEEN, seenMap);
        syncHeaderCounts();
        clearUnreadIndicatorInPlace(tool.id);
        if (state.onlyUnread) needsPostCloseRender = true;
      }

      var nowMs = Date.now();
      if (modalMeta) {
        modalMeta.innerHTML =
          '<span class="rr-cat-pill" data-tone="' + escapeHtml(tool.category) + '">' + escapeHtml(tool.category_name) + '</span>' +
          renderBumpBadge(tool);
      }
      if (modalTitle) modalTitle.textContent = tool.name;
      if (modalVersion) modalVersion.textContent = tool.display_version || tool.latest_version || '';
      if (modalSummary) modalSummary.textContent = tool.summary || '';

      if (modalStats) {
        var statChips = [];
        statChips.push('<span>发布于 ' + escapeHtml(formatShortDate(tool.published_at) || '未知') + ' (' + escapeHtml(formatRelativeReleaseTime(tool.published_at, nowMs)) + ')</span>');
        if (tool.prev_version) statChips.push('<span>前一稳定版：' + escapeHtml(tool.prev_version) + '</span>');
        if (tool.stars > 0) statChips.push('<span>GitHub ★ ' + escapeHtml(formatCompactStars(tool.stars)) + '</span>');
        modalStats.innerHTML = statChips.join('');
      }

      if (modalPre) {
        if (tool.latest_prerelease) {
          modalPre.hidden = false;
          modalPre.innerHTML =
            '<span class="material-symbols-rounded" aria-hidden="true">science</span>' +
            '<span>当前已有更新的预发布版本：<strong>' + escapeHtml(tool.latest_prerelease) + '</strong></span>' +
            '<a href="' + safeHref(tool.prerelease_url || tool.release_url) + '" target="_blank" rel="noopener noreferrer">查看预发布 →</a>';
        } else {
          modalPre.hidden = true;
        }
      }

      if (modalUpgrade && modalUpgradeCmd) {
        if (tool.upgrade_cmd) {
          modalUpgrade.hidden = false;
          modalUpgradeCmd.textContent = tool.upgrade_cmd;
          if (modalCopyCmdBtn) modalCopyCmdBtn.setAttribute('data-copy-cmd', tool.upgrade_cmd);
          if (modalCopyLabel) modalCopyLabel.textContent = '复制';
        } else {
          modalUpgrade.hidden = true;
        }
      }

      if (modalHighlights) {
        var hs = Array.isArray(tool.highlights) ? tool.highlights : [];
        if (hs.length === 0) {
          modalHighlights.innerHTML = '<p class="rr-muted">该版本未附带结构化日志，请点击下方按钮打开官方 Release Notes。</p>';
        } else {
          modalHighlights.innerHTML = '<ul class="rr-hl-list rr-hl-list--modal">' + hs.map(renderHighlightItem).join('') + '</ul>';
        }
      }

      if (modalHistoryWrap && modalHistory) {
        var recents = Array.isArray(tool.recent_releases) ? tool.recent_releases : [];
        if (recents.length > 0) {
          modalHistoryWrap.hidden = false;
          modalHistory.innerHTML = recents.map(function (r, idx) {
            var bMeta = BUMP_META[r.bump_type] || BUMP_META.other;
            return (
              '<li class="rr-history-item' + (idx === 0 ? ' is-current' : '') + '">' +
                '<a href="' + safeHref(r.url) + '" target="_blank" rel="noopener noreferrer">' +
                  '<strong>' + escapeHtml(r.version || r.tag) + '</strong>' +
                  '<span class="rr-badge rr-badge--' + escapeHtml(r.bump_type || 'other') + '">' + escapeHtml(bMeta.label) + '</span>' +
                  '<time>' + escapeHtml(formatShortDate(r.published_at) || '—') + '</time>' +
                '</a>' +
              '</li>'
            );
          }).join('');
        } else {
          modalHistoryWrap.hidden = true;
        }
      }

      if (modalRawWrap && modalRaw) {
        if (tool.notes_excerpt) {
          modalRawWrap.hidden = false;
          modalRawWrap.open = false;
          modalRaw.textContent = tool.notes_excerpt;
        } else {
          modalRawWrap.hidden = true;
        }
      }

      if (modalLinks) {
        var links = [];
        if (tool.release_url) {
          links.push('<a class="rr-modal-cta rr-modal-cta--primary" href="' + safeHref(tool.release_url) + '" target="_blank" rel="noopener noreferrer">查看官方 Release Notes <span class="material-symbols-rounded" aria-hidden="true">open_in_new</span></a>');
        }
        if (tool.repo_url && tool.repo_url !== tool.release_url) {
          links.push('<a class="rr-modal-cta" href="' + safeHref(tool.repo_url) + '" target="_blank" rel="noopener noreferrer">' + (tool.repo ? '访问 GitHub 仓库' : '查看官方版本源') + '</a>');
        }
        if (tool.docs_url && tool.docs_url !== tool.release_url) {
          links.push('<a class="rr-modal-cta" href="' + safeHref(tool.docs_url) + '" target="_blank" rel="noopener noreferrer">官方发行文档</a>');
        }
        modalLinks.innerHTML = links.join('');
      }

      if (modalWatchBtn) {
        var isW = watchedSet.has(tool.id);
        modalWatchBtn.classList.toggle('is-active', isW);
        modalWatchBtn.setAttribute('aria-pressed', String(isW));
      }

      if (typeof modal.showModal === 'function') {
        if (!modal.open) modal.showModal();
      } else {
        modal.setAttribute('open', '');
      }
    }

    function handleModalClosed() {
      var prevToolId = activeModalToolId;
      activeModalToolId = null;
      if (modalToastEl) modalToastEl.hidden = true;
      if (needsPostCloseRender) {
        needsPostCloseRender = false;
        render();
      }
      if (prevToolId) {
        var trigger = root.querySelector('[data-open-tool="' + prevToolId + '"]');
        if (trigger && typeof trigger.focus === 'function') {
          trigger.focus();
        }
      }
    }

    function closeModal() {
      if (!modal) return;
      if (typeof modal.close === 'function' && modal.open) {
        modal.close();
      } else {
        modal.removeAttribute('open');
        handleModalClosed();
      }
    }

    function toggleWatch(toolId) {
      if (!toolById.has(toolId)) return;
      if (watchedSet.has(toolId)) {
        watchedSet.delete(toolId);
        showToast('已从我的关注移除');
      } else {
        watchedSet.add(toolId);
        showToast('已钉选到我的关注');
      }
      saveJsonStorage(STORAGE_WATCHED, Array.from(watchedSet));
      if (activeModalToolId === toolId && modalWatchBtn) {
        var isW = watchedSet.has(toolId);
        modalWatchBtn.classList.toggle('is-active', isW);
        modalWatchBtn.setAttribute('aria-pressed', String(isW));
      }
      if (isModalOpen()) {
        syncHeaderCounts();
        needsPostCloseRender = true;
      } else {
        render();
      }
    }

    function resetAllFilters() {
      state.category = 'all';
      state.window = 'all';
      state.query = '';
      state.watchOnly = false;
      state.onlyUnread = false;
      state.onlyBreaking = false;
      state.onlyMajorMinor = false;
      state.onlyPrerelease = false;
      if (searchInput) searchInput.value = '';
      if (searchClearBtn) searchClearBtn.hidden = true;
      render();
    }

    root.addEventListener('click', function (ev) {
      var target = ev.target.closest('button');
      if (!target) return;

      var langVal = target.getAttribute('data-rr-lang');
      if (langVal) {
        state.lang = langVal;
        saveJsonStorage(STORAGE_LANG, langVal);
        render();
        if (activeModalToolId && isModalOpen()) openToolModal(activeModalToolId);
        return;
      }

      var winVal = target.getAttribute('data-rr-window');
      if (winVal) {
        state.window = winVal;
        render();
        return;
      }

      var sortVal = target.getAttribute('data-rr-sort');
      if (sortVal) {
        state.sort = sortVal;
        render();
        return;
      }

      var viewVal = target.getAttribute('data-rr-view');
      if (viewVal) {
        state.view = viewVal;
        saveJsonStorage(STORAGE_VIEW, viewVal);
        render();
        return;
      }

      var catVal = target.getAttribute('data-rr-cat');
      if (catVal) {
        state.category = catVal;
        render();
        return;
      }

      var pulseAct = target.getAttribute('data-pulse-action');
      if (pulseAct) {
        if (pulseAct === 'window7') {
          state.window = state.window === '7' ? 'all' : '7';
          state.sort = 'recent';
          render();
        } else if (pulseAct === 'window30') {
          state.window = state.window === '30' ? 'all' : '30';
          state.sort = 'recent';
          render();
        } else if (pulseAct === 'breaking') {
          if (state.onlyMajorMinor || state.onlyBreaking) {
            state.onlyMajorMinor = false;
            state.onlyBreaking = false;
          } else {
            state.onlyMajorMinor = true;
            state.sort = 'bump';
          }
          render();
        } else if (pulseAct === 'latest') {
          var latestId = target.getAttribute('data-tool-id');
          if (latestId) openToolModal(latestId);
        }
        return;
      }

      if (target.hasAttribute('data-rr-watch-toggle')) {
        state.watchOnly = !state.watchOnly;
        render();
        return;
      }

      if (target.hasAttribute('data-rr-mark-all-read')) {
        allTools.forEach(function (t) {
          if (t.latest_version) seenMap[t.id] = t.latest_version;
        });
        saveJsonStorage(STORAGE_SEEN, seenMap);
        showToast('已将全部 ' + allTools.length + ' 个当前版本标为已读');
        render();
        return;
      }

      if (target.hasAttribute('data-rr-copy-brief')) {
        var visible = filterAndSortTools(allTools, state, { nowMs: Date.now(), watchedSet: watchedSet, seenMap: seenMap });
        var md = buildMarkdownBrief(visible, { as_of: snapshot.as_of, window: state.window });
        copyText(md, '已复制 ' + visible.length + ' 项 Markdown 更新速报');
        return;
      }

      if (target.hasAttribute('data-rr-only-unread')) {
        state.onlyUnread = !state.onlyUnread;
        render();
        return;
      }
      if (target.hasAttribute('data-rr-only-breaking')) {
        state.onlyBreaking = !state.onlyBreaking;
        render();
        return;
      }
      if (target.hasAttribute('data-rr-only-major-minor')) {
        state.onlyMajorMinor = !state.onlyMajorMinor;
        render();
        return;
      }
      if (target.hasAttribute('data-rr-only-prerelease')) {
        state.onlyPrerelease = !state.onlyPrerelease;
        render();
        return;
      }

      if (target.hasAttribute('data-rr-reset') || target.hasAttribute('data-rr-reset-inline')) {
        resetAllFilters();
        return;
      }

      var copyCmd = target.getAttribute('data-copy-cmd');
      if (copyCmd) {
        var isModalCopy = target === modalCopyCmdBtn;
        copyText(copyCmd, '已复制升级命令：' + copyCmd, isModalCopy ? flashModalCopyButton : null);
        return;
      }

      var watchId = target.getAttribute('data-toggle-watch');
      if (watchId) {
        toggleWatch(watchId);
        return;
      }

      var openId = target.getAttribute('data-open-tool');
      if (openId) {
        openToolModal(openId);
        return;
      }

      if (target === modalCloseBtn) {
        closeModal();
        return;
      }

      if (target === modalWatchBtn && activeModalToolId) {
        toggleWatch(activeModalToolId);
      }
    });

    if (modal) {
      modal.addEventListener('close', handleModalClosed);
      modal.addEventListener('click', function (ev) {
        if (ev.target === modal) closeModal();
      });
    }

    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.query = searchInput.value || '';
        if (searchClearBtn) searchClearBtn.hidden = !state.query;
        render();
      });
    }
    if (searchClearBtn && searchInput) {
      searchClearBtn.addEventListener('click', function () {
        searchInput.value = '';
        state.query = '';
        searchClearBtn.hidden = true;
        searchInput.focus();
        render();
      });
    }

    render();

    function handleHashJump() {
      var hashId = (window.location.hash || '').replace(/^#/, '').trim();
      if (hashId && toolById.has(hashId)) {
        openToolModal(hashId);
      }
    }
    handleHashJump();
    window.addEventListener('hashchange', handleHashJump);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initReleaseRadar);
  } else {
    initReleaseRadar();
  }
})();
