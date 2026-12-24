(function () {
  'use strict';

  var VIEW_STORAGE_KEY = 'blog.tools.view';
  var RECENT_STORAGE_KEY = 'blog.tools.recent';
  var MAX_RECENT = 6;

  var hub = document.querySelector('[data-tools-hub]');
  if (!hub) return;

  var input = hub.querySelector('[data-tool-search-input]');
  var searchClearBtn = hub.querySelector('[data-tool-search-clear]');
  var filterButtons = Array.prototype.slice.call(hub.querySelectorAll('[data-tool-filter]'));
  var viewButtons = Array.prototype.slice.call(hub.querySelectorAll('[data-tool-view]')).filter(function (el) {
    return el && typeof el.getAttribute === 'function' && el.getAttribute('data-tool-view');
  });
  var featuredToggleBtn = hub.querySelector('[data-tool-featured-toggle]');
  var localToggleBtn = hub.querySelector('[data-tool-local-toggle]');
  var categorySections = Array.prototype.slice.call(hub.querySelectorAll('.tool-category'));
  var status = hub.querySelector('[data-tool-filter-status]');
  var empty = hub.querySelector('[data-tools-empty]');
  var clearBtn = hub.querySelector('[data-tools-clear]');
  var recentCard = hub.querySelector('[data-tool-recent-card]');
  var recentTitle = hub.querySelector('[data-tool-recent-title]');
  var recentSub = hub.querySelector('[data-tool-recent-sub]');
  var recentBar = hub.querySelector('[data-tools-recent-bar]');
  var recentList = hub.querySelector('[data-tools-recent-list]');
  var recentClearBtn = hub.querySelector('[data-tools-recent-clear]');

  var activeCategory = 'all';
  var onlyFeatured = false;
  var onlyLocal = false;
  var activeView = 'grid';
  var kbdIndex = -1;

  function safeStorageGet(key) {
    try {
      return typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem(key) : null;
    } catch (e) {
      return null;
    }
  }

  function safeStorageSet(key, value) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(key, value);
      }
    } catch (e) {
      // ignore storage quota/privacy errors
    }
  }

  function safeStorageRemove(key) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(key);
      }
    } catch (e) {
      // ignore
    }
  }

  function normalized(value) {
    return String(value || '').trim().toLocaleLowerCase('zh-CN');
  }

  function prefersReducedMotion() {
    return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function cardMatches(card, query) {
    var inCategory = activeCategory === 'all' || card.getAttribute('data-tool-category') === activeCategory;
    if (!inCategory) return false;
    if (onlyFeatured && card.getAttribute('data-tool-featured') !== 'true') return false;
    if (onlyLocal && card.getAttribute('data-tool-networked') === 'true') return false;
    return !query || normalized(card.getAttribute('data-tool-search')).indexOf(query) !== -1;
  }

  function getVisibleCards() {
    return Array.prototype.slice.call(hub.querySelectorAll('[data-tool-card]')).filter(function (card) {
      return !card.hidden;
    });
  }

  function clearKbdHighlight() {
    Array.prototype.forEach.call(hub.querySelectorAll('[data-tool-card].is-kbd-active'), function (card) {
      if (card && card.classList && typeof card.classList.remove === 'function') {
        card.classList.remove('is-kbd-active');
      }
    });
    kbdIndex = -1;
  }

  function setKbdHighlight(nextIndex) {
    var visible = getVisibleCards();
    clearKbdHighlight();
    if (!visible.length) return;
    if (nextIndex < 0) nextIndex = visible.length - 1;
    if (nextIndex >= visible.length) nextIndex = 0;
    kbdIndex = nextIndex;
    var target = visible[kbdIndex];
    target.classList.add('is-kbd-active');
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'nearest' });
    }
  }

  function scrollToActiveCategory() {
    if (activeCategory === 'all') return;
    var target = hub.querySelector('[data-tool-section="' + activeCategory + '"]');
    if (!target || target.hidden) return;
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
    }
  }

  function setView(view, persist) {
    activeView = view === 'compact' ? 'compact' : 'grid';
    if (typeof hub.setAttribute === 'function') {
      hub.setAttribute('data-view', activeView);
    }
    viewButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-tool-view') === activeView;
      if (btn.classList && typeof btn.classList.toggle === 'function') {
        btn.classList.toggle('is-active', active);
      }
      if (typeof btn.setAttribute === 'function') {
        btn.setAttribute('aria-pressed', String(active));
      }
    });
    if (persist) {
      safeStorageSet(VIEW_STORAGE_KEY, activeView);
    }
  }

  function syncToggleStates() {
    if (featuredToggleBtn) {
      featuredToggleBtn.classList.toggle('is-active', onlyFeatured);
      featuredToggleBtn.setAttribute('aria-pressed', String(onlyFeatured));
    }
    if (localToggleBtn) {
      localToggleBtn.classList.toggle('is-active', onlyLocal);
      localToggleBtn.setAttribute('aria-pressed', String(onlyLocal));
    }
    if (searchClearBtn && input) {
      searchClearBtn.hidden = !input.value;
    }
  }

  function applyFilters() {
    var query = normalized(input ? input.value : '');
    var visibleCount = 0;
    clearKbdHighlight();

    categorySections.forEach(function (section) {
      var sectionCount = 0;
      Array.prototype.forEach.call(section.querySelectorAll('[data-tool-card]'), function (card) {
        var visible = cardMatches(card, query);
        card.hidden = !visible;
        if (visible) {
          sectionCount += 1;
          visibleCount += 1;
        }
      });
      section.hidden = sectionCount === 0;
      var count = section.querySelector('[data-category-count]');
      if (count) count.textContent = sectionCount + ' 个工具';
    });

    if (empty) empty.hidden = visibleCount !== 0;

    if (status) {
      var tags = [];
      if (onlyFeatured) tags.push('精选');
      if (onlyLocal) tags.push('纯本地');
      var prefix = tags.length ? tags.join(' · ') + ' · ' : '';
      status.textContent = visibleCount ? prefix + '找到 ' + visibleCount + ' 个工具' : '没有匹配的工具';
    }
    syncToggleStates();
  }

  function readRecentTools() {
    var raw = safeStorageGet(RECENT_STORAGE_KEY);
    if (!raw) return [];
    try {
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(function (item) {
        return item && item.slug && item.title && item.url;
      }).slice(0, MAX_RECENT) : [];
    } catch (e) {
      return [];
    }
  }

  function recordRecentTool(item) {
    if (!item || !item.slug || !item.title || !item.url) return;
    var list = readRecentTools().filter(function (entry) {
      return entry.slug !== item.slug;
    });
    list.unshift({
      slug: item.slug,
      title: item.title,
      icon: item.icon || 'build',
      category: item.category || 'developer',
      url: item.url
    });
    safeStorageSet(RECENT_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
  }

  function renderRecentTools() {
    var list = readRecentTools();
    if (!list.length) {
      if (recentBar) recentBar.hidden = true;
      if (recentTitle) recentTitle.textContent = '随开随用';
      if (recentSub) recentSub.textContent = '打开任意工具后自动记录到本地';
      if (recentCard) recentCard.setAttribute('href', '#tools-catalog');
      return;
    }

    var latest = list[0];
    if (recentTitle) recentTitle.textContent = latest.title;
    if (recentSub) recentSub.textContent = '最近访问 · 共 ' + list.length + ' 条本地记录';
    if (recentCard) recentCard.setAttribute('href', latest.url);

    if (recentBar && recentList) {
      recentList.innerHTML = '';
      list.forEach(function (item) {
        var link = document.createElement('a');
        link.className = 'tools-recent-chip';
        link.setAttribute('href', item.url);
        link.setAttribute('data-tone', item.category || 'developer');

        var iconEl = document.createElement('span');
        iconEl.className = 'material-symbols-rounded';
        iconEl.setAttribute('aria-hidden', 'true');
        iconEl.textContent = item.icon || 'build';

        var textEl = document.createElement('span');
        textEl.textContent = item.title;

        link.appendChild(iconEl);
        link.appendChild(textEl);
        recentList.appendChild(link);
      });
      recentBar.hidden = false;
    }
  }

  function bindSpotlight() {
    if (prefersReducedMotion() || typeof hub.addEventListener !== 'function') return;
    hub.addEventListener('pointermove', function (event) {
      if (event.pointerType === 'touch') return;
      var target = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('.tool-card, .telemetry-card')
        : null;
      if (!target || typeof target.getBoundingClientRect !== 'function') return;
      var rect = target.getBoundingClientRect();
      target.style.setProperty('--mx', (event.clientX - rect.left).toFixed(1) + 'px');
      target.style.setProperty('--my', (event.clientY - rect.top).toFixed(1) + 'px');
    });
  }

  function isEditableTarget(el) {
    if (!el) return false;
    var tag = el.tagName ? el.tagName.toUpperCase() : '';
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  function handleSearchKeydown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setKbdHighlight(kbdIndex + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setKbdHighlight(kbdIndex - 1);
    } else if (event.key === 'Enter') {
      var visible = getVisibleCards();
      if (!visible.length) return;
      var chosen = kbdIndex >= 0 && visible[kbdIndex] ? visible[kbdIndex] : visible[0];
      if (chosen && chosen.getAttribute('href')) {
        event.preventDefault();
        chosen.click();
      }
    } else if (event.key === 'Escape') {
      if (input.value) {
        event.preventDefault();
        input.value = '';
        applyFilters();
      } else {
        clearKbdHighlight();
        if (typeof input.blur === 'function') input.blur();
      }
    }
  }

  if (input && typeof input.addEventListener === 'function') {
    input.addEventListener('input', applyFilters);
  }

  if (searchClearBtn && input) {
    searchClearBtn.addEventListener('click', function () {
      input.value = '';
      applyFilters();
      input.focus();
    });
  }

  filterButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      activeCategory = button.getAttribute('data-tool-filter');
      filterButtons.forEach(function (item) {
        var active = item === button;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      applyFilters();
      scrollToActiveCategory();
    });
  });

  viewButtons.forEach(function (button) {
    if (typeof button.addEventListener === 'function') {
      button.addEventListener('click', function () {
        setView(button.getAttribute('data-tool-view'), true);
      });
    }
  });

  if (featuredToggleBtn) {
    featuredToggleBtn.addEventListener('click', function () {
      onlyFeatured = !onlyFeatured;
      applyFilters();
    });
  }

  if (localToggleBtn) {
    localToggleBtn.addEventListener('click', function () {
      onlyLocal = !onlyLocal;
      applyFilters();
    });
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      if (input) input.value = '';
      onlyFeatured = false;
      onlyLocal = false;
      if (filterButtons[0]) {
        filterButtons[0].click();
      } else {
        activeCategory = 'all';
        applyFilters();
      }
      if (input) input.focus();
    });
  }

  if (recentClearBtn) {
    recentClearBtn.addEventListener('click', function () {
      safeStorageRemove(RECENT_STORAGE_KEY);
      renderRecentTools();
    });
  }

  if (typeof hub.addEventListener === 'function') {
    hub.addEventListener('click', function (event) {
      var card = event.target && typeof event.target.closest === 'function'
        ? event.target.closest('[data-tool-card]')
        : null;
      if (!card) return;
      recordRecentTool({
        slug: card.getAttribute('data-tool-slug'),
        title: card.getAttribute('data-tool-title'),
        icon: card.getAttribute('data-tool-icon'),
        category: card.getAttribute('data-tool-category'),
        url: card.getAttribute('href')
      });
    });
  }

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', function (event) {
      if (!input) return;
      if (event.target === input) {
        handleSearchKeydown(event);
        return;
      }
      var key = event.key;
      if (key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey && !isEditableTarget(event.target)) {
        event.preventDefault();
        if (typeof event.stopPropagation === 'function') event.stopPropagation();
        var focusSearch = function () {
          input.focus();
          if (typeof input.select === 'function') input.select();
        };
        if (typeof setTimeout === 'function') {
          setTimeout(focusSearch, 0);
        } else {
          focusSearch();
        }
      }
    });
  }

  var savedView = safeStorageGet(VIEW_STORAGE_KEY);
  setView(savedView === 'compact' ? 'compact' : 'grid', false);
  renderRecentTools();
  syncToggleStates();
  bindSpotlight();
}());
