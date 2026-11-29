(function (root, factory) {
  var api = factory(
    typeof module !== 'undefined' && module.exports ? require('./spend-billion-engine.js') : root.JackSpendBillionEngine,
    typeof module !== 'undefined' && module.exports ? require('./spend-billion-data.js') : root.JackSpendBillionData
  );
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.JackSpendBillionPoster = api;
}(typeof window !== 'undefined' ? window : null, function (engine, data) {
  'use strict';
  var FONT = '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif';
  var INK = '#182333';
  var MUTED = '#566475';
  var ACCENT = '#2457a7';

  function text(context, value, x, y, size, color, align, weight) {
    context.font = (weight || '400') + ' ' + size + 'px ' + FONT;
    context.fillStyle = color || INK;
    context.textAlign = align || 'left';
    context.fillText(String(value), x, y);
  }

  function rule(context, y) {
    context.save();
    context.strokeStyle = '#bcc5ce';
    context.lineWidth = 1;
    context.setLineDash([5, 5]);
    context.beginPath(); context.moveTo(64, y); context.lineTo(696, y); context.stroke();
    context.restore();
  }

  function wrappedText(context, value, x, y, width, lineHeight) {
    var line = '';
    Array.from(value).forEach(function (character) {
      if (line && context.measureText(line + character).width > width) {
        context.fillText(line, x, y); line = ''; y += lineHeight;
      }
      line += character;
    });
    if (line) context.fillText(line, x, y);
    return y + lineHeight;
  }

  function drawPaper(context, height) {
    context.fillStyle = '#e9edf2'; context.fillRect(0, 0, 760, height);
    context.fillStyle = '#fefdfa'; context.beginPath(); context.moveTo(28, 32);
    for (var topX = 28; topX <= 732; topX += 8) context.lineTo(topX, topX % 16 === 12 ? 24 : 32);
    context.lineTo(732, height - 32);
    for (var bottomX = 732; bottomX >= 28; bottomX -= 8) context.lineTo(bottomX, bottomX % 16 === 12 ? height - 24 : height - 32);
    context.closePath(); context.fill();
  }

  function drawHeader(context, summary, persona, options) {
    var role = options.profile && options.profile.role || data.ROLES[0];
    var city = options.profile && options.profile.city || data.CITIES[0];
    text(context, '人生百货 · ' + city.name + '分店', 380, 84, 20, MUTED, 'center');
    text(context, engine.formatCompactCny(summary.initialBudget) + '购物小票', 380, 139, 38, INK, 'center', '700');
    text(context, '非真实交易 / 这是一张理想生活的购物小票', 380, 176, 16, MUTED, 'center');
    text(context, '顾客：' + role.name + ' · 定居' + city.name, 380, 204, 16, MUTED, 'center');
    text(context, options.serial || 'NO. SB-DAYDREAM', 64, 239, 14, MUTED);
    text(context, (options.date || new Date()).toLocaleDateString('zh-CN'), 696, 239, 14, MUTED, 'right');
    rule(context, 260);
    context.strokeStyle = ACCENT; context.lineWidth = 2; context.strokeRect(64, 284, 632, 147);
    text(context, '消费人格鉴定 / ' + persona.badge, 84, 312, 14, ACCENT);
    if (options.achievementStats) text(context, '成就解锁 ' + options.achievementStats.unlockedCount + ' / ' + options.achievementStats.totalCount, 676, 312, 14, ACCENT, 'right');
    text(context, persona.title, 84, 353, 30, ACCENT, 'left', '700');
    context.font = '17px ' + FONT; context.fillStyle = MUTED; context.textAlign = 'left';
    wrappedText(context, persona.comment, 84, 385, 587, 25);
  }

  function drawMetrics(context, summary) {
    var metrics = [['已花金额', engine.formatCompactCny(summary.totalSpent)],
      ['预算使用', summary.spentPercent.toFixed(2) + '%'], ['购入种类', summary.distinctItems + ' 种']];
    metrics.forEach(function (metric, index) {
      var x = 64 + index * 218;
      text(context, metric[0], x, 476, 16, MUTED);
      text(context, metric[1], x, 513, 28, INK, 'left', '600');
    });
    rule(context, 542);
    text(context, '钱去了哪里', 64, 579, 20, INK, 'left', '600');
    data.CATEGORIES.forEach(function (category, index) {
      var y = 613 + index * 35;
      var ratio = summary.totalSpent ? (summary.byCategory[category.id] || 0) / summary.totalSpent : 0;
      text(context, category.name, 64, y, 16, MUTED);
      context.fillStyle = '#e5eaf0'; context.fillRect(268, y - 11, 340, 7);
      context.fillStyle = ACCENT; context.fillRect(268, y - 11, 340 * ratio, 7);
      text(context, (ratio * 100).toFixed(1) + '%', 696, y, 15, MUTED, 'right');
    });
    var bottom = 610 + data.CATEGORIES.length * 35;
    rule(context, bottom);
    return bottom + 40;
  }

  function drawPurchases(context, summary, purchases, headingY) {
    text(context, '购物清单 / 按金额排序', 64, headingY, 20, INK, 'left', '600');
    var y = headingY + 44;
    purchases.forEach(function (item) {
      text(context, item.name, 64, y, 20, INK, 'left', '600');
      text(context, engine.formatCny(item.subtotal), 696, y, 21, INK, 'right', '600');
      text(context, engine.formatCny(item.price) + ' × ' + item.quantity.toLocaleString('zh-CN') + ' ' + item.unit, 64, y + 25, 15, MUTED);
      y += 65;
    });
    if (!purchases.length) { text(context, '小票还是空的。先买个煎饼，给梦想开个头。', 64, y, 20, MUTED); y += 65; }
    if (summary.distinctItems > 10) {
      text(context, '另有 ' + (summary.distinctItems - 10) + ' 种商品未逐项展示，已计入合计。', 64, y, 16, MUTED); y += 38;
    }
    return y;
  }

  function drawFooter(context, summary, y) {
    rule(context, y); y += 42;
    text(context, '合计支出', 64, y, 21);
    text(context, engine.formatCny(summary.totalSpent), 696, y, 30, INK, 'right', '700'); y += 49;
    text(context, '账户余额', 64, y, 21, MUTED);
    text(context, engine.formatCny(summary.remaining), 696, y, 25, ACCENT, 'right', '600');
    text(context, summary.remaining === 0 ? '预算清零，白日梦满格。' : '钱是虚拟的，快乐可以是真的。', 380, y + 51, 18, MUTED, 'center');
    var x = 216;
    for (var index = 0; index < 84; index += 1) {
      var width = 1 + ((index * 7 + summary.distinctItems) % 3);
      if (index % 2 === 0) { context.fillStyle = INK; context.fillRect(x, y + 75, width, 39); }
      x += width + 2;
    }
    text(context, 'sohod.cn/lab/spend-billion', 380, y + 146, 18, MUTED, 'center');
    text(context, 'THANK YOU FOR DREAMING BIG', 380, y + 173, 12, MUTED, 'center');
  }

  function renderReceiptPoster(summary, persona, options) {
    options = options || {};
    var purchases = summary.receiptItems.slice(0, 10);
    var height = 1074 + data.CATEGORIES.length * 35 + Math.max(1, purchases.length) * 65 + (summary.distinctItems > 10 ? 38 : 0);
    var canvas = options.canvas || document.createElement('canvas');
    canvas.width = 1520; canvas.height = height * 2;
    canvas.style.width = '760px'; canvas.style.height = height + 'px';
    var context = canvas.getContext('2d');
    if (!context) throw new Error('此浏览器暂不支持海报绘制。');
    context.scale(2, 2);
    drawPaper(context, height);
    drawHeader(context, summary, persona, options);
    var purchasesY = drawMetrics(context, summary);
    var footerY = drawPurchases(context, summary, purchases, purchasesY);
    drawFooter(context, summary, footerY);
    return canvas;
  }

  function downloadReceiptPoster(summary, persona, options) {
    var canvas = renderReceiptPoster(summary, persona, options);
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) { reject(new Error('海报生成失败，请重试。')); return; }
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url; link.download = 'spend-billion-receipt.png';
        document.body.appendChild(link); link.click(); link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        resolve();
      }, 'image/png');
    });
  }

  return { renderReceiptPoster: renderReceiptPoster, downloadReceiptPoster: downloadReceiptPoster };
}));
