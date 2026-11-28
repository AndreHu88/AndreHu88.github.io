(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.JackToolsCore = Object.assign(root.JackToolsCore || {}, api);
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function bytesToBinary(bytes) {
    var chunks = [];
    for (var index = 0; index < bytes.length; index += 8192) {
      chunks.push(String.fromCharCode.apply(null, bytes.subarray(index, index + 8192)));
    }
    return chunks.join('');
  }

  function utf8ToBase64(value) {
    return btoa(bytesToBinary(new TextEncoder().encode(String(value))));
  }

  function base64ToUtf8(value) {
    try {
      var normalized = String(value).replace(/\s+/g, '');
      var binary = atob(normalized);
      var bytes = Uint8Array.from(binary, function (character) { return character.charCodeAt(0); });
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (error) {
      throw new Error('请输入有效的 Base64 内容，并确认它编码的是 UTF-8 文本。');
    }
  }

  function countText(value) {
    var text = String(value);
    var characters = Array.from(text);
    var han = text.match(/\p{Script=Han}/gu) || [];
    var words = text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) || [];
    var readingUnits = han.length + words.length;
    return {
      characters: characters.length,
      charactersWithoutSpaces: characters.filter(function (character) { return !/\s/u.test(character); }).length,
      han: han.length,
      words: words.length,
      lines: text ? text.split(/\r\n|\r|\n/).length : 0,
      bytes: new TextEncoder().encode(text).length,
      readingMinutes: readingUnits ? Math.max(1, Math.ceil(readingUnits / 300)) : 0
    };
  }

  function encodeUrl(value, componentMode) {
    return componentMode ? encodeURIComponent(value) : encodeURI(value);
  }

  function decodeUrl(value, componentMode) {
    try {
      return componentMode ? decodeURIComponent(value) : decodeURI(value);
    } catch (error) {
      throw new Error('URL 解码失败，请检查百分号编码是否完整。');
    }
  }

  function formatJson(value, compact) {
    try {
      return JSON.stringify(JSON.parse(value), null, compact ? 0 : 2);
    } catch (error) {
      throw new Error('JSON 解析失败：' + error.message);
    }
  }

  function namingWords(value) {
    return String(value)
      .replace(/([a-z\d])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' ')
      .trim()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  }

  function convertCase(value, mode) {
    var text = String(value);
    if (mode === 'upper') return text.toLocaleUpperCase();
    if (mode === 'lower') return text.toLocaleLowerCase();
    if (mode === 'sentence') return text.toLocaleLowerCase().replace(/(^|[.!?。！？]\s*)(\p{L})/gu, function (_, prefix, letter) { return prefix + letter.toLocaleUpperCase(); });
    if (mode === 'title') return text.toLocaleLowerCase().replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, function (_, prefix, letter) { return prefix + letter.toLocaleUpperCase(); });
    var words = namingWords(text).map(function (word) { return word.toLocaleLowerCase(); });
    if (!words.length) return '';
    if (mode === 'snake') return words.join('_');
    if (mode === 'kebab') return words.join('-');
    var joined = words.map(function (word, index) {
      if (mode === 'camel' && index === 0) return word;
      return word.charAt(0).toLocaleUpperCase() + word.slice(1);
    }).join('');
    if (mode === 'pascal' || mode === 'camel') return joined;
    throw new Error('不支持这个转换格式。');
  }

  function cleanList(value, options) {
    var settings = options || {};
    var original = String(value).split(/\r\n|\r|\n/);
    var removedEmpty = 0;
    var removedDuplicates = 0;
    var seen = Object.create(null);
    var items = [];
    original.forEach(function (line) {
      var item = settings.trim ? line.trim() : line;
      if (settings.removeEmpty && !item) {
        removedEmpty += 1;
        return;
      }
      var key = settings.caseSensitive ? item : item.toLocaleLowerCase();
      if (settings.dedupe && Object.prototype.hasOwnProperty.call(seen, key)) {
        removedDuplicates += 1;
        return;
      }
      seen[key] = true;
      items.push(item);
    });
    if (settings.sort === 'asc' || settings.sort === 'desc') {
      items.sort(function (left, right) { return left.localeCompare(right, 'zh-CN', { numeric: true, sensitivity: settings.caseSensitive ? 'variant' : 'base' }); });
      if (settings.sort === 'desc') items.reverse();
    } else if (settings.sort === 'reverse') items.reverse();
    return { value: items.join('\n'), originalLines: original.length, lines: items.length, removedEmpty: removedEmpty, removedDuplicates: removedDuplicates };
  }

  function diffLines(leftText, rightText, options) {
    var left = String(leftText).replace(/\r\n|\r/g, '\n');
    var right = String(rightText).replace(/\r\n|\r/g, '\n');
    var before = left ? left.split('\n') : [];
    var after = right ? right.split('\n') : [];
    if ((before.length + 1) * (after.length + 1) > 4000000 || left.length + right.length > 1000000) throw new Error('文本过大，请分段对比（最多约 2000 × 2000 行）。');
    var normalize = function (line) { return options && options.ignoreWhitespace ? line.replace(/\s+/g, '') : line; };
    var beforeKeys = before.map(normalize);
    var afterKeys = after.map(normalize);
    var lengths = Array.from({ length: before.length + 1 }, function () { return new Uint32Array(after.length + 1); });
    for (var i = before.length - 1; i >= 0; i -= 1) {
      for (var j = after.length - 1; j >= 0; j -= 1) lengths[i][j] = beforeKeys[i] === afterKeys[j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
    }
    var ops = [];
    var counts = { added: 0, removed: 0, unchanged: 0 };
    i = 0; j = 0;
    while (i < before.length || j < after.length) {
      if (i < before.length && j < after.length && beforeKeys[i] === afterKeys[j]) {
        ops.push({ type: 'equal', text: before[i], oldLine: i + 1, newLine: j + 1 });
        i += 1; j += 1; counts.unchanged += 1;
      } else if (i < before.length && (j === after.length || lengths[i + 1][j] >= lengths[i][j + 1])) {
        ops.push({ type: 'delete', text: before[i], oldLine: i + 1, newLine: null });
        i += 1; counts.removed += 1;
      } else {
        ops.push({ type: 'insert', text: after[j], oldLine: null, newLine: j + 1 });
        j += 1; counts.added += 1;
      }
    }
    var unified = counts.added || counts.removed ? ['--- 原文', '+++ 新文', '@@ -' + (before.length ? 1 : 0) + ',' + before.length + ' +' + (after.length ? 1 : 0) + ',' + after.length + ' @@'].concat(ops.map(function (op) { return { equal: ' ', insert: '+', delete: '-' }[op.type] + op.text; })).join('\n') : '';
    return { ops: ops, counts: counts, unified: unified };
  }

  function formatChineseCopy(text, options) {
    var settings = Object.assign({ normalizePunctuation: false, trimTrailing: true, collapseBlankLines: true }, options);
    var changes = { spaces: 0, punctuation: 0, trailingSpaces: 0, blankLines: 0 };
    var value = String(text).replace(/\r\n|\r/g, '\n');
    value = value.replace(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])([A-Za-z0-9])/gu, function (_, cjk, ascii) {
      changes.spaces += 1;
      return cjk + ' ' + ascii;
    });
    value = value.replace(/([A-Za-z0-9])([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/gu, function (_, ascii, cjk) {
      changes.spaces += 1;
      return ascii + ' ' + cjk;
    });
    if (settings.normalizePunctuation) {
      var punctuation = { '，': ',', '。': '.', '！': '!', '？': '?', '：': ':', '；': ';', '（': '(', '）': ')', '“': '"', '”': '"', '‘': "'", '’': "'", '　': ' ' };
      value = value.replace(/[，。！？：；（）“”‘’　]/g, function (character) { changes.punctuation += 1; return punctuation[character]; });
    }
    if (settings.trimTrailing) value = value.replace(/[\t ]+$/gm, function (spaces) { changes.trailingSpaces += spaces.length; return ''; });
    if (settings.collapseBlankLines) value = value.replace(/\n{3,}/g, function (lines) { changes.blankLines += lines.length - 2; return '\n\n'; });
    return { value: value, changes: changes, changeCount: Object.values(changes).reduce(function (sum, count) { return sum + count; }, 0) };
  }

  function escapeMarkdownHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]; });
  }

  function renderMarkdownInline(source) {
    var fragments = [];
    // 所有占位符都在用户输入转义后创建，代码与链接不会再参与格式替换。
    function save(html) { fragments.push(html); return '\u0000' + (fragments.length - 1) + '\u0000'; }
    var value = source.replace(/`([^`]+)`/g, function (_, code) { return save('<code>' + code + '</code>'); });
    value = value.replace(/\[([^\]\n]+)\]\(([^\s()]*(?:\([^\s()]*\)[^\s()]*)?)\)/g, function (_, label, href) {
      if (!/^(https?:\/\/|mailto:|#)/i.test(href)) return label;
      return save('<a href="' + href + '" rel="noopener noreferrer">' + label + '</a>');
    });
    value = value.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_\n]+)__/g, '<strong>$1</strong>')
      .replace(/~~([^~\n]+)~~/g, '<del>$1</del>').replace(/\*([^*\n]+)\*/g, '<em>$1</em>').replace(/\b_([^_\n]+)_\b/g, '<em>$1</em>');
    // 反向展开可恢复包含行内代码的链接标签。
    for (var index = fragments.length - 1; index >= 0; index -= 1) value = value.split('\u0000' + index + '\u0000').join(fragments[index]);
    return value;
  }

  function markdownTableCells(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (cell) { return cell.trim(); });
  }

  function renderMarkdownTable(lines, start) {
    var headers = markdownTableCells(lines[start]);
    var alignments = markdownTableCells(lines[start + 1]);
    var rows = [];
    var index = start + 2;
    while (index < lines.length && lines[index].includes('|') && lines[index].trim()) { rows.push(markdownTableCells(lines[index])); index += 1; }
    function row(cells, tag) {
      return '<tr>' + headers.map(function (_, column) {
        var alignment = alignments[column] || '';
        var align = alignment.startsWith(':') && alignment.endsWith(':') ? 'center' : alignment.endsWith(':') ? 'right' : 'left';
        return '<' + tag + ' style="text-align:' + align + '">' + renderMarkdownInline(cells[column] || '') + '</' + tag + '>';
      }).join('') + '</tr>';
    }
    return { html: '<table><thead>' + row(headers, 'th') + '</thead><tbody>' + rows.map(function (cells) { return row(cells, 'td'); }).join('') + '</tbody></table>', next: index };
  }

  function renderMarkdownSafe(markdown) {
    var source = String(markdown);
    if (source.length > 200000) throw new Error('Markdown 请限制在 200000 字以内。');
    var lines = escapeMarkdownHtml(source.replace(/\u0000/g, '').replace(/\r\n|\r/g, '\n')).split('\n');
    var html = [];
    var paragraph = [];
    function flush() { if (paragraph.length) { html.push('<p>' + renderMarkdownInline(paragraph.join('\n')) + '</p>'); paragraph = []; } }
    for (var index = 0; index < lines.length; index += 1) {
      var line = lines[index];
      var fence = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
      if (fence) {
        flush(); var code = []; var marker = fence[1][0]; var size = fence[1].length;
        while (++index < lines.length) {
          if (new RegExp('^\\s*' + marker + '{' + size + ',}\\s*$').test(lines[index])) break;
          code.push(lines[index]);
        }
        html.push('<pre><code>' + code.join('\n') + '</code></pre>'); continue;
      }
      if (!line.trim()) { flush(); continue; }
      var heading = line.match(/^(#{1,4})\s+(.+?)(?:\s+#+)?$/);
      if (heading) { flush(); html.push('<h' + heading[1].length + '>' + renderMarkdownInline(heading[2]) + '</h' + heading[1].length + '>'); continue; }
      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { flush(); html.push('<hr>'); continue; }
      if (line.includes('|') && index + 1 < lines.length && /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[index + 1])) {
        flush(); var table = renderMarkdownTable(lines, index); html.push(table.html); index = table.next - 1; continue;
      }
      if (/^\s*&gt;\s?/.test(line)) {
        flush(); var quotes = [];
        while (index < lines.length && /^\s*&gt;\s?/.test(lines[index])) { quotes.push(renderMarkdownInline(lines[index].replace(/^\s*&gt;\s?/, ''))); index += 1; }
        index -= 1; html.push('<blockquote><p>' + quotes.join('<br>') + '</p></blockquote>'); continue;
      }
      var list = line.match(/^\s*(?:([-+*])|(\d+)\.)\s+(.+)$/);
      if (list) {
        flush(); var ordered = !!list[2]; var items = []; var start = list[2];
        while (index < lines.length) {
          var item = lines[index].match(/^\s*(?:([-+*])|(\d+)\.)\s+(.+)$/);
          if (!item || !!item[2] !== ordered) break;
          items.push('<li>' + renderMarkdownInline(item[3]) + '</li>'); index += 1;
        }
        index -= 1; var tag = ordered ? 'ol' : 'ul';
        html.push('<' + tag + (ordered ? ' start="' + Number(start) + '"' : '') + '>' + items.join('') + '</' + tag + '>'); continue;
      }
      paragraph.push(line);
    }
    flush();
    return html.join('\n');
  }

  return {
    diffLines: diffLines,
    formatChineseCopy: formatChineseCopy,
    renderMarkdownSafe: renderMarkdownSafe,
    utf8ToBase64: utf8ToBase64,
    base64ToUtf8: base64ToUtf8,
    countText: countText,
    encodeUrl: encodeUrl,
    decodeUrl: decodeUrl,
    formatJson: formatJson,
    convertCase: convertCase,
    cleanList: cleanList
  };
}));
