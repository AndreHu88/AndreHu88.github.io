(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.JackProvincePopulation = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var WATCHLIST_KEY = 'sohod.province.watchlist.v1';
  var MAX_COMPARE = 6;
  var LINE_PALETTE = ['#2463EB', '#DC2626', '#059669', '#D97706', '#7C3AED', '#0891B2'];
  var QUICK_PROVINCES = ['全国', '广东', '河南', '山东', '四川', '江苏', '浙江', '黑龙江'];

  function escapeHtml(val) {
    return String(val == null ? '' : val).replace(/[&<>'"]/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[ch];
    });
  }

  function round(val, digits) {
    if (!Number.isFinite(val)) return null;
    var f = Math.pow(10, digits == null ? 2 : digits);
    return Math.round(val * f) / f;
  }

  function toMetric(val) {
    if (val === null || val === undefined || val === '') return NaN;
    return Number(val);
  }

  function safeUrl(url) {
    if (typeof url !== 'string') return '';
    var trimmed = url.trim();
    return /^https?:\/\/[^\s]+$/i.test(trimmed) ? trimmed : '';
  }

  function formatWan(val, decimals) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
    var n = Number(val);
    var d = decimals == null ? (Math.abs(n) >= 1000 ? 0 : 1) : decimals;
    return n.toFixed(d) + ' 万';
  }

  function formatSignedWan(val, decimals) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
    var n = Number(val);
    var d = decimals == null ? 1 : decimals;
    return (n > 0 ? '+' : '') + n.toFixed(d) + ' 万';
  }

  function formatPermille(val, signed) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
    var n = Number(val);
    return (signed && n > 0 ? '+' : '') + n.toFixed(2) + '‰';
  }

  function formatSignedPct(val, decimals) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
    var n = Number(val);
    return (n > 0 ? '+' : '') + n.toFixed(decimals == null ? 1 : decimals) + '%';
  }

  function trendClass(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val)) || Number(val) === 0) return 'is-flat';
    return Number(val) > 0 ? 'is-up' : 'is-down';
  }

  function loadWatchlist() {
    try {
      var raw = window.localStorage.getItem(WATCHLIST_KEY);
      if (!raw) return ['广东', '河南', '山东', '浙江'];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch (err) {
      return ['广东', '河南', '山东', '浙江'];
    }
  }

  function saveWatchlist(list) {
    try { window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(list)); } catch (err) { /* ignore */ }
  }

  function computeProvinceRangeStats(item, years, startIdx, endIdx) {
    var pop = (item && item.population) || [];
    var births = (item && item.births) || [];
    var birthRate = (item && item.birth_rate) || [];
    var naturalRate = (item && item.natural_rate) || [];
    if (!years || startIdx >= endIdx || pop.length <= endIdx) {
      return {
        years: [],
        pop: [],
        popDeltas: [],
        births: [],
        birthDeltas: [],
        birthRate: [],
        naturalRate: [],
        range_pop_delta: null,
        range_pop_pct: null,
        range_births_delta: null,
        range_births_pct: null,
        range_births_sum: null
      };
    }

    var subYears = [];
    var subPop = [];
    var subPopDeltas = [];
    var subBirths = [];
    var subBirthDeltas = [];
    var subBirthRate = [];
    var subNaturalRate = [];

    for (var i = startIdx; i <= endIdx; i += 1) {
      if (!Number.isFinite(pop[i]) && !Number.isFinite(births[i])) continue;
      subYears.push(years[i]);
      subPop.push(Number.isFinite(pop[i]) ? pop[i] : null);
      var prevP = i > 0 && Number.isFinite(pop[i - 1]) ? pop[i - 1] : null;
      subPopDeltas.push(Number.isFinite(pop[i]) && prevP !== null ? round(pop[i] - prevP, 2) : null);

      subBirths.push(Number.isFinite(births[i]) ? births[i] : null);
      var prevB = i > 0 && Number.isFinite(births[i - 1]) ? births[i - 1] : null;
      subBirthDeltas.push(Number.isFinite(births[i]) && prevB !== null ? round(births[i] - prevB, 2) : null);

      subBirthRate.push(Number.isFinite(birthRate[i]) ? birthRate[i] : null);
      subNaturalRate.push(Number.isFinite(naturalRate[i]) ? naturalRate[i] : null);
    }

    var validPop = subPop.filter(Number.isFinite);
    var validBirths = subBirths.filter(Number.isFinite);
    var rangePopDelta = validPop.length >= 2 ? round(validPop[validPop.length - 1] - validPop[0], 2) : null;
    var rangePopPct = rangePopDelta !== null && validPop[0] > 0 ? round((rangePopDelta / validPop[0]) * 100, 2) : null;
    var rangeBirthsDelta = validBirths.length >= 2 ? round(validBirths[validBirths.length - 1] - validBirths[0], 2) : null;
    var rangeBirthsPct = rangeBirthsDelta !== null && validBirths[0] > 0 ? round((rangeBirthsDelta / validBirths[0]) * 100, 1) : null;
    var rangeBirthsSum = validBirths.length ? round(validBirths.reduce(function (a, b) { return a + b; }, 0), 1) : null;

    return {
      years: subYears,
      pop: subPop,
      popDeltas: subPopDeltas,
      births: subBirths,
      birthDeltas: subBirthDeltas,
      birthRate: subBirthRate,
      naturalRate: subNaturalRate,
      range_pop_delta: rangePopDelta,
      range_pop_pct: rangePopPct,
      range_births_delta: rangeBirthsDelta,
      range_births_pct: rangeBirthsPct,
      range_births_sum: rangeBirthsSum
    };
  }

  function filterAndSortProvinces(provinces, opts) {
    var filter = opts.filter || 'all';
    var query = String(opts.query || '').trim().toLowerCase();
    var sortKey = opts.sortKey || 'view_births';
    var sortDir = opts.sortDir === 'asc' ? 1 : -1;
    var watchSet = new Set(opts.watchlist || []);
    var years = opts.years || [];
    var startIdx = opts.startIdx != null ? opts.startIdx : 0;
    var endIdx = opts.endIdx != null ? opts.endIdx : Math.max(0, years.length - 1);
    var tableYear = opts.tableYear || 'latest';
    var yearIdx = tableYear === 'latest' ? -1 : years.indexOf(Number(tableYear));
    var nationalBirths = (opts.national && opts.national.births) || [];

    var list = (Array.isArray(provinces) ? provinces : []).filter(function (p) {
      if (filter === 'watchlist') {
        if (!watchSet.has(p.province)) return false;
      } else if (filter !== 'all') {
        if (p.region !== filter) return false;
      }
      if (query) {
        var hay = (p.province + ' ' + (p.full_name || '') + ' ' + (p.region || '')).toLowerCase();
        if (hay.indexOf(query) === -1) return false;
      }
      return true;
    }).map(function (p) {
      var stats = computeProvinceRangeStats(p, years, startIdx, endIdx);
      var idx = yearIdx >= 0 ? yearIdx : years.indexOf(p.latest_year);
      if (idx < 0) idx = years.length - 1;
      var viewYear = years[idx];
      var viewPop = p.population ? p.population[idx] : p.latest_pop;
      var viewPopDelta = p.annual_pop_deltas ? p.annual_pop_deltas[idx] : p.pop_delta_1y;
      var viewBirths = p.births ? p.births[idx] : p.latest_births;
      var viewBirthRate = p.birth_rate ? p.birth_rate[idx] : p.latest_birth_rate;
      var viewNaturalRate = p.natural_rate ? p.natural_rate[idx] : p.latest_natural_rate;
      var natB = nationalBirths[idx];
      var viewBirthsShare = Number.isFinite(viewBirths) && Number.isFinite(natB) && natB > 0
        ? round((viewBirths / natB) * 100, 2)
        : (yearIdx < 0 ? p.births_share_pct : null);

      return {
        item: p,
        stats: stats,
        viewYear: viewYear,
        viewPop: viewPop,
        viewPopDelta: viewPopDelta,
        viewBirths: viewBirths,
        viewBirthRate: viewBirthRate,
        viewNaturalRate: viewNaturalRate,
        viewBirthsShare: viewBirthsShare
      };
    });

    list.sort(function (a, b) {
      function pick(rec) {
        if (sortKey === 'view_births') return toMetric(rec.viewBirths);
        if (sortKey === 'view_birth_rate') return toMetric(rec.viewBirthRate);
        if (sortKey === 'view_natural_rate') return toMetric(rec.viewNaturalRate);
        if (sortKey === 'view_pop') return toMetric(rec.viewPop);
        if (sortKey === 'view_pop_delta') return toMetric(rec.viewPopDelta);
        if (sortKey === 'view_births_share') return toMetric(rec.viewBirthsShare);
        return toMetric(rec.item[sortKey]);
      }
      var va = pick(a);
      var vb = pick(b);
      var aOk = Number.isFinite(va);
      var bOk = Number.isFinite(vb);
      if (aOk && !bOk) return -1;
      if (!aOk && bOk) return 1;
      if (aOk && bOk && va !== vb) return (va - vb) * sortDir;
      return a.item.province.localeCompare(b.item.province, 'zh-CN');
    });

    return list;
  }

  function formatProvinceBriefText(data, focusItem, focusStats) {
    var nat = (data && data.national) || {};
    var sum = (data && data.summary) || {};
    var lines = [
      '# 各省新生人口与总人口速报（' + ((data && data.as_of) || '—') + ' · 内地 31 省）',
      '',
      '- 全国大盘：常住总人口 ' + formatWan(nat.latest_pop, 0) + '（年增减 ' + formatSignedWan(nat.pop_delta_1y, 0) + '），全年新生 ' + formatWan(nat.latest_births, 0) + '（出生率 ' + formatPermille(nat.latest_birth_rate, false) + '，自然增长率 ' + formatPermille(nat.latest_natural_rate, true) + '）',
      '- 省级分化：自然正增长 ' + (sum.natural_positive_count || 0) + ' 省 · 总人口正增长 ' + (sum.pop_growing_count || 0) + ' 省 · 出生率超 7‰ 共 ' + (sum.birth_rate_over_7_count || 0) + ' 省'
    ];
    if (Array.isArray(sum.top_births) && sum.top_births.length) {
      lines.push('- 生娃大省 Top 3：' + sum.top_births.slice(0, 3).map(function (p) {
        return p.province + ' ' + p.latest_births.toFixed(1) + '万（占' + p.births_share_pct + '%）';
      }).join(' · '));
    }
    if (focusItem && focusItem.province !== '全国' && focusStats && focusStats.years && focusStats.years.length >= 2) {
      lines.push(
        '- 聚焦省份【' + focusItem.province + '】（' + focusStats.years[0] + '–' + focusStats.years[focusStats.years.length - 1] + '）：' +
        '最新总人口 ' + formatWan(focusItem.latest_pop, 0) + '，当年新生 ' + formatWan(focusItem.latest_births, 1) +
        '（区间新生儿变化 ' + formatSignedPct(focusStats.range_births_pct, 1) + '）'
      );
    }
    return lines.join('\n');
  }

  function buildBirthsComboSvg(years, birthsArr, birthRateArr, activeIdx) {
    var w = 960;
    var h = 290;
    var pad = { top: 22, right: 54, bottom: 32, left: 56 };
    var innerW = w - pad.left - pad.right;
    var innerH = h - pad.top - pad.bottom;

    if (!years || years.length < 2) return '<div class="hs-table-empty">请选择至少两年的区间。</div>';

    var validBirths = birthsArr.filter(Number.isFinite);
    var validRates = birthRateArr.filter(Number.isFinite);
    if (!validBirths.length) return '<div class="hs-table-empty">当前区间暂无新生人口数据。</div>';

    var bMax = Math.max.apply(null, validBirths) * 1.18;
    var bMin = 0;
    var bSpan = Math.max(1, bMax - bMin);

    var rMin = validRates.length ? Math.max(0, Math.floor(Math.min.apply(null, validRates) - 1.5)) : 0;
    var rMax = validRates.length ? Math.ceil(Math.max.apply(null, validRates) + 1.5) : 20;
    var rSpan = Math.max(1, rMax - rMin);

    function xAt(i) { return pad.left + (i / (years.length - 1)) * innerW; }
    function yBirths(v) { return pad.top + innerH - ((v - bMin) / bSpan) * innerH; }
    function yRate(v) { return pad.top + innerH - ((v - rMin) / rSpan) * innerH; }

    var gridHtml = '';
    for (var t = 0; t <= 4; t += 1) {
      var bv = bMin + (bSpan * t) / 4;
      var rv = rMin + (rSpan * t) / 4;
      var y = yBirths(bv);
      gridHtml += '<line x1="' + pad.left + '" y1="' + y.toFixed(1) + '" x2="' + (w - pad.right) + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>';
      gridHtml += '<text x="' + (pad.left - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" fill="var(--muted)" font-size="11" font-family="var(--mono)">' + (bMax >= 100 ? bv.toFixed(0) : bv.toFixed(1)) + '</text>';
      if (validRates.length) {
        gridHtml += '<text x="' + (w - pad.right + 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="start" fill="var(--muted)" font-size="11" font-family="var(--mono)">' + rv.toFixed(1) + '‰</text>';
      }
    }

    var barW = Math.min(34, Math.max(14, (innerW / years.length) * 0.42));
    var barsHtml = birthsArr.map(function (b, i) {
      if (!Number.isFinite(b)) return '';
      var by = yBirths(b);
      var bh = Math.max(2, pad.top + innerH - by);
      var bx = xAt(i) - barW / 2;
      var isAct = activeIdx === i;
      var fill = isAct ? 'rgba(36, 99, 235, 0.52)' : 'rgba(36, 99, 235, 0.26)';
      return '<rect x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="4" fill="' + fill + '"/>';
    }).join('');

    var ratePts = [];
    var dotsHtml = '';
    birthRateArr.forEach(function (r, i) {
      if (!Number.isFinite(r)) return;
      var cx = xAt(i);
      var cy = yRate(r);
      ratePts.push(cx.toFixed(1) + ',' + cy.toFixed(1));
      var rad = activeIdx === i ? 5 : 3;
      dotsHtml += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + rad + '" fill="#EA580C" stroke="var(--surface)" stroke-width="1.8"/>';
    });

    var lineHtml = ratePts.length >= 2
      ? '<polyline fill="none" stroke="#EA580C" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" points="' + ratePts.join(' ') + '"/>'
      : '';

    var xLabelsHtml = years.map(function (yr, i) {
      return '<text x="' + xAt(i).toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" fill="var(--muted)" font-size="11" font-family="var(--mono)">' + yr + '</text>';
    }).join('');

    var hoverLine = activeIdx != null && activeIdx >= 0 && activeIdx < years.length
      ? '<line x1="' + xAt(activeIdx).toFixed(1) + '" y1="' + pad.top + '" x2="' + xAt(activeIdx).toFixed(1) + '" y2="' + (h - pad.bottom) + '" stroke="var(--border-strong)" stroke-width="1.2" stroke-dasharray="3 3"/>'
      : '';

    return '<svg viewBox="0 0 ' + w + ' ' + h + '" data-pp-svg role="img" aria-label="年度新生人口与出生率组合趋势图">' +
      gridHtml + barsHtml + hoverLine + lineHtml + dotsHtml + xLabelsHtml +
      '<rect x="' + pad.left + '" y="' + pad.top + '" width="' + innerW + '" height="' + innerH + '" fill="transparent" data-pp-hitbox/>' +
      '</svg>';
  }

  function buildPopulationComboSvg(years, popArr, deltaArr, activeIdx) {
    var w = 960;
    var h = 290;
    var pad = { top: 22, right: 54, bottom: 32, left: 62 };
    var innerW = w - pad.left - pad.right;
    var innerH = h - pad.top - pad.bottom;

    if (!years || years.length < 2) return '<div class="hs-table-empty">请选择至少两年的区间。</div>';
    var validPop = popArr.filter(Number.isFinite);
    if (!validPop.length) return '<div class="hs-table-empty">当前区间暂无常住人口数据。</div>';

    var pMin = Math.min.apply(null, validPop);
    var pMax = Math.max.apply(null, validPop);
    var pPad = Math.max(20, (pMax - pMin) * 0.22);
    var yMin = Math.floor(pMin - pPad);
    var yMax = Math.ceil(pMax + pPad);
    var ySpan = Math.max(1, yMax - yMin);

    var validDeltas = deltaArr.filter(Number.isFinite);
    var maxAbsDelta = validDeltas.length ? Math.max(5, Math.max.apply(null, validDeltas.map(Math.abs))) : 10;

    function xAt(i) { return pad.left + (i / (years.length - 1)) * innerW; }
    function yPop(v) { return pad.top + innerH - ((v - yMin) / ySpan) * innerH; }

    var barZeroY = pad.top + innerH * 0.78;
    var barMaxH = innerH * 0.18;

    var gridHtml = '';
    for (var t = 0; t <= 4; t += 1) {
      var val = yMin + (ySpan * t) / 4;
      var y = yPop(val);
      gridHtml += '<line x1="' + pad.left + '" y1="' + y.toFixed(1) + '" x2="' + (w - pad.right) + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>';
      gridHtml += '<text x="' + (pad.left - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" fill="var(--muted)" font-size="11" font-family="var(--mono)">' + val.toFixed(0) + '</text>';
    }

    var barW = Math.min(28, Math.max(10, (innerW / years.length) * 0.36));
    var barsHtml = deltaArr.map(function (d, i) {
      if (!Number.isFinite(d)) return '';
      var bh = Math.max(2, (Math.abs(d) / maxAbsDelta) * barMaxH);
      var bx = xAt(i) - barW / 2;
      var by = d >= 0 ? (barZeroY - bh) : barZeroY;
      var fill = d >= 0 ? 'rgba(220, 38, 38, 0.28)' : 'rgba(5, 150, 105, 0.28)';
      return '<rect x="' + bx.toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="3" fill="' + fill + '"/>';
    }).join('');

    var pts = [];
    var dotsHtml = '';
    popArr.forEach(function (v, i) {
      if (!Number.isFinite(v)) return;
      var cx = xAt(i);
      var cy = yPop(v);
      pts.push(cx.toFixed(1) + ',' + cy.toFixed(1));
      var r = activeIdx === i ? 5 : 3;
      dotsHtml += '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + r + '" fill="#2463EB" stroke="var(--surface)" stroke-width="1.8"/>';
    });

    var lineHtml = pts.length >= 2
      ? '<polyline fill="none" stroke="#2463EB" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" points="' + pts.join(' ') + '"/>'
      : '';

    var xLabelsHtml = years.map(function (yr, i) {
      return '<text x="' + xAt(i).toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" fill="var(--muted)" font-size="11" font-family="var(--mono)">' + yr + '</text>';
    }).join('');

    var hoverLine = activeIdx != null && activeIdx >= 0 && activeIdx < years.length
      ? '<line x1="' + xAt(activeIdx).toFixed(1) + '" y1="' + pad.top + '" x2="' + xAt(activeIdx).toFixed(1) + '" y2="' + (h - pad.bottom) + '" stroke="var(--border-strong)" stroke-width="1.2" stroke-dasharray="3 3"/>'
      : '';

    return '<svg viewBox="0 0 ' + w + ' ' + h + '" data-pp-svg role="img" aria-label="常住总人口与年增量趋势图">' +
      gridHtml + barsHtml + hoverLine + lineHtml + dotsHtml + xLabelsHtml +
      '<rect x="' + pad.left + '" y="' + pad.top + '" width="' + innerW + '" height="' + innerH + '" fill="transparent" data-pp-hitbox/>' +
      '</svg>';
  }

  function buildMultiLineSvg(years, seriesList, activeIdx, unitSuffix) {
    var w = 960;
    var h = 260;
    var pad = { top: 18, right: 24, bottom: 30, left: 54 };
    var innerW = w - pad.left - pad.right;
    var innerH = h - pad.top - pad.bottom;

    var allVals = [];
    seriesList.forEach(function (s) {
      s.values.forEach(function (v) { if (Number.isFinite(v)) allVals.push(v); });
    });
    if (!years || years.length < 2 || !allVals.length) {
      return '<div class="hs-table-empty">暂无足够数据绘制对比曲线。</div>';
    }

    var rawMin = Math.min.apply(null, allVals);
    var rawMax = Math.max.apply(null, allVals);
    var spanPad = Math.max(0.5, (rawMax - rawMin) * 0.12);
    var yMin = unitSuffix === '万' ? Math.max(0, Math.floor(rawMin - spanPad)) : Math.floor((rawMin - spanPad) * 10) / 10;
    var yMax = Math.ceil((rawMax + spanPad) * 10) / 10;
    var ySpan = Math.max(0.5, yMax - yMin);

    function xAt(i) { return pad.left + (i / (years.length - 1)) * innerW; }
    function yAt(v) { return pad.top + innerH - ((v - yMin) / ySpan) * innerH; }

    var gridHtml = '';
    for (var t = 0; t <= 4; t += 1) {
      var val = yMin + (ySpan * t) / 4;
      var y = yAt(val);
      gridHtml += '<line x1="' + pad.left + '" y1="' + y.toFixed(1) + '" x2="' + (w - pad.right) + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>';
      gridHtml += '<text x="' + (pad.left - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" fill="var(--muted)" font-size="11" font-family="var(--mono)">' + val.toFixed(unitSuffix === '万' ? 0 : 1) + (unitSuffix || '') + '</text>';
    }

    var linesHtml = seriesList.map(function (s) {
      var pts = [];
      s.values.forEach(function (v, i) {
        if (Number.isFinite(v)) pts.push(xAt(i).toFixed(1) + ',' + yAt(v).toFixed(1));
      });
      var poly = pts.length >= 2
        ? '<polyline fill="none" stroke="' + s.color + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="' + pts.join(' ') + '"/>'
        : '';
      var dot = activeIdx != null && Number.isFinite(s.values[activeIdx])
        ? '<circle cx="' + xAt(activeIdx).toFixed(1) + '" cy="' + yAt(s.values[activeIdx]).toFixed(1) + '" r="4.5" fill="' + s.color + '" stroke="var(--surface)" stroke-width="1.8"/>'
        : '';
      return poly + dot;
    }).join('');

    var xLabelsHtml = years.map(function (yr, i) {
      return '<text x="' + xAt(i).toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" fill="var(--muted)" font-size="11" font-family="var(--mono)">' + yr + '</text>';
    }).join('');

    var hoverLine = activeIdx != null && activeIdx >= 0 && activeIdx < years.length
      ? '<line x1="' + xAt(activeIdx).toFixed(1) + '" y1="' + pad.top + '" x2="' + xAt(activeIdx).toFixed(1) + '" y2="' + (h - pad.bottom) + '" stroke="var(--border-strong)" stroke-width="1.2" stroke-dasharray="3 3"/>'
      : '';

    return '<svg viewBox="0 0 ' + w + ' ' + h + '" data-pp-compare-svg role="img" aria-label="多省人口指标对比折线图">' +
      gridHtml + hoverLine + linesHtml + xLabelsHtml +
      '<rect x="' + pad.left + '" y="' + pad.top + '" width="' + innerW + '" height="' + innerH + '" fill="transparent" data-pp-compare-hitbox/>' +
      '</svg>';
  }

  function buildSparklineSvg(values) {
    var clean = (values || []).filter(Number.isFinite);
    if (clean.length < 2) return '<span class="hs-spark-empty">—</span>';
    var w = 84;
    var h = 24;
    var minV = Math.min.apply(null, clean);
    var maxV = Math.max.apply(null, clean);
    var span = Math.max(0.5, maxV - minV);
    var pts = clean.map(function (v, i) {
      var x = 2 + (i / (clean.length - 1)) * (w - 4);
      var y = h - 3 - ((v - minV) / span) * (h - 6);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    var stroke = clean[clean.length - 1] >= clean[0] ? '#DC2626' : '#2463EB';
    return '<svg class="hs-spark" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true"><polyline fill="none" stroke="' + stroke + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="' + pts + '"/></svg>';
  }

  function initProvincePopulationHub(rootEl) {
    var dataEl = document.getElementById('province-population-data');
    if (!rootEl || !dataEl) return;
    var data;
    try { data = JSON.parse(dataEl.textContent || '{}'); } catch (err) { return; }
    var years = data.years || [];
    var provinces = data.provinces || [];
    var national = data.national || null;
    if (!years.length || !provinces.length) return;

    var provMap = new Map();
    if (national) provMap.set('全国', national);
    provinces.forEach(function (p) { provMap.set(p.province, p); });

    var params = new URLSearchParams(window.location.search);
    var urlProv = params.get('province');
    var initialFocus = urlProv && provMap.has(urlProv) ? urlProv : '全国';

    var state = {
      focus: initialFocus,
      chartMode: 'births',
      startIdx: 0,
      endIdx: years.length - 1,
      rangeKey: 'all',
      filter: 'all',
      query: '',
      tableYear: 'latest',
      sortKey: 'view_births',
      sortDir: 'desc',
      watchlist: loadWatchlist(),
      compareList: [],
      compareMetric: 'births',
      focusHoverIdx: null,
      compareHoverIdx: null
    };

    var startSelect = rootEl.querySelector('[data-pp-start-year]');
    var endSelect = rootEl.querySelector('[data-pp-end-year]');
    var tableYearSelect = rootEl.querySelector('[data-pp-table-year]');
    var focusSelect = rootEl.querySelector('[data-pp-focus-select]');
    var focusStarBtn = rootEl.querySelector('[data-pp-focus-star]');
    var sourceLinkEl = rootEl.querySelector('[data-pp-source-link]');
    var quickWrap = rootEl.querySelector('[data-pp-quick-provinces]');
    var summaryBarEl = rootEl.querySelector('[data-pp-summary-bar]');
    var focusKpisEl = rootEl.querySelector('[data-pp-focus-kpis]');
    var focusLegendEl = rootEl.querySelector('[data-pp-focus-legend]');
    var focusReadoutEl = rootEl.querySelector('[data-pp-focus-readout]');
    var focusChartEl = rootEl.querySelector('[data-pp-focus-chart]');
    var overviewEl = rootEl.querySelector('[data-pp-overview]');
    var compareSectionEl = rootEl.querySelector('[data-pp-compare-section]');
    var compareLegendEl = rootEl.querySelector('[data-pp-compare-legend]');
    var compareReadoutEl = rootEl.querySelector('[data-pp-compare-readout]');
    var compareChartEl = rootEl.querySelector('[data-pp-compare-chart]');
    var tbodyEl = rootEl.querySelector('[data-pp-tbody]');
    var emptyEl = rootEl.querySelector('[data-pp-empty]');
    var searchInput = rootEl.querySelector('[data-pp-search]');
    var copyBtn = rootEl.querySelector('[data-pp-copy-brief]');
    var copyLabel = rootEl.querySelector('[data-pp-copy-label]');

    // Populate year selectors
    function populateSelectors() {
      var yearOpts = years.map(function (y, i) {
        return '<option value="' + i + '">' + y + '年</option>';
      }).join('');
      startSelect.innerHTML = yearOpts;
      endSelect.innerHTML = yearOpts;
      startSelect.value = String(state.startIdx);
      endSelect.value = String(state.endIdx);

      var tableOpts = '<option value="latest">最新 (' + data.as_of + '年)</option>' +
        years.slice().reverse().map(function (y) {
          return '<option value="' + y + '">' + y + '年</option>';
        }).join('');
      tableYearSelect.innerHTML = tableOpts;

      var focusOpts = '<option value="全国">全国（内地 31 省合计）</option>' +
        provinces.map(function (p) {
          return '<option value="' + escapeHtml(p.province) + '">' + escapeHtml(p.province) + ' · ' + escapeHtml(p.region) + '</option>';
        }).join('');
      focusSelect.innerHTML = focusOpts;
      focusSelect.value = state.focus;
    }

    function syncUrl() {
      try {
        var u = new URL(window.location.href);
        if (state.focus && state.focus !== '全国') {
          u.searchParams.set('province', state.focus);
        } else {
          u.searchParams.delete('province');
        }
        window.history.replaceState(null, '', u.pathname + u.search + u.hash);
      } catch (err) { /* ignore */ }
    }

    function setFocus(provName, scrollToTop) {
      if (!provMap.has(provName)) return;
      state.focus = provName;
      state.focusHoverIdx = null;
      focusSelect.value = provName;
      syncUrl();
      renderFocus();
      renderTable();
      if (scrollToTop) {
        rootEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }

    function toggleWatchlist(provName) {
      if (!provName || provName === '全国') return;
      var idx = state.watchlist.indexOf(provName);
      if (idx >= 0) state.watchlist.splice(idx, 1);
      else state.watchlist.push(provName);
      saveWatchlist(state.watchlist);
      renderFocus();
      renderTable();
    }

    function renderQuickPills() {
      quickWrap.innerHTML = QUICK_PROVINCES.map(function (name) {
        var active = state.focus === name ? ' is-active' : '';
        return '<button type="button" class="hs-quick-pill' + active + '" data-pp-quick="' + escapeHtml(name) + '">' + escapeHtml(name) + '</button>';
      }).join('');
    }

    function renderFocusReadout(item, stats, idx) {
      if (!stats.years.length) {
        focusReadoutEl.textContent = '请选择至少两年的区间';
        return;
      }
      var i = idx != null && idx >= 0 && idx < stats.years.length ? idx : stats.years.length - 1;
      var yr = stats.years[i];
      var b = stats.births[i];
      var br = stats.birthRate[i];
      var nr = stats.naturalRate[i];
      var pop = stats.pop[i];
      var pd = stats.popDeltas[i];
      if (state.chartMode === 'births') {
        focusReadoutEl.innerHTML =
          '<strong>' + yr + '年</strong> · 新生 <b>' + formatWan(b, item.province === '全国' ? 0 : 2) + '</b>' +
          ' · 出生率 <b>' + formatPermille(br, false) + '</b>' +
          ' · 自然增长率 <b class="' + trendClass(nr) + '">' + formatPermille(nr, true) + '</b>';
      } else {
        focusReadoutEl.innerHTML =
          '<strong>' + yr + '年</strong> · 常住人口 <b>' + formatWan(pop, 0) + '</b>' +
          ' · 年度增减 <b class="' + trendClass(pd) + '">' + formatSignedWan(pd, 0) + '</b>';
      }
    }

    function bindFocusChartHover(item, stats) {
      var svg = focusChartEl.querySelector('[data-pp-svg]');
      var hitbox = focusChartEl.querySelector('[data-pp-hitbox]');
      if (!svg || !hitbox || stats.years.length < 2) return;

      function updateFromClientX(clientX) {
        var rect = hitbox.getBoundingClientRect();
        if (!rect.width) return;
        var ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        var idx = Math.round(ratio * (stats.years.length - 1));
        if (idx !== state.focusHoverIdx) {
          state.focusHoverIdx = idx;
          renderFocusChart(item, stats);
        }
      }

      hitbox.addEventListener('mousemove', function (e) { updateFromClientX(e.clientX); });
      hitbox.addEventListener('touchmove', function (e) {
        if (e.touches && e.touches[0]) updateFromClientX(e.touches[0].clientX);
      }, { passive: true });
      hitbox.addEventListener('mouseleave', function () {
        if (state.focusHoverIdx !== null) {
          state.focusHoverIdx = null;
          renderFocusChart(item, stats);
        }
      });
    }

    function renderFocusChart(item, stats) {
      if (state.chartMode === 'births') {
        focusLegendEl.innerHTML =
          '<span><i style="background:#2463EB"></i>年度新生人口（万人）</span>' +
          '<span><i style="background:#EA580C"></i>人口出生率（‰）</span>';
        focusChartEl.innerHTML = buildBirthsComboSvg(stats.years, stats.births, stats.birthRate, state.focusHoverIdx);
      } else {
        focusLegendEl.innerHTML =
          '<span><i style="background:#2463EB"></i>常住总人口（万人）</span>' +
          '<span><i style="background:#DC2626"></i>年度净增</span>' +
          '<span><i style="background:#059669"></i>年度缩量</span>';
        focusChartEl.innerHTML = buildPopulationComboSvg(stats.years, stats.pop, stats.popDeltas, state.focusHoverIdx);
      }
      renderFocusReadout(item, stats, state.focusHoverIdx);
      bindFocusChartHover(item, stats);
    }

    function renderFocus() {
      var item = provMap.get(state.focus) || national;
      var isNat = item.province === '全国';
      var stats = computeProvinceRangeStats(item, years, state.startIdx, state.endIdx);
      renderQuickPills();

      // Star button
      if (isNat) {
        focusStarBtn.hidden = true;
      } else {
        focusStarBtn.hidden = false;
        var starred = state.watchlist.indexOf(item.province) >= 0;
        focusStarBtn.textContent = starred ? '★' : '☆';
        focusStarBtn.classList.toggle('is-starred', starred);
      }

      // Source communique link
      var url = safeUrl(item.source_url);
      if (url) {
        sourceLinkEl.href = url;
        sourceLinkEl.title = item.source_title || '官方统计公报';
        sourceLinkEl.hidden = false;
      } else {
        sourceLinkEl.hidden = true;
      }

      // Summary bar
      if (isNat) {
        summaryBarEl.innerHTML =
          '<span><strong>' + escapeHtml(item.full_name) + '</strong> · ' + item.latest_year + ' 年全国新生人口 <strong>' + formatWan(item.latest_births, 0) + '</strong>，较 ' + item.births_peak_year + ' 年峰值（' + formatWan(item.births_peak, 0) + '）变化 <b class="' + trendClass(item.births_from_peak_pct) + '">' + formatSignedPct(item.births_from_peak_pct, 1) + '</b></span>' +
          '<div class="cp-mig-pills">' +
          '<span class="cp-mig-pill">自然正增长 <b>' + data.summary.natural_positive_count + ' 省</b></span>' +
          '<span class="cp-mig-pill">总人口正增长 <b>' + data.summary.pop_growing_count + ' 省</b></span>' +
          '<span class="cp-mig-pill">出生率 ≥ 7‰ <b>' + data.summary.birth_rate_over_7_count + ' 省</b></span>' +
          '</div>';
      } else {
        summaryBarEl.innerHTML =
          '<span><strong>' + escapeHtml(item.full_name) + '</strong>（' + escapeHtml(item.region) + '）· ' + item.latest_year + ' 年新生儿占全国 <strong>' + (item.births_share_pct != null ? item.births_share_pct + '%' : '—') + '</strong>，总人口占全国 <strong>' + (item.pop_share_pct != null ? item.pop_share_pct + '%' : '—') + '</strong></span>' +
          '<div class="cp-mig-pills">' +
          '<span class="cp-mig-pill">自然增减 <b class="' + trendClass(item.natural_growth_wan) + '">' + formatSignedWan(item.natural_growth_wan, 1) + '</b></span>' +
          '<span class="cp-mig-pill">跨省净流入(估算) <b class="' + trendClass(item.net_migration_wan) + '">' + formatSignedWan(item.net_migration_wan, 1) + '</b></span>' +
          '<span class="cp-mig-pill">城镇化率 <b>' + (item.urbanization_rate != null ? item.urbanization_rate.toFixed(1) + '%' : '—') + '</b></span>' +
          '</div>';
      }

      // 4 KPI cards
      var startY = stats.years[0] || years[0];
      var endY = stats.years[stats.years.length - 1] || years[years.length - 1];
      focusKpisEl.innerHTML =
        '<div class="hs-kpi">' +
          '<span class="hs-kpi__label">' + item.latest_year + ' 年新生人口</span>' +
          '<strong class="hs-kpi__val">' + formatWan(item.latest_births, isNat ? 0 : 2) + '</strong>' +
          '<span class="hs-kpi__sub">同比 <em class="' + trendClass(item.births_delta_1y) + '">' + formatSignedWan(item.births_delta_1y, isNat ? 0 : 1) + '</em>（' + formatSignedPct(item.births_pct_1y, 1) + '）</span>' +
        '</div>' +
        '<div class="hs-kpi">' +
          '<span class="hs-kpi__label">' + item.latest_year + ' 年常住总人口</span>' +
          '<strong class="hs-kpi__val">' + formatWan(item.latest_pop, 0) + '</strong>' +
          '<span class="hs-kpi__sub">年增减 <em class="' + trendClass(item.pop_delta_1y) + '">' + formatSignedWan(item.pop_delta_1y, 0) + '</em>（' + formatSignedPct(item.pop_pct_1y, 2) + '）</span>' +
        '</div>' +
        '<div class="hs-kpi">' +
          '<span class="hs-kpi__label">出生率 / 自然增长率</span>' +
          '<strong class="hs-kpi__val">' + formatPermille(item.latest_birth_rate, false) + '</strong>' +
          '<span class="hs-kpi__sub">自然增长率 <em class="' + trendClass(item.latest_natural_rate) + '">' + formatPermille(item.latest_natural_rate, true) + '</em></span>' +
        '</div>' +
        '<div class="hs-kpi">' +
          '<span class="hs-kpi__label">' + startY + '–' + endY + ' 区间新生儿</span>' +
          '<strong class="hs-kpi__val ' + trendClass(stats.range_births_pct) + '">' + formatSignedPct(stats.range_births_pct, 1) + '</strong>' +
          '<span class="hs-kpi__sub">区间累计出生 <em>' + formatWan(stats.range_births_sum, 0) + '</em></span>' +
        '</div>';

      renderFocusChart(item, stats);
    }

    function renderOverview() {
      var sum = data.summary || {};
      var topBirthsHtml = (sum.top_births || []).map(function (p, i) {
        return '<button type="button" class="cp-rank-item" data-pp-jump="' + escapeHtml(p.province) + '">' +
          '<strong>' + (i + 1) + '. ' + escapeHtml(p.province) + '</strong>' +
          '<span>' + p.latest_births.toFixed(1) + ' 万 <em class="pp-rank-muted">(' + p.births_share_pct + '%)</em></span>' +
        '</button>';
      }).join('');

      var natPosHtml = (sum.natural_positive_list || []).slice(0, 7).map(function (p) {
        return '<button type="button" class="cp-rank-item" data-pp-jump="' + escapeHtml(p.province) + '">' +
          '<strong>' + escapeHtml(p.province) + '</strong>' +
          '<span class="is-up">+' + p.latest_natural_rate.toFixed(2) + '‰ <em class="pp-rank-muted">(' + p.latest_births.toFixed(1) + '万)</em></span>' +
        '</button>';
      }).join('');

      var gainHtml = (sum.top_pop_gainers || []).map(function (p) {
        return '<button type="button" class="cp-rank-item" data-pp-jump="' + escapeHtml(p.province) + '">' +
          '<strong>' + escapeHtml(p.province) + '</strong>' +
          '<span class="is-up">' + formatSignedWan(p.pop_delta_1y, 0) + '</span>' +
        '</button>';
      }).join('');

      var shrinkHtml = (sum.top_pop_shrinking || []).map(function (p) {
        return '<button type="button" class="cp-rank-item" data-pp-jump="' + escapeHtml(p.province) + '">' +
          '<strong>' + escapeHtml(p.province) + '</strong>' +
          '<span class="is-down">' + formatSignedWan(p.pop_delta_1y, 0) + '</span>' +
        '</button>';
      }).join('');

      overviewEl.innerHTML =
        '<article class="cp-rank-card">' +
          '<h3>生娃大省 Top 5</h3>' +
          '<div class="cp-rank-list">' + topBirthsHtml + '</div>' +
        '</article>' +
        '<article class="cp-rank-card">' +
          '<h3>自然正增长省份（共 ' + (sum.natural_positive_count || 0) + ' 省）</h3>' +
          '<div class="cp-rank-list pp-rank-list--compact">' + natPosHtml + '</div>' +
        '</article>' +
        '<article class="cp-rank-card">' +
          '<h3>常住总人口增减分化</h3>' +
          '<div class="cp-rank-list">' + gainHtml + shrinkHtml + '</div>' +
        '</article>';
    }

    function renderCompare() {
      if (!state.compareList.length) {
        compareSectionEl.hidden = true;
        return;
      }
      compareSectionEl.hidden = false;
      var subYears = years.slice(state.startIdx, state.endIdx + 1);
      var metric = state.compareMetric;
      var unit = metric === 'births' ? '万' : (metric === 'birth_rate' ? '‰' : '');

      var seriesList = state.compareList.map(function (name, idx) {
        var p = provMap.get(name);
        if (!p) return null;
        var vals;
        if (metric === 'births') {
          vals = p.births.slice(state.startIdx, state.endIdx + 1);
        } else if (metric === 'birth_rate') {
          vals = p.birth_rate.slice(state.startIdx, state.endIdx + 1);
        } else {
          var slicePop = p.population.slice(state.startIdx, state.endIdx + 1);
          var base = slicePop.find(Number.isFinite);
          vals = slicePop.map(function (v) {
            return Number.isFinite(v) && base > 0 ? round((v / base) * 100, 2) : null;
          });
        }
        return {
          name: name,
          color: LINE_PALETTE[idx % LINE_PALETTE.length],
          values: vals
        };
      }).filter(Boolean);

      compareLegendEl.innerHTML = seriesList.map(function (s) {
        return '<span class="hs-legend-chip"><i style="background:' + s.color + '"></i>' + escapeHtml(s.name) + '</span>';
      }).join('');

      compareChartEl.innerHTML = buildMultiLineSvg(subYears, seriesList, state.compareHoverIdx, unit);

      var hoverI = state.compareHoverIdx != null && state.compareHoverIdx >= 0 && state.compareHoverIdx < subYears.length
        ? state.compareHoverIdx
        : subYears.length - 1;
      compareReadoutEl.innerHTML = '<strong>' + subYears[hoverI] + '年</strong> · ' +
        seriesList.map(function (s) {
          var v = s.values[hoverI];
          var txt = Number.isFinite(v) ? (metric === 'births' ? v.toFixed(1) + '万' : (metric === 'birth_rate' ? v.toFixed(2) + '‰' : v.toFixed(1))) : '—';
          return '<span style="color:' + s.color + '">' + escapeHtml(s.name) + ' <b>' + txt + '</b></span>';
        }).join(' · ');

      var hitbox = compareChartEl.querySelector('[data-pp-compare-hitbox]');
      if (hitbox && subYears.length >= 2) {
        hitbox.addEventListener('mousemove', function (e) {
          var rect = hitbox.getBoundingClientRect();
          if (!rect.width) return;
          var ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          var idx = Math.round(ratio * (subYears.length - 1));
          if (idx !== state.compareHoverIdx) {
            state.compareHoverIdx = idx;
            renderCompare();
          }
        });
        hitbox.addEventListener('mouseleave', function () {
          if (state.compareHoverIdx !== null) {
            state.compareHoverIdx = null;
            renderCompare();
          }
        });
      }
    }

    function renderTable() {
      var rows = filterAndSortProvinces(provinces, {
        filter: state.filter,
        query: state.query,
        sortKey: state.sortKey,
        sortDir: state.sortDir,
        watchlist: state.watchlist,
        years: years,
        startIdx: state.startIdx,
        endIdx: state.endIdx,
        tableYear: state.tableYear,
        national: national
      });

      emptyEl.hidden = rows.length > 0;
      tbodyEl.innerHTML = rows.map(function (rec) {
        var p = rec.item;
        var checked = state.compareList.indexOf(p.province) >= 0;
        var starred = state.watchlist.indexOf(p.province) >= 0;
        var isFocused = state.focus === p.province;
        return '<tr class="' + (isFocused ? 'is-focused' : '') + '">' +
          '<td class="hs-col-act"><input type="checkbox" aria-label="对比 ' + escapeHtml(p.province) + '" data-pp-compare="' + escapeHtml(p.province) + '"' + (checked ? ' checked' : '') + '></td>' +
          '<td class="hs-col-star"><button type="button" class="hs-star-btn' + (starred ? ' is-starred' : '') + '" data-pp-star="' + escapeHtml(p.province) + '" aria-label="收藏 ' + escapeHtml(p.province) + '">' + (starred ? '★' : '☆') + '</button></td>' +
          '<td class="hs-col-city"><button type="button" class="hs-city-link" data-pp-focus="' + escapeHtml(p.province) + '">' + escapeHtml(p.province) + '</button><span class="hs-city-meta">' + escapeHtml(p.region) + '</span></td>' +
          '<td class="hs-col-num hs-mono">' + rec.viewYear + '</td>' +
          '<td class="hs-col-num hs-mono"><strong>' + (Number.isFinite(rec.viewBirths) ? rec.viewBirths.toFixed(1) : '—') + '</strong></td>' +
          '<td class="hs-col-num hs-mono">' + formatPermille(rec.viewBirthRate, false) + '</td>' +
          '<td class="hs-col-num hs-mono ' + trendClass(rec.viewNaturalRate) + '">' + formatPermille(rec.viewNaturalRate, true) + '</td>' +
          '<td class="hs-col-num hs-mono">' + (Number.isFinite(rec.viewPop) ? rec.viewPop.toFixed(0) : '—') + '</td>' +
          '<td class="hs-col-num hs-mono ' + trendClass(rec.viewPopDelta) + '">' + formatSignedWan(rec.viewPopDelta, 0) + '</td>' +
          '<td class="hs-col-num hs-mono">' + (Number.isFinite(rec.viewBirthsShare) ? rec.viewBirthsShare.toFixed(2) + '%' : '—') + '</td>' +
          '<td class="hs-col-spark">' + buildSparklineSvg(rec.stats.births) + '</td>' +
        '</tr>';
      }).join('');

      // Sync sort indicators
      rootEl.querySelectorAll('[data-pp-sort]').forEach(function (btn) {
        var key = btn.getAttribute('data-pp-sort');
        var active = key === state.sortKey;
        btn.classList.toggle('is-active', active);
        var arrow = btn.querySelector('span');
        if (arrow) arrow.textContent = active ? (state.sortDir === 'desc' ? '↓' : '↑') : '↕';
      });
    }

    function applyRangeWindow(rangeKey) {
      state.rangeKey = rangeKey;
      if (rangeKey === '5') {
        state.startIdx = Math.max(0, years.length - 5);
        state.endIdx = years.length - 1;
      } else {
        state.startIdx = 0;
        state.endIdx = years.length - 1;
      }
      startSelect.value = String(state.startIdx);
      endSelect.value = String(state.endIdx);
      rootEl.querySelectorAll('[data-pp-range]').forEach(function (btn) {
        btn.classList.toggle('is-active', btn.getAttribute('data-pp-range') === rangeKey);
      });
      state.focusHoverIdx = null;
      state.compareHoverIdx = null;
      renderFocus();
      renderCompare();
      renderTable();
    }

    // Bind events
    populateSelectors();
    renderFocus();
    renderOverview();
    renderTable();

    rootEl.addEventListener('click', function (e) {
      var rangeBtn = e.target.closest('[data-pp-range]');
      if (rangeBtn) {
        applyRangeWindow(rangeBtn.getAttribute('data-pp-range'));
        return;
      }
      var modeBtn = e.target.closest('[data-pp-chart-mode]');
      if (modeBtn) {
        state.chartMode = modeBtn.getAttribute('data-pp-chart-mode');
        rootEl.querySelectorAll('[data-pp-chart-mode]').forEach(function (b) {
          b.classList.toggle('is-active', b === modeBtn);
        });
        renderFocus();
        return;
      }
      var quickBtn = e.target.closest('[data-pp-quick]');
      if (quickBtn) {
        setFocus(quickBtn.getAttribute('data-pp-quick'), false);
        return;
      }
      var jumpBtn = e.target.closest('[data-pp-jump]');
      if (jumpBtn) {
        setFocus(jumpBtn.getAttribute('data-pp-jump'), true);
        return;
      }
      var focusBtn = e.target.closest('[data-pp-focus]');
      if (focusBtn) {
        setFocus(focusBtn.getAttribute('data-pp-focus'), true);
        return;
      }
      var starBtn = e.target.closest('[data-pp-star]');
      if (starBtn) {
        toggleWatchlist(starBtn.getAttribute('data-pp-star'));
        return;
      }
      var filterBtn = e.target.closest('[data-pp-filter]');
      if (filterBtn) {
        state.filter = filterBtn.getAttribute('data-pp-filter');
        rootEl.querySelectorAll('[data-pp-filter]').forEach(function (b) {
          b.classList.toggle('is-active', b === filterBtn);
        });
        renderTable();
        return;
      }
      var sortBtn = e.target.closest('[data-pp-sort]');
      if (sortBtn) {
        var key = sortBtn.getAttribute('data-pp-sort');
        if (state.sortKey === key) state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
        else { state.sortKey = key; state.sortDir = 'desc'; }
        renderTable();
        return;
      }
      var compMetricBtn = e.target.closest('[data-pp-compare-metric]');
      if (compMetricBtn) {
        state.compareMetric = compMetricBtn.getAttribute('data-pp-compare-metric');
        rootEl.querySelectorAll('[data-pp-compare-metric]').forEach(function (b) {
          b.classList.toggle('is-active', b === compMetricBtn);
        });
        renderCompare();
        return;
      }
      if (e.target.closest('[data-pp-clear-compare]')) {
        state.compareList = [];
        state.compareHoverIdx = null;
        renderCompare();
        renderTable();
        return;
      }
    });

    focusStarBtn.addEventListener('click', function () {
      toggleWatchlist(state.focus);
    });

    focusSelect.addEventListener('change', function () {
      setFocus(focusSelect.value, false);
    });

    startSelect.addEventListener('change', function () {
      var s = Number(startSelect.value);
      var e = Number(endSelect.value);
      if (s >= e) {
        e = Math.min(years.length - 1, s + 1);
        if (s >= e) s = Math.max(0, e - 1);
        startSelect.value = String(s);
        endSelect.value = String(e);
      }
      state.startIdx = s;
      state.endIdx = e;
      rootEl.querySelectorAll('[data-pp-range]').forEach(function (b) { b.classList.remove('is-active'); });
      state.focusHoverIdx = null;
      state.compareHoverIdx = null;
      renderFocus();
      renderCompare();
      renderTable();
    });

    endSelect.addEventListener('change', function () {
      var s = Number(startSelect.value);
      var e = Number(endSelect.value);
      if (e <= s) {
        s = Math.max(0, e - 1);
        if (e <= s) e = Math.min(years.length - 1, s + 1);
        startSelect.value = String(s);
        endSelect.value = String(e);
      }
      state.startIdx = s;
      state.endIdx = e;
      rootEl.querySelectorAll('[data-pp-range]').forEach(function (b) { b.classList.remove('is-active'); });
      state.focusHoverIdx = null;
      state.compareHoverIdx = null;
      renderFocus();
      renderCompare();
      renderTable();
    });

    tableYearSelect.addEventListener('change', function () {
      state.tableYear = tableYearSelect.value;
      renderTable();
    });

    searchInput.addEventListener('input', function () {
      state.query = searchInput.value;
      renderTable();
    });

    tbodyEl.addEventListener('change', function (e) {
      var cb = e.target.closest('[data-pp-compare]');
      if (!cb) return;
      var prov = cb.getAttribute('data-pp-compare');
      if (cb.checked) {
        if (state.compareList.indexOf(prov) === -1) {
          if (state.compareList.length >= MAX_COMPARE) state.compareList.shift();
          state.compareList.push(prov);
        }
      } else {
        state.compareList = state.compareList.filter(function (x) { return x !== prov; });
      }
      state.compareHoverIdx = null;
      renderCompare();
      renderTable();
    });

    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var focusItem = provMap.get(state.focus) || national;
        var stats = computeProvinceRangeStats(focusItem, years, state.startIdx, state.endIdx);
        var text = formatProvinceBriefText(data, focusItem, stats);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            if (copyLabel) copyLabel.textContent = '已复制速报';
            setTimeout(function () { if (copyLabel) copyLabel.textContent = '复制速报'; }, 1800);
          }).catch(function () {});
        }
      });
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
      var hub = document.querySelector('[data-province-population-hub]');
      if (hub) initProvincePopulationHub(hub);
    });
  }

  return {
    computeProvinceRangeStats: computeProvinceRangeStats,
    filterAndSortProvinces: filterAndSortProvinces,
    formatProvinceBriefText: formatProvinceBriefText,
    buildBirthsComboSvg: buildBirthsComboSvg,
    buildPopulationComboSvg: buildPopulationComboSvg,
    buildMultiLineSvg: buildMultiLineSvg,
    buildSparklineSvg: buildSparklineSvg,
    initProvincePopulationHub: initProvincePopulationHub
  };
});
