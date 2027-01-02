(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.JackTravelRadar = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeUrl(raw) {
    if (!raw) return '';
    var s = String(raw).trim();
    return /^https?:\/\/[^\s]+$/i.test(s) ? s : '';
  }

  function parseIsoDate(dateStr) {
    var m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  }

  function formatIsoDateUtc(dt) {
    var y = dt.getUTCFullYear();
    var m = String(dt.getUTCMonth() + 1).padStart(2, '0');
    var d = String(dt.getUTCDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }

  function addDays(dateStr, delta) {
    var dt = parseIsoDate(dateStr);
    if (!dt) return '';
    dt.setUTCDate(dt.getUTCDate() + delta);
    return formatIsoDateUtc(dt);
  }

  function diffDaysIso(fromStr, toStr) {
    var a = parseIsoDate(fromStr);
    var b = parseIsoDate(toStr);
    if (!a || !b) return null;
    return Math.round((b.getTime() - a.getTime()) / 86400000);
  }

  function formatShortMD(dateStr) {
    var m = String(dateStr || '').match(/^\d{4}-(\d{2})-(\d{2})$/);
    return m ? Number(m[1]) + '.' + Number(m[2]) : String(dateStr || '');
  }

  function formatSignedPct(val, digits) {
    var n = Number(val);
    if (!Number.isFinite(n)) return '—';
    var d = digits == null ? 2 : digits;
    return (n > 0 ? '+' : '') + n.toFixed(d) + '%';
  }

  function getTodayShanghaiStr(now) {
    var dt = now instanceof Date ? now : new Date();
    try {
      var parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).formatToParts(dt);
      var map = {};
      parts.forEach(function (p) { map[p.type] = p.value; });
      return map.year + '-' + map.month + '-' + map.day;
    } catch (e) {
      return formatIsoDateUtc(dt);
    }
  }

  function findNextHoliday(holidays, todayStr) {
    var list = Array.isArray(holidays) ? holidays : [];
    var ref = todayStr || getTodayShanghaiStr(new Date());
    for (var i = 0; i < list.length; i += 1) {
      var h = list[i];
      if (!h || !h.official_start) continue;
      if (ref <= (h.official_end || h.official_start)) {
        var daysUntil = diffDaysIso(ref, h.official_start);
        var ongoing = daysUntil !== null && daysUntil <= 0;
        var bestStrategy = (h.strategies || [])[0] || null;
        return {
          holiday: h,
          daysUntil: ongoing ? 0 : daysUntil,
          ongoing: ongoing,
          bestStrategy: bestStrategy
        };
      }
    }
    var last = list[list.length - 1] || null;
    return last ? { holiday: last, daysUntil: 0, ongoing: false, passedAll: true, bestStrategy: (last.strategies || [])[0] || null } : null;
  }

  /**
   * 在给定年假预算内，使用动态规划（0-1 分组背包）选出最优拼假组合
   * mode: 'max_days' (总连休最大化) | 'anti_makeup' (优先消灭补班日，再最大化连休)
   */
  function optimizeAnnualLeave(holidays, budgetDays, mode) {
    var budget = Math.max(0, Math.min(30, Math.floor(Number(budgetDays) || 0)));
    var list = Array.isArray(holidays) ? holidays : [];
    var preferAntiMakeup = mode === 'anti_makeup';

    // dp[b] = { score, totalDays, leaveUsed, makeupEliminated, picks: { [holidayId]: strategyId } }
    var dp = new Array(budget + 1);
    for (var b = 0; b <= budget; b += 1) {
      dp[b] = { score: 0, totalDays: 0, leaveUsed: 0, makeupEliminated: 0, picks: {} };
    }

    list.forEach(function (h) {
      var baseDays = Number(h.official_days) || 0;
      var options = [{ id: '__base__', leave_days: 0, total_days: baseDays, eliminates_makeup: false }];
      (h.strategies || []).forEach(function (st) {
        if (st && Number(st.leave_days) > 0) {
          options.push(st);
        }
      });

      var next = new Array(budget + 1);
      for (var cap = 0; cap <= budget; cap += 1) {
        var best = null;
        for (var oi = 0; oi < options.length; oi += 1) {
          var opt = options[oi];
          var cost = Number(opt.leave_days) || 0;
          if (cost > cap) continue;
          var prev = dp[cap - cost];
          var gainDays = Number(opt.total_days) || baseDays;
          var elim = opt.eliminates_makeup ? 1 : 0;
          var candScore = prev.score + gainDays * 10 + (preferAntiMakeup ? elim * 45 : elim * 6) - cost * 0.1;
          if (!best || candScore > best.score) {
            var picks = Object.assign({}, prev.picks);
            if (opt.id !== '__base__') picks[h.id] = opt.id;
            best = {
              score: candScore,
              totalDays: prev.totalDays + gainDays,
              leaveUsed: prev.leaveUsed + cost,
              makeupEliminated: prev.makeupEliminated + elim,
              picks: picks
            };
          }
        }
        next[cap] = best;
      }
      dp = next;
    });

    var winner = dp[budget];
    var officialTotal = list.reduce(function (sum, h) { return sum + (Number(h.official_days) || 0); }, 0);
    return {
      budget: budget,
      mode: preferAntiMakeup ? 'anti_makeup' : 'max_days',
      leaveUsed: winner.leaveUsed,
      totalDays: winner.totalDays,
      officialTotal: officialTotal,
      extraDays: winner.totalDays - officialTotal,
      makeupEliminated: winner.makeupEliminated,
      picks: winner.picks
    };
  }

  function buildHolidayStripDays(holiday, strategy) {
    var officialStart = holiday.official_start;
    var officialEnd = holiday.official_end;
    var makeups = new Set(holiday.makeup_workdays || []);
    var leaveSet = new Set((strategy && strategy.leave_dates) || []);

    var start = officialStart;
    var end = officialEnd;
    if (strategy && strategy.range_start && strategy.range_start < start) start = strategy.range_start;
    if (strategy && strategy.range_end && strategy.range_end > end) end = strategy.range_end;
    (holiday.makeup_workdays || []).forEach(function (d) {
      if (diffDaysIso(d, start) >= 0 && diffDaysIso(d, start) <= 6) start = d;
      if (diffDaysIso(end, d) >= 0 && diffDaysIso(end, d) <= 6) end = d;
    });

    var span = diffDaysIso(start, end);
    if (span === null || span < 0) return [];
    var clampedSpan = Math.min(span, 18);
    var weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    var cells = [];
    for (var i = 0; i <= clampedSpan; i += 1) {
      var iso = addDays(start, i);
      var dt = parseIsoDate(iso);
      var dow = dt ? dt.getUTCDay() : 0;
      var type = 'work';
      if (iso >= officialStart && iso <= officialEnd) {
        type = 'official';
      } else if (leaveSet.has(iso)) {
        type = 'leave';
      } else if (makeups.has(iso)) {
        type = 'makeup';
      } else if (dow === 0 || dow === 6) {
        type = 'weekend';
      }
      cells.push({
        date: iso,
        dayNum: Number(iso.slice(8, 10)),
        weekday: weekdays[dow],
        type: type
      });
    }
    return cells;
  }

  function escapeIcsText(str) {
    return String(str || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }

  function toIcsDate(dateStr) {
    return String(dateStr || '').replace(/-/g, '');
  }

  function buildIcsCalendar(events) {
    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Jack Lab//2027 Travel & Holiday Radar//ZH',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:Jack Lab 2027 拼假日历'
    ];
    (events || []).forEach(function (ev, idx) {
      if (!ev || !ev.start || !ev.summary) return;
      var endExclusive = addDays(ev.end || ev.start, 1);
      lines.push('BEGIN:VEVENT');
      lines.push('UID:' + escapeIcsText(ev.uid || ('jacklab-2027-' + idx + '@sohod.cn')));
      lines.push('DTSTAMP:20270101T000000Z');
      lines.push('DTSTART;VALUE=DATE:' + toIcsDate(ev.start));
      lines.push('DTEND;VALUE=DATE:' + toIcsDate(endExclusive));
      lines.push('SUMMARY:' + escapeIcsText(ev.summary));
      if (ev.description) {
        lines.push('DESCRIPTION:' + escapeIcsText(ev.description));
      }
      lines.push('END:VEVENT');
    });
    lines.push('END:VCALENDAR');
    return lines.join('\r\n') + '\r\n';
  }

  function buildEventsFromPicks(holidays, picks) {
    var events = [];
    (holidays || []).forEach(function (h) {
      events.push({
        uid: 'holiday-' + h.id + '@sohod.cn',
        start: h.official_start,
        end: h.official_end,
        summary: '🎉 ' + h.name + '法定假期（' + h.official_days + '天）',
        description: h.note || '2027 国务院官方放假安排 · Jack Lab'
      });
      var pickedId = picks && picks[h.id];
      var st = (h.strategies || []).find(function (s) { return s.id === pickedId; });
      if (st && Array.isArray(st.leave_dates) && st.leave_dates.length > 0) {
        st.leave_dates.forEach(function (ld, i) {
          events.push({
            uid: 'leave-' + st.id + '-' + i + '@sohod.cn',
            start: ld,
            end: ld,
            summary: '✈️ 建议请年假（' + h.name + ' · ' + st.label + '）',
            description: st.summary || ''
          });
        });
      }
    });
    return events;
  }

  function computeSavingsFeeling(fxItem, funItem, budgetCny) {
    var budget = Number(budgetCny) > 0 ? Number(budgetCny) : 10000;
    if (!fxItem || !Number.isFinite(Number(fxItem.rate_cny)) || !Number.isFinite(Number(fxItem.max_180d_rate_cny))) {
      return { savedCny: 0, itemCount: 0, text: '暂无 180 天高点对比' };
    }
    var cur = Number(fxItem.rate_cny);
    var high = Number(fxItem.max_180d_rate_cny);
    if (cur <= 0 || high <= 0) {
      return { savedCny: 0, itemCount: 0, text: '暂无 180 天高点对比' };
    }
    // 同样买 high 时能买到的外币，在当前汇率少花多少人民币；或花同样 budget 多换回等值人民币
    var savedCny = Math.max(0, Math.round(budget * ((high - cur) / cur)));
    var unitPrice = funItem && Number(funItem.unit_cny) > 0 ? Number(funItem.unit_cny) : 0;
    var itemCount = unitPrice > 0 ? Math.floor(savedCny / unitPrice) : 0;
    var text = savedCny >= 30
      ? ('换 ¥' + budget.toLocaleString('en-US') + ' 比半年高点省约 ¥' + savedCny + (itemCount >= 1 && funItem && funItem.name ? '（约 ' + itemCount + ' ' + funItem.name + '）' : ''))
      : '当前接近近半年汇率高点，建议分批按需兑换';
    return { savedCny: savedCny, itemCount: itemCount, text: text };
  }

  function filterAndSortDestinations(destinations, fxMap, filter, sortBy) {
    var list = (Array.isArray(destinations) ? destinations : []).map(function (d) {
      return { dest: d, fx: (fxMap && fxMap[d.code]) || null };
    });

    var filtered = list.filter(function (row) {
      if (filter === 'low') {
        return row.fx && (row.fx.signal_level === 'low' || Number(row.fx.percentile) <= 30);
      }
      if (filter === 'visa_free') {
        return row.dest.visa_status === 'visa_free' || row.dest.visa_status === 'partial_free';
      }
      if (filter === 'short_haul') {
        return Number(row.dest.flight_hours) <= 4.5;
      }
      return true;
    });

    function numOrNull(v) {
      var n = Number(v);
      return v == null || v === '' || !Number.isFinite(n) ? null : n;
    }

    return filtered.sort(function (a, b) {
      var va, vb;
      if (sortBy === 'flight') {
        va = numOrNull(a.dest.flight_hours);
        vb = numOrNull(b.dest.flight_hours);
      } else if (sortBy === 'budget') {
        va = numOrNull(a.dest.daily_budget_cny && a.dest.daily_budget_cny.comfort);
        vb = numOrNull(b.dest.daily_budget_cny && b.dest.daily_budget_cny.comfort);
      } else {
        va = numOrNull(a.fx && a.fx.percentile);
        vb = numOrNull(b.fx && b.fx.percentile);
      }
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      return va - vb;
    });
  }

  function buildFxSparklineSvg(history, signalLevel) {
    var pts = (Array.isArray(history) ? history : [])
      .map(function (item) { return Array.isArray(item) ? Number(item[1]) : Number(item); })
      .filter(function (n) { return Number.isFinite(n) && n > 0; });

    var cls = 'tr-spark' + (signalLevel === 'low' ? ' is-low' : signalLevel === 'high' ? ' is-high' : '');
    if (pts.length < 2) {
      return '<svg class="' + cls + '" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true"><line x1="2" y1="17" x2="118" y2="17" /></svg>';
    }

    var min = Math.min.apply(null, pts);
    var max = Math.max.apply(null, pts);
    var span = max - min;
    var w = 120;
    var h = 34;
    var padX = 3;
    var padY = 4;

    var coords = pts.map(function (val, idx) {
      var x = padX + ((w - padX * 2) * idx) / (pts.length - 1);
      var y = span > 1e-9
        ? h - padY - ((val - min) / span) * (h - padY * 2)
        : h / 2;
      return [Math.round(x * 10) / 10, Math.round(y * 10) / 10];
    });
    var last = coords[coords.length - 1];
    var poly = coords.map(function (c) { return c[0] + ',' + c[1]; }).join(' ');
    return '<svg class="' + cls + '" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true">' +
      '<polyline fill="none" points="' + poly + '" />' +
      '<circle cx="' + last[0] + '" cy="' + last[1] + '" r="2.6" />' +
      '</svg>';
  }

  function estimateTripBudget(days, dest, fxItem, tier, people) {
    var d = Math.max(1, Number(days) || 1);
    var p = Math.max(1, Math.min(20, Math.floor(Number(people) || 1)));
    var tiers = (dest && dest.daily_budget_cny) || {};
    var daily = Number(tiers[tier]) || Number(tiers.comfort) || 1000;
    var totalCny = Math.round(d * p * daily);
    var rate = fxItem && Number(fxItem.rate_cny) > 0 ? Number(fxItem.rate_cny) : null;
    var localAmount = rate ? Math.round(totalCny / rate) : null;
    return {
      days: d,
      people: p,
      dailyCny: daily,
      totalCny: totalCny,
      localAmount: localAmount,
      currencyCode: dest ? dest.code : '',
      symbol: fxItem ? fxItem.symbol : ''
    };
  }

  function triggerDownload(filename, content, mime) {
    var blob = new Blob([content], { type: mime || 'text/calendar;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function initTravelRadar() {
    var rootEl = document.querySelector('[data-travel-radar]');
    var dataEl = document.getElementById('travel-radar-data');
    if (!rootEl || !dataEl) return;

    var payload;
    try {
      payload = JSON.parse(dataEl.textContent || '{}');
    } catch (e) {
      return;
    }

    var holidays = Array.isArray(payload.holidays) ? payload.holidays : [];
    var destinations = Array.isArray(payload.destinations) ? payload.destinations : [];
    var fxMap = (payload.fx && payload.fx.currencies) || {};

    var state = {
      leaveBudget: 5,
      mode: 'max_days',
      customPicks: null,
      filter: 'all',
      sortBy: 'percentile'
    };

    var nextBox = rootEl.querySelector('[data-tr-next-holiday]');
    var dealsBox = rootEl.querySelector('[data-tr-top-deals] .tr-deals-list');
    var leaveSlider = rootEl.querySelector('[data-tr-leave-slider]');
    var leaveValEl = rootEl.querySelector('[data-tr-leave-val]');
    var planSummaryEl = rootEl.querySelector('[data-tr-plan-summary]');
    var holidaysGrid = rootEl.querySelector('[data-tr-holidays-grid]');
    var fxGrid = rootEl.querySelector('[data-tr-fx-grid]');
    var exportPlanBtn = rootEl.querySelector('[data-tr-export-plan]');
    var modeBtns = Array.from(rootEl.querySelectorAll('[data-tr-mode]'));
    var filterBtns = Array.from(rootEl.querySelectorAll('[data-tr-filter]'));
    var sortSelect = rootEl.querySelector('[data-tr-sort]');

    var estHolidaySel = rootEl.querySelector('[data-tr-est-holiday]');
    var estDestSel = rootEl.querySelector('[data-tr-est-dest]');
    var estTierSel = rootEl.querySelector('[data-tr-est-tier]');
    var estPeopleInput = rootEl.querySelector('[data-tr-est-people]');
    var estResultEl = rootEl.querySelector('[data-tr-est-result]');

    function getActivePicks() {
      if (state.customPicks) return state.customPicks;
      return optimizeAnnualLeave(holidays, state.leaveBudget, state.mode).picks;
    }

    function renderHero() {
      var next = findNextHoliday(holidays, getTodayShanghaiStr(new Date()));
      if (nextBox && next) {
        var h = next.holiday;
        var st = next.bestStrategy;
        var headline = next.ongoing
          ? (h.name + '正在休假中（' + h.official_days + '天）')
          : next.passedAll
            ? ('2027 法定假期已全部收官')
            : ('距离 ' + h.name + ' 还有 ' + next.daysUntil + ' 天');
        var sub = st && st.leave_days > 0
          ? ('推荐：' + st.label + '（' + formatShortMD(st.range_start) + '–' + formatShortMD(st.range_end) + '）')
          : (formatShortMD(h.official_start) + '–' + formatShortMD(h.official_end) + ' · ' + (h.note || ''));
        nextBox.innerHTML =
          '<div class="tr-hero-card__label">下一个法定假期</div>' +
          '<h2>' + escapeHtml(headline) + '</h2>' +
          '<p>' + escapeHtml(sub) + '</p>';
      }

      if (dealsBox) {
        var top3 = filterAndSortDestinations(destinations, fxMap, 'all', 'percentile').slice(0, 3);
        dealsBox.innerHTML = top3.map(function (row) {
          var d = row.dest;
          var fx = row.fx || {};
          var pct = Number.isFinite(Number(fx.percentile)) ? ('半年 ' + fx.percentile + '% 分位') : '—';
          return '<a class="tr-deal-chip" href="#tr-dest-' + escapeHtml(d.code) + '">' +
            '<span class="tr-deal-chip__flag">' + escapeHtml(d.flag) + '</span>' +
            '<span class="tr-deal-chip__name">' + escapeHtml(d.country) + '</span>' +
            '<span class="tr-deal-chip__rate">' + escapeHtml(fx.unit_label || d.code) + ' = ¥' + escapeHtml(fx.display_rate != null ? Number(fx.display_rate).toFixed(2) : '—') + '</span>' +
            '<span class="tr-deal-chip__badge is-' + escapeHtml(fx.signal_level || 'mid') + '">' + escapeHtml(pct) + '</span>' +
          '</a>';
        }).join('');
      }
    }

    function renderHolidays() {
      var plan = optimizeAnnualLeave(holidays, state.leaveBudget, state.mode);
      var picks = state.customPicks || plan.picks;

      var usedLeave = 0;
      var totalRest = 0;
      var elimCount = 0;
      holidays.forEach(function (h) {
        var st = (h.strategies || []).find(function (s) { return s.id === picks[h.id]; });
        if (st && st.leave_days > 0) {
          usedLeave += Number(st.leave_days) || 0;
          totalRest += Number(st.total_days) || Number(h.official_days) || 0;
          if (st.eliminates_makeup) elimCount += 1;
        } else {
          totalRest += Number(h.official_days) || 0;
        }
      });

      if (leaveValEl) leaveValEl.textContent = String(state.leaveBudget);
      if (planSummaryEl) {
        planSummaryEl.innerHTML =
          '投入 <strong>' + usedLeave + '</strong> 天年假 → 全年连休 <strong>' + totalRest + '</strong> 天' +
          (elimCount > 0 ? ' · 已消灭 <strong>' + elimCount + '</strong> 处补班' : '');
      }

      if (!holidaysGrid) return;
      holidaysGrid.innerHTML = holidays.map(function (h) {
        var activeId = picks[h.id] || '__base__';
        var activeStrategy = (h.strategies || []).find(function (s) { return s.id === activeId; }) || null;
        var daysStrip = buildHolidayStripDays(h, activeStrategy);
        var displayDays = activeStrategy ? activeStrategy.total_days : h.official_days;
        var ratio = activeStrategy && activeStrategy.leave_days > 0
          ? (activeStrategy.total_days / activeStrategy.leave_days).toFixed(1) + '×'
          : '原生';

        var stripHtml = daysStrip.map(function (cell) {
          return '<div class="tr-day tr-day--' + cell.type + '" title="' + escapeHtml(cell.date) + '">' +
            '<span>' + escapeHtml(cell.weekday) + '</span>' +
            '<strong>' + cell.dayNum + '</strong>' +
          '</div>';
        }).join('');

        var optionsHtml = '<button type="button" class="tr-strat-pill' + (activeId === '__base__' ? ' is-selected' : '') + '" data-tr-pick="' + escapeHtml(h.id) + '" data-tr-strat="__base__">不请假 · ' + h.official_days + '天</button>' +
          (h.strategies || []).filter(function (s) { return s.leave_days > 0; }).map(function (s) {
            return '<button type="button" class="tr-strat-pill' + (activeId === s.id ? ' is-selected' : '') + '" data-tr-pick="' + escapeHtml(h.id) + '" data-tr-strat="' + escapeHtml(s.id) + '">' +
              escapeHtml(s.label.split(' · ')[0]) +
            '</button>';
          }).join('');

        var activeNote = activeStrategy ? activeStrategy.summary : h.note;
        var fitText = activeStrategy ? activeStrategy.fit_radius : '周边 / 短途休闲';

        return '<article class="tr-holiday-card' + (activeStrategy ? ' is-boosted' : '') + '">' +
          '<div class="tr-holiday-card__top">' +
            '<div class="tr-holiday-card__title">' +
              '<span class="tr-holiday-card__icon material-symbols-rounded" aria-hidden="true">' + escapeHtml(h.icon || 'event') + '</span>' +
              '<div><h3>' + escapeHtml(h.name) + '</h3><time>' + escapeHtml(formatShortMD(h.official_start)) + ' – ' + escapeHtml(formatShortMD(h.official_end)) + '</time></div>' +
            '</div>' +
            '<span class="tr-ratio-badge' + (activeStrategy ? ' is-hot' : '') + '">休 ' + displayDays + ' 天 · ' + escapeHtml(ratio) + '</span>' +
          '</div>' +
          '<div class="tr-strip" role="list" aria-label="' + escapeHtml(h.name) + '日历条">' + stripHtml + '</div>' +
          '<div class="tr-strat-row">' + optionsHtml + '</div>' +
          '<p class="tr-holiday-card__note">' + escapeHtml(activeNote) + '</p>' +
          '<div class="tr-holiday-card__foot">' +
            '<span class="tr-fit-tag">适合：' + escapeHtml(fitText) + '</span>' +
            '<button type="button" class="tr-mini-ics" data-tr-export-one="' + escapeHtml(h.id) + '">导出 .ics</button>' +
          '</div>' +
        '</article>';
      }).join('');
    }

    function renderFxGrid() {
      if (!fxGrid) return;
      var rows = filterAndSortDestinations(destinations, fxMap, state.filter, state.sortBy);
      if (!rows.length) {
        fxGrid.innerHTML = '<p class="tr-empty">当前筛选条件下暂无目的地，可切换「全部」查看全部 10 个热门目的地。</p>';
        return;
      }

      fxGrid.innerHTML = rows.map(function (row) {
        var d = row.dest;
        var fx = row.fx || {};
        var savings = computeSavingsFeeling(fx, d.fun_item, 10000);
        var spark = buildFxSparklineSvg(fx.history, fx.signal_level);
        var chg30 = Number(fx.change_30d_pct);
        var chgCls = Number.isFinite(chg30) ? (chg30 <= 0 ? 'is-good' : 'is-warn') : '';
        var visaCls = d.visa_status === 'visa_free' ? 'is-free' : (d.visa_status === 'partial_free' ? 'is-partial' : '');

        return '<article class="tr-fx-card" id="tr-dest-' + escapeHtml(d.code) + '">' +
          '<div class="tr-fx-card__top">' +
            '<div class="tr-fx-card__place">' +
              '<span class="tr-fx-card__flag">' + escapeHtml(d.flag) + '</span>' +
              '<div><h3>' + escapeHtml(d.country) + ' <em>' + escapeHtml(d.code) + '</em></h3><p>' + escapeHtml(d.cities) + '</p></div>' +
            '</div>' +
            '<span class="tr-visa-badge ' + visaCls + '">' + escapeHtml(d.visa_label) + '</span>' +
          '</div>' +
          '<div class="tr-fx-card__rate-row">' +
            '<div>' +
              '<div class="tr-fx-card__unit">' + escapeHtml(fx.unit_label || d.code) + ' 兑人民币</div>' +
              '<div class="tr-fx-card__num">¥' + escapeHtml(fx.display_rate != null ? Number(fx.display_rate).toFixed(4) : '—') + '</div>' +
            '</div>' +
            '<div class="tr-fx-card__spark">' + spark + '</div>' +
          '</div>' +
          '<div class="tr-fx-card__metrics">' +
            '<span class="tr-signal-pill is-' + escapeHtml(fx.signal_level || 'mid') + '">' + escapeHtml(fx.signal_label || '区间中性') + '（' + (fx.percentile != null ? fx.percentile + '%' : '—') + '）</span>' +
            '<span class="tr-delta ' + chgCls + '">近30天 ' + escapeHtml(formatSignedPct(fx.change_30d_pct, 2)) + '</span>' +
          '</div>' +
          '<p class="tr-fx-card__feeling">' + escapeHtml(savings.text) + '</p>' +
          '<div class="tr-fx-card__foot">' +
            '<span>直飞约 ' + escapeHtml(d.flight_hours) + 'h</span>' +
            '<span>舒适日均 ¥' + escapeHtml(d.daily_budget_cny && d.daily_budget_cny.comfort) + '/人</span>' +
          '</div>' +
        '</article>';
      }).join('');
    }

    function populateEstimator() {
      if (estHolidaySel) {
        estHolidaySel.innerHTML = holidays.map(function (h) {
          var st = (h.strategies || [])[0];
          var d = st && st.total_days ? st.total_days : h.official_days;
          return '<option value="' + escapeHtml(h.id) + '">' + escapeHtml(h.name) + '（约 ' + d + ' 天）</option>';
        }).join('');
        if (holidays.length > 1) estHolidaySel.value = holidays[1].id;
      }
      if (estDestSel) {
        estDestSel.innerHTML = destinations.map(function (d) {
          return '<option value="' + escapeHtml(d.code) + '">' + escapeHtml(d.flag + ' ' + d.country + ' (' + d.code + ')') + '</option>';
        }).join('');
      }
    }

    function renderEstimator() {
      if (!estResultEl || !estHolidaySel || !estDestSel) return;
      var h = holidays.find(function (x) { return x.id === estHolidaySel.value; }) || holidays[0];
      var d = destinations.find(function (x) { return x.code === estDestSel.value; }) || destinations[0];
      if (!h || !d) return;
      var picks = getActivePicks();
      var st = (h.strategies || []).find(function (s) { return s.id === picks[h.id]; }) || (h.strategies || [])[0];
      var days = st && st.total_days ? st.total_days : h.official_days;
      var fx = fxMap[d.code] || null;
      var tier = estTierSel ? estTierSel.value : 'comfort';
      var people = estPeopleInput ? Number(estPeopleInput.value) : 2;
      var res = estimateTripBudget(days, d, fx, tier, people);
      var localText = res.localAmount != null
        ? (res.symbol + res.localAmount.toLocaleString('en-US') + ' ' + res.currencyCode)
        : '—';
      estResultEl.innerHTML =
        '<div class="tr-est-stat"><span>预估总预算（' + res.days + '天 · ' + res.people + '人）</span><strong>¥' + res.totalCny.toLocaleString('en-US') + '</strong></div>' +
        '<div class="tr-est-stat"><span>约合当地货币（按最新汇价）</span><strong>' + escapeHtml(localText) + '</strong></div>' +
        '<div class="tr-est-stat"><span>人均日预算 / 汇率水位</span><strong>¥' + res.dailyCny + '/天 · ' + escapeHtml(fx ? fx.signal_label : '—') + '</strong></div>';
    }

    // Event bindings
    if (leaveSlider) {
      leaveSlider.addEventListener('input', function () {
        state.leaveBudget = Number(leaveSlider.value) || 0;
        state.customPicks = null;
        renderHolidays();
        renderEstimator();
      });
    }

    modeBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.mode = btn.getAttribute('data-tr-mode') || 'max_days';
        state.customPicks = null;
        modeBtns.forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        renderHolidays();
        renderEstimator();
      });
    });

    if (holidaysGrid) {
      holidaysGrid.addEventListener('click', function (ev) {
        var pickBtn = ev.target.closest('[data-tr-pick]');
        if (pickBtn) {
          var hid = pickBtn.getAttribute('data-tr-pick');
          var sid = pickBtn.getAttribute('data-tr-strat');
          var nextPicks = Object.assign({}, getActivePicks());
          if (sid === '__base__') delete nextPicks[hid];
          else nextPicks[hid] = sid;
          state.customPicks = nextPicks;
          renderHolidays();
          renderEstimator();
          return;
        }
        var icsBtn = ev.target.closest('[data-tr-export-one]');
        if (icsBtn) {
          var targetId = icsBtn.getAttribute('data-tr-export-one');
          var targetH = holidays.find(function (x) { return x.id === targetId; });
          if (targetH) {
            var events = buildEventsFromPicks([targetH], getActivePicks());
            triggerDownload('jacklab-2027-' + targetH.id + '.ics', buildIcsCalendar(events));
          }
        }
      });
    }

    if (exportPlanBtn) {
      exportPlanBtn.addEventListener('click', function () {
        var events = buildEventsFromPicks(holidays, getActivePicks());
        triggerDownload('jacklab-2027-holidays.ics', buildIcsCalendar(events));
      });
    }

    filterBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.filter = btn.getAttribute('data-tr-filter') || 'all';
        filterBtns.forEach(function (b) { b.classList.toggle('is-active', b === btn); });
        renderFxGrid();
      });
    });

    if (sortSelect) {
      sortSelect.addEventListener('change', function () {
        state.sortBy = sortSelect.value || 'percentile';
        renderFxGrid();
      });
    }

    [estHolidaySel, estDestSel, estTierSel, estPeopleInput].forEach(function (el) {
      if (el) el.addEventListener('change', renderEstimator);
      if (el && el.tagName === 'INPUT') el.addEventListener('input', renderEstimator);
    });

    populateEstimator();
    renderHero();
    renderHolidays();
    renderFxGrid();
    renderEstimator();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initTravelRadar);
    } else {
      initTravelRadar();
    }
  }

  return {
    escapeHtml: escapeHtml,
    safeUrl: safeUrl,
    findNextHoliday: findNextHoliday,
    optimizeAnnualLeave: optimizeAnnualLeave,
    buildHolidayStripDays: buildHolidayStripDays,
    buildIcsCalendar: buildIcsCalendar,
    buildEventsFromPicks: buildEventsFromPicks,
    computeSavingsFeeling: computeSavingsFeeling,
    filterAndSortDestinations: filterAndSortDestinations,
    buildFxSparklineSvg: buildFxSparklineSvg,
    estimateTripBudget: estimateTripBudget
  };
});
