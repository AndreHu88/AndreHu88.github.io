(function (root, factory) {
  var api = factory(typeof module !== 'undefined' && module.exports ? require('./spend-billion-data.js') : root.JackSpendBillionData);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.JackSpendBillionEngine = api;
}(typeof window !== 'undefined' ? window : null, function (data) {
  'use strict';

  function createSpendStore(items, initialBudget) {
    if (!Number.isSafeInteger(initialBudget) || initialBudget < 0) throw new TypeError('预算必须是非负安全整数。');
    var catalog = new Map();
    items.forEach(function (item) {
      if (!item.id || catalog.has(item.id) || !Number.isSafeInteger(item.price) || item.price <= 0) {
        throw new TypeError('商品需要唯一编号及正整数价格。');
      }
      catalog.set(item.id, Object.assign({}, item));
    });
    var quantities = new Map();
    var totalSpent = 0;

    function getQuantity(id) { return quantities.get(id) || 0; }
    function getQuantities() { return Object.fromEntries(quantities); }

    // 返回该商品可持有的总数量；调整数量时将已购金额先计回可用预算。
    function maxAffordable(id) {
      var item = catalog.get(id);
      return item ? getQuantity(id) + Math.floor((initialBudget - totalSpent) / item.price) : 0;
    }

    function setQuantity(id, quantity) {
      if (!catalog.has(id) || !Number.isFinite(quantity)) return getQuantity(id);
      var nextQuantity = Math.max(0, Math.min(Math.floor(quantity), maxAffordable(id)));
      totalSpent += (nextQuantity - getQuantity(id)) * catalog.get(id).price;
      if (nextQuantity) quantities.set(id, nextQuantity);
      else quantities.delete(id);
      return nextQuantity;
    }

    function buy(id, delta) {
      if (!Number.isFinite(delta) || !catalog.has(id)) return getQuantity(id);
      return setQuantity(id, getQuantity(id) + Math.trunc(delta));
    }

    function reset() { quantities.clear(); totalSpent = 0; }

    function hydrate(savedMap) {
      reset();
      if (!savedMap || typeof savedMap !== 'object' || Array.isArray(savedMap)) return;
      // 固定按目录顺序恢复，忽略原型链和未知字段，超预算存档也不会透支。
      catalog.forEach(function (item, id) {
        if (Object.prototype.hasOwnProperty.call(savedMap, id)) setQuantity(id, savedMap[id]);
      });
    }

    function setBudget(nextBudget) {
      if (!Number.isSafeInteger(nextBudget)) throw new TypeError('预算必须是安全整数。');
      var savedQuantities = getQuantities();
      initialBudget = Math.max(data.MIN_BUDGET, Math.min(data.MAX_BUDGET, nextBudget));
      hydrate(savedQuantities);
      return initialBudget;
    }

    function getSummary() {
      var byCategory = {};
      var receiptItems = [];
      var totalUnits = 0;
      catalog.forEach(function (item, id) {
        if (!Object.prototype.hasOwnProperty.call(byCategory, item.category)) byCategory[item.category] = 0;
        var quantity = getQuantity(id);
        if (!quantity) return;
        var subtotal = quantity * item.price;
        byCategory[item.category] += subtotal;
        totalUnits += quantity;
        receiptItems.push(Object.assign({}, item, { quantity: quantity, subtotal: subtotal }));
      });
      receiptItems.sort(function (left, right) { return right.subtotal - left.subtotal || left.id.localeCompare(right.id); });
      var remaining = initialBudget - totalSpent;
      var spentRatio = initialBudget ? totalSpent / initialBudget : 0;
      return {
        initialBudget: initialBudget, totalSpent: totalSpent, remaining: remaining,
        spentRatio: spentRatio, spentPercent: spentRatio * 100,
        totalUnits: totalUnits, distinctItems: receiptItems.length,
        workYearsEquivalent: remaining / (10000 * 12),
        byCategory: byCategory, receiptItems: receiptItems
      };
    }

    return {
      getQuantity: getQuantity, getQuantities: getQuantities, maxAffordable: maxAffordable,
      buy: buy, setQuantity: setQuantity, reset: reset, serialize: getQuantities,
      hydrate: hydrate, setBudget: setBudget, getSummary: getSummary
    };
  }

  function diagnosePersona(summary, personas) {
    var personaId = 'balanced';
    var charitySpent = summary.receiptItems.reduce(function (sum, item) { return sum + (item.charity ? item.subtotal : 0); }, 0);
    if (summary.remaining === 0 && summary.totalSpent > 0) personaId = 'zeroist';
    else if (summary.spentRatio < 0.01 || !summary.totalSpent) personaId = 'saver';
    else if (charitySpent / summary.totalSpent >= 0.4) personaId = 'philanthropist';
    else {
      var categoryPersonas = { daily: 'foodie', tech: 'geek', travel: 'traveler', service: 'boss', luxury: 'hedonist', property: 'landlord', wild: 'dreamer' };
      var dominant = Object.keys(categoryPersonas).sort(function (left, right) {
        return (summary.byCategory[right] || 0) - (summary.byCategory[left] || 0);
      })[0];
      if ((summary.byCategory[dominant] || 0) / summary.totalSpent >= 0.45) personaId = categoryPersonas[dominant];
    }
    return personas.find(function (persona) { return persona.id === personaId; });
  }

  function evaluateAchievements(summary, meta) {
    var purchases = summary.receiptItems;
    var purchasedIds = new Set(purchases.map(function (item) { return item.id; }));
    var propertyUnits = purchases.reduce(function (sum, item) { return sum + (item.category === 'property' ? item.quantity : 0); }, 0);
    var travelKinds = purchases.filter(function (item) { return item.category === 'travel'; }).length;
    var charitySpent = purchases.reduce(function (sum, item) { return sum + (item.charity ? item.subtotal : 0); }, 0);
    var jianbing = purchases.find(function (item) { return item.id === 'jianbing'; });
    var hasSea = ['yacht', 'island'].some(function (id) { return purchasedIds.has(id); });
    var hasSpace = ['rocket', 'satellite', 'suborbital'].some(function (id) { return purchasedIds.has(id); });
    var conditions = {
      'first-buy': summary.totalSpent > 0,
      'small-goal': summary.totalSpent >= 100000000 || (summary.initialBudget < 100000000 && summary.spentRatio >= 0.25),
      halfway: summary.totalSpent >= 500000000,
      'zero-out': summary.remaining === 0 && summary.totalSpent > 0,
      'jianbing-king': Boolean(jianbing && jianbing.quantity >= 100),
      'landlord-pro': propertyUnits >= 5,
      globetrotter: travelKinds >= 4,
      'sky-and-sea': hasSea && hasSpace,
      'kind-heart': charitySpent >= 100000000,
      'all-rounder': data.CATEGORIES.every(function (category) { return (summary.byCategory[category.id] || 0) > 0; }),
      collector: summary.distinctItems >= 15,
      'debt-free': purchasedIds.has('payoff-mortgage'),
      adrenaline: purchases.filter(function (item) { return item.extreme === true; }).length >= 2,
      'boss-mode': purchases.filter(function (item) { return item.category === 'service'; }).length >= 3,
      'impulse-buyer': Boolean(meta && meta.usedRandomSpree === true)
    };
    var unlocked = data.ACHIEVEMENTS.filter(function (badge) { return conditions[badge.id]; });
    var locked = data.ACHIEVEMENTS.filter(function (badge) { return !conditions[badge.id]; });
    return { unlocked: unlocked, locked: locked, unlockedCount: unlocked.length, totalCount: data.ACHIEVEMENTS.length };
  }

  function pickRandomSpree(items, remaining, rng) {
    if (!Number.isSafeInteger(remaining) || remaining <= 0) return [];
    rng = rng || Math.random;
    function randomIndex(length) { return Math.min(length - 1, Math.max(0, Math.floor(rng() * length))); }
    var candidates = items.filter(function (item) { return item.price > 0 && item.price <= remaining; });
    var targetCount = Math.min(candidates.length, 2 + randomIndex(3));
    var purchases = [];
    var budget = remaining;
    while (purchases.length < targetCount && candidates.length) {
      var choices = candidates.filter(function (item) { return item.price <= budget; });
      // 预算足够买两种时，第一笔留出另一种的价钱，避免抽中大件就立即结束。
      if (!purchases.length && targetCount > 1) {
        var withRoom = choices.filter(function (item) {
          return choices.some(function (other) { return other.id !== item.id && item.price + other.price <= budget; });
        });
        if (withRoom.length) choices = withRoom;
      }
      if (!choices.length) break;
      var item = choices[randomIndex(choices.length)];
      var slots = targetCount - purchases.length;
      var quantityLimit = Math.min(100, Math.max(1, Math.floor(budget / slots / item.price)));
      var reserve = !purchases.length && targetCount > 1 ? choices.filter(function (other) {
        return other.id !== item.id;
      }).reduce(function (cheapest, other) { return Math.min(cheapest, other.price); }, budget) : 0;
      if (reserve < budget && item.price + reserve <= budget) quantityLimit = Math.min(quantityLimit, Math.floor((budget - reserve) / item.price));
      var delta = 1 + randomIndex(quantityLimit);
      var cost = delta * item.price;
      purchases.push({ item: item, delta: delta, cost: cost });
      budget -= cost;
      candidates = candidates.filter(function (other) { return other.id !== item.id; });
    }
    return purchases;
  }

  function filterAndSortItems(items, quantities, remaining, options) {
    options = options || {};
    quantities = quantities || {};
    var visible = items.filter(function (item) {
      return (!options.category || options.category === 'all' || item.category === options.category) &&
        (!options.affordableOnly || item.price <= remaining) &&
        (!options.purchasedOnly || (Object.prototype.hasOwnProperty.call(quantities, item.id) && quantities[item.id] > 0));
    });
    if (options.sort === 'price-asc') visible.sort(function (left, right) { return left.price - right.price; });
    if (options.sort === 'price-desc') visible.sort(function (left, right) { return right.price - left.price; });
    return visible;
  }

  function formatCny(amount) {
    return '¥' + (Number.isFinite(amount) ? amount : 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  }

  function formatCompactCny(amount) {
    if (!Number.isFinite(amount)) return '¥0';
    var magnitude = Math.abs(amount);
    if (magnitude < 10000) return formatCny(amount);
    var divisor = magnitude >= 100000000 ? 100000000 : 10000;
    return (amount / divisor).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + (divisor === 100000000 ? ' 亿' : ' 万');
  }

  function buildShareText(summary, persona, achievementStats, profile) {
    var highlight = summary.receiptItems[0];
    var role = profile && profile.role || data.ROLES[0];
    var city = profile && profile.city || data.CITIES[0];
    return '给你 ' + formatCompactCny(summary.initialBudget) + '怎么花？\n定居' + city.name + '的「' + role.name + '」。\n我花了 ' + formatCny(summary.totalSpent) + '（' +
      summary.spentPercent.toFixed(2) + '%），还剩 ' + formatCny(summary.remaining) + '。\n' +
      '买了 ' + summary.distinctItems + ' 种、' + summary.totalUnits.toLocaleString('zh-CN') + ' 件，我是「' + persona.title + '」。\n' +
      (achievementStats ? '成就解锁 ' + achievementStats.unlockedCount + '/' + achievementStats.totalCount + '。\n' : '') +
      (highlight ? '最大一笔：' + highlight.name + ' × ' + highlight.quantity.toLocaleString('zh-CN') + '，' + formatCny(highlight.subtotal) + '。\n' : '') +
      '你的理想人生是什么样？\nhttps://sohod.cn/lab/spend-billion/';
  }

  return { createSpendStore: createSpendStore, diagnosePersona: diagnosePersona, formatCny: formatCny,
    formatCompactCny: formatCompactCny, buildShareText: buildShareText, evaluateAchievements: evaluateAchievements,
    pickRandomSpree: pickRandomSpree, filterAndSortItems: filterAndSortItems };
}));
