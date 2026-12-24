(function () {
  'use strict';

  var root = document.querySelector('[data-ai-catalog-app]');
  var payloadEl = document.querySelector('[data-ai-models-payload]');
  var engine = window.JackAiModelsEngine;
  if (!root || !payloadEl || !engine) return;

  var payload;
  try {
    payload = JSON.parse(payloadEl.textContent || '{}');
  } catch (error) {
    return;
  }

  var models = Array.isArray(payload.models) ? payload.models : [];
  var providers = Array.isArray(payload.providers) ? payload.providers : [];
  var priceChanges = Array.isArray(payload.price_changes) ? payload.price_changes : [];
  var fxRate = Number(payload.fx && payload.fx.usd_cny) || 7.2;
  var referenceDate = payload.updated_at || new Date().toISOString();
  var baseUrl = root.getAttribute('data-baseurl') || '';
  var STORAGE_KEY = 'sohod_ai_catalog_pref_v1';

  var modelsByKey = new Map(models.map(function (m) { return [m.key, m]; }));
  var modelsByAnchor = new Map(models.map(function (m) { return [m.anchor, m]; }));

  var PROVIDER_COLORS = {
    openai: '#10A37F',
    anthropic: '#D97757',
    google: '#2563EB',
    deepseek: '#4F46E5',
    alibaba: '#7C3AED',
    zhipuai: '#0891B2',
    moonshotai: '#0F766E',
    minimax: '#DB2777',
    volcengine: '#EA580C',
    xai: '#64748B'
  };

  function loadPref() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function savePref() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        currency: state.currency,
        layoutMode: state.layoutMode
      }));
    } catch (e) {
      /* Ignore storage errors */
    }
  }

  var stored = loadPref();
  var state = {
    currency: (stored && stored.currency === 'USD') ? 'USD' : 'CNY',
    layoutMode: (stored && stored.layoutMode === 'grouped') ? 'grouped' : 'grid',
    filters: {
      query: '',
      provider: 'all',
      region: 'all',
      capability: 'all',
      sort: 'newest'
    },
    compareKeys: [],
    highlightedAnchor: ''
  };

  var spotlightGrid = root.querySelector('[data-catalog-spotlights]');
  var radarRecentEl = root.querySelector('[data-radar-recent]');
  var radarChangesEl = root.querySelector('[data-radar-changes]');
  var currencyButtons = Array.from(root.querySelectorAll('[data-currency]'));
  var layoutButtons = Array.from(root.querySelectorAll('[data-layout-mode]'));
  var searchInput = root.querySelector('[data-model-search]');
  var providerSelect = root.querySelector('[data-filter-provider]');
  var sortSelect = root.querySelector('[data-model-sort]');
  var regionButtons = Array.from(root.querySelectorAll('[data-filter-region]'));
  var capButtons = Array.from(root.querySelectorAll('[data-filter-cap]'));
  var filterStatusEl = root.querySelector('[data-model-filter-status]');
  var listContainer = root.querySelector('[data-catalog-list]');
  var emptyStateEl = root.querySelector('[data-model-empty]');
  var resetFiltersBtn = root.querySelector('[data-reset-filters]');

  var compareDock = root.querySelector('[data-compare-dock]');
  var compareChipsEl = root.querySelector('[data-compare-chips]');
  var compareCountEl = root.querySelector('[data-compare-count]');
  var openCompareBtn = root.querySelector('[data-open-compare]');
  var clearCompareBtn = root.querySelector('[data-clear-compare]');

  var detailDialog = document.querySelector('[data-detail-dialog]');
  var detailBodyEl = detailDialog ? detailDialog.querySelector('[data-detail-body]') : null;
  var detailCloseBtns = detailDialog ? Array.from(detailDialog.querySelectorAll('[data-close-detail]')) : [];

  var compareDialog = document.querySelector('[data-compare-dialog]');
  var compareBodyEl = compareDialog ? compareDialog.querySelector('[data-compare-body]') : null;
  var compareCostLink = compareDialog ? compareDialog.querySelector('[data-compare-to-cost]') : null;
  var closeCompareBtns = compareDialog ? Array.from(compareDialog.querySelectorAll('[data-close-compare]')) : [];

  function escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function writeClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).catch(function () { return fallbackCopy(text); });
    }
    return fallbackCopy(text);
  }

  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok ? Promise.resolve() : Promise.reject(new Error('copy failed'));
  }

  function flashCopyBtn(btn) {
    var labelEl = btn.querySelector('[data-copy-label]');
    var orig = btn.getAttribute('data-orig-label') || (labelEl ? labelEl.textContent : btn.textContent);
    btn.setAttribute('data-orig-label', orig);
    if (labelEl) labelEl.textContent = '已复制';
    else btn.textContent = '已复制';
    btn.classList.add('is-copied');
    clearTimeout(btn._copyTimer);
    btn._copyTimer = setTimeout(function () {
      if (labelEl) labelEl.textContent = orig;
      else btn.textContent = orig;
      btn.classList.remove('is-copied');
    }, 1600);
  }

  function costPageUrl(keys) {
    var list = Array.isArray(keys) ? keys.filter(Boolean) : [keys].filter(Boolean);
    var suffix = list.length ? ('?cmp=' + encodeURIComponent(list.slice(0, 4).join(',')) + '&cur=' + state.currency) : '';
    return baseUrl + '/models/cost/' + suffix;
  }

  function formatUnitPrice(usdPerM) {
    var mult = state.currency === 'USD' ? 1 : fxRate;
    return engine.formatCurrency(usdPerM * mult, state.currency, { compactPrice: true });
  }

  function renderSpotlights() {
    if (!spotlightGrid) return;
    var picks = engine.pickSpotlights(models, referenceDate);
    spotlightGrid.innerHTML = picks.map(function (pick) {
      var m = pick.model;
      var color = PROVIDER_COLORS[m.provider] || 'var(--accent)';
      var cachePct = engine.computeCacheDiscountPct(m);
      return '<article class="ai-spotlight-card" style="--provider-color:' + color + '">' +
        '<div class="ai-spotlight-card__top">' +
          '<span class="ai-spotlight-card__tag">' + escapeHtml(pick.label) + '</span>' +
          '<span class="ai-provider-pill"><span class="ai-dot" style="background:' + color + '"></span>' + escapeHtml(m.provider_name) + '</span>' +
        '</div>' +
        '<h3><button type="button" class="ai-link-btn" data-open-detail="' + escapeHtml(m.key) + '">' + escapeHtml(m.name) + '</button></h3>' +
        '<p class="ai-spotlight-card__desc">' + escapeHtml(pick.desc) + '</p>' +
        '<div class="ai-spotlight-card__stats">' +
          '<span>输入 <b>' + formatUnitPrice(m.cost.input) + '</b></span>' +
          '<span>输出 <b>' + formatUnitPrice(m.cost.output) + '</b></span>' +
          '<span>窗口 <b>' + engine.formatContext(m.context) + '</b></span>' +
          (cachePct !== null ? '<span>缓存 <b>-' + cachePct + '%</b></span>' : '') +
        '</div>' +
        '<div class="ai-spotlight-card__foot">' +
          '<button type="button" class="ai-id-copy" data-copy-id="' + escapeHtml(m.id) + '" title="复制 API Model ID：' + escapeHtml(m.id) + '">' +
            '<span class="material-symbols-rounded" aria-hidden="true">content_copy</span>' +
            '<span data-copy-label>复制 ID</span>' +
          '</button>' +
          '<a class="ai-cost-jump" href="' + costPageUrl(m.key) + '">去算成本 →</a>' +
        '</div>' +
      '</article>';
    }).join('');
  }

  function renderRadar() {
    if (radarRecentEl) {
      var recentModels = models.filter(function (m) {
        return engine.isRecentRelease(m, referenceDate, 30);
      }).slice(0, 8);
      if (recentModels.length === 0) {
        radarRecentEl.innerHTML = '<p class="ai-radar__empty">近 30 天暂无新增主力模型记录。</p>';
      } else {
        radarRecentEl.innerHTML = recentModels.map(function (m) {
          return '<button type="button" class="ai-radar-chip" data-open-detail="' + escapeHtml(m.key) + '">' +
            '<span class="ai-dot" style="background:' + (PROVIDER_COLORS[m.provider] || 'var(--accent)') + '"></span>' +
            '<strong>' + escapeHtml(m.name) + '</strong>' +
            '<small>' + escapeHtml(m.release_date.slice(5)) + '</small>' +
            '</button>';
        }).join('');
      }
    }

    if (radarChangesEl) {
      if (priceChanges.length === 0) {
        radarChangesEl.innerHTML = '<p class="ai-radar__empty">已开启每日官方 USD 定价追踪；当一线原厂发生 ≥ 1% 调价时，变动将自动归档于此。</p>';
      } else {
        radarChangesEl.innerHTML = priceChanges.slice(0, 5).map(function (item) {
          var isDown = item.direction === 'down';
          var badge = isDown ? '降价 ' + Math.abs(item.change_pct) + '%' : '涨价 +' + Math.abs(item.change_pct) + '%';
          return '<button type="button" class="ai-change-item ' + (isDown ? 'is-down' : 'is-up') + '" data-open-detail="' + escapeHtml(item.key || '') + '">' +
            '<span class="ai-change-item__badge">' + escapeHtml(badge) + '</span>' +
            '<strong>' + escapeHtml(item.name) + '</strong>' +
            '<small>$' + item.old_input + '/$' + item.old_output + ' → $' + item.new_input + '/$' + item.new_output + ' · ' + escapeHtml(item.date.slice(5)) + '</small>' +
            '</button>';
        }).join('');
      }
    }
  }

  function renderSpecBadges(m) {
    var badges = [];
    if (m.capabilities && m.capabilities.reasoning) badges.push('<span class="ai-badge ai-badge--reason">深度思考</span>');
    if (m.capabilities && m.capabilities.tool_call) badges.push('<span class="ai-badge">工具调用</span>');
    if (m.capabilities && m.capabilities.vision) badges.push('<span class="ai-badge">视觉</span>');
    if (m.capabilities && (m.capabilities.audio || m.capabilities.video)) badges.push('<span class="ai-badge">音视频</span>');
    if (m.capabilities && m.capabilities.pdf) badges.push('<span class="ai-badge">PDF</span>');
    var cachePct = engine.computeCacheDiscountPct(m);
    if (cachePct !== null) badges.push('<span class="ai-badge ai-badge--cache">缓存 -' + cachePct + '%</span>');
    if (m.cost && m.cost.tier_threshold) {
      badges.push('<span class="ai-badge ai-badge--warn">>' + engine.formatContext(m.cost.tier_threshold) + ' 阶梯价</span>');
    }
    return badges.join('');
  }

  function renderCatalogCard(item) {
    var m = item.model;
    var selected = state.compareKeys.indexOf(m.key) !== -1;
    var color = PROVIDER_COLORS[m.provider] || 'var(--accent)';
    var cacheText = m.cost.cache_read !== null ? formatUnitPrice(m.cost.cache_read) : '不支持';

    return '<article id="' + escapeHtml(m.anchor) + '" class="ai-model-card ai-spec-card' +
      (selected ? ' is-selected' : '') +
      (state.highlightedAnchor === m.anchor ? ' is-flash' : '') +
      '" style="--provider-color:' + color + '">' +
      '<div class="ai-model-card__head">' +
        '<div class="ai-model-card__provider">' +
          '<span class="ai-provider-pill"><span class="ai-dot" style="background:' + color + '"></span>' + escapeHtml(m.provider_name) + '</span>' +
          (item.recent ? '<span class="ai-new-pill">NEW</span>' : '') +
        '</div>' +
        '<button type="button" class="ai-compare-toggle' + (selected ? ' is-selected' : '') + '" data-toggle-compare="' + escapeHtml(m.key) + '" aria-pressed="' + String(selected) + '">' +
          (selected ? '✓ 已选对比' : '+ 对比') +
        '</button>' +
      '</div>' +
      '<div class="ai-spec-card__title-block">' +
        '<h3><button type="button" class="ai-link-btn" data-open-detail="' + escapeHtml(m.key) + '">' + escapeHtml(m.name) + '</button></h3>' +
        '<div class="ai-spec-card__id-row">' +
          '<code>' + escapeHtml(m.id) + '</code>' +
          '<button type="button" class="ai-id-copy" data-copy-id="' + escapeHtml(m.id) + '" aria-label="复制 API Model ID ' + escapeHtml(m.id) + '">' +
            '<span class="material-symbols-rounded" aria-hidden="true">content_copy</span>' +
            '<span data-copy-label>复制 ID</span>' +
          '</button>' +
        '</div>' +
      '</div>' +
      '<dl class="ai-model-card__metrics">' +
        '<div><dt>输入 / 1M</dt><dd>' + formatUnitPrice(m.cost.input) + '</dd></div>' +
        '<div><dt>输出 / 1M</dt><dd>' + formatUnitPrice(m.cost.output) + '</dd></div>' +
        '<div><dt>缓存读 / 1M</dt><dd>' + cacheText + '</dd></div>' +
        '<div><dt>上下文 / 输出</dt><dd>' + engine.formatContext(m.context) + (m.max_output ? ' / ' + engine.formatContext(m.max_output) : '') + '</dd></div>' +
      '</dl>' +
      '<div class="ai-model-card__badges">' + renderSpecBadges(m) + '</div>' +
      '<div class="ai-spec-card__foot">' +
        '<span class="ai-spec-card__meta">' + escapeHtml(m.release_date || '—') + (m.knowledge ? ' · 知识 ' + escapeHtml(m.knowledge) : '') + '</span>' +
        '<div class="ai-spec-card__actions">' +
          '<button type="button" class="ai-text-btn" data-open-detail="' + escapeHtml(m.key) + '">规格详情</button>' +
          '<a class="ai-cost-jump" href="' + costPageUrl(m.key) + '">去算成本 →</a>' +
        '</div>' +
      '</div>' +
    '</article>';
  }

  function renderCatalogList(items) {
    if (!listContainer) return;

    if (filterStatusEl) {
      filterStatusEl.textContent = items.length === models.length
        ? '共 ' + models.length + ' 个一线原厂主力模型'
        : '匹配 ' + items.length + ' / ' + models.length + ' 个模型';
    }

    if (emptyStateEl) emptyStateEl.hidden = items.length > 0;
    if (items.length === 0) {
      listContainer.innerHTML = '';
      return;
    }

    if (state.layoutMode === 'grouped') {
      var groups = engine.groupModelsByProvider(items, providers);
      listContainer.className = 'ai-provider-groups';
      listContainer.innerHTML = groups.map(function (g) {
        var color = PROVIDER_COLORS[g.provider.id] || 'var(--accent)';
        var regionText = g.provider.region === 'cn' ? '国内原厂' : '海外原厂';
        return '<section class="ai-provider-group" style="--provider-color:' + color + '">' +
          '<header class="ai-provider-group__head">' +
            '<div class="ai-provider-group__title">' +
              '<span class="ai-dot" style="background:' + color + '"></span>' +
              '<h2>' + escapeHtml(g.provider.name) + '</h2>' +
              '<span class="ai-provider-group__region">' + regionText + '</span>' +
            '</div>' +
            '<span class="ai-provider-group__count">' + g.items.length + ' 款模型（按旗舰 → 轻量排列）</span>' +
          '</header>' +
          '<div class="ai-model-grid">' + g.items.map(renderCatalogCard).join('') + '</div>' +
        '</section>';
      }).join('');
      return;
    }

    listContainer.className = 'ai-model-grid';
    listContainer.innerHTML = items.map(renderCatalogCard).join('');
  }

  function openDetailDialog(key) {
    if (!detailDialog || !detailBodyEl) return;
    var m = modelsByKey.get(key);
    if (!m) return;
    var color = PROVIDER_COLORS[m.provider] || 'var(--accent)';
    var cachePct = engine.computeCacheDiscountPct(m);
    var modalities = [
      '文本',
      m.capabilities.vision && '图像视觉',
      m.capabilities.audio && '音频',
      m.capabilities.video && '视频',
      m.capabilities.pdf && 'PDF 文档'
    ].filter(Boolean).join(' · ');

    var modelChanges = priceChanges.filter(function (c) { return c.key === m.key; });
    var isCompared = state.compareKeys.indexOf(m.key) !== -1;

    detailBodyEl.innerHTML =
      '<div class="ai-detail-head" style="--provider-color:' + color + '">' +
        '<span class="ai-provider-pill"><span class="ai-dot" style="background:' + color + '"></span>' + escapeHtml(m.provider_name) + '</span>' +
        '<h3>' + escapeHtml(m.name) + '</h3>' +
        '<div class="ai-spec-card__id-row">' +
          '<code>' + escapeHtml(m.id) + '</code>' +
          '<button type="button" class="ai-id-copy" data-copy-id="' + escapeHtml(m.id) + '">' +
            '<span class="material-symbols-rounded" aria-hidden="true">content_copy</span>' +
            '<span data-copy-label>复制 API Model ID</span>' +
          '</button>' +
        '</div>' +
      '</div>' +
      '<dl class="ai-detail-grid">' +
        '<div><dt>标准输入单价 (每百万 Token)</dt><dd>' + formatUnitPrice(m.cost.input) + ' <small>($' + m.cost.input + ')</small></dd></div>' +
        '<div><dt>标准输出单价 (每百万 Token)</dt><dd>' + formatUnitPrice(m.cost.output) + ' <small>($' + m.cost.output + ')</small></dd></div>' +
        '<div><dt>Prompt Cache 读取单价</dt><dd>' + (m.cost.cache_read !== null ? formatUnitPrice(m.cost.cache_read) + (cachePct !== null ? '（省 ' + cachePct + '%）' : '') : '不支持') + '</dd></div>' +
        '<div><dt>Prompt Cache 写入单价</dt><dd>' + (m.cost.cache_write !== null ? formatUnitPrice(m.cost.cache_write) : '无额外写入费 / 不适用') + '</dd></div>' +
        '<div><dt>上下文窗口上限</dt><dd>' + m.context.toLocaleString('en-US') + ' Token（' + engine.formatContext(m.context) + '）</dd></div>' +
        '<div><dt>单次最大输出</dt><dd>' + (m.max_output ? m.max_output.toLocaleString('en-US') + ' Token（' + engine.formatContext(m.max_output) + '）' : '—') + '</dd></div>' +
        '<div><dt>超长上下文阶梯定价</dt><dd>' + (m.cost.tier_threshold ? '输入超过 ' + engine.formatContext(m.cost.tier_threshold) + ' 时：输入 ' + formatUnitPrice(m.cost.tier_input) + ' / 输出 ' + formatUnitPrice(m.cost.tier_output) : '无阶梯加价') + '</dd></div>' +
        '<div><dt>支持输入模态</dt><dd>' + escapeHtml(modalities) + '</dd></div>' +
        '<div><dt>深度思考 / 工具调用</dt><dd>' + (m.capabilities.reasoning ? '支持思考' : '常规对话') + ' · ' + (m.capabilities.tool_call ? '支持工具调用' : '不支持工具') + '</dd></div>' +
        '<div><dt>发布日期 / 知识截止</dt><dd>' + escapeHtml(m.release_date || '—') + ' / ' + escapeHtml(m.knowledge || '未公布') + '</dd></div>' +
      '</dl>' +
      (modelChanges.length > 0
        ? '<div class="ai-detail-changes"><h4>近期官方调价记录</h4>' + modelChanges.map(function (c) {
            return '<p>' + escapeHtml(c.date) + '：$' + c.old_input + '/$' + c.old_output + ' → $' + c.new_input + '/$' + c.new_output + '（' + (c.direction === 'down' ? '降价 ' : '涨价 +') + Math.abs(c.change_pct) + '%）</p>';
          }).join('') + '</div>'
        : '') +
      '<div class="ai-detail-foot">' +
        '<button type="button" class="ai-action-btn' + (isCompared ? ' is-copied' : '') + '" data-detail-compare data-toggle-compare="' + escapeHtml(m.key) + '">' + (isCompared ? '✓ 已加入规格 PK' : '加入规格 PK 对比') + '</button>' +
        '<a class="button button--primary" href="' + costPageUrl(m.key) + '">带入成本罗盘测算月账单 →</a>' +
      '</div>';

    if (typeof detailDialog.showModal === 'function') detailDialog.showModal();
    else detailDialog.setAttribute('open', '');
  }

  function renderCompareDock() {
    if (!compareDock) return;
    var selectedModels = state.compareKeys.map(function (k) { return modelsByKey.get(k); }).filter(Boolean);
    compareDock.hidden = selectedModels.length === 0;
    if (compareCountEl) compareCountEl.textContent = String(selectedModels.length);
    if (openCompareBtn) openCompareBtn.disabled = selectedModels.length < 2;

    if (compareChipsEl) {
      compareChipsEl.innerHTML = selectedModels.map(function (m) {
        return '<span class="ai-compare-chip">' +
          '<span class="ai-dot" style="background:' + (PROVIDER_COLORS[m.provider] || 'var(--accent)') + '"></span>' +
          '<span>' + escapeHtml(m.name) + '</span>' +
          '<button type="button" aria-label="移除 ' + escapeHtml(m.name) + '" data-remove-compare="' + escapeHtml(m.key) + '">×</button>' +
          '</span>';
      }).join('');
    }
  }

  function renderSpecCompareDialog() {
    if (!compareBodyEl) return;
    var selectedModels = state.compareKeys.map(function (k) { return modelsByKey.get(k); }).filter(Boolean);
    if (compareCostLink) {
      compareCostLink.href = costPageUrl(state.compareKeys);
    }
    if (selectedModels.length < 2) {
      compareBodyEl.innerHTML = '<p class="ai-radar__empty">请至少选择 2 个模型进行并排规格对比。</p>';
      return;
    }

    var minBlended = Math.min.apply(null, selectedModels.map(function (m) {
      return (m.cost.input * 3 + m.cost.output) / 4;
    }));

    compareBodyEl.innerHTML = '<div class="ai-pk-grid">' + selectedModels.map(function (m) {
      var blended = (m.cost.input * 3 + m.cost.output) / 4;
      var isCheapest = Math.abs(blended - minBlended) < 1e-9;
      var ratio = minBlended > 0 ? Math.round((blended / minBlended) * 10) / 10 : 1;
      var cachePct = engine.computeCacheDiscountPct(m);
      return '<article class="ai-pk-col' + (isCheapest ? ' is-winner' : '') + '">' +
        '<div class="ai-pk-col__head">' +
          '<span class="ai-pk-col__provider">' + escapeHtml(m.provider_name) + '</span>' +
          (isCheapest ? '<span class="ai-pk-badge is-best">单价最低</span>' : '<span class="ai-pk-badge">单价约 ' + ratio + 'x</span>') +
        '</div>' +
        '<h3>' + escapeHtml(m.name) + '</h3>' +
        '<div class="ai-pk-col__price"><strong>' + formatUnitPrice(m.cost.input) + ' / ' + formatUnitPrice(m.cost.output) + '</strong><small>输入 / 输出（每百万 Token）</small></div>' +
        '<dl class="ai-pk-dl">' +
          '<div><dt>API Model ID</dt><dd>' + escapeHtml(m.id) + '</dd></div>' +
          '<div><dt>缓存读取</dt><dd>' + (m.cost.cache_read !== null ? formatUnitPrice(m.cost.cache_read) + (cachePct !== null ? ' (-' + cachePct + '%)' : '') : '不支持') + '</dd></div>' +
          '<div><dt>上下文 / 输出</dt><dd>' + engine.formatContext(m.context) + ' / ' + (m.max_output ? engine.formatContext(m.max_output) : '—') + '</dd></div>' +
          '<div><dt>超长阶梯价</dt><dd>' + (m.cost.tier_threshold ? '>' + engine.formatContext(m.cost.tier_threshold) + ' 加价' : '无') + '</dd></div>' +
          '<div><dt>思考 / 工具</dt><dd>' + (m.capabilities.reasoning ? '支持' : '否') + ' / ' + (m.capabilities.tool_call ? '支持' : '否') + '</dd></div>' +
          '<div><dt>多模态</dt><dd>' + ([m.capabilities.vision && '视觉', m.capabilities.audio && '音频', m.capabilities.video && '视频', m.capabilities.pdf && 'PDF'].filter(Boolean).join(' · ') || '纯文本') + '</dd></div>' +
          '<div><dt>发布 / 知识截止</dt><dd>' + escapeHtml(m.release_date || '—') + ' / ' + escapeHtml(m.knowledge || '—') + '</dd></div>' +
        '</dl>' +
      '</article>';
    }).join('') + '</div>';
  }

  function syncControls() {
    currencyButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-currency') === state.currency;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    layoutButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-layout-mode') === state.layoutMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    regionButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-filter-region') === state.filters.region;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    capButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-filter-cap') === state.filters.capability;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function renderAll() {
    syncControls();
    renderSpotlights();
    var items = engine.filterAndSortModels(models, state.filters, engine.PRESETS[0], fxRate, referenceDate);
    renderCatalogList(items);
    renderCompareDock();
    if (compareDialog && compareDialog.open) renderSpecCompareDialog();
  }

  function toggleCompare(key) {
    if (!modelsByKey.has(key)) return;
    var idx = state.compareKeys.indexOf(key);
    if (idx !== -1) state.compareKeys.splice(idx, 1);
    else if (state.compareKeys.length < 4) state.compareKeys.push(key);
    else {
      state.compareKeys.shift();
      state.compareKeys.push(key);
    }
    renderAll();
  }

  function jumpToAnchor(anchor) {
    if (!anchor || !modelsByAnchor.has(anchor)) return;
    state.filters = { query: '', provider: 'all', region: 'all', capability: 'all', sort: state.filters.sort };
    if (searchInput) searchInput.value = '';
    if (providerSelect) providerSelect.value = 'all';
    state.highlightedAnchor = anchor;
    renderAll();
    var target = document.getElementById(anchor);
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    setTimeout(function () {
      state.highlightedAnchor = '';
      var node = document.getElementById(anchor);
      if (node) node.classList.remove('is-flash');
    }, 2400);
  }

  currencyButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.currency = btn.getAttribute('data-currency') === 'USD' ? 'USD' : 'CNY';
      savePref();
      renderAll();
    });
  });

  layoutButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.layoutMode = btn.getAttribute('data-layout-mode') === 'grouped' ? 'grouped' : 'grid';
      savePref();
      renderAll();
    });
  });

  if (searchInput) {
    searchInput.addEventListener('input', function () {
      state.filters.query = searchInput.value;
      renderAll();
    });
  }

  if (providerSelect) {
    providerSelect.addEventListener('change', function () {
      state.filters.provider = providerSelect.value || 'all';
      renderAll();
    });
  }

  if (sortSelect) {
    sortSelect.addEventListener('change', function () {
      state.filters.sort = sortSelect.value || 'newest';
      renderAll();
    });
  }

  regionButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.filters.region = btn.getAttribute('data-filter-region') || 'all';
      renderAll();
    });
  });

  capButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var cap = btn.getAttribute('data-filter-cap') || 'all';
      state.filters.capability = state.filters.capability === cap && cap !== 'all' ? 'all' : cap;
      renderAll();
    });
  });

  if (resetFiltersBtn) {
    resetFiltersBtn.addEventListener('click', function () {
      state.filters = { query: '', provider: 'all', region: 'all', capability: 'all', sort: 'newest' };
      if (searchInput) searchInput.value = '';
      if (providerSelect) providerSelect.value = 'all';
      if (sortSelect) sortSelect.value = 'newest';
      renderAll();
    });
  }

  document.addEventListener('click', function (event) {
    var copyBtn = event.target.closest('[data-copy-id]');
    if (copyBtn) {
      var id = copyBtn.getAttribute('data-copy-id');
      if (id) writeClipboard(id).then(function () { flashCopyBtn(copyBtn); });
      return;
    }

    var detailBtn = event.target.closest('[data-open-detail]');
    if (detailBtn) {
      openDetailDialog(detailBtn.getAttribute('data-open-detail'));
      return;
    }

    var toggleBtn = event.target.closest('[data-toggle-compare]');
    if (toggleBtn) {
      var key = toggleBtn.getAttribute('data-toggle-compare');
      toggleCompare(key);
      if (toggleBtn.hasAttribute('data-detail-compare')) {
        var nowSelected = state.compareKeys.indexOf(key) !== -1;
        toggleBtn.textContent = nowSelected ? '✓ 已加入规格 PK' : '加入规格 PK 对比';
        toggleBtn.classList.toggle('is-copied', nowSelected);
      }
      return;
    }

    var removeBtn = event.target.closest('[data-remove-compare]');
    if (removeBtn) {
      toggleCompare(removeBtn.getAttribute('data-remove-compare'));
    }
  });

  if (openCompareBtn && compareDialog) {
    openCompareBtn.addEventListener('click', function () {
      renderSpecCompareDialog();
      if (typeof compareDialog.showModal === 'function') compareDialog.showModal();
      else compareDialog.setAttribute('open', '');
    });
  }

  if (clearCompareBtn) {
    clearCompareBtn.addEventListener('click', function () {
      state.compareKeys = [];
      renderAll();
    });
  }

  detailCloseBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (typeof detailDialog.close === 'function') detailDialog.close();
      else detailDialog.removeAttribute('open');
    });
  });

  if (detailDialog) {
    detailDialog.addEventListener('click', function (event) {
      if (event.target === detailDialog && typeof detailDialog.close === 'function') detailDialog.close();
    });
  }

  closeCompareBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (typeof compareDialog.close === 'function') compareDialog.close();
      else compareDialog.removeAttribute('open');
    });
  });

  if (compareDialog) {
    compareDialog.addEventListener('click', function (event) {
      if (event.target === compareDialog && typeof compareDialog.close === 'function') compareDialog.close();
    });
  }

  renderRadar();
  renderAll();

  if (window.location.hash) {
    var initialAnchor = decodeURIComponent(window.location.hash.replace(/^#/, ''));
    if (modelsByAnchor.has(initialAnchor)) {
      setTimeout(function () { jumpToAnchor(initialAnchor); }, 60);
    }
  }
})();
