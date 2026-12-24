(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.JackAiModelsEngine = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DAYS_PER_MONTH = 30;
  var MILLION = 1000000;

  var PRESETS = [
    {
      id: 'coding-agent',
      name: '代码 Agent 编程',
      summary: '高缓存命中、高频多轮上下文',
      callsPerDay: 80,
      inputTokens: 28000,
      outputTokens: 2500,
      cacheHitRate: 75
    },
    {
      id: 'doc-analysis',
      name: '长文档 / 财报研读',
      summary: '大输入窗口、适度追问缓存',
      callsPerDay: 15,
      inputTokens: 120000,
      outputTokens: 4000,
      cacheHitRate: 50
    },
    {
      id: 'high-volume',
      name: '高频批量处理',
      summary: '翻译 / 摘要 / 分类流水线',
      callsPerDay: 2000,
      inputTokens: 1500,
      outputTokens: 800,
      cacheHitRate: 20
    },
    {
      id: 'daily-chat',
      name: '个人日常问答',
      summary: '轻量对话与资料整理',
      callsPerDay: 40,
      inputTokens: 4000,
      outputTokens: 1200,
      cacheHitRate: 30
    }
  ];

  function clampNumber(value, min, max, fallback) {
    var num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    if (num < min) return min;
    if (num > max) return max;
    return num;
  }

  function normalizeWorkload(workload) {
    var w = workload || {};
    return {
      preset: typeof w.preset === 'string' ? w.preset : 'custom',
      callsPerDay: Math.round(clampNumber(w.callsPerDay, 1, 1000000, 80)),
      inputTokens: Math.round(clampNumber(w.inputTokens, 100, 2000000, 28000)),
      outputTokens: Math.round(clampNumber(w.outputTokens, 50, 256000, 2500)),
      cacheHitRate: Math.round(clampNumber(w.cacheHitRate, 0, 95, 75))
    };
  }

  function estimateModelCost(model, workload, fxRate) {
    var w = normalizeWorkload(workload);
    var rate = clampNumber(fxRate, 1, 20, 7.2);
    var cost = (model && model.cost) || {};
    var baseInput = Number(cost.input) || 0;
    var baseOutput = Number(cost.output) || 0;
    var hasTier = Number.isFinite(Number(cost.tier_threshold)) &&
      Number(cost.tier_threshold) > 0 &&
      typeof cost.tier_input === 'number' &&
      typeof cost.tier_output === 'number';
    var tieredApplied = Boolean(hasTier && w.inputTokens > Number(cost.tier_threshold));

    var effectiveInput = tieredApplied ? Number(cost.tier_input) : baseInput;
    var effectiveOutput = tieredApplied ? Number(cost.tier_output) : baseOutput;

    var cacheSupported = typeof cost.cache_read === 'number' && Number.isFinite(cost.cache_read) && cost.cache_read >= 0;
    var effectiveCacheRead = cacheSupported
      ? (tieredApplied && baseInput > 0 ? Number(cost.cache_read) * (effectiveInput / baseInput) : Number(cost.cache_read))
      : effectiveInput;

    var hitRatio = w.cacheHitRate / 100;
    var cachedInputTokens = w.inputTokens * hitRatio;
    var freshInputTokens = w.inputTokens - cachedInputTokens;

    var perCallUsd =
      (freshInputTokens / MILLION) * effectiveInput +
      (cachedInputTokens / MILLION) * effectiveCacheRead +
      (w.outputTokens / MILLION) * effectiveOutput;

    var perCallNoCacheUsd =
      (w.inputTokens / MILLION) * effectiveInput +
      (w.outputTokens / MILLION) * effectiveOutput;

    var monthlyCalls = w.callsPerDay * DAYS_PER_MONTH;
    var monthlyUsd = perCallUsd * monthlyCalls;
    var monthlyNoCacheUsd = perCallNoCacheUsd * monthlyCalls;
    var cacheSavingsPct = monthlyNoCacheUsd > 0
      ? Math.max(0, Math.round(((monthlyNoCacheUsd - monthlyUsd) / monthlyNoCacheUsd) * 1000) / 10)
      : 0;

    var blendedUsdPerM = (baseInput * 3 + baseOutput) / 4;
    var exceedsContext = Number(model && model.context) > 0 && (w.inputTokens + w.outputTokens) > Number(model.context);

    return {
      perCallUsd: perCallUsd,
      perCallCny: perCallUsd * rate,
      monthlyUsd: monthlyUsd,
      monthlyCny: monthlyUsd * rate,
      monthlyNoCacheUsd: monthlyNoCacheUsd,
      monthlyNoCacheCny: monthlyNoCacheUsd * rate,
      cacheSavingsPct: cacheSavingsPct,
      cacheSupported: cacheSupported,
      tieredApplied: tieredApplied,
      tierThreshold: hasTier ? Number(cost.tier_threshold) : null,
      effectiveInput: effectiveInput,
      effectiveOutput: effectiveOutput,
      effectiveCacheRead: cacheSupported ? effectiveCacheRead : null,
      blendedUsdPerM: blendedUsdPerM,
      blendedCnyPerM: blendedUsdPerM * rate,
      exceedsContext: exceedsContext
    };
  }

  function formatContext(tokens) {
    var n = Number(tokens) || 0;
    if (n >= 1000000) {
      var m = n / 1000000;
      return (Math.abs(m - Math.round(m)) < 0.06 ? Math.round(m) : m.toFixed(1)) + 'M';
    }
    if (n >= 1000) {
      return Math.round(n / 1000) + 'K';
    }
    return String(n);
  }

  function formatCurrency(amount, currency, options) {
    var sym = currency === 'USD' ? '$' : '¥';
    var num = Number(amount);
    if (!Number.isFinite(num)) return sym + '0.00';
    var opts = options || {};
    if (opts.compactPrice) {
      if (num === 0) return sym + '0';
      if (num < 0.01) return sym + num.toFixed(4);
      if (num < 1) return sym + num.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
      if (num < 100) return sym + num.toFixed(2).replace(/\.00$/, '');
      return sym + Math.round(num).toLocaleString('en-US');
    }
    if (num === 0) return sym + '0.00';
    if (num < 0.01) return sym + num.toFixed(4);
    if (num < 1) return sym + num.toFixed(3);
    if (num < 100) return sym + num.toFixed(2);
    if (num < 10000) return sym + num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return sym + Math.round(num).toLocaleString('en-US');
  }

  function tokensToHumanHint(tokens) {
    var n = Math.max(0, Number(tokens) || 0);
    var zhChars = Math.round(n * 0.65);
    var codeLines = Math.round(n / 14);
    var zhText = zhChars >= 10000
      ? (zhChars / 10000).toFixed(1).replace(/\.0$/, '') + ' 万汉字'
      : zhChars.toLocaleString('en-US') + ' 汉字';
    var codeText = codeLines >= 1000
      ? (codeLines / 1000).toFixed(1).replace(/\.0$/, '') + 'k 行代码'
      : codeLines.toLocaleString('en-US') + ' 行代码';
    return '约 ' + zhText + ' / ' + codeText;
  }

  function isRecentRelease(model, referenceDate, days) {
    var windowDays = typeof days === 'number' ? days : 30;
    if (!model || !model.release_date) return false;
    var rel = Date.parse(model.release_date);
    var ref = referenceDate ? Date.parse(referenceDate) : Date.now();
    if (!Number.isFinite(rel) || !Number.isFinite(ref)) return false;
    var diffDays = (ref - rel) / (1000 * 60 * 60 * 24);
    return diffDays >= -2 && diffDays <= windowDays;
  }

  function filterAndSortModels(models, filters, workload, fxRate, referenceDate) {
    var f = filters || {};
    var query = String(f.query || '').trim().toLowerCase();
    var provider = f.provider || 'all';
    var region = f.region || 'all';
    var capability = f.capability || 'all';
    var sort = f.sort || 'monthly-asc';

    var enriched = (models || []).map(function (model) {
      var estimate = estimateModelCost(model, workload, fxRate);
      return {
        model: model,
        estimate: estimate,
        recent: isRecentRelease(model, referenceDate, 30)
      };
    });

    var filtered = enriched.filter(function (item) {
      var m = item.model;
      if (provider !== 'all' && m.provider !== provider) return false;
      if (region !== 'all' && m.region !== region) return false;

      if (capability === 'reasoning' && !(m.capabilities && m.capabilities.reasoning)) return false;
      if (capability === 'vision' && !(m.capabilities && m.capabilities.vision)) return false;
      if (capability === 'tool_call' && !(m.capabilities && m.capabilities.tool_call)) return false;
      if (capability === 'cache' && !item.estimate.cacheSupported) return false;
      if (capability === 'long_ctx' && (Number(m.context) || 0) < 500000) return false;
      if (capability === 'recent' && !item.recent) return false;

      if (query) {
        var haystack = [
          m.name,
          m.id,
          m.provider,
          m.provider_name,
          (m.recommended_for || []).join(' ')
        ].join(' ').toLowerCase();
        if (haystack.indexOf(query) === -1) return false;
      }
      return true;
    });

    filtered.sort(function (a, b) {
      if (sort === 'monthly-desc') {
        return b.estimate.monthlyUsd - a.estimate.monthlyUsd;
      }
      if (sort === 'blended-asc') {
        return a.estimate.blendedUsdPerM - b.estimate.blendedUsdPerM;
      }
      if (sort === 'context-desc') {
        return (b.model.context - a.model.context) || (a.estimate.monthlyUsd - b.estimate.monthlyUsd);
      }
      if (sort === 'newest') {
        var dateCmp = String(b.model.release_date || '').localeCompare(String(a.model.release_date || ''));
        if (dateCmp !== 0) return dateCmp;
        return a.estimate.monthlyUsd - b.estimate.monthlyUsd;
      }
      return a.estimate.monthlyUsd - b.estimate.monthlyUsd;
    });

    return filtered;
  }

  function buildComparison(selectedModels, workload, fxRate, currency) {
    var list = (selectedModels || []).map(function (model) {
      return {
        model: model,
        estimate: estimateModelCost(model, workload, fxRate)
      };
    });

    var minMonthlyUsd = Infinity;
    list.forEach(function (item) {
      if (item.estimate.monthlyUsd > 0 && item.estimate.monthlyUsd < minMonthlyUsd) {
        minMonthlyUsd = item.estimate.monthlyUsd;
      }
    });

    var budgetCny = 100;
    var budgetUsd = 15;

    return list.map(function (item) {
      var ratio = Number.isFinite(minMonthlyUsd) && minMonthlyUsd > 0
        ? Math.round((item.estimate.monthlyUsd / minMonthlyUsd) * 10) / 10
        : 1;
      var callsPerBudget = currency === 'USD'
        ? (item.estimate.perCallUsd > 0 ? Math.floor(budgetUsd / item.estimate.perCallUsd) : 0)
        : (item.estimate.perCallCny > 0 ? Math.floor(budgetCny / item.estimate.perCallCny) : 0);

      return {
        model: item.model,
        estimate: item.estimate,
        isCheapest: Number.isFinite(minMonthlyUsd) && Math.abs(item.estimate.monthlyUsd - minMonthlyUsd) < 1e-9,
        ratioToCheapest: ratio,
        callsPerBudget: callsPerBudget
      };
    });
  }

  function exportComparisonMarkdown(selectedModels, workload, fxRate, currency) {
    var w = normalizeWorkload(workload);
    var curr = currency === 'USD' ? 'USD' : 'CNY';
    var rows = buildComparison(selectedModels, w, fxRate, curr);
    var rate = clampNumber(fxRate, 1, 20, 7.2);

    var lines = [
      '### AI 模型选型与月成本对比',
      '',
      '- **工作量假设**：每日 ' + w.callsPerDay.toLocaleString('en-US') + ' 次调用 · 单次输入 ' + w.inputTokens.toLocaleString('en-US') + ' Token · 单次输出 ' + w.outputTokens.toLocaleString('en-US') + ' Token · Cache 命中率 ' + w.cacheHitRate + '%',
      '- **计价币种**：' + (curr === 'USD' ? '美元 (USD)' : '人民币 (CNY，参考汇率 1 USD = ' + rate.toFixed(4) + ' CNY)'),
      '',
      '| 模型 | 厂商 | 上下文 | 输入/输出 (每百万) | 预估月成本 | 相对最省 | 缓存省钱 | 能力标签 |',
      '| :--- | :--- | :---: | :---: | ---: | :---: | :---: | :--- |'
    ];

    rows.forEach(function (row) {
      var m = row.model;
      var e = row.estimate;
      var mult = curr === 'USD' ? 1 : rate;
      var inPrice = formatCurrency(e.effectiveInput * mult, curr, { compactPrice: true });
      var outPrice = formatCurrency(e.effectiveOutput * mult, curr, { compactPrice: true });
      var monthly = formatCurrency(curr === 'USD' ? e.monthlyUsd : e.monthlyCny, curr);
      var ratioText = row.isCheapest ? '最省 (1x)' : row.ratioToCheapest + 'x';
      var cacheText = e.cacheSupported ? (e.cacheSavingsPct + '%') : '不支持';
      var caps = [];
      if (m.capabilities && m.capabilities.reasoning) caps.push('思考');
      if (m.capabilities && m.capabilities.tool_call) caps.push('工具');
      if (m.capabilities && m.capabilities.vision) caps.push('视觉');
      if (e.tieredApplied) caps.push('超长阶梯价');

      lines.push(
        '| ' + m.name +
        ' | ' + m.provider_name +
        ' | ' + formatContext(m.context) +
        ' | ' + inPrice + ' / ' + outPrice +
        ' | **' + monthly + '**' +
        ' | ' + ratioText +
        ' | ' + cacheText +
        ' | ' + (caps.join(' · ') || '文本') + ' |'
      );
    });

    lines.push('');
    lines.push('> 数据来源：sohod.cn AI 模型罗盘（基于 models.dev 每日自动同步）');
    return lines.join('\n');
  }

  function encodeStateToQuery(state) {
    var s = state || {};
    var params = new URLSearchParams();
    if (s.preset && s.preset !== 'coding-agent') params.set('preset', s.preset);
    if (s.callsPerDay !== undefined) params.set('calls', String(s.callsPerDay));
    if (s.inputTokens !== undefined) params.set('in', String(s.inputTokens));
    if (s.outputTokens !== undefined) params.set('out', String(s.outputTokens));
    if (s.cacheHitRate !== undefined) params.set('cache', String(s.cacheHitRate));
    if (s.currency === 'USD' || s.currency === 'CNY') params.set('cur', s.currency);
    if (Array.isArray(s.compareKeys) && s.compareKeys.length > 0) {
      params.set('cmp', s.compareKeys.slice(0, 4).join(','));
    }
    return params.toString();
  }

  function decodeStateFromQuery(searchStr) {
    var params = new URLSearchParams(searchStr || '');
    var out = {};
    var hasAny = false;

    if (params.has('preset')) {
      out.preset = params.get('preset');
      hasAny = true;
    }
    if (params.has('calls')) {
      out.callsPerDay = clampNumber(params.get('calls'), 1, 1000000, 80);
      hasAny = true;
    }
    if (params.has('in')) {
      out.inputTokens = clampNumber(params.get('in'), 100, 2000000, 28000);
      hasAny = true;
    }
    if (params.has('out')) {
      out.outputTokens = clampNumber(params.get('out'), 50, 256000, 2500);
      hasAny = true;
    }
    if (params.has('cache')) {
      out.cacheHitRate = clampNumber(params.get('cache'), 0, 95, 75);
      hasAny = true;
    }
    if (params.get('cur') === 'USD' || params.get('cur') === 'CNY') {
      out.currency = params.get('cur');
      hasAny = true;
    }
    if (params.has('cmp')) {
      var keys = params.get('cmp').split(',').map(function (k) { return k.trim(); }).filter(Boolean).slice(0, 4);
      if (keys.length > 0) {
        out.compareKeys = keys;
        hasAny = true;
      }
    }

    return hasAny ? out : null;
  }

  function computeCacheDiscountPct(model) {
    var cost = (model && model.cost) || {};
    var input = Number(cost.input);
    var cacheRead = cost.cache_read;
    if (!Number.isFinite(input) || input <= 0 || typeof cacheRead !== 'number' || !Number.isFinite(cacheRead) || cacheRead < 0) {
      return null;
    }
    var pct = Math.round(((input - cacheRead) / input) * 100);
    return Math.max(0, Math.min(99, pct));
  }

  function pickSpotlights(models, referenceDate) {
    var list = Array.isArray(models) ? models.slice() : [];
    if (list.length === 0) return [];
    var used = new Set();
    var picks = [];

    function take(id, label, desc, candidateList) {
      for (var i = 0; i < candidateList.length; i++) {
        var m = candidateList[i];
        if (!m || used.has(m.key)) continue;
        used.add(m.key);
        picks.push({ id: id, label: label, desc: desc, model: m });
        return;
      }
    }

    function blended(m) {
      return ((Number(m.cost && m.cost.input) || 0) * 3 + (Number(m.cost && m.cost.output) || 0)) / 4;
    }

    // 1. 综合旗舰：支持思考 + 工具 + 视觉，按最新发布与高端定位优先
    var flagshipPool = list
      .filter(function (m) {
        return m.capabilities && m.capabilities.reasoning && m.capabilities.tool_call && blended(m) >= 2.5;
      })
      .sort(function (a, b) {
        var dateCmp = String(b.release_date || '').localeCompare(String(a.release_date || ''));
        if (dateCmp !== 0) return dateCmp;
        return blended(b) - blended(a);
      });
    take('flagship', '最新主力旗舰', '复杂架构推理与高难度编码首选', flagshipPool.length ? flagshipPool : list);

    // 2. 极致性价比：>= 500K 大窗口中综合单价最低
    var budgetPool = list
      .filter(function (m) { return (Number(m.context) || 0) >= 500000 && blended(m) > 0; })
      .sort(function (a, b) { return blended(a) - blended(b); });
    take('budget', '极致性价比冠军', '大窗口超低单价，高频批处理利器', budgetPool.length ? budgetPool : list);

    // 3. 百万上下文多模态：>= 1M 上下文 + 视觉/音视频 + 思考
    var longCtxPool = list
      .filter(function (m) {
        return (Number(m.context) || 0) >= 1000000 && m.capabilities && m.capabilities.vision && m.capabilities.reasoning;
      })
      .sort(function (a, b) {
        var multiA = (a.capabilities.audio ? 1 : 0) + (a.capabilities.video ? 1 : 0) + (a.capabilities.pdf ? 1 : 0);
        var multiB = (b.capabilities.audio ? 1 : 0) + (b.capabilities.video ? 1 : 0) + (b.capabilities.pdf ? 1 : 0);
        if (multiB !== multiA) return multiB - multiA;
        return String(b.release_date || '').localeCompare(String(a.release_date || ''));
      });
    take('long-ctx', '百万窗口全模态', '长文档、代码库与多模态综合标杆', longCtxPool.length ? longCtxPool : list);

    // 4. 近期最新上线
    var newestPool = list
      .slice()
      .sort(function (a, b) {
        var dateCmp = String(b.release_date || '').localeCompare(String(a.release_date || ''));
        if (dateCmp !== 0) return dateCmp;
        return (b.context || 0) - (a.context || 0);
      });
    take('newest', '最新发布动态', '一线原厂近期刚刚推出的新款', newestPool);

    return picks;
  }

  function groupModelsByProvider(items, providers) {
    var byProvider = new Map();
    (items || []).forEach(function (item) {
      var pid = item.model.provider;
      if (!byProvider.has(pid)) byProvider.set(pid, []);
      byProvider.get(pid).push(item);
    });

    var ordered = [];
    (providers || []).forEach(function (provider) {
      var group = byProvider.get(provider.id);
      if (!group || group.length === 0) return;
      // Within each provider, sort from flagship tier -> balanced -> lightweight
      var sorted = group.slice().sort(function (a, b) {
        var diff = b.estimate.blendedUsdPerM - a.estimate.blendedUsdPerM;
        if (Math.abs(diff) > 1e-6) return diff;
        return String(b.model.release_date || '').localeCompare(String(a.model.release_date || ''));
      });
      ordered.push({ provider: provider, items: sorted });
    });

    return ordered;
  }

  return {
    PRESETS: PRESETS,
    DAYS_PER_MONTH: DAYS_PER_MONTH,
    normalizeWorkload: normalizeWorkload,
    estimateModelCost: estimateModelCost,
    computeCacheDiscountPct: computeCacheDiscountPct,
    pickSpotlights: pickSpotlights,
    groupModelsByProvider: groupModelsByProvider,
    formatContext: formatContext,
    formatCurrency: formatCurrency,
    tokensToHumanHint: tokensToHumanHint,
    isRecentRelease: isRecentRelease,
    filterAndSortModels: filterAndSortModels,
    buildComparison: buildComparison,
    exportComparisonMarkdown: exportComparisonMarkdown,
    encodeStateToQuery: encodeStateToQuery,
    decodeStateFromQuery: decodeStateFromQuery
  };
});
