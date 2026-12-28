(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.JackCityPopulation = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var WATCHLIST_KEY = 'sohod.housing.watchlist.v1';
  var MAX_COMPARE = 5;
  var LINE_PALETTE = ['#2463EB', '#DC2626', '#059669', '#D97706', '#7C3AED'];
  // 36 城中在 70 城房价列表内的城市（东莞、佛山、苏州不在 70 城名单中）
  var NON_70_CITIES = new Set(['苏州', '东莞', '佛山']);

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

  function formatSignedWan(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
    var n = Number(val);
    return (n > 0 ? '+' : '') + n.toFixed(1) + ' 万';
  }

  function formatSignedPct(val, decimals) {
    if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
    var n = Number(val);
    return (n > 0 ? '+' : '') + n.toFixed(decimals == null ? 2 : decimals) + '%';
  }

  function trendClass(val) {
    if (val === null || val === undefined || !Number.isFinite(Number(val)) || Number(val) === 0) return 'is-flat';
    return Number(val) > 0 ? 'is-up' : 'is-down';
  }

  function computeRangeStats(cityObj, years, startIdx, endIdx) {
    var pop = cityObj.population || [];
    if (startIdx >= endIdx || pop.length <= endIdx) {
      return { years: [], pop: [], deltas: [], range_delta: null, range_pct: null };
    }
    var subYears = [];
    var subPop = [];
    var subDeltas = [];
    for (var i = startIdx; i <= endIdx; i += 1) {
      if (!Number.isFinite(pop[i])) continue;
      subYears.push(years[i]);
      subPop.push(pop[i]);
      var prev = i > 0 && Number.isFinite(pop[i - 1]) ? pop[i - 1] : null;
      subDeltas.push(prev !== null ? round(pop[i] - prev, 2) : null);
    }
    if (subPop.length < 2) {
      return { years: subYears, pop: subPop, deltas: subDeltas, range_delta: null, range_pct: null };
    }
    var rangeDelta = round(subPop[subPop.length - 1] - subPop[0], 2);
    var rangePct = subPop[0] > 0 ? round((rangeDelta / subPop[0]) * 100, 2) : null;
    return {
      years: subYears,
      pop: subPop,
      deltas: subDeltas,
      range_delta: rangeDelta,
      range_pct: rangePct
    };
  }

  function loadWatchlist() {
    try {
      var raw = window.localStorage.getItem(WATCHLIST_KEY);
      if (!raw) return ['北京', '上海', '深圳', '杭州'];
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : [];
    } catch (err) {
      return ['北京', '上海', '深圳', '杭州'];
    }
  }

  function saveWatchlist(list) {
    try { window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(list)); } catch (err) { /* ignore */ }
  }

  function filterAndSortCities(cities, opts) {
    var filter = opts.filter || 'all';
    var query = String(opts.query || '').trim().toLowerCase();
    var sortKey = opts.sortKey || 'view_delta';
    var sortDir = opts.sortDir === 'asc' ? 1 : -1;
    var watchSet = new Set(opts.watchlist || []);
    var years = opts.years || [];
    var startIdx = opts.startIdx != null ? opts.startIdx : 0;
    var endIdx = opts.endIdx != null ? opts.endIdx : Math.max(0, years.length - 1);
    var tableYear = opts.tableYear || 'latest';
    var yearIdx = tableYear === 'latest' ? -1 : years.indexOf(Number(tableYear));

    var list = (Array.isArray(cities) ? cities : []).filter(function (c) {
      if (filter === 'watchlist') {
        if (!watchSet.has(c.city)) return false;
      } else if (filter === 'tier1') {
        if (c.tier !== 'tier1') return false;
      } else if (filter !== 'all') {
        if (c.region !== filter) return false;
      }
      if (query && c.city.toLowerCase().indexOf(query) === -1 && c.region.toLowerCase().indexOf(query) === -1) {
        return false;
      }
      return true;
    }).map(function (c) {
      var stats = computeRangeStats(c, years, startIdx, endIdx);
      var viewYear = yearIdx >= 0 ? years[yearIdx] : (c.latest_year || years[years.length - 1]);
      var viewPop = yearIdx >= 0 ? (c.population ? c.population[yearIdx] : null) : c.latest_pop;
      var viewDelta = yearIdx >= 0 ? (c.annual_deltas ? c.annual_deltas[yearIdx] : null) : c.delta_1y;
      return {
        item: c,
        stats: stats,
        viewYear: viewYear,
        viewPop: viewPop,
        viewDelta: viewDelta
      };
    });

    list.sort(function (a, b) {
      function pick(rec) {
        if (sortKey === 'view_pop' || sortKey === 'latest_pop') return toMetric(rec.viewPop);
        if (sortKey === 'view_delta' || sortKey === 'delta_1y') return toMetric(rec.viewDelta);
        if (sortKey === 'range_delta') return toMetric(rec.stats.range_delta);
        return toMetric(rec.item[sortKey]);
      }
      var va = pick(a);
      var vb = pick(b);
      var aOk = Number.isFinite(va);
      var bOk = Number.isFinite(vb);
      if (aOk && !bOk) return -1;
      if (!aOk && bOk) return 1;
      if (aOk && bOk && va !== vb) return (va - vb) * sortDir;
      return a.item.city.localeCompare(b.item.city, 'zh-CN');
    });

    return list;
  }

  function formatPopulationBriefText(data, focusCity, focusStats) {
    var sum = (data && data.summary) || {};
    var lines = [
      '# 重点城市人口速报（' + (data && data.as_of || '—') + ' · 36 城）',
      '',
      '- 增长格局：正增长 ' + (sum.growing_count || 0) + ' 城 / 持平 ' + (sum.flat_count || 0) + ' 城 / 缩量 ' + (sum.shrinking_count || 0) + ' 城'
    ];
    if (Array.isArray(sum.top_gainers) && sum.top_gainers.length) {
      lines.push('- 年度增量 Top 3：' + sum.top_gainers.map(function (c) { return c.city + ' ' + formatSignedWan(c.delta_1y); }).join(' · '));
    }
    if (Array.isArray(sum.top_migration) && sum.top_migration.length) {
      lines.push('- 外来净流入 Top 3：' + sum.top_migration.map(function (c) { return c.city + ' ' + formatSignedWan(c.net_migration); }).join(' · '));
    }
    if (focusCity && focusStats && focusStats.years && focusStats.years.length >= 2) {
      lines.push('- 关注城市【' + focusCity + '】（' + focusStats.years[0] + '–' + focusStats.years[focusStats.years.length - 1] + '）：区间净增 ' + formatSignedWan(focusStats.range_delta) + '（' + formatSignedPct(focusStats.range_pct, 1) + '）');
    }
    return lines.join('\n');
  }

  function buildComboSvg(years, popArr, deltaArr, activeIdx) {
    var w = 960;
    var h = 290;
    var pad = { top: 20, right: 50, bottom: 32, left: 56 };
    var innerW = w - pad.left - pad.right;
    var innerH = h - pad.top - pad.bottom;

    if (!years || years.length < 2) return '<div class="hs-table-empty">请选择至少两年的区间。</div>';

    var pMin = Math.min.apply(null, popArr);
    var pMax = Math.max.apply(null, popArr);
    var pPad = Math.max(15, (pMax - pMin) * 0.18);
    var yMin = Math.floor(pMin - pPad);
    var yMax = Math.ceil(pMax + pPad);
    var ySpan = Math.max(1, yMax - yMin);

    var validDeltas = deltaArr.filter(function (v) { return Number.isFinite(v); });
    var maxAbsDelta = Math.max(5, Math.max.apply(null, validDeltas.map(Math.abs)));

    function xAt(i) { return pad.left + (i / (years.length - 1)) * innerW; }
    function yPop(v) { return pad.top + innerH - ((v - yMin) / ySpan) * innerH; }

    // 底部 36% 高度用于显示年度增量正负柱图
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

    var pts = popArr.map(function (v, i) { return xAt(i).toFixed(1) + ',' + yPop(v).toFixed(1); }).join(' ');
    var lineHtml = '<polyline fill="none" stroke="#2463EB" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" points="' + pts + '"/>';

    var dotsHtml = popArr.map(function (v, i) {
      var r = activeIdx === i ? 5 : 3;
      return '<circle cx="' + xAt(i).toFixed(1) + '" cy="' + yPop(v).toFixed(1) + '" r="' + r + '" fill="#2463EB" stroke="var(--surface)" stroke-width="1.8"/>';
    }).join('');

    var xLabelsHtml = years.map(function (yr, i) {
      return '<text x="' + xAt(i).toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" fill="var(--muted)" font-size="11" font-family="var(--mono)">' + yr + '</text>';
    }).join('');

    var hoverLine = activeIdx != null && activeIdx >= 0 && activeIdx < years.length
      ? '<line x1="' + xAt(activeIdx).toFixed(1) + '" y1="' + pad.top + '" x2="' + xAt(activeIdx).toFixed(1) + '" y2="' + (h - pad.bottom) + '" stroke="var(--border-strong)" stroke-width="1.2" stroke-dasharray="3 3"/>'
      : '';

    return '<svg viewBox="0 0 ' + w + ' ' + h + '" data-cp-svg role="img" aria-label="单城常住人口与年增量趋势图">' +
      gridHtml + barsHtml + hoverLine + lineHtml + dotsHtml + xLabelsHtml +
      '<rect x="' + pad.left + '" y="' + pad.top + '" width="' + innerW + '" height="' + innerH + '" fill="transparent" data-cp-hitbox/>' +
      '</svg>';
  }

  function buildMultiLineSvg(years, seriesList, activeIdx) {
    var w = 960;
    var h = 260;
    var pad = { top: 18, right: 20, bottom: 30, left: 48 };
    var innerW = w - pad.left - pad.right;
    var innerH = h - pad.top - pad.bottom;

    var allVals = [];
    seriesList.forEach(function (s) { s.values.forEach(function (v) { if (Number.isFinite(v)) allVals.push(v); }); });
    if (allVals.length === 0 || years.length < 2) return '';

    var minVal = Math.min(100, Math.min.apply(null, allVals));
    var maxVal = Math.max(100, Math.max.apply(null, allVals));
    var padR = Math.max(2, (maxVal - minVal) * 0.12);
    var yMin = Math.floor(minVal - padR);
    var yMax = Math.ceil(maxVal + padR);
    var ySpan = Math.max(1, yMax - yMin);

    function xAt(i) { return pad.left + (i / (years.length - 1)) * innerW; }
    function yAt(v) { return pad.top + innerH - ((v - yMin) / ySpan) * innerH; }

    var gridHtml = '';
    for (var t = 0; t <= 4; t += 1) {
      var val = yMin + (ySpan * t) / 4;
      var y = yAt(val);
      gridHtml += '<line x1="' + pad.left + '" y1="' + y.toFixed(1) + '" x2="' + (w - pad.right) + '" y2="' + y.toFixed(1) + '" stroke="var(--border)" stroke-width="1"/>';
      gridHtml += '<text x="' + (pad.left - 8) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" fill="var(--muted)" font-size="11" font-family="var(--mono)">' + val.toFixed(0) + '</text>';
    }
    var y100 = yAt(100);
    gridHtml += '<line x1="' + pad.left + '" y1="' + y100.toFixed(1) + '" x2="' + (w - pad.right) + '" y2="' + y100.toFixed(1) + '" stroke="var(--border-strong)" stroke-width="1" stroke-dasharray="4 4"/>';

    var xLabels = years.map(function (yr, i) {
      return '<text x="' + xAt(i).toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" fill="var(--muted)" font-size="11" font-family="var(--mono)">' + yr + '</text>';
    }).join('');

    var paths = seriesList.map(function (s) {
      var pts = [];
      s.values.forEach(function (v, i) { if (Number.isFinite(v)) pts.push(xAt(i).toFixed(1) + ',' + yAt(v).toFixed(1)); });
      return '<polyline fill="none" stroke="' + s.color + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="' + pts.join(' ') + '"/>';
    }).join('');

    var hoverHtml = '';
    if (activeIdx != null && activeIdx >= 0 && activeIdx < years.length) {
      var hx = xAt(activeIdx);
      hoverHtml += '<line x1="' + hx.toFixed(1) + '" y1="' + pad.top + '" x2="' + hx.toFixed(1) + '" y2="' + (h - pad.bottom) + '" stroke="var(--border-strong)" stroke-width="1.2" stroke-dasharray="3 3"/>';
      seriesList.forEach(function (s) {
        if (Number.isFinite(s.values[activeIdx])) {
          hoverHtml += '<circle cx="' + hx.toFixed(1) + '" cy="' + yAt(s.values[activeIdx]).toFixed(1) + '" r="4" fill="' + s.color + '" stroke="var(--surface)" stroke-width="2"/>';
        }
      });
    }

    return '<svg viewBox="0 0 ' + w + ' ' + h + '" data-cp-svg role="img" aria-label="多城人口相对增速对比图">' +
      gridHtml + xLabels + paths + hoverHtml +
      '<rect x="' + pad.left + '" y="' + pad.top + '" width="' + innerW + '" height="' + innerH + '" fill="transparent" data-cp-hitbox/>' +
      '</svg>';
  }

  function buildSparkline(values) {
    if (!Array.isArray(values) || values.length < 2) return '';
    var min = Math.min.apply(null, values);
    var max = Math.max.apply(null, values);
    var span = max - min || 1;
    var pts = values.map(function (v, i) {
      var x = 2 + (i / (values.length - 1)) * 74;
      var y = 19 - ((v - min) / span) * 16;
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    var cls = values[values.length - 1] >= values[0] ? 'is-up' : 'is-down';
    return '<svg class="hs-spark ' + cls + '" viewBox="0 0 78 22" aria-hidden="true"><polyline fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" points="' + pts + '"/></svg>';
  }

  function initCityPopulation() {
    var rootEl = document.querySelector('[data-population-hub]');
    var dataEl = document.getElementById('city-population-data');
    if (!rootEl || !dataEl) return;

    var data;
    try { data = JSON.parse(dataEl.textContent || '{}'); } catch (err) { return; }

    var years = data.years || [];
    if (years.length < 2) return;

    var cityMap = {};
    (data.cities || []).forEach(function (c) { cityMap[c.city] = c; });

    var initialCity = '深圳';
    try {
      var qCity = new URLSearchParams(window.location.search).get('city');
      if (qCity && cityMap[qCity]) initialCity = qCity;
    } catch (err) { /* ignore */ }

    var state = {
      focusCity: initialCity,
      startIdx: 0,
      endIdx: years.length - 1,
      tableYear: 'latest',
      compareCities: [],
      filter: 'all',
      query: '',
      sortKey: 'view_delta',
      sortDir: 'desc',
      watchlist: loadWatchlist(),
      focusHoverIdx: null,
      compareHoverIdx: null
    };

    var focusCardEl = rootEl.querySelector('.hs-focus-card');
    var startSel = rootEl.querySelector('[data-cp-start-year]');
    var endSel = rootEl.querySelector('[data-cp-end-year]');
    var tableYearSel = rootEl.querySelector('[data-cp-table-year]');
    var thPopEl = rootEl.querySelector('[data-cp-th-pop]');
    var thDeltaEl = rootEl.querySelector('[data-cp-th-delta]');
    var thRangeEl = rootEl.querySelector('[data-cp-th-range]');
    var focusSel = rootEl.querySelector('[data-cp-focus-select]');
    var focusStar = rootEl.querySelector('[data-cp-focus-star]');
    var housingLink = rootEl.querySelector('[data-cp-housing-link]');
    var sourceLink = rootEl.querySelector('[data-cp-source-link]');
    var quickEl = rootEl.querySelector('[data-cp-quick-cities]');
    var migBarEl = rootEl.querySelector('[data-cp-mig-bar]');
    var kpisEl = rootEl.querySelector('[data-cp-focus-kpis]');
    var focusReadout = rootEl.querySelector('[data-cp-focus-readout]');
    var focusChart = rootEl.querySelector('[data-cp-focus-chart]');
    var overviewEl = rootEl.querySelector('[data-cp-overview]');
    var compareSec = rootEl.querySelector('[data-cp-compare-section]');
    var compareLegend = rootEl.querySelector('[data-cp-compare-legend]');
    var compareReadout = rootEl.querySelector('[data-cp-compare-readout]');
    var compareChart = rootEl.querySelector('[data-cp-compare-chart]');
    var tbodyEl = rootEl.querySelector('[data-cp-tbody]');
    var emptyEl = rootEl.querySelector('[data-cp-empty]');
    var searchInput = rootEl.querySelector('[data-cp-search]');
    var copyBtn = rootEl.querySelector('[data-cp-copy-brief]');
    var copyLabel = rootEl.querySelector('[data-cp-copy-label]');

    if (startSel && endSel) {
      var yrOpts = years.map(function (y, i) { return '<option value="' + i + '">' + y + '年</option>'; }).join('');
      startSel.innerHTML = yrOpts;
      endSel.innerHTML = yrOpts;
    }

    if (tableYearSel) {
      tableYearSel.innerHTML = '<option value="latest">最新年份</option>' +
        years.slice().reverse().map(function (y) {
          return '<option value="' + y + '">' + y + '年</option>';
        }).join('');
    }

    if (tableYearSel) {
      tableYearSel.addEventListener('change', function () {
        state.tableYear = tableYearSel.value;
        renderTable();
      });
    }

    if (focusSel) {
      focusSel.innerHTML = (data.cities || []).map(function (c) {
        return '<option value="' + escapeHtml(c.city) + '">' + escapeHtml(c.city) + '（' + escapeHtml(c.region) + '）</option>';
      }).join('');
    }

    function updateUrlCity() {
      try {
        var url = new URL(window.location.href);
        url.searchParams.set('city', state.focusCity);
        window.history.replaceState({}, '', url.toString());
      } catch (err) { /* ignore */ }
    }

    function focusCityAndScroll(cityName, shouldScroll) {
      if (!cityName || !cityMap[cityName]) return;
      state.focusCity = cityName;
      state.focusHoverIdx = null;
      updateUrlCity();
      renderFocus();
      renderTable();
      if (shouldScroll && focusCardEl) {
        var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        focusCardEl.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
        focusCardEl.classList.remove('is-flash');
        void focusCardEl.offsetWidth;
        focusCardEl.classList.add('is-flash');
      }
    }

    function renderFocus() {
      var c = cityMap[state.focusCity] || (data.cities && data.cities[0]);
      if (!c) return;
      state.focusCity = c.city;

      if (focusSel) focusSel.value = c.city;
      if (focusStar) {
        var isStar = state.watchlist.indexOf(c.city) >= 0;
        focusStar.classList.toggle('is-starred', isStar);
        focusStar.textContent = isStar ? '★' : '☆';
      }
      if (housingLink) {
        var in70 = !NON_70_CITIES.has(c.city);
        housingLink.hidden = !in70;
        if (in70) housingLink.href = '/housing/?city=' + encodeURIComponent(c.city);
      }
      if (sourceLink) {
        var safeHref = safeUrl(c.source_url);
        sourceLink.hidden = !safeHref;
        if (safeHref) {
          sourceLink.href = safeHref;
          sourceLink.title = c.source_title || '查看官方统计公报原文';
        }
      }

      if (quickEl) {
        var quick = [];
        state.watchlist.concat(['深圳', '广州', '杭州', '成都', '合肥', '北京']).forEach(function (name) {
          if (cityMap[name] && quick.indexOf(name) === -1 && quick.length < 6) quick.push(name);
        });
        quickEl.innerHTML = quick.map(function (name) {
          return '<button type="button" class="' + (name === c.city ? 'is-active' : '') + '" data-cp-pick-city="' + escapeHtml(name) + '">' + escapeHtml(name) + '</button>';
        }).join('');
      }

      var stats = computeRangeStats(c, years, state.startIdx, state.endIdx);
      var cityLatestYear = c.latest_year || data.as_of;
      if (migBarEl) {
        migBarEl.innerHTML =
          '<span><strong>' + escapeHtml(c.city) + '</strong> ' + escapeHtml(cityLatestYear) + ' 年人口增量拆解（总增量 = 自然增减 + 外来净流入）：</span>' +
          '<div class="cp-mig-pills">' +
            '<span class="cp-mig-pill">总增量 <b class="' + trendClass(c.delta_1y) + '">' + formatSignedWan(c.delta_1y) + '</b></span>' +
            '<span class="cp-mig-pill">自然增减 <b class="' + trendClass(c.natural_growth) + '">' + formatSignedWan(c.natural_growth) + '</b></span>' +
            '<span class="cp-mig-pill">外来净流入 <b class="' + trendClass(c.net_migration) + '">' + formatSignedWan(c.net_migration) + '</b></span>' +
          '</div>';
      }

      if (kpisEl) {
        var popStr = Number.isFinite(c.latest_pop) ? c.latest_pop.toFixed(1) + ' 万' : '—';
        kpisEl.innerHTML =
          '<div class="hs-kpi"><span>最新常住人口（' + escapeHtml(cityLatestYear) + '）</span><strong>' + popStr + '</strong><small>' + escapeHtml(c.region) + ' · ' + escapeHtml(c.tier_label) + '</small></div>' +
          '<div class="hs-kpi"><span>最新年增量（' + escapeHtml(cityLatestYear) + '）</span><strong class="' + trendClass(c.delta_1y) + '">' + formatSignedWan(c.delta_1y) + '</strong><small>年增速 ' + formatSignedPct(c.pct_1y, 2) + '</small></div>' +
          '<div class="hs-kpi"><span>区间累计净增（' + (stats.years[0] || years[state.startIdx]) + '–' + (stats.years[stats.years.length - 1] || years[state.endIdx]) + '）</span><strong class="' + trendClass(stats.range_delta) + '">' + formatSignedWan(stats.range_delta) + '</strong><small>区间增幅 ' + formatSignedPct(stats.range_pct, 1) + '</small></div>' +
          '<div class="hs-kpi"><span>外来净流入 / 城镇化率</span><strong class="' + trendClass(c.net_migration) + '">' + formatSignedWan(c.net_migration) + '</strong><small>城镇化率 ' + (c.urbanization_rate != null ? c.urbanization_rate.toFixed(1) + '%' : '—') + '</small></div>';
      }

      if (focusChart) {
        focusChart.innerHTML = buildComboSvg(stats.years, stats.pop, stats.deltas, state.focusHoverIdx);
      }

      if (focusReadout) {
        if (state.focusHoverIdx != null && stats.years[state.focusHoverIdx] && Number.isFinite(stats.pop[state.focusHoverIdx])) {
          focusReadout.innerHTML =
            '<strong>' + stats.years[state.focusHoverIdx] + '年</strong>' +
            '<span>常住人口 ' + stats.pop[state.focusHoverIdx].toFixed(1) + ' 万人</span>' +
            '<span>当年增量 ' + formatSignedWan(stats.deltas[state.focusHoverIdx]) + '</span>';
        } else if (stats.years.length >= 2) {
          focusReadout.textContent = '滑动图表查看 ' + stats.years[0] + '–' + stats.years[stats.years.length - 1] + ' 各年份常住人口与增量';
        } else {
          focusReadout.textContent = '当前所选年份区间暂无足够数据';
        }
      }
    }

    function renderOverview() {
      if (!overviewEl) return;
      var sum = data.summary || {};
      var total = sum.total_cities || 36;
      var gPct = (((sum.growing_count || 0) / total) * 100).toFixed(1);
      var fPct = (((sum.flat_count || 0) / total) * 100).toFixed(1);
      var sPct = (((sum.shrinking_count || 0) / total) * 100).toFixed(1);

      var gainerItems = (sum.top_gainers || []).map(function (c) {
        return '<div class="cp-rank-item" data-cp-pick-city="' + escapeHtml(c.city) + '"><strong>' + escapeHtml(c.city) + '</strong><span class="is-up">' + formatSignedWan(c.delta_1y) + '</span></div>';
      }).join('');

      var migItems = (sum.top_migration || []).map(function (c) {
        return '<div class="cp-rank-item" data-cp-pick-city="' + escapeHtml(c.city) + '"><strong>' + escapeHtml(c.city) + '</strong><span class="is-up">' + formatSignedWan(c.net_migration) + '</span></div>';
      }).join('');

      var shrinkItems = (sum.top_shrinking || []).map(function (c) {
        return '<div class="cp-rank-item" data-cp-pick-city="' + escapeHtml(c.city) + '"><strong>' + escapeHtml(c.city) + '</strong><span class="' + trendClass(c.delta_1y) + '">' + formatSignedWan(c.delta_1y) + '</span></div>';
      }).join('');

      overviewEl.innerHTML =
        '<article class="cp-rank-card"><h3>年度增量 Top 3</h3><div class="cp-rank-list">' + gainerItems + '</div>' +
          '<div class="hs-meter-group"><div class="hs-meter-head"><strong>36 城增减分布</strong><span class="hs-meter-counts"><span class="is-up">增 ' + (sum.growing_count || 0) + '</span><span class="is-flat">平 ' + (sum.flat_count || 0) + '</span><span class="is-down">减 ' + (sum.shrinking_count || 0) + '</span></span></div>' +
          '<div class="hs-meter-bar"><span class="is-up" style="width:' + gPct + '%"></span><span class="is-flat" style="width:' + fPct + '%"></span><span class="is-down" style="width:' + sPct + '%"></span></div></div></article>' +
        '<article class="cp-rank-card"><h3>外来净流入 Top 3（抢人榜）</h3><div class="cp-rank-list">' + migItems + '</div></article>' +
        '<article class="cp-rank-card"><h3>人口缩量 / 减量提醒</h3><div class="cp-rank-list">' + shrinkItems + '</div></article>';
    }

    function renderCompare() {
      if (!compareSec) return;
      var active = state.compareCities.filter(function (c) { return Boolean(cityMap[c]); });
      compareSec.hidden = active.length === 0;
      if (active.length === 0) return;

      var subYears = years.slice(state.startIdx, state.endIdx + 1);
      var series = active.map(function (name, idx) {
        var c = cityMap[name];
        var subPop = c.population.slice(state.startIdx, state.endIdx + 1);
        var firstValid = subPop.find(Number.isFinite);
        var base0 = firstValid || 1;
        var norm = subPop.map(function (v) { return Number.isFinite(v) ? round((v / base0) * 100, 2) : null; });
        var lastValid = norm.filter(Number.isFinite);
        var lastVal = lastValid.length ? lastValid[lastValid.length - 1] : 100;
        return { id: name, name: name, color: LINE_PALETTE[idx % LINE_PALETTE.length], values: norm, pct: round(lastVal - 100, 1) };
      });

      if (compareLegend) {
        compareLegend.innerHTML = series.map(function (s) {
          return '<span class="hs-legend-pill"><i style="background:' + s.color + '"></i><strong>' + escapeHtml(s.name) + '</strong><em>' + formatSignedPct(s.pct, 1) + '</em><button type="button" data-cp-remove-compare="' + escapeHtml(s.id) + '" aria-label="移除 ' + escapeHtml(s.name) + '">×</button></span>';
        }).join('');
      }
      if (compareChart) compareChart.innerHTML = buildMultiLineSvg(subYears, series, state.compareHoverIdx);
      if (compareReadout) {
        if (state.compareHoverIdx != null && subYears[state.compareHoverIdx]) {
          compareReadout.innerHTML = '<strong>' + subYears[state.compareHoverIdx] + '年</strong>' + series.map(function (s) {
            var v = s.values[state.compareHoverIdx];
            return '<span>' + escapeHtml(s.name) + ' ' + (Number.isFinite(v) ? v.toFixed(1) : '—') + '</span>';
          }).join('');
        } else {
          compareReadout.textContent = '滑动曲线查看多城同年度相对增速（' + subYears[0] + ' = 100）';
        }
      }
    }

    function renderTable() {
      var isSingleYear = state.tableYear !== 'latest';
      if (thPopEl) thPopEl.textContent = isSingleYear ? (state.tableYear + ' 人口(万)') : '常住人口(万)';
      if (thDeltaEl) thDeltaEl.textContent = isSingleYear ? (state.tableYear + ' 增量') : '最新年增量';
      if (thRangeEl) thRangeEl.textContent = years[state.startIdx] + '–' + years[state.endIdx] + ' 净增';

      var rows = filterAndSortCities(data.cities, {
        filter: state.filter,
        query: state.query,
        sortKey: state.sortKey,
        sortDir: state.sortDir,
        watchlist: state.watchlist,
        years: years,
        startIdx: state.startIdx,
        endIdx: state.endIdx,
        tableYear: state.tableYear
      });

      var watchSet = new Set(state.watchlist);
      var cmpSet = new Set(state.compareCities);
      if (emptyEl) emptyEl.hidden = rows.length > 0;
      if (!tbodyEl) return;

      tbodyEl.innerHTML = rows.map(function (rec) {
        var c = rec.item;
        var st = rec.stats;
        var isStar = watchSet.has(c.city);
        var isCmp = cmpSet.has(c.city);
        var isFocus = c.city === state.focusCity;
        return '<tr class="' + (isFocus ? 'is-focused' : '') + '" data-cp-row-city="' + escapeHtml(c.city) + '">' +
          '<td class="hs-col-act"><button type="button" class="hs-compare-btn' + (isCmp ? ' is-active' : '') + '" data-cp-toggle-compare="' + escapeHtml(c.city) + '">' + (isCmp ? '✓' : '') + '</button></td>' +
          '<td class="hs-col-star"><button type="button" class="hs-star-btn' + (isStar ? ' is-starred' : '') + '" data-cp-toggle-star="' + escapeHtml(c.city) + '">' + (isStar ? '★' : '☆') + '</button></td>' +
          '<td class="hs-col-city"><button type="button" class="hs-city-btn" data-cp-pick-city="' + escapeHtml(c.city) + '"><strong>' + escapeHtml(c.city) + '</strong><span class="hs-tier-badge hs-tier-badge--' + escapeHtml(c.tier) + '">' + escapeHtml(c.region) + '</span></button></td>' +
          '<td class="hs-col-num">' + escapeHtml(rec.viewYear) + '</td>' +
          '<td class="hs-col-num">' + (Number.isFinite(rec.viewPop) ? rec.viewPop.toFixed(1) : '—') + '</td>' +
          '<td class="hs-col-num ' + trendClass(rec.viewDelta) + '">' + formatSignedWan(rec.viewDelta) + '</td>' +
          '<td class="hs-col-num ' + trendClass(c.net_migration) + '">' + formatSignedWan(c.net_migration) + '</td>' +
          '<td class="hs-col-num ' + trendClass(st.range_delta) + '">' + formatSignedWan(st.range_delta) + '</td>' +
          '<td class="hs-col-num">' + (c.urbanization_rate != null ? c.urbanization_rate.toFixed(1) + '%' : '—') + '</td>' +
          '<td class="hs-col-spark">' + buildSparkline(st.pop) + '</td>' +
        '</tr>';
      }).join('');
    }

    function renderAll() {
      if (startSel) startSel.value = String(state.startIdx);
      if (endSel) endSel.value = String(state.endIdx);
      renderFocus();
      renderOverview();
      renderCompare();
      renderTable();
    }

    if (startSel) {
      startSel.addEventListener('change', function () {
        var next = Number(startSel.value);
        if (next >= state.endIdx) next = Math.max(0, state.endIdx - 1);
        state.startIdx = next;
        state.focusHoverIdx = null;
        state.compareHoverIdx = null;
        rootEl.querySelectorAll('[data-cp-range]').forEach(function (b) { b.classList.remove('is-active'); });
        renderAll();
      });
    }

    if (endSel) {
      endSel.addEventListener('change', function () {
        var next = Number(endSel.value);
        if (next <= state.startIdx) next = Math.min(years.length - 1, state.startIdx + 1);
        state.endIdx = next;
        state.focusHoverIdx = null;
        state.compareHoverIdx = null;
        rootEl.querySelectorAll('[data-cp-range]').forEach(function (b) { b.classList.remove('is-active'); });
        renderAll();
      });
    }

    if (focusSel) {
      focusSel.addEventListener('change', function () {
        state.focusCity = focusSel.value;
        state.focusHoverIdx = null;
        updateUrlCity();
        renderFocus();
        renderTable();
      });
    }

    rootEl.addEventListener('click', function (event) {
      var rBtn = event.target.closest('[data-cp-range]');
      if (rBtn) {
        var raw = rBtn.getAttribute('data-cp-range');
        state.endIdx = years.length - 1;
        state.startIdx = raw === 'all' ? 0 : Math.max(0, years.length - Number(raw) - 1);
        state.focusHoverIdx = null;
        state.compareHoverIdx = null;
        rootEl.querySelectorAll('[data-cp-range]').forEach(function (b) { b.classList.toggle('is-active', b === rBtn); });
        renderAll();
        return;
      }

      var pickBtn = event.target.closest('[data-cp-pick-city]');
      if (pickBtn) {
        var inQuick = Boolean(pickBtn.closest('[data-cp-quick-cities]'));
        focusCityAndScroll(pickBtn.getAttribute('data-cp-pick-city'), !inQuick);
        return;
      }

      var rowEl = event.target.closest('tr[data-cp-row-city]');
      if (rowEl && !event.target.closest('button')) {
        focusCityAndScroll(rowEl.getAttribute('data-cp-row-city'), true);
        return;
      }

      if (event.target.closest('[data-cp-focus-star]')) {
        var idx = state.watchlist.indexOf(state.focusCity);
        if (idx >= 0) state.watchlist.splice(idx, 1);
        else state.watchlist.push(state.focusCity);
        saveWatchlist(state.watchlist);
        renderFocus();
        renderTable();
        return;
      }

      var fBtn = event.target.closest('[data-cp-filter]');
      if (fBtn) {
        state.filter = fBtn.getAttribute('data-cp-filter');
        rootEl.querySelectorAll('[data-cp-filter]').forEach(function (b) { b.classList.toggle('is-active', b === fBtn); });
        renderTable();
        return;
      }

      var sBtn = event.target.closest('[data-cp-sort]');
      if (sBtn) {
        var key = sBtn.getAttribute('data-cp-sort');
        if (state.sortKey === key) state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
        else { state.sortKey = key; state.sortDir = 'desc'; }
        rootEl.querySelectorAll('[data-cp-sort]').forEach(function (b) {
          var isCur = b === sBtn;
          b.classList.toggle('is-active', isCur);
          var arrow = b.querySelector('span');
          if (arrow) arrow.textContent = isCur ? (state.sortDir === 'desc' ? '↓' : '↑') : '↕';
        });
        renderTable();
        return;
      }

      var starBtn = event.target.closest('[data-cp-toggle-star]');
      if (starBtn) {
        var city = starBtn.getAttribute('data-cp-toggle-star');
        var si = state.watchlist.indexOf(city);
        if (si >= 0) state.watchlist.splice(si, 1);
        else state.watchlist.push(city);
        saveWatchlist(state.watchlist);
        renderFocus();
        renderTable();
        return;
      }

      var cmpBtn = event.target.closest('[data-cp-toggle-compare]');
      if (cmpBtn) {
        var cname = cmpBtn.getAttribute('data-cp-toggle-compare');
        var ci = state.compareCities.indexOf(cname);
        if (ci >= 0) state.compareCities.splice(ci, 1);
        else {
          if (state.compareCities.length >= MAX_COMPARE) state.compareCities.shift();
          state.compareCities.push(cname);
        }
        renderCompare();
        renderTable();
        return;
      }

      var rmBtn = event.target.closest('[data-cp-remove-compare]');
      if (rmBtn) {
        var rn = rmBtn.getAttribute('data-cp-remove-compare');
        state.compareCities = state.compareCities.filter(function (c) { return c !== rn; });
        renderCompare();
        renderTable();
        return;
      }

      if (event.target.closest('[data-cp-clear-compare]')) {
        state.compareCities = [];
        renderCompare();
        renderTable();
      }
    });

    if (searchInput) {
      searchInput.addEventListener('input', function () {
        state.query = searchInput.value;
        renderTable();
      });
    }

    function bindPointer(container, onHover) {
      if (!container) return;
      function handle(clientX) {
        var hitbox = container.querySelector('[data-cp-hitbox]');
        if (!hitbox) return;
        var rect = hitbox.getBoundingClientRect();
        if (rect.width <= 0) return;
        var ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        var len = state.endIdx - state.startIdx + 1;
        if (len < 2) return;
        onHover(Math.round(ratio * (len - 1)));
      }
      container.addEventListener('mousemove', function (e) { handle(e.clientX); });
      container.addEventListener('click', function (e) { handle(e.clientX); });
      container.addEventListener('mouseleave', function () { onHover(null); });
    }

    bindPointer(focusChart, function (idx) {
      if (idx !== state.focusHoverIdx) { state.focusHoverIdx = idx; renderFocus(); }
    });
    bindPointer(compareChart, function (idx) {
      if (idx !== state.compareHoverIdx) { state.compareHoverIdx = idx; renderCompare(); }
    });

    if (copyBtn) {
      var timer = null;
      copyBtn.addEventListener('click', function () {
        var c = cityMap[state.focusCity];
        var st = c ? computeRangeStats(c, years, state.startIdx, state.endIdx) : null;
        var text = formatPopulationBriefText(data, state.focusCity, st);
        var done = function () {
          copyBtn.classList.add('is-copied');
          if (copyLabel) copyLabel.textContent = '已复制';
          if (timer) window.clearTimeout(timer);
          timer = window.setTimeout(function () {
            copyBtn.classList.remove('is-copied');
            if (copyLabel) copyLabel.textContent = '复制速报';
          }, 1800);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(done);
        else done();
      });
    }

    renderAll();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initCityPopulation);
    else initCityPopulation();
  }

  return {
    computeRangeStats: computeRangeStats,
    filterAndSortCities: filterAndSortCities,
    formatPopulationBriefText: formatPopulationBriefText,
    buildComboSvg: buildComboSvg,
    buildMultiLineSvg: buildMultiLineSvg,
    initCityPopulation: initCityPopulation
  };
});
