(function () {
  'use strict';

  var hub = document.querySelector('[data-topics-hub]');
  if (!hub) return;

  var viewButtons = Array.from(hub.querySelectorAll('[data-topics-view]'));
  var viewPanels = Array.from(hub.querySelectorAll('[data-topics-panel]'));
  var domainButtons = Array.from(hub.querySelectorAll('[data-domain-tab]'));
  var domainPanes = Array.from(hub.querySelectorAll('[data-domain-pane]'));
  var domainOutlines = Array.from(hub.querySelectorAll('[data-domain-outline]'));

  var searchInput = hub.querySelector('[data-kb-search]');
  var searchClear = hub.querySelector('[data-kb-search-clear]');
  var searchReset = hub.querySelector('[data-kb-search-reset]');
  var searchPanel = hub.querySelector('[data-kb-search-panel]');
  var searchStatus = hub.querySelector('[data-kb-search-status]');
  var searchResults = hub.querySelector('[data-kb-search-results]');

  var domainKeys = domainButtons.map(function (btn) {
    return btn.getAttribute('data-domain-tab');
  });

  var kbItems = Array.from(hub.querySelectorAll('[data-kb-item]')).map(function (el) {
    var title = el.getAttribute('data-title') || el.textContent.trim();
    var domain = el.getAttribute('data-domain') || '';
    var section = el.getAttribute('data-section') || '';
    var tone = el.getAttribute('data-tone') || '';
    var meta = el.getAttribute('data-meta') || '';
    return {
      href: el.getAttribute('href'),
      title: title,
      domain: domain,
      section: section,
      tone: tone,
      meta: meta,
      haystack: (title + ' ' + domain + ' ' + section).toLowerCase()
    };
  });

  var currentView = 'domains';

  function escapeHtml(value) {
    return String(value).replace(/[&<>'"]/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char];
    });
  }

  function clearSearch() {
    if (searchInput) searchInput.value = '';
    if (searchClear) searchClear.hidden = true;
    if (searchPanel) searchPanel.hidden = true;
    viewPanels.forEach(function (panel) {
      panel.hidden = panel.getAttribute('data-topics-panel') !== currentView;
    });
  }

  function renderSearch(query) {
    var trimmed = query.trim();
    if (searchClear) searchClear.hidden = !trimmed;
    if (!trimmed) {
      clearSearch();
      return;
    }

    var terms = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
    var matches = kbItems.filter(function (item) {
      return terms.every(function (term) {
        return item.haystack.indexOf(term) !== -1;
      });
    });

    viewPanels.forEach(function (panel) { panel.hidden = true; });
    if (searchPanel) searchPanel.hidden = false;
    if (searchStatus) {
      searchStatus.textContent = matches.length
        ? '找到 ' + matches.length + ' 篇相关文档'
        : '未找到匹配文档，试试更简短的关键词';
    }
    if (!searchResults) return;

    if (!matches.length) {
      searchResults.innerHTML = '<div class="kb-search-panel__empty">没有找到与「' + escapeHtml(trimmed) + '」匹配的文档。</div>';
      return;
    }

    searchResults.innerHTML = matches.map(function (item, idx) {
      var num = idx + 1 < 10 ? '0' + (idx + 1) : String(idx + 1);
      return '<a class="kb-index-row" href="' + encodeURI(item.href) + '" data-tone="' + escapeHtml(item.tone) + '">' +
        '<span class="kb-index-row__num">' + num + '</span>' +
        '<span class="kb-index-row__title">' + escapeHtml(item.title) + '</span>' +
        '<span class="kb-index-row__badge">' + escapeHtml(item.domain) + ' · ' + escapeHtml(item.section) + '</span>' +
        '<span class="kb-index-row__meta">' + escapeHtml(item.meta) + '</span>' +
        '<span class="kb-index-row__arrow material-symbols-rounded" aria-hidden="true">arrow_forward</span>' +
      '</a>';
    }).join('');
  }

  function activateView(viewName, updateHash) {
    currentView = viewName;
    if (searchInput && searchInput.value) clearSearch();
    viewButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-topics-view') === viewName;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    viewPanels.forEach(function (panel) {
      panel.hidden = panel.getAttribute('data-topics-panel') !== viewName;
    });
    if (updateHash && window.history && window.history.replaceState) {
      var hash = viewName === 'domains' ? '' : '#' + viewName;
      window.history.replaceState(null, '', window.location.pathname + window.location.search + hash);
    }
  }

  function activateDomain(domainKey, updateHash) {
    if (domainKeys.indexOf(domainKey) === -1) return;
    activateView('domains', false);
    domainButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-domain-tab') === domainKey;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-expanded', String(active));
    });
    domainOutlines.forEach(function (outline) {
      outline.hidden = outline.getAttribute('data-domain-outline') !== domainKey;
    });
    domainPanes.forEach(function (pane) {
      pane.hidden = pane.getAttribute('data-domain-pane') !== domainKey;
    });
    if (updateHash && window.history && window.history.replaceState) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search + '#' + domainKey);
    }
  }

  function syncFromHash() {
    var raw = (window.location.hash || '').replace(/^#/, '');
    if (!raw) return;
    if (raw === 'pathways' || raw === 'checklists' || raw === 'domains') {
      activateView(raw, false);
      return;
    }
    if (domainKeys.indexOf(raw) !== -1) {
      activateDomain(raw, false);
      return;
    }
    var matchedDomain = domainKeys.find(function (key) {
      return raw.indexOf(key + '-') === 0;
    });
    if (matchedDomain) {
      activateDomain(matchedDomain, false);
      var target = document.getElementById(raw);
      if (target) {
        setTimeout(function () {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 40);
      }
    }
  }

  viewButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activateView(btn.getAttribute('data-topics-view'), true);
    });
  });

  domainButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activateDomain(btn.getAttribute('data-domain-tab'), true);
    });
  });

  if (searchInput) {
    searchInput.addEventListener('input', function () {
      renderSearch(searchInput.value);
    });
    searchInput.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && searchInput.value) {
        event.preventDefault();
        clearSearch();
      }
    });
  }

  if (searchClear) searchClear.addEventListener('click', function () { clearSearch(); if (searchInput) searchInput.focus(); });
  if (searchReset) searchReset.addEventListener('click', function () { clearSearch(); if (searchInput) searchInput.focus(); });

  window.addEventListener('hashchange', syncFromHash);
  syncFromHash();
})();
