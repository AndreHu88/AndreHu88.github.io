(function () {
  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        resolve();
      } catch (err) {
        reject(err);
      }
    });
  }

  function buildSparklineSvg(weeklyHistory) {
    const entries = Object.entries(weeklyHistory || {}).sort((a, b) => a[0].localeCompare(b[0]));
    const values = entries.map(([, v]) => Number(v) || 0);
    const width = 68;
    const height = 24;

    if (values.length === 0) {
      return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><line x1="2" y1="18" x2="${width - 2}" y2="18" stroke="currentColor" stroke-opacity="0.25" stroke-width="1.5" stroke-dasharray="2 3"/></svg>`;
    }

    if (values.length === 1) {
      const y = values[0] > 0 ? 10 : 18;
      return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><line x1="4" y1="${y}" x2="${width - 10}" y2="${y}" stroke="currentColor" stroke-opacity="0.35" stroke-width="1.5" stroke-dasharray="3 3"/><circle cx="${width - 6}" cy="${y}" r="3" fill="currentColor"/></svg>`;
    }

    const max = Math.max(...values, 1);
    const min = Math.min(...values, 0);
    const span = Math.max(max - min, 1);
    const pts = values.map((v, idx) => {
      const x = Number((4 + (idx / (values.length - 1)) * (width - 8)).toFixed(1));
      const y = Number((height - 4 - ((v - min) / span) * (height - 8)).toFixed(1));
      return [x, y];
    });
    const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0]} ${p[1]}`).join(' ');
    const last = pts[pts.length - 1];
    return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="2.6" fill="currentColor"/></svg>`;
  }

  function initAiJargon(root) {
    const grid = root.querySelector('[data-jargon-grid]');
    if (!grid) return;

    const cards = Array.from(grid.querySelectorAll('[data-jargon-card]'));
    const searchInput = root.querySelector('[data-jargon-search]');
    const visibleCountEl = root.querySelector('[data-jargon-visible-count]');
    const emptyEl = root.querySelector('[data-jargon-empty]');
    const categoryGroup = root.querySelector('[data-jargon-category-group]');
    const sortGroup = root.querySelector('[data-jargon-sort-group]');
    const modeGroup = root.querySelector('[data-jargon-mode-group]');
    const randomBtn = root.querySelector('[data-jargon-random]');
    const toastEl = root.querySelector('[data-jargon-toast]');

    let activeCategory = 'all';
    let activeSort = 'hot';
    let toastTimer = null;

    // Hydrate sparklines from radar JSON
    const radarEl = root.querySelector('#ai-jargon-radar-data');
    if (radarEl) {
      try {
        const termsMeta = JSON.parse(radarEl.textContent || '{}');
        root.querySelectorAll('[data-sparkline-id]').forEach((slot) => {
          const id = slot.getAttribute('data-sparkline-id');
          const history = termsMeta[id]?.weekly_history || {};
          slot.innerHTML = buildSparklineSvg(history);
        });
      } catch {
        // Ignore malformed inline JSON
      }
    }

    function showToast(msg) {
      if (!toastEl) return;
      toastEl.textContent = msg;
      toastEl.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => {
        toastEl.hidden = true;
      }, 2400);
    }

    function sortCards(list) {
      const sorted = [...list];
      sorted.sort((a, b) => {
        const mA = Number(a.dataset.mentions) || 0;
        const mB = Number(b.dataset.mentions) || 0;
        const dA = Number(a.dataset.delta);
        const dB = Number(b.dataset.delta);
        const hA = Number(a.dataset.hype) || 0;
        const hB = Number(b.dataset.hype) || 0;
        const tA = a.dataset.term || '';
        const tB = b.dataset.term || '';

        if (activeSort === 'rising') {
          return dB - dA || mB - mA || hB - hA || tA.localeCompare(tB);
        }
        if (activeSort === 'hype') {
          return hB - hA || mB - mA || tA.localeCompare(tB);
        }
        if (activeSort === 'alpha') {
          return tA.localeCompare(tB);
        }
        // default: hot
        return mB - mA || hB - hA || tA.localeCompare(tB);
      });
      return sorted;
    }

    function applyFilterAndSort() {
      const query = (searchInput?.value || '').trim().toLowerCase();
      const sorted = sortCards(cards);
      let visible = 0;

      const frag = document.createDocumentFragment();
      for (const card of sorted) {
        const matchesCat = activeCategory === 'all' || card.dataset.category === activeCategory;
        const matchesQuery = !query || (card.dataset.search || '').includes(query);
        const show = matchesCat && matchesQuery;
        card.hidden = !show;
        if (show) visible += 1;
        frag.appendChild(card);
      }
      grid.appendChild(frag);

      if (visibleCountEl) visibleCountEl.textContent = String(visible);
      if (emptyEl) emptyEl.hidden = visible > 0;
    }

    function focusCard(card) {
      if (!card) return;
      if (card.hidden) {
        activeCategory = 'all';
        if (searchInput) searchInput.value = '';
        if (categoryGroup) {
          categoryGroup.querySelectorAll('[data-jargon-category]').forEach((btn) => {
            const isAll = btn.getAttribute('data-jargon-category') === 'all';
            btn.classList.toggle('is-active', isAll);
            btn.setAttribute('aria-pressed', isAll ? 'true' : 'false');
          });
        }
        applyFilterAndSort();
      }
      cards.forEach((c) => c.classList.remove('is-spotlight'));
      card.classList.add('is-spotlight');
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => card.classList.remove('is-spotlight'), 2600);
    }

    if (searchInput) {
      searchInput.addEventListener('input', applyFilterAndSort);
    }

    if (categoryGroup) {
      categoryGroup.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-jargon-category]');
        if (!btn) return;
        activeCategory = btn.getAttribute('data-jargon-category') || 'all';
        categoryGroup.querySelectorAll('[data-jargon-category]').forEach((item) => {
          const on = item === btn;
          item.classList.toggle('is-active', on);
          item.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        applyFilterAndSort();
      });
    }

    if (sortGroup) {
      sortGroup.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-jargon-sort]');
        if (!btn) return;
        activeSort = btn.getAttribute('data-jargon-sort') || 'hot';
        sortGroup.querySelectorAll('[data-jargon-sort]').forEach((item) => {
          const on = item === btn;
          item.classList.toggle('is-active', on);
          item.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        applyFilterAndSort();
      });
    }

    if (modeGroup) {
      modeGroup.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-jargon-mode]');
        if (!btn) return;
        const mode = btn.getAttribute('data-jargon-mode') || 'dual';
        root.classList.toggle('is-human-only', mode === 'human');
        modeGroup.querySelectorAll('[data-jargon-mode]').forEach((item) => {
          const on = item === btn;
          item.classList.toggle('is-active', on);
          item.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
      });
    }

    if (randomBtn) {
      randomBtn.addEventListener('click', () => {
        const visibleCards = cards.filter((c) => !c.hidden);
        const pool = visibleCards.length > 0 ? visibleCards : cards;
        const pick = pool[Math.floor(Math.random() * pool.length)];
        if (pick) {
          focusCard(pick);
          showToast(`今日抽签：${pick.dataset.zh || pick.dataset.term}`);
        }
      });
    }

    root.querySelectorAll('[data-jump-term]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-jump-term');
        const target = cards.find((c) => c.dataset.id === id);
        if (target) focusCard(target);
      });
    });

    grid.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-copy-quote]');
      if (!btn) return;
      const card = btn.closest('[data-jargon-card]');
      if (!card) return;
      const quote = `【AI 黑话翻译】${card.dataset.term}（${card.dataset.zh}）→ 说人话：${card.dataset.human}`;
      copyText(quote)
        .then(() => showToast(`已复制「${card.dataset.zh}」说人话金句`))
        .catch(() => showToast('复制失败，请手动选中复制'));
    });

    applyFilterAndSort();

    // Support direct hash navigation from ⌘K search (e.g. /models/jargon/#mcp)
    const initialHash = (window.location.hash || '').replace(/^#/, '');
    if (initialHash) {
      const target = cards.find((c) => c.dataset.id === initialHash);
      if (target) {
        setTimeout(() => focusCard(target), 80);
      }
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const root = document.querySelector('[data-ai-jargon-app]');
    if (root) initAiJargon(root);
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { buildSparklineSvg, initAiJargon };
  }
})();
