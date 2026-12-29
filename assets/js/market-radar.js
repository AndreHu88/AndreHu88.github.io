(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.JackMarketRadar = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function round2(value) {
    return Math.round(value * 100) / 100;
  }

  function medianValue(values) {
    if (!Array.isArray(values) || !values.length) return 0;
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function classifyPercentileZone(percentile) {
    var pct = clamp(Number(percentile) || 0, 0, 100);
    if (pct <= 20) return { key: 'low', tone: 'low', label: '3年低位' };
    if (pct <= 35) return { key: 'cool', tone: 'low', label: '3年偏低' };
    if (pct <= 68) return { key: 'mid', tone: 'mid', label: '3年中性' };
    if (pct <= 82) return { key: 'high', tone: 'high', label: '3年偏高' };
    return { key: 'hot', tone: 'high', label: '3年高位' };
  }

  function sortValuations(list, sortKey, sortDir) {
    var copy = Array.isArray(list) ? list.slice() : [];
    var fieldMap = {
      dividend: { field: 'dividend_yield', defaultDir: 'desc' },
      pe_pct: { field: 'pe_percentile', defaultDir: 'asc' },
      pb: { field: 'pb', defaultDir: 'asc' },
      roe: { field: 'roe', defaultDir: 'desc' }
    };
    var cfg = fieldMap[sortKey];
    if (!cfg) return copy;
    var dir = sortDir === 'asc' || sortDir === 'desc' ? sortDir : cfg.defaultDir;
    return copy.sort(function (a, b) {
      var av = Number(a && a[cfg.field]);
      var bv = Number(b && b[cfg.field]);
      var aOk = Number.isFinite(av);
      var bOk = Number.isFinite(bv);
      if (!aOk && !bOk) return 0;
      if (!aOk) return 1;
      if (!bOk) return -1;
      return dir === 'asc' ? av - bv : bv - av;
    });
  }

  function formatMarketBrief(snapshot) {
    if (!snapshot || !snapshot.series) return '';
    var lines = ['【市场速报 · ' + snapshot.as_of + '】'];
    (snapshot.asset_order || []).forEach(function (id) {
      var item = snapshot.series[id];
      if (!item) return;
      var d1 = (item.change_1d_pct > 0 ? '+' : '') + item.change_1d_pct.toFixed(2) + '%';
      var d1y = (item.change_1y_pct > 0 ? '+' : '') + item.change_1y_pct.toFixed(1) + '%';
      lines.push('- ' + item.name + '：' + formatNumber(item.latest, item.decimals) + (item.unit || '') + '（1日 ' + d1 + ' / 1年 ' + d1y + '）');
    });
    var macroParts = (snapshot.macro_order || []).map(function (id) {
      var m = snapshot.series[id];
      return m ? m.short_name + ' ' + formatNumber(m.latest, m.decimals) + (m.unit || '') : '';
    }).filter(Boolean);
    if (macroParts.length) lines.push('宏观：' + macroParts.join(' · '));
    var vals = (snapshot.valuations || []).slice(0, 4).map(function (v) {
      return v.name + ' PE ' + v.pe.toFixed(1) + ' / 股息 ' + v.dividend_yield.toFixed(2) + '%';
    });
    if (vals.length) lines.push('估值：' + vals.join(' · '));
    return lines.join('\n');
  }

  function sliceHistoryByDays(history, days) {
    if (!Array.isArray(history) || !history.length) return [];
    if (!days || days >= 1095) return history.slice();
    var lastMs = Date.parse(history[history.length - 1][0] + 'T00:00:00Z');
    var cutoff = lastMs - days * 86400000;
    var sliced = history.filter(function (pt) {
      return Date.parse(pt[0] + 'T00:00:00Z') >= cutoff;
    });
    return sliced.length >= 2 ? sliced : history.slice(-Math.min(history.length, 10));
  }

  function computeMaxDrawdown(values) {
    var peak = -Infinity;
    var maxDd = 0;
    for (var i = 0; i < values.length; i += 1) {
      var v = values[i];
      if (v > peak) peak = v;
      if (peak > 0) {
        var dd = ((v - peak) / peak) * 100;
        if (dd < maxDd) maxDd = dd;
      }
    }
    return round2(maxDd);
  }

  function alignSeriesByDate(seriesMap, ids, days) {
    var slicedMap = {};
    var dateSet = new Set();
    ids.forEach(function (id) {
      var item = seriesMap[id];
      if (!item || !Array.isArray(item.history)) return;
      var sliced = sliceHistoryByDays(item.history, days);
      slicedMap[id] = sliced;
      sliced.forEach(function (pt) { dateSet.add(pt[0]); });
    });

    var dates = Array.from(dateSet).sort();
    if (dates.length < 2) return { dates: [], normalized: {}, raw: {} };

    var raw = {};
    var normalized = {};
    ids.forEach(function (id) {
      var pts = slicedMap[id] || [];
      if (pts.length < 2) return;
      var ptr = 0;
      var lastVal = pts[0][1];
      var rawArr = [];
      for (var i = 0; i < dates.length; i += 1) {
        while (ptr < pts.length && pts[ptr][0] <= dates[i]) {
          lastVal = pts[ptr][1];
          ptr += 1;
        }
        rawArr.push(lastVal);
      }
      var base = rawArr[0] || 1;
      raw[id] = rawArr;
      normalized[id] = rawArr.map(function (v) {
        return round2(((v - base) / base) * 100);
      });
    });

    return { dates: dates, normalized: normalized, raw: raw };
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>'"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[c];
    });
  }

  function formatNumber(val, decimals) {
    if (!Number.isFinite(Number(val))) return '—';
    var num = Number(val);
    if (Math.abs(num) >= 1000) {
      return num.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    }
    return num.toFixed(decimals);
  }

  function dirClass(val) {
    if (val > 0) return 'mk-up';
    if (val < 0) return 'mk-down';
    return 'mk-flat';
  }

  function badgeClass(val) {
    if (val > 0) return 'mk-badge--up';
    if (val < 0) return 'mk-badge--down';
    return 'mk-badge--flat';
  }

  function buildInteractiveCardSvg(sliced, strokeColor, uid, med3y, height) {
    if (!Array.isArray(sliced) || sliced.length < 2) return '';
    var w = 340;
    var h = height || 78;
    var padX = 3;
    var padY = 7;
    var vals = sliced.map(function (p) { return p[1]; });
    var minV = Math.min.apply(null, vals);
    var maxV = Math.max.apply(null, vals);
    var span = maxV - minV || 1;

    var coords = sliced.map(function (pt, idx) {
      var x = padX + (idx / (sliced.length - 1)) * (w - padX * 2);
      var y = padY + (1 - (pt[1] - minV) / span) * (h - padY * 2);
      return [x, y];
    });

    var linePath = 'M ' + coords.map(function (c) { return c[0].toFixed(1) + ' ' + c[1].toFixed(1); }).join(' L ');
    var areaPath = linePath + ' L ' + coords[coords.length - 1][0].toFixed(1) + ' ' + h + ' L ' + coords[0][0].toFixed(1) + ' ' + h + ' Z';
    var gradId = 'mk-cg-' + uid;
    var medLine = '';
    if (Number.isFinite(med3y) && med3y >= minV && med3y <= maxV) {
      var my = padY + (1 - (med3y - minV) / span) * (h - padY * 2);
      medLine = '<line x1="0" y1="' + my.toFixed(1) + '" x2="' + w + '" y2="' + my.toFixed(1) + '" stroke="var(--ink-soft)" stroke-dasharray="3 4" opacity="0.35"/>';
    }

    return '<svg class="mk-card-chart" style="height:' + h + 'px" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" data-card-svg>' +
      '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="' + strokeColor + '" stop-opacity="0.22"/>' +
      '<stop offset="100%" stop-color="' + strokeColor + '" stop-opacity="0.01"/>' +
      '</linearGradient></defs>' +
      medLine +
      '<path d="' + areaPath + '" fill="url(#' + gradId + ')"/>' +
      '<path d="' + linePath + '" fill="none" stroke="' + strokeColor + '" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<line data-cline x1="0" y1="0" x2="0" y2="' + h + '" stroke="var(--ink-soft)" stroke-dasharray="3 3" opacity="0"/>' +
      '<circle data-cdot cx="0" cy="0" r="3.8" fill="' + strokeColor + '" stroke="var(--surface)" stroke-width="2" opacity="0"/>' +
    '</svg>';
  }

  function computeAssetRangeScale(item) {
    if (!item || !Number.isFinite(item.min_3y) || !Number.isFinite(item.max_3y) || !Number.isFinite(item.latest)) {
      return null;
    }
    var span = item.max_3y - item.min_3y;
    var pos = span > 0 ? clamp(((item.latest - item.min_3y) / span) * 100, 0, 100) : 50;
    return {
      min: item.min_3y,
      max: item.max_3y,
      current: item.latest,
      posPct: Math.round(pos * 10) / 10
    };
  }

  function buildMiniAssetSparkSvg(sliced, stroke, id) {
    if (!Array.isArray(sliced) || sliced.length < 2) return '';
    var w = 148;
    var h = 28;
    var padX = 2;
    var padY = 4;
    var vals = sliced.map(function (p) { return p[1]; });
    var minV = Math.min.apply(null, vals);
    var maxV = Math.max.apply(null, vals);
    var span = maxV - minV || 1;
    var denom = Math.max(1, sliced.length - 1);
    var coords = sliced.map(function (p, i) {
      var x = padX + (i / denom) * (w - padX * 2);
      var y = padY + (1 - (p[1] - minV) / span) * (h - padY * 2);
      return [x, y];
    });
    var lineD = coords.map(function (c, i) {
      return (i === 0 ? 'M ' : 'L ') + c[0].toFixed(1) + ' ' + c[1].toFixed(1);
    }).join(' ');
    var lastC = coords[coords.length - 1];
    var areaD = lineD + ' L ' + lastC[0].toFixed(1) + ' ' + h + ' L ' + coords[0][0].toFixed(1) + ' ' + h + ' Z';
    var gradId = 'mk-as-grad-' + String(id || 'a').replace(/[^a-z0-9_-]/gi, '');
    return '<svg class="mk-cn-spark" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">' +
      '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0%" stop-color="' + escapeHtml(stroke) + '" stop-opacity="0.24"/>' +
        '<stop offset="100%" stop-color="' + escapeHtml(stroke) + '" stop-opacity="0.01"/>' +
      '</linearGradient></defs>' +
      '<path d="' + areaD + '" fill="url(#' + gradId + ')"/>' +
      '<path d="' + lineD + '" fill="none" stroke="' + escapeHtml(stroke) + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="' + lastC[0].toFixed(1) + '" cy="' + lastC[1].toFixed(1) + '" r="2.6" fill="' + escapeHtml(stroke) + '"/>' +
    '</svg>';
  }

  function parseInitialTab(search, hash) {
    var h = String(hash || '').toLowerCase();
    if (h === '#macro' || h === '#cn-macro' || h.indexOf('#mk-cn-macro') === 0) return 'macro';
    var s = String(search || '');
    if (/[?&]tab=macro(?:&|$)/i.test(s)) return 'macro';
    return 'global';
  }

  function mountMarketHub() {
    var rootEl = document.querySelector('[data-market-hub]');
    var dataEl = document.getElementById('market-radar-data');
    if (!rootEl || !dataEl) return;

    var snapshot;
    try {
      snapshot = JSON.parse(dataEl.textContent);
    } catch (err) {
      return;
    }

    var assetOrder = snapshot.asset_order || [];
    var state = {
      activeTab: parseInitialTab(window.location.search, window.location.hash),
      activeAssetId: assetOrder[0] || 'SSEC',
      windowDays: 365,
      macroMonths: 36,
      valSort: 'default',
      valDir: 'desc'
    };

    var tempEl = rootEl.querySelector('[data-mk-temperature]');
    var coreGridEl = rootEl.querySelector('[data-mk-core-grid]');
    var macroEl = rootEl.querySelector('[data-mk-macro]');
    var cnOverviewEl = rootEl.querySelector('[data-mk-cn-overview]');
    var cnMacroEl = rootEl.querySelector('[data-mk-cn-macro]');
    var valEl = rootEl.querySelector('[data-mk-valuations]');
    var metaTextEl = rootEl.querySelector('[data-mk-meta-text]');
    var globalControlsEl = rootEl.querySelector('[data-mk-global-controls]');
    var macroControlsEl = rootEl.querySelector('[data-mk-macro-controls]');
    var tabBtns = Array.prototype.slice.call(rootEl.querySelectorAll('[data-mk-tab]'));
    var panels = Array.prototype.slice.call(rootEl.querySelectorAll('[data-mk-panel]'));
    var cnMacroElScript = document.getElementById('cn-macro-data');
    var cnMacro = null;
    try { if (cnMacroElScript) cnMacro = JSON.parse(cnMacroElScript.textContent); } catch (e) { cnMacro = null; }
    var cnMacroApi = (typeof window !== 'undefined' && window.JackCnMacroPanel) ? window.JackCnMacroPanel : null;
    var cnController = (cnMacro && cnMacroApi && typeof cnMacroApi.createController === 'function')
      ? cnMacroApi.createController({
          overviewEl: cnOverviewEl,
          gridEl: cnMacroEl,
          cnMacro: cnMacro,
          monthsCount: state.macroMonths
        })
      : null;
    var copyBtn = rootEl.querySelector('[data-mk-copy-brief]');
    var modalEl = rootEl.querySelector('[data-mk-modal]');
    var modalTitle = rootEl.querySelector('[data-modal-title]');
    var modalSub = rootEl.querySelector('[data-modal-sub]');
    var modalPriceRow = rootEl.querySelector('[data-modal-price-row]');
    var modalReadout = rootEl.querySelector('[data-modal-readout]');
    var modalChart = rootEl.querySelector('[data-modal-chart]');
    var modalStats = rootEl.querySelector('[data-modal-stats]');

    function wireCardHover(container, height) {
      container.querySelectorAll('[data-card-id]').forEach(function (card) {
        var id = card.getAttribute('data-card-id');
        var item = snapshot.series[id];
        if (!item) return;
        var sliced = sliceHistoryByDays(item.history, state.windowDays);
        var svg = card.querySelector('[data-card-svg]');
        var cLine = card.querySelector('[data-cline]');
        var cDot = card.querySelector('[data-cdot]');
        var priceEl = card.querySelector('[data-card-price]');
        var hoverEl = card.querySelector('[data-card-hover]');
        if (!svg || sliced.length < 2) return;

        var defaultPriceHtml = priceEl ? priceEl.innerHTML : '';
        var defaultHoverHtml = hoverEl ? hoverEl.innerHTML : '';
        var vals = sliced.map(function (p) { return p[1]; });
        var minV = Math.min.apply(null, vals);
        var maxV = Math.max.apply(null, vals);
        var span = maxV - minV || 1;
        var startV = sliced[0][1];
        var w = 340;
        var h = height || 78;
        var padX = 3;
        var padY = 7;

        svg.addEventListener('pointermove', function (ev) {
          var rect = svg.getBoundingClientRect();
          var frac = clamp((ev.clientX - rect.left) / rect.width, 0, 1);
          var idx = Math.round(frac * (sliced.length - 1));
          var cx = padX + (idx / (sliced.length - 1)) * (w - padX * 2);
          var cy = padY + (1 - (sliced[idx][1] - minV) / span) * (h - padY * 2);
          if (cLine) { cLine.setAttribute('x1', cx.toFixed(1)); cLine.setAttribute('x2', cx.toFixed(1)); cLine.setAttribute('opacity', '0.7'); }
          if (cDot) { cDot.setAttribute('cx', cx.toFixed(1)); cDot.setAttribute('cy', cy.toFixed(1)); cDot.setAttribute('opacity', '1'); }
          if (priceEl) {
            priceEl.innerHTML = formatNumber(sliced[idx][1], item.decimals) +
              (item.unit ? '<span class="mk-hero-card__unit">' + escapeHtml(item.unit.trim()) + '</span>' : '');
          }
          if (hoverEl) {
            if (item.group === 'asset' && startV > 0) {
              var pct = round2(((sliced[idx][1] - startV) / startV) * 100);
              hoverEl.innerHTML = sliced[idx][0] + ' · <b class="' + dirClass(pct) + '">' + (pct > 0 ? '+' : '') + pct.toFixed(1) + '%</b>';
            } else {
              hoverEl.textContent = sliced[idx][0];
            }
          }
        });

        svg.addEventListener('pointerleave', function () {
          if (cLine) cLine.setAttribute('opacity', '0');
          if (cDot) cDot.setAttribute('opacity', '0');
          if (priceEl) priceEl.innerHTML = defaultPriceHtml;
          if (hoverEl) hoverEl.innerHTML = defaultHoverHtml;
        });
      });

      container.querySelectorAll('[data-open-modal]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openDetailModal(btn.getAttribute('data-open-modal'));
        });
      });
    }

    function openDetailModal(id) {
      var item = snapshot.series[id];
      if (!item || !modalEl) return;
      var sliced = sliceHistoryByDays(item.history, state.windowDays);
      if (sliced.length < 2) return;

      var startV = sliced[0][1];
      var endV = sliced[sliced.length - 1][1];
      var diff = endV - startV;
      var periodRet = startV !== 0 ? round2((diff / Math.abs(startV)) * 100) : 0;
      var stroke = diff >= 0 ? 'var(--mk-up)' : 'var(--mk-down)';
      var med3y = medianValue(item.history.map(function (p) { return p[1]; }));
      var zone = classifyPercentileZone(item.percentile_3y);

      if (modalTitle) modalTitle.textContent = item.name;
      if (modalSub) modalSub.textContent = item.plain_tip;
      if (modalPriceRow) {
        modalPriceRow.innerHTML =
          '<strong class="mk-hero-card__price">' + formatNumber(item.latest, item.decimals) +
          (item.unit ? '<span class="mk-hero-card__unit">' + escapeHtml(item.unit.trim()) + '</span>' : '') + '</strong>' +
          '<span class="mk-badge ' + badgeClass(diff) + '">' + (item.group === 'asset' ? (periodRet > 0 ? '+' : '') + periodRet.toFixed(1) + '%' : (diff > 0 ? '+' : '') + diff.toFixed(item.decimals)) + '</span>';
      }
      if (modalReadout) {
        modalReadout.textContent = '区间 ' + sliced[0][0] + ' 至 ' + sliced[sliced.length - 1][0] + ' · 虚线为近 3 年中枢 (' + formatNumber(med3y, item.decimals) + ')';
      }

      var w = 720;
      var h = 240;
      var padL = 68;
      var padR = 14;
      var padT = 16;
      var padB = 26;
      var vals = sliced.map(function (p) { return p[1]; }).concat([med3y]);
      var minV = Math.min.apply(null, vals);
      var maxV = Math.max.apply(null, vals);
      var margin = (maxV - minV) * 0.08 || 0.5;
      minV -= margin;
      maxV += margin;
      var span = maxV - minV || 1;

      function xOf(i) { return padL + (i / (sliced.length - 1)) * (w - padL - padR); }
      function yOf(v) { return padT + (1 - (v - minV) / span) * (h - padT - padB); }

      var ticks = [0, 0.5, 1].map(function (t) {
        var tv = minV + t * span;
        var ty = yOf(tv);
        return '<line x1="' + padL + '" y1="' + ty.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + ty.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3 4"/>' +
          '<text x="' + (padL - 8) + '" y="' + (ty + 4).toFixed(1) + '" text-anchor="end" fill="var(--muted)" font-family="var(--mono)" font-size="11">' + formatNumber(tv, item.decimals > 2 ? 2 : item.decimals) + '</text>';
      }).join('');

      var my = yOf(med3y);
      var medLine = '<line x1="' + padL + '" y1="' + my.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + my.toFixed(1) + '" stroke="var(--ink-soft)" stroke-dasharray="4 4" opacity="0.65"/>' +
        '<text x="' + (w - padR - 4) + '" y="' + (my - 5).toFixed(1) + '" text-anchor="end" fill="var(--ink-soft)" font-family="var(--mono)" font-size="10.5">3年中枢 ' + formatNumber(med3y, item.decimals) + '</text>';

      var linePath = 'M ' + sliced.map(function (p, i) { return xOf(i).toFixed(1) + ' ' + yOf(p[1]).toFixed(1); }).join(' L ');
      var areaPath = linePath + ' L ' + xOf(sliced.length - 1).toFixed(1) + ' ' + (h - padB) + ' L ' + xOf(0).toFixed(1) + ' ' + (h - padB) + ' Z';

      if (modalChart) {
        modalChart.innerHTML =
          '<svg class="mk-svg-full" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' +
            '<defs><linearGradient id="mk-modal-grad" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0%" stop-color="' + stroke + '" stop-opacity="0.22"/>' +
            '<stop offset="100%" stop-color="' + stroke + '" stop-opacity="0.01"/>' +
            '</linearGradient></defs>' +
            ticks + medLine +
            '<path d="' + areaPath + '" fill="url(#mk-modal-grad)"/>' +
            '<path d="' + linePath + '" fill="none" stroke="' + stroke + '" stroke-width="2.4" stroke-linecap="round"/>' +
            '<line data-mline x1="0" y1="' + padT + '" x2="0" y2="' + (h - padB) + '" stroke="var(--ink-soft)" stroke-dasharray="3 3" opacity="0"/>' +
            '<circle data-mdot cx="0" cy="0" r="4.5" fill="' + stroke + '" stroke="var(--surface)" stroke-width="2" opacity="0"/>' +
            '<text x="' + padL + '" y="' + (h - 6) + '" fill="var(--muted)" font-family="var(--mono)" font-size="11">' + sliced[0][0] + '</text>' +
            '<text x="' + (w - padR) + '" y="' + (h - 6) + '" text-anchor="end" fill="var(--muted)" font-family="var(--mono)" font-size="11">' + sliced[sliced.length - 1][0] + '</text>' +
          '</svg>';

        var svg = modalChart.querySelector('svg');
        var mLine = modalChart.querySelector('[data-mline]');
        var mDot = modalChart.querySelector('[data-mdot]');
        if (svg) {
          svg.addEventListener('pointermove', function (ev) {
            var rect = svg.getBoundingClientRect();
            var relX = ((ev.clientX - rect.left) / rect.width) * w;
            var idx = Math.round(clamp((relX - padL) / (w - padL - padR), 0, 1) * (sliced.length - 1));
            mLine.setAttribute('x1', xOf(idx).toFixed(1));
            mLine.setAttribute('x2', xOf(idx).toFixed(1));
            mLine.setAttribute('opacity', '0.7');
            mDot.setAttribute('cx', xOf(idx).toFixed(1));
            mDot.setAttribute('cy', yOf(sliced[idx][1]).toFixed(1));
            mDot.setAttribute('opacity', '1');
            if (modalReadout) {
              modalReadout.innerHTML = '<strong>' + sliced[idx][0] + '</strong> · ' + formatNumber(sliced[idx][1], item.decimals) + escapeHtml(item.unit || '');
            }
          });
          svg.addEventListener('pointerleave', function () {
            mLine.setAttribute('opacity', '0');
            mDot.setAttribute('opacity', '0');
            if (modalReadout) {
              modalReadout.textContent = '区间 ' + sliced[0][0] + ' 至 ' + sliced[sliced.length - 1][0] + ' · 虚线为近 3 年中枢 (' + formatNumber(med3y, item.decimals) + ')';
            }
          });
        }
      }

      if (modalStats) {
        modalStats.innerHTML =
          '<div><small>3 年最低</small><strong>' + formatNumber(item.min_3y, item.decimals) + escapeHtml(item.unit || '') + '</strong></div>' +
          '<div><small>3 年中枢</small><strong>' + formatNumber(med3y, item.decimals) + escapeHtml(item.unit || '') + '</strong></div>' +
          '<div><small>3 年最高</small><strong>' + formatNumber(item.max_3y, item.decimals) + escapeHtml(item.unit || '') + '</strong></div>' +
          '<div><small>当前水位</small><strong>' + Math.round(item.percentile_3y) + '% · ' + zone.label + '</strong></div>';
      }

      if (typeof modalEl.showModal === 'function') modalEl.showModal();
    }

    function renderTemperature() {
      if (!tempEl || !snapshot.temperature) return;
      var t = snapshot.temperature;
      var score = Number(t.score);
      var bandKey = escapeHtml(t.band_key || 'mild');
      var comps = Array.isArray(t.components) ? t.components : [];
      var digest = Array.isArray(snapshot.digest) ? snapshot.digest : [];
      var compHtml = comps.map(function (c) {
        var cs = clamp(Number(c.score) || 0, 0, 100);
        var tone = cs <= 35 ? 'low' : cs >= 70 ? 'high' : 'mid';
        return '<div class="mk-temp-comp">' +
          '<div class="mk-temp-comp__row">' +
            '<span>' + escapeHtml(c.label) + '</span>' +
            '<b>' + cs.toFixed(0) + '° <small>(' + escapeHtml(c.weight) + '%)</small></b>' +
          '</div>' +
          '<div class="mk-bar-track"><i class="mk-bar-fill mk-bar-fill--' + tone + '" style="width:' + clamp(cs, 3, 100) + '%"></i></div>' +
        '</div>';
      }).join('');

      var digestHtml = digest.length
        ? '<ul class="mk-temp-digest">' + digest.map(function (line) {
            return '<li>' + escapeHtml(line) + '</li>';
          }).join('') + '</ul>'
        : '';

      tempEl.innerHTML =
        '<div class="mk-temp-card mk-temp-card--' + bandKey + '">' +
          '<div class="mk-temp-main">' +
            '<div class="mk-temp-gauge">' +
              '<span class="mk-temp-kicker">全市场综合温度</span>' +
              '<div class="mk-temp-score-row">' +
                '<strong class="mk-temp-score">' + (Number.isFinite(score) ? score.toFixed(1) : '—') + '°</strong>' +
                '<span class="mk-temp-weather">' + escapeHtml(t.weather || '') + '</span>' +
              '</div>' +
              '<p class="mk-temp-label">' + escapeHtml(t.label || '') + '</p>' +
            '</div>' +
            '<p class="mk-temp-summary">' + escapeHtml(t.summary || '') + '</p>' +
          '</div>' +
          '<div class="mk-temp-comps">' + compHtml + '</div>' +
        '</div>' +
        digestHtml;
    }

    function renderCoreGrid() {
      if (!coreGridEl) return;
      var windowLabel = state.windowDays === 90 ? '90D' : state.windowDays === 1095 ? '3Y' : '1Y';
      if (!snapshot.series[state.activeAssetId] && assetOrder.length) {
        state.activeAssetId = assetOrder[0];
      }

      var stripHtml = '<div class="mk-asset-strip" role="group" aria-label="核心市场资产切换">' +
        assetOrder.map(function (id) {
          var item = snapshot.series[id];
          if (!item) return '';
          var sliced = sliceHistoryByDays(item.history, state.windowDays);
          var periodRet = sliced.length >= 2 && sliced[0][1] > 0
            ? round2(((sliced[sliced.length - 1][1] - sliced[0][1]) / sliced[0][1]) * 100)
            : item.change_1y_pct;
          var stroke = periodRet >= 0 ? '#DC2626' : '#059669';
          var sc = computeAssetRangeScale(item);
          var isActive = id === state.activeAssetId;
          var sparkHtml = buildMiniAssetSparkSvg(sliced, stroke, id + '-' + state.windowDays);

          return '<button type="button" class="mk-cn-ov-item mk-asset-ov-item' + (isActive ? ' is-active' : '') + '" data-asset-select="' + escapeHtml(id) + '" aria-pressed="' + isActive + '">' +
            '<div class="mk-cn-ov-item__top">' +
              '<span class="mk-cn-ov-item__title">' + escapeHtml(item.short_name || item.name) + '</span>' +
              '<span class="mk-badge ' + badgeClass(periodRet) + '">' + windowLabel + ' ' + (periodRet > 0 ? '+' : '') + periodRet.toFixed(1) + '%</span>' +
            '</div>' +
            '<div class="mk-cn-ov-item__metric">' + escapeHtml(item.market || '') + '</div>' +
            '<div class="mk-cn-ov-item__val">' + formatNumber(item.latest, item.decimals) +
              (item.unit ? '<span class="mk-asset-ov-unit">' + escapeHtml(item.unit.trim()) + '</span>' : '') +
            '</div>' +
            '<div class="mk-cn-ov-item__sub">1日 <b class="' + dirClass(item.change_1d_pct) + '">' + (item.change_1d_pct > 0 ? '+' : '') + item.change_1d_pct.toFixed(2) + '%</b></div>' +
            sparkHtml +
            (sc
              ? '<div class="mk-cn-meter" title="' + escapeHtml('近 3 年最低 ' + formatNumber(sc.min, item.decimals) + '，最高 ' + formatNumber(sc.max, item.decimals)) + '">' +
                  '<div class="mk-cn-meter__bar">' +
                    '<span class="mk-cn-meter__fill" style="width:' + sc.posPct.toFixed(1) + '%"></span>' +
                    '<i style="left:' + sc.posPct.toFixed(1) + '%"></i>' +
                  '</div>' +
                  '<div class="mk-cn-meter__bounds">' +
                    '<span>' + escapeHtml(formatNumber(sc.min, item.decimals)) + '</span>' +
                    '<em>3年区间</em>' +
                    '<span>' + escapeHtml(formatNumber(sc.max, item.decimals)) + '</span>' +
                  '</div>' +
                '</div>'
              : '') +
          '</button>';
        }).join('') +
      '</div>';

      var activeItem = snapshot.series[state.activeAssetId];
      var focusHtml = '';
      if (activeItem) {
        var fSliced = sliceHistoryByDays(activeItem.history, state.windowDays);
        var fRet = fSliced.length >= 2 && fSliced[0][1] > 0
          ? round2(((fSliced[fSliced.length - 1][1] - fSliced[0][1]) / fSliced[0][1]) * 100)
          : activeItem.change_1y_pct;
        var fStroke = fRet >= 0 ? 'var(--mk-up)' : 'var(--mk-down)';
        var fMed3y = medianValue(activeItem.history.map(function (p) { return p[1]; }));
        var fSc = computeAssetRangeScale(activeItem);
        var fZone = classifyPercentileZone(activeItem.percentile_3y);
        var fSvg = buildInteractiveCardSvg(fSliced, fStroke, 'focus-' + state.activeAssetId + '-' + state.windowDays, fMed3y, 146);

        var cnGoldChip = '';
        if (state.activeAssetId === 'GOLD' && snapshot.series.AU9999) {
          var au = snapshot.series.AU9999;
          cnGoldChip = '<button class="mk-au-chip" type="button" data-open-modal="AU9999" title="查看上海金 AU9999 3年走势">' +
            '<span>国内金 AU9999</span>' +
            '<strong>¥' + formatNumber(au.latest, 2) + '/克</strong>' +
            '<em class="' + dirClass(au.change_1d_pct) + '">' + (au.change_1d_pct > 0 ? '+' : '') + au.change_1d_pct.toFixed(2) + '%</em>' +
          '</button>';
        }

        focusHtml = '<article class="mk-cn-card mk-cn-focus mk-asset-focus" data-card-id="' + escapeHtml(state.activeAssetId) + '">' +
          '<div class="mk-cn-card__head">' +
            '<div class="mk-asset-focus__title-group">' +
              '<h3>' + escapeHtml(activeItem.name) + '</h3>' +
              '<div class="mk-cn-card__meta">' +
                '<span class="mk-cn-pro-tag">' + escapeHtml(activeItem.market || '') + '</span>' +
                '<span class="mk-cn-asof">截至 ' + escapeHtml(activeItem.as_of || '—') + '</span>' +
                '<span class="mk-badge ' + badgeClass(fRet) + '">' + windowLabel + ' ' + (fRet > 0 ? '+' : '') + fRet.toFixed(1) + '%</span>' +
              '</div>' +
            '</div>' +
            '<div class="mk-asset-focus__actions">' +
              cnGoldChip +
              '<button class="mk-copy-btn" type="button" data-open-modal="' + escapeHtml(state.activeAssetId) + '">' +
                '<span class="material-symbols-rounded" aria-hidden="true">open_in_full</span>' +
                '<span>全屏大图</span>' +
              '</button>' +
            '</div>' +
          '</div>' +
          '<div class="mk-cn-focus__body">' +
            '<div class="mk-cn-focus__chart">' +
              '<div class="mk-asset-focus__price-bar">' +
                '<strong class="mk-hero-card__price" data-card-price>' + formatNumber(activeItem.latest, activeItem.decimals) +
                  (activeItem.unit ? '<span class="mk-hero-card__unit">' + escapeHtml(activeItem.unit.trim()) + '</span>' : '') +
                '</strong>' +
                '<span class="mk-hero-card__hover" data-card-hover>1日 <b class="' + dirClass(activeItem.change_1d_pct) + '">' + (activeItem.change_1d_pct > 0 ? '+' : '') + activeItem.change_1d_pct.toFixed(2) + '%</b> · 悬停曲线逐日查价</span>' +
              '</div>' +
              fSvg +
            '</div>' +
            '<div class="mk-cn-focus__info">' +
              '<div class="mk-asset-focus__kpis">' +
                '<div><span>' + windowLabel + ' 区间涨跌</span><strong class="' + dirClass(fRet) + '">' + (fRet > 0 ? '+' : '') + fRet.toFixed(1) + '%</strong></div>' +
                '<div><span>近 30 日涨跌</span><strong class="' + dirClass(activeItem.change_30d_pct) + '">' + (activeItem.change_30d_pct > 0 ? '+' : '') + activeItem.change_30d_pct.toFixed(1) + '%</strong></div>' +
                '<div><span>52 周回撤</span><strong class="mk-down">' + activeItem.drawdown_52w_pct.toFixed(1) + '%</strong></div>' +
                '<div><span>3 年中位数</span><strong>' + formatNumber(fMed3y, activeItem.decimals) + '</strong></div>' +
              '</div>' +
              (fSc
                ? '<div class="mk-cn-scale">' +
                    '<div class="mk-cn-scale__head">' +
                      '<span>近 3 年价格区间（' + escapeHtml(fZone.label) + '）</span>' +
                      '<strong>最低 ' + escapeHtml(formatNumber(fSc.min, activeItem.decimals)) + ' · 最高 ' + escapeHtml(formatNumber(fSc.max, activeItem.decimals)) + '</strong>' +
                    '</div>' +
                    '<div class="mk-cn-meter__bar">' +
                      '<span class="mk-cn-meter__fill" style="width:' + fSc.posPct.toFixed(1) + '%"></span>' +
                      '<i style="left:' + fSc.posPct.toFixed(1) + '%"></i>' +
                    '</div>' +
                  '</div>'
                : '') +
              (activeItem.plain_tip
                ? '<div class="mk-cn-takeaway">' +
                    '<span class="material-symbols-rounded" aria-hidden="true">tips_and_updates</span>' +
                    '<p>' + escapeHtml(activeItem.plain_tip) + '</p>' +
                  '</div>'
                : '') +
            '</div>' +
          '</div>' +
        '</article>';
      }

      coreGridEl.innerHTML = stripHtml + focusHtml;

      coreGridEl.querySelectorAll('[data-asset-select]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var nextId = btn.getAttribute('data-asset-select');
          if (!nextId || nextId === state.activeAssetId) return;
          state.activeAssetId = nextId;
          renderCoreGrid();
        });
      });

      wireCardHover(coreGridEl, 146);
    }

    function renderMacroAnchors() {
      if (!macroEl) return;
      macroEl.innerHTML = (snapshot.macro_order || []).map(function (id) {
        var item = snapshot.series[id];
        if (!item) return '';
        var zone = classifyPercentileZone(item.percentile_3y);
        var deltaText = item.change_mode === 'bp'
          ? (item.change_30d >= 0 ? '+' : '') + Math.round(item.change_30d * 100) + 'bp'
          : item.change_mode === 'pct'
            ? (item.change_30d_pct >= 0 ? '+' : '') + item.change_30d_pct.toFixed(1) + '%'
            : (item.change_30d >= 0 ? '+' : '') + item.change_30d.toFixed(1);
        var deltaVal = item.change_mode === 'pct' ? item.change_30d_pct : item.change_30d;

        return '<button type="button" class="mk-anchor-card mk-anchor-card--compact" data-open-modal="' + escapeHtml(id) + '" title="' + escapeHtml(item.plain_tip || '点击查看高清历史曲线') + '">' +
          '<div class="mk-anchor-card__head">' +
            '<strong>' + escapeHtml(item.short_name || item.name) + '</strong>' +
            '<small class="' + dirClass(deltaVal) + '">' + escapeHtml(deltaText) + '</small>' +
          '</div>' +
          '<div class="mk-anchor-card__val">' + formatNumber(item.latest, item.decimals) +
            (item.unit ? '<span class="mk-hero-card__unit">' + escapeHtml(item.unit.trim()) + '</span>' : '') +
          '</div>' +
          '<div class="mk-anchor-card__meta"><span>' + escapeHtml(zone.label) + '</span><span>点看大图 ↗</span></div>' +
        '</button>';
      }).join('');

      macroEl.querySelectorAll('[data-open-modal]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openDetailModal(btn.getAttribute('data-open-modal'));
        });
      });
    }

    function renderValuations() {
      if (!valEl) return;
      var cn10y = snapshot.series && snapshot.series.CN10Y ? snapshot.series.CN10Y.latest : 1.55;
      var sorted = sortValuations(snapshot.valuations || [], state.valSort, state.valDir);

      var evaMeta = {
        low: { cls: 'mk-eva--low', label: '低估' },
        mid: { cls: 'mk-eva--mid', label: '适中' },
        high: { cls: 'mk-eva--high', label: '偏高' }
      };

      var thBtn = function (key, label) {
        var active = state.valSort === key;
        var arrow = active ? (state.valDir === 'asc' ? ' ↑' : ' ↓') : ' ↕';
        return '<button type="button" class="mk-val-sort-btn' + (active ? ' is-active' : '') + '" data-val-th="' + key + '" aria-pressed="' + active + '">' +
          escapeHtml(label) + '<span class="mk-val-sort-arrow" aria-hidden="true">' + arrow + '</span>' +
        '</button>';
      };

      var header = '<div class="mk-val-row mk-val-row--head">' +
        '<span>指数 / 代表 ETF</span>' +
        '<span>状态</span>' +
        thBtn('pe_pct', 'PE-TTM（历史分位）') +
        thBtn('pb', 'PB') +
        thBtn('dividend', '股息率（分红）') +
        thBtn('roe', 'ROE') +
      '</div>';

      var rows = sorted.map(function (v) {
        var eva = evaMeta[v.eva_type] || evaMeta.mid;
        var beatBond = v.dividend_yield > cn10y;
        var spreadBond = round2(v.dividend_yield - cn10y);
        var pctTone = v.pe_percentile <= 30 ? 'low' : v.pe_percentile >= 75 ? 'high' : 'mid';

        return '<div class="mk-val-row">' +
          '<div class="mk-val-name"><strong>' + escapeHtml(v.name) + '</strong><small>' + escapeHtml(v.market) + ' · ETF ' + escapeHtml(v.etf_code) + '</small></div>' +
          '<div><span class="mk-eva ' + eva.cls + '">' + eva.label + '</span></div>' +
          '<div class="mk-val-pe">' +
            '<div class="mk-val-pe__top"><strong>' + v.pe.toFixed(2) + '</strong><small>' + Math.round(v.pe_percentile) + '%分位</small></div>' +
            '<div class="mk-bar-track"><i class="mk-bar-fill mk-bar-fill--' + pctTone + '" style="width:' + clamp(v.pe_percentile, 3, 100) + '%"></i></div>' +
          '</div>' +
          '<div class="mk-val-num" data-label="PB">' + v.pb.toFixed(2) + '</div>' +
          '<div class="mk-val-div' + (beatBond ? ' is-beat' : '') + '" data-label="股息率">' +
            '<strong>' + v.dividend_yield.toFixed(2) + '%</strong>' +
            (beatBond ? '<small>超中债 +' + spreadBond.toFixed(2) + '%</small>' : '<small>低于10Y中债</small>') +
          '</div>' +
          '<div class="mk-val-num" data-label="ROE">' + v.roe.toFixed(1) + '%</div>' +
        '</div>';
      }).join('');

      valEl.innerHTML = header + rows;

      valEl.querySelectorAll('[data-val-th]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var key = btn.getAttribute('data-val-th');
          var defaultDir = (key === 'pe_pct' || key === 'pb') ? 'asc' : 'desc';
          if (state.valSort === key) {
            state.valDir = state.valDir === 'asc' ? 'desc' : 'asc';
          } else {
            state.valSort = key;
            state.valDir = defaultDir;
          }
          renderValuations();
        });
      });
    }

    function setActiveTab(tab, pushUrl) {
      state.activeTab = tab === 'macro' ? 'macro' : 'global';
      tabBtns.forEach(function (btn) {
        var on = btn.getAttribute('data-mk-tab') === state.activeTab;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-selected', on ? 'true' : 'false');
      });
      panels.forEach(function (panel) {
        panel.hidden = panel.getAttribute('data-mk-panel') !== state.activeTab;
      });
      if (globalControlsEl) globalControlsEl.hidden = state.activeTab !== 'global';
      if (macroControlsEl) macroControlsEl.hidden = state.activeTab !== 'macro';
      if (metaTextEl) {
        if (state.activeTab === 'macro' && cnMacro) {
          metaTextEl.textContent = '截至 ' + (cnMacro.as_of || '—') + ' · 央行 / 统计局 / 海关总署 · 月度自动同步';
        } else {
          metaTextEl.textContent = '截至 ' + (snapshot.as_of || '—') + ' · 红涨绿跌 · 工作日早晚自动同步';
        }
      }
      if (pushUrl && window.history && typeof window.history.replaceState === 'function') {
        var nextUrl = state.activeTab === 'macro' ? (window.location.pathname + '?tab=macro') : window.location.pathname;
        window.history.replaceState(null, '', nextUrl);
      }
    }

    tabBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        setActiveTab(btn.getAttribute('data-mk-tab'), true);
      });
    });

    window.addEventListener('hashchange', function () {
      var nextTab = parseInitialTab(window.location.search, window.location.hash);
      if (nextTab !== state.activeTab) setActiveTab(nextTab, false);
    });

    // Global period switcher
    rootEl.querySelectorAll('[data-mk-window]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.windowDays = Number(btn.getAttribute('data-mk-window')) || 365;
        rootEl.querySelectorAll('[data-mk-window]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        renderCoreGrid();
        renderMacroAnchors();
      });
    });

    // CN macro monthly period switcher
    rootEl.querySelectorAll('[data-mk-macro-months]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.macroMonths = Number(btn.getAttribute('data-mk-macro-months')) || 36;
        rootEl.querySelectorAll('[data-mk-macro-months]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        if (cnController) cnController.setMonthsCount(state.macroMonths);
      });
    });

    // Valuation sort switcher
    rootEl.querySelectorAll('[data-val-sort]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.valSort = btn.getAttribute('data-val-sort') || 'default';
        rootEl.querySelectorAll('[data-val-sort]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        renderValuations();
      });
    });

    // Copy daily brief button
    if (copyBtn) {
      var copyTimer = null;
      copyBtn.addEventListener('click', function () {
        var text = (state.activeTab === 'macro' && cnMacro && cnMacroApi)
          ? cnMacroApi.formatCnMacroBrief(cnMacro)
          : formatMarketBrief(snapshot);
        function done() {
          copyBtn.classList.add('is-copied');
          copyBtn.querySelector('span:last-child').textContent = '已复制速报';
          if (copyTimer) window.clearTimeout(copyTimer);
          copyTimer = window.setTimeout(function () {
            copyBtn.classList.remove('is-copied');
            copyBtn.querySelector('span:last-child').textContent = '复制速报';
          }, 1800);
        }
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(done).catch(function () {});
        } else {
          try {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.opacity = '0';
            document.body.appendChild(ta);
            ta.select();
            document.execCommand('copy');
            document.body.removeChild(ta);
            done();
          } catch (e) {}
        }
      });
    }

    // Modal close handlers
    if (modalEl) {
      var closeBtn = modalEl.querySelector('[data-modal-close]');
      if (closeBtn) closeBtn.addEventListener('click', function () { modalEl.close(); });
      modalEl.addEventListener('click', function (ev) { if (ev.target === modalEl) modalEl.close(); });
    }

    renderTemperature();
    renderCoreGrid();
    renderMacroAnchors();
    if (cnController) cnController.render();
    renderValuations();
    setActiveTab(state.activeTab, false);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountMarketHub);
    } else {
      mountMarketHub();
    }
  }

  return {
    parseInitialTab: parseInitialTab,
    computeAssetRangeScale: computeAssetRangeScale,
    classifyPercentileZone: classifyPercentileZone,
    sortValuations: sortValuations,
    formatMarketBrief: formatMarketBrief,
    medianValue: medianValue,
    alignSeriesByDate: alignSeriesByDate,
    computeMaxDrawdown: computeMaxDrawdown,
    sliceHistoryByDays: sliceHistoryByDays
  };
});
