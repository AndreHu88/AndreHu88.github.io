(function () {
  'use strict';

  var hub = document.querySelector('[data-skills-hub]');
  if (!hub) return;

  var searchInput = hub.querySelector('[data-skill-search-input]');
  var filterButtons = Array.from(hub.querySelectorAll('[data-skill-filter]'));
  var sortButtons = Array.from(hub.querySelectorAll('[data-skill-sort]'));
  var toggleReleaseBtn = hub.querySelector('[data-skill-toggle-release]');
  var toggleArchivedBtn = hub.querySelector('[data-skill-toggle-archived]');
  var radarActionButtons = Array.from(hub.querySelectorAll('[data-radar-action]'));
  var sections = Array.from(hub.querySelectorAll('[data-skill-section]'));
  var cards = Array.from(hub.querySelectorAll('[data-skill-card]'));
  var statusEl = hub.querySelector('[data-skill-filter-status]');
  var emptyEl = hub.querySelector('[data-skills-empty]');
  var clearBtn = hub.querySelector('[data-skills-clear]');
  var leaderboardEl = hub.querySelector('[data-skill-leaderboard]');
  var leaderboardGrid = hub.querySelector('[data-skill-leaderboard-grid]');
  var leaderboardTitle = hub.querySelector('[data-leaderboard-title]');
  var leaderboardIcon = hub.querySelector('[data-leaderboard-icon]');
  var leaderboardCount = hub.querySelector('[data-leaderboard-count]');

  var activeCategory = 'all';
  var activeSort = 'category';
  var onlyNewRelease = false;
  var hideArchived = false;
  var copyTimers = typeof WeakMap === 'function' ? new WeakMap() : null;

  var SORT_META = {
    recent: { title: '最近更新榜单', icon: 'schedule' },
    stars: { title: '热门 Star 榜单', icon: 'star' },
    rising: { title: '本周飙升榜单', icon: 'trending_up' }
  };

  var sectionGridMap = {};
  sections.forEach(function (section) {
    var secId = section.getAttribute('data-skill-section');
    var grid = typeof section.querySelector === 'function'
      ? section.querySelector('[data-skill-section-grid]') || section.querySelector('.skill-grid')
      : null;
    if (secId && grid) {
      sectionGridMap[secId] = grid;
    }
  });

  function formatCompactStars(num) {
    var n = Number(num);
    if (!Number.isFinite(n) || n < 0) return '0';
    if (n >= 999950) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 10000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
    return String(Math.round(n));
  }

  function formatRelativeTime(isoStr, nowMs) {
    var ts = Date.parse(isoStr);
    if (!Number.isFinite(ts)) return '';
    var diffMs = Math.max(0, nowMs - ts);
    var days = Math.floor(diffMs / (24 * 60 * 60 * 1000));
    if (days === 0) return '今天更新';
    if (days === 1) return '昨天更新';
    if (days < 7) return days + '天前更新';
    if (days < 30) return Math.floor(days / 7) + '周前更新';
    if (days < 365) return Math.floor(days / 30) + '个月前';
    return Math.floor(days / 365) + '年前';
  }

  function formatShortRelease(raw) {
    var tag = String(raw || '').trim();
    if (!tag) return '';
    var semver = tag.match(/v?\d+\.\d+(?:\.\d+)?(?:-[0-9A-Za-z.]+)?$/);
    if (semver) {
      var v = semver[0];
      return v.charAt(0) === 'v' ? v : 'v' + v;
    }
    var sha = tag.match(/[0-9a-f]{12,40}$/i);
    if (sha) return sha[0].slice(0, 7);
    return tag.length > 14 ? tag.slice(0, 13) + '…' : tag;
  }

  function hydrateDynamicMetrics() {
    var nowMs = Date.now();
    var starNodes = Array.from(hub.querySelectorAll('[data-format-stars]'));
    starNodes.forEach(function (el) {
      var raw = el.getAttribute('data-format-stars');
      if (raw !== null && raw !== '') {
        el.textContent = formatCompactStars(raw);
      }
    });

    var timeNodes = Array.from(hub.querySelectorAll('[data-skill-relative-time]'));
    timeNodes.forEach(function (el) {
      var iso = el.getAttribute('data-skill-relative-time');
      var label = formatRelativeTime(iso, nowMs);
      if (label) el.textContent = label;
    });

    var releaseNodes = Array.from(hub.querySelectorAll('[data-short-release]'));
    releaseNodes.forEach(function (el) {
      var raw = el.getAttribute('data-short-release');
      var prefix = el.getAttribute('data-short-release-prefix') || '';
      var shortTag = formatShortRelease(raw);
      if (shortTag) el.textContent = prefix + shortTag;
    });
  }

  function getCardNumber(card, attr, fallback) {
    var raw = card.getAttribute(attr);
    if (raw === null || raw === '') return fallback;
    var n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }

  function getCardTimestamp(card, attr) {
    var raw = card.getAttribute(attr);
    if (!raw) return 0;
    var ts = Date.parse(raw);
    return Number.isFinite(ts) ? ts : 0;
  }

  function isCardArchived(card) {
    return card.getAttribute('data-skill-archived') === 'true';
  }

  function isCardNewRelease(card) {
    return card.getAttribute('data-skill-status') === 'new_release';
  }

  function compareCards(a, b, mode) {
    var archA = isCardArchived(a) ? 1 : 0;
    var archB = isCardArchived(b) ? 1 : 0;
    if (archA !== archB) return archA - archB;

    if (mode === 'recent') {
      var timeDiff = getCardTimestamp(b, 'data-skill-updated') - getCardTimestamp(a, 'data-skill-updated');
      if (timeDiff !== 0) return timeDiff;
      return getCardNumber(b, 'data-skill-stars', 0) - getCardNumber(a, 'data-skill-stars', 0);
    }

    if (mode === 'stars') {
      var starDiff = getCardNumber(b, 'data-skill-stars', 0) - getCardNumber(a, 'data-skill-stars', 0);
      if (starDiff !== 0) return starDiff;
      return getCardTimestamp(b, 'data-skill-updated') - getCardTimestamp(a, 'data-skill-updated');
    }

    if (mode === 'rising') {
      var deltaA = getCardNumber(a, 'data-skill-delta', -Infinity);
      var deltaB = getCardNumber(b, 'data-skill-delta', -Infinity);
      if (deltaB !== deltaA) return deltaB - deltaA;
      var fallbackStar = getCardNumber(b, 'data-skill-stars', 0) - getCardNumber(a, 'data-skill-stars', 0);
      if (fallbackStar !== 0) return fallbackStar;
      return getCardTimestamp(b, 'data-skill-updated') - getCardTimestamp(a, 'data-skill-updated');
    }

    return getCardNumber(a, 'data-skill-index', 0) - getCardNumber(b, 'data-skill-index', 0);
  }

  function setCardRank(card, rankNum) {
    var badge = typeof card.querySelector === 'function' ? card.querySelector('[data-skill-rank]') : null;
    if (!badge) return;
    badge.classList.remove('is-top-1', 'is-top-2', 'is-top-3');
    if (rankNum > 0) {
      badge.textContent = '#' + (rankNum < 10 ? '0' + rankNum : String(rankNum));
      badge.hidden = false;
      if (rankNum <= 3) badge.classList.add('is-top-' + rankNum);
    } else {
      badge.textContent = '';
      badge.hidden = true;
    }
  }

  function setCardCatChipVisible(card, visible) {
    var chip = typeof card.querySelector === 'function' ? card.querySelector('[data-skill-cat-chip]') : null;
    if (chip) chip.hidden = !visible;
  }

  function matchesFilters(card, query, sectionId) {
    var cardCat = card.getAttribute('data-skill-category') || sectionId || '';
    var catMatch = activeCategory === 'all' || cardCat === activeCategory;
    var text = (card.getAttribute('data-skill-search') || '').toLowerCase();
    var queryMatch = !query || text.indexOf(query) !== -1;
    var releaseMatch = !onlyNewRelease || isCardNewRelease(card);
    var archiveMatch = !hideArchived || !isCardArchived(card);
    return catMatch && queryMatch && releaseMatch && archiveMatch;
  }

  function restoreCardsToSections() {
    var ordered = cards.slice().sort(function (a, b) {
      var archDiff = (isCardArchived(a) ? 1 : 0) - (isCardArchived(b) ? 1 : 0);
      if (archDiff !== 0) return archDiff;
      return getCardNumber(a, 'data-skill-index', 0) - getCardNumber(b, 'data-skill-index', 0);
    });
    ordered.forEach(function (card) {
      var cat = card.getAttribute('data-skill-category');
      var grid = cat && sectionGridMap[cat];
      if (grid && typeof grid.appendChild === 'function') {
        grid.appendChild(card);
      }
      setCardRank(card, 0);
      setCardCatChipVisible(card, false);
    });
  }

  function syncControlStates() {
    filterButtons.forEach(function (btn) {
      var active = (btn.getAttribute('data-skill-filter') || 'all') === activeCategory;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    sortButtons.forEach(function (btn) {
      var active = (btn.getAttribute('data-skill-sort') || 'category') === activeSort;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    if (toggleReleaseBtn) {
      toggleReleaseBtn.classList.toggle('is-active', onlyNewRelease);
      toggleReleaseBtn.setAttribute('aria-pressed', String(onlyNewRelease));
    }

    if (toggleArchivedBtn) {
      toggleArchivedBtn.classList.toggle('is-active', hideArchived);
      toggleArchivedBtn.setAttribute('aria-pressed', String(hideArchived));
    }

    radarActionButtons.forEach(function (btn) {
      var action = btn.getAttribute('data-radar-action');
      var active = action === 'new_release' ? onlyNewRelease : activeSort === action && !onlyNewRelease;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function applyFilter() {
    var query = (searchInput && searchInput.value || '').trim().toLowerCase();
    var visibleCount = 0;
    var isLeaderboardMode = activeSort !== 'category' && Boolean(leaderboardEl && leaderboardGrid);

    if (isLeaderboardMode) {
      sections.forEach(function (section) {
        section.hidden = true;
      });

      var matched = [];
      cards.forEach(function (card) {
        var show = matchesFilters(card, query, card.getAttribute('data-skill-category'));
        card.hidden = !show;
        if (show) matched.push(card);
      });

      matched.sort(function (a, b) {
        return compareCards(a, b, activeSort);
      });

      visibleCount = matched.length;
      matched.forEach(function (card, idx) {
        if (typeof leaderboardGrid.appendChild === 'function') {
          leaderboardGrid.appendChild(card);
        }
        setCardRank(card, idx + 1);
        setCardCatChipVisible(card, true);
      });

      leaderboardEl.hidden = visibleCount === 0;
      var meta = SORT_META[activeSort] || { title: '全局榜单', icon: 'leaderboard' };
      if (leaderboardTitle) leaderboardTitle.textContent = meta.title;
      if (leaderboardIcon) leaderboardIcon.textContent = meta.icon;
      if (leaderboardCount) leaderboardCount.textContent = visibleCount + ' 个';
    } else {
      if (leaderboardEl) leaderboardEl.hidden = true;
      if (leaderboardGrid) restoreCardsToSections();

      sections.forEach(function (section) {
        var sectionId = section.getAttribute('data-skill-section');
        var sectionCards = Array.from(section.querySelectorAll('[data-skill-card]'));
        var sectionVisible = 0;

        sectionCards.forEach(function (card) {
          var show = matchesFilters(card, query, sectionId);
          card.hidden = !show;
          if (show) {
            sectionVisible++;
            visibleCount++;
          }
        });

        section.hidden = sectionVisible === 0;
        var countEl = section.querySelector('[data-skill-cat-count]');
        if (countEl) countEl.textContent = sectionVisible + ' 个';
      });
    }

    if (emptyEl) emptyEl.hidden = visibleCount > 0;
    if (statusEl) {
      statusEl.textContent = visibleCount === cards.length && activeSort === 'category'
        ? '显示全部 ' + cards.length + ' 个精选 Skill'
        : '匹配 ' + visibleCount + ' / ' + cards.length + ' 个精选 Skill';
    }
  }

  function fallbackCopy(text) {
    if (!document.body || typeof document.createElement !== 'function' || typeof document.execCommand !== 'function') {
      return Promise.reject(new Error('Clipboard unavailable'));
    }
    var textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    var ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (e) {
      ok = false;
    }
    document.body.removeChild(textarea);
    return ok ? Promise.resolve() : Promise.reject(new Error('Copy failed'));
  }

  function writeClipboard(text) {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).catch(function () {
        return fallbackCopy(text);
      });
    }
    return fallbackCopy(text);
  }

  function setCopyFeedback(btn, copied) {
    var icon = btn.querySelector('.material-symbols-rounded');
    var label = btn.querySelector('[data-skill-copy-label]');
    if (label && !btn.getAttribute('data-skill-copy-default')) {
      btn.setAttribute('data-skill-copy-default', label.textContent || '复制');
    }
    var defaultLabel = btn.getAttribute('data-skill-copy-default') || '复制';
    if (copyTimers) {
      var prev = copyTimers.get(btn);
      if (prev) clearTimeout(prev);
    }

    if (copied) {
      btn.classList.add('is-copied');
      if (icon) icon.textContent = 'check';
      if (label) label.textContent = '已复制';
    } else {
      btn.classList.remove('is-copied');
      if (icon) icon.textContent = 'error_outline';
      if (label) label.textContent = '失败';
    }

    var timer = setTimeout(function () {
      btn.classList.remove('is-copied');
      if (icon) icon.textContent = 'content_copy';
      if (label) label.textContent = defaultLabel;
      if (copyTimers) copyTimers.delete(btn);
    }, 1800);

    if (copyTimers) copyTimers.set(btn, timer);
  }

  function initSpotlightHover() {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    if (!window.matchMedia('(hover: hover)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    var rafId = 0;
    var pendingCard = null;
    var pendingX = 0;
    var pendingY = 0;

    hub.addEventListener('pointermove', function (event) {
      var card = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('[data-skill-card], .barometer-card')
        : null;
      if (!card || typeof card.getBoundingClientRect !== 'function') return;

      var rect = card.getBoundingClientRect();
      pendingCard = card;
      pendingX = event.clientX - rect.left;
      pendingY = event.clientY - rect.top;

      if (!rafId && typeof window.requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(function () {
          if (pendingCard && pendingCard.style) {
            pendingCard.style.setProperty('--mx', pendingX.toFixed(1) + 'px');
            pendingCard.style.setProperty('--my', pendingY.toFixed(1) + 'px');
          }
          rafId = 0;
        });
      }
    });
  }

  filterButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activeCategory = btn.getAttribute('data-skill-filter') || 'all';
      syncControlStates();
      applyFilter();
    });
  });

  sortButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activeSort = btn.getAttribute('data-skill-sort') || 'category';
      syncControlStates();
      applyFilter();
    });
  });

  if (toggleReleaseBtn) {
    toggleReleaseBtn.addEventListener('click', function () {
      onlyNewRelease = !onlyNewRelease;
      syncControlStates();
      applyFilter();
    });
  }

  if (toggleArchivedBtn) {
    toggleArchivedBtn.addEventListener('click', function () {
      hideArchived = !hideArchived;
      syncControlStates();
      applyFilter();
    });
  }

  radarActionButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var action = btn.getAttribute('data-radar-action');
      if (action === 'new_release') {
        onlyNewRelease = !onlyNewRelease;
        if (onlyNewRelease) activeSort = 'recent';
      } else if (action === 'recent' || action === 'stars' || action === 'rising') {
        onlyNewRelease = false;
        activeSort = action;
      }
      syncControlStates();
      applyFilter();
    });
  });

  if (searchInput) {
    searchInput.addEventListener('input', applyFilter);
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      activeCategory = 'all';
      activeSort = 'category';
      onlyNewRelease = false;
      hideArchived = false;
      if (searchInput) searchInput.value = '';
      syncControlStates();
      applyFilter();
    });
  }

  hub.addEventListener('click', function (event) {
    var copyBtn = event.target && typeof event.target.closest === 'function'
      ? event.target.closest('[data-skill-copy]')
      : null;
    if (!copyBtn) return;

    var cmd = copyBtn.getAttribute('data-skill-copy') || '';
    if (!cmd) return;

    writeClipboard(cmd).then(
      function () { setCopyFeedback(copyBtn, true); },
      function () { setCopyFeedback(copyBtn, false); }
    );
  });

  hydrateDynamicMetrics();
  if (cards.some(isCardArchived) && Object.keys(sectionGridMap).length > 0) {
    restoreCardsToSections();
  }
  initSpotlightHover();
})();
