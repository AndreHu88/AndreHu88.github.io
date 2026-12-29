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

  function sortValuations(list, sortKey) {
    var copy = Array.isArray(list) ? list.slice() : [];
    if (sortKey === 'dividend') {
      return copy.sort(function (a, b) { return (b.dividend_yield || 0) - (a.dividend_yield || 0); });
    }
    if (sortKey === 'pe_pct') {
      return copy.sort(function (a, b) { return (a.pe_percentile || 0) - (b.pe_percentile || 0); });
    }
    return copy;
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
      windowDays: 365,
      valSort: 'default'
    };

    var tempEl = rootEl.querySelector('[data-mk-temperature]');
    var coreGridEl = rootEl.querySelector('[data-mk-core-grid]');
    var macroEl = rootEl.querySelector('[data-mk-macro]');
    var cnMacroEl = rootEl.querySelector('[data-mk-cn-macro]');
    var valEl = rootEl.querySelector('[data-mk-valuations]');
    var cnMacroElScript = document.getElementById('cn-macro-data');
    var cnMacro = null;
    try { if (cnMacroElScript) cnMacro = JSON.parse(cnMacroElScript.textContent); } catch (e) { cnMacro = null; }
    var cnHoverMoney = null;
    var cnHoverPrice = null;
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
      coreGridEl.innerHTML = assetOrder.map(function (id) {
        var item = snapshot.series[id];
        if (!item) return '';
        var sliced = sliceHistoryByDays(item.history, state.windowDays);
        var periodRet = sliced.length >= 2 && sliced[0][1] > 0
          ? round2(((sliced[sliced.length - 1][1] - sliced[0][1]) / sliced[0][1]) * 100)
          : item.change_1y_pct;
        var stroke = periodRet >= 0 ? 'var(--mk-up)' : 'var(--mk-down)';
        var zone = classifyPercentileZone(item.percentile_3y);
        var med3y = medianValue(item.history.map(function (p) { return p[1]; }));
        var svg = buildInteractiveCardSvg(sliced, stroke, id + '-' + state.windowDays, med3y, 78);
        var windowLabel = state.windowDays === 90 ? '90D' : state.windowDays === 1095 ? '3Y' : '1Y';
        var cnGoldChip = '';
        if (id === 'GOLD' && snapshot.series.AU9999) {
          var au = snapshot.series.AU9999;
          cnGoldChip = '<button class="mk-au-chip" type="button" data-open-modal="AU9999" title="查看上海金 AU9999 3年走势">' +
            '<span>国内金 AU9999</span>' +
            '<strong>¥' + formatNumber(au.latest, 2) + '/克</strong>' +
            '<em class="' + dirClass(au.change_1d_pct) + '">' + (au.change_1d_pct > 0 ? '+' : '') + au.change_1d_pct.toFixed(2) + '%</em>' +
          '</button>';
        }

        return '<article class="mk-hero-card" data-spotlight data-card-id="' + escapeHtml(id) + '">' +
          '<div class="mk-hero-card__top">' +
            '<button class="mk-hero-card__title mk-title-btn" type="button" data-open-modal="' + escapeHtml(id) + '" title="展开高清详情">' +
              '<h2>' + escapeHtml(item.name) + '</h2>' +
              '<span>' + escapeHtml(item.market || '') + '</span>' +
              '<span class="material-symbols-rounded mk-expand-icon" aria-hidden="true">open_in_full</span>' +
            '</button>' +
            '<span class="mk-badge ' + badgeClass(periodRet) + '">' + windowLabel + ' ' + (periodRet > 0 ? '+' : '') + periodRet.toFixed(1) + '%</span>' +
          '</div>' +
          '<div class="mk-hero-card__price-row">' +
            '<strong class="mk-hero-card__price" data-card-price>' + formatNumber(item.latest, item.decimals) +
              (item.unit ? '<span class="mk-hero-card__unit">' + escapeHtml(item.unit.trim()) + '</span>' : '') +
            '</strong>' +
            '<span class="mk-hero-card__hover" data-card-hover>1日 <b class="' + dirClass(item.change_1d_pct) + '">' + (item.change_1d_pct > 0 ? '+' : '') + item.change_1d_pct.toFixed(2) + '%</b></span>' +
          '</div>' +
          cnGoldChip +
          svg +
          '<div class="mk-level-wrap">' +
            '<div class="mk-level-row"><span>3年 ' + formatNumber(item.min_3y, item.decimals) + ' – ' + formatNumber(item.max_3y, item.decimals) + '</span><span>' + zone.label + ' ' + Math.round(item.percentile_3y) + '%</span></div>' +
            '<div class="mk-bar-track"><i class="mk-bar-fill mk-bar-fill--' + zone.tone + '" style="width:' + clamp(item.percentile_3y, 3, 100) + '%"></i></div>' +
          '</div>' +
          '<div class="mk-hero-card__foot">' +
            '<span class="mk-hero-card__deltas">30日 <strong class="' + dirClass(item.change_30d_pct) + '">' + (item.change_30d_pct > 0 ? '+' : '') + item.change_30d_pct.toFixed(1) + '%</strong> · 回撤 <strong class="mk-down">' + item.drawdown_52w_pct.toFixed(1) + '%</strong></span>' +
            '<span>' + escapeHtml(item.as_of) + '</span>' +
          '</div>' +
        '</article>';
      }).join('');

      wireCardHover(coreGridEl, 78);
    }

    function renderMacroAnchors() {
      if (!macroEl) return;
      macroEl.innerHTML = (snapshot.macro_order || []).map(function (id) {
        var item = snapshot.series[id];
        if (!item) return '';
        var sliced = sliceHistoryByDays(item.history, state.windowDays);
        var diff = sliced.length >= 2 ? sliced[sliced.length - 1][1] - sliced[0][1] : item.change_30d;
        var stroke = diff >= 0 ? 'var(--mk-up)' : 'var(--mk-down)';
        var zone = classifyPercentileZone(item.percentile_3y);
        var med3y = medianValue(item.history.map(function (p) { return p[1]; }));
        var svg = buildInteractiveCardSvg(sliced, stroke, 'm-' + id + '-' + state.windowDays, med3y, 54);
        var deltaText = item.change_mode === 'bp'
          ? '30D ' + (item.change_30d >= 0 ? '+' : '') + Math.round(item.change_30d * 100) + 'bp'
          : item.change_mode === 'pct'
            ? '30D ' + (item.change_30d_pct >= 0 ? '+' : '') + item.change_30d_pct.toFixed(1) + '%'
            : '30D ' + (item.change_30d >= 0 ? '+' : '') + item.change_30d.toFixed(1);
        var deltaVal = item.change_mode === 'pct' ? item.change_30d_pct : item.change_30d;

        return '<article class="mk-anchor-card" data-spotlight data-card-id="' + escapeHtml(id) + '">' +
          '<div class="mk-anchor-card__head">' +
            '<button class="mk-title-btn" type="button" data-open-modal="' + escapeHtml(id) + '" title="展开高清详情">' +
              '<strong>' + escapeHtml(item.name) + '</strong>' +
              '<span class="material-symbols-rounded mk-expand-icon" aria-hidden="true">open_in_full</span>' +
            '</button>' +
            '<small class="' + dirClass(deltaVal) + '" data-card-hover>' + deltaText + '</small>' +
          '</div>' +
          '<div class="mk-anchor-card__val" data-card-price>' + formatNumber(item.latest, item.decimals) +
            (item.unit ? '<span class="mk-hero-card__unit">' + escapeHtml(item.unit.trim()) + '</span>' : '') +
          '</div>' +
          svg +
          '<div class="mk-level-wrap">' +
            '<div class="mk-level-row"><span>3年 ' + formatNumber(item.min_3y, item.decimals) + ' – ' + formatNumber(item.max_3y, item.decimals) + '</span><span>' + zone.label + ' ' + Math.round(item.percentile_3y) + '%</span></div>' +
            '<div class="mk-bar-track"><i class="mk-bar-fill mk-bar-fill--' + zone.tone + '" style="width:' + clamp(item.percentile_3y, 3, 100) + '%"></i></div>' +
          '</div>' +
          '<p class="mk-anchor-card__tip">' + escapeHtml(item.plain_tip) + '</p>' +
          '<div class="mk-anchor-card__foot"><span>' + escapeHtml(item.source || '') + '</span><time>' + escapeHtml(item.as_of || '') + '</time></div>' +
        '</article>';
      }).join('');

      wireCardHover(macroEl, 54);
    }

    function renderValuations() {
      if (!valEl) return;
      var cn10y = snapshot.series && snapshot.series.CN10Y ? snapshot.series.CN10Y.latest : 1.55;
      var sorted = sortValuations(snapshot.valuations || [], state.valSort);

      var evaMeta = {
        low: { cls: 'mk-eva--low', label: '低估' },
        mid: { cls: 'mk-eva--mid', label: '适中' },
        high: { cls: 'mk-eva--high', label: '偏高' }
      };

      var header = '<div class="mk-val-row mk-val-row--head">' +
        '<span>指数 / 代表 ETF</span><span>状态</span><span>PE-TTM（历史分位）</span><span>PB</span><span>股息率（分红）</span><span>ROE</span>' +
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
    }

    // Global period switcher
    rootEl.querySelectorAll('[data-mk-window]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.windowDays = Number(btn.getAttribute('data-mk-window')) || 365;
        rootEl.querySelectorAll('[data-mk-window]').forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        renderCoreGrid();
        renderMacroAnchors();
        renderCnMacro();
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
        var text = formatMarketBrief(snapshot);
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

    function buildCnDualChartSvg(months, lineA, lineB, spread, opts) {
      if (!months || months.length < 2) return '';
      var w = 540, h = 196, padL = 44, padR = 26, padT = 14, padB = 26;
      var plotW = w - padL - padR, plotH = h - padT - padB;
      var all = lineA.concat(lineB, spread).filter(Number.isFinite);
      if (!all.length) return '';
      var minV = Math.min.apply(null, all.concat([0]));
      var maxV = Math.max.apply(null, all.concat([0]));
      var span = (maxV - minV) || 4;
      minV -= span * 0.1;
      maxV += span * 0.1;
      var n = months.length;
      var xOf = function (i) { return padL + (i / (n - 1)) * plotW; };
      var yOf = function (v) { return padT + (1 - (v - minV) / (maxV - minV || 1)) * plotH; };
      var zeroY = yOf(0);
      var hoverIdx = opts.hoverIdx;
      var stepW = Math.max(3, Math.min(10, (plotW / n) * 0.55));

      var grid = '', bars = '', ptsA = [], ptsB = [], xLabels = '';
      for (var g = 0; g <= 3; g += 1) {
        var gy = padT + (g / 3) * plotH;
        var gv = maxV - (g / 3) * (maxV - minV);
        grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3 3"/>';
        grid += '<text x="' + (padL - 6) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" font-size="10.5" fill="var(--muted)" font-family="var(--mono)">' + gv.toFixed(1) + '%</text>';
      }
      grid += '<line x1="' + padL + '" y1="' + zeroY.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + zeroY.toFixed(1) + '" stroke="var(--ink-soft)" stroke-opacity="0.35" stroke-width="1"/>';

      for (var i = 0; i < n; i += 1) {
        var cx = xOf(i);
        if (Number.isFinite(spread[i])) {
          var sy = yOf(spread[i]);
          var bh = Math.max(1.5, Math.abs(sy - zeroY));
          var by = spread[i] >= 0 ? sy : zeroY;
          bars += '<rect x="' + (cx - stepW / 2).toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + stepW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="1.5" fill="' + (spread[i] >= 0 ? '#DC2626' : '#059669') + '" fill-opacity="' + (hoverIdx === i ? '0.45' : '0.18') + '"/>';
        }
        if (Number.isFinite(lineA[i])) ptsA.push(cx.toFixed(1) + ',' + yOf(lineA[i]).toFixed(1));
        if (Number.isFinite(lineB[i])) ptsB.push(cx.toFixed(1) + ',' + yOf(lineB[i]).toFixed(1));
      }

      var tickIdxs = [0, Math.floor((n - 1) / 2), n - 1];
      tickIdxs.forEach(function (ti, pos) {
        var anchor = pos === 0 ? 'start' : (pos === tickIdxs.length - 1 ? 'end' : 'middle');
        xLabels += '<text x="' + xOf(ti).toFixed(1) + '" y="' + (h - 7) + '" text-anchor="' + anchor + '" font-size="10.5" fill="var(--muted)" font-family="var(--mono)">' + escapeHtml(months[ti]) + '</text>';
      });

      var guide = '';
      if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
        var gx = xOf(hoverIdx).toFixed(1);
        guide += '<line x1="' + gx + '" y1="' + padT + '" x2="' + gx + '" y2="' + (padT + plotH) + '" stroke="var(--ink-soft)" stroke-dasharray="3 3" stroke-opacity="0.5"/>';
        if (Number.isFinite(lineA[hoverIdx])) guide += '<circle cx="' + gx + '" cy="' + yOf(lineA[hoverIdx]).toFixed(1) + '" r="4" fill="' + opts.colorA + '" stroke="var(--surface)" stroke-width="1.5"/>';
        if (Number.isFinite(lineB[hoverIdx])) guide += '<circle cx="' + gx + '" cy="' + yOf(lineB[hoverIdx]).toFixed(1) + '" r="4" fill="' + opts.colorB + '" stroke="var(--surface)" stroke-width="1.5"/>';
      }

      return '<svg class="mk-cn-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + escapeHtml(opts.ariaLabel) + '">' +
        grid + bars +
        (ptsA.length >= 2 ? '<polyline fill="none" stroke="' + opts.colorA + '" stroke-width="2.2" stroke-linejoin="round" points="' + ptsA.join(' ') + '"/>' : '') +
        (ptsB.length >= 2 ? '<polyline fill="none" stroke="' + opts.colorB + '" stroke-width="2" stroke-linejoin="round" stroke-dasharray="4 3" points="' + ptsB.join(' ') + '"/>' : '') +
        guide + xLabels +
        '<rect data-cn-hitbox="' + opts.id + '" x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + plotH + '" fill="transparent" style="cursor:crosshair"/>' +
      '</svg>';
    }

    function renderCnMacro() {
      if (!cnMacroEl || !cnMacro || !Array.isArray(cnMacro.months) || cnMacro.months.length < 2) return;
      var count = state.windowDays <= 90 ? 12 : (state.windowDays <= 365 ? 36 : 60);
      var sliceStart = Math.max(0, cnMacro.months.length - count);
      var months = cnMacro.months.slice(sliceStart);
      var s = cnMacro.series || {};
      var m1 = (s.m1_yoy || []).slice(sliceStart);
      var m2 = (s.m2_yoy || []).slice(sliceStart);
      var mSpread = (s.m1_m2_spread || []).slice(sliceStart);
      var cpi = (s.cpi_yoy || []).slice(sliceStart);
      var ppi = (s.ppi_yoy || []).slice(sliceStart);
      var pSpread = (s.cpi_ppi_spread || []).slice(sliceStart);
      var lat = cnMacro.latest || {};

      var mIdx = cnHoverMoney !== null && cnHoverMoney < months.length ? cnHoverMoney : months.length - 1;
      var pIdx = cnHoverPrice !== null && cnHoverPrice < months.length ? cnHoverPrice : months.length - 1;

      var fmtPct = function (v) { return Number.isFinite(v) ? ((v > 0 ? '+' : '') + v.toFixed(1) + '%') : '—'; };
      var moneyHint = Number.isFinite(lat.m1_m2_spread)
        ? (lat.m1_m2_spread >= 0 ? 'M1 高于 M2，企业活期资金充裕、交易活化度高' : 'M1 低于 M2，资金偏定期沉淀，关注剪刀差收窄拐点')
        : '';
      var priceHint = Number.isFinite(lat.cpi_yoy)
        ? (lat.cpi_yoy < 0.5 ? 'CPI 处于低位温和区间，内需修复仍有空间' : 'CPI 温和回升，关注上游 PPI 向消费端传导')
        : '';

      cnMacroEl.innerHTML =
        '<article class="mk-cn-card">' +
          '<div class="mk-cn-card__head">' +
            '<div><h3>M1 / M2 货币供应量与剪刀差</h3><p>' + escapeHtml(moneyHint) + '</p></div>' +
            '<span class="mk-cn-asof">截至 ' + escapeHtml(lat.money_month || cnMacro.as_of) + '</span>' +
          '</div>' +
          '<div class="mk-cn-kpis">' +
            '<div><span>M1 同比</span><strong style="color:#2463EB">' + fmtPct(lat.m1_yoy) + '</strong></div>' +
            '<div><span>M2 同比</span><strong style="color:#D97706">' + fmtPct(lat.m2_yoy) + '</strong></div>' +
            '<div><span>M1−M2 剪刀差</span><strong class="' + (lat.m1_m2_spread >= 0 ? 'is-up' : 'is-down') + '">' + fmtPct(lat.m1_m2_spread) + '</strong></div>' +
          '</div>' +
          '<div class="mk-cn-readout"><strong>' + escapeHtml(months[mIdx]) + '</strong> · M1 <b>' + fmtPct(m1[mIdx]) + '</b> · M2 <b>' + fmtPct(m2[mIdx]) + '</b> · 剪刀差 <b>' + fmtPct(mSpread[mIdx]) + '</b></div>' +
          buildCnDualChartSvg(months, m1, m2, mSpread, { id: 'money', colorA: '#2463EB', colorB: '#D97706', hoverIdx: cnHoverMoney, ariaLabel: '中国 M1 与 M2 同比及剪刀差走势图' }) +
        '</article>' +
        '<article class="mk-cn-card">' +
          '<div class="mk-cn-card__head">' +
            '<div><h3>CPI / PPI 价格指数与剪刀差</h3><p>' + escapeHtml(priceHint) + '</p></div>' +
            '<span class="mk-cn-asof">截至 ' + escapeHtml(lat.price_month || cnMacro.as_of) + '</span>' +
          '</div>' +
          '<div class="mk-cn-kpis">' +
            '<div><span>CPI 同比</span><strong style="color:#2463EB">' + fmtPct(lat.cpi_yoy) + '</strong></div>' +
            '<div><span>PPI 同比</span><strong style="color:#7C3AED">' + fmtPct(lat.ppi_yoy) + '</strong></div>' +
            '<div><span>CPI−PPI 剪刀差</span><strong class="' + (lat.cpi_ppi_spread >= 0 ? 'is-up' : 'is-down') + '">' + fmtPct(lat.cpi_ppi_spread) + '</strong></div>' +
          '</div>' +
          '<div class="mk-cn-readout"><strong>' + escapeHtml(months[pIdx]) + '</strong> · CPI <b>' + fmtPct(cpi[pIdx]) + '</b> · PPI <b>' + fmtPct(ppi[pIdx]) + '</b> · 剪刀差 <b>' + fmtPct(pSpread[pIdx]) + '</b></div>' +
          buildCnDualChartSvg(months, cpi, ppi, pSpread, { id: 'price', colorA: '#2463EB', colorB: '#7C3AED', hoverIdx: cnHoverPrice, ariaLabel: '中国 CPI 与 PPI 同比及剪刀差走势图' }) +
        '</article>';

      cnMacroEl.querySelectorAll('[data-cn-hitbox]').forEach(function (hb) {
        var which = hb.getAttribute('data-cn-hitbox');
        hb.addEventListener('mousemove', function (ev) {
          var rect = hb.getBoundingClientRect();
          if (!rect.width) return;
          var ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
          var idx = Math.round(ratio * (months.length - 1));
          if (which === 'money' && idx !== cnHoverMoney) { cnHoverMoney = idx; renderCnMacro(); }
          if (which === 'price' && idx !== cnHoverPrice) { cnHoverPrice = idx; renderCnMacro(); }
        });
        hb.addEventListener('mouseleave', function () {
          if (which === 'money' && cnHoverMoney !== null) { cnHoverMoney = null; renderCnMacro(); }
          if (which === 'price' && cnHoverPrice !== null) { cnHoverPrice = null; renderCnMacro(); }
        });
      });
    }

    renderTemperature();
    renderCoreGrid();
    renderMacroAnchors();
    renderCnMacro();
    renderValuations();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountMarketHub);
    } else {
      mountMarketHub();
    }
  }

  return {
    classifyPercentileZone: classifyPercentileZone,
    sortValuations: sortValuations,
    formatMarketBrief: formatMarketBrief,
    medianValue: medianValue,
    alignSeriesByDate: alignSeriesByDate,
    computeMaxDrawdown: computeMaxDrawdown,
    sliceHistoryByDays: sliceHistoryByDays
  };
});
