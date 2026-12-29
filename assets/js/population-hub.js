(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.JackPopulationHub = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PROV_WATCH_KEY = 'sohod.province.watchlist.v1';
  var CITY_WATCH_KEY = 'sohod.population.watchlist.v1';
  var MAX_COMPARE = 6;
  var LINE_PALETTE = ['#2463EB', '#DC2626', '#059669', '#D97706', '#7C3AED', '#0891B2'];
  var QUICK_PROVINCES = ['全国', '广东', '河南', '山东', '四川', '江苏', '浙江', '黑龙江'];
  var QUICK_CITIES = ['北京', '上海', '广州', '深圳', '杭州', '成都', '合肥', '武汉'];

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

  var QUADRANT_META = {
    dual_growth: { label: '双轮扩容', cls: 'pop-badge--dual', tip: '自然正增长 + 跨省净流入' },
    migration_driven: { label: '抢人托底', cls: 'pop-badge--inflow', tip: '自然负增长但靠跨省流入托底' },
    natural_outflow: { label: '生多外流', cls: 'pop-badge--outflow', tip: '自然正增长但人口跨省外流' },
    dual_shrink: { label: '双重收缩', cls: 'pop-badge--shrink', tip: '自然负增长 + 跨省净流出' }
  };

  var HOUSING_QUAD_META = {
    in_up: { label: '人进价稳', cls: 'pop-badge--dual' },
    in_down: { label: '人进价跌', cls: 'pop-badge--inflow' },
    out_up: { label: '人走价稳', cls: 'pop-badge--outflow' },
    out_down: { label: '人走价跌', cls: 'pop-badge--shrink' }
  };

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

  function safeUrl(url) {
    if (typeof url !== 'string') return '';
    var trimmed = url.trim();
    return /^https?:\/\/[^\s]+$/i.test(trimmed) ? trimmed : '';
  }

  function toMetric(val) {
    if (val === null || val === undefined || val === '') return NaN;
    return Number(val);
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

  function loadStorageList(key, fallback) {
    try {
      var raw = window.localStorage.getItem(key);
      if (!raw) return fallback.slice();
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(Boolean) : fallback.slice();
    } catch (err) {
      return fallback.slice();
    }
  }

  function saveStorageList(key, list) {
    try { window.localStorage.setItem(key, JSON.stringify(list)); } catch (err) { /* ignore */ }
  }

  function getProvinceForCity(cityName) {
    return CITY_TO_PROVINCE[cityName] || null;
  }

  function getCitiesForProvince(provinceName, cities) {
    return (Array.isArray(cities) ? cities : []).filter(function (c) {
      return CITY_TO_PROVINCE[c.city] === provinceName;
    });
  }

  function classifyCityHousingQuadrant(popDelta, housingYoy) {
    if (!Number.isFinite(popDelta) || !Number.isFinite(housingYoy)) return null;
    if (popDelta > 0 && housingYoy >= 0) return 'in_up';
    if (popDelta > 0 && housingYoy < 0) return 'in_down';
    if (popDelta <= 0 && housingYoy >= 0) return 'out_up';
    return 'out_down';
  }

  function computeSchoolWave(year) {
    if (!Number.isFinite(year)) return null;
    return {
      birth_year: year,
      kindergarten_year: year + 3,
      primary_school_year: year + 6,
      college_year: year + 18
    };
  }

  function parseInitialRoute(searchStr) {
    var params = new URLSearchParams(searchStr || '');
    var tab = params.get('tab');
    var city = params.get('city');
    var province = params.get('province');
    if (tab !== 'births' && tab !== 'provinces' && tab !== 'cities') {
      if (city) tab = 'cities';
      else if (province) tab = 'births';
      else tab = 'births';
    }
    return { tab: tab, city: city || null, province: province || null };
  }

  function computeProvinceRangeStats(item, years, startIdx, endIdx) {
    var pop = (item && item.population) || [];
    var births = (item && item.births) || [];
    var birthRate = (item && item.birth_rate) || [];
    var naturalRate = (item && item.natural_rate) || [];
    var marriages = (item && item.marriages) || [];
    if (!years || startIdx >= endIdx || pop.length <= endIdx) {
      return {
        years: [], pop: [], popDeltas: [], births: [], birthDeltas: [],
        birthRate: [], naturalRate: [], marriages: [],
        range_pop_delta: null, range_pop_pct: null, range_births_delta: null,
        range_births_pct: null, range_births_sum: null
      };
    }

    var subYears = [], subPop = [], subPopDeltas = [], subBirths = [], subBirthDeltas = [];
    var subBirthRate = [], subNaturalRate = [], subMarriages = [];

    for (var i = startIdx; i <= endIdx; i += 1) {
      subYears.push(years[i]);
      var p = Number.isFinite(pop[i]) ? pop[i] : null;
      var prevP = i > 0 && Number.isFinite(pop[i - 1]) ? pop[i - 1] : null;
      subPop.push(p);
      subPopDeltas.push(p !== null && prevP !== null ? round(p - prevP, 2) : null);

      var b = Number.isFinite(births[i]) ? births[i] : null;
      var prevB = i > 0 && Number.isFinite(births[i - 1]) ? births[i - 1] : null;
      subBirths.push(b);
      subBirthDeltas.push(b !== null && prevB !== null ? round(b - prevB, 2) : null);

      subBirthRate.push(Number.isFinite(birthRate[i]) ? birthRate[i] : null);
      subNaturalRate.push(Number.isFinite(naturalRate[i]) ? naturalRate[i] : null);
      subMarriages.push(Number.isFinite(marriages[i]) ? marriages[i] : null);
    }

    var validPop = subPop.filter(Number.isFinite);
    var validBirths = subBirths.filter(Number.isFinite);
    var rangePopDelta = validPop.length >= 2 ? round(validPop[validPop.length - 1] - validPop[0], 2) : null;
    var rangePopPct = rangePopDelta !== null && validPop[0] > 0 ? round((rangePopDelta / validPop[0]) * 100, 2) : null;
    var rangeBirthsDelta = validBirths.length >= 2 ? round(validBirths[validBirths.length - 1] - validBirths[0], 2) : null;
    var rangeBirthsPct = rangeBirthsDelta !== null && validBirths[0] > 0 ? round((rangeBirthsDelta / validBirths[0]) * 100, 1) : null;
    var rangeBirthsSum = validBirths.length ? round(validBirths.reduce(function (a, c) { return a + c; }, 0), 1) : null;

    return {
      years: subYears, pop: subPop, popDeltas: subPopDeltas,
      births: subBirths, birthDeltas: subBirthDeltas,
      birthRate: subBirthRate, naturalRate: subNaturalRate, marriages: subMarriages,
      range_pop_delta: rangePopDelta, range_pop_pct: rangePopPct,
      range_births_delta: rangeBirthsDelta, range_births_pct: rangeBirthsPct,
      range_births_sum: rangeBirthsSum
    };
  }

  function computeCityRangeStats(city, years, startIdx, endIdx) {
    var series = (city && city.population) || [];
    if (!years || startIdx >= endIdx || series.length <= endIdx) {
      return { years: [], pop: [], deltas: [], range_delta: null, range_pct: null };
    }
    var subYears = [], subPop = [], subDeltas = [];
    for (var i = startIdx; i <= endIdx; i += 1) {
      if (!Number.isFinite(series[i])) continue;
      subYears.push(years[i]);
      subPop.push(series[i]);
      var prev = i > 0 && Number.isFinite(series[i - 1]) ? series[i - 1] : null;
      subDeltas.push(prev !== null ? round(series[i] - prev, 2) : null);
    }
    var rangeDelta = subPop.length >= 2 ? round(subPop[subPop.length - 1] - subPop[0], 2) : null;
    var rangePct = rangeDelta !== null && subPop[0] > 0 ? round((rangeDelta / subPop[0]) * 100, 2) : null;
    return { years: subYears, pop: subPop, deltas: subDeltas, range_delta: rangeDelta, range_pct: rangePct };
  }

  function sortNullsLast(list, getVal, sortDir) {
    return list.sort(function (a, b) {
      var av = toMetric(getVal(a));
      var bv = toMetric(getVal(b));
      var aOk = Number.isFinite(av);
      var bOk = Number.isFinite(bv);
      if (!aOk && !bOk) return 0;
      if (!aOk) return 1;
      if (!bOk) return -1;
      return (av - bv) * sortDir;
    });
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
      } else if (QUADRANT_META[filter]) {
        if (p.growth_quadrant !== filter) return false;
      } else if (filter !== 'all') {
        if (p.region !== filter) return false;
      }
      if (query) {
        var hay = (p.province + ' ' + (p.full_name || '') + ' ' + (p.region || '') + ' ' + (p.growth_quadrant_label || '')).toLowerCase();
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
        item: p, stats: stats, viewYear: viewYear,
        viewPop: viewPop, viewPopDelta: viewPopDelta,
        viewBirths: viewBirths, viewBirthRate: viewBirthRate,
        viewNaturalRate: viewNaturalRate, viewBirthsShare: viewBirthsShare
      };
    });

    return sortNullsLast(list, function (r) {
      if (sortKey === 'view_births') return r.viewBirths;
      if (sortKey === 'view_birth_rate') return r.viewBirthRate;
      if (sortKey === 'view_natural_rate') return r.viewNaturalRate;
      if (sortKey === 'view_pop') return r.viewPop;
      if (sortKey === 'view_pop_delta') return r.viewPopDelta;
      if (sortKey === 'view_births_share') return r.viewBirthsShare;
      if (sortKey === 'births_from_peak_pct') return r.item.births_from_peak_pct;
      if (sortKey === 'net_migration_wan') return r.item.net_migration_wan;
      return r.viewBirths;
    }, sortDir);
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
    var housingCities = (opts.housingBrief && opts.housingBrief.cities) || {};

    var list = (Array.isArray(cities) ? cities : []).map(function (c) {
      var h = housingCities[c.city] || null;
      var housingYoy = h && Number.isFinite(h.yoy) ? h.yoy : null;
      var housingDd = h && Number.isFinite(h.dd5y) ? h.dd5y : null;
      var hQuad = classifyCityHousingQuadrant(c.delta_1y, housingYoy);
      var stats = computeCityRangeStats(c, years, startIdx, endIdx);
      var idx = yearIdx >= 0 ? yearIdx : years.indexOf(c.latest_year);
      if (idx < 0) idx = years.length - 1;
      var viewYear = years[idx];
      var viewPop = c.population ? c.population[idx] : c.latest_pop;
      var viewDelta = c.annual_deltas ? c.annual_deltas[idx] : c.delta_1y;
      return {
        item: c, stats: stats, viewYear: viewYear, viewPop: viewPop, viewDelta: viewDelta,
        housing: h, housingYoy: housingYoy, housingDd: housingDd, housingQuad: hQuad
      };
    }).filter(function (rec) {
      var c = rec.item;
      if (filter === 'watchlist') {
        if (!watchSet.has(c.city)) return false;
      } else if (filter === 'tier1') {
        if (c.tier !== 'tier1') return false;
      } else if (HOUSING_QUAD_META[filter]) {
        if (rec.housingQuad !== filter) return false;
      } else if (filter !== 'all') {
        if (c.region !== filter) return false;
      }
      if (query) {
        var prov = getProvinceForCity(c.city) || '';
        var hay = (c.city + ' ' + c.region + ' ' + (c.tier_label || '') + ' ' + prov).toLowerCase();
        if (hay.indexOf(query) === -1) return false;
      }
      return true;
    });

    return sortNullsLast(list, function (r) {
      if (sortKey === 'view_pop') return r.viewPop;
      if (sortKey === 'view_delta') return r.viewDelta;
      if (sortKey === 'net_migration') return r.item.net_migration;
      if (sortKey === 'housing_yoy') return r.housingYoy;
      if (sortKey === 'urbanization_rate') return r.item.urbanization_rate;
      return r.viewDelta;
    }, sortDir);
  }

  // ==================== SVG 图表构建纯函数 ====================
  function buildSparklineSvg(values) {
    var nums = (Array.isArray(values) ? values : []).filter(Number.isFinite);
    if (nums.length < 2) return '<span class="hs-muted">—</span>';
    var min = Math.min.apply(null, nums);
    var max = Math.max.apply(null, nums);
    var span = max - min || 1;
    var w = 78, h = 22, pad = 2;
    var pts = nums.map(function (v, i) {
      var x = pad + (i / (nums.length - 1)) * (w - pad * 2);
      var y = h - pad - ((v - min) / span) * (h - pad * 2);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    var up = nums[nums.length - 1] >= nums[0];
    var stroke = up ? '#DC2626' : '#059669';
    return '<svg class="hs-spark" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">' +
      '<polyline fill="none" stroke="' + stroke + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" points="' + pts + '"/>' +
    '</svg>';
  }

  function buildDualSeriesBarLineSvg(years, bars, lineVals, opts) {
    if (!years || years.length < 2) return '<div class="hs-chart-empty">区间数据不足</div>';
    var w = 820, h = 264, padL = 56, padR = 68, padT = 22, padB = 34;
    var plotW = w - padL - padR, plotH = h - padT - padB;
    var n = years.length;
    var validBars = bars.filter(Number.isFinite);
    var validLine = lineVals.filter(Number.isFinite);
    var maxBar = validBars.length ? Math.max.apply(null, validBars) * 1.15 : 100;
    var minLine = validLine.length ? Math.min.apply(null, validLine) : 0;
    var maxLine = validLine.length ? Math.max.apply(null, validLine) : 10;
    var linePad = (maxLine - minLine) * 0.16 || 1;
    var yLMin = Math.max(0, minLine - linePad);
    var yLMax = maxLine + linePad;
    var stepX = plotW / n;
    var barW = Math.min(34, stepX * 0.46);
    var barColor = (opts && opts.barColor) || '#2463EB';
    var lineColor = (opts && opts.lineColor) || '#D97706';
    var leftUnit = (opts && opts.leftUnit) || '万';
    var rightUnit = (opts && opts.rightUnit) || '‰';
    var hitboxAttr = (opts && opts.hitboxAttr) || 'data-pb-focus-hitbox';
    var hoverIdx = opts && opts.hoverIdx != null ? opts.hoverIdx : null;

    var grid = '', barRects = '', linePts = [], lineDots = '', xLabels = '';
    for (var g = 0; g <= 3; g += 1) {
      var gy = padT + (g / 3) * plotH;
      var lv = maxBar * (1 - g / 3);
      var rv = yLMax - (g / 3) * (yLMax - yLMin);
      grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3 3"/>';
      grid += '<text x="' + (padL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="var(--muted)" font-family="var(--mono)">' + lv.toFixed(lv >= 100 ? 0 : 1) + leftUnit + '</text>';
      if (validLine.length) {
        grid += '<text x="' + (w - padR + 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="start" font-size="11" fill="' + lineColor + '" font-family="var(--mono)">' + rv.toFixed(rv >= 100 ? 0 : 1) + rightUnit + '</text>';
      }
    }

    for (var i = 0; i < n; i += 1) {
      var cx = padL + stepX * i + stepX / 2;
      if (Number.isFinite(bars[i])) {
        var bh = Math.max(2, (bars[i] / maxBar) * plotH);
        var by = padT + plotH - bh;
        var opacity = hoverIdx === i ? '0.92' : '0.42';
        barRects += '<rect x="' + (cx - barW / 2).toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="4" fill="' + barColor + '" fill-opacity="' + opacity + '"/>';
      }
      if (Number.isFinite(lineVals[i])) {
        var ly = padT + (1 - (lineVals[i] - yLMin) / (yLMax - yLMin || 1)) * plotH;
        linePts.push(cx.toFixed(1) + ',' + ly.toFixed(1));
        lineDots += '<circle cx="' + cx.toFixed(1) + '" cy="' + ly.toFixed(1) + '" r="' + (hoverIdx === i ? '5.5' : '3.8') + '" fill="' + lineColor + '" stroke="var(--surface)" stroke-width="1.6"/>';
        if (opts && opts.showLineLabels && (i === 0 || i === n - 1 || i === hoverIdx || (i > 0 && i < n - 1 && ((lineVals[i] > lineVals[i - 1] && lineVals[i] >= lineVals[i + 1]) || (lineVals[i] < lineVals[i - 1] && lineVals[i] <= lineVals[i + 1]))))) {
          var lblVal = lineVals[i] >= 100 ? lineVals[i].toFixed(0) : lineVals[i].toFixed(1);
          lineDots += '<text x="' + cx.toFixed(1) + '" y="' + Math.max(padT + 10, ly - 8).toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="600" fill="' + lineColor + '" font-family="var(--mono)">' + lblVal + '</text>';
        }
      }
      xLabels += '<text x="' + cx.toFixed(1) + '" y="' + (h - 10) + '" text-anchor="middle" font-size="11" fill="var(--muted)" font-family="var(--mono)">' + years[i] + '</text>';
    }

    var guide = '';
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
      var gx = padL + stepX * hoverIdx + stepX / 2;
      guide = '<line x1="' + gx.toFixed(1) + '" y1="' + padT + '" x2="' + gx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--ink-soft)" stroke-dasharray="3 3" stroke-opacity="0.5"/>';
    }

    return '<svg class="hs-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="新生儿与领先指标走势">' +
      grid + barRects +
      (linePts.length >= 2 ? '<polyline fill="none" stroke="' + lineColor + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" points="' + linePts.join(' ') + '"/>' : '') +
      lineDots + guide + xLabels +
      '<rect ' + hitboxAttr + ' x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + plotH + '" fill="transparent" style="cursor:crosshair"/>' +
    '</svg>';
  }

  function buildPopDeltaComboSvg(years, popVals, deltas, hoverIdx, hitboxAttr) {
    if (!years || years.length < 2) return '<div class="hs-chart-empty">区间数据不足</div>';
    var w = 820, h = 264, padL = 62, padR = 50, padT = 22, padB = 34;
    var plotW = w - padL - padR, plotH = h - padT - padB;
    var n = years.length;
    var validPop = popVals.filter(Number.isFinite);
    if (validPop.length < 2) return '<div class="hs-chart-empty">常住人口数据不足</div>';
    var minP = Math.min.apply(null, validPop), maxP = Math.max.apply(null, validPop);
    var pPad = (maxP - minP) * 0.16 || Math.max(10, maxP * 0.02);
    var yMin = minP - pPad, yMax = maxP + pPad;
    var validD = deltas.filter(Number.isFinite);
    var maxAbsD = validD.length ? Math.max.apply(null, validD.map(Math.abs)) * 1.3 : 10;
    if (maxAbsD === 0) maxAbsD = 10;

    var stepX = plotW / n;
    var barW = Math.min(26, stepX * 0.36);
    var zeroY = padT + plotH * 0.72;
    var barMaxH = plotH * 0.25;

    var grid = '', bars = '', pts = [], dots = '', xLabels = '';
    for (var g = 0; g <= 3; g += 1) {
      var gy = padT + (g / 3) * plotH;
      var pv = yMax - (g / 3) * (yMax - yMin);
      grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3 3"/>';
      grid += '<text x="' + (padL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="var(--muted)" font-family="var(--mono)">' + pv.toFixed(pv >= 1000 ? 0 : 1) + '</text>';
    }

    for (var i = 0; i < n; i += 1) {
      var cx = padL + stepX * i + stepX / 2;
      if (Number.isFinite(deltas[i])) {
        var bh = Math.max(2, (Math.abs(deltas[i]) / maxAbsD) * barMaxH);
        var by = deltas[i] >= 0 ? zeroY - bh : zeroY;
        var bc = deltas[i] >= 0 ? '#DC2626' : '#059669';
        bars += '<rect x="' + (cx - barW / 2).toFixed(1) + '" y="' + by.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + bh.toFixed(1) + '" rx="3" fill="' + bc + '" fill-opacity="' + (hoverIdx === i ? '0.82' : '0.35') + '"/>';
      }
      if (Number.isFinite(popVals[i])) {
        var py = padT + (1 - (popVals[i] - yMin) / (yMax - yMin || 1)) * plotH;
        pts.push(cx.toFixed(1) + ',' + py.toFixed(1));
        dots += '<circle cx="' + cx.toFixed(1) + '" cy="' + py.toFixed(1) + '" r="' + (hoverIdx === i ? '5' : '3.2') + '" fill="#2463EB" stroke="var(--surface)" stroke-width="1.5"/>';
      }
      xLabels += '<text x="' + cx.toFixed(1) + '" y="' + (h - 10) + '" text-anchor="middle" font-size="11" fill="var(--muted)" font-family="var(--mono)">' + years[i] + '</text>';
    }

    var guide = '';
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
      var gx = padL + stepX * hoverIdx + stepX / 2;
      guide = '<line x1="' + gx.toFixed(1) + '" y1="' + padT + '" x2="' + gx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--ink-soft)" stroke-dasharray="3 3" stroke-opacity="0.5"/>';
    }

    return '<svg class="hs-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="常住人口与年增量组合图">' +
      grid + bars +
      '<polyline fill="none" stroke="#2463EB" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="' + pts.join(' ') + '"/>' +
      dots + guide + xLabels +
      '<rect ' + (hitboxAttr || 'data-pp-focus-hitbox') + ' x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + plotH + '" fill="transparent" style="cursor:crosshair"/>' +
    '</svg>';
  }

  function buildMultiLineSvg(years, seriesList, hoverIdx, unit, hitboxAttr) {
    if (!years || years.length < 2 || !seriesList || !seriesList.length) return '';
    var w = 820, h = 248, padL = 54, padR = 22, padT = 18, padB = 30;
    var plotW = w - padL - padR, plotH = h - padT - padB;
    var allVals = [];
    seriesList.forEach(function (s) {
      s.values.forEach(function (v) { if (Number.isFinite(v)) allVals.push(v); });
    });
    if (!allVals.length) return '';
    var min = Math.min.apply(null, allVals), max = Math.max.apply(null, allVals);
    var pad = (max - min) * 0.12 || 2;
    var yMin = min - pad, yMax = max + pad;
    var n = years.length;
    var xOf = function (i) { return padL + (i / (n - 1)) * plotW; };
    var yOf = function (v) { return padT + (1 - (v - yMin) / (yMax - yMin || 1)) * plotH; };

    var grid = '', xLabels = '', lines = '';
    for (var g = 0; g <= 3; g += 1) {
      var gy = padT + (g / 3) * plotH;
      var gv = yMax - (g / 3) * (yMax - yMin);
      grid += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3 3"/>';
      grid += '<text x="' + (padL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="var(--muted)" font-family="var(--mono)">' + gv.toFixed(gv >= 100 ? 0 : 1) + (unit || '') + '</text>';
    }
    for (var xi = 0; xi < n; xi += 1) {
      xLabels += '<text x="' + xOf(xi).toFixed(1) + '" y="' + (h - 8) + '" text-anchor="middle" font-size="11" fill="var(--muted)" font-family="var(--mono)">' + years[xi] + '</text>';
    }

    seriesList.forEach(function (s) {
      var pts = [];
      s.values.forEach(function (v, idx) {
        if (Number.isFinite(v)) pts.push(xOf(idx).toFixed(1) + ',' + yOf(v).toFixed(1));
      });
      if (pts.length >= 2) {
        lines += '<polyline fill="none" stroke="' + s.color + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="' + pts.join(' ') + '"/>';
      }
      if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n && Number.isFinite(s.values[hoverIdx])) {
        lines += '<circle cx="' + xOf(hoverIdx).toFixed(1) + '" cy="' + yOf(s.values[hoverIdx]).toFixed(1) + '" r="4.5" fill="' + s.color + '" stroke="var(--surface)" stroke-width="1.5"/>';
      }
    });

    var guide = '';
    if (hoverIdx !== null && hoverIdx >= 0 && hoverIdx < n) {
      var gx = xOf(hoverIdx);
      guide = '<line x1="' + gx.toFixed(1) + '" y1="' + padT + '" x2="' + gx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--ink-soft)" stroke-dasharray="3 3" stroke-opacity="0.5"/>';
    }

    return '<svg class="hs-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="多地区对比走势图">' +
      grid + lines + guide + xLabels +
      '<rect ' + (hitboxAttr || 'data-compare-hitbox') + ' x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + plotH + '" fill="transparent" style="cursor:crosshair"/>' +
    '</svg>';
  }

  function formatHubBriefText(tab, provData, cityData, focusObj, stats) {
    if (tab === 'births') {
      var nat = provData.national;
      var lines = [
        '【中国新生人口与结婚趋势速报 · ' + provData.as_of + '】',
        '全国大盘：' + nat.latest_year + '年新生 ' + nat.latest_births + ' 万（出生率 ' + nat.latest_birth_rate + '‰，较' + nat.births_peak_year + '峰值 ' + formatSignedPct(nat.births_from_peak_pct, 1) + '）；全国结婚登记 ' + nat.latest_marriages + ' 万对（' + formatSignedPct(nat.marriages_pct_1y, 1) + '）。',
        '当前聚焦【' + focusObj.province + '】：' + focusObj.latest_year + '年新生 ' + formatWan(focusObj.latest_births, 1) + '，出生率 ' + formatPermille(focusObj.latest_birth_rate, false) + '，距峰值 ' + formatSignedPct(focusObj.births_from_peak_pct, 1) + '。'
      ];
      if (stats && stats.years.length >= 2) {
        lines.push('所选区间（' + stats.years[0] + '–' + stats.years[stats.years.length - 1] + '）：累计新生 ' + formatWan(stats.range_births_sum, 1) + '。');
      }
      return lines.join('\n');
    }
    if (tab === 'provinces') {
      var q = provData.summary.quadrant_counts || {};
      return [
        '【中国 31 省人口与增长四象限速报 · ' + provData.as_of + '】',
        '31省格局：双轮扩容 ' + (q.dual_growth || 0) + ' 省 · 抢人托底 ' + (q.migration_driven || 0) + ' 省 · 生多外流 ' + (q.natural_outflow || 0) + ' 省 · 双重收缩 ' + (q.dual_shrink || 0) + ' 省。',
        '当前聚焦【' + focusObj.province + '】：常住人口 ' + formatWan(focusObj.latest_pop, 0) + '，年增减 ' + formatSignedWan(focusObj.pop_delta_1y, 0) + '，自然增长率 ' + formatPermille(focusObj.latest_natural_rate, true) + (focusObj.growth_quadrant_label ? '（' + focusObj.growth_quadrant_label + '）' : '') + '。'
      ].join('\n');
    }
    return [
      '【重点城市人口与人房速报 · ' + cityData.as_of + '】',
      '36 城格局：正增长 ' + cityData.summary.growing_count + ' 城 / 缩量 ' + cityData.summary.shrinking_count + ' 城。',
      '当前聚焦【' + focusObj.city + '】：常住人口 ' + formatWan(focusObj.latest_pop, 1) + '，年增量 ' + formatSignedWan(focusObj.delta_1y, 2) + '，外来净流入 ' + formatSignedWan(focusObj.net_migration, 2) + '，城镇化率 ' + (Number.isFinite(focusObj.urbanization_rate) ? focusObj.urbanization_rate.toFixed(1) + '%' : '—') + '。'
    ].join('\n');
  }

  function initPopulationHub(rootEl) {
    var provEl = document.getElementById('province-population-data');
    var cityEl = document.getElementById('city-population-data');
    var housingEl = document.getElementById('housing-brief-data');
    if (!provEl || !cityEl) return;

    var provData, cityData, housingBrief;
    try {
      provData = JSON.parse(provEl.textContent);
      cityData = JSON.parse(cityEl.textContent);
      housingBrief = housingEl ? JSON.parse(housingEl.textContent) : { as_of: '', cities: {} };
    } catch (err) {
      return;
    }

    var provYears = provData.years || [];
    var cityYears = cityData.years || [];
    var provinces = provData.provinces || [];
    var cities = cityData.cities || [];
    var national = provData.national;

    var provMap = new Map();
    provMap.set('全国', national);
    provinces.forEach(function (p) { provMap.set(p.province, p); });

    var cityMap = new Map();
    cities.forEach(function (c) { cityMap.set(c.city, c); });

    var route = parseInitialRoute(window.location.search);

    var state = {
      tab: route.tab,
      rangeKey: 'all',
      // 共享窗口索引按当前数据集动态计算
      provStartIdx: 0,
      provEndIdx: provYears.length - 1,
      cityStartIdx: 0,
      cityEndIdx: cityYears.length - 1,

      // 新生儿视图状态
      pbFocus: route.province && provMap.has(route.province) ? route.province : '全国',
      pbChartMode: 'marriage',
      pbFilter: 'all',
      pbQuery: '',
      pbSortKey: 'view_births',
      pbSortDir: 'desc',
      pbTableYear: 'latest',
      pbCompare: [],
      pbHoverIdx: null,
      pbCompareMetric: 'births',
      pbCompareHoverIdx: null,

      // 31省人口视图状态
      ppFocus: route.province && provMap.has(route.province) ? route.province : '广东',
      ppFilter: 'all',
      ppQuery: '',
      ppSortKey: 'view_pop_delta',
      ppSortDir: 'desc',
      ppTableYear: 'latest',
      ppCompare: [],
      ppHoverIdx: null,
      ppCompareHoverIdx: null,

      // 36城人口视图状态
      cpFocus: route.city && cityMap.has(route.city) ? route.city : '深圳',
      cpFilter: 'all',
      cpQuery: '',
      cpSortKey: 'view_delta',
      cpSortDir: 'desc',
      cpTableYear: 'latest',
      cpCompare: [],
      cpHoverIdx: null,
      cpCompareHoverIdx: null,

      provWatchlist: loadStorageList(PROV_WATCH_KEY, ['广东', '河南', '山东', '浙江']),
      cityWatchlist: loadStorageList(CITY_WATCH_KEY, ['北京', '上海', '深圳', '杭州'])
    };

    var startSelect = rootEl.querySelector('[data-pop-start-year]');
    var endSelect = rootEl.querySelector('[data-pop-end-year]');
    var metaTextEl = rootEl.querySelector('[data-pop-meta-text]');
    var copyBtn = rootEl.querySelector('[data-pop-copy-brief]');
    var copyLabel = rootEl.querySelector('[data-pop-copy-label]');

    function activeYears() { return state.tab === 'cities' ? cityYears : provYears; }
    function activeStartIdx() { return state.tab === 'cities' ? state.cityStartIdx : state.provStartIdx; }
    function activeEndIdx() { return state.tab === 'cities' ? state.cityEndIdx : state.provEndIdx; }

    function syncUrl(replace) {
      if (!window.history || !window.history.replaceState) return;
      var params = new URLSearchParams();
      params.set('tab', state.tab);
      if (state.tab === 'births' && state.pbFocus !== '全国') params.set('province', state.pbFocus);
      if (state.tab === 'provinces' && state.ppFocus !== '全国') params.set('province', state.ppFocus);
      if (state.tab === 'cities' && state.cpFocus) params.set('city', state.cpFocus);
      var nextUrl = window.location.pathname + '?' + params.toString();
      if (replace) window.history.replaceState(null, '', nextUrl);
      else window.history.pushState(null, '', nextUrl);
    }

    function syncTopbar() {
      var yrs = activeYears();
      var sIdx = activeStartIdx();
      var eIdx = activeEndIdx();
      startSelect.innerHTML = yrs.map(function (y, i) { return '<option value="' + i + '">' + y + '年</option>'; }).join('');
      endSelect.innerHTML = yrs.map(function (y, i) { return '<option value="' + i + '">' + y + '年</option>'; }).join('');
      startSelect.value = String(sIdx);
      endSelect.value = String(eIdx);

      if (metaTextEl) {
        if (state.tab === 'births') {
          metaTextEl.textContent = provYears[0] + '–' + provData.as_of + ' · 全国与 31 省 · 国家统计年鉴与民政部口径';
        } else if (state.tab === 'provinces') {
          metaTextEl.textContent = provYears[0] + '–' + provData.as_of + ' · 内地 31 省 · 常住人口与增长驱动四象限';
        } else {
          metaTextEl.textContent = cityYears[0] + '–' + cityData.as_of + ' · 36 个重点城市 · 统计公报与 70 城房价联动';
        }
      }

      rootEl.querySelectorAll('[data-pop-tab]').forEach(function (btn) {
        var active = btn.getAttribute('data-pop-tab') === state.tab;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
      rootEl.querySelectorAll('[data-pop-panel]').forEach(function (panel) {
        panel.hidden = panel.getAttribute('data-pop-panel') !== state.tab;
      });
    }

    function populateStaticSelectors() {
      var provOptions = '<option value="全国">全国（内地 31 省合计）</option>' +
        provinces.map(function (p) { return '<option value="' + escapeHtml(p.province) + '">' + escapeHtml(p.province) + ' · ' + escapeHtml(p.region) + '</option>'; }).join('');
      var pbSel = rootEl.querySelector('[data-pb-focus-select]');
      var ppSel = rootEl.querySelector('[data-pp-focus-select]');
      if (pbSel) pbSel.innerHTML = provOptions;
      if (ppSel) ppSel.innerHTML = provOptions;

      var cpSel = rootEl.querySelector('[data-cp-focus-select]');
      if (cpSel) {
        cpSel.innerHTML = cities.map(function (c) {
          return '<option value="' + escapeHtml(c.city) + '">' + escapeHtml(c.city) + ' · ' + escapeHtml(c.region) + '</option>';
        }).join('');
      }

      var provYearOpts = '<option value="latest">最新（' + provData.as_of + '）</option>' +
        provYears.slice().reverse().map(function (y) { return '<option value="' + y + '">' + y + '年</option>'; }).join('');
      var pbYr = rootEl.querySelector('[data-pb-table-year]');
      var ppYr = rootEl.querySelector('[data-pp-table-year]');
      if (pbYr) pbYr.innerHTML = provYearOpts;
      if (ppYr) ppYr.innerHTML = provYearOpts;

      var cityYearOpts = '<option value="latest">最新（' + cityData.as_of + '）</option>' +
        cityYears.slice().reverse().map(function (y) { return '<option value="' + y + '">' + y + '年</option>'; }).join('');
      var cpYr = rootEl.querySelector('[data-cp-table-year]');
      if (cpYr) cpYr.innerHTML = cityYearOpts;
    }

    function bindChartHover(canvasEl, hitboxSelector, count, onChange) {
      var hitbox = canvasEl.querySelector(hitboxSelector);
      if (!hitbox || count < 2) return;
      hitbox.addEventListener('mousemove', function (e) {
        var rect = hitbox.getBoundingClientRect();
        if (!rect.width) return;
        var ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        var idx = Math.min(count - 1, Math.max(0, Math.floor(ratio * count)));
        onChange(idx);
      });
      hitbox.addEventListener('mouseleave', function () { onChange(null); });
    }

    // ==================== 视图一：新生儿渲染 ====================
    function renderBirthsFocus() {
      var item = provMap.get(state.pbFocus) || national;
      var isNat = item.province === '全国';
      var stats = computeProvinceRangeStats(item, provYears, state.provStartIdx, state.provEndIdx);

      var sel = rootEl.querySelector('[data-pb-focus-select]');
      if (sel) sel.value = item.province;

      var starBtn = rootEl.querySelector('[data-pb-focus-star]');
      if (starBtn) {
        starBtn.hidden = isNat;
        var starred = state.provWatchlist.indexOf(item.province) >= 0;
        starBtn.textContent = starred ? '★' : '☆';
        starBtn.classList.toggle('is-starred', starred);
      }

      var srcLink = rootEl.querySelector('[data-pb-source-link]');
      if (srcLink) {
        var url = safeUrl(item.source_url);
        srcLink.hidden = !url;
        if (url) srcLink.setAttribute('href', url);
      }

      var quickEl = rootEl.querySelector('[data-pb-quick-list]');
      if (quickEl) {
        quickEl.innerHTML = QUICK_PROVINCES.map(function (name) {
          return '<button type="button" class="hs-quick-chip' + (name === item.province ? ' is-active' : '') + '" data-pb-quick="' + escapeHtml(name) + '">' + escapeHtml(name) + '</button>';
        }).join('');
      }

      // 周期与学龄映射提示条
      var peakWave = computeSchoolWave(item.births_peak_year || 2016);
      var latestWave = computeSchoolWave(item.latest_year);
      var insightEl = rootEl.querySelector('[data-pb-insight-bar]');
      if (insightEl) {
        var leftMsg = isNat
          ? '<span><strong>全国生育领先信号</strong>：' + item.latest_year + '年结婚登记 <b>' + item.latest_marriages + ' 万对</b>（<b class="' + trendClass(item.marriages_pct_1y) + '">' + formatSignedPct(item.marriages_pct_1y, 1) + '</b>），领先新生儿约 1–2 年；Top 5 生娃大省集中度 CR5 达 <b>' + provData.summary.cr5_births_share_pct + '%</b>。</span>'
          : '<span><strong>' + escapeHtml(item.province) + '生育周期</strong>：' + item.latest_year + '年出生 <b>' + formatWan(item.latest_births, 1) + '</b>，占全国 <b>' + (item.births_share_pct || '—') + '%</b>，较 ' + (item.births_peak_year || '—') + ' 峰值回撤 <b class="' + trendClass(item.births_from_peak_pct) + '">' + formatSignedPct(item.births_from_peak_pct, 1) + '</b>。</span>';
        var pills = '<span class="cp-mig-pills">' +
          '<span class="cp-mig-pill">峰值波峰(' + peakWave.birth_year + ') → <b>' + peakWave.primary_school_year + '年小学入学峰</b></span>' +
          '<span class="cp-mig-pill">当年出生(' + latestWave.birth_year + ') → <b>' + latestWave.kindergarten_year + '入园 / ' + latestWave.primary_school_year + '小学</b></span>' +
        '</span>';
        insightEl.innerHTML = leftMsg + pills;
      }

      var kpisEl = rootEl.querySelector('[data-pb-focus-kpis]');
      if (kpisEl) {
        var fourthKpi = isNat
          ? '<div class="hs-kpi"><span class="hs-kpi__label">' + item.latest_year + ' 结婚登记（领先指标）</span><strong class="hs-kpi__val" style="color:#D97706">' + (Number.isFinite(item.latest_marriages) ? item.latest_marriages.toFixed(1) + ' 万对' : '—') + '</strong><span class="hs-kpi__sub ' + trendClass(item.marriages_pct_1y) + '">较上年 ' + formatSignedPct(item.marriages_pct_1y, 1) + ' · 距峰值 ' + formatSignedPct(item.marriages_from_peak_pct, 1) + '</span></div>'
          : '<div class="hs-kpi"><span class="hs-kpi__label">所选区间累计新生</span><strong class="hs-kpi__val">' + formatWan(stats.range_births_sum, 0) + '</strong><span class="hs-kpi__sub">' + stats.years[0] + '–' + stats.years[stats.years.length - 1] + ' 年合计</span></div>';
        kpisEl.innerHTML =
          '<div class="hs-kpi"><span class="hs-kpi__label">' + item.latest_year + ' 新生人口</span><strong class="hs-kpi__val">' + formatWan(item.latest_births, 1) + '</strong><span class="hs-kpi__sub ' + trendClass(item.births_delta_1y) + '">较上年 ' + formatSignedWan(item.births_delta_1y, 1) + '</span></div>' +
          '<div class="hs-kpi"><span class="hs-kpi__label">人口出生率</span><strong class="hs-kpi__val">' + formatPermille(item.latest_birth_rate, false) + '</strong><span class="hs-kpi__sub ' + trendClass(item.latest_natural_rate) + '">自然增长率 ' + formatPermille(item.latest_natural_rate, true) + '</span></div>' +
          '<div class="hs-kpi"><span class="hs-kpi__label">距峰值（' + (item.births_peak_year || '—') + '）回撤</span><strong class="hs-kpi__val ' + trendClass(item.births_from_peak_pct) + '">' + formatSignedPct(item.births_from_peak_pct, 1) + '</strong><span class="hs-kpi__sub">峰值 ' + formatWan(item.births_peak, 1) + '</span></div>' +
          fourthKpi;
      }

      var modeGroup = rootEl.querySelector('[data-pb-mode-group]');
      if (modeGroup) modeGroup.hidden = !isNat;
      var useMarriage = isNat && state.pbChartMode === 'marriage';

      var legendEl = rootEl.querySelector('[data-pb-focus-legend]');
      if (legendEl) {
        legendEl.innerHTML = useMarriage
          ? '<span><i style="background:#2463EB"></i>新生人口（万人）</span><span><i style="background:#D97706"></i>结婚登记（万对 · 领先指标）</span>'
          : '<span><i style="background:#2463EB"></i>新生人口（万人）</span><span><i style="background:#D97706"></i>出生率（‰）</span>';
      }

      var chartEl = rootEl.querySelector('[data-pb-focus-chart]');
      var readoutEl = rootEl.querySelector('[data-pb-focus-readout]');
      var lineSeries = useMarriage ? stats.marriages : stats.birthRate;
      chartEl.innerHTML = buildDualSeriesBarLineSvg(stats.years, stats.births, lineSeries, {
        barColor: '#2463EB',
        lineColor: '#D97706',
        leftUnit: '万',
        rightUnit: useMarriage ? '万对' : '‰',
        showLineLabels: useMarriage,
        hitboxAttr: 'data-pb-focus-hitbox',
        hoverIdx: state.pbHoverIdx
      });

      var hi = state.pbHoverIdx != null && state.pbHoverIdx < stats.years.length ? state.pbHoverIdx : stats.years.length - 1;
      var yr = stats.years[hi];
      var bVal = stats.births[hi];
      var lVal = lineSeries[hi];
      var wave = computeSchoolWave(yr);
      if (readoutEl) {
        readoutEl.innerHTML = '<strong>' + yr + '年</strong> · 新生 <b>' + formatWan(bVal, 1) + '</b> · ' +
          (useMarriage ? '结婚 <b>' + (Number.isFinite(lVal) ? lVal.toFixed(1) + ' 万对' : '—') + '</b>' : '出生率 <b>' + formatPermille(lVal, false) + '</b>') +
          ' · 对应 <b>' + wave.primary_school_year + '年</b>小学入学';
      }

      bindChartHover(chartEl, '[data-pb-focus-hitbox]', stats.years.length, function (idx) {
        if (idx !== state.pbHoverIdx) {
          state.pbHoverIdx = idx;
          renderBirthsFocus();
        }
      });
    }

    function renderBirthsOverview() {
      var el = rootEl.querySelector('[data-pb-overview]');
      if (!el) return;
      var sum = provData.summary || {};
      var topBirthsHtml = (sum.top_births || []).map(function (p, i) {
        return '<button type="button" class="cp-rank-item" data-pb-jump="' + escapeHtml(p.province) + '">' +
          '<strong>' + (i + 1) + '. ' + escapeHtml(p.province) + '</strong>' +
          '<span>' + p.latest_births.toFixed(1) + ' 万 <em class="pp-rank-muted">(' + p.births_share_pct + '%)</em></span>' +
        '</button>';
      }).join('');

      var topRateHtml = (sum.top_birth_rate || []).map(function (p, i) {
        return '<button type="button" class="cp-rank-item" data-pb-jump="' + escapeHtml(p.province) + '">' +
          '<strong>' + (i + 1) + '. ' + escapeHtml(p.province) + '</strong>' +
          '<span class="is-up">' + p.latest_birth_rate.toFixed(2) + '‰ <em class="pp-rank-muted">(' + p.latest_births.toFixed(1) + '万)</em></span>' +
        '</button>';
      }).join('');

      var byResilience = provinces.filter(function (p) { return Number.isFinite(p.births_from_peak_pct); })
        .slice().sort(function (a, b) { return b.births_from_peak_pct - a.births_from_peak_pct; });
      var resilienceHtml = byResilience.slice(0, 3).concat(byResilience.slice(-2)).map(function (p) {
        return '<button type="button" class="cp-rank-item" data-pb-jump="' + escapeHtml(p.province) + '">' +
          '<strong>' + escapeHtml(p.province) + '</strong>' +
          '<span class="' + (p.births_from_peak_pct > -45 ? 'is-up' : 'is-down') + '">' + formatSignedPct(p.births_from_peak_pct, 1) + '</span>' +
        '</button>';
      }).join('');

      el.innerHTML =
        '<article class="cp-rank-card"><h3>生娃大省 Top 5（CR5 ' + (sum.cr5_births_share_pct || '—') + '%）</h3><div class="cp-rank-list">' + topBirthsHtml + '</div></article>' +
        '<article class="cp-rank-card"><h3>高出生率 Top 5（≥7‰ 共 ' + (sum.birth_rate_over_7_count || 0) + ' 省）</h3><div class="cp-rank-list">' + topRateHtml + '</div></article>' +
        '<article class="cp-rank-card"><h3>距峰值回撤：最抗跌 vs 降幅最大</h3><div class="cp-rank-list">' + resilienceHtml + '</div></article>';
    }

    function renderBirthsCompare() {
      var sec = rootEl.querySelector('[data-pb-compare-section]');
      if (!sec) return;
      if (!state.pbCompare.length) { sec.hidden = true; return; }
      sec.hidden = false;
      var subYears = provYears.slice(state.provStartIdx, state.provEndIdx + 1);
      var metric = state.pbCompareMetric;
      var unit = metric === 'births' ? '万' : '‰';
      var seriesList = state.pbCompare.map(function (name, idx) {
        var p = provMap.get(name);
        if (!p) return null;
        return {
          name: name,
          color: LINE_PALETTE[idx % LINE_PALETTE.length],
          values: (metric === 'births' ? p.births : p.birth_rate).slice(state.provStartIdx, state.provEndIdx + 1)
        };
      }).filter(Boolean);

      rootEl.querySelector('[data-pb-compare-legend]').innerHTML = seriesList.map(function (s) {
        return '<span class="hs-legend-chip"><i style="background:' + s.color + '"></i>' + escapeHtml(s.name) + '</span>';
      }).join('');

      var chartEl = rootEl.querySelector('[data-pb-compare-chart]');
      chartEl.innerHTML = buildMultiLineSvg(subYears, seriesList, state.pbCompareHoverIdx, unit, 'data-pb-compare-hitbox');

      var hi = state.pbCompareHoverIdx != null && state.pbCompareHoverIdx < subYears.length ? state.pbCompareHoverIdx : subYears.length - 1;
      rootEl.querySelector('[data-pb-compare-readout]').innerHTML = '<strong>' + subYears[hi] + '年</strong> · ' +
        seriesList.map(function (s) {
          var v = s.values[hi];
          var txt = Number.isFinite(v) ? (metric === 'births' ? v.toFixed(1) + '万' : v.toFixed(2) + '‰') : '—';
          return '<span style="color:' + s.color + '">' + escapeHtml(s.name) + ' <b>' + txt + '</b></span>';
        }).join(' · ');

      bindChartHover(chartEl, '[data-pb-compare-hitbox]', subYears.length, function (idx) {
        if (idx !== state.pbCompareHoverIdx) {
          state.pbCompareHoverIdx = idx;
          renderBirthsCompare();
        }
      });
    }

    function renderBirthsTable() {
      var rows = filterAndSortProvinces(provinces, {
        filter: state.pbFilter, query: state.pbQuery, sortKey: state.pbSortKey, sortDir: state.pbSortDir,
        watchlist: state.provWatchlist, years: provYears, startIdx: state.provStartIdx, endIdx: state.provEndIdx,
        tableYear: state.pbTableYear, national: national
      });
      var tbody = rootEl.querySelector('[data-pb-tbody]');
      var empty = rootEl.querySelector('[data-pb-empty]');
      if (empty) empty.hidden = rows.length > 0;
      if (tbody) {
        tbody.innerHTML = rows.map(function (rec) {
          var p = rec.item;
          var checked = state.pbCompare.indexOf(p.province) >= 0;
          var starred = state.provWatchlist.indexOf(p.province) >= 0;
          var focused = state.pbFocus === p.province;
          return '<tr class="' + (focused ? 'is-focused' : '') + '">' +
            '<td class="hs-col-act"><input type="checkbox" aria-label="对比 ' + escapeHtml(p.province) + '" data-pb-compare="' + escapeHtml(p.province) + '"' + (checked ? ' checked' : '') + '></td>' +
            '<td class="hs-col-star"><button type="button" class="hs-star-btn' + (starred ? ' is-starred' : '') + '" data-prov-star="' + escapeHtml(p.province) + '" aria-label="收藏 ' + escapeHtml(p.province) + '">' + (starred ? '★' : '☆') + '</button></td>' +
            '<td class="hs-col-city"><button type="button" class="hs-city-btn" data-pb-focus="' + escapeHtml(p.province) + '"><strong>' + escapeHtml(p.province) + '</strong><span class="hs-tier-badge">' + escapeHtml(p.region) + '</span></button></td>' +
            '<td class="hs-col-num hs-mono">' + rec.viewYear + '</td>' +
            '<td class="hs-col-num hs-mono"><strong>' + (Number.isFinite(rec.viewBirths) ? rec.viewBirths.toFixed(1) : '—') + '</strong></td>' +
            '<td class="hs-col-num hs-mono">' + formatPermille(rec.viewBirthRate, false) + '</td>' +
            '<td class="hs-col-num hs-mono ' + trendClass(p.births_from_peak_pct) + '">' + formatSignedPct(p.births_from_peak_pct, 1) + '</td>' +
            '<td class="hs-col-num hs-mono">' + (Number.isFinite(rec.viewBirthsShare) ? rec.viewBirthsShare.toFixed(2) + '%' : '—') + '</td>' +
            '<td class="hs-col-spark">' + buildSparklineSvg(rec.stats.births) + '</td>' +
          '</tr>';
        }).join('');
      }
      rootEl.querySelectorAll('[data-pb-sort]').forEach(function (btn) {
        var active = btn.getAttribute('data-pb-sort') === state.pbSortKey;
        btn.classList.toggle('is-active', active);
        var sp = btn.querySelector('span');
        if (sp) sp.textContent = active ? (state.pbSortDir === 'desc' ? '↓' : '↑') : '↕';
      });
    }

    // ==================== 视图二：31省人口渲染 ====================
    function renderProvincesFocus() {
      var item = provMap.get(state.ppFocus) || provinces[0];
      var isNat = item.province === '全国';
      var stats = computeProvinceRangeStats(item, provYears, state.provStartIdx, state.provEndIdx);

      var sel = rootEl.querySelector('[data-pp-focus-select]');
      if (sel) sel.value = item.province;

      var starBtn = rootEl.querySelector('[data-pp-focus-star]');
      if (starBtn) {
        starBtn.hidden = isNat;
        var starred = state.provWatchlist.indexOf(item.province) >= 0;
        starBtn.textContent = starred ? '★' : '☆';
        starBtn.classList.toggle('is-starred', starred);
      }

      var srcLink = rootEl.querySelector('[data-pp-source-link]');
      if (srcLink) {
        var url = safeUrl(item.source_url);
        srcLink.hidden = !url;
        if (url) srcLink.setAttribute('href', url);
      }

      var quickEl = rootEl.querySelector('[data-pp-quick-list]');
      if (quickEl) {
        quickEl.innerHTML = QUICK_PROVINCES.map(function (name) {
          return '<button type="button" class="hs-quick-chip' + (name === item.province ? ' is-active' : '') + '" data-pp-quick="' + escapeHtml(name) + '">' + escapeHtml(name) + '</button>';
        }).join('');
      }

      var sumBar = rootEl.querySelector('[data-pp-summary-bar]');
      if (sumBar) {
        var qMeta = item.growth_quadrant && QUADRANT_META[item.growth_quadrant];
        var qBadge = qMeta ? '<span class="pop-badge ' + qMeta.cls + '">' + qMeta.label + '</span>' : '';
        sumBar.innerHTML = isNat
          ? '<span><strong>全国总人口</strong>：' + item.latest_year + '年末 ' + formatWan(item.latest_pop, 0) + '，较上年 <b class="' + trendClass(item.pop_delta_1y) + '">' + formatSignedWan(item.pop_delta_1y, 0) + '</b>，城镇化率 <b>' + (item.urbanization_rate || '—') + '%</b>。</span>'
          : '<span><strong>' + escapeHtml(item.province) + '增长拆解</strong> ' + qBadge + ' · ' + item.latest_year + '年总增减 <b class="' + trendClass(item.pop_delta_1y) + '">' + formatSignedWan(item.pop_delta_1y, 0) + '</b></span>' +
            '<span class="cp-mig-pills">' +
              '<span class="cp-mig-pill">自然增减 <b class="' + trendClass(item.natural_growth_wan) + '">' + formatSignedWan(item.natural_growth_wan, 1) + '</b></span>' +
              '<span class="cp-mig-pill">跨省净流入 <b class="' + trendClass(item.net_migration_wan) + '">' + formatSignedWan(item.net_migration_wan, 1) + '</b></span>' +
              '<span class="cp-mig-pill">城镇化率 <b>' + (Number.isFinite(item.urbanization_rate) ? item.urbanization_rate.toFixed(1) + '%' : '—') + '</b></span>' +
            '</span>';
      }

      // 省内重点城联动
      var linkedEl = rootEl.querySelector('[data-pp-linked-cities]');
      if (linkedEl) {
        var subCities = isNat ? [] : getCitiesForProvince(item.province, cities);
        if (subCities.length) {
          linkedEl.hidden = false;
          linkedEl.innerHTML = '<span class="pop-linked-cities__label">省内重点城（点击查看城市人口与房价）：</span>' +
            subCities.map(function (c) {
              return '<button type="button" class="pop-linked-chip" data-jump-city="' + escapeHtml(c.city) + '">' +
                escapeHtml(c.city) + ' <em class="' + trendClass(c.delta_1y) + '">' + formatSignedWan(c.delta_1y, 1) + '</em>' +
              '</button>';
            }).join('');
        } else {
          linkedEl.hidden = true;
        }
      }

      var kpisEl = rootEl.querySelector('[data-pp-focus-kpis]');
      if (kpisEl) {
        kpisEl.innerHTML =
          '<div class="hs-kpi"><span class="hs-kpi__label">' + item.latest_year + ' 常住总人口</span><strong class="hs-kpi__val">' + formatWan(item.latest_pop, 0) + '</strong><span class="hs-kpi__sub">占全国 ' + (item.pop_share_pct || '—') + '%</span></div>' +
          '<div class="hs-kpi"><span class="hs-kpi__label">年度人口增减</span><strong class="hs-kpi__val ' + trendClass(item.pop_delta_1y) + '">' + formatSignedWan(item.pop_delta_1y, 0) + '</strong><span class="hs-kpi__sub ' + trendClass(item.pop_pct_1y) + '">同比 ' + formatSignedPct(item.pop_pct_1y, 2) + '</span></div>' +
          '<div class="hs-kpi"><span class="hs-kpi__label">跨省净流入估算</span><strong class="hs-kpi__val ' + trendClass(item.net_migration_wan) + '">' + (isNat ? '—' : formatSignedWan(item.net_migration_wan, 1)) + '</strong><span class="hs-kpi__sub">自然增减 ' + (isNat ? formatPermille(item.latest_natural_rate, true) : formatSignedWan(item.natural_growth_wan, 1)) + '</span></div>' +
          '<div class="hs-kpi"><span class="hs-kpi__label">区间累计净增</span><strong class="hs-kpi__val ' + trendClass(stats.range_pop_delta) + '">' + formatSignedWan(stats.range_pop_delta, 0) + '</strong><span class="hs-kpi__sub ' + trendClass(stats.range_pop_pct) + '">' + stats.years[0] + '–' + stats.years[stats.years.length - 1] + '（' + formatSignedPct(stats.range_pop_pct, 1) + '）</span></div>';
      }

      var chartEl = rootEl.querySelector('[data-pp-focus-chart]');
      var readoutEl = rootEl.querySelector('[data-pp-focus-readout]');
      chartEl.innerHTML = buildPopDeltaComboSvg(stats.years, stats.pop, stats.popDeltas, state.ppHoverIdx, 'data-pp-focus-hitbox');

      var hi = state.ppHoverIdx != null && state.ppHoverIdx < stats.years.length ? state.ppHoverIdx : stats.years.length - 1;
      if (readoutEl) {
        readoutEl.innerHTML = '<strong>' + stats.years[hi] + '年</strong> · 常住总人口 <b>' + formatWan(stats.pop[hi], 0) + '</b> · 年增减 <b class="' + trendClass(stats.popDeltas[hi]) + '">' + formatSignedWan(stats.popDeltas[hi], 0) + '</b>';
      }

      bindChartHover(chartEl, '[data-pp-focus-hitbox]', stats.years.length, function (idx) {
        if (idx !== state.ppHoverIdx) {
          state.ppHoverIdx = idx;
          renderProvincesFocus();
        }
      });
    }

    function renderProvincesOverview() {
      var el = rootEl.querySelector('[data-pp-overview]');
      if (!el) return;
      var q = provData.summary.quadrant_counts || {};
      var dualList = provinces.filter(function (p) { return p.growth_quadrant === 'dual_growth'; })
        .sort(function (a, b) { return (b.pop_delta_1y || 0) - (a.pop_delta_1y || 0); });
      var migList = provinces.filter(function (p) { return p.growth_quadrant === 'migration_driven'; })
        .sort(function (a, b) { return (b.net_migration_wan || 0) - (a.net_migration_wan || 0); }).slice(0, 5);
      var shrinkList = provinces.filter(function (p) { return Number.isFinite(p.pop_delta_1y); })
        .slice().sort(function (a, b) { return a.pop_delta_1y - b.pop_delta_1y; }).slice(0, 5);

      var renderItems = function (arr, rightFn) {
        return arr.map(function (p) {
          return '<button type="button" class="cp-rank-item" data-pp-jump="' + escapeHtml(p.province) + '">' +
            '<strong>' + escapeHtml(p.province) + '</strong>' + rightFn(p) +
          '</button>';
        }).join('');
      };

      el.innerHTML =
        '<article class="cp-rank-card"><h3>双轮扩容（' + (q.dual_growth || 0) + ' 省）</h3><div class="cp-rank-list">' +
          renderItems(dualList, function (p) { return '<span class="is-up">' + formatSignedWan(p.pop_delta_1y, 0) + ' <em class="pp-rank-muted">(流入 ' + formatSignedWan(p.net_migration_wan, 1) + ')</em></span>'; }) +
        '</div></article>' +
        '<article class="cp-rank-card"><h3>抢人托底 Top 5（共 ' + (q.migration_driven || 0) + ' 省）</h3><div class="cp-rank-list">' +
          renderItems(migList, function (p) { return '<span class="is-up">流入 ' + formatSignedWan(p.net_migration_wan, 1) + ' <em class="pp-rank-muted">(总 ' + formatSignedWan(p.pop_delta_1y, 0) + ')</em></span>'; }) +
        '</div></article>' +
        '<article class="cp-rank-card"><h3>人口缩量提醒（双重收缩 ' + (q.dual_shrink || 0) + ' 省）</h3><div class="cp-rank-list">' +
          renderItems(shrinkList, function (p) { return '<span class="is-down">' + formatSignedWan(p.pop_delta_1y, 0) + ' <em class="pp-rank-muted">(' + formatPermille(p.latest_natural_rate, true) + ')</em></span>'; }) +
        '</div></article>';
    }

    function renderProvincesCompare() {
      var sec = rootEl.querySelector('[data-pp-compare-section]');
      if (!sec) return;
      if (!state.ppCompare.length) { sec.hidden = true; return; }
      sec.hidden = false;
      var subYears = provYears.slice(state.provStartIdx, state.provEndIdx + 1);
      var seriesList = state.ppCompare.map(function (name, idx) {
        var p = provMap.get(name);
        if (!p) return null;
        var slicePop = p.population.slice(state.provStartIdx, state.provEndIdx + 1);
        var base = slicePop.find(Number.isFinite);
        return {
          name: name,
          color: LINE_PALETTE[idx % LINE_PALETTE.length],
          values: slicePop.map(function (v) { return Number.isFinite(v) && base > 0 ? round((v / base) * 100, 2) : null; })
        };
      }).filter(Boolean);

      rootEl.querySelector('[data-pp-compare-legend]').innerHTML = seriesList.map(function (s) {
        return '<span class="hs-legend-chip"><i style="background:' + s.color + '"></i>' + escapeHtml(s.name) + '</span>';
      }).join('');

      var chartEl = rootEl.querySelector('[data-pp-compare-chart]');
      chartEl.innerHTML = buildMultiLineSvg(subYears, seriesList, state.ppCompareHoverIdx, '', 'data-pp-compare-hitbox');
      var hi = state.ppCompareHoverIdx != null && state.ppCompareHoverIdx < subYears.length ? state.ppCompareHoverIdx : subYears.length - 1;
      rootEl.querySelector('[data-pp-compare-readout]').innerHTML = '<strong>' + subYears[hi] + '年</strong> · ' +
        seriesList.map(function (s) {
          var v = s.values[hi];
          return '<span style="color:' + s.color + '">' + escapeHtml(s.name) + ' <b>' + (Number.isFinite(v) ? v.toFixed(1) : '—') + '</b></span>';
        }).join(' · ');

      bindChartHover(chartEl, '[data-pp-compare-hitbox]', subYears.length, function (idx) {
        if (idx !== state.ppCompareHoverIdx) {
          state.ppCompareHoverIdx = idx;
          renderProvincesCompare();
        }
      });
    }

    function renderProvincesTable() {
      var rows = filterAndSortProvinces(provinces, {
        filter: state.ppFilter, query: state.ppQuery, sortKey: state.ppSortKey, sortDir: state.ppSortDir,
        watchlist: state.provWatchlist, years: provYears, startIdx: state.provStartIdx, endIdx: state.provEndIdx,
        tableYear: state.ppTableYear, national: national
      });
      var tbody = rootEl.querySelector('[data-pp-tbody]');
      var empty = rootEl.querySelector('[data-pp-empty]');
      if (empty) empty.hidden = rows.length > 0;
      if (tbody) {
        tbody.innerHTML = rows.map(function (rec) {
          var p = rec.item;
          var checked = state.ppCompare.indexOf(p.province) >= 0;
          var starred = state.provWatchlist.indexOf(p.province) >= 0;
          var focused = state.ppFocus === p.province;
          var qMeta = p.growth_quadrant && QUADRANT_META[p.growth_quadrant];
          var badgeHtml = qMeta ? '<span class="pop-badge ' + qMeta.cls + '">' + qMeta.label + '</span>' : '<span class="hs-muted">—</span>';
          return '<tr class="' + (focused ? 'is-focused' : '') + '">' +
            '<td class="hs-col-act"><input type="checkbox" aria-label="对比 ' + escapeHtml(p.province) + '" data-pp-compare="' + escapeHtml(p.province) + '"' + (checked ? ' checked' : '') + '></td>' +
            '<td class="hs-col-star"><button type="button" class="hs-star-btn' + (starred ? ' is-starred' : '') + '" data-prov-star="' + escapeHtml(p.province) + '" aria-label="收藏 ' + escapeHtml(p.province) + '">' + (starred ? '★' : '☆') + '</button></td>' +
            '<td class="hs-col-city"><button type="button" class="hs-city-btn" data-pp-focus="' + escapeHtml(p.province) + '"><strong>' + escapeHtml(p.province) + '</strong><span class="hs-tier-badge">' + escapeHtml(p.region) + '</span></button></td>' +
            '<td class="hs-col-num hs-mono">' + rec.viewYear + '</td>' +
            '<td class="hs-col-num hs-mono"><strong>' + (Number.isFinite(rec.viewPop) ? rec.viewPop.toFixed(0) : '—') + '</strong></td>' +
            '<td class="hs-col-num hs-mono ' + trendClass(rec.viewPopDelta) + '">' + formatSignedWan(rec.viewPopDelta, 0) + '</td>' +
            '<td class="hs-col-num hs-mono ' + trendClass(rec.viewNaturalRate) + '">' + formatPermille(rec.viewNaturalRate, true) + '</td>' +
            '<td class="hs-col-num hs-mono ' + trendClass(p.net_migration_wan) + '">' + formatSignedWan(p.net_migration_wan, 1) + '</td>' +
            '<td class="hs-col-num">' + badgeHtml + '</td>' +
            '<td class="hs-col-spark">' + buildSparklineSvg(rec.stats.pop) + '</td>' +
          '</tr>';
        }).join('');
      }
      rootEl.querySelectorAll('[data-pp-sort]').forEach(function (btn) {
        var active = btn.getAttribute('data-pp-sort') === state.ppSortKey;
        btn.classList.toggle('is-active', active);
        var sp = btn.querySelector('span');
        if (sp) sp.textContent = active ? (state.ppSortDir === 'desc' ? '↓' : '↑') : '↕';
      });
    }

    // ==================== 视图三：36城人口渲染 ====================
    function renderCitiesFocus() {
      var city = cityMap.get(state.cpFocus) || cities[0];
      var stats = computeCityRangeStats(city, cityYears, state.cityStartIdx, state.cityEndIdx);
      var h = housingBrief.cities && housingBrief.cities[city.city];
      var provName = getProvinceForCity(city.city);

      var sel = rootEl.querySelector('[data-cp-focus-select]');
      if (sel) sel.value = city.city;

      var starBtn = rootEl.querySelector('[data-cp-focus-star]');
      if (starBtn) {
        var starred = state.cityWatchlist.indexOf(city.city) >= 0;
        starBtn.textContent = starred ? '★' : '☆';
        starBtn.classList.toggle('is-starred', starred);
      }

      var provBtn = rootEl.querySelector('[data-cp-province-link]');
      if (provBtn) {
        provBtn.hidden = !provName;
        if (provName) {
          provBtn.setAttribute('data-jump-province', provName);
          var lbl = rootEl.querySelector('[data-cp-province-label]');
          if (lbl) lbl.textContent = '所属省：' + provName;
        }
      }

      var housingLink = rootEl.querySelector('[data-cp-housing-link]');
      if (housingLink) {
        housingLink.hidden = !h;
        if (h) housingLink.setAttribute('href', '/housing/?city=' + encodeURIComponent(city.city));
      }

      var srcLink = rootEl.querySelector('[data-cp-source-link]');
      if (srcLink) {
        var url = safeUrl(city.source_url);
        srcLink.hidden = !url;
        if (url) srcLink.setAttribute('href', url);
      }

      var quickEl = rootEl.querySelector('[data-cp-quick-cities]');
      if (quickEl) {
        quickEl.innerHTML = QUICK_CITIES.map(function (name) {
          return '<button type="button" class="hs-quick-chip' + (name === city.city ? ' is-active' : '') + '" data-cp-quick="' + escapeHtml(name) + '">' + escapeHtml(name) + '</button>';
        }).join('');
      }

      var migBar = rootEl.querySelector('[data-cp-mig-bar]');
      if (migBar) {
        var hQuad = h ? classifyCityHousingQuadrant(city.delta_1y, h.yoy) : null;
        var hqMeta = hQuad ? HOUSING_QUAD_META[hQuad] : null;
        var housingPill = h
          ? '<span class="cp-mig-pill">二手房同比 <b class="' + trendClass(h.yoy) + '">' + formatSignedPct(h.yoy, 1) + '</b> / 5年回撤 <b class="' + trendClass(h.dd5y) + '">' + formatSignedPct(h.dd5y, 1) + '</b></span>'
          : '<span class="cp-mig-pill">非统计局 70 城样本</span>';
        migBar.innerHTML =
          '<span><strong>' + escapeHtml(city.city) + '</strong> ' + (hqMeta ? '<span class="pop-badge ' + hqMeta.cls + '">' + hqMeta.label + '</span> ' : '') +
          city.latest_year + '年增量 <b class="' + trendClass(city.delta_1y) + '">' + formatSignedWan(city.delta_1y, 2) + '</b></span>' +
          '<span class="cp-mig-pills">' +
            '<span class="cp-mig-pill">自然增减 <b class="' + trendClass(city.natural_growth) + '">' + formatSignedWan(city.natural_growth, 2) + '</b></span>' +
            '<span class="cp-mig-pill">外来净流入 <b class="' + trendClass(city.net_migration) + '">' + formatSignedWan(city.net_migration, 2) + '</b></span>' +
            housingPill +
          '</span>';
      }

      var kpisEl = rootEl.querySelector('[data-cp-focus-kpis]');
      if (kpisEl) {
        kpisEl.innerHTML =
          '<div class="hs-kpi"><span class="hs-kpi__label">' + city.latest_year + ' 常住人口</span><strong class="hs-kpi__val">' + formatWan(city.latest_pop, 1) + '</strong><span class="hs-kpi__sub">' + escapeHtml(city.tier_label) + ' · ' + escapeHtml(city.region) + '</span></div>' +
          '<div class="hs-kpi"><span class="hs-kpi__label">年度人口增量</span><strong class="hs-kpi__val ' + trendClass(city.delta_1y) + '">' + formatSignedWan(city.delta_1y, 2) + '</strong><span class="hs-kpi__sub ' + trendClass(city.pct_1y) + '">同比 ' + formatSignedPct(city.pct_1y, 2) + '</span></div>' +
          '<div class="hs-kpi"><span class="hs-kpi__label">外来净流入</span><strong class="hs-kpi__val ' + trendClass(city.net_migration) + '">' + formatSignedWan(city.net_migration, 2) + '</strong><span class="hs-kpi__sub">城镇化率 ' + (Number.isFinite(city.urbanization_rate) ? city.urbanization_rate.toFixed(1) + '%' : '—') + '</span></div>' +
          '<div class="hs-kpi"><span class="hs-kpi__label">区间累计净增</span><strong class="hs-kpi__val ' + trendClass(stats.range_delta) + '">' + formatSignedWan(stats.range_delta, 1) + '</strong><span class="hs-kpi__sub ' + trendClass(stats.range_pct) + '">' + stats.years[0] + '–' + stats.years[stats.years.length - 1] + '（' + formatSignedPct(stats.range_pct, 1) + '）</span></div>';
      }

      var chartEl = rootEl.querySelector('[data-cp-focus-chart]');
      var readoutEl = rootEl.querySelector('[data-cp-focus-readout]');
      chartEl.innerHTML = buildPopDeltaComboSvg(stats.years, stats.pop, stats.deltas, state.cpHoverIdx, 'data-cp-focus-hitbox');

      var hi = state.cpHoverIdx != null && state.cpHoverIdx < stats.years.length ? state.cpHoverIdx : stats.years.length - 1;
      if (readoutEl) {
        readoutEl.innerHTML = '<strong>' + stats.years[hi] + '年</strong> · 常住人口 <b>' + formatWan(stats.pop[hi], 1) + '</b> · 当年增量 <b class="' + trendClass(stats.deltas[hi]) + '">' + formatSignedWan(stats.deltas[hi], 2) + '</b>';
      }

      bindChartHover(chartEl, '[data-cp-focus-hitbox]', stats.years.length, function (idx) {
        if (idx !== state.cpHoverIdx) {
          state.cpHoverIdx = idx;
          renderCitiesFocus();
        }
      });
    }

    function renderCitiesOverview() {
      var el = rootEl.querySelector('[data-cp-overview]');
      if (!el) return;
      var sum = cityData.summary || {};
      var gainHtml = (sum.top_gainers || []).map(function (c, i) {
        return '<button type="button" class="cp-rank-item" data-cp-jump="' + escapeHtml(c.city) + '"><strong>' + (i + 1) + '. ' + escapeHtml(c.city) + '</strong><span class="is-up">' + formatSignedWan(c.delta_1y, 2) + '</span></button>';
      }).join('');
      var migHtml = (sum.top_migration || []).map(function (c, i) {
        return '<button type="button" class="cp-rank-item" data-cp-jump="' + escapeHtml(c.city) + '"><strong>' + (i + 1) + '. ' + escapeHtml(c.city) + '</strong><span class="is-up">流入 ' + formatSignedWan(c.net_migration, 2) + '</span></button>';
      }).join('');
      var shrinkHtml = (sum.top_shrinking || []).map(function (c) {
        return '<button type="button" class="cp-rank-item" data-cp-jump="' + escapeHtml(c.city) + '"><strong>' + escapeHtml(c.city) + '</strong><span class="is-down">' + formatSignedWan(c.delta_1y, 2) + '</span></button>';
      }).join('');

      el.innerHTML =
        '<article class="cp-rank-card"><h3>增量 Top 3（正增长 ' + (sum.growing_count || 0) + ' 城）</h3><div class="cp-rank-list">' + gainHtml + '</div></article>' +
        '<article class="cp-rank-card"><h3>外来净流入 Top 3（抢人榜）</h3><div class="cp-rank-list">' + migHtml + '</div></article>' +
        '<article class="cp-rank-card"><h3>缩量城市提醒（共 ' + (sum.shrinking_count || 0) + ' 城）</h3><div class="cp-rank-list">' + shrinkHtml + '</div></article>';
    }

    function renderCitiesCompare() {
      var sec = rootEl.querySelector('[data-cp-compare-section]');
      if (!sec) return;
      if (!state.cpCompare.length) { sec.hidden = true; return; }
      sec.hidden = false;
      var subYears = cityYears.slice(state.cityStartIdx, state.cityEndIdx + 1);
      var seriesList = state.cpCompare.map(function (name, idx) {
        var c = cityMap.get(name);
        if (!c) return null;
        var slicePop = c.population.slice(state.cityStartIdx, state.cityEndIdx + 1);
        var base = slicePop.find(Number.isFinite);
        return {
          name: name,
          color: LINE_PALETTE[idx % LINE_PALETTE.length],
          values: slicePop.map(function (v) { return Number.isFinite(v) && base > 0 ? round((v / base) * 100, 2) : null; })
        };
      }).filter(Boolean);

      rootEl.querySelector('[data-cp-compare-legend]').innerHTML = seriesList.map(function (s) {
        return '<span class="hs-legend-chip"><i style="background:' + s.color + '"></i>' + escapeHtml(s.name) + '</span>';
      }).join('');

      var chartEl = rootEl.querySelector('[data-cp-compare-chart]');
      chartEl.innerHTML = buildMultiLineSvg(subYears, seriesList, state.cpCompareHoverIdx, '', 'data-cp-compare-hitbox');
      var hi = state.cpCompareHoverIdx != null && state.cpCompareHoverIdx < subYears.length ? state.cpCompareHoverIdx : subYears.length - 1;
      rootEl.querySelector('[data-cp-compare-readout]').innerHTML = '<strong>' + subYears[hi] + '年</strong> · ' +
        seriesList.map(function (s) {
          var v = s.values[hi];
          return '<span style="color:' + s.color + '">' + escapeHtml(s.name) + ' <b>' + (Number.isFinite(v) ? v.toFixed(1) : '—') + '</b></span>';
        }).join(' · ');

      bindChartHover(chartEl, '[data-cp-compare-hitbox]', subYears.length, function (idx) {
        if (idx !== state.cpCompareHoverIdx) {
          state.cpCompareHoverIdx = idx;
          renderCitiesCompare();
        }
      });
    }

    function renderCitiesTable() {
      var rows = filterAndSortCities(cities, {
        filter: state.cpFilter, query: state.cpQuery, sortKey: state.cpSortKey, sortDir: state.cpSortDir,
        watchlist: state.cityWatchlist, years: cityYears, startIdx: state.cityStartIdx, endIdx: state.cityEndIdx,
        tableYear: state.cpTableYear, housingBrief: housingBrief
      });
      var tbody = rootEl.querySelector('[data-cp-tbody]');
      var empty = rootEl.querySelector('[data-cp-empty]');
      if (empty) empty.hidden = rows.length > 0;
      if (tbody) {
        tbody.innerHTML = rows.map(function (rec) {
          var c = rec.item;
          var checked = state.cpCompare.indexOf(c.city) >= 0;
          var starred = state.cityWatchlist.indexOf(c.city) >= 0;
          var focused = state.cpFocus === c.city;
          var hqMeta = rec.housingQuad ? HOUSING_QUAD_META[rec.housingQuad] : null;
          var hCell = rec.housing
            ? '<a class="pop-housing-link-cell ' + trendClass(rec.housingYoy) + '" href="/housing/?city=' + encodeURIComponent(c.city) + '" title="5年回撤 ' + formatSignedPct(rec.housingDd, 1) + '">' + formatSignedPct(rec.housingYoy, 1) + ' ↗</a>'
            : '<span class="hs-muted" title="非统计局 70 城样本">—</span>';
          var quadHtml = hqMeta ? '<span class="pop-badge ' + hqMeta.cls + '">' + hqMeta.label + '</span>' : '<span class="hs-muted">—</span>';
          return '<tr class="' + (focused ? 'is-focused' : '') + '">' +
            '<td class="hs-col-act"><input type="checkbox" aria-label="对比 ' + escapeHtml(c.city) + '" data-cp-compare="' + escapeHtml(c.city) + '"' + (checked ? ' checked' : '') + '></td>' +
            '<td class="hs-col-star"><button type="button" class="hs-star-btn' + (starred ? ' is-starred' : '') + '" data-city-star="' + escapeHtml(c.city) + '" aria-label="收藏 ' + escapeHtml(c.city) + '">' + (starred ? '★' : '☆') + '</button></td>' +
            '<td class="hs-col-city"><button type="button" class="hs-city-btn" data-cp-focus="' + escapeHtml(c.city) + '"><strong>' + escapeHtml(c.city) + '</strong><span class="hs-tier-badge hs-tier-badge--' + escapeHtml(c.tier) + '">' + escapeHtml(c.region) + '</span></button></td>' +
            '<td class="hs-col-num hs-mono">' + rec.viewYear + '</td>' +
            '<td class="hs-col-num hs-mono"><strong>' + (Number.isFinite(rec.viewPop) ? rec.viewPop.toFixed(1) : '—') + '</strong></td>' +
            '<td class="hs-col-num hs-mono ' + trendClass(rec.viewDelta) + '">' + formatSignedWan(rec.viewDelta, 2) + '</td>' +
            '<td class="hs-col-num hs-mono ' + trendClass(c.net_migration) + '">' + formatSignedWan(c.net_migration, 2) + '</td>' +
            '<td class="hs-col-num">' + hCell + '</td>' +
            '<td class="hs-col-num">' + quadHtml + '</td>' +
            '<td class="hs-col-spark">' + buildSparklineSvg(rec.stats.pop) + '</td>' +
          '</tr>';
        }).join('');
      }
      rootEl.querySelectorAll('[data-cp-sort]').forEach(function (btn) {
        var active = btn.getAttribute('data-cp-sort') === state.cpSortKey;
        btn.classList.toggle('is-active', active);
        var sp = btn.querySelector('span');
        if (sp) sp.textContent = active ? (state.cpSortDir === 'desc' ? '↓' : '↑') : '↕';
      });
    }

    function renderActiveTab() {
      syncTopbar();
      if (state.tab === 'births') {
        renderBirthsFocus();
        renderBirthsOverview();
        renderBirthsCompare();
        renderBirthsTable();
      } else if (state.tab === 'provinces') {
        renderProvincesFocus();
        renderProvincesOverview();
        renderProvincesCompare();
        renderProvincesTable();
      } else {
        renderCitiesFocus();
        renderCitiesOverview();
        renderCitiesCompare();
        renderCitiesTable();
      }
    }

    function scrollToFocus() {
      var panel = rootEl.querySelector('[data-pop-panel="' + state.tab + '"]');
      if (panel && panel.scrollIntoView) {
        panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }

    function switchTab(nextTab, opts) {
      state.tab = nextTab;
      if (opts && opts.province && provMap.has(opts.province)) {
        if (nextTab === 'births') state.pbFocus = opts.province;
        if (nextTab === 'provinces') state.ppFocus = opts.province;
      }
      if (opts && opts.city && cityMap.has(opts.city)) {
        state.cpFocus = opts.city;
      }
      syncUrl(opts && opts.replace);
      renderActiveTab();
      if (opts && opts.scroll) scrollToFocus();
    }

    function applyRangeWindow(rangeKey) {
      state.rangeKey = rangeKey;
      if (rangeKey === '5') {
        state.provStartIdx = Math.max(0, provYears.length - 5);
        state.provEndIdx = provYears.length - 1;
        state.cityStartIdx = Math.max(0, cityYears.length - 5);
        state.cityEndIdx = cityYears.length - 1;
      } else {
        state.provStartIdx = 0;
        state.provEndIdx = provYears.length - 1;
        state.cityStartIdx = 0;
        state.cityEndIdx = cityYears.length - 1;
      }
      rootEl.querySelectorAll('[data-pop-range]').forEach(function (btn) {
        btn.classList.toggle('is-active', btn.getAttribute('data-pop-range') === rangeKey);
      });
      state.pbHoverIdx = state.ppHoverIdx = state.cpHoverIdx = null;
      state.pbCompareHoverIdx = state.ppCompareHoverIdx = state.cpCompareHoverIdx = null;
      renderActiveTab();
    }

    function toggleWatch(type, name) {
      if (!name || name === '全国') return;
      var key = type === 'prov' ? PROV_WATCH_KEY : CITY_WATCH_KEY;
      var list = type === 'prov' ? state.provWatchlist : state.cityWatchlist;
      var idx = list.indexOf(name);
      if (idx >= 0) list.splice(idx, 1);
      else list.push(name);
      saveStorageList(key, list);
      renderActiveTab();
    }

    populateStaticSelectors();
    renderActiveTab();
    syncUrl(true);

    // 全局点击事件委托
    rootEl.addEventListener('click', function (e) {
      var tabBtn = e.target.closest('[data-pop-tab]');
      if (tabBtn) { switchTab(tabBtn.getAttribute('data-pop-tab')); return; }

      var rangeBtn = e.target.closest('[data-pop-range]');
      if (rangeBtn) { applyRangeWindow(rangeBtn.getAttribute('data-pop-range')); return; }

      var jumpCity = e.target.closest('[data-jump-city]');
      if (jumpCity) { switchTab('cities', { city: jumpCity.getAttribute('data-jump-city'), scroll: true }); return; }

      var jumpProv = e.target.closest('[data-jump-province]');
      if (jumpProv) { switchTab('provinces', { province: jumpProv.getAttribute('data-jump-province'), scroll: true }); return; }

      // 新生儿视图事件
      var pbMode = e.target.closest('[data-pb-chart-mode]');
      if (pbMode) {
        state.pbChartMode = pbMode.getAttribute('data-pb-chart-mode');
        rootEl.querySelectorAll('[data-pb-chart-mode]').forEach(function (b) { b.classList.toggle('is-active', b === pbMode); });
        renderBirthsFocus();
        return;
      }
      var pbQuick = e.target.closest('[data-pb-quick]');
      if (pbQuick) { state.pbFocus = pbQuick.getAttribute('data-pb-quick'); state.pbHoverIdx = null; syncUrl(true); renderBirthsFocus(); renderBirthsTable(); return; }
      var pbJump = e.target.closest('[data-pb-jump], [data-pb-focus]');
      if (pbJump) { state.pbFocus = pbJump.getAttribute('data-pb-jump') || pbJump.getAttribute('data-pb-focus'); state.pbHoverIdx = null; syncUrl(true); renderBirthsFocus(); renderBirthsTable(); scrollToFocus(); return; }
      var pbFilter = e.target.closest('[data-pb-filter]');
      if (pbFilter) {
        state.pbFilter = pbFilter.getAttribute('data-pb-filter');
        rootEl.querySelectorAll('[data-pb-filter]').forEach(function (b) { b.classList.toggle('is-active', b === pbFilter); });
        renderBirthsTable(); return;
      }
      var pbSort = e.target.closest('[data-pb-sort]');
      if (pbSort) {
        var k1 = pbSort.getAttribute('data-pb-sort');
        if (state.pbSortKey === k1) state.pbSortDir = state.pbSortDir === 'desc' ? 'asc' : 'desc';
        else { state.pbSortKey = k1; state.pbSortDir = 'desc'; }
        renderBirthsTable(); return;
      }
      var pbCM = e.target.closest('[data-pb-compare-metric]');
      if (pbCM) {
        state.pbCompareMetric = pbCM.getAttribute('data-pb-compare-metric');
        rootEl.querySelectorAll('[data-pb-compare-metric]').forEach(function (b) { b.classList.toggle('is-active', b === pbCM); });
        renderBirthsCompare(); return;
      }
      if (e.target.closest('[data-pb-clear-compare]')) { state.pbCompare = []; state.pbCompareHoverIdx = null; renderBirthsCompare(); renderBirthsTable(); return; }

      // 31省视图事件
      var ppQuick = e.target.closest('[data-pp-quick]');
      if (ppQuick) { state.ppFocus = ppQuick.getAttribute('data-pp-quick'); state.ppHoverIdx = null; syncUrl(true); renderProvincesFocus(); renderProvincesTable(); return; }
      var ppJump = e.target.closest('[data-pp-jump], [data-pp-focus]');
      if (ppJump) { state.ppFocus = ppJump.getAttribute('data-pp-jump') || ppJump.getAttribute('data-pp-focus'); state.ppHoverIdx = null; syncUrl(true); renderProvincesFocus(); renderProvincesTable(); scrollToFocus(); return; }
      var ppFilter = e.target.closest('[data-pp-filter]');
      if (ppFilter) {
        state.ppFilter = ppFilter.getAttribute('data-pp-filter');
        rootEl.querySelectorAll('[data-pp-filter]').forEach(function (b) { b.classList.toggle('is-active', b === ppFilter); });
        renderProvincesTable(); return;
      }
      var ppSort = e.target.closest('[data-pp-sort]');
      if (ppSort) {
        var k2 = ppSort.getAttribute('data-pp-sort');
        if (state.ppSortKey === k2) state.ppSortDir = state.ppSortDir === 'desc' ? 'asc' : 'desc';
        else { state.ppSortKey = k2; state.ppSortDir = 'desc'; }
        renderProvincesTable(); return;
      }
      if (e.target.closest('[data-pp-clear-compare]')) { state.ppCompare = []; state.ppCompareHoverIdx = null; renderProvincesCompare(); renderProvincesTable(); return; }

      // 36城视图事件
      var cpQuick = e.target.closest('[data-cp-quick]');
      if (cpQuick) { state.cpFocus = cpQuick.getAttribute('data-cp-quick'); state.cpHoverIdx = null; syncUrl(true); renderCitiesFocus(); renderCitiesTable(); return; }
      var cpJump = e.target.closest('[data-cp-jump], [data-cp-focus]');
      if (cpJump) { state.cpFocus = cpJump.getAttribute('data-cp-jump') || cpJump.getAttribute('data-cp-focus'); state.cpHoverIdx = null; syncUrl(true); renderCitiesFocus(); renderCitiesTable(); scrollToFocus(); return; }
      var cpFilter = e.target.closest('[data-cp-filter]');
      if (cpFilter) {
        state.cpFilter = cpFilter.getAttribute('data-cp-filter');
        rootEl.querySelectorAll('[data-cp-filter]').forEach(function (b) { b.classList.toggle('is-active', b === cpFilter); });
        renderCitiesTable(); return;
      }
      var cpSort = e.target.closest('[data-cp-sort]');
      if (cpSort) {
        var k3 = cpSort.getAttribute('data-cp-sort');
        if (state.cpSortKey === k3) state.cpSortDir = state.cpSortDir === 'desc' ? 'asc' : 'desc';
        else { state.cpSortKey = k3; state.cpSortDir = 'desc'; }
        renderCitiesTable(); return;
      }
      if (e.target.closest('[data-cp-clear-compare]')) { state.cpCompare = []; state.cpCompareHoverIdx = null; renderCitiesCompare(); renderCitiesTable(); return; }

      // 自选收藏
      var provStar = e.target.closest('[data-prov-star]');
      if (provStar) { toggleWatch('prov', provStar.getAttribute('data-prov-star')); return; }
      var cityStar = e.target.closest('[data-city-star]');
      if (cityStar) { toggleWatch('city', cityStar.getAttribute('data-city-star')); return; }
    });

    // 聚焦卡自选按钮与下拉选择器
    var pbStarFocus = rootEl.querySelector('[data-pb-focus-star]');
    if (pbStarFocus) pbStarFocus.addEventListener('click', function () { toggleWatch('prov', state.pbFocus); });
    var ppStarFocus = rootEl.querySelector('[data-pp-focus-star]');
    if (ppStarFocus) ppStarFocus.addEventListener('click', function () { toggleWatch('prov', state.ppFocus); });
    var cpStarFocus = rootEl.querySelector('[data-cp-focus-star]');
    if (cpStarFocus) cpStarFocus.addEventListener('click', function () { toggleWatch('city', state.cpFocus); });

    rootEl.querySelector('[data-pb-focus-select]').addEventListener('change', function (e) { state.pbFocus = e.target.value; state.pbHoverIdx = null; syncUrl(true); renderBirthsFocus(); renderBirthsTable(); });
    rootEl.querySelector('[data-pp-focus-select]').addEventListener('change', function (e) { state.ppFocus = e.target.value; state.ppHoverIdx = null; syncUrl(true); renderProvincesFocus(); renderProvincesTable(); });
    rootEl.querySelector('[data-cp-focus-select]').addEventListener('change', function (e) { state.cpFocus = e.target.value; state.cpHoverIdx = null; syncUrl(true); renderCitiesFocus(); renderCitiesTable(); });

    rootEl.querySelector('[data-pb-table-year]').addEventListener('change', function (e) { state.pbTableYear = e.target.value; renderBirthsTable(); });
    rootEl.querySelector('[data-pp-table-year]').addEventListener('change', function (e) { state.ppTableYear = e.target.value; renderProvincesTable(); });
    rootEl.querySelector('[data-cp-table-year]').addEventListener('change', function (e) { state.cpTableYear = e.target.value; renderCitiesTable(); });

    rootEl.querySelector('[data-pb-search]').addEventListener('input', function (e) { state.pbQuery = e.target.value; renderBirthsTable(); });
    rootEl.querySelector('[data-pp-search]').addEventListener('input', function (e) { state.ppQuery = e.target.value; renderProvincesTable(); });
    rootEl.querySelector('[data-cp-search]').addEventListener('input', function (e) { state.cpQuery = e.target.value; renderCitiesTable(); });

    function onYearRangeChange(changed) {
      var yrs = activeYears();
      var s = Number(startSelect.value), e = Number(endSelect.value);
      if (s >= e) {
        if (changed === 'start') { e = Math.min(yrs.length - 1, s + 1); if (s >= e) s = Math.max(0, e - 1); }
        else { s = Math.max(0, e - 1); if (e <= s) e = Math.min(yrs.length - 1, s + 1); }
      }
      if (state.tab === 'cities') { state.cityStartIdx = s; state.cityEndIdx = e; }
      else { state.provStartIdx = s; state.provEndIdx = e; }
      rootEl.querySelectorAll('[data-pop-range]').forEach(function (b) { b.classList.remove('is-active'); });
      state.pbHoverIdx = state.ppHoverIdx = state.cpHoverIdx = null;
      renderActiveTab();
    }
    startSelect.addEventListener('change', function () { onYearRangeChange('start'); });
    endSelect.addEventListener('change', function () { onYearRangeChange('end'); });

    // 表格对比复选框
    rootEl.addEventListener('change', function (e) {
      var cb;
      if ((cb = e.target.closest('[data-pb-compare]'))) {
        var name1 = cb.getAttribute('data-pb-compare');
        if (cb.checked) { if (state.pbCompare.indexOf(name1) < 0) { if (state.pbCompare.length >= MAX_COMPARE) state.pbCompare.shift(); state.pbCompare.push(name1); } }
        else state.pbCompare = state.pbCompare.filter(function (x) { return x !== name1; });
        state.pbCompareHoverIdx = null; renderBirthsCompare(); renderBirthsTable();
      } else if ((cb = e.target.closest('[data-pp-compare]'))) {
        var name2 = cb.getAttribute('data-pp-compare');
        if (cb.checked) { if (state.ppCompare.indexOf(name2) < 0) { if (state.ppCompare.length >= MAX_COMPARE) state.ppCompare.shift(); state.ppCompare.push(name2); } }
        else state.ppCompare = state.ppCompare.filter(function (x) { return x !== name2; });
        state.ppCompareHoverIdx = null; renderProvincesCompare(); renderProvincesTable();
      } else if ((cb = e.target.closest('[data-cp-compare]'))) {
        var name3 = cb.getAttribute('data-cp-compare');
        if (cb.checked) { if (state.cpCompare.indexOf(name3) < 0) { if (state.cpCompare.length >= MAX_COMPARE) state.cpCompare.shift(); state.cpCompare.push(name3); } }
        else state.cpCompare = state.cpCompare.filter(function (x) { return x !== name3; });
        state.cpCompareHoverIdx = null; renderCitiesCompare(); renderCitiesTable();
      }
    });

    // 复制速报
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        var focusObj, stats;
        if (state.tab === 'births') {
          focusObj = provMap.get(state.pbFocus) || national;
          stats = computeProvinceRangeStats(focusObj, provYears, state.provStartIdx, state.provEndIdx);
        } else if (state.tab === 'provinces') {
          focusObj = provMap.get(state.ppFocus) || national;
          stats = computeProvinceRangeStats(focusObj, provYears, state.provStartIdx, state.provEndIdx);
        } else {
          focusObj = cityMap.get(state.cpFocus) || cities[0];
          stats = computeCityRangeStats(focusObj, cityYears, state.cityStartIdx, state.cityEndIdx);
        }
        var text = formatHubBriefText(state.tab, provData, cityData, focusObj, stats);
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            if (copyLabel) copyLabel.textContent = '已复制速报';
            setTimeout(function () { if (copyLabel) copyLabel.textContent = '复制速报'; }, 1800);
          }).catch(function () {});
        }
      });
    }

    // 浏览器前进后退同步
    window.addEventListener('popstate', function () {
      var r = parseInitialRoute(window.location.search);
      switchTab(r.tab, { province: r.province, city: r.city, replace: true });
    });
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', function () {
      var hub = document.querySelector('[data-population-hub]');
      if (hub) initPopulationHub(hub);
    });
  }

  return {
    parseInitialRoute: parseInitialRoute,
    getProvinceForCity: getProvinceForCity,
    getCitiesForProvince: getCitiesForProvince,
    classifyCityHousingQuadrant: classifyCityHousingQuadrant,
    computeSchoolWave: computeSchoolWave,
    computeProvinceRangeStats: computeProvinceRangeStats,
    computeCityRangeStats: computeCityRangeStats,
    filterAndSortProvinces: filterAndSortProvinces,
    filterAndSortCities: filterAndSortCities,
    formatHubBriefText: formatHubBriefText,
    buildDualSeriesBarLineSvg: buildDualSeriesBarLineSvg,
    buildPopDeltaComboSvg: buildPopDeltaComboSvg,
    buildMultiLineSvg: buildMultiLineSvg,
    buildSparklineSvg: buildSparklineSvg,
    initPopulationHub: initPopulationHub
  };
});
