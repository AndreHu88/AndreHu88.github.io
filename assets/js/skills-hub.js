(function () {
  'use strict';

  var hub = document.querySelector('[data-skills-hub]');
  if (!hub) return;

  var searchInput = hub.querySelector('[data-skill-search-input]');
  var filterButtons = Array.from(hub.querySelectorAll('[data-skill-filter]'));
  var sections = Array.from(hub.querySelectorAll('[data-skill-section]'));
  var cards = Array.from(hub.querySelectorAll('[data-skill-card]'));
  var statusEl = hub.querySelector('[data-skill-filter-status]');
  var emptyEl = hub.querySelector('[data-skills-empty]');
  var clearBtn = hub.querySelector('[data-skills-clear]');
  var spotlightEl = hub.querySelector('[data-skills-spotlight]');

  var activeCategory = 'all';
  var copyTimers = typeof WeakMap === 'function' ? new WeakMap() : null;

  function applyFilter() {
    var query = (searchInput && searchInput.value || '').trim().toLowerCase();
    var visibleCount = 0;

    if (spotlightEl) {
      spotlightEl.hidden = Boolean(query) || activeCategory !== 'all';
    }

    sections.forEach(function (section) {
      var sectionId = section.getAttribute('data-skill-section');
      var sectionCards = Array.from(section.querySelectorAll('[data-skill-card]'));
      var sectionVisible = 0;

      sectionCards.forEach(function (card) {
        var catMatch = activeCategory === 'all' || sectionId === activeCategory;
        var text = (card.getAttribute('data-skill-search') || '').toLowerCase();
        var queryMatch = !query || text.indexOf(query) !== -1;
        var show = catMatch && queryMatch;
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

    if (emptyEl) emptyEl.hidden = visibleCount > 0;
    if (statusEl) {
      statusEl.textContent = visibleCount === cards.length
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

  filterButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      activeCategory = btn.getAttribute('data-skill-filter') || 'all';
      filterButtons.forEach(function (item) {
        var active = item === btn;
        item.classList.toggle('is-active', active);
        item.setAttribute('aria-pressed', String(active));
      });
      applyFilter();
    });
  });

  if (searchInput) {
    searchInput.addEventListener('input', applyFilter);
  }

  if (clearBtn) {
    clearBtn.addEventListener('click', function () {
      activeCategory = 'all';
      if (searchInput) searchInput.value = '';
      filterButtons.forEach(function (btn) {
        var isAll = btn.getAttribute('data-skill-filter') === 'all';
        btn.classList.toggle('is-active', isAll);
        btn.setAttribute('aria-pressed', String(isAll));
      });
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
})();
