(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PulseRadar = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SEEN_STORAGE_KEY = 'sohod.pulse.seen.v2';
  var DENSITY_STORAGE_KEY = 'sohod.pulse.density.v2';
  var MAX_SEEN_IDS = 400;

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(raw) {
    if (!raw) return '#';
    var trimmed = String(raw).trim();
    return /^https?:\/\/[^\s"'<>]+$/i.test(trimmed) ? trimmed : '#';
  }

  function collectAllItemIds(boards) {
    var ids = [];
    if (!Array.isArray(boards)) return ids;
    boards.forEach(function (board) {
      var items = Array.isArray(board && board.items) ? board.items : [];
      items.forEach(function (item) {
        if (item && item.id) ids.push(String(item.id));
      });
    });
    return ids;
  }

  function computeUnreadSet(boards, storedIds) {
    var unread = new Set();
    if (!Array.isArray(storedIds) || storedIds.length === 0) {
      return unread;
    }
    var seen = new Set(storedIds.map(String));
    collectAllItemIds(boards).forEach(function (id) {
      if (!seen.has(id)) unread.add(id);
    });
    return unread;
  }

  function mergeSeenIds(storedIds, currentIds) {
    var merged = [];
    var seen = new Set();
    var incoming = Array.isArray(currentIds) ? currentIds : [];
    var previous = Array.isArray(storedIds) ? storedIds : [];
    incoming.concat(previous).forEach(function (id) {
      var key = String(id || '').trim();
      if (!key || seen.has(key)) return;
      seen.add(key);
      merged.push(key);
    });
    return merged.slice(0, MAX_SEEN_IDS);
  }

  function filterBoards(boards, options) {
    var opts = options || {};
    var unreadOnly = Boolean(opts.unreadOnly);
    var unreadSet = opts.unreadSet instanceof Set ? opts.unreadSet : new Set();

    if (!Array.isArray(boards)) return [];
    if (!unreadOnly) return boards.filter(function (b) { return b && Array.isArray(b.items) && b.items.length > 0; });

    var result = [];
    boards.forEach(function (board) {
      if (!board || !Array.isArray(board.items)) return;
      var matched = board.items.filter(function (item) {
        return item && item.title && unreadSet.has(String(item.id));
      });
      if (matched.length > 0) {
        result.push(Object.assign({}, board, { items: matched }));
      }
    });
    return result;
  }

  function renderSpotlightsHtml(spotlights, options) {
    if (!Array.isArray(spotlights) || spotlights.length === 0) return '';
    var opts = options || {};
    var unreadSet = opts.unreadSet instanceof Set ? opts.unreadSet : new Set();

    return spotlights
      .slice(0, 3)
      .map(function (spot) {
        var tone = escapeHtml(spot.tone || 'blue');
        var href = escapeHtml(safeUrl(spot.url));
        var itemId = String(spot.id || '');
        var isUnread = unreadSet.has(itemId);

        return (
          '<a class="pl-spot pl-spot--' +
          tone +
          '" href="' +
          href +
          '" target="_blank" rel="noopener noreferrer" data-pl-item-id="' +
          escapeHtml(itemId) +
          '">' +
          '<div class="pl-spot__top">' +
          '<span class="pl-spot__kicker">' +
          escapeHtml(spot.kicker || '今日焦点') +
          '</span>' +
          '<span class="pl-spot__source">' +
          escapeHtml(spot.source_label || spot.board_name || '') +
          '</span>' +
          '</div>' +
          '<h2 class="pl-spot__title">' +
          (isUnread ? '<i class="pl-new-dot" title="新上榜" aria-label="新上榜"></i>' : '') +
          escapeHtml(spot.title || '') +
          '</h2>' +
          '<p class="pl-spot__summary">' +
          escapeHtml(spot.summary || '') +
          '</p>' +
          '<div class="pl-spot__foot">' +
          '<span class="pl-spot__meta">' +
          escapeHtml(spot.meta_label || '') +
          '</span>' +
          '<span class="pl-spot__cta">直达原文 <i aria-hidden="true">↗</i></span>' +
          '</div>' +
          '</a>'
        );
      })
      .join('');
  }

  function renderBoardCardHtml(board, options) {
    var opts = options || {};
    var unreadSet = opts.unreadSet instanceof Set ? opts.unreadSet : new Set();
    var tone = escapeHtml(board.tone || 'blue');
    var icon = escapeHtml(board.icon || 'radar');
    var homeHref = escapeHtml(safeUrl(board.home_url));
    var items = Array.isArray(board.items) ? board.items : [];
    var isScoreBoard = Array.isArray(board.items) && board.items.some(function (it) {
      return /^★/.test(String((it && it.compact_meta) || ''));
    });

    var rowsHtml = items
      .map(function (item, idx) {
        var rankNum = String(idx + 1).padStart(2, '0');
        var rankClass = idx < 3 ? 'pl-item__rank pl-item__rank--top' : 'pl-item__rank';
        var itemId = String(item.id || board.id + '-' + idx);
        var tipId = 'pl-tip-' + itemId.replace(/[^a-zA-Z0-9_-]/g, '-');
        var isUnread = unreadSet.has(itemId);
        var summaryText = item.summary ? String(item.summary).trim() : '';
        var hasSummary = summaryText.length > 0;
        var href = escapeHtml(safeUrl(item.url));
        var rightMeta = item.compact_meta || item.metric || item.badge || '';
        var metaClass = isScoreBoard ? 'pl-item__meta pl-item__meta--score' : 'pl-item__meta';
        var popFlipClass = idx >= 4 ? ' pl-item__popover--up' : '';

        var popoverHtml = hasSummary
          ? '<div id="' +
            escapeHtml(tipId) +
            '" class="pl-item__popover' +
            popFlipClass +
            '" role="tooltip">' +
            (item.badge ? '<strong class="pl-item__pop-tag">' + escapeHtml(item.badge) + '</strong>' : '') +
            escapeHtml(summaryText) +
            '</div>'
          : '';

        var digestHtml = hasSummary
          ? '<p class="pl-item__digest" aria-hidden="true">' + escapeHtml(summaryText) + '</p>'
          : '';

        return (
          '<li class="pl-item' +
          (isUnread ? ' is-unread' : '') +
          (hasSummary ? ' has-summary' : '') +
          '" data-pl-item-id="' +
          escapeHtml(itemId) +
          '">' +
          '<a class="pl-item__link" href="' +
          href +
          '"' +
          (hasSummary ? ' aria-describedby="' + escapeHtml(tipId) + '"' : '') +
          ' target="_blank" rel="noopener noreferrer">' +
          '<span class="' +
          rankClass +
          '">' +
          rankNum +
          '</span>' +
          '<span class="pl-item__title">' +
          (isUnread ? '<i class="pl-new-dot" title="新上榜" aria-label="新上榜"></i>' : '') +
          escapeHtml(item.title) +
          '</span>' +
          (rightMeta ? '<span class="' + metaClass + '">' + escapeHtml(rightMeta) + '</span>' : '') +
          '</a>' +
          popoverHtml +
          digestHtml +
          '</li>'
        );
      })
      .join('');

    return (
      '<article id="pl-board-' +
      escapeHtml(board.id) +
      '" class="pl-card pl-card--' +
      tone +
      '" data-pl-board="' +
      escapeHtml(board.id) +
      '">' +
      '<header class="pl-card__head">' +
      '<div class="pl-card__identity">' +
      '<span class="pl-card__icon material-symbols-rounded" aria-hidden="true">' +
      icon +
      '</span>' +
      '<div class="pl-card__titles">' +
      '<h2>' +
      escapeHtml(board.name) +
      '</h2>' +
      '<span class="pl-card__sub">' +
      escapeHtml(board.subtitle || '') +
      '</span>' +
      '</div>' +
      '</div>' +
      '<a class="pl-card__ext" href="' +
      homeHref +
      '" target="_blank" rel="noopener noreferrer" aria-label="打开 ' +
      escapeHtml(board.name) +
      ' 原站" title="访问 ' +
      escapeHtml(board.name) +
      '">↗</a>' +
      '</header>' +
      '<ol class="pl-list">' +
      rowsHtml +
      '</ol>' +
      '</article>'
    );
  }

  function formatPulseBrief(data) {
    if (!data || !Array.isArray(data.boards)) return '';
    var lines = ['【风向速报 · ' + (data.as_of || '') + '】'];

    if (Array.isArray(data.spotlights) && data.spotlights.length > 0) {
      lines.push('');
      lines.push('▋ 今日焦点');
      data.spotlights.slice(0, 3).forEach(function (s, idx) {
        lines.push(idx + 1 + '. [' + (s.kicker || '焦点') + '] ' + s.title + ' (' + (s.source_label || s.board_name || '') + ')');
      });
    }

    data.boards.forEach(function (board) {
      if (!board.items || !board.items.length) return;
      lines.push('');
      lines.push('▋ ' + board.name);
      board.items.slice(0, 3).forEach(function (item, idx) {
        var meta = item.compact_meta || item.metric || '';
        lines.push(idx + 1 + '. ' + item.title + (meta ? ' (' + meta + ')' : ''));
      });
    });

    return lines.join('\n');
  }

  function readJsonStorage(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function writeJsonStorage(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) {
      /* ignore quota / privacy mode */
    }
  }

  function initPulsePage(doc) {
    var rootEl = doc.querySelector('[data-pulse-radar]');
    var dataEl = doc.getElementById('pulse-radar-data');
    if (!rootEl || !dataEl) return;

    var data;
    try {
      data = JSON.parse(dataEl.textContent || '{}');
    } catch (e) {
      return;
    }

    var boards = Array.isArray(data.boards) ? data.boards : [];
    var spotlights = Array.isArray(data.spotlights) ? data.spotlights : [];
    var spotEl = rootEl.querySelector('[data-pl-spotlights]');
    var gridEl = rootEl.querySelector('[data-pl-grid]');
    var densityBtns = Array.from(rootEl.querySelectorAll('[data-pl-density]'));
    var unreadFilterBtn = rootEl.querySelector('[data-pl-unread-filter]');
    var unreadCountEl = rootEl.querySelector('[data-pl-unread-count]');
    var markReadBtn = rootEl.querySelector('[data-pl-mark-read]');
    var copyBtn = rootEl.querySelector('[data-pl-copy-brief]');
    var copyLabel = rootEl.querySelector('[data-pl-copy-label]');

    var storedSeen = readJsonStorage(SEEN_STORAGE_KEY);
    var allIds = collectAllItemIds(boards);
    var unreadSet = computeUnreadSet(boards, storedSeen);
    if (!Array.isArray(storedSeen) || storedSeen.length === 0) {
      writeJsonStorage(SEEN_STORAGE_KEY, mergeSeenIds([], allIds));
    }

    var savedDensity = readJsonStorage(DENSITY_STORAGE_KEY);
    var state = {
      density: savedDensity === 'digest' ? 'digest' : 'compact',
      unreadOnly: false
    };

    function syncControls() {
      rootEl.setAttribute('data-density', state.density);
      densityBtns.forEach(function (btn) {
        var active = btn.getAttribute('data-pl-density') === state.density;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });

      var count = unreadSet.size;
      if (unreadFilterBtn) {
        unreadFilterBtn.hidden = count === 0 && !state.unreadOnly;
        unreadFilterBtn.classList.toggle('is-active', state.unreadOnly);
        unreadFilterBtn.setAttribute('aria-pressed', String(state.unreadOnly));
      }
      if (unreadCountEl) unreadCountEl.textContent = String(count);
      if (markReadBtn) markReadBtn.hidden = count === 0;
    }

    function render() {
      syncControls();

      if (spotEl) {
        if (state.unreadOnly || spotlights.length === 0) {
          spotEl.hidden = true;
        } else {
          spotEl.hidden = false;
          spotEl.innerHTML = renderSpotlightsHtml(spotlights, { unreadSet: unreadSet });
        }
      }

      if (!gridEl) return;
      var visibleBoards = filterBoards(boards, {
        unreadOnly: state.unreadOnly,
        unreadSet: unreadSet
      });

      gridEl.innerHTML = visibleBoards
        .map(function (board) {
          return renderBoardCardHtml(board, { unreadSet: unreadSet });
        })
        .join('');
    }

    function commitAllSeen() {
      var prev = readJsonStorage(SEEN_STORAGE_KEY) || [];
      writeJsonStorage(SEEN_STORAGE_KEY, mergeSeenIds(prev, allIds));
    }

    densityBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var next = btn.getAttribute('data-pl-density') === 'digest' ? 'digest' : 'compact';
        if (state.density === next) return;
        state.density = next;
        writeJsonStorage(DENSITY_STORAGE_KEY, next);
        syncControls();
      });
    });

    if (unreadFilterBtn) {
      unreadFilterBtn.addEventListener('click', function () {
        state.unreadOnly = !state.unreadOnly;
        render();
      });
    }

    if (markReadBtn) {
      markReadBtn.addEventListener('click', function () {
        unreadSet.clear();
        state.unreadOnly = false;
        commitAllSeen();
        render();
      });
    }

    rootEl.addEventListener('click', function (event) {
      var itemHost = event.target && event.target.closest ? event.target.closest('[data-pl-item-id]') : null;
      if (!itemHost) return;
      var clickedId = itemHost.getAttribute('data-pl-item-id');
      if (clickedId && unreadSet.has(clickedId)) {
        unreadSet.delete(clickedId);
        var prev = readJsonStorage(SEEN_STORAGE_KEY) || [];
        writeJsonStorage(SEEN_STORAGE_KEY, mergeSeenIds(prev, [clickedId]));
        var matchingHosts =
          typeof rootEl.querySelectorAll === 'function'
            ? Array.from(rootEl.querySelectorAll('[data-pl-item-id]'))
            : [itemHost];
        matchingHosts.forEach(function (node) {
          if (node && node.getAttribute('data-pl-item-id') === clickedId) {
            node.classList.remove('is-unread');
            var dot = typeof node.querySelector === 'function' ? node.querySelector('.pl-new-dot') : null;
            if (dot && typeof dot.remove === 'function') dot.remove();
          }
        });
        syncControls();
      }
    });

    if (copyBtn) {
      var copyTimer = null;
      copyBtn.addEventListener('click', function () {
        var brief = formatPulseBrief(data);
        if (!brief) return;
        function showCopied() {
          if (copyLabel) copyLabel.textContent = '已复制';
          if (copyTimer) clearTimeout(copyTimer);
          copyTimer = setTimeout(function () {
            if (copyLabel) copyLabel.textContent = '复制速报';
          }, 1800);
        }
        if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(brief).then(showCopied).catch(function () {});
        }
      });
    }

    if (unreadSet.size > 0 && typeof window !== 'undefined') {
      var readyToAutoRead = false;
      setTimeout(function () {
        readyToAutoRead = true;
      }, 5000);
      window.addEventListener('pagehide', function () {
        if (readyToAutoRead) commitAllSeen();
      });
    }

    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        initPulsePage(document);
      });
    } else {
      initPulsePage(document);
    }
  }

  return {
    escapeHtml: escapeHtml,
    safeUrl: safeUrl,
    collectAllItemIds: collectAllItemIds,
    computeUnreadSet: computeUnreadSet,
    mergeSeenIds: mergeSeenIds,
    filterBoards: filterBoards,
    renderSpotlightsHtml: renderSpotlightsHtml,
    renderBoardCardHtml: renderBoardCardHtml,
    formatPulseBrief: formatPulseBrief,
    initPulsePage: initPulsePage
  };
});
