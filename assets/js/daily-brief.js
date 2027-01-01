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
  var CARD_IDS = ['market', 'fx', 'models', 'indie', 'jargon', 'skills', 'housing', 'macro_base'];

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

  function formatSyncTimeCN(isoStr) {
    if (!isoStr) return '';
    var dt = new Date(isoStr);
    if (!Number.isFinite(dt.getTime())) return '';
    try {
      var parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      }).formatToParts(dt);
      var map = {};
      parts.forEach(function (p) { map[p.type] = p.value; });
      if (map.month && map.day && map.hour && map.minute) {
        var hh = map.hour === '24' ? '00' : map.hour;
        return map.month + '-' + map.day + ' ' + hh + ':' + map.minute;
      }
    } catch (e) {}
    return '';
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
      { id: 'feed', label: '今日要闻', date: extractDateStr(payload && payload.feed && (payload.feed.as_of || payload.feed.updated_at)), cadence: '每日四更', staleAfter: 2, href: '/brief/' },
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
      ? market.asset_order.slice()
      : ['SSEC', 'HSI', 'SP500', 'NASDAQCOM', 'GOLD', 'DCOILWTICO'];
    if (series.AU9999 && assetKeys.indexOf('AU9999') === -1) assetKeys.splice(2, 0, 'AU9999');
    assetKeys.forEach(function (key) {
      var s = series[key];
      if (!s) return;
      var valStr = formatSeriesValue(s.latest, s.decimals, s.unit);
      lines.push((isMd ? '- ' : '• ') + (s.short_name || s.name) + '：' + valStr + '（日 ' + formatSignedPct(s.change_1d_pct, 2) + '，3年 ' + Math.round(safeNumber(s.percentile_3y)) + '%分位）');
    });

    var feed = payload && payload.feed;
    if (feed && ((Array.isArray(feed.finance_news) && feed.finance_news.length) || (Array.isArray(feed.tech_ai_news) && feed.tech_ai_news.length))) {
      lines.push('');
      lines.push(isMd ? '## 今日 24h 精选要闻' : '—— 今日 24h 精选要闻 ——');
      (feed.finance_news || []).slice(0, 3).forEach(function (n) {
        lines.push((isMd ? '- [财经] ' : '• [财经] ') + n.title);
      });
      (feed.tech_ai_news || []).slice(0, 3).forEach(function (n) {
        lines.push((isMd ? '- [AI/科技] ' : '• [AI/科技] ') + n.title);
      });
    }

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

  function renderMacroBaseCard(payload, baseurl, isRead) {
    var mb = (payload && payload.macro_base) || {};
    var cm = mb.cn_macro || {};
    var lpr = mb.lpr || {};
    var pop = mb.population || {};

    var tiles = [
      {
        label: 'M1 / M2 剪刀差',
        value: cm.m1_m2_spread != null ? formatSignedPct(cm.m1_m2_spread, 1) : '—',
        sub: 'M1 ' + formatSignedPct(cm.m1_yoy, 1) + ' · M2 ' + formatSignedPct(cm.m2_yoy, 1),
        meta: cm.as_of || '月度',
        href: baseurl + '/market/#mk-cn-macro'
      },
      {
        label: 'CPI / PPI 价格',
        value: cm.cpi_yoy != null ? formatSignedPct(cm.cpi_yoy, 1) : '—',
        sub: 'PPI ' + formatSignedPct(cm.ppi_yoy, 1) + ' · 差 ' + formatSignedPct(cm.cpi_ppi_spread, 1),
        meta: cm.as_of || '月度',
        href: baseurl + '/market/#mk-cn-macro'
      },
      {
        label: '5 年期 LPR',
        value: lpr.lpr_5y != null ? (Number(lpr.lpr_5y).toFixed(2) + '%') : '—',
        sub: '1 年期 LPR ' + (lpr.lpr_1y != null ? (Number(lpr.lpr_1y).toFixed(2) + '%') : '—'),
        meta: lpr.as_of || '月度',
        href: baseurl + '/housing/?tab=lpr'
      },
      {
        label: '全国新生儿',
        value: pop.latest_births != null ? (pop.latest_births + ' 万') : '—',
        sub: '双轮扩容 ' + safeNumber(pop.dual_growth_provinces) + ' 省 · 36城正增长 ' + safeNumber(pop.growing_cities) + ' 城',
        meta: pop.as_of || '年度',
        href: baseurl + '/population/'
      }
    ];

    var gridHtml = tiles.map(function (t) {
      return '<a class="bf-macro-tile" href="' + escapeHtml(t.href) + '">' +
        '<div class="bf-macro-tile__top"><span>' + escapeHtml(t.label) + '</span><time>' + escapeHtml(t.meta) + '</time></div>' +
        '<strong>' + escapeHtml(t.value) + '</strong>' +
        '<small>' + escapeHtml(t.sub) + '</small>' +
      '</a>';
    }).join('');

    return renderCardHeader({
      id: 'macro_base',
      icon: 'account_balance',
      title: '流动性、LPR 与人口底盘',
      meta: '央行 · 统计局月度/年度慢变量汇总',
      href: baseurl + '/population/',
      linkLabel: '人口看板'
    }, isRead) +
    '<div class="bf-card__body">' +
      '<div class="bf-macro-base-grid">' + gridHtml + '</div>' +
    '</div>';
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
    var marketSeries = (payload && payload.market && payload.market.series) || {};
    var feed = (payload && payload.feed) || {};
    var fxCurrencies = (payload && payload.fx && payload.fx.currencies) || {};
    var feedFxBoard = feed.fx_board || {};
    var feedFxItems = Array.isArray(feedFxBoard.items) ? feedFxBoard.items : [];
    var feedUsd = feedFxItems.find(function (x) { return x && x.code === 'USD'; });
    var hasFeedNews = Boolean(
      (Array.isArray(feed.finance_news) && feed.finance_news.length > 0) ||
      (Array.isArray(feed.tech_ai_news) && feed.tech_ai_news.length > 0) ||
      feed.headline
    );

    deriveSignals(payload).forEach(function (signal) {
      var story = root.querySelector('[data-signal="' + signal.id + '"]');
      if (!story) return;
      var source = bySignal[signal.id];
      var time = story.querySelector('time');
      var date = signal.changeDate || extractDateStr(source && source.date);
      var headline = signal.headline;
      var detail = signal.detail;

      if (signal.id === 'sig-market') {
        if (marketSeries.SSEC && marketSeries.AU9999 && Number.isFinite(Number(marketSeries.AU9999.latest))) {
          detail = '沪指 ' + Number(marketSeries.SSEC.latest).toFixed(0) + '（' + formatSignedPct(marketSeries.SSEC.change_1d_pct, 2) + '）· 国内金 ' + Number(marketSeries.AU9999.latest).toFixed(1) + ' 元/克';
        }
      } else if (signal.id === 'sig-ai' && hasFeedNews) {
        // 首页「今日要闻」严格绑定 daily_brief_feed，不被旧 AI 模型日期覆写
        date = extractDateStr(feed.as_of || feed.updated_at) || date;
        var topFin = Array.isArray(feed.finance_news) && feed.finance_news[0];
        var topTech = Array.isArray(feed.tech_ai_news) && feed.tech_ai_news[0];
        headline = (topFin && topFin.title) || feed.headline || (topTech && topTech.title) || headline;
        detail = (topTech && topTech.title) || feed.tech_headline || '进入早报查看过去 24 小时财经与前沿要闻';
      } else if (signal.id === 'sig-fx') {
        var fxRadarDate = extractDateStr(sources.fx && sources.fx.date);
        var feedFxDate = extractDateStr(feedFxBoard.as_of);
        var useFeedFx = Boolean(feedUsd && feedFxDate && (!fxRadarDate || feedFxDate > fxRadarDate));
        var usdRate = useFeedFx
          ? Number(feedUsd.rate_cny || feedUsd.display_rate)
          : Number(fxCurrencies.USD && (fxCurrencies.USD.display_rate || fxCurrencies.USD.rate_cny));
        if (!Number.isFinite(usdRate) && marketSeries.DEXCHUS && Number.isFinite(Number(marketSeries.DEXCHUS.latest))) {
          usdRate = Number(marketSeries.DEXCHUS.latest);
        }
        if (useFeedFx) {
          date = feedFxDate;
        } else if (fxRadarDate) {
          date = fxRadarDate;
        }
        if (Number.isFinite(usdRate) && usdRate > 0) {
          headline = '1 USD = ' + usdRate.toFixed(4) + ' CNY';
          var usdChg = fxCurrencies.USD && Number.isFinite(Number(fxCurrencies.USD.change_1d_pct))
            ? '（日 ' + formatSignedPct(fxCurrencies.USD.change_1d_pct, 2) + '）'
            : '';
          var lowHint = signal.tone === 'opportunity' && signal.detail ? ' · ' + signal.detail : ' · 六大货币与跨区订阅水位';
          detail = '美元参考汇价' + usdChg + lowHint;
        }
      }

      if (time) {
        if (!date) {
          time.textContent = '日期未知';
        } else {
          time.dateTime = date;
          var shortDate = date.slice(0, 4) === freshness.latestDate.slice(0, 4)
            ? date.slice(5).replace('-', '.') : date;
          if (signal.id === 'sig-ai' && hasFeedNews && feed.updated_at) {
            var syncHm = formatSyncTimeCN(feed.updated_at);
            time.textContent = syncHm ? syncHm.replace('-', '.') : shortDate;
          } else {
            time.textContent = shortDate;
          }
        }
      }

      var h2 = story.querySelector('h2');
      var p = story.querySelector('p');
      if (h2) h2.textContent = headline;
      if (p) p.textContent = detail;
    });
  }

  function renderTickerStrip(container, tempPillEl, payload, baseurl) {
    if (!container) return;
    var market = (payload && payload.market) || {};
    var series = market.series || {};
    var temp = market.temperature || {};
    // 第 1 行国内核心优先，第 2 行海外大盘与大宗锚（共 10 格 5×2，不含 VIX）
    var specs = [
      { id: 'SSEC', label: '上证指数', suffix: '' },
      { id: 'HSI', label: '恒生指数', suffix: '' },
      { id: 'AU9999', label: '国内黄金', suffix: '元/克' },
      { id: 'DEXCHUS', label: '美元/人民币', suffix: '' },
      { id: 'CN10Y', label: '10Y 中债', suffix: '%' },
      { id: 'SP500', label: '标普 500', suffix: '' },
      { id: 'NASDAQCOM', label: '纳斯达克', suffix: '' },
      { id: 'GOLD', label: '国际黄金', suffix: '$/oz' },
      { id: 'DCOILWTICO', label: 'WTI 原油', suffix: '$' },
      { id: 'DGS10', label: '10Y 美债', suffix: '%' }
    ];

    if (tempPillEl) {
      if (temp && Number.isFinite(Number(temp.score))) {
        tempPillEl.innerHTML = '<span>市场温度</span><strong>' + Number(temp.score).toFixed(1) + '°</strong><em>' + escapeHtml(temp.weather || '') + '</em>';
        tempPillEl.hidden = false;
      } else {
        tempPillEl.hidden = true;
      }
    }

    container.innerHTML = specs.map(function (sp) {
      var s = series[sp.id];
      if (!s) return '';
      var chgVal = s.change_mode === 'bp' ? s.change_1d : s.change_1d_pct;
      var chgText = s.change_mode === 'bp'
        ? ((s.change_1d >= 0 ? '+' : '') + Math.round(Number(s.change_1d || 0) * 100) + 'bp')
        : formatSignedPct(s.change_1d_pct, 2);
      var cls = Number(chgVal) > 0 ? 'is-up' : (Number(chgVal) < 0 ? 'is-down' : '');
      var dec = sp.id === 'DEXCHUS' ? 4 : (s.decimals > 2 ? 2 : s.decimals);
      var valText = formatSeriesValue(s.latest, dec, '');
      return '<a class="bf-ticker-item" href="' + escapeHtml(baseurl + '/market/') + '">' +
        '<div class="bf-ticker-item__top"><span>' + escapeHtml(sp.label) + '</span><time>' + escapeHtml(String(s.as_of || '').slice(5)) + '</time></div>' +
        '<div class="bf-ticker-item__val"><strong>' + escapeHtml(valText) + '</strong>' + (sp.suffix ? '<small>' + escapeHtml(sp.suffix) + '</small>' : '') + '</div>' +
        '<em class="' + cls + '">' + escapeHtml(chgText) + '</em>' +
      '</a>';
    }).filter(Boolean).join('');
  }

  function renderNewsFeedCard(container, opts) {
    if (!container) return;
    var items = (Array.isArray(opts.items) ? opts.items : []).slice(0, 5);
    var lead = items[0];
    var rest = items.slice(1);

    var leadHtml = '';
    if (lead) {
      var leadHref = safeUrl(lead.url) || '#';
      var leadMeta = [lead.time, lead.source].filter(Boolean).join(' · ');
      leadHtml = '<a class="bf-news-lead" href="' + escapeHtml(leadHref) + '" target="_blank" rel="noopener noreferrer">' +
        '<div class="bf-news-lead__top"><span class="bf-lead-tag">头条</span>' + (leadMeta ? '<time>' + escapeHtml(leadMeta) + '</time>' : '') + '</div>' +
        '<strong>' + escapeHtml(lead.title) + '</strong>' +
        (lead.summary ? '<p>' + escapeHtml(lead.summary) + '</p>' : '') +
      '</a>';
    }

    var restHtml = rest.map(function (it, idx) {
      var href = safeUrl(it.url) || '#';
      return '<a class="bf-news-compact" href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer">' +
        '<span class="bf-news-num">0' + (idx + 2) + '</span>' +
        '<strong title="' + escapeHtml(it.title) + '">' + escapeHtml(it.title) + '</strong>' +
        '<time>' + escapeHtml(it.time || it.source || '') + '</time>' +
      '</a>';
    }).join('');

    container.innerHTML =
      '<div class="bf-feed-card__head">' +
        '<div><h3>' + escapeHtml(opts.title) + '</h3><span>' + escapeHtml(opts.subtitle) + '</span></div>' +
        (opts.badge ? '<em class="bf-feed-badge">' + escapeHtml(opts.badge) + '</em>' : '') +
      '</div>' +
      (leadHtml ? leadHtml + '<div class="bf-news-compact-list">' + restHtml + '</div>' : '<p class="bf-empty">暂无最新条目，下次自动同步后更新。</p>');
  }

  function renderIndieFeedCard(container, indiePayload, baseurl) {
    if (!container) return;
    var items = Array.isArray(indiePayload && indiePayload.items) ? indiePayload.items.slice(0, 5) : [];
    var rows = items.map(function (it, idx) {
      var title = it.name_zh || it.name;
      var desc = it.tagline_zh || it.zh_digest || it.tagline || '';
      var metric = safeNumber(it.github_stars) > 0
        ? ('★ ' + formatCompactNumber(it.github_stars))
        : (safeNumber(it.hn_points) > 0 ? ('▲ ' + it.hn_points) : '精选');
      return '<a class="bf-repo-row" href="' + escapeHtml(baseurl + '/indie/#' + encodeURIComponent(it.id)) + '">' +
        '<div class="bf-repo-row__top">' +
          '<strong><span class="bf-news-num">0' + (idx + 1) + '</span>' + escapeHtml(title) + '</strong>' +
          '<span class="bf-repo-stars">' + escapeHtml(metric) + '</span>' +
        '</div>' +
        (desc ? '<p>' + escapeHtml(desc) + '</p>' : '') +
      '</a>';
    }).join('');

    container.innerHTML =
      '<div class="bf-feed-card__head">' +
        '<div><h3>掘金 · 独立新作精选</h3><span>全中文解读，发掘真正在增长的野生好产品</span></div>' +
        '<a class="bf-section-link" href="' + escapeHtml(baseurl + '/indie/') + '">全部 →</a>' +
      '</div>' +
      '<div class="bf-news-list">' + (rows || '<p class="bf-empty">暂无掘金数据。</p>') + '</div>';
  }

  function renderGithubFeedCard(container, ghItems, baseurl) {
    if (!container) return;
    var repos = (Array.isArray(ghItems) ? ghItems : []).slice(0, 5);
    var repoRows = repos.map(function (r) {
      var href = safeUrl(r.url) || '#';
      return '<a class="bf-repo-row" href="' + escapeHtml(href) + '" target="_blank" rel="noopener noreferrer">' +
        '<div class="bf-repo-row__top">' +
          '<strong>' + escapeHtml(r.name) + '</strong>' +
          '<span class="bf-repo-stars">★ ' + escapeHtml(formatCompactNumber(r.stars)) + '</span>' +
        '</div>' +
        (r.description ? '<p>' + escapeHtml(r.description) + '</p>' : '') +
        '<div class="bf-repo-row__meta"><span>' + escapeHtml(r.language || 'Repo') + '</span><span>' + escapeHtml(r.created_at || '') + '</span></div>' +
      '</a>';
    }).join('');

    container.innerHTML =
      '<div class="bf-feed-card__head">' +
        '<div><h3>GitHub 本周爆火新项目</h3><span>近 7 天新创建且星标飙升的开源好物</span></div>' +
        '<a class="bf-section-link" href="' + escapeHtml(baseurl + '/skills/') + '">Skills 榜 →</a>' +
      '</div>' +
      '<div class="bf-news-list">' + (repoRows || '<p class="bf-empty">暂无 GitHub 趋势数据。</p>') + '</div>';
  }

  function renderFxInvestPanel(container, payload, baseurl) {
    if (!container) return;
    var feedFx = (payload && payload.feed && payload.feed.fx_board) || {};
    var fxRadar = (payload && payload.fx) || {};
    var radarCurs = fxRadar.currencies || {};
    var items = Array.isArray(feedFx.items) && feedFx.items.length
      ? feedFx.items
      : Object.keys(radarCurs).map(function (k) {
          var c = radarCurs[k];
          return { code: c.code, name: c.name, unit_label: c.unit_label || ('1 ' + c.code), display_rate: c.display_rate };
        });

    var grid = items.map(function (it) {
      var extra = radarCurs[it.code];
      var pctTag = extra && extra.percentile != null
        ? '<small class="bf-fx-pct ' + (Number(extra.percentile) <= 25 ? 'is-low' : (Number(extra.percentile) >= 75 ? 'is-high' : '')) + '">180日 ' + Math.round(extra.percentile) + '%分位</small>'
        : '<small class="bf-fx-pct">ECB 参考</small>';
      return '<div class="bf-fx-tile">' +
        '<div class="bf-fx-tile__head"><span>' + escapeHtml(it.name) + '</span><b>' + escapeHtml(it.unit_label) + '</b></div>' +
        '<strong>¥' + escapeHtml(it.display_rate) + '</strong>' +
        pctTag +
      '</div>';
    }).join('');

    var deals = computeBestT20Deals(fxRadar).slice(0, 3);
    var dealNote = deals.length
      ? '<div class="bf-inline-note"><span>附 · 外区订阅参考：' + deals.map(function (d) {
          return escapeHtml(d.label) + ' ' + escapeHtml(d.best.region) + ' ¥' + Math.round(d.best.cny);
        }).join(' · ') + '</span><a href="' + escapeHtml(baseurl + '/models/subscriptions/') + '">详情 →</a></div>'
      : '';

    container.innerHTML =
      '<div class="bf-feed-card__head">' +
        '<div><h3>全球主要汇率水位</h3><span>美元、欧元、英镑、港币、日元、里拉兑人民币（截至 ' + escapeHtml(feedFx.as_of || fxRadar.as_of || '—') + '）</span></div>' +
        '<a class="bf-section-link" href="' + escapeHtml(baseurl + '/tools/exchange-rate/') + '">换算器 →</a>' +
      '</div>' +
      '<div class="bf-fx-board">' + grid + '</div>' +
      dealNote;
  }

  function renderValOppsPanel(container, payload, baseurl) {
    if (!container) return;
    var market = (payload && payload.market) || {};
    var valuations = Array.isArray(market.valuations) ? market.valuations : [];
    var cn10y = safeNumber(market.series && market.series.CN10Y && market.series.CN10Y.latest, 1.55);

    var sorted = valuations.slice().sort(function (a, b) {
      return (Number(a.pe_percentile) || 100) - (Number(b.pe_percentile) || 100);
    }).slice(0, 6);

    var rows = sorted.map(function (v) {
      var beat = Number(v.dividend_yield) > cn10y;
      var spread = (Number(v.dividend_yield) - cn10y).toFixed(2);
      var evaCls = v.eva_type === 'low' ? 'is-low' : (v.eva_type === 'high' ? 'is-high' : 'is-mid');
      var evaLabel = v.eva_type === 'low' ? '低估' : (v.eva_type === 'high' ? '偏高' : '适中');
      return '<a class="bf-val-mini" href="' + escapeHtml(baseurl + '/market/#mk-val-title') + '">' +
        '<div class="bf-val-mini__name"><strong>' + escapeHtml(v.name) + '</strong><small>' + escapeHtml(v.etf_code) + '</small></div>' +
        '<span class="bf-val-tag ' + evaCls + '">' + evaLabel + ' · ' + Math.round(v.pe_percentile) + '%分位</span>' +
        '<div class="bf-val-mini__div"><b>股息 ' + Number(v.dividend_yield).toFixed(2) + '%</b>' +
          (beat ? '<small class="is-beat">超中债 +' + spread + '%</small>' : '<small>PE ' + Number(v.pe).toFixed(1) + '</small>') +
        '</div>' +
      '</a>';
    }).join('');

    container.innerHTML =
      '<div class="bf-feed-card__head">' +
        '<div><h3>宽基估值与高股息机会</h3><span>按 PE 历史分位从低到高排序 · 对比 10Y 中债 ' + cn10y.toFixed(2) + '%</span></div>' +
        '<a class="bf-section-link" href="' + escapeHtml(baseurl + '/market/#mk-val-title') + '">全部 9 只 →</a>' +
      '</div>' +
      '<div class="bf-val-mini-list">' + (rows || '<p class="bf-empty">暂无估值数据。</p>') + '</div>';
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
    var feedTimeEl = rootEl.querySelector('[data-bf-feed-time]');
    var tickerEl = rootEl.querySelector('[data-bf-ticker]');
    var tempPillEl = rootEl.querySelector('[data-bf-temp-pill]');
    var financeFeedEl = rootEl.querySelector('[data-bf-feed="finance"]');
    var techFeedEl = rootEl.querySelector('[data-bf-feed="tech"]');
    var indieFeedEl = rootEl.querySelector('[data-bf-feed="indie"]');
    var githubFeedEl = rootEl.querySelector('[data-bf-feed="github"]');
    var fxPanelEl = rootEl.querySelector('[data-bf-panel="fx-invest"]');
    var valPanelEl = rootEl.querySelector('[data-bf-panel="val-opps"]');
    var slowPreviewEl = rootEl.querySelector('[data-bf-slow-preview]');
    var appsSectionEl = rootEl.querySelector('[data-bf-apps-section]');
    var appsEl = rootEl.querySelector('[data-bf-apps]');
    var freshnessDrawer = rootEl.querySelector('[data-bf-freshness-drawer]');
    var freshnessToggle = rootEl.querySelector('[data-bf-freshness-toggle]');
    var freshnessGrid = rootEl.querySelector('[data-bf-freshness-grid]');
    var filterBtns = Array.from(rootEl.querySelectorAll('[data-bf-filter]'));
    var copyBtns = Array.from(rootEl.querySelectorAll('[data-bf-copy]'));
    var cardEls = {
      housing: rootEl.querySelector('[data-bf-card="housing"]'),
      macro_base: rootEl.querySelector('[data-bf-card="macro_base"]')
    };
    var sections = Array.from(rootEl.querySelectorAll('[data-bf-section]'));
    var feed = payload.feed || {};

    var edition = briefEdition(freshness);
    rootEl.querySelector('h1').textContent = edition.title;
    if (dateMetaEl) {
      var dotCls = freshness.staleCount > 0 ? 'bf-live-dot bf-live-dot--warn' : 'bf-live-dot';
      dateMetaEl.innerHTML = '<i class="' + dotCls + '" aria-hidden="true"></i><span>' + escapeHtml(edition.label + ' · 每日实时情报') + '</span>';
    }

    if (feedTimeEl && (feed.updated_at || feed.as_of)) {
      var syncClock = formatSyncTimeCN(feed.updated_at);
      feedTimeEl.textContent = syncClock
        ? ('情报同步于 ' + syncClock)
        : ('情报同步于 ' + String(feed.as_of || edition.date));
    }

    if (leadEl) {
      var fCount = Math.min(5, (feed.finance_news || []).length);
      var tCount = Math.min(5, (feed.tech_ai_news || []).length);
      var gCount = Math.min(5, (feed.github_hot || []).length);
      leadEl.textContent = '国内核心行情优先，精选 ' + fCount + ' 条财经要闻、' + tCount + ' 条 AI 与科技动态、掘金中文新作与 ' + gCount + ' 个爆火开源项目。';
    }

    if (slowPreviewEl && payload.macro_base) {
      var cm = payload.macro_base.cn_macro || {};
      var lpr = payload.macro_base.lpr || {};
      var hrSec = (payload.housing && payload.housing.secondhand) || {};
      slowPreviewEl.textContent = '二手房涨 ' + safeNumber(hrSec.mom_up) + '/跌 ' + safeNumber(hrSec.mom_down) + ' 城 · M1−M2 ' + formatSignedPct(cm.m1_m2_spread, 1) + ' · 5Y LPR ' + (lpr.lpr_5y != null ? Number(lpr.lpr_5y).toFixed(2) + '%' : '—');
    }

    renderFreshness(freshnessGrid, freshness, baseurl);
    renderTickerStrip(tickerEl, tempPillEl, payload, baseurl);
    renderNewsFeedCard(financeFeedEl, {
      title: '财经与市场要闻',
      subtitle: '华尔街见闻头条 · 7×24 全球快讯',
      badge: '精选 ' + Math.min(5, (feed.finance_news || []).length) + ' 条',
      items: feed.finance_news || []
    });
    renderNewsFeedCard(techFeedEl, {
      title: 'AI 与科技热点',
      subtitle: '大模型、芯片算力与硬核科技动态',
      badge: '精选 ' + Math.min(5, (feed.tech_ai_news || []).length) + ' 条',
      items: feed.tech_ai_news || []
    });
    renderIndieFeedCard(indieFeedEl, payload.indie, baseurl);
    renderGithubFeedCard(githubFeedEl, feed.github_hot || [], baseurl);
    renderFxInvestPanel(fxPanelEl, payload, baseurl);
    renderValOppsPanel(valPanelEl, payload, baseurl);
    renderFlagshipApps(appsEl, payload, baseurl);

    function applyFilter() {
      if (cardEls.housing) cardEls.housing.innerHTML = renderHousingCard(payload, baseurl, false);
      if (cardEls.macro_base) cardEls.macro_base.innerHTML = renderMacroBaseCard(payload, baseurl, false);

      rootEl.querySelectorAll('[data-bf-group]').forEach(function (el) {
        var grp = el.getAttribute('data-bf-group');
        el.hidden = activeFilter !== 'all' && grp !== activeFilter;
      });

      sections.forEach(function (sec) {
        var secKey = sec.getAttribute('data-bf-section');
        if (activeFilter === 'all') {
          sec.hidden = false;
          return;
        }
        var groupedChildren = Array.from(sec.querySelectorAll('[data-bf-group]'));
        if (groupedChildren.length > 0) {
          sec.hidden = !groupedChildren.some(function (c) { return !c.hidden; });
        } else {
          sec.hidden = secKey !== activeFilter;
        }
      });
    }

    applyFilter();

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
        applyFilter();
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
    formatSyncTimeCN: formatSyncTimeCN,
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
