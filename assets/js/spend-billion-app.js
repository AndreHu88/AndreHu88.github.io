(function () {
  'use strict';
  var page = document.querySelector('[data-sb-app]');
  if (!page) return;
  var data = window.JackSpendBillionData;
  var engine = window.JackSpendBillionEngine;
  var poster = window.JackSpendBillionPoster;
  var store = engine.createSpendStore(data.ITEMS, data.INITIAL_BUDGET);
  var storageKey = 'jack_spend_billion_v1';
  var grid = page.querySelector('[data-sb-grid]');
  var filters = page.querySelector('[data-sb-filters]');
  var status = page.querySelector('[data-sb-status]');
  var exportButton = page.querySelector('[data-sb-export]');
  var copyButton = page.querySelector('[data-sb-copy]');
  var shareFallback = page.querySelector('[data-sb-share-fallback]');
  var balance = page.querySelector('[data-sb-balance]');
  var displayedBalance = data.INITIAL_BUDGET;
  var balanceFrame = null;
  var exporting = false;
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  var receiptDate = new Date();
  var receiptSerial = 'NO. SB-' + receiptDate.getTime().toString(36).toUpperCase();
  var meta = { usedRandomSpree: false };
  var profile = { role: data.ROLES[0], city: data.CITIES[0] };
  var profileGroups = [
    { container: 'roles', field: 'role', attribute: 'sbRole', choices: data.ROLES },
    { container: 'cities', field: 'city', attribute: 'sbCity', choices: data.CITIES }
  ];
  var budgetInput = page.querySelector('[data-sb-custom-budget]');
  var viewOptions = { category: 'all', sort: 'default', affordableOnly: false, purchasedOnly: false };
  var unlockedIds = new Set();
  var toast = page.querySelector('[data-sb-toast]');
  var toastTimer = null;

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character];
    });
  }

  function setText(name, value) { page.querySelector('[data-sb-' + name + ']').textContent = value; }

  function renderProfileChoices() {
    page.querySelector('[data-sb-budgets]').innerHTML = data.BUDGET_PRESETS.map(function (preset) {
      return '<button class="sb-pill" type="button" data-sb-budget="' + preset.id + '" aria-pressed="false" title="' + escapeHtml(preset.sub) + '">' + escapeHtml(preset.label) + '</button>';
    }).join('');
    profileGroups.forEach(function (group) {
      page.querySelector('[data-sb-' + group.container + ']').innerHTML = group.choices.map(function (choice) {
        return '<button class="sb-pill" type="button" data-sb-' + group.field + '="' + choice.id + '" aria-pressed="false" title="' + escapeHtml(choice.vibe) + '">' + escapeHtml(choice.name) + '</button>';
      }).join('');
    });
  }

  function renderProfile(summary) {
    var budgetLabel = engine.formatCompactCny(summary.initialBudget);
    setText('hero-budget', budgetLabel);
    setText('page-title', '给你 ' + budgetLabel + '怎么花');
    setText('hero-subtitle', profile.role.vibe + '。在' + profile.city.name + '，过一场' + profile.city.vibe + '。');
    setText('profile-summary', budgetLabel + ' · ' + profile.role.name + ' · ' + profile.city.name);
    setText('balance-label', profile.city.name + ' · ' + profile.role.name + ' · ' + budgetLabel + '预算');
    page.querySelector('[data-sb-hud]').setAttribute('aria-label', budgetLabel + '预算余额');
    setText('results-title', '你的 ' + budgetLabel + '人生，已打单。');
    setText('receipt-branch', '人生百货 · ' + profile.city.name + '分店');
    setText('receipt-title', budgetLabel + '购物小票');
    setText('receipt-customer', '顾客：' + profile.role.name);
    setText('persona-intro', '定居' + profile.city.name + '的「' + profile.role.name + '」');
    page.querySelector('[data-sb-budgets]').querySelectorAll('button').forEach(function (button) {
      var preset = data.BUDGET_PRESETS.find(function (entry) { return entry.id === button.dataset.sbBudget; });
      button.setAttribute('aria-pressed', String(Boolean(preset && preset.amount === summary.initialBudget)));
    });
    profileGroups.forEach(function (group) {
      page.querySelector('[data-sb-' + group.container + ']').querySelectorAll('button').forEach(function (button) {
        button.setAttribute('aria-pressed', String(button.dataset[group.attribute] === profile[group.field].id));
      });
    });
  }

  function renderCatalog() {
    filters.innerHTML = [{ id: 'all', name: '全部' }].concat(data.CATEGORIES).map(function (category) {
      var count = category.id === 'all' ? data.ITEMS.length : data.ITEMS.filter(function (item) { return item.category === category.id; }).length;
      return '<button type="button" data-sb-filter="' + category.id + '" aria-pressed="' + (category.id === 'all') + '">' + escapeHtml(category.name) + ' <span>(' + count + ')</span></button>';
    }).join('');
    page.querySelector('[data-sb-presets]').innerHTML = data.PRESETS.map(function (preset) {
      return '<button class="sb-pill" type="button" data-sb-preset="' + preset.id + '" title="替换当前购物车为' + escapeHtml(preset.title) + '">' + escapeHtml(preset.title) + '</button>';
    }).join('');
    grid.innerHTML = data.ITEMS.map(function (item) {
      var name = escapeHtml(item.name);
      return '<article class="sb-item" data-sb-item="' + item.id + '" data-sb-category="' + item.category + '">' +
        '<div class="sb-item__art">' + item.svg + '<span class="sb-item__purchased" data-sb-purchased-badge hidden></span></div><div class="sb-item__description"><h3>' + name + '</h3><p>' + escapeHtml(item.tagline) + '</p></div>' +
        '<div class="sb-item__price"><strong>' + engine.formatCny(item.price) + '</strong><span> / ' + escapeHtml(item.unit) + '</span>' +
        (item.price >= 100000 ? '<small>约 ' + engine.formatCompactCny(item.price) + '</small>' : '') + '</div>' +
        '<div class="sb-quantity"><button type="button" data-sb-delta="-1" aria-label="减少' + name + '">−</button>' +
        '<input id="sb-qty-' + item.id + '" type="number" inputmode="numeric" min="0" step="1" value="0" data-sb-quantity aria-label="' + name + '数量" autocomplete="off">' +
        '<button type="button" data-sb-delta="1" aria-label="增加' + name + '">+</button>' +
        '<div class="sb-quantity__bulk"><button type="button" data-sb-delta="10" aria-label="增加十份' + name + '，余额不足时买入可负担数量">+10</button>' +
        '<button type="button" data-sb-max aria-label="批量购买' + name + '">MAX</button></div></div></article>';
    }).join('');
  }

  function animateBalance(remaining) {
    if (balanceFrame !== null) window.cancelAnimationFrame(balanceFrame);
    balance.setAttribute('aria-label', '余额 ' + engine.formatCny(remaining));
    var previous = displayedBalance;
    var start = null;
    function frame(timestamp) {
      if (start === null) start = timestamp;
      var progress = reducedMotion.matches ? 1 : Math.min(1, (timestamp - start) / 380);
      displayedBalance = Math.round(previous + (remaining - previous) * (1 - Math.pow(1 - progress, 3)));
      balance.textContent = engine.formatCny(displayedBalance);
      balanceFrame = progress < 1 ? window.requestAnimationFrame(frame) : null;
    }
    balanceFrame = window.requestAnimationFrame(frame);
  }

  function updateCatalog(summary) {
    data.ITEMS.forEach(function (item) {
      var card = grid.querySelector('[data-sb-item="' + item.id + '"]');
      var quantity = store.getQuantity(item.id);
      var canBuyMore = Math.floor(summary.remaining / item.price);
      var input = card.querySelector('[data-sb-quantity]');
      input.value = quantity;
      input.max = store.maxAffordable(item.id);
      card.classList.toggle('is-unaffordable', summary.remaining < item.price);
      card.classList.toggle('is-purchased', quantity > 0);
      var purchasedBadge = card.querySelector('[data-sb-purchased-badge]');
      purchasedBadge.hidden = quantity === 0;
      purchasedBadge.textContent = '已购 ×' + quantity.toLocaleString('zh-CN');
      var maxButton = card.querySelector('[data-sb-max]');
      var bulkQuantity = Math.min(100, canBuyMore);
      maxButton.disabled = canBuyMore === 0;
      maxButton.textContent = canBuyMore > 100 ? '+100' : 'MAX';
      maxButton.title = '增加 ' + bulkQuantity + ' ' + item.unit;
      maxButton.setAttribute('aria-label', item.name + '，增加 ' + bulkQuantity + ' ' + item.unit);
      card.querySelectorAll('[data-sb-delta]').forEach(function (button) {
        var delta = Number(button.dataset.sbDelta);
        button.disabled = delta < 0 ? quantity === 0 : summary.remaining < item.price;
        if (delta === 10) button.title = '增加 ' + Math.min(10, Math.floor(summary.remaining / item.price)) + ' ' + item.unit;
      });
    });
    applyCatalogView(summary);
    page.querySelector('[data-sb-random]').disabled = !data.ITEMS.some(function (item) { return item.price <= summary.remaining; });
  }

  function applyCatalogView(summary) {
    var visible = engine.filterAndSortItems(data.ITEMS, store.getQuantities(), summary.remaining, viewOptions);
    var visibleIds = new Set(visible.map(function (item) { return item.id; }));
    var orderedItems = visible.concat(data.ITEMS.filter(function (item) { return !visibleIds.has(item.id); }));
    orderedItems.forEach(function (item, index) {
      var card = grid.querySelector('[data-sb-item="' + item.id + '"]');
      card.hidden = !visibleIds.has(item.id);
      if (grid.children[index] !== card) grid.insertBefore(card, grid.children[index] || null);
    });
    page.querySelector('[data-sb-catalog-empty]').hidden = visible.length > 0;
    var category = data.CATEGORIES.find(function (entry) { return entry.id === viewOptions.category; });
    setText('filter-status', '正在展示 ' + (category ? category.name : '全部') + ' · ' + visible.length + ' 件');
  }

  function showToast(message) {
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.hidden = false;
    toastTimer = window.setTimeout(function () { toast.hidden = true; }, 3200);
  }

  function renderAchievements(summary) {
    var stats = engine.evaluateAchievements(summary, meta);
    var nextIds = new Set(stats.unlocked.map(function (badge) { return badge.id; }));
    var newlyUnlocked = stats.unlocked.filter(function (badge) { return !unlockedIds.has(badge.id); });
    setText('achievement-count', '已解锁 ' + stats.unlockedCount + ' / ' + stats.totalCount);
    page.querySelector('[data-sb-achievements]').innerHTML = data.ACHIEVEMENTS.map(function (badge) {
      var unlocked = nextIds.has(badge.id);
      return '<li class="sb-achievement' + (unlocked ? ' is-unlocked' : '') + '"><span class="sb-achievement__icon" aria-hidden="true">' + escapeHtml(badge.icon) + '</span><div><strong>' + escapeHtml(badge.title) + '</strong><small>' + (unlocked ? '已解锁 · ' : '未解锁 · ') + escapeHtml(badge.desc) + '</small></div></li>';
    }).join('');
    unlockedIds = nextIds;
    return newlyUnlocked.map(function (badge) { return badge.title; });
  }

  function renderReceipt(summary) {
    page.querySelector('[data-sb-receipt-items]').innerHTML = summary.receiptItems.length ?
      '<table class="sb-receipt__table"><caption class="sb-sr-only">已购商品，按小计金额从高到低排序</caption><thead><tr><th scope="col">商品 / 数量</th><th scope="col">小计</th></tr></thead><tbody>' +
      summary.receiptItems.map(function (item) {
        return '<tr><th scope="row">' + escapeHtml(item.name) + '<small>' + engine.formatCny(item.price) + ' × ' + item.quantity.toLocaleString('zh-CN') + ' ' + escapeHtml(item.unit) + '</small></th><td>' + engine.formatCny(item.subtotal) + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="sb-empty">小票还是空的。<br>先买个煎饼，给理想生活开个头。</p>';
    setText('receipt-spent', engine.formatCny(summary.totalSpent));
    setText('receipt-remaining', engine.formatCny(summary.remaining));
    setText('receipt-note', summary.remaining === 0 ? '预算清零，白日梦满格。欢迎下次做梦。' : '钱是虚拟的，纠结是真的。共购入 ' + summary.distinctItems + ' 种理想生活。');
  }

  function renderPersona(summary) {
    var persona = engine.diagnosePersona(summary, data.PERSONAS);
    setText('persona-badge', persona.badge);
    setText('persona-title', persona.title);
    setText('persona-comment', persona.comment);
    page.querySelector('[data-sb-category-bars]').innerHTML = data.CATEGORIES.map(function (category) {
      var amount = summary.byCategory[category.id] || 0;
      var percent = summary.totalSpent ? amount / summary.totalSpent * 100 : 0;
      return '<div class="sb-category-bar"><div><span>' + escapeHtml(category.name) + '</span><b>' + percent.toFixed(1) + '%</b></div>' +
        '<div class="sb-category-bar__track" role="meter" aria-label="' + escapeHtml(category.name) + '支出占比" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + percent.toFixed(1) + '"><i style="width:' + percent + '%"></i></div></div>';
    }).join('');
    var highlight = summary.receiptItems[0];
    setText('highlight', highlight ? '最大手笔 · ' + highlight.name + ' × ' + highlight.quantity.toLocaleString('zh-CN') + '，一共 ' + engine.formatCompactCny(highlight.subtotal) + '。' : '第一笔消费，会暴露一点点你的理想生活。');
    exportButton.disabled = !summary.totalUnits || exporting;
    copyButton.disabled = !summary.totalUnits;
  }

  function render() {
    var summary = store.getSummary();
    renderProfile(summary);
    animateBalance(summary.remaining);
    setText('spent', engine.formatCny(summary.totalSpent));
    var percent = summary.spentPercent.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
    setText('percent', percent + '%');
    var progress = page.querySelector('[data-sb-progress]');
    progress.value = summary.spentPercent; progress.textContent = percent + '%';
    setText('metric', summary.remaining === 0 ? '已全部花光！这笔预算的快乐，一分没落下。' :
      '按月薪 ¥10,000、不吃不喝攒钱算，剩余够攒 ' + summary.workYearsEquivalent.toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' 年。');
    updateCatalog(summary);
    renderReceipt(summary);
    renderPersona(summary);
    return renderAchievements(summary);
  }

  function saveProgress() {
    try { localStorage.setItem(storageKey, JSON.stringify({ quantities: store.serialize(), usedRandomSpree: meta.usedRandomSpree,
      budget: store.getSummary().initialBudget, roleId: profile.role.id, cityId: profile.city.id })); }
    catch (error) { status.textContent += ' 当前浏览器无法保存进度，刷新后会重置。'; }
  }

  function handleQuantityChange(card, quantity, delta) {
    var id = card.dataset.sbItem;
    if (delta === undefined) store.setQuantity(id, quantity);
    else store.buy(id, delta);
    var item = data.ITEMS.find(function (entry) { return entry.id === id; });
    finishPurchase(item.name + '：' + store.getQuantity(id).toLocaleString('zh-CN') + ' ' + item.unit + '。余额 ' + engine.formatCny(store.getSummary().remaining) + '。');
  }

  function finishPurchase(message, toastMessage) {
    var newlyUnlocked = render();
    status.textContent = message;
    var achievementMessage = newlyUnlocked.length ? '成就解锁：' + newlyUnlocked.join('、') : '';
    if (toastMessage || achievementMessage) showToast([toastMessage, achievementMessage].filter(Boolean).join('。'));
    shareFallback.hidden = true;
    saveProgress();
  }

  function filterItems(button) {
    viewOptions.category = button.dataset.sbFilter;
    filters.querySelectorAll('button').forEach(function (filter) { filter.setAttribute('aria-pressed', String(filter === button)); });
    applyCatalogView(store.getSummary());
  }

  function applyBudget(amount) {
    var previousSpent = store.getSummary().totalSpent;
    var budget = store.setBudget(amount);
    budgetInput.value = budget / 10000;
    var message = '预算已设为 ' + engine.formatCompactCny(budget) + '。' +
      (previousSpent > store.getSummary().totalSpent ? '已按商品顺序保留可负担数量，购物车已调整。' : '当前购物车已保留。');
    if (budget !== amount) message += '可选范围为 1 万至 1,000 亿，已调整至范围内。';
    budgetInput.setAttribute('aria-invalid', 'false');
    setText('profile-status', message);
    finishPurchase(message, message);
  }

  function bindProfileControls() {
    page.querySelector('[data-sb-budgets]').addEventListener('click', function (event) {
      var button = event.target.closest('[data-sb-budget]');
      var preset = button && data.BUDGET_PRESETS.find(function (entry) { return entry.id === button.dataset.sbBudget; });
      if (preset) applyBudget(preset.amount);
    });
    page.querySelector('[data-sb-budget-form]').addEventListener('submit', function (event) {
      event.preventDefault();
      var amount = Math.round(Number(budgetInput.value) * 10000);
      if (!String(budgetInput.value).trim() || !Number.isSafeInteger(amount)) {
        budgetInput.setAttribute('aria-invalid', 'true');
        setText('profile-status', '请输入有效的预算金额，单位为万元，如 50 或 3000。');
        budgetInput.focus();
        return;
      }
      applyBudget(amount);
    });
    profileGroups.forEach(function (group) {
      page.querySelector('[data-sb-' + group.container + ']').addEventListener('click', function (event) {
        var button = event.target.closest('[data-sb-' + group.field + ']');
        var choice = button && group.choices.find(function (entry) { return entry.id === button.dataset[group.attribute]; });
        if (!choice) return;
        profile[group.field] = choice;
        finishPurchase('开局设定已更新：' + choice.name + '。' + choice.vibe + '。');
      });
    });
  }

  function randomSpree() {
    var purchases = engine.pickRandomSpree(data.ITEMS, store.getSummary().remaining);
    if (!purchases.length) { showToast('余额不足，卖出一件商品后再试试。'); return; }
    purchases.forEach(function (purchase) { store.buy(purchase.item.id, purchase.delta); });
    meta.usedRandomSpree = true;
    var total = purchases.reduce(function (sum, purchase) { return sum + purchase.cost; }, 0);
    var message = '随机狂花：加购 ' + purchases.length + ' 种商品，花掉 ' + engine.formatCny(total);
    finishPurchase(message + '。', message);
  }

  async function exportPoster() {
    exporting = true; exportButton.disabled = true; exportButton.textContent = '正在打印海报…';
    status.textContent = '正在生成高清小票，请稍候。';
    var summary = store.getSummary();
    var posterProfile = { role: profile.role, city: profile.city };
    try {
      if (document.fonts) await document.fonts.ready;
      await poster.downloadReceiptPoster(summary, engine.diagnosePersona(summary, data.PERSONAS), {
        date: receiptDate, serial: receiptSerial, achievementStats: engine.evaluateAchievements(summary, meta), profile: posterProfile
      });
      status.textContent = '高清海报已生成，请查看浏览器下载。';
    } catch (error) { status.textContent = '海报未能保存，请重试或复制战绩文案。'; }
    finally {
      exporting = false; exportButton.disabled = !store.getSummary().totalUnits;
      exportButton.textContent = '保存高清 PNG 海报';
    }
  }

  async function copySummary() {
    var summary = store.getSummary();
    var shareText = engine.buildShareText(summary, engine.diagnosePersona(summary, data.PERSONAS), engine.evaluateAchievements(summary, meta), profile);
    try {
      await navigator.clipboard.writeText(shareText);
      status.textContent = '战绩文案已复制，去分享你的理想人生吧。';
      shareFallback.hidden = true;
    } catch (error) {
      shareFallback.value = shareText; shareFallback.hidden = false;
      shareFallback.focus(); shareFallback.select();
      status.textContent = '浏览器暂不允许自动复制，文案已选中，请手动复制。';
    }
  }

  renderCatalog();
  renderProfileChoices();
  bindProfileControls();
  setText('serial', receiptSerial);
  var dateElement = page.querySelector('[data-sb-date]');
  dateElement.dateTime = receiptDate.toISOString(); dateElement.textContent = receiptDate.toLocaleDateString('zh-CN');
  try {
    var saved = JSON.parse(localStorage.getItem(storageKey));
    var isStructuredSave = saved && typeof saved === 'object' && !Array.isArray(saved) && Object.prototype.hasOwnProperty.call(saved, 'quantities');
    if (isStructuredSave) {
      if (Number.isSafeInteger(saved.budget)) store.setBudget(saved.budget);
      profile.role = data.ROLES.find(function (role) { return role.id === saved.roleId; }) || data.ROLES[0];
      profile.city = data.CITIES.find(function (city) { return city.id === saved.cityId; }) || data.CITIES[0];
    }
    store.hydrate(isStructuredSave ? saved.quantities : saved);
    meta.usedRandomSpree = Boolean(isStructuredSave && saved.usedRandomSpree === true);
  }
  catch (error) { status.textContent = '未能读取旧进度，已从十亿元重新开始。'; }
  budgetInput.value = store.getSummary().initialBudget / 10000;
  render();
  if (store.getSummary().totalUnits) status.textContent = '已恢复上次的购物进度，继续做梦吧。';

  grid.addEventListener('click', function (event) {
    var button = event.target.closest('[data-sb-delta], [data-sb-max]');
    if (!button || button.disabled) return;
    var card = button.closest('[data-sb-item]');
    var delta = button.hasAttribute('data-sb-max') ? Math.min(100, store.maxAffordable(card.dataset.sbItem) - store.getQuantity(card.dataset.sbItem)) : Number(button.dataset.sbDelta);
    handleQuantityChange(card, null, delta);
  });
  grid.addEventListener('change', function (event) {
    if (event.target.matches('[data-sb-quantity]')) handleQuantityChange(event.target.closest('[data-sb-item]'), Number(event.target.value));
  });
  filters.addEventListener('click', function (event) {
    var button = event.target.closest('[data-sb-filter]');
    if (button) filterItems(button);
  });
  page.querySelector('[data-sb-random]').addEventListener('click', randomSpree);
  page.querySelector('[data-sb-presets]').addEventListener('click', function (event) {
    var button = event.target.closest('[data-sb-preset]');
    if (!button) return;
    var preset = data.PRESETS.find(function (entry) { return entry.id === button.dataset.sbPreset; });
    if (!preset) return;
    store.hydrate(preset.quantities);
    var clamped = Object.keys(preset.quantities).some(function (id) { return store.getQuantity(id) < preset.quantities[id]; });
    var message = '已切换为「' + preset.title + '」。' + (clamped ? '已按当前 ' + engine.formatCompactCny(store.getSummary().initialBudget) + '预算保留可负担部分；买不起的项目先留在愿望里。' : '继续添点自己的想象。');
    finishPurchase(message, message);
  });
  page.querySelector('[data-sb-sort]').addEventListener('change', function (event) {
    viewOptions.sort = event.target.value;
    applyCatalogView(store.getSummary());
  });
  [['affordableOnly', '[data-sb-affordable-only]'], ['purchasedOnly', '[data-sb-purchased-only]']].forEach(function (control) {
    var button = page.querySelector(control[1]);
    button.addEventListener('click', function () {
      viewOptions[control[0]] = !viewOptions[control[0]];
      button.setAttribute('aria-pressed', String(viewOptions[control[0]]));
      applyCatalogView(store.getSummary());
    });
  });
  page.querySelector('[data-sb-reset]').addEventListener('click', function () {
    store.reset(); meta.usedRandomSpree = false; render(); shareFallback.hidden = true;
    window.clearTimeout(toastTimer); toast.hidden = true;
    status.textContent = '已清空购物车，' + engine.formatCompactCny(store.getSummary().initialBudget) + '重新到账，身份与城市已保留。'; saveProgress();
  });
  page.querySelector('.sb-hud__actions a').addEventListener('click', function (event) {
    event.preventDefault();
    var results = document.getElementById('sb-receipt-section');
    results.focus({ preventScroll: true });
    results.scrollIntoView({ behavior: reducedMotion.matches ? 'instant' : 'smooth', block: 'start' });
    history.replaceState(null, '', '#sb-receipt-section');
  });
  exportButton.addEventListener('click', exportPoster);
  copyButton.addEventListener('click', copySummary);
}());
