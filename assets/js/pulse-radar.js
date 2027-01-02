(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PulseRadar = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SEEN_STORAGE_KEY = 'sohod.pulse.seen.v1';
  var SUMMARY_STORAGE_KEY = 'sohod.pulse.showSummary.v1';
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
      // 首次访问时不制造满屏噪点，将当前快照作为初始已读基线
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
    var category = opts.category && opts.category !== 'all' ? String(opts.category) : 'all';
    var query = String(opts.query || '').trim().toLowerCase();
    var unreadOnly = Boolean(opts.unreadOnly);
    var unreadSet = opts.unreadSet instanceof Set ? opts.unreadSet : new Set();

    if (!Array.isArray(boards)) return [];

    var result = [];
    boards.forEach(function (board) {
      if (!board || !Array.isArray(board.items)) return;
      if (category !== 'all' && board.category !== category) return;

      var filteredItems = board.items.filter(function (item) {
        if (!item || !item.title) return false;
        if (unreadOnly && !unreadSet.has(String(item.id))) return false;
        if (!query) return true;
        var haystack = [
          board.name || '',
          item.title || '',
          item.badge || '',
          item.metric || '',
          item.summary || ''
        ]
          .join(' ')
          .toLowerCase();
        return haystack.indexOf(query) !== -1;
      });

      if (filteredItems.length > 0) {
        result.push(Object.assign({}, board, { items: filteredItems }));
      }
    });

    return result;
  }

  function renderBoardCardHtml(board, options) {
    var opts = options || {};
    var showAllSummaries = Boolean(opts.showAllSummaries);
    var expandedIds = opts.expandedIds instanceof Set ? opts.expandedIds : new Set();
    var unreadSet = opts.unreadSet instanceof Set ? opts.unreadSet : new Set();

    var tone = escapeHtml(board.tone || 'blue');
    var icon = escapeHtml(board.icon || 'radar');
    var homeHref = escapeHtml(safeUrl(board.home_url));
    var items = Array.isArray(board.items) ? board.items : [];

    var rowsHtml = items
      .map(function (item, idx) {
        var rankNum = String(idx + 1).padStart(2, '0');
        var rankClass = idx < 3 ? 'pl-item__rank pl-item__rank--top' : 'pl-item__rank';
        var itemId = String(item.id || board.id + '-' + idx);
        var isUnread = unreadSet.has(itemId);
        var hasSummary = Boolean(item.summary && String(item.summary).trim());
        var isExpanded = hasSummary && (showAllSummaries || expandedIds.has(itemId));
        var href = escapeHtml(safeUrl(item.url));

        var metaPills = '';
        if (item.badge) {
          metaPills += '<span class="pl-item__badge">' + escapeHtml(item.badge) + '</span>';
        }
        if (item.metric) {
          metaPills += '<span class="pl-item__metric">' + escapeHtml(item.metric) + '</span>';
        }

        var toggleBtn = hasSummary
          ? '<button class="pl-item__peek' +
            (isExpanded ? ' is-open' : '') +
            '" type="button" data-pl-item-toggle="' +
            escapeHtml(itemId) +
            '" aria-expanded="' +
            String(isExpanded) +
            '" aria-label="展开或收起摘要" title="查看摘要">' +
            '<span class="material-symbols-rounded" aria-hidden="true">expand_more</span>' +
            '</button>'
          : '';

        var summaryBlock = hasSummary
          ? '<p class="pl-item__summary"' +
            (isExpanded ? '' : ' hidden') +
            '>' +
            escapeHtml(item.summary) +
            '</p>'
          : '';

        return (
          '<li class="pl-item' +
          (isUnread ? ' is-unread' : '') +
          '" data-pl-item-id="' +
          escapeHtml(itemId) +
          '">' +
          '<div class="pl-item__row">' +
          '<span class="' +
          rankClass +
          '">' +
          rankNum +
          '</span>' +
          '<div class="pl-item__main">' +
          '<a class="pl-item__link" href="' +
          href +
          '" target="_blank" rel="noopener noreferrer">' +
          (isUnread ? '<i class="pl-new-dot" title="新上榜" aria-label="新上榜"></i>' : '') +
          '<span class="pl-item__title">' +
          escapeHtml(item.title) +
          '</span>' +
          '</a>' +
          (metaPills ? '<div class="pl-item__meta">' + metaPills + '</div>' : '') +
          summaryBlock +
          '</div>' +
          toggleBtn +
          '</div>' +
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
      '" data-pl-board-cat="' +
      escapeHtml(board.category) +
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
      '<p>' +
      escapeHtml(board.subtitle || '') +
      '</p>' +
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

  function formatPulseBrief(data, category) {
    if (!data || !Array.isArray(data.boards)) return '';
    var boards = filterBoards(data.boards, { category: category || 'all' });
    var lines = ['【风向速报 · ' + (data.as_of || '') + '】'];

    boards.forEach(function (board) {
      if (!board.items || !board.items.length) return;
      lines.push('');
      lines.push('▋ ' + board.name);
      board.items.slice(0, 3).forEach(function (item, idx) {
        var suffix = item.badge ? ' [' + item.badge + ']' : '';
        var metric = item.metric ? ' (' + item.metric + ')' : '';
        lines.push(idx + 1 + '. ' + item.title + suffix + metric);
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
    var gridEl = rootEl.querySelector('[data-pl-grid]');
    var emptyEl = rootEl.querySelector('[data-pl-empty]');
    var catBtns = Array.from(rootEl.querySelectorAll('[data-pl-cat]'));
    var unreadFilterBtn = rootEl.querySelector('[data-pl-unread-filter]');
    var unreadCountEl = rootEl.querySelector('[data-pl-unread-count]');
    var markReadBtn = rootEl.querySelector('[data-pl-mark-read]');
    var searchInput = rootEl.querySelector('[data-pl-search]');
    var summaryBtn = rootEl.querySelector('[data-pl-toggle-summary]');
    var summaryLabel = rootEl.querySelector('[data-pl-summary-label]');
    var copyBtn = rootEl.querySelector('[data-pl-copy-brief]');
    var copyLabel = rootEl.querySelector('[data-pl-copy-label]');
    var resetBtn = rootEl.querySelector('[data-pl-reset]');

    var storedSeen = readJsonStorage(SEEN_STORAGE_KEY);
    var allIds = collectAllItemIds(boards);
    var unreadSet = computeUnreadSet(boards, storedSeen);
    if (!Array.isArray(storedSeen) || storedSeen.length === 0) {
      writeJsonStorage(SEEN_STORAGE_KEY, mergeSeenIds([], allIds));
    }

    var state = {
      category: 'all',
      query: '',
      unreadOnly: false,
      showAllSummaries: Boolean(readJsonStorage(SUMMARY_STORAGE_KEY)),
      expandedIds: new Set()
    };

    function syncUnreadControls() {
      var count = unreadSet.size;
      if (unreadFilterBtn) {
        unreadFilterBtn.hidden = count === 0 && !state.unreadOnly;
        unreadFilterBtn.classList.toggle('is-active', state.unreadOnly);
        unreadFilterBtn.setAttribute('aria-pressed', String(state.unreadOnly));
      }
      if (unreadCountEl) unreadCountEl.textContent = String(count);
      if (markReadBtn) markReadBtn.hidden = count === 0;
    }

    function syncSummaryButton() {
      if (!summaryBtn) return;
      summaryBtn.classList.toggle('is-active', state.showAllSummaries);
      summaryBtn.setAttribute('aria-pressed', String(state.showAllSummaries));
      if (summaryLabel) {
        summaryLabel.textContent = state.showAllSummaries ? '收起摘要' : '展开摘要';
      }
    }

    function render() {
      if (!gridEl) return;
      syncUnreadControls();
      syncSummaryButton();

      var visibleBoards = filterBoards(boards, {
        category: state.category,
        query: state.query,
        unreadOnly: state.unreadOnly,
        unreadSet: unreadSet
      });

      if (visibleBoards.length === 0) {
        gridEl.innerHTML = '';
        gridEl.hidden = true;
        if (emptyEl) emptyEl.hidden = false;
        return;
      }

      gridEl.hidden = false;
      if (emptyEl) emptyEl.hidden = true;
      gridEl.innerHTML = visibleBoards
        .map(function (board) {
          return renderBoardCardHtml(board, {
            showAllSummaries: state.showAllSummaries,
            expandedIds: state.expandedIds,
            unreadSet: unreadSet
          });
        })
        .join('');
    }

    function commitAllSeen() {
      var prev = readJsonStorage(SEEN_STORAGE_KEY) || [];
      writeJsonStorage(SEEN_STORAGE_KEY, mergeSeenIds(prev, allIds));
    }

    catBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.category = btn.getAttribute('data-pl-cat') || 'all';
        catBtns.forEach(function (b) {
          var active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        render();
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

    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.query = searchInput.value || '';
        render();
      });
    }

    if (summaryBtn) {
      summaryBtn.addEventListener('click', function () {
        state.showAllSummaries = !state.showAllSummaries;
        if (!state.showAllSummaries) state.expandedIds.clear();
        writeJsonStorage(SUMMARY_STORAGE_KEY, state.showAllSummaries);
        render();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        state.category = 'all';
        state.query = '';
        state.unreadOnly = false;
        if (searchInput) searchInput.value = '';
        catBtns.forEach(function (b) {
          var active = b.getAttribute('data-pl-cat') === 'all';
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        render();
      });
    }

    if (gridEl) {
      gridEl.addEventListener('click', function (event) {
        var toggle = event.target && event.target.closest ? event.target.closest('[data-pl-item-toggle]') : null;
        if (toggle) {
          var id = toggle.getAttribute('data-pl-item-toggle');
          if (!id) return;
          if (state.showAllSummaries) {
            state.showAllSummaries = false;
            writeJsonStorage(SUMMARY_STORAGE_KEY, false);
            state.expandedIds.clear();
            boards.forEach(function (b) {
              (b.items || []).forEach(function (it) {
                if (it && it.id && it.summary && String(it.summary).trim() && String(it.id) !== id) {
                  state.expandedIds.add(String(it.id));
                }
              });
            });
          } else if (state.expandedIds.has(id)) {
            state.expandedIds.delete(id);
          } else {
            state.expandedIds.add(id);
          }
          render();
          return;
        }

        var link = event.target && event.target.closest ? event.target.closest('.pl-item__link') : null;
        if (link) {
          var li = link.closest('[data-pl-item-id]');
          var clickedId = li && li.getAttribute('data-pl-item-id');
          if (clickedId && unreadSet.has(clickedId)) {
            unreadSet.delete(clickedId);
            var prev = readJsonStorage(SEEN_STORAGE_KEY) || [];
            writeJsonStorage(SEEN_STORAGE_KEY, mergeSeenIds(prev, [clickedId]));
            li.classList.remove('is-unread');
            var dot = li.querySelector('.pl-new-dot');
            if (dot) dot.remove();
            syncUnreadControls();
          }
        }
      });
    }

    if (copyBtn) {
      var copyTimer = null;
      copyBtn.addEventListener('click', function () {
        var brief = formatPulseBrief(data, state.category);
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

    // 浏览满 5 秒后在离开页面时自动推进已读基线，下次打开只高亮真正的新上榜条目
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
    renderBoardCardHtml: renderBoardCardHtml,
    formatPulseBrief: formatPulseBrief,
    initPulsePage: initPulsePage
  };
});
