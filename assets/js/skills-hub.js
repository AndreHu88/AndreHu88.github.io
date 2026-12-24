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

  var activeCategory = 'all';

  function applyFilter() {
    var query = (searchInput && searchInput.value || '').trim().toLowerCase();
    var visibleCount = 0;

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
})();
