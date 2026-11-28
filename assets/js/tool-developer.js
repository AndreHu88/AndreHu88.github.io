(function (root, factory) {
  var common = root && root.JackToolsCore ? root.JackToolsCore : require('./tool-core.js');
  var api = factory(common);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.JackToolsCore = Object.assign(root.JackToolsCore || {}, api);
}(typeof globalThis !== 'undefined' ? globalThis : this, function (common) {
  'use strict';

  async function hashText(value, algorithm) {
    if (!globalThis.crypto || !globalThis.crypto.subtle) throw new Error('当前浏览器不支持 Web Crypto。');
    var digest = await globalThis.crypto.subtle.digest(algorithm, new TextEncoder().encode(String(value)));
    return Array.from(new Uint8Array(digest)).map(function (byte) {
      return byte.toString(16).padStart(2, '0');
    }).join('');
  }

  function parseTimestamp(value) {
    var source = String(value).trim();
    var date;
    if (/^-?\d+(?:\.\d+)?$/.test(source)) {
      var numeric = Number(source);
      date = new Date(Math.abs(numeric) < 100000000000 ? numeric * 1000 : numeric);
    } else {
      date = new Date(source.replace(' ', 'T'));
    }
    if (!source || Number.isNaN(date.getTime())) throw new Error('无法识别这个时间，请检查格式。');
    return date;
  }

  function componentToHex(value) {
    return Math.round(common.clamp(value, 0, 255)).toString(16).padStart(2, '0');
  }

  function rgbaToHex(red, green, blue, alpha) {
    var result = '#' + componentToHex(red) + componentToHex(green) + componentToHex(blue);
    return alpha === undefined || alpha >= 1 ? result.toUpperCase() : (result + componentToHex(alpha * 255)).toUpperCase();
  }

  function rgbToHsl(red, green, blue, alpha) {
    var r = common.clamp(red, 0, 255) / 255;
    var g = common.clamp(green, 0, 255) / 255;
    var b = common.clamp(blue, 0, 255) / 255;
    var maximum = Math.max(r, g, b);
    var minimum = Math.min(r, g, b);
    var lightness = (maximum + minimum) / 2;
    var saturation = 0;
    var hue = 0;
    if (maximum !== minimum) {
      var delta = maximum - minimum;
      saturation = lightness > .5 ? delta / (2 - maximum - minimum) : delta / (maximum + minimum);
      if (maximum === r) hue = (g - b) / delta + (g < b ? 6 : 0);
      if (maximum === g) hue = (b - r) / delta + 2;
      if (maximum === b) hue = (r - g) / delta + 4;
      hue *= 60;
    }
    return { h: Math.round(hue), s: Math.round(saturation * 100), l: Math.round(lightness * 100), a: alpha === undefined ? 1 : alpha };
  }

  function hueToRgb(p, q, value) {
    var t = value;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  }

  function hslToRgb(hue, saturation, lightness, alpha) {
    var h = ((hue % 360) + 360) % 360 / 360;
    var s = common.clamp(saturation, 0, 100) / 100;
    var l = common.clamp(lightness, 0, 100) / 100;
    var r = l;
    var g = l;
    var b = l;
    if (s !== 0) {
      var q = l < .5 ? l * (1 + s) : l + s - l * s;
      var p = 2 * l - q;
      r = hueToRgb(p, q, h + 1 / 3);
      g = hueToRgb(p, q, h);
      b = hueToRgb(p, q, h - 1 / 3);
    }
    return { r: Math.round(r * 255), g: Math.round(g * 255), b: Math.round(b * 255), a: alpha === undefined ? 1 : alpha };
  }

  function parseColor(value) {
    var text = String(value).trim();
    var hex = text.match(/^#?([\da-f]{3,8})$/i);
    if (hex) {
      var digits = hex[1];
      if (digits.length === 3 || digits.length === 4) digits = digits.split('').map(function (digit) { return digit + digit; }).join('');
      if (digits.length !== 6 && digits.length !== 8) throw new Error('请输入 3、4、6 或 8 位 HEX 颜色。');
      return { r: parseInt(digits.slice(0, 2), 16), g: parseInt(digits.slice(2, 4), 16), b: parseInt(digits.slice(4, 6), 16), a: digits.length === 8 ? parseInt(digits.slice(6, 8), 16) / 255 : 1 };
    }
    var rgb = text.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
    if (rgb) return { r: common.clamp(Number(rgb[1]), 0, 255), g: common.clamp(Number(rgb[2]), 0, 255), b: common.clamp(Number(rgb[3]), 0, 255), a: rgb[4] === undefined ? 1 : common.clamp(Number(rgb[4]), 0, 1) };
    var hsl = text.match(/^hsla?\(\s*([-\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%(?:\s*,\s*([\d.]+))?\s*\)$/i);
    if (hsl) return hslToRgb(Number(hsl[1]), Number(hsl[2]), Number(hsl[3]), hsl[4] === undefined ? 1 : Number(hsl[4]));
    throw new Error('请输入 HEX、RGB(A) 或 HSL(A) 颜色。');
  }

  function colorFormats(value) {
    var rgb = parseColor(value);
    var hsl = rgbToHsl(rgb.r, rgb.g, rgb.b, rgb.a);
    var alpha = Math.round(rgb.a * 1000) / 1000;
    return {
      hex: rgbaToHex(rgb.r, rgb.g, rgb.b, rgb.a),
      rgb: alpha < 1 ? 'rgba(' + [rgb.r, rgb.g, rgb.b, alpha].join(', ') + ')' : 'rgb(' + [rgb.r, rgb.g, rgb.b].join(', ') + ')',
      hsl: alpha < 1 ? 'hsla(' + [hsl.h, hsl.s + '%', hsl.l + '%', alpha].join(', ') + ')' : 'hsl(' + [hsl.h, hsl.s + '%', hsl.l + '%'].join(', ') + ')'
    };
  }

  function addUtcMonthsClamped(date, months) {
    var targetMonth = date.getUTCMonth() + months;
    var firstDay = new Date(Date.UTC(date.getUTCFullYear(), targetMonth, 1));
    var lastDay = new Date(Date.UTC(firstDay.getUTCFullYear(), firstDay.getUTCMonth() + 1, 0)).getUTCDate();
    firstDay.setUTCDate(Math.min(date.getUTCDate(), lastDay));
    return firstDay;
  }

  function dateDifference(start, end, inclusive) {
    var startDate = common.utcDate(start);
    var endDate = common.utcDate(end);
    var days = common.daysBetweenUtc(startDate, endDate);
    if (!Number.isFinite(days) || days < 0) throw new Error('结束日期必须不早于开始日期。');
    if (inclusive) days += 1;
    var years = endDate.getUTCFullYear() - startDate.getUTCFullYear();
    var cursor = addUtcMonthsClamped(startDate, years * 12);
    if (cursor > endDate) {
      years -= 1;
      cursor = addUtcMonthsClamped(startDate, years * 12);
    }
    var months = (endDate.getUTCFullYear() - cursor.getUTCFullYear()) * 12 + endDate.getUTCMonth() - cursor.getUTCMonth();
    var monthCursor = addUtcMonthsClamped(cursor, months);
    if (monthCursor > endDate) {
      months -= 1;
      monthCursor = addUtcMonthsClamped(cursor, months);
    }
    var remainingDays = common.daysBetweenUtc(monthCursor, endDate) + (inclusive ? 1 : 0);
    return { days: days, weeks: days / 7, years: years, months: months, remainingDays: remainingDays };
  }

  function secureBytes(count, randomBytesFn) {
    var bytes;
    if (randomBytesFn) bytes = randomBytesFn(count);
    else {
      if (!globalThis.crypto || !globalThis.crypto.getRandomValues) throw new Error('当前环境不支持安全随机源。');
      bytes = globalThis.crypto.getRandomValues(new Uint8Array(count));
    }
    if (!bytes || bytes.length !== count || Array.from(bytes).some(function (byte) { return !Number.isInteger(byte) || byte < 0 || byte > 255; })) throw new Error('随机源必须返回指定长度的字节数组。');
    return bytes;
  }

  function randomIndex(size, randomBytesFn) {
    var limit = 256 - 256 % size;
    for (var attempt = 0; attempt < 1024; attempt += 1) {
      var byte = secureBytes(1, randomBytesFn)[0];
      if (byte < limit) return byte % size;
    }
    throw new Error('随机源未能产生有效字节。');
  }

  function generatePassword(options, randomBytesFn) {
    var settings = Object.assign({ length: 20, uppercase: true, lowercase: true, digits: true, symbols: true, excludeAmbiguous: false }, options);
    var length = Number(settings.length);
    if (!Number.isInteger(length) || length < 6 || length > 128) throw new Error('密码长度须为 6–128 的整数。');
    var charsets = [
      ['uppercase', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'], ['lowercase', 'abcdefghijklmnopqrstuvwxyz'],
      ['digits', '0123456789'], ['symbols', '!@#$%^&*()-_=+[]{};:,.?/~']
    ].filter(function (entry) { return settings[entry[0]]; }).map(function (entry) {
      return settings.excludeAmbiguous ? entry[1].replace(/[0O1lI]/g, '') : entry[1];
    });
    if (!charsets.length) throw new Error('请至少选择一种字符。');
    var alphabet = charsets.join('');
    // 拒绝不满足字符集约束的完整候选，使所有合法密码具有相同生成概率。
    for (var attempt = 0; attempt < 10000; attempt += 1) {
      var password = '';
      for (var index = 0; index < length; index += 1) password += alphabet[randomIndex(alphabet.length, randomBytesFn)];
      if (!charsets.every(function (charset) { return Array.from(password).some(function (character) { return charset.includes(character); }); })) continue;
      var probability = 0;
      for (var mask = 0; mask < (1 << charsets.length); mask += 1) {
        var excluded = 0;
        var selected = 0;
        charsets.forEach(function (charset, position) { if (mask & (1 << position)) { excluded += charset.length; selected += 1; } });
        probability += (selected % 2 ? -1 : 1) * Math.pow(1 - excluded / alphabet.length, length);
      }
      var entropyBits = length * Math.log2(alphabet.length) + Math.log2(probability);
      return { password: password, entropyBits: entropyBits, strength: entropyBits < 40 ? '弱' : entropyBits < 60 ? '一般' : entropyBits < 80 ? '强' : '很强', charsetSize: alphabet.length };
    }
    throw new Error('随机源无法满足字符集要求，请重试。');
  }

  function generateUuidV4(count, randomBytesFn) {
    if (!Number.isInteger(Number(count)) || Number(count) < 1 || Number(count) > 50) throw new Error('UUID 数量须为 1–50 的整数。');
    return Array.from({ length: Number(count) }, function () {
      var bytes = Uint8Array.from(secureBytes(16, randomBytesFn));
      bytes[6] = (bytes[6] & 15) | 64;
      bytes[8] = (bytes[8] & 63) | 128;
      var hex = Array.from(bytes, function (byte) { return byte.toString(16).padStart(2, '0'); }).join('');
      return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    });
  }

  function testRegex(pattern, flags, text, replacement) {
    pattern = String(pattern); flags = String(flags); text = String(text);
    if (/[^dgimsuvy]/.test(flags) || new Set(flags).size !== flags.length || (flags.includes('u') && flags.includes('v'))) throw new Error('正则标志无效或重复。');
    if (pattern.length > 2000 || text.length > 100000) throw new Error('请限制表达式在 2000 字、文本在 100000 字以内。');
    var regex;
    try { regex = new RegExp(pattern, flags); } catch (error) { throw new Error('正则表达式无效：' + error.message); }
    var matches = [];
    var segments = [];
    var cursor = 0;
    var match;
    while ((match = regex.exec(text)) !== null) {
      if (matches.length >= 10000) throw new Error('匹配超过 10000 项，请缩小范围。');
      if (match.index > cursor) segments.push({ text: text.slice(cursor, match.index), matched: false });
      segments.push({ text: match[0], matched: true });
      matches.push({ index: match.index, value: match[0], groups: Array.from(match).slice(1), namedGroups: match.groups ? Object.assign({}, match.groups) : {} });
      cursor = match.index + match[0].length;
      if (!regex.global) break;
      if (!match[0].length) {
        var point = text.codePointAt(regex.lastIndex);
        regex.lastIndex += (regex.unicode || flags.includes('v')) && point > 65535 ? 2 : 1;
      }
    }
    if (cursor < text.length) segments.push({ text: text.slice(cursor), matched: false });
    regex.lastIndex = 0;
    return { count: matches.length, matches: matches, segments: segments, replacement: replacement === undefined ? null : text.replace(regex, String(replacement)) };
  }

  function decodeJwtPart(part) {
    if (!/^[A-Za-z0-9_-]+$/.test(part) || part.length % 4 === 1) throw new Error('JWT 包含无效的 Base64URL。');
    var base64 = part.replace(/-/g, '+').replace(/_/g, '/');
    var binary = atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='));
    var value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(binary, function (character) { return character.charCodeAt(0); })));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JWT 内容必须是 JSON 对象。');
    return value;
  }

  function decodeJwt(token) {
    var parts = String(token).trim().split('.');
    if (parts.length !== 3 || !/^[A-Za-z0-9_-]*$/.test(parts[2])) throw new Error('请输入三段式 JWT。');
    try {
      var header = decodeJwtPart(parts[0]);
      var payload = decodeJwtPart(parts[1]);
      var timestamps = {};
      ['iat', 'exp', 'nbf'].forEach(function (key) {
        if (payload[key] === undefined) return;
        if (typeof payload[key] !== 'number' || !Number.isFinite(payload[key])) throw new Error(key + ' 必须是秒数。');
        var date = new Date(payload[key] * 1000);
        if (Number.isNaN(date.getTime())) throw new Error(key + ' 超出日期范围。');
        timestamps[key] = { iso: date.toISOString(), local: date.toLocaleString('zh-CN') };
      });
      var now = Date.now() / 1000;
      var status = payload.exp !== undefined && payload.exp <= now ? 'expired' : payload.nbf !== undefined && payload.nbf > now ? 'not-yet-active' : 'active';
      return { header: header, payload: payload, headerJson: JSON.stringify(header, null, 2), payloadJson: JSON.stringify(payload, null, 2), timestamps: timestamps, status: status };
    } catch (error) { throw new Error('JWT 解析失败：' + error.message); }
  }

  function parseCronField(source, minimum, maximum) {
    var values = new Set();
    source.split(',').forEach(function (part) {
      var match = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/);
      if (!match) throw new Error('Cron 字段格式无效：' + source);
      var step = match[2] === undefined ? 1 : Number(match[2]);
      var range = match[1] === '*' ? [minimum, maximum] : match[1].split('-').map(Number);
      if (range.length === 1) range.push(match[2] ? maximum : range[0]);
      if (step < 1 || step > maximum - minimum + 1 || range[0] < minimum || range[1] > maximum || range[0] > range[1]) throw new Error('Cron 字段超出范围：' + source);
      for (var value = range[0]; value <= range[1]; value += step) values.add(value);
    });
    return values;
  }

  function describeCronField(source, label, minimum) {
    if (source === '*') return '每' + label;
    if (/^\*\/\d+$/.test(source)) return '每隔 ' + source.slice(2) + ' ' + label + '（从 ' + minimum + ' 起）';
    return label + '为 ' + source.replace(/,/g, '、').replace(/-/g, ' 至 ').replace(/\//g, '，步长 ');
  }

  function parseCron(expression, baseDate) {
    var fields = String(expression).trim().split(/\s+/);
    if (fields.length !== 5) throw new Error('请输入标准的 5 段 Cron 表达式。');
    var bounds = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]];
    var sets = fields.map(function (field, index) { return parseCronField(field, bounds[index][0], bounds[index][1]); });
    if (sets[4].has(7)) sets[4].add(0);
    var base = baseDate === undefined ? new Date() : new Date(baseDate);
    if (Number.isNaN(base.getTime())) throw new Error('基准时间无效。');
    var day = new Date(base.getTime());
    day.setHours(0, 0, 0, 0);
    var hours = Array.from(sets[1]).sort(function (a, b) { return a - b; });
    var minutes = Array.from(sets[0]).sort(function (a, b) { return a - b; });
    var nextDates = [];
    // 按日筛选后再枚举时分，避免为闰日计划扫描数千万分钟。
    for (var checked = 0; checked < 366 * 32 && nextDates.length < 5; checked += 1, day.setDate(day.getDate() + 1)) {
      var dom = sets[2].has(day.getDate());
      var dow = sets[4].has(day.getDay());
      var eitherDay = !fields[2].startsWith('*') && !fields[4].startsWith('*');
      if (!sets[3].has(day.getMonth() + 1) || !(eitherDay ? dom || dow : dom && dow)) continue;
      for (var h = 0; h < hours.length && nextDates.length < 5; h += 1) {
        for (var m = 0; m < minutes.length && nextDates.length < 5; m += 1) {
          var date = new Date(day.getTime());
          date.setHours(hours[h], minutes[m], 0, 0);
          if (date > base && date.getHours() === hours[h] && date.getMinutes() === minutes[m]) nextDates.push(date);
        }
      }
    }
    if (nextDates.length < 5) throw new Error('未来 32 年内没有足够的有效触发日期，请检查日期组合。');
    var labels = ['分钟', '小时', '日', '月', '星期'];
    var description = fields.map(function (field, index) { return describeCronField(field, labels[index], bounds[index][0]); }).join('；');
    if (!fields[2].startsWith('*') && !fields[4].startsWith('*')) description += '；日与星期满足其一即可';
    return { description: description + '（浏览器本地时区，星期 0/7 为周日）', nextDates: nextDates };
  }

  function convertRadix(value, fromBase) {
    var base = Number(fromBase);
    if (![2, 8, 10, 16].includes(base)) throw new Error('请选择二、八、十或十六进制。');
    var source = String(value).trim();
    var negative = source.startsWith('-');
    source = source.replace(/^[+-]/, '');
    var prefix = source.match(/^0([box])/i);
    if (prefix) {
      if ({ b: 2, o: 8, x: 16 }[prefix[1].toLowerCase()] !== base) throw new Error('前缀与所选进制不一致。');
      source = source.slice(2);
    }
    var valid = { 2: /^[01]+$/, 8: /^[0-7]+$/, 10: /^\d+$/, 16: /^[\da-f]+$/i };
    if (!valid[base].test(source) || source.length > 10000) throw new Error('数字无效或超过 10000 位。');
    var number = BigInt(({ 2: '0b', 8: '0o', 10: '', 16: '0x' }[base]) + source);
    if (negative) number = -number;
    return { binary: number.toString(2), octal: number.toString(8), decimal: number.toString(10), hexadecimal: number.toString(16).toUpperCase() };
  }

  function convertStorageBytes(value, unit) {
    var units = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4, KB: 1000, MB: 1000 ** 2, GB: 1000 ** 3, TB: 1000 ** 4 };
    var source = String(value).trim();
    var number = Number(source);
    if (!Object.prototype.hasOwnProperty.call(units, unit) || !/^\d+(?:\.\d+)?$/.test(source) || !Number.isFinite(number) || number < 0) throw new Error('请输入非负容量和有效单位。');
    var bytes = number * units[unit];
    if (!Number.isFinite(bytes)) throw new Error('容量超出计算范围。');
    var conversions = {};
    Object.keys(units).forEach(function (name) { conversions[name] = bytes / units[name]; });
    return { bytes: bytes, conversions: conversions };
  }

  return {
    generatePassword: generatePassword,
    generateUuidV4: generateUuidV4,
    testRegex: testRegex,
    decodeJwt: decodeJwt,
    parseCron: parseCron,
    convertRadix: convertRadix,
    convertStorageBytes: convertStorageBytes,
    hashText: hashText,
    parseTimestamp: parseTimestamp,
    parseColor: parseColor,
    colorFormats: colorFormats,
    dateDifference: dateDifference
  };
}));
