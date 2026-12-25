(function () {
  'use strict';

  var header = document.querySelector('[data-site-header]');
  var mobileTrigger = document.querySelector('[data-mobile-menu-trigger]');
  var mobileMenu = document.querySelector('[data-mobile-menu]');
  var navDropdowns = Array.from(document.querySelectorAll('[data-nav-dropdown]'));
  var searchDialog = document.getElementById('site-search');
  var searchInput = document.querySelector('[data-search-input]');
  var searchResults = document.querySelector('[data-search-results]');
  var searchStatus = document.querySelector('[data-search-status]');
  var searchIndexPromise;

  function closeNavDropdowns(except) {
    navDropdowns.forEach(function (dropdown) {
      if (dropdown === except) return;
      dropdown.classList.remove('is-open');
      var trigger = dropdown.querySelector('[data-nav-dropdown-trigger]');
      if (trigger) trigger.setAttribute('aria-expanded', 'false');
      if (document.activeElement && dropdown.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
    });
  }

  navDropdowns.forEach(function (dropdown) {
    var trigger = dropdown.querySelector('[data-nav-dropdown-trigger]');
    if (!trigger) return;
    trigger.addEventListener('click', function (event) {
      event.stopPropagation();
      var open = !dropdown.classList.contains('is-open');
      closeNavDropdowns(open ? dropdown : null);
      dropdown.classList.toggle('is-open', open);
      trigger.setAttribute('aria-expanded', String(open));
      if (!open && typeof trigger.blur === 'function') {
        trigger.blur();
      }
    });
  });

  if (navDropdowns.length) {
    document.addEventListener('click', function (event) {
      if (!navDropdowns.some(function (dropdown) { return dropdown.contains(event.target); })) {
        closeNavDropdowns(null);
      }
    });
  }

  if (mobileTrigger && mobileMenu) {
    mobileTrigger.addEventListener('click', function () {
      var open = header.classList.toggle('mobile-menu-open');
      mobileTrigger.setAttribute('aria-expanded', String(open));
      mobileTrigger.querySelector('.material-symbols-rounded').textContent = open ? 'close' : 'menu';
    });
  }

  function savedTheme() {
    try {
      var preference = localStorage.getItem('theme');
      return preference === 'light' || preference === 'dark' ? preference : null;
    } catch (error) {
      return null;
    }
  }

  function setupTheme() {
    var systemTheme = window.matchMedia('(prefers-color-scheme: dark)');
    var preference = savedTheme();
    var buttons = document.querySelectorAll('[data-theme-toggle]');

    function applyTheme(theme) {
      document.documentElement.dataset.theme = theme;
      buttons.forEach(function (button) {
        button.setAttribute('aria-pressed', String(theme === 'dark'));
        button.querySelector('.material-symbols-rounded').textContent = theme === 'dark' ? 'light_mode' : 'dark_mode';
      });
      var themeColor = document.querySelector('meta[name="theme-color"]');
      if (themeColor) themeColor.setAttribute('content', theme === 'dark' ? '#0B0F17' : '#F8F9FB');
    }

    applyTheme(preference || (systemTheme.matches ? 'dark' : 'light'));
    buttons.forEach(function (button) {
      button.addEventListener('click', function () {
        preference = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
        try { localStorage.setItem('theme', preference); } catch (error) { /* Keep the in-page choice when storage is blocked. */ }
        applyTheme(preference);
      });
    });
    function followSystemTheme(event) {
      if (!preference) applyTheme(event.matches ? 'dark' : 'light');
    }
    if (systemTheme.addEventListener) systemTheme.addEventListener('change', followSystemTheme);
    else systemTheme.addListener(followSystemTheme);
    window.addEventListener('storage', function (event) {
      if (event.key !== 'theme' && event.key !== null) return;
      preference = savedTheme();
      applyTheme(preference || (systemTheme.matches ? 'dark' : 'light'));
    });
  }

  function setupArticleToc(content) {
    var layout = content.closest('.article-layout');
    var headings = Array.from(content.querySelectorAll('h2, h3'));
    var containers = document.querySelectorAll('[data-article-toc], [data-article-toc-mobile]');
    if (headings.length < 2) {
      if (layout) layout.classList.add('article-layout--no-toc');
      return function () {};
    }

    // Reserve existing anchors before generating IDs for headings that lack one.
    var usedIds = new Set();
    var outsideIds = new Set();
    document.querySelectorAll('[id]').forEach(function (element) {
      usedIds.add(element.id);
      if (headings.indexOf(element) === -1) outsideIds.add(element.id);
    });
    var lists = document.querySelectorAll('[data-toc-list], [data-toc-mobile-list]');
    var links = [];
    headings.forEach(function (heading, index) {
      var baseId = heading.id || heading.textContent.trim().toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'section-' + (index + 1);
      var id = heading.id;
      if (!id || outsideIds.has(id) || document.getElementById(id) !== heading) {
        id = baseId;
        var suffix = 2;
        while (usedIds.has(id)) id = baseId + '-' + suffix++;
      }
      heading.id = id;
      usedIds.add(id);
      lists.forEach(function (list) {
        var link = document.createElement('a');
        link.href = '#' + encodeURIComponent(id);
        link.textContent = heading.textContent;
        link.className = heading.tagName === 'H2' ? 'toc-level-2' : 'toc-level-3';
        list.appendChild(link);
        links.push({ element: link, heading: heading });
      });
    });
    containers.forEach(function (container) { container.hidden = false; });

    var activeHeading;
    function updateActiveHeading() {
      var offset = (header ? header.getBoundingClientRect().height : 0) + 48;
      var current = headings[0];
      headings.forEach(function (heading) {
        if (heading.getBoundingClientRect().top <= offset) current = heading;
      });
      if (current === activeHeading) return;
      activeHeading = current;
      links.forEach(function (link) {
        var active = link.heading === current;
        link.element.classList.toggle('is-active', active);
        if (active) link.element.setAttribute('aria-current', 'location');
        else link.element.removeAttribute('aria-current');
      });
    }
    if ('IntersectionObserver' in window) {
      var observer = new IntersectionObserver(updateActiveHeading, { rootMargin: '-15% 0px -65% 0px', threshold: 0 });
      headings.forEach(function (heading) { observer.observe(heading); });
    }
    return updateActiveHeading;
  }

  function setupArticleReading() {
    var content = document.querySelector('.article-content');
    if (!content) return;
    var progress = document.querySelector('[data-reading-progress] span');
    var updateActiveHeading = setupArticleToc(content);
    var framePending = false;

    function updateReading() {
      framePending = false;
      if (progress) {
        var bounds = content.getBoundingClientRect();
        var headerHeight = header ? header.getBoundingClientRect().height : 0;
        var distance = bounds.height - window.innerHeight + headerHeight;
        var fraction = distance > 0 ? (headerHeight - bounds.top) / distance : (bounds.top <= headerHeight ? 1 : 0);
        progress.style.width = Math.min(100, Math.max(0, fraction * 100)) + '%';
      }
      updateActiveHeading();
    }
    function requestReadingUpdate() {
      if (framePending) return;
      framePending = true;
      window.requestAnimationFrame(updateReading);
    }
    window.addEventListener('scroll', requestReadingUpdate, { passive: true });
    window.addEventListener('resize', requestReadingUpdate);
    window.addEventListener('hashchange', requestReadingUpdate);
    window.addEventListener('load', requestReadingUpdate);
    if ('ResizeObserver' in window) new ResizeObserver(requestReadingUpdate).observe(content);
    requestReadingUpdate();
  }

  setupTheme();
  setupArticleReading();

  function loadSearchIndex() {
    if (searchIndexPromise) return searchIndexPromise;
    searchIndexPromise = Promise.all([
      fetch('/search.json').then(function (response) { return response.ok ? response.json() : []; }).catch(function () { return []; }),
      fetch('/book/search_plus_index.json').then(function (response) { return response.ok ? response.json() : {}; }).catch(function () { return {}; })
    ]).then(function (data) {
      var blogEntries = data[0];
      var bookEntries = Object.keys(data[1]).map(function (key) {
        var item = data[1][key];
        var path = item.url === './' ? '' : item.url;
        return { title: item.title, url: '/book/' + path, date: '', tags: item.keywords || '', body: item.body || '', source: '知识库' };
      });
      return blogEntries.concat(bookEntries);
    });
    return searchIndexPromise;
  }

  function escapeHtml(value) {
    return value.replace(/[&<>'"]/g, function (char) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char];
    });
  }

  function renderSearchResults(query, entries) {
    var keywords = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!keywords.length) {
      searchResults.innerHTML = '';
      searchStatus.textContent = '输入关键词，同时检索博客文章、知识库与工具。';
      return;
    }

    var matches = entries.filter(function (item) {
      var haystack = [item.title, item.tags, item.body].join(' ').toLowerCase();
      return keywords.every(function (keyword) { return haystack.indexOf(keyword) !== -1; });
    }).slice(0, 12);

    searchStatus.textContent = matches.length ? '找到 ' + matches.length + ' 条相关内容' : '没有找到相关内容，试试更短的关键词。';
    searchResults.innerHTML = matches.map(function (item) {
      return '<a class="search-result" href="' + encodeURI(item.url) + '">' +
        '<span class="search-result__source">' + escapeHtml(item.source) + '</span>' +
        '<strong>' + escapeHtml(item.title) + '</strong>' +
        '<span>' + escapeHtml((item.body || '').slice(0, 105)) + '</span>' +
        '<i class="material-symbols-rounded">arrow_forward</i></a>';
    }).join('');
  }

  function openSearch() {
    if (!searchDialog) return;
    searchDialog.showModal();
    loadSearchIndex().then(function (entries) {
      searchDialog._entries = entries;
      searchInput.focus();
    });
  }

  document.querySelectorAll('.js-search-open').forEach(function (button) { button.addEventListener('click', openSearch); });
  if (searchDialog) {
    searchDialog.querySelector('[data-search-close]').addEventListener('click', function () { searchDialog.close(); });
    searchDialog.addEventListener('click', function (event) { if (event.target === searchDialog) searchDialog.close(); });
    searchInput.addEventListener('input', function () { renderSearchResults(searchInput.value, searchDialog._entries || []); });
  }

  document.addEventListener('keydown', function (event) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openSearch();
    }
    if (event.key === 'Escape') {
      closeNavDropdowns(null);
      if (header && mobileTrigger) {
        header.classList.remove('mobile-menu-open');
        mobileTrigger.setAttribute('aria-expanded', 'false');
        mobileTrigger.querySelector('.material-symbols-rounded').textContent = 'menu';
      }
    }
  });

  window.addEventListener('scroll', function () {
    if (header) header.classList.toggle('is-scrolled', window.scrollY > 24);
  }, { passive: true });
})();
