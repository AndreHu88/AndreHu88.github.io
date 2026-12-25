(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.JackFxRadar = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STORAGE_KEY = 'jack-blog-fx-wallet-v1';

  function round2(value) {
    return Math.round(value * 100) / 100;
  }

  function formatCny(value) {
    if (!Number.isFinite(value)) return '—';
    return '¥' + value.toFixed(2);
  }

  function formatOriginalAmount(amount, currencyMeta) {
    if (!Number.isFinite(amount)) return '—';
    var symbol = (currencyMeta && currencyMeta.symbol) || '';
    var code = currencyMeta && currencyMeta.code;
    var isIntCurrency = (code === 'JPY' || code === 'IDR') && Number.isInteger(amount);
    var numStr = isIntCurrency
      ? amount.toLocaleString('en-US')
      : amount.toFixed(2).replace(/\.00$/, '');
    return symbol + numStr;
  }

  function calculateSubscriptionCost(sub, currencies) {
    var fx = currencies && currencies[sub.currency];
    if (!fx || !Number.isFinite(Number(sub.amount)) || Number(sub.amount) <= 0) {
      return null;
    }
    var amount = Number(sub.amount);
    var monthlyOriginal = sub.cycle === 'yearly' ? amount / 12 : amount;
    var monthlyCny = monthlyOriginal * fx.rate_cny;
    var yearlyCny = monthlyCny * 12;
    var minMonthlyCny = monthlyOriginal * fx.min_180d_rate_cny;
    var maxMonthlyCny = monthlyOriginal * fx.max_180d_rate_cny;
    var savedVsHighMonthly = maxMonthlyCny - monthlyCny;

    return {
      monthlyCny: round2(monthlyCny),
      yearlyCny: round2(yearlyCny),
      minMonthlyCny: round2(minMonthlyCny),
      maxMonthlyCny: round2(maxMonthlyCny),
      savedVsHighMonthly: round2(savedVsHighMonthly),
      percentile: fx.percentile,
      signalLevel: fx.signal_level
    };
  }

  function summarizeWallet(allSubscriptions, selectedIds, currencies) {
    var selectedSet = new Set(selectedIds || []);
    var monthlyCny = 0;
    var yearlyCny = 0;
    var maxMonthlyCny = 0;
    var count = 0;

    (allSubscriptions || []).forEach(function (sub) {
      if (!selectedSet.has(sub.id)) return;
      var cost = calculateSubscriptionCost(sub, currencies);
      if (!cost) return;
      count += 1;
      monthlyCny += cost.monthlyCny;
      yearlyCny += cost.yearlyCny;
      maxMonthlyCny += cost.maxMonthlyCny;
    });

    return {
      count: count,
      monthlyCny: round2(monthlyCny),
      yearlyCny: round2(yearlyCny),
      savedVsHighMonthly: round2(maxMonthlyCny - monthlyCny)
    };
  }

  function sliceHistoryByDays(history, days) {
    if (!Array.isArray(history) || !history.length) return [];
    if (!days || days >= 180) return history.slice();
    var lastDateMs = Date.parse(history[history.length - 1][0] + 'T00:00:00Z');
    var cutoffMs = lastDateMs - days * 86400000;
    var sliced = history.filter(function (point) {
      return Date.parse(point[0] + 'T00:00:00Z') >= cutoffMs;
    });
    return sliced.length >= 2 ? sliced : history.slice(-Math.min(history.length, 10));
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>'"]/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[ch];
    });
  }

  function loadWalletState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { selected: [], custom: [] };
      var parsed = JSON.parse(raw);
      return {
        selected: Array.isArray(parsed.selected) ? parsed.selected : [],
        custom: Array.isArray(parsed.custom) ? parsed.custom : []
      };
    } catch (error) {
      return { selected: [], custom: [] };
    }
  }

  function saveWalletState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        selected: state.selected,
        custom: state.custom
      }));
    } catch (error) {
      // Ignore storage quota / private mode failures
    }
  }

  function renderSparkline(container, fx) {
    var points = fx.history || [];
    if (points.length < 2) return;
    var width = 240;
    var height = 42;
    var pad = 3;
    var values = points.map(function (p) { return p[1]; });
    var min = Math.min.apply(null, values);
    var max = Math.max.apply(null, values);
    var span = max - min || 1;

    var coords = points.map(function (p, idx) {
      var x = pad + (idx / (points.length - 1)) * (width - pad * 2);
      var y = height - pad - ((p[1] - min) / span) * (height - pad * 2);
      return x.toFixed(1) + ',' + y.toFixed(1);
    });

    var gradId = 'fx-spark-grad-' + String(fx.code || 'usd').toLowerCase();
    var areaPoints = coords.join(' ') + ' ' + (width - pad).toFixed(1) + ',' + (height - pad) + ' ' + pad + ',' + (height - pad);
    container.innerHTML =
      '<svg viewBox="0 0 ' + width + ' ' + height + '" preserveAspectRatio="none">' +
      '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="var(--card-accent)" stop-opacity="0.34"></stop>' +
      '<stop offset="100%" stop-color="var(--card-accent)" stop-opacity="0.0"></stop>' +
      '</linearGradient></defs>' +
      '<polygon fill="url(#' + gradId + ')" points="' + areaPoints + '"></polygon>' +
      '<polyline class="fx-spark-line" points="' + coords.join(' ') + '"></polyline>' +
      '</svg>';
  }

  function initApp() {
    if (typeof document === 'undefined') return;
    var rootEl = document.querySelector('[data-fx-radar-app]');
    if (!rootEl) return;

    var fxDataEl = document.getElementById('fx-radar-data');
    var subsDataEl = document.getElementById('fx-subscriptions-data');
    if (!fxDataEl || !subsDataEl) return;

    var fxData = JSON.parse(fxDataEl.textContent || '{}');
    var presetSubs = JSON.parse(subsDataEl.textContent || '[]');
    var currencies = fxData.currencies || {};
    if (!currencies.USD) return;

    var wallet = loadWalletState();
    var validIds = new Set(wallet.custom.concat(presetSubs).map(function (item) { return item.id; }));
    var cleanedSelected = wallet.selected.filter(function (id) { return validIds.has(id); });
    if (cleanedSelected.length !== wallet.selected.length) {
      saveWalletState({ selected: cleanedSelected, custom: wallet.custom });
    }
    var state = {
      activeCurrency: 'USD',
      windowDays: 180,
      productFilter: 'ALL',
      tierFilter: 't20',
      regionFilter: 'ALL',
      sortBy: 'price_asc',
      selected: cleanedSelected,
      custom: wallet.custom
    };

    var chartStage = rootEl.querySelector('[data-chart-stage]');
    var chartHeading = rootEl.querySelector('[data-chart-heading]');
    var readoutDate = rootEl.querySelector('[data-readout-date]');
    var readoutValue = rootEl.querySelector('[data-readout-value]');
    var readoutNote = rootEl.querySelector('[data-readout-note]');
    var calcCurrency = rootEl.querySelector('[data-calc-currency]');
    var calcAmount = rootEl.querySelector('[data-calc-amount]');
    var calcToday = rootEl.querySelector('[data-calc-today]');
    var calcBand = rootEl.querySelector('[data-calc-band]');
    var calcDiff = rootEl.querySelector('[data-calc-diff]');
    var subsGrid = rootEl.querySelector('[data-subs-grid]');
    var customToggle = rootEl.querySelector('[data-custom-toggle]');
    var customForm = rootEl.querySelector('[data-custom-sub-form]');
    var customError = rootEl.querySelector('[data-custom-sub-error]');
    var walletCount = rootEl.querySelector('[data-wallet-count]');
    var walletMonthly = rootEl.querySelector('[data-wallet-monthly]');
    var walletYearly = rootEl.querySelector('[data-wallet-yearly]');
    var walletVsHigh = rootEl.querySelector('[data-wallet-vs-high]');
    var walletTip = rootEl.querySelector('[data-wallet-tip]');
    var walletReset = rootEl.querySelector('[data-wallet-reset]');

    Object.keys(currencies).forEach(function (code) {
      var sparkEl = rootEl.querySelector('[data-fx-spark="' + code + '"]');
      if (sparkEl) renderSparkline(sparkEl, currencies[code]);
    });

    function getAllSubs() {
      return state.custom.concat(presetSubs);
    }

    function updateReadout(fx, point) {
      var rateDisplay = (point[1] * fx.unit).toFixed(4);
      var diffPct = fx.rate_cny > 0 ? (((point[1] - fx.rate_cny) / fx.rate_cny) * 100) : 0;
      readoutDate.textContent = point[0];
      readoutValue.textContent = '¥' + rateDisplay + ' / ' + fx.unit_label;
      if (point[0] === fx.history[fx.history.length - 1][0]) {
        readoutNote.textContent = '最新交易日 · ' + fx.signal_label;
      } else {
        var sign = diffPct > 0 ? '+' : '';
        readoutNote.textContent = '当日较今日 ' + sign + diffPct.toFixed(2) + '%';
      }
    }

    function renderChart() {
      var fx = currencies[state.activeCurrency];
      if (!fx || !chartStage) return;
      var series = sliceHistoryByDays(fx.history, state.windowDays);
      if (series.length < 2) return;

      chartHeading.textContent = fx.name + '（' + fx.code + '）近 ' + state.windowDays + ' 天人民币走势';
      updateReadout(fx, series[series.length - 1]);

      var width = 720;
      var height = 175;
      var padLeft = 58;
      var padRight = 18;
      var padTop = 14;
      var padBottom = 26;
      var plotW = width - padLeft - padRight;
      var plotH = height - padTop - padBottom;

      var displayVals = series.map(function (p) { return p[1] * fx.unit; });
      var rawMin = Math.min.apply(null, displayVals);
      var rawMax = Math.max.apply(null, displayVals);
      var padding = (rawMax - rawMin) * 0.12 || rawMax * 0.02 || 0.1;
      var yMin = rawMin - padding;
      var yMax = rawMax + padding;
      var ySpan = yMax - yMin || 1;

      function xAt(idx) {
        return padLeft + (idx / (series.length - 1)) * plotW;
      }
      function yAt(val) {
        return padTop + (1 - (val - yMin) / ySpan) * plotH;
      }

      var coords = series.map(function (p, idx) {
        return xAt(idx).toFixed(1) + ',' + yAt(p[1] * fx.unit).toFixed(1);
      });
      var areaCoords =
        coords.join(' ') +
        ' ' + xAt(series.length - 1).toFixed(1) + ',' + (padTop + plotH).toFixed(1) +
        ' ' + xAt(0).toFixed(1) + ',' + (padTop + plotH).toFixed(1);

      var yTicks = [rawMax, (rawMax + rawMin) / 2, rawMin];
      var gridSvg = yTicks.map(function (val) {
        var y = yAt(val).toFixed(1);
        return (
          '<line class="fx-chart-grid" x1="' + padLeft + '" y1="' + y + '" x2="' + (width - padRight) + '" y2="' + y + '"></line>' +
          '<text class="fx-chart-axis" x="' + (padLeft - 8) + '" y="' + (Number(y) + 4) + '" text-anchor="end">¥' + val.toFixed(3) + '</text>'
        );
      }).join('');

      var xTickIndices = [0, Math.floor((series.length - 1) / 2), series.length - 1];
      var xAxisSvg = xTickIndices.map(function (idx, i) {
        var anchor = i === 0 ? 'start' : (i === 2 ? 'end' : 'middle');
        return '<text class="fx-chart-axis" x="' + xAt(idx).toFixed(1) + '" y="' + (height - 8) + '" text-anchor="' + anchor + '">' + series[idx][0].slice(5) + '</text>';
      }).join('');

      var medianY = yAt(fx.median_180d);
      var medianLine = (fx.median_180d >= yMin && fx.median_180d <= yMax)
        ? '<line class="fx-chart-median" x1="' + padLeft + '" y1="' + medianY.toFixed(1) + '" x2="' + (width - padRight) + '" y2="' + medianY.toFixed(1) + '"></line>'
        : '';

      var lastX = xAt(series.length - 1).toFixed(1);
      var lastY = yAt(displayVals[displayVals.length - 1]).toFixed(1);

      chartStage.innerHTML =
        '<svg class="fx-chart-svg" viewBox="0 0 ' + width + ' ' + height + '" role="img" aria-label="' + escapeHtml(fx.name) + '汇率走势图">' +
        '<defs><linearGradient id="fx-main-area-grad" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0%" stop-color="var(--fx-active-color)" stop-opacity="0.32"></stop>' +
        '<stop offset="100%" stop-color="var(--fx-active-color)" stop-opacity="0.0"></stop>' +
        '</linearGradient></defs>' +
        gridSvg +
        medianLine +
        '<polygon fill="url(#fx-main-area-grad)" points="' + areaCoords + '"></polygon>' +
        '<polyline class="fx-chart-line" points="' + coords.join(' ') + '"></polyline>' +
        '<line class="fx-chart-crosshair" data-chart-crosshair x1="' + lastX + '" y1="' + padTop + '" x2="' + lastX + '" y2="' + (padTop + plotH) + '" hidden></line>' +
        '<circle class="fx-chart-dot-halo" data-chart-halo cx="' + lastX + '" cy="' + lastY + '" r="9"></circle>' +
        '<circle class="fx-chart-dot" data-chart-dot cx="' + lastX + '" cy="' + lastY + '" r="5"></circle>' +
        xAxisSvg +
        '<rect class="fx-chart-hit" data-chart-hit x="' + padLeft + '" y="' + padTop + '" width="' + plotW + '" height="' + plotH + '" fill="transparent"></rect>' +
        '</svg>';

      var svg = chartStage.querySelector('svg');
      var hit = chartStage.querySelector('[data-chart-hit]');
      var crosshair = chartStage.querySelector('[data-chart-crosshair]');
      var halo = chartStage.querySelector('[data-chart-halo]');
      var dot = chartStage.querySelector('[data-chart-dot]');

      function focusClientX(clientX) {
        var rect = svg.getBoundingClientRect();
        if (!rect.width) return;
        var svgX = ((clientX - rect.left) / rect.width) * width;
        var ratio = Math.max(0, Math.min(1, (svgX - padLeft) / plotW));
        var idx = Math.round(ratio * (series.length - 1));
        var point = series[idx];
        var px = xAt(idx).toFixed(1);
        var py = yAt(point[1] * fx.unit).toFixed(1);
        crosshair.setAttribute('x1', px);
        crosshair.setAttribute('x2', px);
        crosshair.hidden = false;
        if (halo) {
          halo.setAttribute('cx', px);
          halo.setAttribute('cy', py);
        }
        dot.setAttribute('cx', px);
        dot.setAttribute('cy', py);
        updateReadout(fx, point);
      }

      hit.addEventListener('pointermove', function (event) { focusClientX(event.clientX); });
      hit.addEventListener('pointerdown', function (event) { focusClientX(event.clientX); });
      hit.addEventListener('pointerleave', function () {
        crosshair.hidden = true;
        if (halo) {
          halo.setAttribute('cx', lastX);
          halo.setAttribute('cy', lastY);
        }
        dot.setAttribute('cx', lastX);
        dot.setAttribute('cy', lastY);
        updateReadout(fx, series[series.length - 1]);
      });
    }

    function updateQuickCalc() {
      var code = calcCurrency.value;
      var fx = currencies[code];
      var amount = Number(calcAmount.value);
      if (!fx || !Number.isFinite(amount) || amount < 0) {
        calcToday.textContent = '—';
        calcBand.textContent = '—';
        calcDiff.textContent = '—';
        return;
      }
      var today = amount * fx.rate_cny;
      var low = amount * fx.min_180d_rate_cny;
      var high = amount * fx.max_180d_rate_cny;
      var saved = high - today;
      calcToday.textContent = formatCny(today);
      calcBand.textContent = formatCny(low) + ' ~ ' + formatCny(high);
      calcDiff.textContent = saved >= 0.01 ? '省 ' + formatCny(saved) : '接近半年高位';
    }

    function updateWalletView() {
      var summary = summarizeWallet(getAllSubs(), state.selected, currencies);
      walletCount.textContent = '已选 ' + summary.count + ' 项';
      walletMonthly.textContent = formatCny(summary.monthlyCny);
      walletYearly.textContent = formatCny(summary.yearlyCny);
      if (summary.count === 0) {
        walletVsHigh.textContent = '—';
        walletTip.textContent = '点击下方订阅项勾选「我在付」，自动保存在本地浏览器';
        walletReset.hidden = true;
      } else {
        walletVsHigh.textContent = summary.savedVsHighMonthly >= 0.01
          ? '每月少花 ' + formatCny(summary.savedVsHighMonthly)
          : '处于半年高位';
        walletTip.textContent = '数据仅存于本地浏览器，随时可增删自定义项';
        walletReset.hidden = false;
      }
    }

    function renderSubscriptions() {
      var selectedSet = new Set(state.selected);
      var allSubs = getAllSubs();

      // Precompute cheapest monthly CNY per (product + tier) group to highlight best-value region accurately
      var cheapestByGroup = {};
      allSubs.forEach(function (sub) {
        if (!sub.category) return;
        var groupKey = sub.category + ':' + (sub.tier || 'custom');
        var cost = calculateSubscriptionCost(sub, currencies);
        if (!cost) return;
        if (!cheapestByGroup[groupKey] || cost.monthlyCny < cheapestByGroup[groupKey].monthlyCny) {
          cheapestByGroup[groupKey] = { id: sub.id, monthlyCny: cost.monthlyCny };
        }
      });

      var visible = allSubs.filter(function (sub) {
        if (state.regionFilter === 'SELECTED') return selectedSet.has(sub.id);
        var matchProduct = state.productFilter === 'ALL' || sub.category === state.productFilter;
        if (!matchProduct) return false;
        var matchTier = state.tierFilter === 'ALL' || sub.custom || sub.tier === state.tierFilter;
        if (!matchTier) return false;
        if (state.regionFilter === 'ALL') return true;
        return sub.currency === state.regionFilter;
      });

      var enriched = visible.map(function (sub) {
        return { sub: sub, cost: calculateSubscriptionCost(sub, currencies) };
      }).filter(function (entry) { return Boolean(entry.cost); });

      if (state.sortBy === 'price_asc') {
        enriched.sort(function (a, b) {
          return a.cost.monthlyCny - b.cost.monthlyCny;
        });
      }

      if (!enriched.length) {
        subsGrid.innerHTML = '<p class="fx-subs__empty">当前筛选组合下暂无订阅项，试试切换其他产品或地区。</p>';
        return;
      }

      subsGrid.innerHTML = enriched.map(function (entry) {
        var sub = entry.sub;
        var cost = entry.cost;
        var fx = currencies[sub.currency];
        var isSelected = selectedSet.has(sub.id);
        var groupKey = sub.category ? (sub.category + ':' + (sub.tier || 'custom')) : '';
        var isBest = Boolean(groupKey && cheapestByGroup[groupKey] && cheapestByGroup[groupKey].id === sub.id);
        var cycleText = sub.cycle === 'yearly' ? '/年' : '/月';
        var origText = formatOriginalAmount(Number(sub.amount), fx) + cycleText;
        var diffBadge = cost.savedVsHighMonthly >= 0.5
          ? '较半年高点省 ' + formatCny(cost.savedVsHighMonthly) + '/月'
          : '半年区间 ' + formatCny(cost.minMonthlyCny) + '~' + formatCny(cost.maxMonthlyCny);

        return (
          '<article class="fx-sub-card' + (isSelected ? ' is-selected' : '') + (isBest ? ' is-best' : '') + '" data-sub-card="' + escapeHtml(sub.id) + '" data-brand="' + escapeHtml(sub.category || 'custom') + '">' +
          '<div class="fx-sub-card__head">' +
          '<div>' +
          '<div class="fx-sub-card__badges">' +
          '<span class="fx-region-pill fx-region-pill--' + escapeHtml(sub.currency.toLowerCase()) + '">' + escapeHtml(sub.region_label || fx.region) + ' · ' + escapeHtml(sub.currency) + '</span>' +
          (sub.tier_label ? '<span class="fx-custom-pill">' + escapeHtml(sub.tier_label) + '</span>' : '') +
          (isBest ? '<span class="fx-best-pill">同档最省</span>' : '') +
          (sub.custom ? '<span class="fx-custom-pill">自定义</span>' : '') +
          '</div>' +
          '<h3>' + escapeHtml(sub.name) + '</h3>' +
          '</div>' +
          '<div class="fx-sub-card__price">' +
          '<strong>' + formatCny(cost.monthlyCny) + '<small>/月</small></strong>' +
          '<span>' + escapeHtml(origText) + '</span>' +
          '</div>' +
          '</div>' +
          '<p class="fx-sub-card__note">' + escapeHtml(sub.note || '自定义外币订阅') + '</p>' +
          '<div class="fx-sub-card__foot">' +
          '<small class="fx-sub-card__diff">' + escapeHtml(diffBadge) + '</small>' +
          '<div class="fx-sub-card__actions">' +
          (sub.custom ? '<button type="button" class="fx-remove-btn" data-remove-custom="' + escapeHtml(sub.id) + '" aria-label="删除自定义订阅">删除</button>' : '') +
          '<button type="button" class="fx-toggle-btn' + (isSelected ? ' is-selected' : '') + '" data-toggle-sub="' + escapeHtml(sub.id) + '" aria-pressed="' + String(isSelected) + '">' +
          (isSelected ? '已在账单 ✓' : '+ 加入账单') +
          '</button>' +
          '</div>' +
          '</div>' +
          '</article>'
        );
      }).join('');
    }

    function setActiveCurrency(code) {
      if (!currencies[code]) return;
      state.activeCurrency = code;
      rootEl.setAttribute('data-active-currency', code);
      rootEl.querySelectorAll('[data-fx-card]').forEach(function (card) {
        var active = card.getAttribute('data-fx-card') === code;
        card.classList.toggle('is-active', active);
        card.setAttribute('aria-pressed', String(active));
      });
      rootEl.querySelectorAll('[data-chart-currency]').forEach(function (btn) {
        var active = btn.getAttribute('data-chart-currency') === code;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      calcCurrency.value = code;
      updateQuickCalc();
      renderChart();
    }

    rootEl.querySelectorAll('[data-fx-card]').forEach(function (card) {
      card.addEventListener('click', function () {
        setActiveCurrency(card.getAttribute('data-fx-card'));
      });
    });

    rootEl.querySelectorAll('[data-chart-currency]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        setActiveCurrency(btn.getAttribute('data-chart-currency'));
      });
    });

    rootEl.querySelectorAll('[data-chart-window]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.windowDays = Number(btn.getAttribute('data-chart-window')) || 180;
        rootEl.querySelectorAll('[data-chart-window]').forEach(function (other) {
          var active = other === btn;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        });
        renderChart();
      });
    });

    calcCurrency.addEventListener('change', updateQuickCalc);
    calcAmount.addEventListener('input', updateQuickCalc);

    rootEl.querySelectorAll('[data-product-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.productFilter = btn.getAttribute('data-product-filter') || 'ALL';
        rootEl.querySelectorAll('[data-product-filter]').forEach(function (other) {
          var active = other === btn;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        });
        renderSubscriptions();
      });
    });

    rootEl.querySelectorAll('[data-tier-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.tierFilter = btn.getAttribute('data-tier-filter') || 't20';
        rootEl.querySelectorAll('[data-tier-filter]').forEach(function (other) {
          var active = other === btn;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        });
        renderSubscriptions();
      });
    });

    rootEl.querySelectorAll('[data-region-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.regionFilter = btn.getAttribute('data-region-filter') || 'ALL';
        rootEl.querySelectorAll('[data-region-filter]').forEach(function (other) {
          var active = other === btn;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        });
        renderSubscriptions();
      });
    });

    rootEl.querySelectorAll('[data-sort-by]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.sortBy = btn.getAttribute('data-sort-by') || 'price_asc';
        rootEl.querySelectorAll('[data-sort-by]').forEach(function (other) {
          var active = other === btn;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        });
        renderSubscriptions();
      });
    });

    if (customToggle && customForm) {
      customToggle.addEventListener('click', function () {
        var willOpen = customForm.hidden;
        customForm.hidden = !willOpen;
        customToggle.setAttribute('aria-expanded', String(willOpen));
        customToggle.classList.toggle('is-open', willOpen);
        if (!willOpen) customError.hidden = true;
      });
    }

    function toggleSubscriptionSelection(id) {
      var idx = state.selected.indexOf(id);
      if (idx >= 0) state.selected.splice(idx, 1);
      else state.selected.push(id);
      saveWalletState(state);
      updateWalletView();
      renderSubscriptions();
    }

    subsGrid.addEventListener('click', function (event) {
      var removeBtn = event.target.closest('[data-remove-custom]');
      if (removeBtn) {
        var removeId = removeBtn.getAttribute('data-remove-custom');
        state.custom = state.custom.filter(function (item) { return item.id !== removeId; });
        state.selected = state.selected.filter(function (id) { return id !== removeId; });
        saveWalletState(state);
        updateWalletView();
        renderSubscriptions();
        return;
      }
      var toggleBtn = event.target.closest('[data-toggle-sub]');
      if (toggleBtn) {
        toggleSubscriptionSelection(toggleBtn.getAttribute('data-toggle-sub'));
        return;
      }
      var card = event.target.closest('[data-sub-card]');
      if (card) {
        toggleSubscriptionSelection(card.getAttribute('data-sub-card'));
      }
    });

    walletReset.addEventListener('click', function () {
      state.selected = [];
      saveWalletState(state);
      updateWalletView();
      renderSubscriptions();
    });

    customForm.addEventListener('submit', function (event) {
      event.preventDefault();
      var name = String(customForm.elements.name.value || '').trim();
      var currency = customForm.elements.currency.value;
      var amount = Number(customForm.elements.amount.value);
      var cycle = customForm.elements.cycle.value === 'yearly' ? 'yearly' : 'monthly';
      if (!name || !currencies[currency] || !Number.isFinite(amount) || amount <= 0) {
        customError.textContent = '请填写订阅名称和大于 0 的外币金额。';
        customError.hidden = false;
        return;
      }
      customError.hidden = true;
      var customItem = {
        id: 'custom-' + Date.now(),
        name: name,
        region_label: currencies[currency].region,
        currency: currency,
        amount: amount,
        cycle: cycle,
        note: cycle === 'yearly' ? '按年扣费，已折算为月均成本' : '按月扣费',
        custom: true
      };
      state.custom.unshift(customItem);
      state.selected.push(customItem.id);
      saveWalletState(state);
      customForm.reset();
      updateWalletView();
      renderSubscriptions();
    });

    renderChart();
    updateQuickCalc();
    updateWalletView();
    renderSubscriptions();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initApp);
    } else {
      initApp();
    }
  }

  return {
    calculateSubscriptionCost: calculateSubscriptionCost,
    summarizeWallet: summarizeWallet,
    sliceHistoryByDays: sliceHistoryByDays,
    formatCny: formatCny
  };
});
