(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.JackHousingRadar = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var WATCHLIST_KEY = 'sohod.housing.watchlist.v1';
  var MAX_COMPARE = 5;
  var LINE_PALETTE = ['#2463EB', '#DC2626', '#059669', '#D97706', '#7C3AED'];
  var POP_CITIES = new Set([
    '北京', '上海', '广州', '深圳', '重庆', '成都', '天津', '苏州', '武汉', '杭州',
    '西安', '郑州', '南京', '长沙', '青岛', '宁波', '东莞', '佛山', '合肥', '济南',
    '福州', '厦门', '无锡', '沈阳', '大连', '昆明', '南宁', '哈尔滨', '长春', '石家庄',
    '太原', '南昌', '贵阳', '海口', '兰州', '乌鲁木齐'
  ]);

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

  function formatSignedPct(val, decimals) {
    if (val === null || val === undefined || val === '') return '—';
    var n = Number(val);
    if (!Number.isFinite(n)) return '—';
    var d = decimals == null ? 1 : decimals;
    return (n > 0 ? '+' : '') + n.toFixed(d) + '%';
  }

  function trendClass(val) {
    if (val === null || val === undefined || val === '') return 'is-flat';
    var n = Number(val);
    if (!Number.isFinite(n) || n === 0) return 'is-flat';
    return n > 0 ? 'is-up' : 'is-down';
  }

  /**
   * 对任意 [startIdx, endIdx] 区间实时链式累乘定基（起点 = 100.0）并计算峰值、谷值与区间涨跌
   */
  function computeRangeSeries(momSeries, months, startIdx, endIdx) {
    if (!Array.isArray(momSeries) || !Array.isArray(months) || startIdx >= endIdx) {
      return { months: [], base: [], mom: [], range_chg: null, peak_val: null, peak_month: null, drawdown_pct: null, trough_val: null, trough_month: null, rebound_pct: null };
    }
    var subMonths = months.slice(startIdx, endIdx + 1);
    var subMom = momSeries.slice(startIdx, endIdx + 1);
    var base = [100.0];
    var cur = 100.0;
    for (var i = 1; i < subMom.length; i += 1) {
      var m = subMom[i];
      if (Number.isFinite(m)) cur = cur * (1 + m / 100);
      base.push(round(cur, 2));
    }

    var peakVal = -Infinity;
    var peakIdx = 0;
    var troughVal = Infinity;
    var troughIdx = 0;
    for (var j = 0; j < base.length; j += 1) {
      if (base[j] >= peakVal) { peakVal = base[j]; peakIdx = j; }
      if (base[j] <= troughVal) { troughVal = base[j]; troughIdx = j; }
    }

    var latest = base[base.length - 1];
    return {
      months: subMonths,
      base: base,
      mom: subMom,
      range_chg: round(latest - 100, 2),
      peak_val: round(peakVal, 2),
      peak_month: subMonths[peakIdx],
      drawdown_pct: peakVal > 0 ? round(((latest - peakVal) / peakVal) * 100, 2) : null,
      trough_val: round(troughVal, 2),
      trough_month: subMonths[troughIdx],
      rebound_pct: troughVal > 0 ? round(((latest - troughVal) / troughVal) * 100, 2) : null
    };
  }

  /**
   * 计算区间内逐年累计涨跌幅
   */
  function computeYearlyBreakdown(momSeries, months, startIdx, endIdx) {
    var byYear = {};
    var order = [];
    for (var i = startIdx; i <= endIdx; i += 1) {
      var mStr = months[i];
      if (!mStr) continue;
      var y = mStr.slice(0, 4);
      if (!byYear[y]) {
        byYear[y] = 1.0;
        order.push(y);
      }
      var pct = momSeries[i];
      if (Number.isFinite(pct)) {
        byYear[y] = byYear[y] * (1 + pct / 100);
      }
    }
    return order.map(function (y) {
      return { year: y, pct: round((byYear[y] - 1) * 100, 1) };
    });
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
    try {
      window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(list));
    } catch (err) {
      /* ignore */
    }
  }

  function toMetric(val) {
    if (val === null || val === undefined || val === '') return NaN;
    return Number(val);
  }

  function filterAndSortCities(cities, opts) {
    var track = opts.track || 'new_home';
    var tierFilter = opts.tierFilter || 'all';
    var query = String(opts.query || '').trim().toLowerCase();
    var sortKey = opts.sortKey || 'mom';
    var sortDir = opts.sortDir === 'asc' ? 1 : -1;
    var watchlistSet = new Set(opts.watchlist || []);
    var months = opts.months || [];
    var startIdx = opts.startIdx != null ? opts.startIdx : 0;
    var endIdx = opts.endIdx != null ? opts.endIdx : Math.max(0, months.length - 1);

    var enriched = (Array.isArray(cities) ? cities : []).filter(function (item) {
      if (tierFilter === 'watchlist') {
        if (!watchlistSet.has(item.city)) return false;
      } else if (tierFilter !== 'all' && item.tier !== tierFilter) {
        return false;
      }
      if (query && item.city.toLowerCase().indexOf(query) === -1 && item.tier_label.toLowerCase().indexOf(query) === -1) {
        return false;
      }
      return true;
    }).map(function (item) {
      var t = item[track] || {};
      var stats = computeRangeSeries(t.mom_series || [], months, startIdx, endIdx);
      return { item: item, trackData: t, stats: stats };
    });

    enriched.sort(function (a, b) {
      function pickVal(rec) {
        if (sortKey === 'mom') return toMetric(rec.trackData.mom);
        if (sortKey === 'yoy') return toMetric(rec.trackData.yoy);
        if (sortKey === 'range_chg') return toMetric(rec.stats.range_chg);
        if (sortKey === 'drawdown_pct') return toMetric(rec.stats.drawdown_pct);
        return NaN;
      }
      var va = pickVal(a);
      var vb = pickVal(b);
      var aOk = Number.isFinite(va);
      var bOk = Number.isFinite(vb);
      if (aOk && !bOk) return -1;
      if (!aOk && bOk) return 1;
      if (aOk && bOk && va !== vb) return (va - vb) * sortDir;
      return a.item.city.localeCompare(b.item.city, 'zh-CN');
    });

    return enriched;
  }

  function formatHousingBriefText(data, track, focusCity, rangeStats) {
    var tKey = track === 'new_home' ? 'new_home' : 'secondhand';
    var trackLabel = tKey === 'new_home' ? '新建商品住宅' : '二手住宅';
    var sum = (data && data.summary && data.summary[tKey]) || {};
    var tiers = sum.tiers || {};
    var lines = [
      '# 70城房价速报（' + (data && data.as_of || '—') + ' · ' + trackLabel + '）',
      '',
      '- 环比分布：上涨 ' + (sum.mom_up || 0) + ' 城 / 持平 ' + (sum.mom_flat || 0) + ' 城 / 下跌 ' + (sum.mom_down || 0) + ' 城（均值 ' + formatSignedPct(sum.avg_mom, 2) + '）',
      '- 同比分布：上涨 ' + (sum.yoy_up || 0) + ' 城 / 持平 ' + (sum.yoy_flat || 0) + ' 城 / 下跌 ' + (sum.yoy_down || 0) + ' 城（均值 ' + formatSignedPct(sum.avg_yoy, 2) + '）'
    ];
    ['tier1', 'tier2', 'tier3'].forEach(function (k) {
      var ti = tiers[k];
      if (!ti) return;
      lines.push('- ' + ti.label + '：环比 ' + formatSignedPct(ti.avg_mom, 2) + ' · 同比 ' + formatSignedPct(ti.avg_yoy, 2));
    });
    if (focusCity && rangeStats && rangeStats.months && rangeStats.months.length >= 2) {
      lines.push('- 关注城市【' + focusCity + '】（' + rangeStats.months[0] + ' ~ ' + rangeStats.months[rangeStats.months.length - 1] + '）：区间累计 ' + formatSignedPct(rangeStats.range_chg, 1) + ' · 距高点 ' + formatSignedPct(rangeStats.drawdown_pct, 1));
    }
    return lines.join('\n');
  }

  function buildMiniSparkline(values) {
    var valid = (Array.isArray(values) ? values : []).filter(function (v) { return Number.isFinite(Number(v)); }).map(Number);
    if (valid.length < 2) return '';
    // 抽样至最多 36 个点保持轻量清晰
    var step = Math.max(1, Math.floor(valid.length / 36));
    var ptsArr = [];
    for (var i = 0; i < valid.length; i += step) ptsArr.push(valid[i]);
    if (ptsArr[ptsArr.length - 1] !== valid[valid.length - 1]) ptsArr.push(valid[valid.length - 1]);

    var min = Math.min.apply(null, ptsArr);
    var max = Math.max.apply(null, ptsArr);
    var span = max - min || 1;
    var w = 78;
    var h = 22;
    var pts = ptsArr.map(function (v, idx) {
      var x = 2 + (idx / (ptsArr.length - 1)) * (w - 4);
      var y = (h - 3) - ((v - min) / span) * (h - 6);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    var cls = ptsArr[ptsArr.length - 1] >= ptsArr[0] ? 'is-up' : 'is-down';
    return '<svg class="hs-spark ' + cls + '" viewBox="0 0 78 22" aria-hidden="true">' +
      '<polyline fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" points="' + pts + '"/>' +
      '</svg>';
  }

  function buildMultiLineSvg(months, seriesList, activeIndex) {
    var w = 960;
    var h = 290;
    var pad = { top: 18, right: 36, bottom: 32, left: 50 };
    var innerW = w - pad.left - pad.right;
    var innerH = h - pad.top - pad.bottom;

    var allVals = [];
    seriesList.forEach(function (s) {
      (s.values || []).forEach(function (v) { if (Number.isFinite(v)) allVals.push(v); });
    });
    if (allVals.length === 0 || months.length < 2) {
      return '<div class="hs-table-empty">请选择有效的起止时间区间查看走势。</div>';
    }

    var minVal = Math.min(100, Math.min.apply(null, allVals));
    var maxVal = Math.max(100, Math.max.apply(null, allVals));
    var padRange = Math.max(2, (maxVal - minVal) * 0.1);
    var yMin = Math.floor(minVal - padRange);
    var yMax = Math.ceil(maxVal + padRange);
    var ySpan = Math.max(1, yMax - yMin);

    function xAt(i) { return pad.left + (i / (months.length - 1)) * innerW; }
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

    var xTickCount = Math.min(7, months.length);
    var xLabelsHtml = '';
    for (var xi = 0; xi < xTickCount; xi += 1) {
      var idx = Math.round((xi / (xTickCount - 1)) * (months.length - 1));
      xLabelsHtml += '<text x="' + xAt(idx).toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" fill="var(--muted)" font-size="11" font-family="var(--mono)">' + escapeHtml(months[idx]) + '</text>';
    }

    var pathsHtml = seriesList.map(function (s) {
      var pts = [];
      s.values.forEach(function (v, idx) {
        if (Number.isFinite(v)) pts.push(xAt(idx).toFixed(1) + ',' + yAt(v).toFixed(1));
      });
      var dash = s.dashed ? ' stroke-dasharray="6 4"' : '';
      return '<polyline fill="none" stroke="' + s.color + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"' + dash + ' points="' + pts.join(' ') + '"/>';
    }).join('');

    var hoverHtml = '';
    if (activeIndex != null && activeIndex >= 0 && activeIndex < months.length) {
      var hx = xAt(activeIndex);
      hoverHtml += '<line x1="' + hx.toFixed(1) + '" y1="' + pad.top + '" x2="' + hx.toFixed(1) + '" y2="' + (h - pad.bottom) + '" stroke="var(--border-strong)" stroke-width="1.2" stroke-dasharray="3 3"/>';
      seriesList.forEach(function (s) {
        var v = s.values[activeIndex];
        if (Number.isFinite(v)) {
          hoverHtml += '<circle cx="' + hx.toFixed(1) + '" cy="' + yAt(v).toFixed(1) + '" r="4.2" fill="' + s.color + '" stroke="var(--surface)" stroke-width="2"/>';
        }
      });
    }

    return '<svg viewBox="0 0 ' + w + ' ' + h + '" data-hs-svg role="img" aria-label="70城房价定基走势图">' +
      gridHtml + xLabelsHtml + pathsHtml + hoverHtml +
      '<rect x="' + pad.left + '" y="' + pad.top + '" width="' + innerW + '" height="' + innerH + '" fill="transparent" data-hs-hitbox/>' +
      '</svg>';
  }

  var CITY_TO_PROVINCE = {
    '北京': '北京', '上海': '上海', '天津': '天津', '重庆': '重庆',
    '广州': '广东', '深圳': '广东', '东莞': '广东', '佛山': '广东',
    '成都': '四川', '武汉': '湖北', '杭州': '浙江', '宁波': '浙江',
    '西安': '陕西', '郑州': '河南', '南京': '江苏', '苏州': '江苏', '无锡': '江苏',
    '长沙': '湖南', '青岛': '山东', '济南': '山东', '合肥': '安徽',
    '福州': '福建', '厦门': '福建', '沈阳': '辽宁', '大连': '辽宁',
    '昆明': '云南', '南宁': '广西', '哈尔滨': '黑龙江', '长春': '吉林',
    '石家庄': '河北', '太原': '山西', '南昌': '江西', '贵阳': '贵州',
    '海口': '海南', '兰州': '甘肃', '乌鲁木齐': '新疆'
  };

  function calcMonthlyPayment(principalWan, annualRatePct, years) {
    if (!Number.isFinite(principalWan) || principalWan <= 0 || !Number.isFinite(annualRatePct) || annualRatePct < 0) return null;
    var n = Math.round((years || 30) * 12);
    var p = principalWan * 10000;
    if (annualRatePct === 0) return round(p / n, 0);
    var r = annualRatePct / 100 / 12;
    var f = Math.pow(1 + r, n);
    return round((p * r * f) / (f - 1), 0);
  }

  function buildLprStepSvg(lprData, hoverIdx) {
    var months = (lprData && lprData.months) || [];
    var s5 = (lprData && lprData.lpr_5y) || [];
    var s1 = (lprData && lprData.lpr_1y) || [];
    if (months.length < 2) return '<div class="hs-chart-empty">暂无 LPR 数据</div>';

    var w = 820, h = 236, padL = 50, padR = 24, padT = 18, padB = 30;
    var plotW = w - padL - padR, plotH = h - padT - padB;
    var all = s5.concat(s1).filter(Number.isFinite);
    var minV = Math.min.apply(null, all) - 0.2;
    var maxV = Math.max.apply(null, all) + 0.2;
    var n = months.length;
    var xOf = function (i) { return padL + (i / (n - 1)) * plotW; };
    var yOf = function (v) { return padT + (1 - (v - minV) / (maxV - minV || 1)) * plotH; };

    var buildStepPath = function (arr) {
      var d = '';
      for (var i = 0; i < n; i += 1) {
        if (!Number.isFinite(arr[i])) continue;
        var x = xOf(i).toFixed(1), y = yOf(arr[i]).toFixed(1);
        if (!d) d = 'M' + x + ',' + y;
        else d += ' H' + x + ' V' + y;
      }
      return d;
    };

    var grid = '', xLabels = '';
    for (var g = 0; g <= 3; g += 1) {
      var gy = padT + (g / 3) * plotH;
      var gv = maxV - (g / 3) * (maxV - minV);
      grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3 3"/>';
      grid += '<text x="' + (padL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="var(--muted)" font-family="var(--mono)">' + gv.toFixed(2) + '%</text>';
    }
    var tickCount = 6;
    for (var t = 0; t < tickCount; t += 1) {
      var ti = Math.round((t / (tickCount - 1)) * (n - 1));
      xLabels += '<text x="' + xOf(ti).toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" font-size="11" fill="var(--muted)" font-family="var(--mono)">' + escapeHtml(months[ti]) + '</text>';
    }

    var guide = '';
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
      var gx = xOf(hoverIdx).toFixed(1);
      guide += '<line x1="' + gx + '" y1="' + padT + '" x2="' + gx + '" y2="' + (padT + plotH) + '" stroke="var(--ink-soft)" stroke-dasharray="3 3" stroke-opacity="0.5"/>';
      if (Number.isFinite(s5[hoverIdx])) guide += '<circle cx="' + gx + '" cy="' + yOf(s5[hoverIdx]).toFixed(1) + '" r="4.5" fill="#2463EB" stroke="var(--surface)" stroke-width="1.5"/>';
      if (Number.isFinite(s1[hoverIdx])) guide += '<circle cx="' + gx + '" cy="' + yOf(s1[hoverIdx]).toFixed(1) + '" r="4.5" fill="#D97706" stroke="var(--surface)" stroke-width="1.5"/>';
    }

    return '<svg class="hs-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="1年期与5年期以上 LPR 利率阶梯走势图">' +
      grid +
      '<path fill="none" stroke="#2463EB" stroke-width="2.5" stroke-linejoin="round" d="' + buildStepPath(s5) + '"/>' +
      '<path fill="none" stroke="#D97706" stroke-width="2.2" stroke-linejoin="round" stroke-dasharray="5 3" d="' + buildStepPath(s1) + '"/>' +
      guide + xLabels +
      '<rect data-hs-lpr-hitbox x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + plotH + '" fill="transparent" style="cursor:crosshair"/>' +
    '</svg>';
  }

  function initHousingRadar() {
    var rootEl = document.querySelector('[data-housing-hub]');
    var dataEl = document.getElementById('housing-radar-data');
    if (!rootEl || !dataEl) return;

    var data;
    try { data = JSON.parse(dataEl.textContent || '{}'); } catch (err) { return; }

    var months = data.months || [];
    if (months.length < 2) return;

    var cityMap = {};
    (data.cities || []).forEach(function (c) { cityMap[c.city] = c; });

    // 支持 URL ?city=杭州 直达
    var initialCity = '上海';
    try {
      var params = new URLSearchParams(window.location.search);
      var qCity = params.get('city');
      if (qCity && cityMap[qCity]) initialCity = qCity;
    } catch (err) { /* ignore */ }

    var state = {
      focusCity: initialCity,
      track: 'new_home',
      startIdx: Math.max(0, months.length - 60),
      endIdx: months.length - 1,
      amountWan: 100,
      compareCities: [],
      tierFilter: 'all',
      query: '',
      sortKey: 'mom',
      sortDir: 'desc',
      watchlist: loadWatchlist(),
      focusHoverIdx: null,
      compareHoverIdx: null
    };

    var focusCardEl = rootEl.querySelector('.hs-focus-card');
    var startSelect = rootEl.querySelector('[data-hs-start-month]');
    var endSelect = rootEl.querySelector('[data-hs-end-month]');
    var focusSelect = rootEl.querySelector('[data-hs-focus-select]');
    var focusStar = rootEl.querySelector('[data-hs-focus-star]');
    var popLink = rootEl.querySelector('[data-hs-pop-link]');
    var popStripEl = rootEl.querySelector('[data-hs-pop-strip]');
    var lprKpisEl = rootEl.querySelector('[data-hs-lpr-kpis]');
    var lprReadoutEl = rootEl.querySelector('[data-hs-lpr-readout]');
    var lprChartEl = rootEl.querySelector('[data-hs-lpr-chart]');
    var lprTbodyEl = rootEl.querySelector('[data-hs-lpr-tbody]');
    var metaTextEl = rootEl.querySelector('[data-hs-meta-text]');
    var housingControlsEl = rootEl.querySelector('[data-hs-housing-controls]');

    var lprData = null;
    var popBrief = null;
    var lprEl = document.getElementById('lpr-radar-data');
    var popBriefEl = document.getElementById('population-brief-data');
    try { if (lprEl) lprData = JSON.parse(lprEl.textContent); } catch (e) { lprData = null; }
    try { if (popBriefEl) popBrief = JSON.parse(popBriefEl.textContent); } catch (e) { popBrief = null; }
    var lprHoverIdx = null;
    var initialParams = new URLSearchParams(window.location.search || '');
    var activeTab = initialParams.get('tab') === 'lpr' ? 'lpr' : 'prices';
    var lprState = { amountWan: 100, years: 30, bp: 0 };

    function syncHousingTab(nextTab, replace) {
      activeTab = nextTab === 'lpr' ? 'lpr' : 'prices';
      rootEl.querySelectorAll('[data-hs-tab]').forEach(function (btn) {
        var isAct = btn.getAttribute('data-hs-tab') === activeTab;
        btn.classList.toggle('is-active', isAct);
        btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
      });
      rootEl.querySelectorAll('[data-hs-panel]').forEach(function (panel) {
        panel.hidden = panel.getAttribute('data-hs-panel') !== activeTab;
      });
      if (housingControlsEl) housingControlsEl.hidden = activeTab !== 'prices';
      if (metaTextEl) {
        metaTextEl.textContent = activeTab === 'lpr' && lprData
          ? (lprData.earliest_month + ' 至 ' + lprData.as_of_month + ' · 全国银行间同业拆借中心 · 央行授权公布')
          : (data.earliest_month + ' 至 ' + data.as_of + ' · 国家统计局 70 城 · 红涨绿跌');
      }
      if (window.history && window.history.replaceState) {
        var params = new URLSearchParams(window.location.search || '');
        if (activeTab === 'lpr') {
          params.set('tab', 'lpr');
          params.delete('city');
        } else {
          params.delete('tab');
        }
        var qs = params.toString();
        var target = window.location.pathname + (qs ? '?' + qs : '');
        if (replace) window.history.replaceState(null, '', target);
        else window.history.pushState(null, '', target);
      }
    }
    var quickCitiesEl = rootEl.querySelector('[data-hs-quick-cities]');
    var feelTextEl = rootEl.querySelector('[data-hs-feel-text]');
    var focusKpisEl = rootEl.querySelector('[data-hs-focus-kpis]');
    var focusLegendEl = rootEl.querySelector('[data-hs-focus-legend]');
    var focusReadoutEl = rootEl.querySelector('[data-hs-focus-readout]');
    var focusChartEl = rootEl.querySelector('[data-hs-focus-chart]');
    var yearlyTitleEl = rootEl.querySelector('[data-hs-yearly-title]');
    var yearlyEl = rootEl.querySelector('[data-hs-yearly]');
    var overviewSubEl = rootEl.querySelector('[data-hs-overview-sub]');
    var breadthEl = rootEl.querySelector('[data-hs-breadth]');
    var tiersEl = rootEl.querySelector('[data-hs-tiers]');
    var compareSecEl = rootEl.querySelector('[data-hs-compare-section]');
    var compareLegendEl = rootEl.querySelector('[data-hs-compare-legend]');
    var compareReadoutEl = rootEl.querySelector('[data-hs-compare-readout]');
    var compareChartEl = rootEl.querySelector('[data-hs-compare-chart]');
    var tbodyEl = rootEl.querySelector('[data-hs-tbody]');
    var emptyEl = rootEl.querySelector('[data-hs-empty]');
    var searchInput = rootEl.querySelector('[data-hs-search]');
    var copyBtn = rootEl.querySelector('[data-hs-copy-brief]');
    var copyLabel = rootEl.querySelector('[data-hs-copy-label]');

    // 初始化月份下拉与城市下拉
    if (startSelect && endSelect) {
      var optHtml = months.map(function (m, idx) {
        return '<option value="' + idx + '">' + escapeHtml(m) + '</option>';
      }).join('');
      startSelect.innerHTML = optHtml;
      endSelect.innerHTML = optHtml;
    }

    if (focusSelect) {
      var groups = { tier1: [], tier2: [], tier3: [] };
      (data.cities || []).forEach(function (c) {
        if (groups[c.tier]) groups[c.tier].push(c.city);
      });
      var labels = { tier1: '一线城市 (4)', tier2: '二线城市 (31)', tier3: '三线城市 (35)' };
      focusSelect.innerHTML = ['tier1', 'tier2', 'tier3'].map(function (k) {
        return '<optgroup label="' + labels[k] + '">' + groups[k].map(function (name) {
          return '<option value="' + escapeHtml(name) + '">' + escapeHtml(name) + '</option>';
        }).join('') + '</optgroup>';
      }).join('');
    }

    function syncDateSelects() {
      if (startSelect) startSelect.value = String(state.startIdx);
      if (endSelect) endSelect.value = String(state.endIdx);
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
      var cityObj = cityMap[state.focusCity] || (data.cities && data.cities[0]);
      if (!cityObj) return;
      state.focusCity = cityObj.city;

      if (focusSelect) focusSelect.value = cityObj.city;
      if (focusStar) {
        var isStar = state.watchlist.indexOf(cityObj.city) >= 0;
        focusStar.classList.toggle('is-starred', isStar);
        focusStar.textContent = isStar ? '★' : '☆';
      }
      if (popLink) {
        var hasPop = POP_CITIES.has(cityObj.city);
        popLink.hidden = !hasPop;
        if (hasPop) popLink.href = '/population/?tab=cities&city=' + encodeURIComponent(cityObj.city);
      }

      if (popStripEl) {
        var pc = popBrief && popBrief.cities && popBrief.cities[cityObj.city];
        var provName = CITY_TO_PROVINCE[cityObj.city];
        var pr = provName && popBrief && popBrief.provinces && popBrief.provinces[provName];
        if (pc) {
          popStripEl.hidden = false;
          var deltaTxt = (pc.delta > 0 ? '+' : '') + Number(pc.delta).toFixed(2) + ' 万';
          var migTxt = Number.isFinite(pc.mig) ? ((pc.mig > 0 ? '+' : '') + Number(pc.mig).toFixed(2) + ' 万') : '—';
          var provPart = pr
            ? '<a class="hs-pop-strip__chip" href="/population/?tab=births&province=' + encodeURIComponent(provName) + '">所属' + escapeHtml(provName) + ' · 新生 ' + Number(pr.births).toFixed(1) + '万（' + escapeHtml(pr.quad || '') + '）↗</a>'
            : '';
          popStripEl.innerHTML =
            '<span><strong>人口基本面（' + escapeHtml(popBrief.as_of || '') + '）</strong>：常住 <b>' + Number(pc.pop).toFixed(1) + ' 万</b> · 年增量 <b class="' + trendClass(pc.delta) + '">' + deltaTxt + '</b> · 外来净流入 <b class="' + trendClass(pc.mig) + '">' + migTxt + '</b></span>' +
            '<span class="hs-pop-strip__links">' + provPart + '</span>';
        } else {
          popStripEl.hidden = true;
        }
      }

      if (quickCitiesEl) {
        var quickSet = [];
        state.watchlist.concat(['北京', '上海', '深圳', '杭州', '成都']).forEach(function (c) {
          if (cityMap[c] && quickSet.indexOf(c) === -1 && quickSet.length < 6) quickSet.push(c);
        });
        quickCitiesEl.innerHTML = quickSet.map(function (c) {
          return '<button type="button" class="' + (c === cityObj.city ? 'is-active' : '') + '" data-hs-pick-city="' + escapeHtml(c) + '">' + escapeHtml(c) + '</button>';
        }).join('');
      }

      var secRange = computeRangeSeries(cityObj.secondhand.mom_series, months, state.startIdx, state.endIdx);
      var newRange = computeRangeSeries(cityObj.new_home.mom_series, months, state.startIdx, state.endIdx);
      var isNew = state.track === 'new_home';
      var activeRange = isNew ? newRange : secRange;
      var otherRange = isNew ? secRange : newRange;
      var activeLabel = isNew ? '一手新房' : '二手房';
      var otherLabel = isNew ? '二手房' : '一手新房';
      var activeMom = isNew ? cityObj.new_home.mom : cityObj.secondhand.mom;
      var otherMom = isNew ? cityObj.secondhand.mom : cityObj.new_home.mom;
      var startM = months[state.startIdx];
      var endM = months[state.endIdx];

      // 体感换算条（跟随当前选中一手/二手口径）
      if (feelTextEl && activeRange.base.length > 0) {
        var endVal = round(state.amountWan * (activeRange.base[activeRange.base.length - 1] / 100), 1);
        var diff = round(endVal - state.amountWan, 1);
        var diffStr = (diff > 0 ? '+' : '') + diff.toFixed(1) + ' 万';
        feelTextEl.innerHTML =
          '体感换算：若在 <strong>' + escapeHtml(startM) + '</strong> 以 <strong>' + state.amountWan + ' 万</strong> 买入 <strong>' + escapeHtml(cityObj.city) + '</strong> ' + activeLabel + '，按官方指数到 <strong>' + escapeHtml(endM) + '</strong> 约值 <b class="' + trendClass(diff) + '">' + endVal.toFixed(1) + ' 万</b>（<b class="' + trendClass(diff) + '">' + diffStr + ' / ' + formatSignedPct(activeRange.range_chg, 1) + '</b>）';
      }

      // 4 格核心 KPI
      if (focusKpisEl) {
        focusKpisEl.innerHTML =
          '<div class="hs-kpi"><span>最新月环比（' + escapeHtml(data.as_of) + '）</span><strong class="' + trendClass(activeMom) + '">' + formatSignedPct(activeMom, 1) + '</strong><small>' + activeLabel + ' · ' + otherLabel + ' ' + formatSignedPct(otherMom, 1) + '</small></div>' +
          '<div class="hs-kpi"><span>区间累计涨跌（' + escapeHtml(startM) + ' ~ ' + escapeHtml(endM) + '）</span><strong class="' + trendClass(activeRange.range_chg) + '">' + formatSignedPct(activeRange.range_chg, 1) + '</strong><small>' + activeLabel + ' · ' + otherLabel + ' ' + formatSignedPct(otherRange.range_chg, 1) + '</small></div>' +
          '<div class="hs-kpi"><span>区间距最高点回撤（' + activeLabel + '）</span><strong class="' + trendClass(activeRange.drawdown_pct) + '">' + formatSignedPct(activeRange.drawdown_pct, 1) + '</strong><small>峰值 ' + (activeRange.peak_val || '—') + '（' + escapeHtml(activeRange.peak_month || '—') + '）</small></div>' +
          '<div class="hs-kpi"><span>区间距最低点反弹（' + activeLabel + '）</span><strong class="' + trendClass(activeRange.rebound_pct) + '">' + formatSignedPct(activeRange.rebound_pct, 1) + '</strong><small>谷值 ' + (activeRange.trough_val || '—') + '（' + escapeHtml(activeRange.trough_month || '—') + '）</small></div>';
      }

      if (focusLegendEl) {
        focusLegendEl.innerHTML =
          '<span><i style="background:#2463EB"></i>新建商品住宅（一手，终点 ' + (newRange.base[newRange.base.length - 1] || '—') + '）</span>' +
          '<span><i style="background:#D97706"></i>二手住宅（终点 ' + (secRange.base[secRange.base.length - 1] || '—') + '）</span>';
      }

      var dualSeries = [
        { id: 'new', name: '一手新房', color: '#2463EB', values: newRange.base, mom: newRange.mom, dashed: !isNew },
        { id: 'sec', name: '二手住宅', color: '#D97706', values: secRange.base, mom: secRange.mom, dashed: isNew }
      ];

      if (focusChartEl) {
        focusChartEl.innerHTML = buildMultiLineSvg(activeRange.months, dualSeries, state.focusHoverIdx);
      }

      if (focusReadoutEl) {
        if (state.focusHoverIdx != null && activeRange.months[state.focusHoverIdx]) {
          var hm = activeRange.months[state.focusHoverIdx];
          var nv = newRange.base[state.focusHoverIdx];
          var sv = secRange.base[state.focusHoverIdx];
          focusReadoutEl.innerHTML =
            '<strong>' + escapeHtml(hm) + '</strong>' +
            '<span>一手 ' + (Number.isFinite(nv) ? nv.toFixed(2) : '—') + '（环比 ' + formatSignedPct(newRange.mom[state.focusHoverIdx], 1) + '）</span>' +
            '<span>二手 ' + (Number.isFinite(sv) ? sv.toFixed(2) : '—') + '（环比 ' + formatSignedPct(secRange.mom[state.focusHoverIdx], 1) + '）</span>';
        } else {
          focusReadoutEl.textContent = '滑动曲线查看任意月份精确指数（基期 ' + startM + ' = 100）';
        }
      }

      if (yearlyTitleEl) {
        yearlyTitleEl.textContent = '区间逐年涨跌（' + (isNew ? '新建商品住宅' : '二手住宅') + '）';
      }
      if (yearlyEl) {
        var yearlySeries = isNew ? cityObj.new_home.mom_series : cityObj.secondhand.mom_series;
        var yearly = computeYearlyBreakdown(yearlySeries, months, state.startIdx, state.endIdx);
        yearlyEl.innerHTML = yearly.map(function (row) {
          return '<div class="hs-year-pill"><span>' + escapeHtml(row.year) + '</span><strong class="' + trendClass(row.pct) + '">' + formatSignedPct(row.pct, 1) + '</strong></div>';
        }).join('');
      }
    }

    function renderOverview() {
      var sum = (data.summary && data.summary[state.track]) || {};
      var total = (data.summary && data.summary.total_cities) || 70;
      var trackName = state.track === 'new_home' ? '新建商品住宅' : '二手住宅';
      if (overviewSubEl) {
        overviewSubEl.textContent = trackName + '最新月度涨跌家数分布，及一、二、三线在 ' + months[state.startIdx] + ' ~ ' + months[state.endIdx] + ' 区间的累计表现。';
      }

      function meterRow(title, up, flat, down) {
        return '<div class="hs-meter-group">' +
          '<div class="hs-meter-head"><strong>' + title + '</strong><span class="hs-meter-counts"><span class="is-up">涨 ' + up + '</span><span class="is-flat">平 ' + flat + '</span><span class="is-down">跌 ' + down + '</span></span></div>' +
          '<div class="hs-meter-bar"><span class="is-up" style="width:' + ((up / total) * 100).toFixed(1) + '%"></span><span class="is-flat" style="width:' + ((flat / total) * 100).toFixed(1) + '%"></span><span class="is-down" style="width:' + ((down / total) * 100).toFixed(1) + '%"></span></div>' +
        '</div>';
      }

      if (breadthEl) {
        breadthEl.innerHTML =
          meterRow('环比分布（' + escapeHtml(data.as_of) + '）', sum.mom_up || 0, sum.mom_flat || 0, sum.mom_down || 0) +
          meterRow('同比分布（' + escapeHtml(data.as_of) + '）', sum.yoy_up || 0, sum.yoy_flat || 0, sum.yoy_down || 0) +
          '<div class="hs-extremes">' +
            (sum.top_mom ? '<span>环比领涨：<b class="' + trendClass(sum.top_mom.mom) + '">' + escapeHtml(sum.top_mom.city) + ' ' + formatSignedPct(sum.top_mom.mom, 1) + '</b></span>' : '') +
            (sum.bottom_mom ? '<span>环比垫底：<b class="' + trendClass(sum.bottom_mom.mom) + '">' + escapeHtml(sum.bottom_mom.city) + ' ' + formatSignedPct(sum.bottom_mom.mom, 1) + '</b></span>' : '') +
          '</div>';
      }

      if (tiersEl) {
        var tiers = sum.tiers || {};
        tiersEl.innerHTML = ['tier1', 'tier2', 'tier3'].map(function (k) {
          var ti = tiers[k];
          if (!ti) return '';
          var tRange = computeRangeSeries(ti.mom_series || [], months, state.startIdx, state.endIdx);
          return '<article class="hs-tier-card">' +
            '<div class="hs-tier-card__top"><strong>' + escapeHtml(ti.label) + '</strong><span>' + ti.count + ' 城</span></div>' +
            '<div class="hs-tier-card__main"><b class="' + trendClass(ti.avg_mom) + '">' + formatSignedPct(ti.avg_mom, 2) + '</b><small>当月均值环比</small></div>' +
            '<div class="hs-tier-card__stats">' +
              '<div><span>区间累计</span><strong class="' + trendClass(tRange.range_chg) + '">' + formatSignedPct(tRange.range_chg, 1) + '</strong></div>' +
              '<div><span>区间距高点</span><strong class="' + trendClass(tRange.drawdown_pct) + '">' + formatSignedPct(tRange.drawdown_pct, 1) + '</strong></div>' +
            '</div>' +
          '</article>';
        }).join('');
      }
    }

    function renderCompare() {
      if (!compareSecEl) return;
      var active = state.compareCities.filter(function (c) { return Boolean(cityMap[c]); });
      compareSecEl.hidden = active.length === 0;
      if (active.length === 0) return;

      var subMonths = months.slice(state.startIdx, state.endIdx + 1);
      var series = active.map(function (name, idx) {
        var c = cityMap[name];
        var stats = computeRangeSeries(c[state.track].mom_series, months, state.startIdx, state.endIdx);
        return {
          id: name,
          name: name,
          color: LINE_PALETTE[idx % LINE_PALETTE.length],
          values: stats.base,
          range_chg: stats.range_chg
        };
      });

      if (compareLegendEl) {
        compareLegendEl.innerHTML = series.map(function (s) {
          return '<span class="hs-legend-pill"><i style="background:' + s.color + '"></i><strong>' + escapeHtml(s.name) + '</strong><em>' + formatSignedPct(s.range_chg, 1) + '</em><button type="button" data-hs-remove-compare="' + escapeHtml(s.id) + '" aria-label="移除 ' + escapeHtml(s.name) + '">×</button></span>';
        }).join('');
      }

      if (compareChartEl) {
        compareChartEl.innerHTML = buildMultiLineSvg(subMonths, series, state.compareHoverIdx);
      }

      if (compareReadoutEl) {
        if (state.compareHoverIdx != null && subMonths[state.compareHoverIdx]) {
          compareReadoutEl.innerHTML = '<strong>' + escapeHtml(subMonths[state.compareHoverIdx]) + '</strong>' + series.map(function (s) {
            var v = s.values[state.compareHoverIdx];
            return '<span>' + escapeHtml(s.name) + ' ' + (Number.isFinite(v) ? v.toFixed(2) : '—') + '</span>';
          }).join('');
        } else {
          compareReadoutEl.textContent = '滑动曲线查看多城同月定基指数（' + subMonths[0] + ' = 100）';
        }
      }
    }

    function renderTable() {
      var rows = filterAndSortCities(data.cities, {
        track: state.track,
        tierFilter: state.tierFilter,
        query: state.query,
        sortKey: state.sortKey,
        sortDir: state.sortDir,
        watchlist: state.watchlist,
        months: months,
        startIdx: state.startIdx,
        endIdx: state.endIdx
      });

      var watchSet = new Set(state.watchlist);
      var cmpSet = new Set(state.compareCities);

      if (emptyEl) emptyEl.hidden = rows.length > 0;
      if (!tbodyEl) return;

      tbodyEl.innerHTML = rows.map(function (rec) {
        var item = rec.item;
        var t = rec.trackData;
        var st = rec.stats;
        var isStar = watchSet.has(item.city);
        var isCmp = cmpSet.has(item.city);
        var isFocus = item.city === state.focusCity;
        return '<tr class="' + (isFocus ? 'is-focused' : '') + '" data-hs-row-city="' + escapeHtml(item.city) + '">' +
          '<td class="hs-col-act"><button type="button" class="hs-compare-btn' + (isCmp ? ' is-active' : '') + '" data-hs-toggle-compare="' + escapeHtml(item.city) + '" aria-pressed="' + String(isCmp) + '" title="加入/移出多城叠图">' + (isCmp ? '✓' : '') + '</button></td>' +
          '<td class="hs-col-star"><button type="button" class="hs-star-btn' + (isStar ? ' is-starred' : '') + '" data-hs-toggle-star="' + escapeHtml(item.city) + '" aria-pressed="' + String(isStar) + '" title="' + (isStar ? '取消自选' : '加入自选') + '">' + (isStar ? '★' : '☆') + '</button></td>' +
          '<td class="hs-col-city"><button type="button" class="hs-city-btn" data-hs-pick-city="' + escapeHtml(item.city) + '"><strong>' + escapeHtml(item.city) + '</strong><span class="hs-tier-badge hs-tier-badge--' + escapeHtml(item.tier) + '">' + escapeHtml(item.tier_label) + '</span></button></td>' +
          '<td class="hs-col-num ' + trendClass(t.mom) + '">' + formatSignedPct(t.mom, 1) + '</td>' +
          '<td class="hs-col-num ' + trendClass(t.yoy) + '">' + formatSignedPct(t.yoy, 1) + '</td>' +
          '<td class="hs-col-num ' + trendClass(st.range_chg) + '">' + formatSignedPct(st.range_chg, 1) + '</td>' +
          '<td class="hs-col-num ' + trendClass(st.drawdown_pct) + '">' + formatSignedPct(st.drawdown_pct, 1) + (st.peak_month ? '<span class="hs-drawdown-peak">' + escapeHtml(st.peak_month) + '</span>' : '') + '</td>' +
          '<td class="hs-col-spark">' + buildMiniSparkline(st.base) + '</td>' +
        '</tr>';
      }).join('');
    }

    function renderAll() {
      syncDateSelects();
      renderFocus();
      renderOverview();
      renderCompare();
      renderTable();
    }

    // 绑定事件
    if (startSelect) {
      startSelect.addEventListener('change', function () {
        var next = Number(startSelect.value);
        if (next >= state.endIdx) next = Math.max(0, state.endIdx - 1);
        state.startIdx = next;
        state.focusHoverIdx = null;
        state.compareHoverIdx = null;
        rootEl.querySelectorAll('[data-hs-range]').forEach(function (b) { b.classList.remove('is-active'); });
        renderAll();
      });
    }

    if (endSelect) {
      endSelect.addEventListener('change', function () {
        var next = Number(endSelect.value);
        if (next <= state.startIdx) next = Math.min(months.length - 1, state.startIdx + 1);
        state.endIdx = next;
        state.focusHoverIdx = null;
        state.compareHoverIdx = null;
        rootEl.querySelectorAll('[data-hs-range]').forEach(function (b) { b.classList.remove('is-active'); });
        renderAll();
      });
    }

    if (focusSelect) {
      focusSelect.addEventListener('change', function () {
        state.focusCity = focusSelect.value;
        state.focusHoverIdx = null;
        updateUrlCity();
        renderFocus();
        renderTable();
      });
    }

    rootEl.addEventListener('click', function (event) {
      var rangeBtn = event.target.closest('[data-hs-range]');
      if (rangeBtn) {
        var raw = rangeBtn.getAttribute('data-hs-range');
        state.endIdx = months.length - 1;
        state.startIdx = raw === 'all' ? 0 : Math.max(0, months.length - Number(raw));
        state.focusHoverIdx = null;
        state.compareHoverIdx = null;
        rootEl.querySelectorAll('[data-hs-range]').forEach(function (b) { b.classList.toggle('is-active', b === rangeBtn); });
        renderAll();
        return;
      }

      var amtBtn = event.target.closest('[data-hs-amount]');
      if (amtBtn) {
        state.amountWan = Number(amtBtn.getAttribute('data-hs-amount')) || 100;
        rootEl.querySelectorAll('[data-hs-amount]').forEach(function (b) { b.classList.toggle('is-active', b === amtBtn); });
        renderFocus();
        renderLpr();
        return;
      }

      var pickBtn = event.target.closest('[data-hs-pick-city]');
      if (pickBtn) {
        var inQuick = Boolean(pickBtn.closest('[data-hs-quick-cities]'));
        focusCityAndScroll(pickBtn.getAttribute('data-hs-pick-city'), !inQuick);
        return;
      }

      var rowEl = event.target.closest('tr[data-hs-row-city]');
      if (rowEl && !event.target.closest('button')) {
        focusCityAndScroll(rowEl.getAttribute('data-hs-row-city'), true);
        return;
      }

      if (event.target.closest('[data-hs-focus-star]')) {
        var idx = state.watchlist.indexOf(state.focusCity);
        if (idx >= 0) state.watchlist.splice(idx, 1);
        else state.watchlist.push(state.focusCity);
        saveWatchlist(state.watchlist);
        renderFocus();
        renderTable();
        return;
      }

      var trackBtn = event.target.closest('[data-hs-track]');
      if (trackBtn) {
        state.track = trackBtn.getAttribute('data-hs-track');
        rootEl.querySelectorAll('[data-hs-track]').forEach(function (b) {
          var active = b === trackBtn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        renderFocus();
        renderOverview();
        renderCompare();
        renderTable();
        return;
      }

      var tierBtn = event.target.closest('[data-hs-tier-filter]');
      if (tierBtn) {
        state.tierFilter = tierBtn.getAttribute('data-hs-tier-filter');
        rootEl.querySelectorAll('[data-hs-tier-filter]').forEach(function (b) { b.classList.toggle('is-active', b === tierBtn); });
        renderTable();
        return;
      }

      var sortBtn = event.target.closest('[data-hs-sort]');
      if (sortBtn) {
        var nextKey = sortBtn.getAttribute('data-hs-sort');
        if (state.sortKey === nextKey) state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
        else { state.sortKey = nextKey; state.sortDir = nextKey === 'drawdown_pct' ? 'asc' : 'desc'; }
        rootEl.querySelectorAll('[data-hs-sort]').forEach(function (b) {
          var isCur = b === sortBtn;
          b.classList.toggle('is-active', isCur);
          var arrow = b.querySelector('span');
          if (arrow) arrow.textContent = isCur ? (state.sortDir === 'desc' ? '↓' : '↑') : '↕';
        });
        renderTable();
        return;
      }

      var starBtn = event.target.closest('[data-hs-toggle-star]');
      if (starBtn) {
        var city = starBtn.getAttribute('data-hs-toggle-star');
        var sIdx = state.watchlist.indexOf(city);
        if (sIdx >= 0) state.watchlist.splice(sIdx, 1);
        else state.watchlist.push(city);
        saveWatchlist(state.watchlist);
        renderFocus();
        renderTable();
        return;
      }

      var cmpBtn = event.target.closest('[data-hs-toggle-compare]');
      if (cmpBtn) {
        var cName = cmpBtn.getAttribute('data-hs-toggle-compare');
        var cIdx = state.compareCities.indexOf(cName);
        if (cIdx >= 0) state.compareCities.splice(cIdx, 1);
        else {
          if (state.compareCities.length >= MAX_COMPARE) state.compareCities.shift();
          state.compareCities.push(cName);
        }
        renderCompare();
        renderTable();
        return;
      }

      var rmBtn = event.target.closest('[data-hs-remove-compare]');
      if (rmBtn) {
        var rmName = rmBtn.getAttribute('data-hs-remove-compare');
        state.compareCities = state.compareCities.filter(function (c) { return c !== rmName; });
        renderCompare();
        renderTable();
        return;
      }

      if (event.target.closest('[data-hs-clear-compare]')) {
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

    function bindChartPointer(container, onHover) {
      if (!container) return;
      function handle(clientX) {
        var hitbox = container.querySelector('[data-hs-hitbox]');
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

    bindChartPointer(focusChartEl, function (idx) {
      if (idx !== state.focusHoverIdx) { state.focusHoverIdx = idx; renderFocus(); }
    });
    bindChartPointer(compareChartEl, function (idx) {
      if (idx !== state.compareHoverIdx) { state.compareHoverIdx = idx; renderCompare(); }
    });

      if (copyBtn) {
      var copyTimer = null;
      copyBtn.addEventListener('click', function () {
        var text;
        if (activeTab === 'lpr' && lprData && lprData.latest) {
          var lat = lprData.latest;
          var effRate = Math.max(0.1, round(lat.lpr_5y + lprState.bp / 100, 2));
          var effPeak = Math.max(0.1, round(lat.peak_5y + lprState.bp / 100, 2));
          var payNow = calcMonthlyPayment(lprState.amountWan, effRate, lprState.years);
          var payPeak = calcMonthlyPayment(lprState.amountWan, effPeak, lprState.years);
          var saveM = payPeak !== null && payNow !== null ? Math.round(payPeak - payNow) : 0;
          text = [
            '【LPR 利率与房贷月供速报 · ' + lprData.as_of + '】',
            '最新报价：5 年期以上 LPR ' + lat.lpr_5y.toFixed(2) + '%（较 2019 峰值累计 ' + lat.cum_change_5y_bp + ' BP），1 年期 LPR ' + lat.lpr_1y.toFixed(2) + '%（累计 ' + lat.cum_change_1y_bp + ' BP）。',
            '月供体感：贷 ' + lprState.amountWan + ' 万 / ' + lprState.years + ' 年（' + (lprState.bp === 0 ? '基准 LPR' : 'LPR' + lprState.bp + 'BP') + '，执行 ' + effRate.toFixed(2) + '%），月供 ' + payNow.toLocaleString() + ' 元，较峰值每月少还 ' + saveM.toLocaleString() + ' 元。'
          ].join('\n');
        } else {
          var cityObj = cityMap[state.focusCity];
          var focusSeries = cityObj ? (state.track === 'new_home' ? cityObj.new_home.mom_series : cityObj.secondhand.mom_series) : null;
          var focusStats = focusSeries ? computeRangeSeries(focusSeries, months, state.startIdx, state.endIdx) : null;
          text = formatHousingBriefText(data, state.track, state.focusCity, focusStats);
        }
        var done = function () {
          copyBtn.classList.add('is-copied');
          if (copyLabel) copyLabel.textContent = '已复制';
          if (copyTimer) window.clearTimeout(copyTimer);
          copyTimer = window.setTimeout(function () {
            copyBtn.classList.remove('is-copied');
            if (copyLabel) copyLabel.textContent = '复制速报';
          }, 1800);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(done);
        else done();
      });
    }

    function renderLprHistoryTable() {
      if (!lprTbodyEl || !lprData || !Array.isArray(lprData.changes)) return;
      var rows = lprData.changes.slice().reverse();
      lprTbodyEl.innerHTML = rows.map(function (c) {
        var d1Txt = c.delta_1y_bp === 0 ? '—' : ((c.delta_1y_bp > 0 ? '+' : '') + c.delta_1y_bp + ' BP');
        var d5Txt = c.delta_5y_bp === 0 ? '—' : ((c.delta_5y_bp > 0 ? '+' : '') + c.delta_5y_bp + ' BP');
        var spread = Math.round((c.lpr_5y - c.lpr_1y) * 100);
        return '<tr>' +
          '<td class="hs-col-city hs-mono"><strong>' + escapeHtml(c.date) + '</strong></td>' +
          '<td class="hs-col-num hs-mono">' + c.lpr_1y.toFixed(2) + '%</td>' +
          '<td class="hs-col-num hs-mono ' + (c.delta_1y_bp < 0 ? 'is-down' : (c.delta_1y_bp > 0 ? 'is-up' : 'hs-muted')) + '">' + d1Txt + '</td>' +
          '<td class="hs-col-num hs-mono"><strong>' + c.lpr_5y.toFixed(2) + '%</strong></td>' +
          '<td class="hs-col-num hs-mono ' + (c.delta_5y_bp < 0 ? 'is-down' : (c.delta_5y_bp > 0 ? 'is-up' : 'hs-muted')) + '">' + d5Txt + '</td>' +
          '<td class="hs-col-num hs-mono">' + spread + ' BP</td>' +
        '</tr>';
      }).join('');
    }

    function renderLpr() {
      if (!lprData || !lprData.latest || !lprKpisEl || !lprChartEl) return;
      var lat = lprData.latest;
      var amt = lprState.amountWan || 100;
      var yrs = lprState.years || 30;
      var bp = lprState.bp || 0;
      var effPeak = Math.max(0.1, round(lat.peak_5y + bp / 100, 2));
      var effNow = Math.max(0.1, round(lat.lpr_5y + bp / 100, 2));
      var payPeak = calcMonthlyPayment(amt, effPeak, yrs);
      var payNow = calcMonthlyPayment(amt, effNow, yrs);
      var saveMonth = payPeak !== null && payNow !== null ? Math.round(payPeak - payNow) : null;
      var saveTotalWan = saveMonth !== null ? round((saveMonth * yrs * 12) / 10000, 1) : null;

      lprKpisEl.innerHTML =
        '<div class="hs-kpi"><span class="hs-kpi__label">5 年期以上 LPR（房贷锚）</span><strong class="hs-kpi__val">' + lat.lpr_5y.toFixed(2) + '%</strong><span class="hs-kpi__sub is-down">较 2019 峰值累计 ' + lat.cum_change_5y_bp + ' BP</span></div>' +
        '<div class="hs-kpi"><span class="hs-kpi__label">1 年期 LPR</span><strong class="hs-kpi__val">' + lat.lpr_1y.toFixed(2) + '%</strong><span class="hs-kpi__sub is-down">累计 ' + lat.cum_change_1y_bp + ' BP · 期限利差 ' + lat.spread_5y_1y_bp + ' BP</span></div>' +
        '<div class="hs-kpi"><span class="hs-kpi__label">贷 ' + amt + ' 万 / ' + yrs + ' 年现月供</span><strong class="hs-kpi__val">' + (payNow !== null ? payNow.toLocaleString() + ' 元' : '—') + '</strong><span class="hs-kpi__sub">执行 ' + effNow.toFixed(2) + '%（峰值 ' + effPeak.toFixed(2) + '% 时 ' + (payPeak !== null ? payPeak.toLocaleString() : '—') + ' 元）</span></div>' +
        '<div class="hs-kpi"><span class="hs-kpi__label">降息体感（每月少还）</span><strong class="hs-kpi__val is-down">-' + (saveMonth !== null ? saveMonth.toLocaleString() : '—') + ' 元/月</strong><span class="hs-kpi__sub">' + yrs + ' 年累计少付息约 <b>' + (saveTotalWan !== null ? saveTotalWan : '—') + ' 万</b></span></div>';

      lprChartEl.innerHTML = buildLprStepSvg(lprData, lprHoverIdx);
      var idx = lprHoverIdx !== null && lprHoverIdx < lprData.months.length ? lprHoverIdx : lprData.months.length - 1;
      if (lprReadoutEl) {
        lprReadoutEl.innerHTML = '<strong>' + escapeHtml(lprData.months[idx]) + '</strong> · 5Y+ LPR <b>' + lprData.lpr_5y[idx].toFixed(2) + '%</b> · 1Y LPR <b>' + lprData.lpr_1y[idx].toFixed(2) + '%</b>';
      }

      var hb = lprChartEl.querySelector('[data-hs-lpr-hitbox]');
      if (hb && lprData.months.length >= 2) {
        hb.addEventListener('mousemove', function (ev) {
          var rect = hb.getBoundingClientRect();
          if (!rect.width) return;
          var ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
          var nextIdx = Math.round(ratio * (lprData.months.length - 1));
          if (nextIdx !== lprHoverIdx) { lprHoverIdx = nextIdx; renderLpr(); }
        });
        hb.addEventListener('mouseleave', function () {
          if (lprHoverIdx !== null) { lprHoverIdx = null; renderLpr(); }
        });
      }
    }

    rootEl.addEventListener('click', function (ev) {
      var tabBtn = ev.target.closest('[data-hs-tab]');
      if (tabBtn) {
        syncHousingTab(tabBtn.getAttribute('data-hs-tab'), false);
        return;
      }
      var lprAmt = ev.target.closest('[data-lpr-amount]');
      if (lprAmt) {
        lprState.amountWan = Number(lprAmt.getAttribute('data-lpr-amount')) || 100;
        rootEl.querySelectorAll('[data-lpr-amount]').forEach(function (b) { b.classList.toggle('is-active', b === lprAmt); });
        renderLpr();
        return;
      }
      var lprYrs = ev.target.closest('[data-lpr-years]');
      if (lprYrs) {
        lprState.years = Number(lprYrs.getAttribute('data-lpr-years')) || 30;
        rootEl.querySelectorAll('[data-lpr-years]').forEach(function (b) { b.classList.toggle('is-active', b === lprYrs); });
        renderLpr();
        return;
      }
      var lprBp = ev.target.closest('[data-lpr-bp]');
      if (lprBp) {
        lprState.bp = Number(lprBp.getAttribute('data-lpr-bp')) || 0;
        rootEl.querySelectorAll('[data-lpr-bp]').forEach(function (b) { b.classList.toggle('is-active', b === lprBp); });
        renderLpr();
        return;
      }
    });

    window.addEventListener('popstate', function () {
      var p = new URLSearchParams(window.location.search || '');
      syncHousingTab(p.get('tab') === 'lpr' ? 'lpr' : 'prices', true);
    });

    renderAll();
    renderLpr();
    renderLprHistoryTable();
    syncHousingTab(activeTab, true);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initHousingRadar);
    else initHousingRadar();
  }

  return {
    WATCHLIST_KEY: WATCHLIST_KEY,
    POP_CITIES: POP_CITIES,
    formatSignedPct: formatSignedPct,
    trendClass: trendClass,
    computeRangeSeries: computeRangeSeries,
    computeYearlyBreakdown: computeYearlyBreakdown,
    filterAndSortCities: filterAndSortCities,
    formatHousingBriefText: formatHousingBriefText,
    buildMiniSparkline: buildMiniSparkline,
    buildMultiLineSvg: buildMultiLineSvg,
    calcMonthlyPayment: calcMonthlyPayment,
    buildLprStepSvg: buildLprStepSvg,
    initHousingRadar: initHousingRadar
  };
});
