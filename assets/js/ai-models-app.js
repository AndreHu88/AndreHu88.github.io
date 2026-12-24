(function () {
  'use strict';

  var root = document.querySelector('[data-ai-models-app]');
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
  var fxRate = Number(payload.fx && payload.fx.usd_cny) || 7.2;
  var referenceDate = payload.updated_at || new Date().toISOString();
  var STORAGE_KEY = 'sohod_ai_models_pref_v1';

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

  function loadStoredPref() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  }

  function saveStoredPref() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        preset: state.workload.preset,
        callsPerDay: state.workload.callsPerDay,
        inputTokens: state.workload.inputTokens,
        outputTokens: state.workload.outputTokens,
        cacheHitRate: state.workload.cacheHitRate,
        currency: state.currency,
        viewMode: state.viewMode
      }));
    } catch (error) {
      /* Ignore storage quota or private mode errors. */
    }
  }

  var defaultPreset = engine.PRESETS[0];
  var storedPref = loadStoredPref();
  var queryState = engine.decodeStateFromQuery(window.location.search);

  var state = {
    workload: engine.normalizeWorkload(Object.assign({}, defaultPreset, storedPref || {}, queryState || {})),
    currency: (queryState && queryState.currency) || (storedPref && storedPref.currency) || 'CNY',
    viewMode: (storedPref && storedPref.viewMode === 'table') ? 'table' : 'cards',
    filters: {
      query: '',
      provider: 'all',
      region: 'all',
      capability: 'all',
      sort: 'monthly-asc'
    },
    compareKeys: [],
    highlightedAnchor: ''
  };

  if (queryState && Array.isArray(queryState.compareKeys)) {
    state.compareKeys = queryState.compareKeys.filter(function (key) {
      return modelsByKey.has(key);
    }).slice(0, 4);
  }

  // DOM references
  var presetButtons = Array.from(root.querySelectorAll('[data-preset-id]'));
  var callsInput = root.querySelector('[data-workload-calls]');
  var inputTokensInput = root.querySelector('[data-workload-input]');
  var outputTokensInput = root.querySelector('[data-workload-output]');
  var cacheRangeInput = root.querySelector('[data-workload-cache]');
  var cacheValueEl = root.querySelector('[data-workload-cache-value]');
  var inputHintEl = root.querySelector('[data-input-hint]');
  var outputHintEl = root.querySelector('[data-output-hint]');
  var currencyButtons = Array.from(root.querySelectorAll('[data-currency]'));
  var shareBtn = root.querySelector('[data-share-link]');

  var kpiCheapestCostEl = root.querySelector('[data-kpi-cheapest-cost]');
  var kpiCheapestNameEl = root.querySelector('[data-kpi-cheapest-name]');
  var kpiMedianCostEl = root.querySelector('[data-kpi-median-cost]');
  var kpiMatchedCountEl = root.querySelector('[data-kpi-matched-count]');
  var kpiMaxSaveEl = root.querySelector('[data-kpi-max-save]');
  var kpiCacheSummaryEl = root.querySelector('[data-kpi-cache-summary]');
  var kpiRecentCountEl = root.querySelector('[data-kpi-recent-count]');

  var scatterSvg = root.querySelector('[data-scatter-svg]');
  var scatterTooltip = root.querySelector('[data-scatter-tooltip]');
  var scatterLegend = root.querySelector('[data-scatter-legend]');

  var searchInput = root.querySelector('[data-model-search]');
  var providerSelect = root.querySelector('[data-filter-provider]');
  var regionButtons = Array.from(root.querySelectorAll('[data-filter-region]'));
  var capButtons = Array.from(root.querySelectorAll('[data-filter-cap]'));
  var sortSelect = root.querySelector('[data-model-sort]');
  var viewButtons = Array.from(root.querySelectorAll('[data-view-mode]'));
  var filterStatusEl = root.querySelector('[data-model-filter-status]');
  var listContainer = root.querySelector('[data-model-list]');
  var emptyStateEl = root.querySelector('[data-model-empty]');
  var resetFiltersBtn = root.querySelector('[data-reset-filters]');

  var compareDock = root.querySelector('[data-compare-dock]');
  var compareChipsEl = root.querySelector('[data-compare-chips]');
  var compareCountEl = root.querySelector('[data-compare-count]');
  var openCompareBtn = root.querySelector('[data-open-compare]');
  var clearCompareBtn = root.querySelector('[data-clear-compare]');
  var compareDialog = document.querySelector('[data-compare-dialog]');
  var compareBodyEl = compareDialog ? compareDialog.querySelector('[data-compare-body]') : null;
  var closeCompareBtns = compareDialog ? Array.from(compareDialog.querySelectorAll('[data-close-compare]')) : [];
  var exportMdBtn = compareDialog ? compareDialog.querySelector('[data-export-markdown]') : null;
  var copyShareDialogBtn = compareDialog ? compareDialog.querySelector('[data-copy-compare-share]') : null;

  function escapeHtml(text) {
    return String(text || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function writeClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).catch(function () {
        return fallbackCopy(text);
      });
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

  function flashButton(btn, successText) {
    if (!btn) return;
    var labelEl = btn.querySelector('[data-btn-label]') || btn;
    var orig = btn.getAttribute('data-orig-label') || labelEl.textContent;
    btn.setAttribute('data-orig-label', orig);
    labelEl.textContent = successText;
    btn.classList.add('is-copied');
    clearTimeout(btn._flashTimer);
    btn._flashTimer = setTimeout(function () {
      labelEl.textContent = orig;
      btn.classList.remove('is-copied');
    }, 1800);
  }

  function buildShareUrl() {
    var query = engine.encodeStateToQuery({
      preset: state.workload.preset,
      callsPerDay: state.workload.callsPerDay,
      inputTokens: state.workload.inputTokens,
      outputTokens: state.workload.outputTokens,
      cacheHitRate: state.workload.cacheHitRate,
      currency: state.currency,
      compareKeys: state.compareKeys
    });
    var base = window.location.origin + window.location.pathname;
    return query ? (base + '?' + query) : base;
  }

  function syncWorkloadInputs() {
    if (callsInput) callsInput.value = String(state.workload.callsPerDay);
    if (inputTokensInput) inputTokensInput.value = String(state.workload.inputTokens);
    if (outputTokensInput) outputTokensInput.value = String(state.workload.outputTokens);
    if (cacheRangeInput) cacheRangeInput.value = String(state.workload.cacheHitRate);
    if (cacheValueEl) cacheValueEl.textContent = state.workload.cacheHitRate + '%';
    if (inputHintEl) inputHintEl.textContent = engine.tokensToHumanHint(state.workload.inputTokens);
    if (outputHintEl) outputHintEl.textContent = engine.tokensToHumanHint(state.workload.outputTokens);

    presetButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-preset-id') === state.workload.preset;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    currencyButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-currency') === state.currency;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    viewButtons.forEach(function (btn) {
      var active = btn.getAttribute('data-view-mode') === state.viewMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  function renderScatter(items) {
    if (!scatterSvg) return;

    var W = 760;
    var H = 300;
    var pad = { top: 24, right: 28, bottom: 44, left: 60 };
    var plotW = W - pad.left - pad.right;
    var plotH = H - pad.top - pad.bottom;

    var mult = state.currency === 'USD' ? 1 : fxRate;
    var minLogX = Math.log10(0.05 * mult);
    var maxLogX = Math.log10(60 * mult);
    var minLogY = Math.log10(32000);
    var maxLogY = Math.log10(2200000);

    function mapX(usdPerM) {
      var val = Math.max(0.05 * mult, Math.min(60 * mult, (usdPerM || 0.05) * mult));
      var t = (Math.log10(val) - minLogX) / (maxLogX - minLogX);
      return pad.left + t * plotW;
    }

    function mapY(ctx) {
      var val = Math.max(32000, Math.min(2200000, Number(ctx) || 32000));
      var t = (Math.log10(val) - minLogY) / (maxLogY - minLogY);
      return pad.top + plotH - t * plotH;
    }

    var xTicksUsd = [0.1, 0.5, 2, 10, 40];
    var yTicksCtx = [64000, 128000, 256000, 512000, 1000000, 2000000];

    var gridParts = [];

    // Gradient defs for polished telemetry feel
    gridParts.push(
      '<defs>' +
        '<linearGradient id="aiSweetGrad" x1="0%" y1="0%" x2="100%" y2="100%">' +
          '<stop offset="0%" stop-color="var(--accent)" stop-opacity="0.18" />' +
          '<stop offset="100%" stop-color="var(--success)" stop-opacity="0.04" />' +
        '</linearGradient>' +
      '</defs>'
    );

    // Sweet-spot shading (low cost + large context)
    var sweetX = mapX(1.5);
    var sweetY = mapY(500000);
    gridParts.push(
      '<rect x="' + pad.left + '" y="' + pad.top + '" width="' + Math.max(20, sweetX - pad.left) + '" height="' + Math.max(20, sweetY - pad.top) + '" fill="url(#aiSweetGrad)" class="ai-scatter-sweet" rx="8" />' +
      '<text x="' + (pad.left + 12) + '" y="' + (pad.top + 19) + '" class="ai-scatter-sweet-label">★ 高性价比大窗口甜点区</text>'
    );

    xTicksUsd.forEach(function (tickUsd) {
      var x = mapX(tickUsd);
      var label = engine.formatCurrency(tickUsd * mult, state.currency, { compactPrice: true });
      gridParts.push(
        '<line x1="' + x.toFixed(1) + '" y1="' + pad.top + '" x2="' + x.toFixed(1) + '" y2="' + (pad.top + plotH) + '" class="ai-scatter-grid" />' +
        '<text x="' + x.toFixed(1) + '" y="' + (H - 16) + '" text-anchor="middle" class="ai-scatter-axis">' + escapeHtml(label) + '</text>'
      );
    });

    yTicksCtx.forEach(function (tickCtx) {
      var y = mapY(tickCtx);
      gridParts.push(
        '<line x1="' + pad.left + '" y1="' + y.toFixed(1) + '" x2="' + (pad.left + plotW) + '" y2="' + y.toFixed(1) + '" class="ai-scatter-grid" />' +
        '<text x="' + (pad.left - 10) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" class="ai-scatter-axis">' + engine.formatContext(tickCtx) + '</text>'
      );
    });

    gridParts.push(
      '<text x="' + (pad.left + plotW / 2) + '" y="' + (H - 2) + '" text-anchor="middle" class="ai-scatter-title">综合每百万 Token 成本（3:1 输入输出权重，对数刻度 · ' + state.currency + '）</text>'
    );

    // Pick the single best sweet-spot standout (lowest blended cost with >= 500K context)
    // and place its callout in clear space below the dot with a subtle leader line.
    var standoutCandidates = items
      .filter(function (it) { return it.model.context >= 500000 && it.estimate.blendedUsdPerM > 0; })
      .sort(function (a, b) { return a.estimate.blendedUsdPerM - b.estimate.blendedUsdPerM; });
    var championKey = standoutCandidates.length > 0 ? standoutCandidates[0].model.key : '';

    var labels = [];
    var dots = items.map(function (item, idx) {
      var m = item.model;
      var x = mapX(item.estimate.blendedUsdPerM);
      // Small deterministic jitter on Y to separate models with identical context
      var jitter = ((idx % 5) - 2) * 3.2;
      var y = Math.max(pad.top + 8, Math.min(pad.top + plotH - 8, mapY(m.context) + jitter));
      var selected = state.compareKeys.indexOf(m.key) !== -1;
      var color = PROVIDER_COLORS[m.provider] || '#2463EB';
      var r = selected ? 7.5 : (item.recent ? 6 : 5);
      if (m.key === championKey) {
        var labelY = Math.min(pad.top + plotH - 10, y + 24);
        labels.push(
          '<line x1="' + x.toFixed(1) + '" y1="' + (y + r + 1).toFixed(1) + '" x2="' + x.toFixed(1) + '" y2="' + (labelY - 10).toFixed(1) + '" class="ai-scatter-grid" />' +
          '<text x="' + x.toFixed(1) + '" y="' + labelY.toFixed(1) + '" text-anchor="start" class="ai-scatter-callout">★ ' + escapeHtml(m.name) + '</text>'
        );
      }
      return '<circle class="ai-scatter-dot' + (selected ? ' is-selected' : '') + '" ' +
        'cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r + '" ' +
        'fill="' + color + '" ' +
        'data-scatter-key="' + escapeHtml(m.key) + '" ' +
        'tabindex="0" role="button" aria-label="' + escapeHtml(m.name + '，点击加入或取消对比') + '" />';
    });

    scatterSvg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    scatterSvg.innerHTML = gridParts.join('') + labels.join('') + dots.join('');

    if (scatterLegend && !scatterLegend.dataset.ready) {
      scatterLegend.innerHTML = providers.map(function (p) {
        return '<button type="button" class="ai-legend-item" data-legend-provider="' + escapeHtml(p.id) + '">' +
          '<span class="ai-dot" style="background:' + (PROVIDER_COLORS[p.id] || 'var(--accent)') + '"></span>' +
          '<span>' + escapeHtml(p.name) + '</span>' +
          '</button>';
      }).join('');
      scatterLegend.dataset.ready = '1';
    }
  }

  function renderCapabilityBadges(model, estimate) {
    var badges = [];
    if (model.capabilities && model.capabilities.reasoning) badges.push('<span class="ai-badge ai-badge--reason">深度思考</span>');
    if (model.capabilities && model.capabilities.tool_call) badges.push('<span class="ai-badge">工具调用</span>');
    if (model.capabilities && model.capabilities.vision) badges.push('<span class="ai-badge">视觉</span>');
    if (model.capabilities && (model.capabilities.audio || model.capabilities.video)) badges.push('<span class="ai-badge">音视频</span>');
    if (estimate.cacheSupported) {
      badges.push('<span class="ai-badge ai-badge--cache">缓存省 ' + estimate.cacheSavingsPct + '%</span>');
    }
    if (estimate.tieredApplied) {
      badges.push('<span class="ai-badge ai-badge--warn">已触发超 ' + engine.formatContext(estimate.tierThreshold) + ' 阶梯价</span>');
    }
    if (estimate.exceedsContext) {
      badges.push('<span class="ai-badge ai-badge--danger">超出上下文上限</span>');
    }
    return badges.join('');
  }

  function renderModelList(items) {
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

    var curr = state.currency;
    var mult = curr === 'USD' ? 1 : fxRate;

    if (state.viewMode === 'table') {
      var rowsHtml = items.map(function (item) {
        var m = item.model;
        var e = item.estimate;
        var selected = state.compareKeys.indexOf(m.key) !== -1;
        var monthly = engine.formatCurrency(curr === 'USD' ? e.monthlyUsd : e.monthlyCny, curr);
        var perCall = engine.formatCurrency(curr === 'USD' ? e.perCallUsd : e.perCallCny, curr);
        var inP = engine.formatCurrency(e.effectiveInput * mult, curr, { compactPrice: true });
        var outP = engine.formatCurrency(e.effectiveOutput * mult, curr, { compactPrice: true });
        var cacheP = e.cacheSupported
          ? engine.formatCurrency(e.effectiveCacheRead * mult, curr, { compactPrice: true })
          : '—';
        return '<tr id="' + escapeHtml(m.anchor) + '" class="' + (selected ? 'is-selected' : '') + (state.highlightedAnchor === m.anchor ? ' is-flash' : '') + '">' +
          '<td><div class="ai-table-model"><span class="ai-dot" style="background:' + (PROVIDER_COLORS[m.provider] || 'var(--accent)') + '"></span><div><strong>' + escapeHtml(m.name) + '</strong>' + (item.recent ? ' <span class="ai-new-pill">NEW</span>' : '') + '<small>' + escapeHtml(m.provider_name) + ' · ' + escapeHtml(m.release_date || '—') + '</small></div></div></td>' +
          '<td class="ai-num">' + engine.formatContext(m.context) + '</td>' +
          '<td class="ai-num">' + inP + ' / ' + outP + '</td>' +
          '<td class="ai-num">' + cacheP + '</td>' +
          '<td class="ai-num ai-num--strong">' + monthly + '<small>单次 ' + perCall + '</small></td>' +
          '<td><button type="button" class="ai-compare-toggle' + (selected ? ' is-selected' : '') + '" data-toggle-compare="' + escapeHtml(m.key) + '">' + (selected ? '已选对比' : '+ 对比') + '</button></td>' +
          '</tr>';
      }).join('');

      listContainer.className = 'ai-model-table-wrap';
      listContainer.innerHTML =
        '<table class="ai-model-table"><thead><tr>' +
        '<th>模型 / 厂商</th><th>上下文</th><th>输入 / 输出 (1M)</th><th>缓存读 (1M)</th><th>预估月账单</th><th>对比</th>' +
        '</tr></thead><tbody>' + rowsHtml + '</tbody></table>';
      return;
    }

    listContainer.className = 'ai-model-grid';
    var monthlyValues = items.map(function (it) { return it.estimate.monthlyUsd; }).filter(function (v) { return v > 0; });
    var minLogBill = monthlyValues.length ? Math.log10(Math.min.apply(null, monthlyValues)) : 0;
    var maxLogBill = monthlyValues.length ? Math.log10(Math.max.apply(null, monthlyValues)) : 1;
    var logSpan = Math.max(0.25, maxLogBill - minLogBill);

    listContainer.innerHTML = items.map(function (item) {
      var m = item.model;
      var e = item.estimate;
      var selected = state.compareKeys.indexOf(m.key) !== -1;
      var monthly = engine.formatCurrency(curr === 'USD' ? e.monthlyUsd : e.monthlyCny, curr);
      var perCall = engine.formatCurrency(curr === 'USD' ? e.perCallUsd : e.perCallCny, curr);
      var inP = engine.formatCurrency(e.effectiveInput * mult, curr, { compactPrice: true });
      var outP = engine.formatCurrency(e.effectiveOutput * mult, curr, { compactPrice: true });
      var cacheP = e.cacheSupported
        ? engine.formatCurrency(e.effectiveCacheRead * mult, curr, { compactPrice: true })
        : '不支持';
      var color = PROVIDER_COLORS[m.provider] || 'var(--accent)';
      var heatRatio = e.monthlyUsd > 0 ? Math.max(0.08, Math.min(1, (Math.log10(e.monthlyUsd) - minLogBill) / logSpan)) : 0.1;
      var heatTier = heatRatio <= 0.36 ? 'low' : (heatRatio <= 0.7 ? 'mid' : 'high');
      var heatLabel = heatTier === 'low' ? '高性价比档' : (heatTier === 'mid' ? '均衡主力档' : '旗舰高价档');

      return '<article id="' + escapeHtml(m.anchor) + '" class="ai-model-card' +
        (selected ? ' is-selected' : '') +
        (state.highlightedAnchor === m.anchor ? ' is-flash' : '') +
        '" style="--provider-color:' + color + '">' +
        '<div class="ai-model-card__head">' +
          '<div class="ai-model-card__provider"><span class="ai-provider-pill"><span class="ai-dot" style="background:' + color + '"></span>' + escapeHtml(m.provider_name) + '</span>' +
            (item.recent ? '<span class="ai-new-pill">NEW</span>' : '') +
          '</div>' +
          '<button type="button" class="ai-compare-toggle' + (selected ? ' is-selected' : '') + '" data-toggle-compare="' + escapeHtml(m.key) + '" aria-pressed="' + String(selected) + '">' +
            (selected ? '✓ 已加入 PK' : '+ 对比') +
          '</button>' +
        '</div>' +
        '<div class="ai-model-card__main">' +
          '<div><h3>' + escapeHtml(m.name) + '</h3><p class="ai-model-card__id">' + escapeHtml(m.id) + (m.release_date ? ' · ' + escapeHtml(m.release_date) : '') + '</p></div>' +
          '<div class="ai-model-card__bill"><small>预估月账单</small><strong>' + monthly + '</strong><span>单次约 ' + perCall + '</span></div>' +
        '</div>' +
        '<div class="ai-cost-meter" data-tier="' + heatTier + '">' +
          '<div class="ai-cost-meter__track"><span style="width:' + Math.round(heatRatio * 100) + '%"></span></div>' +
          '<small>' + heatLabel + '</small>' +
        '</div>' +
        '<dl class="ai-model-card__metrics">' +
          '<div><dt>输入 / 1M</dt><dd>' + inP + '</dd></div>' +
          '<div><dt>输出 / 1M</dt><dd>' + outP + '</dd></div>' +
          '<div><dt>缓存读 / 1M</dt><dd>' + cacheP + '</dd></div>' +
          '<div><dt>上下文窗口</dt><dd>' + engine.formatContext(m.context) + '</dd></div>' +
        '</dl>' +
        '<div class="ai-model-card__badges">' + renderCapabilityBadges(m, e) + '</div>' +
      '</article>';
    }).join('');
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

  function renderCompareDialog() {
    if (!compareBodyEl) return;
    var selectedModels = state.compareKeys.map(function (k) { return modelsByKey.get(k); }).filter(Boolean);
    if (selectedModels.length < 2) {
      compareBodyEl.innerHTML = '<p class="ai-radar__empty">请至少选择 2 个模型进行并排对比。</p>';
      return;
    }

    var curr = state.currency;
    var mult = curr === 'USD' ? 1 : fxRate;
    var rows = engine.buildComparison(selectedModels, state.workload, fxRate, curr);
    var budgetLabel = curr === 'USD' ? '$15 预算可调用' : '¥100 预算可调用';

    compareBodyEl.innerHTML =
      '<div class="ai-pk-summary">' +
        '工作量：每日 <strong>' + state.workload.callsPerDay.toLocaleString('en-US') + '</strong> 次 · 输入 <strong>' + engine.formatContext(state.workload.inputTokens) + '</strong> · 输出 <strong>' + engine.formatContext(state.workload.outputTokens) + '</strong> · Cache 命中 <strong>' + state.workload.cacheHitRate + '%</strong>' +
      '</div>' +
      '<div class="ai-pk-grid">' +
        rows.map(function (row) {
          var m = row.model;
          var e = row.estimate;
          var monthly = engine.formatCurrency(curr === 'USD' ? e.monthlyUsd : e.monthlyCny, curr);
          var perCall = engine.formatCurrency(curr === 'USD' ? e.perCallUsd : e.perCallCny, curr);
          var inP = engine.formatCurrency(e.effectiveInput * mult, curr, { compactPrice: true });
          var outP = engine.formatCurrency(e.effectiveOutput * mult, curr, { compactPrice: true });
          var cacheP = e.cacheSupported ? engine.formatCurrency(e.effectiveCacheRead * mult, curr, { compactPrice: true }) : '不支持';
          return '<article class="ai-pk-col' + (row.isCheapest ? ' is-winner' : '') + '">' +
            '<div class="ai-pk-col__head">' +
              '<span class="ai-pk-col__provider">' + escapeHtml(m.provider_name) + '</span>' +
              (row.isCheapest
                ? '<span class="ai-pk-badge is-best">当前最省</span>'
                : '<span class="ai-pk-badge">约为最省 ' + row.ratioToCheapest + 'x</span>') +
            '</div>' +
            '<h3>' + escapeHtml(m.name) + '</h3>' +
            '<div class="ai-pk-col__price"><strong>' + monthly + '</strong><small>每月预估 · 单次 ' + perCall + '</small></div>' +
            '<dl class="ai-pk-dl">' +
              '<div><dt>输入 / 输出 (1M)</dt><dd>' + inP + ' / ' + outP + '</dd></div>' +
              '<div><dt>缓存读取 (1M)</dt><dd>' + cacheP + (e.cacheSupported ? '（省 ' + e.cacheSavingsPct + '%）' : '') + '</dd></div>' +
              '<div><dt>' + budgetLabel + '</dt><dd>' + row.callsPerBudget.toLocaleString('en-US') + ' 次</dd></div>' +
              '<div><dt>上下文 / 最大输出</dt><dd>' + engine.formatContext(m.context) + ' / ' + (m.max_output ? engine.formatContext(m.max_output) : '—') + '</dd></div>' +
              '<div><dt>深度思考 / 工具</dt><dd>' + (m.capabilities.reasoning ? '支持' : '否') + ' / ' + (m.capabilities.tool_call ? '支持' : '否') + '</dd></div>' +
              '<div><dt>多模态输入</dt><dd>' + ([m.capabilities.vision && '视觉', m.capabilities.audio && '音频', m.capabilities.video && '视频', m.capabilities.pdf && 'PDF'].filter(Boolean).join(' · ') || '纯文本') + '</dd></div>' +
              '<div><dt>发布日期</dt><dd>' + escapeHtml(m.release_date || '—') + '</dd></div>' +
            '</dl>' +
          '</article>';
        }).join('') +
      '</div>';
  }

  function renderHeroTelemetry(items) {
    var curr = state.currency;
    var sortedByCost = items.slice().sort(function (a, b) {
      return a.estimate.monthlyUsd - b.estimate.monthlyUsd;
    });
    if (sortedByCost.length > 0) {
      var best = sortedByCost[0];
      var med = sortedByCost[Math.floor(sortedByCost.length / 2)];
      if (kpiCheapestCostEl) {
        kpiCheapestCostEl.textContent = engine.formatCurrency(curr === 'USD' ? best.estimate.monthlyUsd : best.estimate.monthlyCny, curr);
      }
      if (kpiCheapestNameEl) {
        kpiCheapestNameEl.textContent = best.model.name + ' · ' + best.model.provider_name;
      }
      if (kpiMedianCostEl) {
        kpiMedianCostEl.textContent = engine.formatCurrency(curr === 'USD' ? med.estimate.monthlyUsd : med.estimate.monthlyCny, curr);
      }
    } else {
      if (kpiCheapestCostEl) kpiCheapestCostEl.textContent = '—';
      if (kpiCheapestNameEl) kpiCheapestNameEl.textContent = '当前筛选无匹配模型';
      if (kpiMedianCostEl) kpiMedianCostEl.textContent = '—';
    }

    if (kpiMatchedCountEl) {
      kpiMatchedCountEl.textContent = '当前匹配 ' + items.length + ' / ' + models.length + ' 个模型';
    }

    var maxSave = 0;
    var cacheCount = 0;
    var recentCount = 0;
    items.forEach(function (it) {
      if (it.estimate.cacheSupported) {
        cacheCount++;
        if (it.estimate.cacheSavingsPct > maxSave) maxSave = it.estimate.cacheSavingsPct;
      }
      if (it.recent) recentCount++;
    });

    if (kpiMaxSaveEl) kpiMaxSaveEl.textContent = maxSave > 0 ? ('-' + maxSave.toFixed(0) + '%') : '0%';
    if (kpiCacheSummaryEl) kpiCacheSummaryEl.textContent = cacheCount + ' 个模型支持 Prompt Cache';
    if (kpiRecentCountEl) kpiRecentCountEl.textContent = recentCount + ' 款';
  }

  function renderAll() {
    syncWorkloadInputs();
    var items = engine.filterAndSortModels(models, state.filters, state.workload, fxRate, referenceDate);
    renderHeroTelemetry(items);
    renderScatter(items);
    renderModelList(items);
    renderCompareDock();
    if (compareDialog && compareDialog.open) {
      renderCompareDialog();
    }
  }

  function toggleCompare(key) {
    if (!modelsByKey.has(key)) return;
    var idx = state.compareKeys.indexOf(key);
    if (idx !== -1) {
      state.compareKeys.splice(idx, 1);
    } else if (state.compareKeys.length < 4) {
      state.compareKeys.push(key);
    } else {
      state.compareKeys.shift();
      state.compareKeys.push(key);
    }
    renderAll();
  }

  function jumpToAnchor(anchor) {
    if (!anchor || !modelsByAnchor.has(anchor)) return;
    // Clear filters if target is hidden
    state.filters.query = '';
    state.filters.provider = 'all';
    state.filters.region = 'all';
    state.filters.capability = 'all';
    if (searchInput) searchInput.value = '';
    if (providerSelect) providerSelect.value = 'all';
    syncFilterButtons();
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

  function syncFilterButtons() {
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

  // Event bindings
  presetButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var id = btn.getAttribute('data-preset-id');
      var preset = engine.PRESETS.find(function (p) { return p.id === id; });
      if (!preset) return;
      state.workload = engine.normalizeWorkload(Object.assign({}, preset, { preset: preset.id }));
      saveStoredPref();
      renderAll();
    });
  });

  function onWorkloadInput() {
    state.workload = engine.normalizeWorkload({
      preset: 'custom',
      callsPerDay: callsInput ? callsInput.value : state.workload.callsPerDay,
      inputTokens: inputTokensInput ? inputTokensInput.value : state.workload.inputTokens,
      outputTokens: outputTokensInput ? outputTokensInput.value : state.workload.outputTokens,
      cacheHitRate: cacheRangeInput ? cacheRangeInput.value : state.workload.cacheHitRate
    });
    saveStoredPref();
    renderAll();
  }

  [callsInput, inputTokensInput, outputTokensInput, cacheRangeInput].forEach(function (el) {
    if (el) el.addEventListener('input', onWorkloadInput);
  });

  currencyButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.currency = btn.getAttribute('data-currency') === 'USD' ? 'USD' : 'CNY';
      saveStoredPref();
      renderAll();
    });
  });

  viewButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.viewMode = btn.getAttribute('data-view-mode') === 'table' ? 'table' : 'cards';
      saveStoredPref();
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

  regionButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      state.filters.region = btn.getAttribute('data-filter-region') || 'all';
      syncFilterButtons();
      renderAll();
    });
  });

  capButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var cap = btn.getAttribute('data-filter-cap') || 'all';
      state.filters.capability = state.filters.capability === cap && cap !== 'all' ? 'all' : cap;
      syncFilterButtons();
      renderAll();
    });
  });

  if (sortSelect) {
    sortSelect.addEventListener('change', function () {
      state.filters.sort = sortSelect.value || 'monthly-asc';
      renderAll();
    });
  }

  if (resetFiltersBtn) {
    resetFiltersBtn.addEventListener('click', function () {
      state.filters = { query: '', provider: 'all', region: 'all', capability: 'all', sort: 'monthly-asc' };
      if (searchInput) searchInput.value = '';
      if (providerSelect) providerSelect.value = 'all';
      if (sortSelect) sortSelect.value = 'monthly-asc';
      syncFilterButtons();
      renderAll();
    });
  }

  root.addEventListener('click', function (event) {
    var toggleBtn = event.target.closest('[data-toggle-compare]');
    if (toggleBtn) {
      toggleCompare(toggleBtn.getAttribute('data-toggle-compare'));
      return;
    }

    var removeBtn = event.target.closest('[data-remove-compare]');
    if (removeBtn) {
      toggleCompare(removeBtn.getAttribute('data-remove-compare'));
      return;
    }

    var jumpBtn = event.target.closest('[data-jump-anchor]');
    if (jumpBtn) {
      jumpToAnchor(jumpBtn.getAttribute('data-jump-anchor'));
      return;
    }

    var legendBtn = event.target.closest('[data-legend-provider]');
    if (legendBtn) {
      var pid = legendBtn.getAttribute('data-legend-provider');
      state.filters.provider = state.filters.provider === pid ? 'all' : pid;
      if (providerSelect) providerSelect.value = state.filters.provider;
      renderAll();
      return;
    }

    var dot = event.target.closest('[data-scatter-key]');
    if (dot) {
      toggleCompare(dot.getAttribute('data-scatter-key'));
    }
  });

  if (scatterSvg && scatterTooltip) {
    function showScatterTip(dot) {
      var key = dot.getAttribute('data-scatter-key');
      var m = modelsByKey.get(key);
      if (!m) return;
      var est = engine.estimateModelCost(m, state.workload, fxRate);
      var monthly = engine.formatCurrency(state.currency === 'USD' ? est.monthlyUsd : est.monthlyCny, state.currency);
      var blended = engine.formatCurrency(state.currency === 'USD' ? est.blendedUsdPerM : est.blendedCnyPerM, state.currency, { compactPrice: true });
      scatterTooltip.innerHTML =
        '<strong>' + escapeHtml(m.name) + '</strong>' +
        '<span>' + escapeHtml(m.provider_name) + ' · 上下文 ' + engine.formatContext(m.context) + '</span>' +
        '<span>综合单价 ' + blended + '/1M · 月账单 <b>' + monthly + '</b></span>' +
        '<small>点击圆点加入或取消 PK 对比</small>';
      scatterTooltip.hidden = false;
    }

    scatterSvg.addEventListener('mouseover', function (event) {
      var dot = event.target.closest('[data-scatter-key]');
      if (dot) showScatterTip(dot);
    });

    scatterSvg.addEventListener('focusin', function (event) {
      var dot = event.target.closest('[data-scatter-key]');
      if (dot) showScatterTip(dot);
    });

    scatterSvg.addEventListener('mouseleave', function () {
      scatterTooltip.hidden = true;
    });
  }

  if (shareBtn) {
    shareBtn.addEventListener('click', function () {
      writeClipboard(buildShareUrl()).then(function () {
        flashButton(shareBtn, '链接已复制');
      });
    });
  }

  if (openCompareBtn && compareDialog) {
    openCompareBtn.addEventListener('click', function () {
      renderCompareDialog();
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

  closeCompareBtns.forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (typeof compareDialog.close === 'function') compareDialog.close();
      else compareDialog.removeAttribute('open');
    });
  });

  if (compareDialog) {
    compareDialog.addEventListener('click', function (event) {
      if (event.target === compareDialog && typeof compareDialog.close === 'function') {
        compareDialog.close();
      }
    });
  }

  if (exportMdBtn) {
    exportMdBtn.addEventListener('click', function () {
      var selectedModels = state.compareKeys.map(function (k) { return modelsByKey.get(k); }).filter(Boolean);
      var md = engine.exportComparisonMarkdown(selectedModels, state.workload, fxRate, state.currency);
      writeClipboard(md).then(function () {
        flashButton(exportMdBtn, '已复制 Markdown');
      });
    });
  }

  if (copyShareDialogBtn) {
    copyShareDialogBtn.addEventListener('click', function () {
      writeClipboard(buildShareUrl()).then(function () {
        flashButton(copyShareDialogBtn, '分享链接已复制');
      });
    });
  }

  // Initial render
  syncFilterButtons();
  renderAll();

  // Handle initial hash anchor or single-model handoff from /models/
  if (window.location.hash) {
    var initialAnchor = decodeURIComponent(window.location.hash.replace(/^#/, ''));
    if (modelsByAnchor.has(initialAnchor)) {
      setTimeout(function () { jumpToAnchor(initialAnchor); }, 60);
    }
  } else if (queryState && state.compareKeys.length === 1) {
    var handedModel = modelsByKey.get(state.compareKeys[0]);
    if (handedModel) {
      setTimeout(function () { jumpToAnchor(handedModel.anchor); }, 80);
    }
  }

  // Auto-open PK dialog if URL share link carries >= 2 compare models
  if (queryState && state.compareKeys.length >= 2 && compareDialog) {
    renderCompareDialog();
    if (typeof compareDialog.showModal === 'function') compareDialog.showModal();
    else compareDialog.setAttribute('open', '');
  }
})();
