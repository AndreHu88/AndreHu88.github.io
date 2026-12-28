(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.JackDailyBrief = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STORAGE_READ_KEY = 'sohod.brief.read.v1';
  var INDIE_VAULT_KEY = 'sohod.indie.vault.v1';
  var CARD_IDS = ['market', 'fx', 'housing', 'indie', 'models', 'jargon', 'skills'];

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>'"]/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[ch];
    });
  }

  function safeUrl(url) {
    if (!url) return '';
    var trimmed = String(url).trim();
    return /^https?:\/\/[^\s]+$/i.test(trimmed) ? trimmed : '';
  }

  function safeNumber(value, fallback) {
    var n = Number(value);
    return Number.isFinite(n) ? n : (fallback == null ? 0 : fallback);
  }

  function formatCompactNumber(num) {
    var n = safeNumber(num, 0);
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    return String(Math.round(n));
  }

  function formatContextWindow(tokens) {
    var n = safeNumber(tokens, 0);
    if (n >= 1000000) return (n / 1000000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (n >= 1000) return Math.round(n / 1000) + 'K';
    return n > 0 ? String(n) : '—';
  }

  function formatPrice(val) {
    if (val == null || val === '') return '—';
    var n = Number(val);
    if (!Number.isFinite(n)) return '—';
    if (n === 0) return '$0';
    if (n < 0.1) return '$' + n.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
    return '$' + n.toFixed(2).replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
  }

  function formatSignedPct(val, decimals) {
    if (val === null || val === undefined || val === '') return '—';
    var n = Number(val);
    if (!Number.isFinite(n)) return '—';
    var d = decimals == null ? 2 : decimals;
    var sign = n > 0 ? '+' : '';
    return sign + n.toFixed(d) + '%';
  }

  function formatSeriesValue(val, decimals, unit) {
    if (val === null || val === undefined || val === '') return '—';
    var n = Number(val);
    if (!Number.isFinite(n)) return '—';
    var d = decimals == null ? 2 : decimals;
    return n.toFixed(d) + (unit || '');
  }

  function extractDateStr(raw) {
    if (!raw) return '';
    var match = String(raw).match(/^(\d{4}-\d{2}-\d{2})/);
    if (!match) return '';
    var date = new Date(match[1] + 'T00:00:00Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === match[1] ? match[1] : '';
  }

  function getLocalDateKey(now) {
    var d = now instanceof Date ? now : new Date();
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + day;
  }

  function diffDays(dateStr, refDate) {
    if (!dateStr) return null;
    var parsed = new Date(dateStr + 'T00:00:00Z');
    if (Number.isNaN(parsed.getTime())) return null;
    var ref = refDate instanceof Date ? refDate : new Date();
    var refUtc = Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate());
    return Math.max(0, Math.round((refUtc - parsed.getTime()) / 86400000));
  }

  function formatChineseDateLabel(dateStr) {
    if (!dateStr) return '暂无更新日期';
    var m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return dateStr;
    var dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    var weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    return Number(m[1]) + ' 年 ' + Number(m[2]) + ' 月 ' + Number(m[3]) + ' 日 · ' + weekdays[dt.getUTCDay()];
  }

  function computeFreshness(payload, now) {
    var ref = now instanceof Date ? now : (payload && payload.generated_at ? new Date(payload.generated_at) : new Date());
    var specs = [
      { id: 'market', label: '市场', date: extractDateStr(payload && payload.market && (payload.market.as_of || payload.market.updated_at)), cadence: '工作日', staleAfter: 4, href: '/market/' },
      { id: 'fx', label: '外区汇率', date: extractDateStr(payload && payload.fx && (payload.fx.as_of || payload.fx.updated_at)), cadence: '工作日', staleAfter: 4, href: '/models/subscriptions/' },
      { id: 'housing', label: '70城房价', date: extractDateStr(payload && payload.housing && (payload.housing.updated_at || (payload.housing.as_of ? payload.housing.as_of + '-15' : ''))), cadence: '月度', staleAfter: 45, href: '/housing/' },
      { id: 'releases', label: '工具动态', date: extractDateStr(payload && payload.releases && (payload.releases.as_of || payload.releases.updated_at)), cadence: '每日', staleAfter: 3, href: '/releases/' },
      { id: 'models', label: 'AI 模型', date: extractDateStr(payload && payload.models && payload.models.updated_at), cadence: '每日', staleAfter: 3, href: '/models/' },
      { id: 'jargon', label: 'AI 黑话', date: extractDateStr(payload && payload.jargon && (payload.jargon.snapshot_date || payload.jargon.updated_at)), cadence: '每周', staleAfter: 9, href: '/models/jargon/' },
      { id: 'indie', label: '掘金', date: extractDateStr(payload && payload.indie && (payload.indie.as_of || payload.indie.updated_at)), cadence: '每日', staleAfter: 3, href: '/indie/' },
      { id: 'skills', label: 'Skills', date: extractDateStr(payload && payload.skills && (payload.skills.snapshot_date || payload.skills.updated_at)), cadence: '每日', staleAfter: 3, href: '/skills/' }
    ];

    var latestDate = '';
    var staleCount = 0;
    var items = specs.map(function (spec) {
      var age = diffDays(spec.date, ref);
      var status = 'unknown';
      if (age !== null) {
        if (age <= 1) status = 'fresh';
        else if (age <= spec.staleAfter) status = 'ok';
        else {
          status = 'stale';
          staleCount += 1;
        }
      }
      if (spec.date && spec.date > latestDate) latestDate = spec.date;
      return {
        id: spec.id,
        label: spec.label,
        date: spec.date || '未知',
        age_days: age,
        cadence: spec.cadence,
        status: status,
        href: spec.href
      };
    });

    return {
      hasDate: Boolean(latestDate),
      latestDate: latestDate || getLocalDateKey(ref),
      staleCount: staleCount,
      freshCount: items.filter(function (x) { return x.status === 'fresh' || x.status === 'ok'; }).length,
      total: items.length,
      items: items
    };
  }

  function briefEdition(freshness) {
    var date = freshness.hasDate ? freshness.latestDate : '';
    var isToday = date === getLocalDateKey(new Date());
    return {
      title: isToday ? '今日早报' : '最新早报',
      date: date || '暂无更新日期',
      label: formatChineseDateLabel(date)
    };
  }

  function computeBestT20Deals(fx) {
    var currencies = (fx && fx.currencies) || {};
    var subs = Array.isArray(fx && fx.t20_subs) ? fx.t20_subs : [];
    var byBrand = {};

    subs.forEach(function (sub) {
      var cur = currencies[sub.currency];
      if (!cur || !Number.isFinite(Number(cur.rate_cny)) || !Number.isFinite(Number(sub.amount))) return;
      if (cur.rate_cny <= 0 || sub.amount <= 0) return;
      var amount = Number(sub.amount);
      var monthly = sub.cycle === 'yearly' ? amount / 12 : amount;
      var cny = Math.round(monthly * Number(cur.rate_cny) * 100) / 100;
      var key = sub.category || sub.category_label || sub.id;
      if (!byBrand[key]) {
        byBrand[key] = {
          category: key,
          label: sub.category_label || key,
          best: null,
          usCny: null
        };
      }
      if (sub.region === 'US') byBrand[key].usCny = cny;
      if (!byBrand[key].best || cny < byBrand[key].best.cny) {
        byBrand[key].best = {
          region: sub.region_label || sub.region,
          currency: sub.currency,
          cny: cny
        };
      }
    });

    var order = ['gpt', 'claude', 'gemini', 'grok', 'muse'];
    return Object.keys(byBrand)
      .sort(function (a, b) {
        var ia = order.indexOf(a);
        var ib = order.indexOf(b);
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      })
      .map(function (k) {
        var row = byBrand[k];
        row.saveCny = row.usCny && row.best ? Math.max(0, Math.round((row.usCny - row.best.cny) * 100) / 100) : 0;
        return row;
      });
  }

  function pickTopJargon(jargon) {
    var terms = Array.isArray(jargon && jargon.terms) ? jargon.terms.slice() : [];
    terms.sort(function (a, b) {
      return safeNumber(b.mentions_7d) - safeNumber(a.mentions_7d);
    });
    var topHotId = jargon && jargon.summary && jargon.summary.top_hot_id;
    var lead = terms.find(function (t) { return t.id === topHotId; }) || terms[0] || null;
    return {
      lead: lead,
      topList: terms.slice(0, 4)
    };
  }

  function pickTopSkills(skills) {
    var items = Array.isArray(skills && skills.items) ? skills.items.slice() : [];
    var rising = items.slice().sort(function (a, b) {
      return safeNumber(b.stars_7d_delta) - safeNumber(a.stars_7d_delta) || safeNumber(b.stars) - safeNumber(a.stars);
    }).slice(0, 3);

    var releases = items
      .filter(function (x) { return x.latest_release && (x.status === 'new_release' || x.release_published_at); })
      .sort(function (a, b) {
        var aNew = a.status === 'new_release' ? 1 : 0;
        var bNew = b.status === 'new_release' ? 1 : 0;
        if (bNew !== aNew) return bNew - aNew;
        return String(b.release_published_at || '').localeCompare(String(a.release_published_at || ''));
      })
      .slice(0, 3);

    return { rising: rising, releases: releases };
  }

  function pickIndieSpotlights(indie) {
    var items = Array.isArray(indie && indie.items) ? indie.items : [];
    var byId = {};
    items.forEach(function (it) { byId[it.id] = it; });
    var sp = (indie && indie.spotlights) || {};
    var specs = [
      { key: 'top_rocket', badge: '热度最高', tone: 'gold', item: byId[sp.top_rocket] },
      { key: 'top_debate', badge: '讨论最热', tone: 'coral', item: byId[sp.top_debate] },
      { key: 'top_weird', badge: '非 AI 创意', tone: 'emerald', item: byId[sp.top_weird] }
    ].filter(function (s) { return Boolean(s.item); });

    if (specs.length === 0) {
      return items.slice(0, 3).map(function (it, idx) {
        return { key: 'item-' + idx, badge: '独立推荐', tone: 'indigo', item: it };
      });
    }
    return specs;
  }

  function marketSignal(payload) {
    var market = (payload && payload.market) || {};
    var temp = market.temperature || {};
    var valuations = Array.isArray(market.valuations) ? market.valuations : [];
    var cn10y = safeNumber(market.series && market.series.CN10Y && market.series.CN10Y.latest, 0);

    var cheapValuations = valuations
      .filter(function (v) { return v.pe_percentile != null && Number.isFinite(Number(v.pe_percentile)) && Number(v.pe_percentile) <= 20; })
      .sort(function (a, b) { return Number(a.pe_percentile) - Number(b.pe_percentile); });
    var highDiv = valuations
      .filter(function (v) { return cn10y > 0 && Number(v.dividend_yield) > cn10y; })
      .sort(function (a, b) { return Number(b.dividend_yield) - Number(a.dividend_yield); });

    var tempScore = temp.score == null || temp.score === '' ? NaN : Number(temp.score);
    var marketTone = 'neutral';
    if (Number.isFinite(tempScore)) {
      if (tempScore <= 35) marketTone = 'opportunity';
      else if (tempScore >= 65) marketTone = 'caution';
    }
    var marketFacts = [];
    if (cheapValuations.length > 0) {
      marketFacts.push('低估区：' + cheapValuations.slice(0, 2).map(function (v) {
        return v.name + ' ' + v.pe_percentile + '%分位';
      }).join(' · '));
    }
    if (highDiv.length > 0) {
      marketFacts.push('高股息：' + highDiv[0].name + ' ' + highDiv[0].dividend_yield + '%');
    }
    return {
      id: 'sig-market',
      group: 'markets',
      kicker: '市场水温',
      icon: 'thermostat',
      tone: marketTone,
      headline: Number.isFinite(tempScore)
        ? ('市场温度 ' + tempScore.toFixed(1) + '°' + (temp.weather ? ' · ' + temp.weather : ''))
        : '暂无数据',
      detail: Number.isFinite(tempScore) ? (marketFacts.join('；') || temp.label || '') : '',
      href: '/market/',
      cta: '查看市场'
    };
  }

  function fxSignal(payload) {
    var fx = (payload && payload.fx) || {};
    var fxMap = fx.currencies || {};
    var fxList = ['USD', 'TRY', 'JPY', 'IDR'].map(function (c) { return fxMap[c]; }).filter(function (item) {
      return item && item.percentile != null && item.percentile !== '' && Number.isFinite(Number(item.percentile));
    });
    var lowFx = fxList.filter(function (c) { return c.signal_level === 'low' || safeNumber(c.percentile, 50) <= 25; });
    var deals = computeBestT20Deals(fx);
    var topDeal = deals[0];
    var regions = lowFx.map(function (c) { return c.region || c.code; }).join('、');
    var price = topDeal && topDeal.best ? ' · ' + topDeal.label + ' 最低 ¥' + topDeal.best.cny.toFixed(0) + '/月' : '';
    return {
      id: 'sig-fx',
      group: 'markets',
      kicker: '外区汇率窗口',
      icon: 'currency_exchange',
      tone: lowFx.length > 0 ? 'opportunity' : 'neutral',
      headline: lowFx.length > 0
        ? (lowFx.length + ' 个地区汇率处于近 ' + (fx.window_days || 180) + ' 天低位')
        : (fxList.length ? '外区汇率处于常态区间' : '暂无数据'),
      detail: lowFx.length ? regions + price : (fxList.length ? '查看各地区的 AI 订阅月费' + price : ''),
      href: '/models/subscriptions/',
      cta: '订阅比价'
    };
  }

  // 同步任务按条数保留历史调价，早报只展示本期快照前七天内的变动。
  function recentPriceChanges(payload) {
    var models = payload && payload.models;
    if (!models || !Array.isArray(models.price_changes)) return [];
    var edition = computeFreshness(payload);
    if (!edition.hasDate) return [];
    var reference = new Date(edition.latestDate);
    return models.price_changes.filter(function (item) {
      var date = extractDateStr(item && item.date);
      return date && date <= edition.latestDate && diffDays(date, reference) < 7 &&
        item.name && item.change_pct != null && Number.isFinite(Number(item.change_pct));
    });
  }

  function modelSignal(payload) {
    var models = (payload && payload.models) || {};
    var changes = recentPriceChanges(payload);
    var recentModels = Array.isArray(models.recent) ? models.recent : [];
    var jargonInfo = pickTopJargon(payload && payload.jargon);

    if (changes.length > 0) {
      var firstChange = changes[0];
      return {
        id: 'sig-ai',
        group: 'ai',
        kicker: 'AI 调价提醒',
        changeDate: extractDateStr(firstChange.date),
        icon: 'bolt',
        tone: firstChange.direction === 'down' ? 'opportunity' : 'caution',
        headline: firstChange.name + ' ' + formatSignedPct(firstChange.change_pct, 1),
        detail: firstChange.date + ' 调价 · ' + (firstChange.provider_name || firstChange.name) + '，可在成本罗盘复算月账单。',
        href: '/models/',
        cta: '看调价详情'
      };
    }
    if (recentModels.length > 0) {
      var latestM = recentModels[0];
      return {
        id: 'sig-ai',
        group: 'ai',
        kicker: 'AI 模型上新',
        icon: 'deployed_code',
        tone: 'info',
        headline: latestM.name + (latestM.context ? ' · ' + formatContextWindow(latestM.context) + ' 上下文' : '（' + latestM.provider_name + '）'),
        detail: (latestM.release_date ? latestM.release_date + ' 发布 · ' : '') +
          '每百万词元输入 ' + formatPrice(latestM.cost && latestM.cost.input) + ' / 输出 ' + formatPrice(latestM.cost && latestM.cost.output) +
          (jargonInfo.lead ? ' · 本周热词：' + jargonInfo.lead.term : ''),
        href: '/models/',
        cta: '模型图谱'
      };
    }
    return {
      id: 'sig-ai',
      group: 'ai',
      kicker: 'AI 动态',
      icon: 'deployed_code',
      tone: 'info',
      headline: '暂无数据',
      detail: '',
      href: '/models/',
      cta: '进入 AI 专区'
    };
  }

  function indieSignal(payload) {
    var spotlights = pickIndieSpotlights(payload && payload.indie);
    var skillInfo = pickTopSkills(payload && payload.skills);
    var topIndie = spotlights[0] && spotlights[0].item;
    var label = topIndie && spotlights[0].key === 'top_rocket' ? '掘金榜首' : (topIndie && spotlights[0].badge);
    var topSkill = skillInfo.rising[0];
    return {
      id: 'sig-builders',
      group: 'builders',
      kicker: '独立与开源热点',
      icon: 'radar',
      tone: 'accent',
      headline: topIndie ? (label + '：' + (topIndie.name_zh || topIndie.name)) : '暂无数据',
      detail: topIndie ? [
        topIndie.tagline_zh || topIndie.zh_digest || topIndie.tagline,
        topSkill && safeNumber(topSkill.stars_7d_delta) > 0
          ? ('Skills 7日+' + formatCompactNumber(topSkill.stars_7d_delta) + '★（' + topSkill.title + '）')
          : ''
      ].filter(Boolean).join(' ｜ ') : '',
      href: '/indie/',
      cta: '去掘金'
    };
  }

  function deriveSignals(payload) {
    return [marketSignal(payload), fxSignal(payload), modelSignal(payload), indieSignal(payload)];
  }

  function buildSparklineSvg(points, isUp) {
    var values = (Array.isArray(points) ? points : [])
      .map(function (pt) { return Array.isArray(pt) ? Number(pt[1]) : Number(pt); })
      .filter(function (v) { return Number.isFinite(v); });

    if (values.length < 2) {
      return '<svg class="bf-spark" viewBox="0 0 84 26" aria-hidden="true"><line x1="2" y1="13" x2="82" y2="13" stroke="currentColor" stroke-opacity="0.35" stroke-width="1.5" stroke-dasharray="3 3"/></svg>';
    }

    var min = Math.min.apply(null, values);
    var max = Math.max.apply(null, values);
    var span = max - min;
    var w = 84;
    var h = 26;
    var padX = 2;
    var padY = 3;
    var coords = values.map(function (v, idx) {
      var x = padX + (idx / (values.length - 1)) * (w - padX * 2);
      var norm = span > 0 ? (v - min) / span : 0.5;
      var y = (h - padY) - norm * (h - padY * 2);
      return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
    });

    var poly = coords.map(function (c) { return c[0] + ',' + c[1]; }).join(' ');
    var last = coords[coords.length - 1];
    var cls = isUp === true ? ' is-up' : (isUp === false ? ' is-down' : '');
    return '<svg class="bf-spark' + cls + '" viewBox="0 0 84 26" aria-hidden="true">' +
      '<polyline fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" points="' + poly + '"/>' +
      '<circle cx="' + last[0] + '" cy="' + last[1] + '" r="2.2" fill="currentColor"/>' +
      '</svg>';
  }

  function formatBriefText(payload, format) {
    var isMd = format !== 'plain';
    var freshness = computeFreshness(payload);
    var signals = deriveSignals(payload);
    var market = (payload && payload.market) || {};
    var series = market.series || {};
    var fx = (payload && payload.fx) || {};
    var fxMap = fx.currencies || {};
    var deals = computeBestT20Deals(fx);
    var models = (payload && payload.models) || {};
    var jargonInfo = pickTopJargon(payload && payload.jargon);
    var spotlights = pickIndieSpotlights(payload && payload.indie);
    var skillInfo = pickTopSkills(payload && payload.skills);

    var edition = briefEdition(freshness);
    var heading = edition.title + ' · ' + edition.date;
    var lines = [];
    if (isMd) {
      lines.push('# ' + heading);
      lines.push('');
      lines.push('> 8 源静态聚合（市场 / 汇率 / 70城房价 / 工具动态 / AI 模型 / AI 黑话 / 掘金 / Skills） · 来源：sohod.cn/brief/');
      lines.push('');
      lines.push('## 一、关键信号');
    } else {
      lines.push('【' + heading + '】');
      lines.push('—— 关键信号 ——');
    }

    signals.forEach(function (sig) {
      lines.push((isMd ? '- **' + sig.kicker + '**：' : '• ' + sig.kicker + '：') + sig.headline + (sig.detail ? ' — ' + sig.detail : ''));
    });

    lines.push('');
    lines.push(isMd ? '## 二、市场与宽基估值（' + (market.as_of || '—') + '）' : '—— 市场与估值（' + (market.as_of || '—') + '）——');
    var assetKeys = Array.isArray(market.asset_order) && market.asset_order.length
      ? market.asset_order
      : ['SSEC', 'HSI', 'SP500', 'NASDAQCOM', 'GOLD', 'DCOILWTICO'];
    assetKeys.forEach(function (key) {
      var s = series[key];
      if (!s) return;
      var valStr = formatSeriesValue(s.latest, s.decimals, s.unit);
      lines.push((isMd ? '- ' : '• ') + (s.short_name || s.name) + '：' + valStr + '（日 ' + formatSignedPct(s.change_1d_pct, 2) + '，3年 ' + Math.round(safeNumber(s.percentile_3y)) + '%分位）');
    });

    var cheapVals = (Array.isArray(market.valuations) ? market.valuations : [])
      .filter(function (v) { return Number(v.pe_percentile) <= 25; })
      .sort(function (a, b) { return Number(a.pe_percentile) - Number(b.pe_percentile); });
    if (cheapVals.length) {
      lines.push((isMd ? '- **低估宽基**：' : '• 低估宽基：') + cheapVals.map(function (v) {
        return v.name + '（PE ' + v.pe + ' / ' + v.pe_percentile + '%分位 / 股息 ' + v.dividend_yield + '%）';
      }).join('；'));
    }

    var housing = payload && payload.housing;
    if (housing && housing.secondhand) {
      var hsSec = housing.secondhand;
      var hsTiers = hsSec.tiers || {};
      var tierParts = ['tier1', 'tier2', 'tier3'].map(function (k) {
        var ti = hsTiers[k];
        return ti ? (ti.label + '环比 ' + formatSignedPct(ti.avg_mom, 2)) : '';
      }).filter(Boolean).join(' · ');
      lines.push((isMd ? '- **70城二手房（' + (housing.as_of || '—') + '）**：' : '• 70城二手房（' + (housing.as_of || '—') + '）：') +
        '环比涨 ' + safeNumber(hsSec.mom_up) + ' 城 / 跌 ' + safeNumber(hsSec.mom_down) + ' 城' +
        (tierParts ? '（' + tierParts + '）' : ''));
    }

    lines.push('');
    lines.push(isMd ? '## 三、外区汇率与 AI 订阅（' + (fx.as_of || '—') + '）' : '—— 外区汇率与订阅（' + (fx.as_of || '—') + '）——');
    ['USD', 'TRY', 'JPY', 'IDR'].forEach(function (code) {
      var c = fxMap[code];
      if (!c) return;
      lines.push((isMd ? '- ' : '• ') + c.region + ' ' + c.unit_label + ' = ¥' + c.display_rate + '（180D ' + c.percentile + '%分位 · ' + (c.signal_label || '常规') + '）');
    });
    if (deals.length) {
      lines.push((isMd ? '- **$20 档最优折算**：' : '• $20 档最优折算：') + deals.slice(0, 3).map(function (d) {
        return d.label + ' ' + d.best.region + ' ¥' + d.best.cny.toFixed(0) + '/月';
      }).join(' · '));
    }

    lines.push('');
    lines.push(isMd ? '## 四、三大 AI 工具版本与模型动态' : '—— 三大 AI 工具与模型 ——');
    var flagships = Array.isArray(payload && payload.releases && payload.releases.flagships)
      ? payload.releases.flagships
      : [];
    if (flagships.length) {
      var byFam = {};
      flagships.forEach(function (f) {
        if (!f.family) return;
        if (!byFam[f.family]) byFam[f.family] = {};
        byFam[f.family][f.track || 'app'] = f;
      });
      [['claude', 'Claude Code'], ['codex', 'Codex'], ['antigravity', 'Antigravity']].forEach(function (pair) {
        var row = byFam[pair[0]];
        if (!row) return;
        var parts = [];
        if (row.app) parts.push('App ' + (row.app.display_version || '—'));
        if (row.cli) parts.push('CLI ' + (row.cli.display_version || '—'));
        if (parts.length) {
          lines.push((isMd ? '- **' + pair[1] + '**：' : '• ' + pair[1] + '：') + parts.join(' / '));
        }
      });
    }
    var changes = recentPriceChanges(payload);
    if (changes.length) {
      changes.slice(0, 3).forEach(function (ch) {
        lines.push((isMd ? '- **调价**：' : '• 调价：') + ch.date + ' ' + ch.name + '（' + ch.provider_name + '）' + formatSignedPct(ch.change_pct, 1));
      });
    }
    (Array.isArray(models.recent) ? models.recent : []).slice(0, 3).forEach(function (m) {
      lines.push((isMd ? '- 上新：' : '• 上新：') + m.name + '（' + m.provider_name + '，' + (m.release_date || '—') + '）输入 ' + formatPrice(m.cost && m.cost.input) + ' / 输出 ' + formatPrice(m.cost && m.cost.output));
    });
    if (jargonInfo.lead) {
      lines.push((isMd ? '- **本周头号黑话**：' : '• 本周热词：') + jargonInfo.lead.term + ' — ' + jargonInfo.lead.human);
    }

    lines.push('');
    lines.push(isMd ? '## 五、掘金独立新作 & Skills 活跃榜' : '—— 掘金 & Skills ——');
    spotlights.forEach(function (sp) {
      var it = sp.item;
      var desc = it.tagline_zh || it.zh_digest || it.tagline || '';
      lines.push((isMd ? '- [' + sp.badge + '] **' + (it.name_zh || it.name) + '**：' : '• [' + sp.badge + '] ' + (it.name_zh || it.name) + '：') + desc);
    });
    if (skillInfo.rising.length) {
      lines.push((isMd ? '- **Skills 7日涨星 Top3**：' : '• Skills 7日涨星：') + skillInfo.rising.map(function (sk) {
        return sk.title + '(+' + formatCompactNumber(sk.stars_7d_delta) + '★)';
      }).join(' · '));
    }

    return lines.join('\n');
  }

  function loadReadState(dateKey) {
    try {
      var raw = window.localStorage.getItem(STORAGE_READ_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      if (!parsed || parsed.date !== dateKey || !parsed.read || typeof parsed.read !== 'object') {
        return {};
      }
      return parsed.read;
    } catch (err) {
      return {};
    }
  }

  function saveReadState(dateKey, readMap) {
    try {
      window.localStorage.setItem(STORAGE_READ_KEY, JSON.stringify({ date: dateKey, read: readMap }));
    } catch (err) {
      /* Ignore storage quota or private mode errors. */
    }
  }

  function getIndieVaultCount() {
    try {
      var raw = window.localStorage.getItem(INDIE_VAULT_KEY);
      if (!raw) return 0;
      var parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.length : 0;
    } catch (err) {
      return 0;
    }
  }

  function renderCardHeader(cfg, isRead) {
    return '<div class="bf-card__head">' +
      '<div class="bf-card__title-wrap">' +
        '<span class="bf-card__icon material-symbols-rounded" aria-hidden="true">' + escapeHtml(cfg.icon) + '</span>' +
        '<div>' +
          '<h3>' + escapeHtml(cfg.title) + '</h3>' +
          '<span class="bf-card__meta">' + escapeHtml(cfg.meta) + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="bf-card__actions">' +
        '<button class="bf-check-btn' + (isRead ? ' is-checked' : '') + '" type="button" data-bf-toggle-read="' + escapeHtml(cfg.id) + '" aria-pressed="' + String(Boolean(isRead)) + '" title="标记该板块今日已阅">' +
          '<span class="material-symbols-rounded" aria-hidden="true">' + (isRead ? 'check_circle' : 'radio_button_unchecked') + '</span>' +
          '<span>' + (isRead ? '已阅' : '标记已阅') + '</span>' +
        '</button>' +
        '<a class="bf-card__link" href="' + escapeHtml(cfg.href) + '">' +
          '<span>' + escapeHtml(cfg.linkLabel) + '</span>' +
          '<span class="material-symbols-rounded" aria-hidden="true">arrow_forward</span>' +
        '</a>' +
      '</div>' +
    '</div>';
  }

  function renderMarketCard(payload, baseurl, isRead) {
    var market = payload.market || {};
    var series = market.series || {};
    var temp = market.temperature || {};
    var assetKeys = Array.isArray(market.asset_order) && market.asset_order.length
      ? market.asset_order
      : ['SSEC', 'HSI', 'SP500', 'NASDAQCOM', 'GOLD', 'DCOILWTICO'];

    var assetTiles = assetKeys.map(function (key) {
      var s = series[key];
      if (!s) return '';
      var hasPct = s.change_1d_pct !== null && s.change_1d_pct !== undefined && s.change_1d_pct !== '' && Number.isFinite(Number(s.change_1d_pct));
      var pct = hasPct ? Number(s.change_1d_pct) : NaN;
      var isUp = hasPct ? pct >= 0 : null;
      var trendCls = isUp === true ? 'is-up' : (isUp === false ? 'is-down' : '');
      var valStr = formatSeriesValue(s.latest, s.decimals, '');
      var pct3y = Math.round(safeNumber(s.percentile_3y));
      return '<div class="bf-asset-tile">' +
        '<div class="bf-asset-tile__top">' +
          '<span class="bf-asset-tile__name">' + escapeHtml(s.short_name || s.name) + '</span>' +
          '<span class="bf-asset-tile__chg ' + trendCls + '">' + escapeHtml(formatSignedPct(s.change_1d_pct, 2)) + '</span>' +
        '</div>' +
        '<div class="bf-asset-tile__mid">' +
          '<strong>' + escapeHtml(valStr) + '</strong>' +
          buildSparklineSvg(s.recent, isUp) +
        '</div>' +
        '<div class="bf-asset-tile__bar" title="近 3 年分位 ' + pct3y + '%">' +
          '<span style="width:' + Math.min(100, Math.max(0, pct3y)) + '%"></span>' +
        '</div>' +
        '<div class="bf-asset-tile__foot">3Y 分位 ' + pct3y + '%</div>' +
      '</div>';
    }).join('');

    var cn10y = safeNumber(series.CN10Y && series.CN10Y.latest, 0);
    var valuations = Array.isArray(market.valuations) ? market.valuations : [];
    var cheap = valuations.filter(function (v) { return Number(v.pe_percentile) <= 25; })
      .sort(function (a, b) { return Number(a.pe_percentile) - Number(b.pe_percentile); })
      .slice(0, 3);
    var highDiv = valuations.filter(function (v) { return cn10y > 0 && Number(v.dividend_yield) > cn10y; })
      .sort(function (a, b) { return Number(b.dividend_yield) - Number(a.dividend_yield); })
      .slice(0, 2);

    var valChips = cheap.map(function (v) {
      return '<span class="bf-chip bf-chip--good">低估 · ' + escapeHtml(v.name) + ' ' + escapeHtml(v.pe_percentile) + '%分位</span>';
    }).concat(highDiv.map(function (v) {
      return '<span class="bf-chip bf-chip--amber">高息 · ' + escapeHtml(v.name) + ' ' + escapeHtml(v.dividend_yield) + '%</span>';
    })).join('');

    var macroLine = ['CN10Y', 'DGS10', 'DEXCHUS'].map(function (k) {
      var s = series[k];
      if (!s) return '';
      return '<span>' + escapeHtml(s.short_name || s.name) + ' <strong>' + escapeHtml(formatSeriesValue(s.latest, s.decimals, s.unit)) + '</strong></span>';
    }).filter(Boolean).join('');

    return renderCardHeader({
      id: 'market',
      icon: 'thermostat',
      title: '市场快览',
      meta: '截至 ' + (market.as_of || '—') + (temp.score != null ? ' · 温度 ' + Number(temp.score).toFixed(1) + '°（' + (temp.weather || '') + '）' : ''),
      href: baseurl + '/market/',
      linkLabel: '完整市场'
    }, isRead) +
    '<div class="bf-card__body">' +
      '<div class="bf-asset-grid">' + assetTiles + '</div>' +
      (macroLine ? '<div class="bf-macro-strip">' + macroLine + '</div>' : '') +
      (valChips ? '<div class="bf-chip-row">' + valChips + '</div>' : '') +
    '</div>';
  }

  function renderFxCard(payload, baseurl, isRead) {
    var fx = payload.fx || {};
    var currencies = fx.currencies || {};
    var codes = ['USD', 'TRY', 'JPY', 'IDR'];

    var fxRows = codes.map(function (code) {
      var c = currencies[code];
      if (!c) return '';
      var pct = Math.min(100, Math.max(0, safeNumber(c.percentile, 50)));
      var isLow = c.signal_level === 'low' || pct <= 25;
      var isHigh = c.signal_level === 'high' || pct >= 75;
      var badgeCls = isLow ? 'is-low' : (isHigh ? 'is-high' : 'is-mid');
      var badgeText = isLow ? '半年低位' : (isHigh ? '半年偏高' : '常态区间');
      return '<div class="bf-fx-tile">' +
        '<div class="bf-fx-tile__top">' +
          '<span class="bf-fx-tile__region">' + escapeHtml(c.region) + ' <small>' + escapeHtml(c.code) + '</small></span>' +
          '<span class="bf-fx-badge ' + badgeCls + '">' + badgeText + '</span>' +
        '</div>' +
        '<div class="bf-fx-tile__rate"><strong>¥' + escapeHtml(c.display_rate) + '</strong><span>/ ' + escapeHtml(c.unit_label) + '</span></div>' +
        '<div class="bf-fx-tile__meter"><span style="left:' + pct + '%"></span></div>' +
        '<div class="bf-fx-tile__foot"><span>180D 分位 ' + pct + '%</span><span>日 ' + escapeHtml(formatSignedPct(c.change_1d_pct, 2)) + '</span></div>' +
      '</div>';
    }).join('');

    var deals = computeBestT20Deals(fx).slice(0, 3);
    var dealRows = deals.map(function (d) {
      return '<div class="bf-deal-row">' +
        '<span>' + escapeHtml(d.label) + ' <small>$20 档最优</small></span>' +
        '<strong>' + escapeHtml(d.best.region) + ' ¥' + d.best.cny.toFixed(0) + '/月' +
          (d.saveCny >= 2 ? ' <em>比美区省 ¥' + d.saveCny.toFixed(0) + '</em>' : '') +
        '</strong>' +
      '</div>';
    }).join('');

    return renderCardHeader({
      id: 'fx',
      icon: 'currency_exchange',
      title: '外区汇率与订阅',
      meta: '截至 ' + (fx.as_of || '—') + ' · 180 天高低位窗口',
      href: baseurl + '/models/subscriptions/',
      linkLabel: '订阅比价'
    }, isRead) +
    '<div class="bf-card__body">' +
      '<div class="bf-fx-grid">' + fxRows + '</div>' +
      (dealRows ? '<div class="bf-deal-list">' + dealRows + '</div>' : '') +
    '</div>';
  }

  function renderHousingCard(payload, baseurl, isRead) {
    var housing = (payload && payload.housing) || {};
    var sec = housing.secondhand || {};
    var tiers = sec.tiers || {};

    var tierTiles = ['tier1', 'tier2', 'tier3'].map(function (k) {
      var ti = tiers[k];
      if (!ti) return '';
      var isUp = Number(ti.avg_mom) > 0;
      var trendCls = Number(ti.avg_mom) === 0 ? '' : (isUp ? 'is-up' : 'is-down');
      return '<div class="bf-asset-tile">' +
        '<div class="bf-asset-tile__top">' +
          '<span class="bf-asset-tile__name">' + escapeHtml(ti.label) + '城市</span>' +
          '<span class="bf-asset-tile__chg ' + trendCls + '">' + escapeHtml(formatSignedPct(ti.avg_mom, 2)) + '</span>' +
        '</div>' +
        '<div class="bf-asset-tile__foot">同比 ' + escapeHtml(formatSignedPct(ti.avg_yoy, 2)) + ' · 5Y回撤 ' + escapeHtml(formatSignedPct(ti.avg_drawdown, 1)) + '</div>' +
      '</div>';
    }).join('');

    var breadthLine = '<div class="bf-macro-strip">' +
      '<span>二手环比涨 <strong>' + safeNumber(sec.mom_up) + ' 城</strong></span>' +
      '<span>持平 <strong>' + safeNumber(sec.mom_flat) + ' 城</strong></span>' +
      '<span>下跌 <strong>' + safeNumber(sec.mom_down) + ' 城</strong></span>' +
    '</div>';

    var extremeChips = [];
    if (sec.top_mom) {
      extremeChips.push('<span class="bf-chip bf-chip--amber">环比领涨 · ' + escapeHtml(sec.top_mom.city) + ' ' + escapeHtml(formatSignedPct(sec.top_mom.mom, 1)) + '</span>');
    }
    if (sec.bottom_mom) {
      extremeChips.push('<span class="bf-chip bf-chip--good">环比垫底 · ' + escapeHtml(sec.bottom_mom.city) + ' ' + escapeHtml(formatSignedPct(sec.bottom_mom.mom, 1)) + '</span>');
    }

    return renderCardHeader({
      id: 'housing',
      icon: 'apartment',
      title: '70城房价月报',
      meta: '截至 ' + (housing.as_of || '—') + ' · 国家统计局二手住宅口径',
      href: baseurl + '/housing/',
      linkLabel: '70城明细'
    }, isRead) +
    '<div class="bf-card__body">' +
      '<div class="bf-asset-grid">' + (tierTiles || '<p class="bf-empty">暂无月度数据。</p>') + '</div>' +
      breadthLine +
      (extremeChips.length ? '<div class="bf-chip-row">' + extremeChips.join('') + '</div>' : '') +
    '</div>';
  }

  function renderIndieCard(payload, baseurl, isRead) {
    var indie = payload.indie || {};
    var summary = indie.summary || {};
    var spotlights = pickIndieSpotlights(indie);
    var vaultCount = getIndieVaultCount();

    var listHtml = spotlights.map(function (sp) {
      var it = sp.item;
      var title = it.name_zh || it.name;
      var sub = it.tagline_zh || it.zh_digest || it.tagline || '';
      var stats = [];
      if (safeNumber(it.github_stars) > 0) stats.push('★ ' + formatCompactNumber(it.github_stars));
      if (safeNumber(it.hn_points) > 0) stats.push('HN ' + it.hn_points);
      if (safeNumber(it.hn_comments) > 0) stats.push(it.hn_comments + ' 评');
      if (!it.is_ai) stats.push('非 AI');
      return '<a class="bf-list-item" href="' + escapeHtml(baseurl + '/indie/#' + encodeURIComponent(it.id)) + '">' +
        '<div class="bf-list-item__top">' +
          '<span class="bf-pill bf-pill--' + escapeHtml(sp.tone) + '">' + escapeHtml(sp.badge) + '</span>' +
          '<strong>' + escapeHtml(title) + '</strong>' +
          (it.name_zh && it.name && it.name_zh !== it.name ? '<small class="bf-list-item__en">' + escapeHtml(it.name) + '</small>' : '') +
        '</div>' +
        '<p>' + escapeHtml(sub) + '</p>' +
        (stats.length ? '<div class="bf-list-item__meta">' + stats.map(escapeHtml).join(' · ') + '</div>' : '') +
      '</a>';
    }).join('');

    var foot = '<div class="bf-inline-note">' +
      '<span>近窗收录 <strong>' + safeNumber(summary.wild_count) + '</strong> 款独立新作（AI 占比 ' + safeNumber(summary.ai_ratio_pct) + '%）</span>' +
      (vaultCount > 0 ? '<a href="' + escapeHtml(baseurl + '/indie/') + '">已收藏 ' + vaultCount + ' 项 →</a>' : '') +
    '</div>';

    return renderCardHeader({
      id: 'indie',
      icon: 'radar',
      title: '掘金精选',
      meta: '截至 ' + (indie.as_of || '—') + ' · Show HN / GitHub / PH',
      href: baseurl + '/indie/',
      linkLabel: '全部掘金'
    }, isRead) +
    '<div class="bf-card__body">' +
      '<div class="bf-list">' + (listHtml || '<p class="bf-empty">暂无精选条目。</p>') + '</div>' +
      foot +
    '</div>';
  }

  function renderModelsCard(payload, baseurl, isRead) {
    var models = payload.models || {};
    var changes = recentPriceChanges(payload);
    var recent = Array.isArray(models.recent) ? models.recent.slice(0, 4) : [];

    var changeHtml = '';
    if (changes.length > 0) {
      changeHtml = '<div class="bf-alert-strip">' +
        '<span class="material-symbols-rounded" aria-hidden="true">bolt</span>' +
        '<div><strong>近期价格变动：</strong>' +
        changes.slice(0, 2).map(function (c) {
          return escapeHtml(c.date) + ' ' + escapeHtml(c.name) + ' ' + escapeHtml(formatSignedPct(c.change_pct, 1));
        }).join(' · ') +
        '</div></div>';
    }

    var rowsHtml = recent.map(function (m) {
      var href = baseurl + '/models/#' + encodeURIComponent(m.anchor || m.id || '');
      return '<a class="bf-model-row" href="' + escapeHtml(href) + '">' +
        '<div class="bf-model-row__main">' +
          '<strong>' + escapeHtml(m.name) + '</strong>' +
          '<span>' + escapeHtml(m.provider_name) + ' · ' + escapeHtml(m.release_date || '—') + ' · ' + escapeHtml(formatContextWindow(m.context)) + ' 上下文</span>' +
        '</div>' +
        '<div class="bf-model-row__price">' +
          '<span>入 ' + escapeHtml(formatPrice(m.cost && m.cost.input)) + '</span>' +
          '<span>出 ' + escapeHtml(formatPrice(m.cost && m.cost.output)) + '</span>' +
        '</div>' +
      '</a>';
    }).join('');

    return renderCardHeader({
      id: 'models',
      icon: 'deployed_code',
      title: 'AI 模型动态',
      meta: '同步于 ' + (extractDateStr(models.updated_at) || '—') + ' · 在库 ' + safeNumber(models.total_models) + ' 款',
      href: baseurl + '/models/',
      linkLabel: '模型图谱'
    }, isRead) +
    '<div class="bf-card__body">' +
      changeHtml +
      '<div class="bf-model-list">' + (rowsHtml || '<p class="bf-empty">暂无近期模型数据。</p>') + '</div>' +
      '<div class="bf-inline-note"><span>单位：美元 / 百万 Token（原厂 API 价）</span><a href="' + escapeHtml(baseurl + '/models/cost/') + '">去成本罗盘精算 →</a></div>' +
    '</div>';
  }

  function renderJargonCard(payload, baseurl, isRead) {
    var jargon = payload.jargon || {};
    var info = pickTopJargon(jargon);
    var emerging = Array.isArray(jargon.emerging) ? jargon.emerging.slice(0, 5) : [];

    var leadHtml = '';
    if (info.lead) {
      leadHtml = '<a class="bf-jargon-lead" href="' + escapeHtml(baseurl + '/models/jargon/#' + encodeURIComponent(info.lead.id)) + '">' +
        '<div class="bf-jargon-lead__top">' +
          '<span class="bf-pill bf-pill--indigo">本周头号热词</span>' +
          '<span class="bf-jargon-lead__count">7日提及 ' + safeNumber(info.lead.mentions_7d) + ' 次</span>' +
        '</div>' +
        '<h4>' + escapeHtml(info.lead.term) + ' <small>' + escapeHtml(info.lead.zh || '') + '</small></h4>' +
        '<p><strong>说人话：</strong>' + escapeHtml(info.lead.human) + '</p>' +
      '</a>';
    }

    var otherHot = info.topList.filter(function (t) { return !info.lead || t.id !== info.lead.id; }).slice(0, 3);
    var hotRows = otherHot.map(function (t) {
      return '<a class="bf-jargon-mini" href="' + escapeHtml(baseurl + '/models/jargon/#' + encodeURIComponent(t.id)) + '">' +
        '<strong>' + escapeHtml(t.term) + '</strong>' +
        '<span>' + safeNumber(t.mentions_7d) + ' 次</span>' +
      '</a>';
    }).join('');

    var emChips = emerging.map(function (em) {
      return '<span class="bf-chip">' + escapeHtml(em.phrase) + ' <em>×' + safeNumber(em.count) + '</em></span>';
    }).join('');

    return renderCardHeader({
      id: 'jargon',
      icon: 'translate',
      title: 'AI 黑话周报',
      meta: (jargon.week_id || extractDateStr(jargon.snapshot_date) || '—') + ' · 扫描 ' + safeNumber(jargon.summary && jargon.summary.scanned_docs) + ' 篇社区样本',
      href: baseurl + '/models/jargon/',
      linkLabel: '黑话辞典'
    }, isRead) +
    '<div class="bf-card__body">' +
      (leadHtml || '<p class="bf-empty">本周热词数据正在准备中。</p>') +
      (hotRows ? '<div class="bf-jargon-row">' + hotRows + '</div>' : '') +
      (emChips ? '<div class="bf-subblock"><span class="bf-subblock__label">新冒头热词（Emerging）</span><div class="bf-chip-row">' + emChips + '</div></div>' : '') +
    '</div>';
  }

  function renderSkillsCard(payload, baseurl, isRead) {
    var skills = payload.skills || {};
    var summary = skills.summary || {};
    var info = pickTopSkills(skills);

    var risingHtml = info.rising.map(function (sk, idx) {
      var href = baseurl + '/skills/#' + encodeURIComponent(sk.id);
      return '<a class="bf-skill-row" href="' + escapeHtml(href) + '">' +
        '<span class="bf-rank">' + (idx + 1) + '</span>' +
        '<div class="bf-skill-row__main">' +
          '<strong>' + escapeHtml(sk.title) + '</strong>' +
          '<span>' + escapeHtml(sk.repo) + ' · 总星标 ' + escapeHtml(formatCompactNumber(sk.stars)) + '</span>' +
        '</div>' +
        '<span class="bf-skill-delta">+' + escapeHtml(formatCompactNumber(sk.stars_7d_delta)) + '★</span>' +
      '</a>';
    }).join('');

    var relHtml = info.releases.map(function (sk) {
      var relUrl = safeUrl(sk.release_url) || safeUrl(sk.github_url) || (baseurl + '/skills/#' + encodeURIComponent(sk.id));
      var external = /^https?:\/\//i.test(relUrl);
      return '<a class="bf-chip bf-chip--link" href="' + escapeHtml(relUrl) + '"' + (external ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' +
        '<span>' + escapeHtml(sk.title) + '</span>' +
        '<em>' + escapeHtml(sk.latest_release) + '</em>' +
      '</a>';
    }).join('');

    return renderCardHeader({
      id: 'skills',
      icon: 'extension',
      title: 'Skills 活跃雷达',
      meta: '截至 ' + (skills.snapshot_date || '—') + ' · 活跃 ' + safeNumber(summary.active_7d_count) + '/' + safeNumber(summary.total_repos),
      href: baseurl + '/skills/',
      linkLabel: 'Skill 广场'
    }, isRead) +
    '<div class="bf-card__body">' +
      '<div class="bf-subblock"><span class="bf-subblock__label">7 日涨星最快 Top 3</span><div class="bf-skill-list">' + (risingHtml || '<p class="bf-empty">暂无活跃数据。</p>') + '</div></div>' +
      (relHtml ? '<div class="bf-subblock"><span class="bf-subblock__label">近期新发版本（New Releases）</span><div class="bf-chip-row">' + relHtml + '</div></div>' : '') +
    '</div>';
  }

  function renderSignals(container, signals, baseurl, activeFilter) {
    if (!container) return;
    var visible = activeFilter === 'all'
      ? signals
      : signals.filter(function (s) { return s.group === activeFilter; });

    container.innerHTML = visible.map(function (sig) {
      return '<a class="bf-signal bf-signal--' + escapeHtml(sig.tone) + '" href="' + escapeHtml(baseurl + sig.href) + '" data-spotlight>' +
        '<div class="bf-signal__head">' +
          '<span class="bf-signal__kicker"><span class="material-symbols-rounded" aria-hidden="true">' + escapeHtml(sig.icon) + '</span>' + escapeHtml(sig.kicker) + '</span>' +
          '<span class="bf-signal__cta">' + escapeHtml(sig.cta) + ' →</span>' +
        '</div>' +
        '<strong>' + escapeHtml(sig.headline) + '</strong>' +
        '<p>' + escapeHtml(sig.detail) + '</p>' +
      '</a>';
    }).join('');
  }

  function renderFreshness(container, freshness, baseurl) {
    if (!container) return;
    container.innerHTML = freshness.items.map(function (item) {
      var statusLabel = item.status === 'fresh' ? '最新' : (item.status === 'ok' ? '正常' : (item.status === 'stale' ? '待更新' : '未知'));
      return '<a class="bf-fresh-item bf-fresh-item--' + escapeHtml(item.status) + '" href="' + escapeHtml(baseurl + item.href) + '">' +
        '<span class="bf-fresh-item__dot" aria-hidden="true"></span>' +
        '<div><strong>' + escapeHtml(item.label) + '</strong><small>' + escapeHtml(item.cadence) + '同步 · ' + escapeHtml(item.date) + '</small></div>' +
        '<em>' + statusLabel + '</em>' +
      '</a>';
    }).join('');
  }

  function copyToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve();
        else reject(new Error('copy failed'));
      } catch (err) {
        reject(err);
      }
    });
  }

  function renderFlagshipApps(container, payload, baseurl) {
    if (!container) return;
    var list = Array.isArray(payload && payload.releases && payload.releases.flagships)
      ? payload.releases.flagships
      : [];
    var byId = {};
    list.forEach(function (item) { byId[item.id] = item; });

    var specs = [
      { key: 'claude', title: 'Claude Code', vendor: 'Anthropic', appId: 'claude-desktop', cliId: 'claude-code', tone: 'claude' },
      { key: 'codex', title: 'Codex', vendor: 'OpenAI', appId: 'codex-app', cliId: 'codex-cli', tone: 'codex' },
      { key: 'antigravity', title: 'Antigravity', vendor: 'Google', appId: 'antigravity-app', cliId: 'antigravity-cli', tone: 'antigravity' }
    ];

    container.innerHTML = specs.map(function (sp) {
      var app = byId[sp.appId];
      var cli = byId[sp.cliId];
      var lead = app || cli;
      var hl = lead && lead.highlight_zh ? lead.highlight_zh : '点击查看完整双轨发版记录与更新亮点。';
      var href = baseurl + '/releases/#' + encodeURIComponent(lead ? lead.id : sp.appId);
      return '<a class="bf-app-card bf-app-card--' + sp.tone + '" href="' + escapeHtml(href) + '">' +
        '<div class="bf-app-card__head">' +
          '<strong>' + escapeHtml(sp.title) + '</strong>' +
          '<span>' + escapeHtml(sp.vendor) + '</span>' +
        '</div>' +
        '<div class="bf-app-card__tracks">' +
          '<div><small>Desktop App</small><b>' + escapeHtml(app && app.display_version ? app.display_version : '—') + '</b><em>' + escapeHtml(extractDateStr(app && app.published_at) || '—') + '</em></div>' +
          '<div><small>CLI</small><b>' + escapeHtml(cli && cli.display_version ? cli.display_version : '—') + '</b><em>' + escapeHtml(extractDateStr(cli && cli.published_at) || '—') + '</em></div>' +
        '</div>' +
        '<p>' + escapeHtml(hl) + '</p>' +
      '</a>';
    }).join('');
  }

  function renderHomeBrief(root, payload) {
    var freshness = computeFreshness(payload);
    var sources = {};
    freshness.items.forEach(function (item) { sources[item.id] = item; });
    var edition = briefEdition(freshness);
    root.querySelector('[data-brief-date]').textContent = edition.label;
    root.querySelector('h1').textContent = edition.title;

    var bySignal = { 'sig-market': sources.market, 'sig-fx': sources.fx, 'sig-ai': sources.models, 'sig-builders': sources.indie };
    deriveSignals(payload).forEach(function (signal) {
      var story = root.querySelector('[data-signal="' + signal.id + '"]');
      var source = bySignal[signal.id];
      var time = story.querySelector('time');
      var date = signal.changeDate || extractDateStr(source.date);
      if (!date) {
        time.textContent = '日期未知';
      } else {
        time.dateTime = date;
        time.textContent = date.slice(0, 4) === freshness.latestDate.slice(0, 4)
          ? date.slice(5).replace('-', '.') : date;
      }
      story.querySelector('h2').textContent = signal.headline;
      story.querySelector('p').textContent = signal.detail;
    });
  }

  function initDailyBrief() {
    var rootEl = document.querySelector('[data-brief-hub]');
    var dataEl = document.getElementById('daily-brief-data');
    var home = document.querySelector('[data-home-brief]');
    if ((!rootEl && !home) || !dataEl) return;

    var payload;
    try {
      payload = JSON.parse(dataEl.textContent || '{}');
    } catch (err) {
      return;
    }

    if (home) return renderHomeBrief(home, payload);

    var baseurl = payload.baseurl || '';
    var todayKey = getLocalDateKey(new Date());
    var readMap = loadReadState(todayKey);
    var activeFilter = 'all';

    var freshness = computeFreshness(payload);
    var signals = deriveSignals(payload);

    var dateMetaEl = rootEl.querySelector('[data-bf-date-meta]');
    var leadEl = rootEl.querySelector('[data-bf-lead]');
    var progressEl = rootEl.querySelector('[data-bf-progress]');
    var resetReadBtn = rootEl.querySelector('[data-bf-reset-read]');
    var signalsEl = rootEl.querySelector('[data-bf-signals]');
    var appsSectionEl = rootEl.querySelector('[data-bf-apps-section]');
    var appsEl = rootEl.querySelector('[data-bf-apps]');
    var freshnessDrawer = rootEl.querySelector('[data-bf-freshness-drawer]');
    var freshnessToggle = rootEl.querySelector('[data-bf-freshness-toggle]');
    var freshnessGrid = rootEl.querySelector('[data-bf-freshness-grid]');
    var filterBtns = Array.from(rootEl.querySelectorAll('[data-bf-filter]'));
    var copyBtns = Array.from(rootEl.querySelectorAll('[data-bf-copy]'));
    var cardEls = {
      market: rootEl.querySelector('[data-bf-card="market"]'),
      fx: rootEl.querySelector('[data-bf-card="fx"]'),
      housing: rootEl.querySelector('[data-bf-card="housing"]'),
      indie: rootEl.querySelector('[data-bf-card="indie"]'),
      models: rootEl.querySelector('[data-bf-card="models"]'),
      jargon: rootEl.querySelector('[data-bf-card="jargon"]'),
      skills: rootEl.querySelector('[data-bf-card="skills"]')
    };

    var edition = briefEdition(freshness);
    rootEl.querySelector('h1').textContent = edition.title;
    if (dateMetaEl) {
      var dotCls = freshness.staleCount > 0 ? 'bf-live-dot bf-live-dot--warn' : 'bf-live-dot';
      var statusSuffix = freshness.freshCount < freshness.total
        ? (' · ' + freshness.freshCount + '/' + freshness.total + ' 源就绪')
        : (' · ' + freshness.total + ' 源已同步');
      dateMetaEl.innerHTML = '<i class="' + dotCls + '" aria-hidden="true"></i><span>' + escapeHtml(edition.label + statusSuffix) + '</span>';
    }

    if (leadEl && signals.length >= 2) {
      var r7 = safeNumber(payload.releases && payload.releases.summary && payload.releases.summary.released_7d_count, 0);
      leadEl.textContent = '本期概览：' + signals[0].headline + '，' + signals[1].headline + (r7 > 0 ? '，近 7 日有 ' + r7 + ' 款主力工具链发版更新。' : '。');
    }

    renderFreshness(freshnessGrid, freshness, baseurl);
    renderFlagshipApps(appsEl, payload, baseurl);

    function renderAllCards() {
      var renderers = {
        market: renderMarketCard,
        fx: renderFxCard,
        housing: renderHousingCard,
        indie: renderIndieCard,
        models: renderModelsCard,
        jargon: renderJargonCard,
        skills: renderSkillsCard
      };
      var readCount = 0;
      CARD_IDS.forEach(function (id) {
        var el = cardEls[id];
        if (!el) return;
        var isRead = Boolean(readMap[id]);
        if (isRead) readCount += 1;
        el.classList.toggle('is-read', isRead);
        el.innerHTML = renderers[id](payload, baseurl, isRead);
        var group = el.getAttribute('data-bf-group');
        el.hidden = activeFilter !== 'all' && group !== activeFilter;
      });

      if (appsSectionEl) {
        appsSectionEl.hidden = activeFilter !== 'all' && activeFilter !== 'ai';
      }
      if (progressEl) {
        progressEl.textContent = readCount + ' / ' + CARD_IDS.length + ' 已阅';
        progressEl.classList.toggle('is-complete', readCount === CARD_IDS.length);
      }
      if (resetReadBtn) {
        resetReadBtn.hidden = readCount === 0;
      }
      renderSignals(signalsEl, signals, baseurl, activeFilter);
    }

    renderAllCards();

    rootEl.addEventListener('click', function (event) {
      var toggleBtn = event.target.closest('[data-bf-toggle-read]');
      if (toggleBtn) {
        var id = toggleBtn.getAttribute('data-bf-toggle-read');
        if (id) {
          readMap[id] = !readMap[id];
          if (!readMap[id]) delete readMap[id];
          saveReadState(todayKey, readMap);
          renderAllCards();
        }
      }
    });

    if (resetReadBtn) {
      resetReadBtn.addEventListener('click', function () {
        readMap = {};
        saveReadState(todayKey, readMap);
        renderAllCards();
      });
    }

    if (freshnessToggle && freshnessDrawer) {
      freshnessToggle.addEventListener('click', function () {
        var open = freshnessDrawer.hidden;
        freshnessDrawer.hidden = !open;
        freshnessToggle.setAttribute('aria-expanded', String(open));
        freshnessToggle.classList.toggle('is-open', open);
      });
    }

    filterBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        activeFilter = btn.getAttribute('data-bf-filter') || 'all';
        filterBtns.forEach(function (other) {
          var active = other === btn;
          other.classList.toggle('is-active', active);
          other.setAttribute('aria-pressed', String(active));
        });
        renderAllCards();
      });
    });

    copyBtns.forEach(function (btn) {
      var timerId = null;
      btn.addEventListener('click', function () {
        var fmt = btn.getAttribute('data-bf-copy') || 'markdown';
        var text = formatBriefText(payload, fmt);
        var labelEl = btn.querySelector('span:last-child');
        var originalText = labelEl ? labelEl.textContent : '';
        copyToClipboard(text).then(function () {
          btn.classList.add('is-copied');
          if (labelEl) labelEl.textContent = fmt === 'plain' ? '已复制纯文本' : '已复制 Markdown';
          if (timerId) window.clearTimeout(timerId);
          timerId = window.setTimeout(function () {
            btn.classList.remove('is-copied');
            if (labelEl) labelEl.textContent = originalText;
          }, 1800);
        }).catch(function () {
          if (labelEl) labelEl.textContent = '复制失败';
          if (timerId) window.clearTimeout(timerId);
          timerId = window.setTimeout(function () {
            if (labelEl) labelEl.textContent = originalText;
          }, 1800);
        });
      });
    });
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initDailyBrief);
    } else {
      initDailyBrief();
    }
  }

  return {
    STORAGE_READ_KEY: STORAGE_READ_KEY,
    CARD_IDS: CARD_IDS,
    escapeHtml: escapeHtml,
    safeUrl: safeUrl,
    computeFreshness: computeFreshness,
    computeBestT20Deals: computeBestT20Deals,
    pickTopJargon: pickTopJargon,
    pickTopSkills: pickTopSkills,
    pickIndieSpotlights: pickIndieSpotlights,
    deriveSignals: deriveSignals,
    buildSparklineSvg: buildSparklineSvg,
    formatBriefText: formatBriefText,
    initDailyBrief: initDailyBrief
  };
});
