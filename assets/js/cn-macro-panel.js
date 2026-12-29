(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.JackCnMacroPanel = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var THEME_MAP = {
    money: {
      accent: '#2563EB',
      icon: 'payments',
      shortTitle: '货币活化',
      proName: '货币活化 · M1 / M2 剪刀差',
      question: '大家的钱，是准备花，还是存定期？',
      direction: '越接近 0 或转正 → 钱越活跃',
      concept: 'M1 = 现金 + 活期存款（随时可花的钱） · M2 = M1 + 定期/储蓄（全社会广义货币）',
      takeaway: '剪刀差向上收敛或转正时，通常意味着企业敢投资、居民愿花钱，历史上常领先股市回暖 3~6 个月。'
    },
    price: {
      accent: '#7C3AED',
      icon: 'local_offer',
      shortTitle: '物价传导',
      proName: '物价传导 · CPI / PPI 剪刀差',
      question: '买东西贵不贵？工厂原料涨没涨？',
      direction: 'CPI 1%~3% 最舒适',
      concept: 'CPI = 居民日常消费物价 · PPI = 工业品出厂价格（上游原材料与制造端）',
      takeaway: 'CPI 温和且高于 PPI 时，消费品企业利润空间更好；若 PPI 明显高于 CPI，利润更偏向能源与上游资源。'
    },
    credit: {
      accent: '#D97706',
      icon: 'credit_score',
      shortTitle: '信用扩张',
      proName: '信用扩张 · 新增人民币贷款 & 社融',
      question: '企业和个人，敢不敢借钱搞发展？',
      direction: '累计同比回升 → 实体扩张',
      concept: '新增人民币贷款 = 实体向银行新借的钱 · 社融 = 贷款 + 债券等全口径社会融资',
      takeaway: '借钱增速反映实体信心；因单月受季节影响大，盯紧「年内累计同比」回升往往对应经济与股市的宽信用拐点。'
    },
    savings: {
      accent: '#0D9488',
      icon: 'savings',
      shortTitle: '储蓄沉淀',
      proName: '储蓄沉淀 · 准货币（M2−M1）',
      question: '钱是不是都在往定期存款里躲？',
      direction: '增速回落 + M1 回升 → 资金入市',
      concept: '准货币 = M2 − M1（核心为居民储蓄与企业定期存款），反映“存钱避险”意愿',
      takeaway: '准货币高增代表大家偏向“存钱避险”；一旦增速放缓且活期 M1 回升，往往伴随储蓄向消费与权益资产搬家。'
    },
    retail: {
      accent: '#E11D48',
      icon: 'shopping_bag',
      shortTitle: '内需消费',
      proName: '内需消费 · 社会消费品零售总额',
      question: '全国花钱买买买的劲头足不足？',
      direction: '4%~8% 为稳健消费带',
      concept: '社零总额 = 全国商品零售与餐饮消费总盘子（每年 1~2 月春节合并发布）',
      takeaway: '消费是内需压舱石，增速回升直接利好消费、餐饮、零售与服务业盈利预期（1~2 月春节合并发布，以虚线衔接）。'
    },
    customs: {
      accent: '#0284C7',
      icon: 'public',
      shortTitle: '外需韧性',
      proName: '外需韧性 · 海关进出口与贸易顺差',
      question: '中国商品卖向全球顺不顺？',
      direction: '出口稳 + 顺差高 → 基本盘稳',
      concept: '海关进出口 = 跨境商品贸易总额 · 贸易顺差 = 出口 − 进口（汇率与外汇基本盘）',
      takeaway: '出口强劲与高额贸易顺差既支撑制造业出海景气，也是人民币汇率与国内流动性的重要缓冲垫。'
    }
  };

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtNum(v, digits, suffix) {
    if (!Number.isFinite(v)) return '—';
    return v.toFixed(digits == null ? 1 : digits) + (suffix || '');
  }

  function fmtSigned(v, digits, suffix) {
    if (!Number.isFinite(v)) return '—';
    var d = digits == null ? 1 : digits;
    var sign = v > 0 ? '+' : '';
    return sign + v.toFixed(d) + (suffix || '');
  }

  function fmtPointDelta(v, digits) {
    if (!Number.isFinite(v)) return '—';
    var d = digits == null ? 1 : digits;
    if (Math.abs(v) < 1e-9) return '与上月持平';
    var sign = v > 0 ? '+' : '';
    return sign + v.toFixed(d) + ' 个百分点';
  }

  function fmtCompactDelta(v, digits) {
    if (!Number.isFinite(v)) return '—';
    var d = digits == null ? 1 : digits;
    if (Math.abs(v) < 1e-9) return '持平';
    return (v > 0 ? '↑' : '↓') + Math.abs(v).toFixed(d);
  }

  function fmtYi(v) {
    if (!Number.isFinite(v)) return '—';
    var abs = Math.abs(v);
    var sign = v < 0 ? '-' : '';
    if (abs >= 10000) return sign + (abs / 10000).toFixed(2) + '万亿';
    return sign + Math.round(abs) + '亿';
  }

  function fmtSignedYi(v) {
    if (!Number.isFinite(v)) return '—';
    if (v === 0) return '0亿';
    var sign = v > 0 ? '+' : '-';
    var abs = Math.abs(v);
    if (abs >= 10000) return sign + (abs / 10000).toFixed(2) + '万亿';
    return sign + Math.round(abs) + '亿';
  }

  function computeWindowStats(values) {
    if (!Array.isArray(values) || !values.length) {
      return { latest: null, prev: null, delta: null, min: null, max: null, pct: null };
    }
    var valid = [];
    var latest = null;
    var prev = null;
    for (var i = 0; i < values.length; i += 1) {
      var v = values[i];
      if (Number.isFinite(v)) {
        valid.push(v);
        prev = latest;
        latest = v;
      }
    }
    if (!valid.length) {
      return { latest: null, prev: null, delta: null, min: null, max: null, pct: null };
    }
    var minV = Math.min.apply(null, valid);
    var maxV = Math.max.apply(null, valid);
    var less = 0;
    var equal = 0;
    for (var j = 0; j < valid.length; j += 1) {
      if (valid[j] < latest) less += 1;
      else if (valid[j] === latest) equal += 1;
    }
    var pct = valid.length >= 3 ? Math.round(((less + equal * 0.5) / valid.length) * 1000) / 10 : null;
    return {
      latest: latest,
      prev: prev,
      delta: prev !== null ? Math.round((latest - prev) * 100) / 100 : null,
      min: minV,
      max: maxV,
      pct: pct
    };
  }

  /**
   * 计算 5 年真实数值区间刻度尺（左端最低值、右端最高值、当前值线性落点 0~100%）
   */
  function computeRangeScale(values, latestOverride) {
    var st = computeWindowStats(values);
    var cur = Number.isFinite(latestOverride) ? latestOverride : st.latest;
    if (!Number.isFinite(st.min) || !Number.isFinite(st.max) || !Number.isFinite(cur)) {
      return null;
    }
    var span = st.max - st.min;
    var pos = span > 0 ? Math.max(0, Math.min(100, ((cur - st.min) / span) * 100)) : 50;
    return {
      min: st.min,
      max: st.max,
      current: cur,
      posPct: Math.round(pos * 10) / 10
    };
  }

  function classifyLevelText(pct) {
    if (!Number.isFinite(pct)) return '样本不足';
    if (pct <= 20) return '近5年低位';
    if (pct <= 40) return '近5年偏低';
    if (pct <= 60) return '近5年中位';
    if (pct <= 80) return '近5年偏高';
    return '近5年高位';
  }

  /**
   * 为速览卡生成近 24 个月彩色迷你趋势图（自动桥接中间 null 空档）
   */
  function buildMiniSparklineSvg(values, color, id) {
    var list = Array.isArray(values) ? values.slice(-24) : [];
    var pts = [];
    for (var i = 0; i < list.length; i += 1) {
      if (Number.isFinite(list[i])) pts.push({ i: i, v: list[i] });
    }
    if (pts.length < 2) return '';
    var w = 148;
    var h = 28;
    var padX = 2;
    var padY = 4;
    var minV = Math.min.apply(null, pts.map(function (p) { return p.v; }));
    var maxV = Math.max.apply(null, pts.map(function (p) { return p.v; }));
    var span = maxV - minV || 1;
    var denom = Math.max(1, list.length - 1);
    var coords = pts.map(function (p) {
      var x = padX + (p.i / denom) * (w - padX * 2);
      var y = padY + (1 - (p.v - minV) / span) * (h - padY * 2);
      return [x, y];
    });
    var lineD = coords.map(function (c, idx) {
      return (idx === 0 ? 'M ' : 'L ') + c[0].toFixed(1) + ' ' + c[1].toFixed(1);
    }).join(' ');
    var firstC = coords[0];
    var lastC = coords[coords.length - 1];
    var areaD = lineD + ' L ' + lastC[0].toFixed(1) + ' ' + h + ' L ' + firstC[0].toFixed(1) + ' ' + h + ' Z';
    var gradId = 'mk-ov-grad-' + String(id || 's').replace(/[^a-z0-9_-]/gi, '');
    return (
      '<svg class="mk-cn-spark" viewBox="0 0 ' + w + ' ' + h + '" aria-hidden="true">' +
        '<defs><linearGradient id="' + gradId + '" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="' + escapeHtml(color) + '" stop-opacity="0.26"/>' +
          '<stop offset="100%" stop-color="' + escapeHtml(color) + '" stop-opacity="0.01"/>' +
        '</linearGradient></defs>' +
        '<path d="' + areaD + '" fill="url(#' + gradId + ')"/>' +
        '<path d="' + lineD + '" fill="none" stroke="' + escapeHtml(color) + '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<circle cx="' + lastC[0].toFixed(1) + '" cy="' + lastC[1].toFixed(1) + '" r="2.6" fill="' + escapeHtml(color) + '"/>' +
      '</svg>'
    );
  }

  /**
   * 为 6 个国内宏观维度生成客观的一句话白话现状与常驻意义说明（零英文缩写 pp）
   */
  function describeMacroCard(key, latest) {
    var l = latest || {};
    var theme = THEME_MAP[key] || { concept: '', takeaway: '', question: '', direction: '' };
    if (key === 'money') {
      var sp = l.m1_m2_spread;
      var d = l.m1_m2_spread_delta;
      var dirText = !Number.isFinite(d)
        ? ''
        : (d > 0 ? '较上月收窄 ' + Math.abs(d).toFixed(1) + ' 个百分点' : (d < 0 ? '较上月走阔 ' + Math.abs(d).toFixed(1) + ' 个百分点' : '与上月持平'));
      var balNote = Number.isFinite(l.m1_abs) && Number.isFinite(l.m2_abs)
        ? '当前活期余额 M1 为 ' + fmtNum(l.m1_abs, 2, '万亿') + '、广义货币 M2 为 ' + fmtNum(l.m2_abs, 2, '万亿') + '；'
        : '';
      var stateText = !Number.isFinite(sp)
        ? '暂无最新货币供应量数据。'
        : (sp >= 0
          ? balNote + '活期增速跑赢定期（剪刀差 ' + fmtSigned(sp, 1, '%') + '），资金交易活化度高' + (dirText ? '，' + dirText : '') + '。'
          : balNote + '活期增速仍低于定期（剪刀差 ' + fmtSigned(sp, 1, '%') + '），钱仍偏定期沉淀' + (dirText ? '，' + dirText : '') + '。');
      return {
        question: theme.question,
        direction: theme.direction,
        concept: theme.concept,
        plain: stateText,
        shortStatus: Number.isFinite(sp) ? (sp >= 0 ? '活期充裕' : (Number.isFinite(d) && d > 0 ? '剪刀差收窄' : '偏定期沉淀')) : '—',
        tone: !Number.isFinite(sp) ? 'neutral' : (sp >= 0 ? 'warm' : 'cool'),
        takeaway: theme.takeaway,
        guide: theme.takeaway
      };
    }

    if (key === 'price') {
      var cpi = l.cpi_yoy;
      var ppi = l.ppi_yoy;
      var pSp = l.cpi_ppi_spread;
      var stateP = !Number.isFinite(cpi)
        ? '暂无最新物价指数数据。'
        : (cpi < 0.5
          ? '日常消费物价 CPI 为 ' + fmtSigned(cpi, 1, '%') + '（偏低温和），工业出厂价 PPI 为 ' + fmtSigned(ppi, 1, '%') + '，两者差值 ' + fmtSigned(pSp, 1, '%') + '。'
          : (cpi <= 2.5
            ? '日常消费物价 CPI 位于 ' + fmtSigned(cpi, 1, '%') + ' 舒适区间，工业出厂价 PPI 为 ' + fmtSigned(ppi, 1, '%') + '，两者差值 ' + fmtSigned(pSp, 1, '%') + '。'
            : '日常消费物价 CPI 升至 ' + fmtSigned(cpi, 1, '%') + ' 偏热区间，工业出厂价 PPI 为 ' + fmtSigned(ppi, 1, '%') + '。'));
      return {
        question: theme.question,
        direction: theme.direction,
        concept: theme.concept,
        plain: stateP,
        shortStatus: !Number.isFinite(cpi) ? '—' : (cpi < 0 ? '消费偏弱' : (cpi < 1 ? '低位温和' : (cpi <= 3 ? '温和通胀' : '通胀升温'))),
        tone: !Number.isFinite(cpi) ? 'neutral' : (cpi > 2.5 ? 'warm' : (cpi < 0 ? 'cool' : 'neutral')),
        takeaway: theme.takeaway,
        guide: theme.takeaway
      };
    }

    if (key === 'credit') {
      var loan = l.rmb_loan;
      var acc = l.rmb_loan_acc_yoy;
      var tsf = l.tsf_new;
      var accAbsNote = Number.isFinite(l.rmb_loan_acc)
        ? '（年内累计 ' + fmtNum(l.rmb_loan_acc, 2, '万亿') + '，累计同比 ' + fmtSigned(acc, 1, '%') + '）'
        : '（年内累计同比 ' + fmtSigned(acc, 1, '%') + '）';
      var tsfNote = Number.isFinite(tsf) && l.tsf_month ? '；商务部口径社融增量最新（' + l.tsf_month + '）为 ' + fmtYi(tsf) : '';
      var stateC = !Number.isFinite(loan)
        ? '暂无最新信贷数据。'
        : ('单月新增人民币贷款 ' + fmtYi(loan) + accAbsNote + tsfNote + '。');
      return {
        question: theme.question,
        direction: theme.direction,
        concept: theme.concept,
        plain: stateC,
        shortStatus: !Number.isFinite(acc) ? '—' : (acc >= 5 ? '宽信用扩张' : (acc >= 0 ? '信用平稳' : '信贷收缩')),
        tone: !Number.isFinite(acc) ? 'neutral' : (acc >= 5 ? 'warm' : (acc < 0 ? 'cool' : 'neutral')),
        takeaway: theme.takeaway,
        guide: theme.takeaway
      };
    }

    if (key === 'savings') {
      var qm = l.quasi_money;
      var qYoy = l.quasi_money_yoy;
      var qDelta = l.quasi_money_delta;
      var stateS = !Number.isFinite(qm)
        ? '暂无准货币沉淀数据。'
        : ('准货币（M2−M1）存量达 ' + fmtNum(qm, 2, '万亿') + '（同比 ' + fmtSigned(qYoy, 1, '%') + '），单月变动 ' + fmtSignedYi(qDelta) + '，同期新增信贷 ' + fmtYi(l.rmb_loan) + '。');
      return {
        question: theme.question,
        direction: theme.direction,
        concept: theme.concept,
        plain: stateS,
        shortStatus: !Number.isFinite(qYoy) ? '—' : (qYoy >= 9 ? '定期高增' : (qYoy >= 6 ? '稳步沉淀' : '储蓄放缓')),
        tone: !Number.isFinite(qYoy) ? 'neutral' : (qYoy >= 9 ? 'cool' : 'neutral'),
        takeaway: theme.takeaway,
        guide: theme.takeaway
      };
    }

    if (key === 'retail') {
      var rYoy = l.retail_yoy;
      var rAcc = l.retail_acc_yoy;
      var rTot = l.retail_total;
      var stateR = !Number.isFinite(rYoy)
        ? '暂无最新社零数据。'
        : ('单月社零总额 ' + fmtYi(rTot) + '，当月同比 ' + fmtSigned(rYoy, 1, '%') + '，年内累计同比 ' + fmtSigned(rAcc, 1, '%') + '。');
      return {
        question: theme.question,
        direction: theme.direction,
        concept: theme.concept,
        plain: stateR,
        shortStatus: !Number.isFinite(rYoy) ? '—' : (rYoy >= 5 ? '内需活跃' : (rYoy >= 2 ? '温和修复' : '消费偏慢')),
        tone: !Number.isFinite(rYoy) ? 'neutral' : (rYoy >= 5 ? 'warm' : (rYoy < 2 ? 'cool' : 'neutral')),
        takeaway: theme.takeaway,
        guide: theme.takeaway
      };
    }

    if (key === 'customs') {
      var ex = l.export_yoy;
      var im = l.import_yoy;
      var bal = l.trade_balance_usd;
      var absTrade = Number.isFinite(l.export_usd) && Number.isFinite(l.import_usd)
        ? '（单月出口 ' + fmtNum(l.export_usd, 0, '亿') + ' / 进口 ' + fmtNum(l.import_usd, 0, '亿美元') + '）'
        : '';
      var stateX = !Number.isFinite(ex)
        ? '暂无最新海关进出口数据。'
        : ('当月出口同比 ' + fmtSigned(ex, 1, '%') + '、进口同比 ' + fmtSigned(im, 1, '%') + absTrade + '，单月贸易顺差 ' + fmtNum(bal, 1, '亿美元') + '。');
      return {
        question: theme.question,
        direction: theme.direction,
        concept: theme.concept,
        plain: stateX,
        shortStatus: !Number.isFinite(ex) ? '—' : (ex >= 8 ? '出口强劲' : (ex >= 0 ? '出口平稳' : '外需承压')),
        tone: !Number.isFinite(ex) ? 'neutral' : (ex >= 8 ? 'warm' : (ex < 0 ? 'cool' : 'neutral')),
        takeaway: theme.takeaway,
        guide: theme.takeaway
      };
    }

    return { question: '', direction: '', concept: '', plain: '', shortStatus: '—', tone: 'neutral', takeaway: '', guide: '' };
  }

  /**
   * 构造 6 维度 10 秒速览卡片数据模型（带 5 年真实区间刻度尺与 24 个月迷你趋势图）
   */
  function buildOverviewItems(cnMacro) {
    if (!cnMacro || !cnMacro.latest) return [];
    var l = cnMacro.latest;
    var s = cnMacro.series || {};
    var mk = function (id, metricLabel, valueText, deltaText, scaleSeries, latestVal, sparkValues, month) {
      var desc = describeMacroCard(id, l);
      var theme = THEME_MAP[id];
      return {
        id: id,
        title: theme.shortTitle,
        accent: theme.accent,
        icon: theme.icon,
        metricLabel: metricLabel,
        valueText: valueText,
        deltaText: deltaText,
        scale: computeRangeScale(scaleSeries, latestVal),
        status: desc.shortStatus,
        tone: desc.tone,
        sparkValues: sparkValues || [],
        month: month || cnMacro.as_of
      };
    };

    return [
      mk(
        'money',
        'M1−M2 剪刀差',
        fmtSigned(l.m1_m2_spread, 1, '%'),
        'M1 ' + fmtNum(l.m1_abs, 1, '万亿') + ' · 较上月 ' + fmtCompactDelta(l.m1_m2_spread_delta, 1),
        s.m1_m2_spread,
        l.m1_m2_spread,
        s.m1_m2_spread,
        l.money_month
      ),
      mk(
        'price',
        'CPI 消费物价同比',
        fmtSigned(l.cpi_yoy, 1, '%'),
        'PPI ' + fmtSigned(l.ppi_yoy, 1, '%') + ' · 较上月 ' + fmtCompactDelta(l.cpi_delta, 1),
        s.cpi_yoy,
        l.cpi_yoy,
        s.cpi_yoy,
        l.price_month
      ),
      mk(
        'credit',
        '新增信贷累计同比',
        fmtSigned(l.rmb_loan_acc_yoy, 1, '%'),
        '单月 ' + fmtYi(l.rmb_loan) + (Number.isFinite(l.rmb_loan_acc) ? ' · 累 ' + fmtNum(l.rmb_loan_acc, 1, '万亿') : ''),
        s.rmb_loan_acc_yoy,
        l.rmb_loan_acc_yoy,
        s.rmb_loan_acc_yoy,
        l.loan_month
      ),
      mk(
        'savings',
        '准货币（定期为主）同比',
        fmtSigned(l.quasi_money_yoy, 1, '%'),
        '存量 ' + fmtNum(l.quasi_money, 1, '万亿') + ' · ' + fmtSignedYi(l.quasi_money_delta),
        s.quasi_money_yoy,
        l.quasi_money_yoy,
        s.quasi_money_yoy,
        l.quasi_month
      ),
      mk(
        'retail',
        '社零消费当月同比',
        fmtSigned(l.retail_yoy, 1, '%'),
        '单月 ' + fmtYi(l.retail_total) + ' · 较上月 ' + fmtCompactDelta(l.retail_delta, 1),
        s.retail_yoy,
        l.retail_yoy,
        s.retail_acc_yoy,
        l.retail_month
      ),
      mk(
        'customs',
        '出口同比 / 贸易顺差',
        fmtSigned(l.export_yoy, 1, '%'),
        '顺差 ' + fmtNum(l.trade_balance_usd, 0, '亿美元'),
        s.export_yoy,
        l.export_yoy,
        s.trade_balance_usd,
        l.customs_month
      )
    ];
  }

  /**
   * 高可读混合 SVG 图表引擎（支持双轴、柱线混合、零轴、参考色带、中间 null 虚线平滑桥接 bridgeGaps）
   */
  function buildMacroChartSvg(months, seriesList, opts) {
    if (!Array.isArray(months) || months.length < 2 || !Array.isArray(seriesList)) return '';
    var o = opts || {};
    var hidden = o.hiddenKeys || {};
    var active = seriesList.filter(function (s) { return !hidden[s.key]; });
    var w = 580;
    var h = 232;
    var hasRight = active.some(function (s) { return s.axis === 'right'; });
    var padL = 48;
    var padR = hasRight ? 46 : 20;
    var padT = 16;
    var padB = 28;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;
    var n = months.length;

    function calcAxisBounds(axis) {
      var vals = [];
      active.forEach(function (s) {
        if ((s.axis || 'left') !== axis) return;
        (s.values || []).forEach(function (v) { if (Number.isFinite(v)) vals.push(v); });
      });
      if (!vals.length) return null;
      var minV = Math.min.apply(null, vals.concat([0]));
      var maxV = Math.max.apply(null, vals.concat([0]));
      var span = maxV - minV || 4;
      return { min: minV - span * 0.12, max: maxV + span * 0.12 };
    }

    var leftB = calcAxisBounds('left') || calcAxisBounds('right') || { min: -2, max: 2 };
    var rightB = hasRight ? (calcAxisBounds('right') || leftB) : leftB;

    function xOf(i) {
      return padL + (i / (n - 1)) * plotW;
    }
    function yOf(v, axis) {
      var b = axis === 'right' ? rightB : leftB;
      return padT + (1 - (v - b.min) / (b.max - b.min || 1)) * plotH;
    }

    var parts = [];
    parts.push('<svg class="mk-cn-svg" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + escapeHtml(o.ariaLabel || '中国宏观月度走势图') + '">');

    if (o.refBand && Number.isFinite(o.refBand.low) && Number.isFinite(o.refBand.high)) {
      var rbAxis = o.refBand.axis || 'left';
      var bRef = rbAxis === 'right' ? rightB : leftB;
      if (o.refBand.high >= bRef.min && o.refBand.low <= bRef.max) {
        var yTop = Math.max(padT, yOf(o.refBand.high, rbAxis));
        var yBot = Math.min(padT + plotH, yOf(o.refBand.low, rbAxis));
        if (yBot > yTop) {
          parts.push('<rect x="' + padL + '" y="' + yTop.toFixed(1) + '" width="' + plotW + '" height="' + (yBot - yTop).toFixed(1) + '" fill="' + escapeHtml(o.refBand.color || '#2563EB') + '" opacity="0.07"/>');
          if (o.refBand.label) {
            parts.push('<text x="' + (padL + 6) + '" y="' + (yTop + 11).toFixed(1) + '" font-size="9.5" fill="var(--muted)" opacity="0.9">' + escapeHtml(o.refBand.label) + '</text>');
          }
        }
      }
    }

    var fmtLeft = o.leftUnit || '%';
    var fmtRight = o.rightUnit || '%';
    function fmtTick(val, unit) {
      if (unit === '亿') {
        if (Math.abs(val) >= 10000) return (val / 10000).toFixed(1) + '万亿';
        return Math.round(val) + '亿';
      }
      if (unit === '亿美元') return Math.round(val) + '';
      return val.toFixed(Math.abs(val) >= 10 ? 0 : 1) + unit;
    }

    for (var gi = 0; gi <= 3; gi += 1) {
      var ratio = gi / 3;
      var gy = padT + ratio * plotH;
      var lv = leftB.max - ratio * (leftB.max - leftB.min);
      parts.push('<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-width="0.8" opacity="0.55"/>');
      parts.push('<text x="' + (padL - 6) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" font-size="10" fill="var(--muted)">' + escapeHtml(fmtTick(lv, fmtLeft)) + '</text>');
      if (hasRight) {
        var rv = rightB.max - ratio * (rightB.max - rightB.min);
        parts.push('<text x="' + (w - padR + 6) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="start" font-size="10" fill="var(--muted)">' + escapeHtml(fmtTick(rv, fmtRight)) + '</text>');
      }
    }

    var zeroAxis = o.zeroAxis || 'left';
    var zb = zeroAxis === 'right' ? rightB : leftB;
    if (zb.min < 0 && zb.max > 0) {
      var zy = yOf(0, zeroAxis);
      parts.push('<line x1="' + padL + '" y1="' + zy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + zy.toFixed(1) + '" stroke="var(--ink-soft)" stroke-width="1.15" stroke-dasharray="4 3" opacity="0.6"/>');
    }

    var barW = Math.max(2.6, Math.min(11, (plotW / n) * 0.56));
    active.filter(function (s) { return s.type === 'bar'; }).forEach(function (s) {
      var ax = s.axis || 'left';
      var base = yOf(0, ax);
      (s.values || []).forEach(function (v, i) {
        if (!Number.isFinite(v)) return;
        var y = yOf(v, ax);
        var x = xOf(i) - barW / 2;
        var fill = s.posNegColor ? (v >= 0 ? 'var(--mk-up)' : 'var(--mk-down)') : (s.color || '#94A3B8');
        parts.push('<rect x="' + x.toFixed(1) + '" y="' + Math.min(y, base).toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + Math.max(1.2, Math.abs(y - base)).toFixed(1) + '" fill="' + escapeHtml(fill) + '" opacity="' + (s.opacity || 0.28) + '" rx="1.5"/>');
      });
    });

    active.filter(function (s) { return s.type !== 'bar'; }).forEach(function (s) {
      var ax = s.axis || 'left';
      var vals = s.values || [];
      var d = '';
      var bridgeD = '';
      var started = false;
      var lastValidIdx = -1;
      var lastValidVal = null;

      for (var i = 0; i < vals.length; i += 1) {
        var v = vals[i];
        if (!Number.isFinite(v)) {
          started = false;
          continue;
        }
        if (s.bridgeGaps && !started && lastValidIdx >= 0 && i - lastValidIdx > 1) {
          bridgeD += 'M ' + xOf(lastValidIdx).toFixed(1) + ' ' + yOf(lastValidVal, ax).toFixed(1) +
            ' L ' + xOf(i).toFixed(1) + ' ' + yOf(v, ax).toFixed(1) + ' ';
        }
        d += (started ? ' L ' : 'M ') + xOf(i).toFixed(1) + ' ' + yOf(v, ax).toFixed(1);
        started = true;
        lastValidIdx = i;
        lastValidVal = v;
      }

      if (bridgeD) {
        parts.push('<path data-cn-gap-bridge="true" d="' + bridgeD.trim() + '" fill="none" stroke="' + escapeHtml(s.color || '#2563EB') + '" stroke-width="1.6" stroke-dasharray="3 3" opacity="0.48" stroke-linecap="round"/>');
      }
      if (d) {
        parts.push('<path d="' + d + '" fill="none" stroke="' + escapeHtml(s.color || '#2563EB') + '" stroke-width="' + (s.width || 2.3) + '"' + (s.dashed ? ' stroke-dasharray="5 3"' : '') + ' stroke-linecap="round" stroke-linejoin="round"/>');
      }
      if (lastValidIdx >= 0) {
        parts.push('<circle cx="' + xOf(lastValidIdx).toFixed(1) + '" cy="' + yOf(lastValidVal, ax).toFixed(1) + '" r="3" fill="' + escapeHtml(s.color || '#2563EB') + '" stroke="var(--surface)" stroke-width="1.4"/>');
      }
    });

    var tickIdxs = [0, Math.floor((n - 1) / 2), n - 1];
    tickIdxs.forEach(function (idx, ti) {
      var anchor = ti === 0 ? 'start' : (ti === 2 ? 'end' : 'middle');
      parts.push('<text x="' + xOf(idx).toFixed(1) + '" y="' + (h - 7) + '" text-anchor="' + anchor + '" font-size="10" fill="var(--muted)">' + escapeHtml(months[idx]) + '</text>');
    });

    var hi = Number.isInteger(o.hoverIdx) && o.hoverIdx >= 0 && o.hoverIdx < n ? o.hoverIdx : null;
    if (hi !== null) {
      var hx = xOf(hi);
      parts.push('<line x1="' + hx.toFixed(1) + '" y1="' + padT + '" x2="' + hx.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--ink-soft)" stroke-width="1" stroke-dasharray="3 2" opacity="0.65"/>');
      active.filter(function (s) { return s.type !== 'bar'; }).forEach(function (s) {
        var hv = s.values && s.values[hi];
        if (!Number.isFinite(hv)) return;
        parts.push('<circle cx="' + hx.toFixed(1) + '" cy="' + yOf(hv, s.axis || 'left').toFixed(1) + '" r="4.2" fill="' + escapeHtml(s.color || '#2563EB') + '" stroke="var(--surface)" stroke-width="1.6"/>');
      });
    }

    parts.push('<rect data-cn-hitbox="' + escapeHtml(o.id || 'macro') + '" x="' + padL + '" y="' + padT + '" width="' + plotW + '" height="' + plotH + '" fill="transparent" style="cursor:crosshair"/>');
    parts.push('</svg>');
    return parts.join('');
  }

  function formatCnMacroBrief(cnMacro) {
    if (!cnMacro || !cnMacro.latest) return '';
    var l = cnMacro.latest;
    var lines = ['【中国宏观速报 · 截至 ' + (cnMacro.as_of || '—') + '】'];
    lines.push('- 货币活化：M1 ' + fmtSigned(l.m1_yoy, 1, '%') + '（余额 ' + fmtNum(l.m1_abs, 2, '万亿') + '）/ M2 ' + fmtSigned(l.m2_yoy, 1, '%') + '（余额 ' + fmtNum(l.m2_abs, 2, '万亿') + '）/ 剪刀差 ' + fmtSigned(l.m1_m2_spread, 1, '%'));
    lines.push('- 物价传导：CPI ' + fmtSigned(l.cpi_yoy, 1, '%') + ' / PPI ' + fmtSigned(l.ppi_yoy, 1, '%') + ' / 剪刀差 ' + fmtSigned(l.cpi_ppi_spread, 1, '%'));
    lines.push('- 信用扩张：新增人民币贷款 ' + fmtYi(l.rmb_loan) + '（年内累计 ' + fmtNum(l.rmb_loan_acc, 2, '万亿') + '，累计同比 ' + fmtSigned(l.rmb_loan_acc_yoy, 1, '%') + '）');
    lines.push('- 储蓄沉淀：准货币(M2−M1) ' + fmtNum(l.quasi_money, 2, '万亿') + '（同比 ' + fmtSigned(l.quasi_money_yoy, 1, '%') + '，单月 ' + fmtSignedYi(l.quasi_money_delta) + '）');
    lines.push('- 内需消费：社零当月同比 ' + fmtSigned(l.retail_yoy, 1, '%') + ' / 年内累计同比 ' + fmtSigned(l.retail_acc_yoy, 1, '%'));
    lines.push('- 外需韧性：出口 ' + fmtNum(l.export_usd, 0, '亿美元') + '（' + fmtSigned(l.export_yoy, 1, '%') + '）/ 进口 ' + fmtNum(l.import_usd, 0, '亿美元') + '（' + fmtSigned(l.import_yoy, 1, '%') + '）/ 顺差 ' + fmtNum(l.trade_balance_usd, 1, '亿美元'));
    return lines.join('\n');
  }

  /**
   * 构造 6 张国内宏观卡片的配置定义
   */
  function buildCardConfigs(cnMacro, sliceStart) {
    var months = (cnMacro.months || []).slice(sliceStart);
    var s = cnMacro.series || {};
    var l = cnMacro.latest || {};
    var sl = function (arr) { return Array.isArray(arr) ? arr.slice(sliceStart) : months.map(function () { return null; }); };
    var signTone = function (v) { return Number.isFinite(v) ? (v >= 0 ? 'up' : 'down') : ''; };
    var m1AbsSl = sl(s.m1_abs);
    var m2AbsSl = sl(s.m2_abs);
    var exportUsdSl = sl(s.export_usd);
    var importUsdSl = sl(s.import_usd);

    return [
      {
        id: 'money',
        accent: THEME_MAP.money.accent,
        icon: THEME_MAP.money.icon,
        title: THEME_MAP.money.question,
        proName: THEME_MAP.money.proName,
        direction: THEME_MAP.money.direction,
        concept: THEME_MAP.money.concept,
        takeaway: THEME_MAP.money.takeaway,
        asOf: l.money_month || cnMacro.as_of,
        scaleLabel: '剪刀差近 5 年区间',
        scale: computeRangeScale(s.m1_m2_spread, l.m1_m2_spread),
        kpis: [
          { label: 'M1 同比（活期）', value: fmtSigned(l.m1_yoy, 1, '%'), delta: '余额 ' + fmtNum(l.m1_abs, 2, '万亿') + ' · 较上月 ' + fmtPointDelta(l.m1_delta, 1), color: '#2563EB' },
          { label: 'M2 同比（广义）', value: fmtSigned(l.m2_yoy, 1, '%'), delta: '余额 ' + fmtNum(l.m2_abs, 2, '万亿') + ' · 较上月 ' + fmtPointDelta(l.m2_delta, 1), color: '#D97706' },
          { label: 'M1−M2 剪刀差', value: fmtSigned(l.m1_m2_spread, 1, '%'), delta: '较上月 ' + fmtPointDelta(l.m1_m2_spread_delta, 1), tone: signTone(l.m1_m2_spread) }
        ],
        series: [
          { key: 'spread', label: '剪刀差(柱)', type: 'bar', axis: 'left', posNegColor: true, color: '#64748B', values: sl(s.m1_m2_spread), fmt: function (v) { return fmtSigned(v, 1, '%'); } },
          { key: 'm1', label: 'M1 同比', type: 'line', axis: 'left', color: '#2563EB', values: sl(s.m1_yoy), fmt: function (v, idx) { return fmtSigned(v, 1, '%') + (Number.isFinite(m1AbsSl[idx]) ? ' (' + fmtNum(m1AbsSl[idx], 1, '万亿') + ')' : ''); } },
          { key: 'm2', label: 'M2 同比', type: 'line', axis: 'left', color: '#D97706', values: sl(s.m2_yoy), fmt: function (v, idx) { return fmtSigned(v, 1, '%') + (Number.isFinite(m2AbsSl[idx]) ? ' (' + fmtNum(m2AbsSl[idx], 1, '万亿') + ')' : ''); } }
        ],
        chartOpts: { leftUnit: '%', zeroAxis: 'left', ariaLabel: '中国 M1 与 M2 同比及剪刀差月度走势图' }
      },
      {
        id: 'price',
        accent: THEME_MAP.price.accent,
        icon: THEME_MAP.price.icon,
        title: THEME_MAP.price.question,
        proName: THEME_MAP.price.proName,
        direction: THEME_MAP.price.direction,
        concept: THEME_MAP.price.concept,
        takeaway: THEME_MAP.price.takeaway,
        asOf: l.price_month || cnMacro.as_of,
        scaleLabel: 'CPI 近 5 年区间',
        scale: computeRangeScale(s.cpi_yoy, l.cpi_yoy),
        kpis: [
          { label: 'CPI 同比（消费）', value: fmtSigned(l.cpi_yoy, 1, '%'), delta: '较上月 ' + fmtPointDelta(l.cpi_delta, 1), color: '#2563EB' },
          { label: 'PPI 同比（工业）', value: fmtSigned(l.ppi_yoy, 1, '%'), delta: '较上月 ' + fmtPointDelta(l.ppi_delta, 1), color: '#7C3AED' },
          { label: 'CPI−PPI 剪刀差', value: fmtSigned(l.cpi_ppi_spread, 1, '%'), delta: '较上月 ' + fmtPointDelta(l.cpi_ppi_spread_delta, 1), tone: signTone(l.cpi_ppi_spread) }
        ],
        series: [
          { key: 'pspread', label: '剪刀差(柱)', type: 'bar', axis: 'left', posNegColor: true, color: '#64748B', values: sl(s.cpi_ppi_spread), fmt: function (v) { return fmtSigned(v, 1, '%'); } },
          { key: 'cpi', label: 'CPI 同比', type: 'line', axis: 'left', color: '#2563EB', values: sl(s.cpi_yoy), fmt: function (v) { return fmtSigned(v, 1, '%'); } },
          { key: 'ppi', label: 'PPI 同比', type: 'line', axis: 'left', color: '#7C3AED', values: sl(s.ppi_yoy), fmt: function (v) { return fmtSigned(v, 1, '%'); } }
        ],
        chartOpts: { leftUnit: '%', zeroAxis: 'left', refBand: { low: 1, high: 3, axis: 'left', color: '#7C3AED', label: 'CPI 1%~3% 温和带' }, ariaLabel: '中国 CPI 与 PPI 同比及剪刀差月度走势图' }
      },
      {
        id: 'credit',
        accent: THEME_MAP.credit.accent,
        icon: THEME_MAP.credit.icon,
        title: THEME_MAP.credit.question,
        proName: THEME_MAP.credit.proName,
        direction: THEME_MAP.credit.direction,
        concept: THEME_MAP.credit.concept,
        takeaway: THEME_MAP.credit.takeaway,
        asOf: l.loan_month || cnMacro.as_of,
        scaleLabel: '信贷累计同比近 5 年区间',
        scale: computeRangeScale(s.rmb_loan_acc_yoy, l.rmb_loan_acc_yoy),
        kpis: [
          { label: '单月新增贷款', value: fmtYi(l.rmb_loan), delta: '较上月 ' + fmtSignedYi(l.rmb_loan_delta), color: '#2563EB' },
          { label: '年内累计同比', value: fmtSigned(l.rmb_loan_acc_yoy, 1, '%'), delta: '年内累计 ' + fmtNum(l.rmb_loan_acc, 2, '万亿'), tone: signTone(l.rmb_loan_acc_yoy) },
          { label: '社融单月(' + (l.tsf_month ? l.tsf_month.slice(5) + '月' : '最新') + ')', value: fmtYi(l.tsf_new), delta: '商务部全口径', color: '#0D9488' }
        ],
        series: [
          { key: 'loan', label: '新增贷款(左·亿)', type: 'bar', axis: 'left', color: '#2563EB', opacity: 0.3, values: sl(s.rmb_loan), fmt: fmtYi },
          { key: 'tsf', label: '社融增量(截至' + (l.tsf_month ? l.tsf_month.slice(2) : '') + ')', type: 'line', axis: 'left', color: '#0D9488', values: sl(s.tsf_new), fmt: fmtYi },
          { key: 'acc', label: '贷款累计同比(右·%)', type: 'line', axis: 'right', color: '#D97706', dashed: true, values: sl(s.rmb_loan_acc_yoy), fmt: function (v) { return fmtSigned(v, 1, '%'); } }
        ],
        chartOpts: { leftUnit: '亿', rightUnit: '%', zeroAxis: 'right', ariaLabel: '中国新增人民币贷款与社会融资规模增量走势图' }
      },
      {
        id: 'savings',
        accent: THEME_MAP.savings.accent,
        icon: THEME_MAP.savings.icon,
        title: THEME_MAP.savings.question,
        proName: THEME_MAP.savings.proName,
        direction: THEME_MAP.savings.direction,
        concept: THEME_MAP.savings.concept,
        takeaway: THEME_MAP.savings.takeaway,
        asOf: l.quasi_month || cnMacro.as_of,
        scaleLabel: '准货币同比近 5 年区间',
        scale: computeRangeScale(s.quasi_money_yoy, l.quasi_money_yoy),
        kpis: [
          { label: '准货币存量', value: fmtNum(l.quasi_money, 2, '万亿'), delta: '居民储蓄+定期为主', color: '#0D9488' },
          { label: '准货币同比', value: fmtSigned(l.quasi_money_yoy, 1, '%'), delta: '较上月 ' + fmtPointDelta(l.quasi_money_yoy_delta, 2), color: '#7C3AED' },
          { label: '单月沉淀增量', value: fmtSignedYi(l.quasi_money_delta), delta: '当月环比变动', tone: signTone(l.quasi_money_delta) }
        ],
        series: [
          { key: 'qdelta', label: '单月沉淀增量(左·亿)', type: 'bar', axis: 'left', posNegColor: true, color: '#0D9488', opacity: 0.28, values: sl(s.quasi_money_delta), fmt: fmtSignedYi },
          { key: 'qyoy', label: '准货币同比(右·%)', type: 'line', axis: 'right', color: '#0D9488', values: sl(s.quasi_money_yoy), fmt: function (v) { return fmtSigned(v, 1, '%'); } }
        ],
        chartOpts: { leftUnit: '亿', rightUnit: '%', zeroAxis: 'left', ariaLabel: '中国准货币单月沉淀增量与同比增速走势图' }
      },
      {
        id: 'retail',
        accent: THEME_MAP.retail.accent,
        icon: THEME_MAP.retail.icon,
        title: THEME_MAP.retail.question,
        proName: THEME_MAP.retail.proName,
        direction: THEME_MAP.retail.direction,
        concept: THEME_MAP.retail.concept,
        takeaway: THEME_MAP.retail.takeaway,
        asOf: l.retail_month || cnMacro.as_of,
        scaleLabel: '社零同比近 5 年区间',
        scale: computeRangeScale(s.retail_yoy, l.retail_yoy),
        kpis: [
          { label: '当月同比', value: fmtSigned(l.retail_yoy, 1, '%'), delta: '较上月 ' + fmtPointDelta(l.retail_delta, 1), color: '#E11D48' },
          { label: '年内累计同比', value: fmtSigned(l.retail_acc_yoy, 1, '%'), delta: '平滑春节 1~2 月波动', color: '#0D9488' },
          { label: '单月零售总额', value: fmtYi(l.retail_total), delta: '全国消费体量', color: '' }
        ],
        series: [
          { key: 'ryoy', label: '当月同比(%)', type: 'line', axis: 'left', color: '#E11D48', bridgeGaps: true, values: sl(s.retail_yoy), fmt: function (v) { return Number.isFinite(v) ? fmtSigned(v, 1, '%') : '春节合并发布'; } },
          { key: 'racc', label: '年内累计同比(%)', type: 'line', axis: 'left', color: '#0D9488', dashed: true, bridgeGaps: true, values: sl(s.retail_acc_yoy), fmt: function (v) { return Number.isFinite(v) ? fmtSigned(v, 1, '%') : '春节合并发布'; } }
        ],
        chartOpts: { leftUnit: '%', zeroAxis: 'left', refBand: { low: 4, high: 8, axis: 'left', color: '#E11D48', label: '4%~8% 稳健消费带（1~2月虚线桥接）' }, ariaLabel: '中国社会消费品零售总额同比走势图' }
      },
      {
        id: 'customs',
        accent: THEME_MAP.customs.accent,
        icon: THEME_MAP.customs.icon,
        title: THEME_MAP.customs.question,
        proName: THEME_MAP.customs.proName,
        direction: THEME_MAP.customs.direction,
        concept: THEME_MAP.customs.concept,
        takeaway: THEME_MAP.customs.takeaway,
        asOf: l.customs_month || cnMacro.as_of,
        scaleLabel: '出口同比近 5 年区间',
        scale: computeRangeScale(s.export_yoy, l.export_yoy),
        kpis: [
          { label: '出口同比', value: fmtSigned(l.export_yoy, 1, '%'), delta: '单月 ' + fmtNum(l.export_usd, 0, '亿美元') + ' · 较上月 ' + fmtPointDelta(l.export_delta, 1), color: '#0284C7' },
          { label: '进口同比', value: fmtSigned(l.import_yoy, 1, '%'), delta: '单月 ' + fmtNum(l.import_usd, 0, '亿美元') + ' · 较上月 ' + fmtPointDelta(l.import_delta, 1), color: '#D97706' },
          { label: '单月贸易顺差', value: fmtNum(l.trade_balance_usd, 1, '亿美元'), delta: '较上月 ' + fmtSigned(l.trade_balance_delta, 1, '亿美元'), tone: signTone(l.trade_balance_usd) }
        ],
        series: [
          { key: 'bal', label: '贸易顺差(左·亿美元)', type: 'bar', axis: 'left', color: '#0D9488', opacity: 0.28, values: sl(s.trade_balance_usd), fmt: function (v) { return fmtNum(v, 1, '亿美元'); } },
          { key: 'ex', label: '出口同比(右·%)', type: 'line', axis: 'right', color: '#0284C7', values: sl(s.export_yoy), fmt: function (v, idx) { return fmtSigned(v, 1, '%') + (Number.isFinite(exportUsdSl[idx]) ? ' (' + fmtNum(exportUsdSl[idx], 0, '亿美元') + ')' : ''); } },
          { key: 'im', label: '进口同比(右·%)', type: 'line', axis: 'right', color: '#D97706', values: sl(s.import_yoy), fmt: function (v, idx) { return fmtSigned(v, 1, '%') + (Number.isFinite(importUsdSl[idx]) ? ' (' + fmtNum(importUsdSl[idx], 0, '亿美元') + ')' : ''); } }
        ],
        chartOpts: { leftUnit: '亿美元', rightUnit: '%', zeroAxis: 'right', ariaLabel: '中国海关进出口同比与单月贸易顺差走势图' }
      }
    ];
  }

  /**
   * 挂载渲染国内宏观 Tab（顶部 6 维度点选速览条 + 下方唯一 1 张超宽左图右读聚焦精读卡）
   */
  function createController(opts) {
    var overviewEl = opts.overviewEl;
    var gridEl = opts.gridEl;
    var cnMacro = opts.cnMacro;
    var state = {
      activeId: 'money',
      monthsCount: opts.monthsCount || 36,
      hoverByCard: {},
      hiddenByCard: {}
    };

    function renderOverview() {
      if (!overviewEl || !cnMacro) return;
      var items = buildOverviewItems(cnMacro);
      overviewEl.innerHTML = items.map(function (it) {
        var sc = it.scale;
        var isActive = it.id === state.activeId;
        var sparkColor = it.tone === 'warm' ? '#D93025' : (it.tone === 'cool' ? '#188038' : '#0071E3');
        var sparkHtml = buildMiniSparklineSvg(it.sparkValues, sparkColor, it.id);
        return (
          '<button type="button" class="mk-cn-ov-item' + (isActive ? ' is-active' : '') + '" data-cn-select="' + escapeHtml(it.id) + '" aria-pressed="' + isActive + '">' +
            '<div class="mk-cn-ov-item__top">' +
              '<span class="mk-cn-ov-item__brand">' +
                '<span class="mk-cn-ov-icon material-symbols-rounded" aria-hidden="true">' + escapeHtml(it.icon) + '</span>' +
                '<span class="mk-cn-ov-item__title">' + escapeHtml(it.title) + '</span>' +
              '</span>' +
              '<span class="mk-cn-ov-item__tag is-' + escapeHtml(it.tone) + '">' + escapeHtml(it.status) + '</span>' +
            '</div>' +
            '<div class="mk-cn-ov-item__metric">' + escapeHtml(it.metricLabel) + '</div>' +
            '<div class="mk-cn-ov-item__val">' + escapeHtml(it.valueText) + '</div>' +
            '<div class="mk-cn-ov-item__sub">' + escapeHtml(it.deltaText) + '</div>' +
            sparkHtml +
            (sc
              ? '<div class="mk-cn-meter" title="' + escapeHtml('近 5 年最低 ' + fmtSigned(sc.min, 1, '%') + '，最高 ' + fmtSigned(sc.max, 1, '%')) + '">' +
                  '<div class="mk-cn-meter__bar">' +
                    '<span class="mk-cn-meter__fill" style="width:' + sc.posPct.toFixed(1) + '%"></span>' +
                    '<i style="left:' + sc.posPct.toFixed(1) + '%"></i>' +
                  '</div>' +
                  '<div class="mk-cn-meter__bounds">' +
                    '<span>' + escapeHtml(fmtSigned(sc.min, 1, '%')) + '</span>' +
                    '<em>5年区间</em>' +
                    '<span>' + escapeHtml(fmtSigned(sc.max, 1, '%')) + '</span>' +
                  '</div>' +
                '</div>'
              : '') +
          '</button>'
        );
      }).join('');

      overviewEl.querySelectorAll('[data-cn-select]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var nextId = btn.getAttribute('data-cn-select');
          if (!nextId || nextId === state.activeId) return;
          state.activeId = nextId;
          render();
        });
      });
    }

    function renderCards() {
      if (!gridEl || !cnMacro || !Array.isArray(cnMacro.months) || cnMacro.months.length < 2) return;
      var count = Math.min(cnMacro.months.length, state.monthsCount || 36);
      var sliceStart = Math.max(0, cnMacro.months.length - count);
      var months = cnMacro.months.slice(sliceStart);
      var configs = buildCardConfigs(cnMacro, sliceStart);
      var cfg = configs.find(function (c) { return c.id === state.activeId; }) || configs[0];
      if (!cfg) return;

      var desc = describeMacroCard(cfg.id, cnMacro.latest);
      var hiddenMap = state.hiddenByCard[cfg.id] || {};
      var hoverIdx = Number.isInteger(state.hoverByCard[cfg.id]) && state.hoverByCard[cfg.id] < months.length
        ? state.hoverByCard[cfg.id]
        : months.length - 1;
      var sc = cfg.scale;

      var kpisHtml = cfg.kpis.map(function (k) {
        var cls = k.tone === 'up' ? ' class="is-up"' : (k.tone === 'down' ? ' class="is-down"' : '');
        var style = k.color ? ' style="color:' + escapeHtml(k.color) + '"' : '';
        return (
          '<div>' +
            '<span>' + escapeHtml(k.label) + '</span>' +
            '<strong' + cls + style + '>' + escapeHtml(k.value) + '</strong>' +
            '<em>' + escapeHtml(k.delta || '') + '</em>' +
          '</div>'
        );
      }).join('');

      var legendHtml = cfg.series.map(function (s) {
        var off = !!hiddenMap[s.key];
        var swatchStyle = s.type === 'bar'
          ? 'background:' + escapeHtml(s.color || '#64748B') + ';opacity:0.45'
          : 'background:' + escapeHtml(s.color || '#0071E3');
        return (
          '<button type="button" class="mk-cn-legend__btn' + (off ? ' is-off' : '') + '" data-cn-toggle="' + escapeHtml(cfg.id + ':' + s.key) + '" aria-pressed="' + (!off) + '">' +
            '<i style="' + swatchStyle + '"></i>' +
            '<span>' + escapeHtml(s.label) + '</span>' +
          '</button>'
        );
      }).join('');

      var readoutParts = ['<strong>' + escapeHtml(months[hoverIdx]) + '</strong>'];
      cfg.series.forEach(function (s) {
        if (hiddenMap[s.key]) return;
        var val = s.values[hoverIdx];
        var formatted = s.fmt ? s.fmt(val, hoverIdx) : fmtNum(val, 1);
        readoutParts.push(escapeHtml(s.label.replace(/\(.*?\)/g, '')) + ' <b>' + escapeHtml(formatted) + '</b>');
      });

      var svgHtml = buildMacroChartSvg(months, cfg.series, Object.assign({}, cfg.chartOpts, {
        id: cfg.id,
        hiddenKeys: hiddenMap,
        hoverIdx: Number.isInteger(state.hoverByCard[cfg.id]) ? state.hoverByCard[cfg.id] : null
      }));

      var scaleHtml = sc
        ? '<div class="mk-cn-scale">' +
            '<div class="mk-cn-scale__head">' +
              '<span>' + escapeHtml(cfg.scaleLabel) + '</span>' +
              '<strong>5年最低 ' + escapeHtml(fmtSigned(sc.min, 1, '%')) + ' · 当前 ' + escapeHtml(fmtSigned(sc.current, 1, '%')) + ' · 5年最高 ' + escapeHtml(fmtSigned(sc.max, 1, '%')) + '</strong>' +
            '</div>' +
            '<div class="mk-cn-meter__bar">' +
              '<span class="mk-cn-meter__fill" style="width:' + sc.posPct.toFixed(1) + '%"></span>' +
              '<i style="left:' + sc.posPct.toFixed(1) + '%"></i>' +
            '</div>' +
          '</div>'
        : '';

      gridEl.innerHTML =
        '<article class="mk-cn-card mk-cn-focus" data-cn-card="' + escapeHtml(cfg.id) + '">' +
          '<div class="mk-cn-card__head">' +
            '<div class="mk-cn-card__title-wrap">' +
              '<span class="mk-cn-card__icon material-symbols-rounded" aria-hidden="true">' + escapeHtml(cfg.icon) + '</span>' +
              '<div class="mk-cn-card__titles">' +
                '<h3>' + escapeHtml(cfg.title) + '</h3>' +
                '<div class="mk-cn-card__meta">' +
                  '<span class="mk-cn-pro-tag">' + escapeHtml(cfg.proName) + '</span>' +
                  '<span class="mk-cn-asof">截至 ' + escapeHtml(cfg.asOf || '—') + '</span>' +
                '</div>' +
              '</div>' +
            '</div>' +
            '<span class="mk-cn-dir-badge">' + escapeHtml(cfg.direction) + '</span>' +
          '</div>' +
          '<div class="mk-cn-focus__body">' +
            '<div class="mk-cn-focus__chart">' +
              '<div class="mk-cn-toolbar">' +
                '<div class="mk-cn-legend" role="group" aria-label="图例开关">' + legendHtml + '</div>' +
                '<div class="mk-cn-readout">' + readoutParts.join(' · ') + '</div>' +
              '</div>' +
              svgHtml +
            '</div>' +
            '<div class="mk-cn-focus__info">' +
              '<p class="mk-cn-concept">' + escapeHtml(cfg.concept) + '</p>' +
              '<div class="mk-cn-kpis">' + kpisHtml + '</div>' +
              scaleHtml +
              '<p class="mk-cn-plain">' + escapeHtml(desc.plain) + '</p>' +
              '<div class="mk-cn-takeaway">' +
                '<span class="material-symbols-rounded" aria-hidden="true">tips_and_updates</span>' +
                '<p><strong>对生活与投资意味着什么：</strong>' + escapeHtml(cfg.takeaway) + '</p>' +
              '</div>' +
            '</div>' +
          '</div>' +
        '</article>';

      gridEl.querySelectorAll('[data-cn-toggle]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var parts = btn.getAttribute('data-cn-toggle').split(':');
          var cardId = parts[0];
          var seriesKey = parts[1];
          if (!state.hiddenByCard[cardId]) state.hiddenByCard[cardId] = {};
          state.hiddenByCard[cardId][seriesKey] = !state.hiddenByCard[cardId][seriesKey];
          renderCards();
        });
      });

      gridEl.querySelectorAll('[data-cn-hitbox]').forEach(function (hb) {
        var cardId = hb.getAttribute('data-cn-hitbox');
        hb.addEventListener('mousemove', function (ev) {
          var rect = hb.getBoundingClientRect();
          if (!rect.width) return;
          var ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
          var idx = Math.round(ratio * (months.length - 1));
          if (state.hoverByCard[cardId] !== idx) {
            state.hoverByCard[cardId] = idx;
            renderCards();
          }
        });
        hb.addEventListener('mouseleave', function () {
          if (state.hoverByCard[cardId] !== undefined && state.hoverByCard[cardId] !== null) {
            state.hoverByCard[cardId] = null;
            renderCards();
          }
        });
      });
    }

    function render() {
      renderOverview();
      renderCards();
    }

    return {
      render: render,
      setMonthsCount: function (m) {
        state.monthsCount = Number(m) || 36;
        state.hoverByCard = {};
        renderCards();
      }
    };
  }

  return {
    THEME_MAP: THEME_MAP,
    computeWindowStats: computeWindowStats,
    computeRangeScale: computeRangeScale,
    classifyLevelText: classifyLevelText,
    buildMiniSparklineSvg: buildMiniSparklineSvg,
    describeMacroCard: describeMacroCard,
    buildOverviewItems: buildOverviewItems,
    buildCardConfigs: buildCardConfigs,
    buildMacroChartSvg: buildMacroChartSvg,
    formatCnMacroBrief: formatCnMacroBrief,
    createController: createController
  };
});
