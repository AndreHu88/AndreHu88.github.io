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

  var cockpitBar = document.querySelector('[data-cockpit-bar]');
  if (cockpitBar) {
    var cockpitTrack = cockpitBar.querySelector('.cockpit-bar__inner');
    var cockpitActive = cockpitBar.querySelector('.cockpit-bar__item.is-active');
    if (cockpitTrack && cockpitActive && cockpitTrack.scrollWidth > cockpitTrack.clientWidth + 4 && typeof cockpitActive.scrollIntoView === 'function') {
      cockpitActive.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' });
    }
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
    searchIndexPromise = fetch('/search.json')
      .then(function (response) { return response.ok ? response.json() : []; })
      .catch(function () { return []; });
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

    searchStatus.textContent = matches.length ? '找到 ' + matches.length + ' 条相关内容（↑↓ 选择，Enter 打开）' : '没有找到相关内容，试试更短的关键词。';
    searchResults.innerHTML = matches.map(function (item, idx) {
      return '<a class="search-result' + (idx === 0 ? ' is-selected' : '') + '" href="' + encodeURI(item.url) + '">' +
        '<span class="search-result__source">' + escapeHtml(item.source) + '</span>' +
        '<strong>' + escapeHtml(item.title) + '</strong>' +
        '<span>' + escapeHtml((item.body || '').slice(0, 105)) + '</span>' +
        '<i class="material-symbols-rounded">arrow_forward</i></a>';
    }).join('');
  }

  function moveSearchSelection(delta) {
    if (!searchResults) return;
    var items = Array.from(searchResults.querySelectorAll('.search-result'));
    if (!items.length) return;
    var currentIndex = items.findIndex(function (el) { return el.classList.contains('is-selected'); });
    var nextIndex = currentIndex === -1 ? 0 : (currentIndex + delta + items.length) % items.length;
    items.forEach(function (el, idx) { el.classList.toggle('is-selected', idx === nextIndex); });
    if (typeof items[nextIndex].scrollIntoView === 'function') {
      items[nextIndex].scrollIntoView({ block: 'nearest' });
    }
  }

  function openSearch() {
    if (!searchDialog) return;
    searchDialog.showModal();
    loadSearchIndex().then(function (entries) {
      searchDialog._entries = entries;
      searchInput.focus();
    });
  }

  function prefetchSearchIndex() {
    if (!searchDialog || searchIndexPromise) return;
    loadSearchIndex().then(function (entries) {
      searchDialog._entries = entries;
    });
  }

  function isEditableTarget(target) {
    if (!target) return false;
    var tag = String(target.tagName || '').toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target.isContentEditable);
  }

  document.querySelectorAll('.js-search-open').forEach(function (button) {
    button.addEventListener('click', openSearch);
    button.addEventListener('pointerenter', prefetchSearchIndex, { once: true, passive: true });
    button.addEventListener('focus', prefetchSearchIndex, { once: true });
  });
  if (searchDialog) {
    searchDialog.querySelector('[data-search-close]').addEventListener('click', function () { searchDialog.close(); });
    searchDialog.addEventListener('click', function (event) { if (event.target === searchDialog) searchDialog.close(); });
    searchInput.addEventListener('input', function () { renderSearchResults(searchInput.value, searchDialog._entries || []); });
    searchInput.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && searchDialog.open) {
        event.preventDefault();
        searchDialog.close();
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        moveSearchSelection(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        moveSearchSelection(-1);
      } else if (event.key === 'Enter' && searchResults) {
        var selected = searchResults.querySelector('.search-result.is-selected') || searchResults.querySelector('.search-result');
        if (selected && selected.href) {
          event.preventDefault();
          window.location.href = selected.href;
        }
      }
    });
  }

  document.addEventListener('keydown', function (event) {
    if ((event.metaKey || event.ctrlKey) && event.key && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      openSearch();
    } else if (event.key === '/' && !event.metaKey && !event.ctrlKey && !event.altKey && !isEditableTarget(event.target) && (!searchDialog || !searchDialog.open)) {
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

  function setupSpotlightCards() {
    if (!window.matchMedia || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    var activeCard = null;
    var pending = false;
    var lastX = 0;
    var lastY = 0;

    function applySpotlight() {
      pending = false;
      if (!activeCard) return;
      var rect = activeCard.getBoundingClientRect();
      activeCard.style.setProperty('--mx', (lastX - rect.left) + 'px');
      activeCard.style.setProperty('--my', (lastY - rect.top) + 'px');
    }

    document.addEventListener('pointermove', function (event) {
      var card = event.target && event.target.closest ? event.target.closest('[data-spotlight]') : null;
      if (!card) {
        activeCard = null;
        return;
      }
      activeCard = card;
      lastX = event.clientX;
      lastY = event.clientY;
      if (!pending) {
        pending = true;
        window.requestAnimationFrame(applySpotlight);
      }
    }, { passive: true });
  }

  function setupRevealAnimations() {
    var nodes = Array.from(document.querySelectorAll('[data-reveal]'));
    if (!nodes.length) return;
    if (!('IntersectionObserver' in window) || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      nodes.forEach(function (node) { node.classList.add('is-revealed'); });
      return;
    }
    document.documentElement.classList.add('js-reveal-ready');
    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -40px 0px', threshold: 0.04 });
    nodes.forEach(function (node) { observer.observe(node); });
  }

  function detectCodeLanguage(pre) {
    var container = pre.closest('[class*="language-"]') || pre.querySelector('code[class*="language-"]');
    if (!container || !container.className) return 'code';
    var match = String(container.className).match(/language-([a-z0-9_+-]+)/i);
    return match ? match[1].toLowerCase() : 'code';
  }

  function setupCodeCopy() {
    var content = document.querySelector('.article-content');
    if (!content || typeof content.querySelectorAll !== 'function') return;
    var blocks = Array.from(content.querySelectorAll('pre'));
    blocks.forEach(function (pre) {
      if (!pre || String(pre.tagName || '').toUpperCase() !== 'PRE' || typeof pre.closest !== 'function' || pre.closest('.code-block-shell')) return;
      var codeEl = pre.querySelector('code') || pre;
      var shell = document.createElement('div');
      shell.className = 'code-block-shell';

      var bar = document.createElement('div');
      bar.className = 'code-block-shell__bar';

      var lang = document.createElement('span');
      lang.className = 'code-block-shell__lang';
      lang.innerHTML = '<span class="code-block-shell__dots" aria-hidden="true"><i></i><i></i><i></i></span>' + escapeHtml(detectCodeLanguage(pre));

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'code-block-shell__copy';
      btn.setAttribute('aria-label', '复制代码');
      btn.innerHTML = '<span class="material-symbols-rounded" aria-hidden="true">content_copy</span><span>复制</span>';

      var resetTimer = null;
      btn.addEventListener('click', function () {
        var text = codeEl.textContent || '';
        function markCopied() {
          btn.classList.add('is-copied');
          btn.innerHTML = '<span class="material-symbols-rounded" aria-hidden="true">check</span><span>已复制</span>';
          if (resetTimer) window.clearTimeout(resetTimer);
          resetTimer = window.setTimeout(function () {
            btn.classList.remove('is-copied');
            btn.innerHTML = '<span class="material-symbols-rounded" aria-hidden="true">content_copy</span><span>复制</span>';
          }, 1800);
        }
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(markCopied).catch(function () { /* noop */ });
        } else {
          try {
            var area = document.createElement('textarea');
            area.value = text;
            area.style.position = 'fixed';
            area.style.opacity = '0';
            document.body.appendChild(area);
            area.select();
            document.execCommand('copy');
            document.body.removeChild(area);
            markCopied();
          } catch (error) { /* noop */ }
        }
      });

      bar.appendChild(lang);
      bar.appendChild(btn);

      var target = pre.closest('.highlighter-rouge') || pre.parentElement && pre.parentElement.classList.contains('highlight') ? pre.closest('.highlighter-rouge') || pre.parentElement : pre;
      if (target && target.parentNode) {
        target.parentNode.insertBefore(shell, target);
        shell.appendChild(bar);
        shell.appendChild(target);
      }
    });
  }

  function setupArticleImages() {
    var content = document.querySelector('.article-content');
    if (!content || typeof content.querySelectorAll !== 'function') return;
    Array.from(content.querySelectorAll('img')).forEach(function (img, idx) {
      if (!img || String(img.tagName || '').toUpperCase() !== 'IMG') return;
      if (!img.getAttribute || !img.getAttribute('decoding')) img.setAttribute('decoding', 'async');
      if (idx > 0 && (!img.getAttribute || !img.getAttribute('loading'))) img.setAttribute('loading', 'lazy');
    });
  }

  function setupOnDemandComments() {
    var loadBtn = document.querySelector('[data-load-disqus]');
    var thread = document.getElementById('disqus_thread');
    var prompt = document.querySelector('[data-comments-prompt]');
    if (!loadBtn || !thread) return;
    var loaded = false;

    loadBtn.addEventListener('click', function () {
      if (loaded) return;
      var shortname = loadBtn.getAttribute('data-load-disqus');
      if (!shortname || !/^[a-zA-Z0-9_-]+$/.test(shortname)) return;
      loaded = true;
      loadBtn.disabled = true;
      var label = loadBtn.querySelector('span:last-child');
      if (label) label.textContent = '正在加载评论…';
      thread.hidden = false;

      var script = document.createElement('script');
      script.async = true;
      script.src = 'https://' + shortname + '.disqus.com/embed.js';
      script.setAttribute('data-timestamp', String(Date.now()));
      script.onload = function () {
        if (prompt) prompt.hidden = true;
      };
      script.onerror = function () {
        loaded = false;
        loadBtn.disabled = false;
        if (label) label.textContent = '加载失败（网络受限），点击重试';
      };
      (document.head || document.body).appendChild(script);
    });
  }

  function setupScrollChrome() {
    var backToTop = document.querySelector('[data-back-to-top]');
    var lastScrolled = null;
    var lastShowTop = null;

    function updateChrome() {
      var y = window.scrollY || 0;
      var scrolled = y > 24;
      if (header && scrolled !== lastScrolled) {
        lastScrolled = scrolled;
        header.classList.toggle('is-scrolled', scrolled);
      }
      var showTop = y >= 520;
      if (backToTop && showTop !== lastShowTop) {
        lastShowTop = showTop;
        backToTop.hidden = !showTop;
      }
    }

    if (backToTop) {
      backToTop.addEventListener('click', function () {
        var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (typeof window.scrollTo === 'function') {
          window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
        }
      });
    }

    updateChrome();
    window.addEventListener('scroll', updateChrome, { passive: true });
  }

  setupSpotlightCards();
  setupRevealAnimations();
  setupCodeCopy();
  setupArticleImages();
  setupOnDemandComments();
  setupScrollChrome();
})();
