const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const developer = require('../assets/js/tool-developer.js');
const text = require('../assets/js/tool-text.js');

function bytes(count) { return randomBytes(count); }
function jwt(payload, header = { alg: 'none', typ: 'JWT' }) {
  return [header, payload].map((value) => Buffer.from(JSON.stringify(value)).toString('base64url')).join('.') + '.';
}

test('password defaults guarantee selected sets and report constrained Shannon entropy', () => {
  for (let index = 0; index < 25; index += 1) {
    const result = developer.generatePassword({ length: 20 }, bytes);
    assert.equal(result.password.length, 20);
    for (const pattern of [/[A-Z]/, /[a-z]/, /\d/, /[^\w]/]) assert.match(result.password, pattern);
    assert.ok(result.entropyBits > 120 && result.entropyBits < 20 * Math.log2(result.charsetSize));
    assert.equal(result.strength, '很强');
  }
});

test('password supports limits, single sets, ambiguous exclusions and deterministic random sources', () => {
  const options = { uppercase: false, lowercase: false, symbols: false, digits: true, excludeAmbiguous: true };
  const result = developer.generatePassword({ ...options, length: 6 }, (count) => new Uint8Array(count).fill(2));
  assert.equal(result.password, '444444');
  assert.equal(result.entropyBits, 18);
  assert.equal(result.strength, '弱');
  assert.equal(developer.generatePassword({ ...options, length: 128 }, bytes).password.length, 128);
  assert.doesNotMatch(developer.generatePassword({ length: 128, excludeAmbiguous: true }, bytes).password, /[0O1lI]/);
  for (const length of [5, 129, 6.2, NaN]) assert.throws(() => developer.generatePassword({ length }, bytes));
  assert.throws(() => developer.generatePassword({ uppercase: false, lowercase: false, digits: false, symbols: false }, bytes));
  assert.throws(() => developer.generatePassword(options, () => []), /随机源/);
  assert.throws(() => developer.generatePassword(options, (count) => Array(count).fill(256)), /随机源/);
  assert.throws(() => developer.generatePassword({ ...options, excludeAmbiguous: false }, (count) => new Uint8Array(count).fill(255)), /随机源/);
  assert.throws(() => developer.generatePassword({ length: 6 }, (count) => new Uint8Array(count)), /随机源/);
});

test('UUID v4 sets the version and RFC variant and respects batch boundaries', () => {
  const fixed = developer.generateUuidV4(1, (count) => new Uint8Array(count));
  assert.deepEqual(fixed, ['00000000-0000-4000-8000-000000000000']);
  const generated = developer.generateUuidV4(50, bytes);
  assert.equal(generated.length, 50);
  assert.equal(new Set(generated).size, 50);
  generated.forEach((uuid) => assert.match(uuid, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/));
  for (const count of [0, 51, 2.5, 'bad']) assert.throws(() => developer.generateUuidV4(count, bytes));
});

test('regex captures groups, named groups, segments and JavaScript replacement semantics', () => {
  const result = developer.testRegex('(?<word>[a-z]+)-(\\d+)', 'g', '<abc-12> def-34', '$2:$<word>');
  assert.equal(result.count, 2);
  assert.deepEqual(result.matches[0], { index: 1, value: 'abc-12', groups: ['abc', '12'], namedGroups: { word: 'abc' } });
  assert.equal(result.segments.map((part) => part.text).join(''), '<abc-12> def-34');
  assert.equal(result.segments.filter((part) => part.matched).length, 2);
  assert.equal(result.replacement, '<12:abc> 34:def');
  assert.equal(developer.testRegex('a', '', 'aaa').count, 1);
  assert.equal(developer.testRegex('z', 'g', 'aaa').count, 0);
  assert.equal(developer.testRegex('a', 'im', 'A').count, 1);
  assert.equal(developer.testRegex('a', '', '').replacement, null);
});

test('regex advances zero-length Unicode matches and rejects invalid or oversized inputs', () => {
  assert.equal(developer.testRegex('(?:)', 'gu', '😀a').count, 3);
  assert.equal(developer.testRegex('^|$', 'g', 'abc').count, 2);
  assert.equal(developer.testRegex('a*', 'g', '').count, 1);
  for (const flags of ['gg', 'x', 'uv', 'g;']) assert.throws(() => developer.testRegex('x', flags, 'x'));
  assert.throws(() => developer.testRegex('[', '', 'x'));
  assert.throws(() => developer.testRegex('.', 'g', 'a'.repeat(100001)));
  assert.throws(() => developer.testRegex('a'.repeat(2001), '', 'x'));
  assert.throws(() => developer.testRegex('.', 'g', 'a'.repeat(10001)), /10000/);
});

test('JWT decodes UTF-8 header and payload and renders all NumericDate fields', () => {
  const result = developer.decodeJwt(jwt({ name: '张三😀', iat: 0, nbf: 1, exp: 2 }));
  assert.equal(result.payload.name, '张三😀');
  assert.equal(JSON.parse(result.headerJson).alg, 'none');
  assert.equal(JSON.parse(result.payloadJson).name, '张三😀');
  assert.equal(result.timestamps.iat.iso, '1970-01-01T00:00:00.000Z');
  assert.ok(result.timestamps.exp.local);
  assert.equal(result.status, 'expired');
  assert.equal(developer.decodeJwt(jwt({ exp: Date.now() / 1000 + 3600 })).status, 'active');
  assert.equal(developer.decodeJwt(jwt({ nbf: Date.now() / 1000 + 3600 })).status, 'not-yet-active');
  assert.equal(developer.decodeJwt(jwt({})).status, 'active');
});

test('JWT rejects malformed tokens, bad UTF-8, invalid JSON and invalid dates', () => {
  for (const token of ['', 'a.b', 'a.b.c.d', 'a.@@.', '====.e30.', '_w.e30.', 'e30.bm90IGpzb24.', 'e30.W10.', 'e30.bnVsbA.', 'e30.e30.!!']) assert.throws(() => developer.decodeJwt(token));
  assert.throws(() => developer.decodeJwt(jwt({ exp: '100' })));
  assert.throws(() => developer.decodeJwt(jwt({ iat: 1e100 })));
});

test('Cron handles steps, ranges, lists, local time and exclusive base time', () => {
  const base = new Date(2026, 0, 5, 9, 0, 0);
  const result = developer.parseCron('*/15 9-10 * * 1-5', base);
  assert.deepEqual(result.nextDates.map((date) => [date.getHours(), date.getMinutes()]), [[9, 15], [9, 30], [9, 45], [10, 0], [10, 15]]);
  assert.match(result.description, /每隔 15 分钟/);
  assert.match(result.description, /本地时区/);
  const list = developer.parseCron('0,30 10 * * *', base);
  assert.equal(list.nextDates[0].getMinutes(), 0);
  assert.equal(list.nextDates[1].getMinutes(), 30);
  assert.equal(developer.parseCron('* * * * *', new Date(2026, 0, 5, 9, 0, 59)).nextDates[0].getMinutes(), 1);
});

test('Cron supports leap days, Sunday aliases and OR semantics of restricted day fields', () => {
  const leap = developer.parseCron('0 0 29 2 *', new Date(2025, 0, 1));
  assert.deepEqual(leap.nextDates.map((date) => date.getFullYear()), [2028, 2032, 2036, 2040, 2044]);
  const base = new Date(2026, 0, 1);
  assert.deepEqual(developer.parseCron('0 0 * * 0', base).nextDates, developer.parseCron('0 0 * * 7', base).nextDates);
  const either = developer.parseCron('0 0 2 * 1', base);
  assert.equal(either.nextDates[0].getDate(), 2);
  assert.equal(either.nextDates[1].getDay(), 1);
  assert.match(either.description, /满足其一/);
  const century = developer.parseCron('0 0 29 2 *', new Date(2096, 2, 1));
  assert.equal(century.nextDates[0].getFullYear(), 2104);
});

test('Cron rejects malformed fields, invalid steps, impossible dates and invalid base dates', () => {
  for (const expression of ['* * * *', '* * * * * *', '60 * * * *', '* 24 * * *', '* * 0 * *', '* * * 13 *', '* * * * 8', '*/0 * * * *', '*/61 * * * *', '8-2 * * * *', '1,,2 * * * *', '* * L * *', '0 0 31 2 *', '1/ * * * *']) assert.throws(() => developer.parseCron(expression, new Date(2026, 0, 1)), expression);
  assert.throws(() => developer.parseCron('* * * * *', 'bad'));
});

test('radix uses BigInt for huge integers, prefixes, signs and zero', () => {
  assert.deepEqual(developer.convertRadix('255', 10), { binary: '11111111', octal: '377', decimal: '255', hexadecimal: 'FF' });
  assert.equal(developer.convertRadix('-0xFF', 16).decimal, '-255');
  assert.equal(developer.convertRadix('+0b101', 2).decimal, '5');
  assert.equal(developer.convertRadix('0o777', 8).decimal, '511');
  assert.equal(developer.convertRadix('0XABCDEF', 16).hexadecimal, 'ABCDEF');
  assert.equal(developer.convertRadix('-0', 10).decimal, '0');
  assert.equal(developer.convertRadix('9007199254740993123456789', 10).decimal, '9007199254740993123456789');
  for (const [value, base] of [['', 10], ['2', 2], ['8', 8], ['1.5', 10], ['FF', 10], ['0xFF', 2], ['1', 3], ['--1', 10], ['0b', 2], ['a'.repeat(10001), 16]]) assert.throws(() => developer.convertRadix(value, base));
});

test('storage converts IEC and SI units, zero, fractions and rejects bad values', () => {
  assert.equal(developer.convertStorageBytes('1', 'KiB').bytes, 1024);
  assert.equal(developer.convertStorageBytes('1', 'KB').bytes, 1000);
  assert.equal(developer.convertStorageBytes('1.5', 'GiB').conversions.MiB, 1536);
  assert.equal(developer.convertStorageBytes('1', 'TB').conversions.GB, 1000);
  assert.equal(developer.convertStorageBytes('1', 'TiB').conversions.GiB, 1024);
  assert.equal(developer.convertStorageBytes('0', 'B').bytes, 0);
  for (const [value, unit] of [['', 'B'], ['-1', 'B'], ['Infinity', 'B'], ['abc', 'B'], ['1', 'mb'], ['1', 'toString'], ['9'.repeat(309), 'TB']]) assert.throws(() => developer.convertStorageBytes(value, unit));
});

test('line diff reports replacements, counts, line numbers and unified text', () => {
  const result = text.diffLines('a\nb\nc', 'a\nx\nc\nd');
  assert.deepEqual(result.counts, { added: 2, removed: 1, unchanged: 2 });
  assert.deepEqual(result.ops.map((op) => op.type), ['equal', 'delete', 'insert', 'equal', 'insert']);
  assert.deepEqual(result.ops[1], { type: 'delete', text: 'b', oldLine: 2, newLine: null });
  assert.match(result.unified, /@@ -1,3 \+1,4 @@/);
  assert.match(result.unified, /\n-b\n\+x/);
  assert.equal(text.diffLines('a', 'a').unified, '');
});

test('line diff handles empty text, duplicate lines, whitespace, CRLF and size limits', () => {
  assert.deepEqual(text.diffLines('', '').ops, []);
  assert.deepEqual(text.diffLines('', 'a\nb').counts, { added: 2, removed: 0, unchanged: 0 });
  assert.deepEqual(text.diffLines('a', '').counts, { added: 0, removed: 1, unchanged: 0 });
  assert.deepEqual(text.diffLines('a\na\nb', 'a\nb').counts, { added: 0, removed: 1, unchanged: 2 });
  assert.equal(text.diffLines('a\r\nb', 'a\nb').counts.unchanged, 2);
  assert.equal(text.diffLines(' a b ', 'ab', { ignoreWhitespace: true }).counts.unchanged, 1);
  assert.equal(text.diffLines(' a ', 'a').counts.removed, 1);
  assert.equal(text.diffLines('a\n', 'a').counts.removed, 1);
  assert.throws(() => text.diffLines('a\n'.repeat(2000), 'b\n'.repeat(2000)), /文本过大/);
});

test('Chinese copy inserts all adjacent CJK/ASCII boundaries and reports changes', () => {
  const result = text.formatChineseCopy('中A文与123数字 Test测试  \n\n\n\n尾部\t');
  assert.equal(result.value, '中 A 文与 123 数字 Test 测试\n\n尾部');
  assert.deepEqual(result.changes, { spaces: 5, punctuation: 0, trailingSpaces: 3, blankLines: 2 });
  assert.equal(result.changeCount, 10);
  assert.equal(text.formatChineseCopy(result.value).changeCount, 0);
  assert.equal(text.formatChineseCopy('中文，English。123').value, '中文，English。123');
  assert.equal(text.formatChineseCopy('').value, '');
});

test('Chinese copy optionally normalizes quotes and punctuation and preserves selected whitespace', () => {
  assert.equal(text.formatChineseCopy('“中文”，（测试）！‘好’？：；。', { normalizePunctuation: true }).value, '"中文",(测试)!\'好\'?:;.');
  const preserved = '中文  \n\n\nEnglish\t';
  assert.equal(text.formatChineseCopy(preserved, { trimTrailing: false, collapseBlankLines: false }).value, preserved);
  assert.equal(text.formatChineseCopy('a\r\nb').value, 'a\nb');
});

test('Markdown renders headings, emphasis, code, fences, blockquotes and lists', () => {
  const html = text.renderMarkdownSafe('# One\n## Two\n### Three\n#### Four\n\n**bold** *italic* ~~gone~~ `a < b`\n\n> quote\n> next\n\n- a\n- b\n\n3. three\n4. four\n\n---\n\n```js\n<script>alert(1)</script>\n```');
  for (const fragment of ['<h1>One</h1>', '<h2>Two</h2>', '<h3>Three</h3>', '<h4>Four</h4>', '<strong>bold</strong>', '<em>italic</em>', '<del>gone</del>', '<code>a &lt; b</code>', '<blockquote><p>quote<br>next</p></blockquote>', '<ul><li>a</li><li>b</li></ul>', '<ol start="3"><li>three</li><li>four</li></ol>', '<hr>', '<pre><code>&lt;script&gt;alert(1)&lt;/script&gt;</code></pre>']) assert.ok(html.includes(fragment), fragment);
  assert.equal(text.renderMarkdownSafe(''), '');
  assert.match(text.renderMarkdownSafe('```\n**literal**'), /<code>\*\*literal\*\*<\/code>/);
  assert.match(text.renderMarkdownSafe('~~~\nhello\n~~~'), /<code>hello<\/code>/);
});

test('Markdown supports pipe tables and safe HTTP, HTTPS, mailto and anchor links', () => {
  const html = text.renderMarkdownSafe('| A | B |\n| :--- | ---: |\n| **x** | y |\n\n[web](https://example.com/a?q=1&x=2) [mail](mailto:a@example.com) [jump](#one) [http](http://example.com)');
  assert.match(html, /<table><thead>/);
  assert.match(html, /<th style="text-align:right">B<\/th>/);
  assert.match(html, /<td style="text-align:left"><strong>x<\/strong><\/td>/);
  assert.match(html, /href="https:\/\/example.com\/a\?q=1&amp;x=2"/);
  assert.match(html, /href="mailto:a@example.com"/);
  assert.match(html, /href="#one"/);
  assert.match(html, /href="http:\/\/example.com"/);
});

test('Markdown escapes raw HTML, blocks unsafe protocols and keeps code literal', () => {
  const attacks = [
    '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<svg/onload=alert(1)>',
    '[click](javascript:alert(1))', '[click](JaVaScRiPt:alert(1))', '[click](data:text/html;base64,xxx)',
    '[click](vbscript:evil)', '[click](//evil.example)', '[click](javascript&#58;alert(1))',
    '[x](https://example.com/"onmouseover="alert)', '![x](javascript:evil)', '\u00000\u0000<script>x</script>'
  ];
  for (const attack of attacks) {
    const html = text.renderMarkdownSafe(attack);
    assert.doesNotMatch(html, /<(script|img|svg|iframe|object|style)\b/i, attack);
    assert.doesNotMatch(html, /href="(?:javascript|data|vbscript|\/\/)/i, attack);
    assert.doesNotMatch(html, /"\s+on\w+=/i, attack);
  }
  assert.equal(text.renderMarkdownSafe('`**bold** [x](https://example.com)`'), '<p><code>**bold** [x](https://example.com)</code></p>');
  assert.match(text.renderMarkdownSafe('&lt;script&gt;'), /&amp;lt;script&amp;gt;/);
  assert.throws(() => text.renderMarkdownSafe('x'.repeat(200001)), /200000/);
});

// 使用实际 Liquid 表单分支中的控件名，检查模块、提交、实时更新、复制与重置的连接。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');

function toolPage(slug, values = {}, environment = {}) {
  const module = ['mortgage-prepayment', 'fire-calculator', 'portfolio-rebalance'].includes(slug) ? 'finance' : ['tdee-calculator', 'sleep-cycle', 'pomodoro-timer', 'image-watermark'].includes(slug) ? 'life' : ['text-diff', 'copy-formatter', 'markdown-preview'].includes(slug) ? 'text' : 'developer';
  const markup = fs.readFileSync(path.join(root, `_includes/tool-forms/${module}.html`), 'utf8').split(`{% when '${slug}' %}`)[1].split(/{% (?:when|endcase)/)[0];
  const elements = { length: 0 };
  const fieldListeners = {};
  for (const match of markup.matchAll(/<(input|textarea|select)\b([^>]*\bname="([^"]+)"[^>]*)>([\s\S]*?)(?=<input|<textarea|<select|$)/g)) {
    const [, tag, attributes, name, rest] = match;
    let value = (attributes.match(/\bvalue="([^"]*)"/) || [])[1] || '';
    if (tag === 'select') {
      const options = [...rest.split('</select>')[0].matchAll(/<option([^>]*)>([^<]*)<\/option>/g)];
      const selected = options.find((option) => /selected/.test(option[1])) || options[0];
      value = selected ? (selected[1].match(/value="([^"]*)"/) || [null, selected[2]])[1] : '';
    }
    elements[name] = { value, checked: /\bchecked\b/.test(attributes), files: [], removeAttribute() {}, setAttribute() {}, addEventListener(event, handler) { ((fieldListeners[name] ||= {})[event] ||= []).push(handler); } };
    elements.length += 1;
  }
  for (const [name, value] of Object.entries(values)) {
    assert.ok(elements[name], `No ${name} control on ${slug}`);
    if (typeof value === 'boolean') elements[name].checked = value;
    else elements[name].value = value;
  }
  const classList = { add() {}, remove() {}, toggle() {} };
  const result = { innerHTML: '', innerText: '', classList, setAttribute() {}, querySelector(selector) { return environment.resultNodes?.[selector] || null; } };
  const status = { textContent: '', classList };
  const listeners = {};
  const copyListeners = {};
  const copy = { hidden: true, addEventListener(event, handler) { copyListeners[event] = handler; } };
  const form = { elements, checkValidity() { return environment.valid !== false; }, querySelector(selector) { return environment.formNodes?.[selector] || null; }, querySelectorAll(selector) { return environment.formRows?.[selector] || []; }, addEventListener(event, handler) { (listeners[event] ||= []).push(handler); } };
  const page = {
    getAttribute() { return slug; },
    querySelector(selector) { return { '[data-tool-form]': form, '[data-tool-result]': result, '[data-copy-result]': copy, '[data-tool-form-status]': status }[selector] || environment.pageNodes?.[selector] || null; },
    querySelectorAll() { return []; }
  };
  const timers = new Map();
  const intervals = new Map();
  const windowListeners = {};
  const documentListeners = {};
  let timerId = 0;
  let workerTerminations = 0;
  let copied = '';
  const blobs = new Map();
  let nextBlobId = 0;
  class TestBlob { constructor(parts) { this.source = parts.join(''); } }
  class TestWorker {
    constructor(url) { this.script = blobs.get(url).source; }
    terminate() { workerTerminations += 1; }
    postMessage(args) {
      if (environment.stalledWorker) return;
      const scope = { postMessage: (data) => this.onmessage({ data }) };
      vm.runInNewContext(this.script, scope);
      scope.onmessage({ data: args });
    }
  }
  const window = {
    JackToolsCore: {},
    addEventListener(event, handler) { windowListeners[event] = handler; },
    setInterval(callback) { const id = ++timerId; intervals.set(id, callback); return id; },
    clearInterval(id) { intervals.delete(id); },
    setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, delay }); return id; },
    clearTimeout(id) { timers.delete(id); }
  };
  if (environment.AudioContext) window.AudioContext = environment.AudioContext;
  if (environment.createImageBitmap) window.createImageBitmap = environment.createImageBitmap;
  const context = vm.createContext({
    window, document: { title: '工具', querySelector() { return page; }, addEventListener(event, handler) { documentListeners[event] = handler; }, createElement(tag) { return environment.createElement?.(tag); } },
    Date: environment.Date || Date, createImageBitmap: environment.createImageBitmap,
    TextEncoder, TextDecoder, Uint8Array, atob, btoa, crypto: require('node:crypto').webcrypto,
    navigator: { clipboard: { async writeText(value) { copied = value; } } }, Blob: TestBlob, Worker: environment.noWorker ? undefined : TestWorker,
    URL: { createObjectURL(blob) { const url = 'blob:' + nextBlobId++; blobs.set(url, blob); return url; }, revokeObjectURL(url) { blobs.delete(url); } }
  });
  // 模拟浏览器 UMD 分支：不存在 require/module，各模块必须注册到共享对象。
  context.JackToolsCore = window.JackToolsCore;
  for (const file of ['tool-core', `tool-${module}`]) vm.runInContext(fs.readFileSync(path.join(root, `assets/js/${file}.js`), 'utf8'), context);
  window.JackToolsCore = context.JackToolsCore;
  vm.runInContext(fs.readFileSync(path.join(root, 'assets/js/tool-app.js'), 'utf8'), context);
  async function settle() { await new Promise((resolve) => setImmediate(resolve)); }
  return {
    result, status, copy, elements, document: context.document, intervals, blobs,
    async fieldChange(name) { for (const handler of fieldListeners[name]?.change || []) handler(); await settle(); },
    async change(name) { for (const handler of listeners.change || []) handler({ target: elements[name] }); await settle(); },
    tick() { for (const callback of [...intervals.values()]) callback(); },
    hide() { windowListeners.pagehide?.(); },
    visible() { documentListeners.visibilitychange?.(); },
    async submit(action = 'calculate') { listeners.submit.forEach((handler) => handler({ preventDefault() {}, submitter: { value: action } })); await settle(); },
    async input(name) { listeners.input.forEach((handler) => handler({ target: elements[name] })); await this.flush(250); },
    async flush(delay) {
      for (const [id, timer] of [...timers]) if (timer.delay === delay) { timers.delete(id); timer.callback(); }
      await settle();
    },
    async reset() { listeners.reset.forEach((handler) => handler()); await this.flush(0); },
    async copyResult() { copyListeners.click(); await settle(); return copied; },
    workerTerminations() { return workerTerminations; }
  };
}

test('password and UUID page submits actual form controls and copies generated results', async () => {
  const page = toolPage('password-uuid', { passwordLength: '12', count: '2' });
  await page.submit('password');
  assert.match(page.result.innerHTML, /熵值/);
  assert.equal(page.result._copyValue.length, 12);
  assert.equal(await page.copyResult(), page.result._copyValue);
  await page.submit('uuid');
  assert.equal(page.result._copyValue.split('\n').length, 2);
  await page.reset();
  assert.equal(page.copy.hidden, true);
  page.elements.passwordLength.value = '5';
  await page.submit('password');
  assert.match(page.status.textContent, /6–128/);
});

test('regex page runs Worker, escapes highlights, previews replacements and reports errors', async () => {
  const page = toolPage('regex-tester', { pattern: '(foo)', source: '<foo>', replacement: '$1!', replaceEnabled: true });
  await page.submit();
  assert.match(page.result.innerHTML, /regex-match/);
  assert.match(page.result.innerHTML, /&lt;/);
  assert.equal(page.result._copyValue, '<foo!>');
  assert.equal(page.workerTerminations(), 1);
  page.elements.pattern.value = '[';
  await page.input('pattern');
  assert.match(page.status.textContent, /正则表达式无效/);
  assert.equal(page.copy.hidden, true);
  await page.reset();
  assert.equal(page.status.textContent, '');
});

test('JWT page shows decoded JSON, timestamp status and malformed input errors', async () => {
  const page = toolPage('jwt-decoder', { source: jwt({ name: '<script>', exp: 1 }) });
  await page.submit();
  assert.match(page.result.innerHTML, /已过期/);
  assert.match(page.result.innerHTML, /&lt;script&gt;/);
  assert.match(await page.copyResult(), /Header\n/);
  page.elements.source.value = 'invalid';
  await page.submit();
  assert.match(page.status.textContent, /三段式/);
});

test('Cron and radix pages display next dates and preserve large integer output', async () => {
  const cron = toolPage('cron-parser', { source: '*/15 * * * *', baseDate: '2026-01-01T09:00' });
  await cron.submit();
  assert.match(cron.result.innerHTML, /未来触发时间/);
  assert.equal(cron.result._copyValue.split('\n').length, 6);
  const radix = toolPage('radix-converter', { source: '9007199254740993123456789', fromBase: '10', storageValue: '1.5', unit: 'GiB' });
  await radix.submit('radix');
  assert.match(radix.result._copyValue, /9007199254740993123456789/);
  await radix.submit('storage');
  assert.match(radix.result._copyValue, /MiB: 1536\n/);
  radix.elements.source.value = 'no';
  await radix.submit('radix');
  assert.match(radix.status.textContent, /数字无效/);
});

test('diff and copy formatter pages render safe rows and copy the intended text', async () => {
  const diff = toolPage('text-diff', { leftText: 'a\n<script>', rightText: 'a\n<img>' });
  await diff.submit();
  assert.match(diff.result.innerHTML, /diff-row--delete/);
  assert.match(diff.result.innerHTML, /diff-row--insert/);
  assert.doesNotMatch(diff.result.innerHTML, /<script>|<img>/);
  assert.match(await diff.copyResult(), /\n-<script>\n\+<img>/);
  const formatter = toolPage('copy-formatter', { source: '中文English  \n\n\n尾部' });
  await formatter.submit();
  assert.equal(await formatter.copyResult(), '中文 English\n\n尾部');
});

test('Markdown page updates live, escapes HTML, exposes source, copies and resets', async () => {
  const page = toolPage('markdown-preview', { source: '# Heading\n\n<script>evil</script>\n\n[x](javascript:evil)' });
  await page.input('source');
  assert.match(page.result.innerHTML, /<div class="markdown-preview"/);
  assert.match(page.result.innerHTML, /<h1>Heading<\/h1>/);
  assert.match(page.result.innerHTML, /HTML 源码/);
  assert.doesNotMatch(page.result.innerHTML, /<script>|href="javascript:/);
  assert.equal(await page.copyResult(), '<h1>Heading</h1>\n<p>&lt;script&gt;evil&lt;/script&gt;</p>\n<p>x</p>');
  await page.reset();
  assert.equal(page.copy.hidden, true);
  assert.match(page.result.innerHTML, /填写左侧内容/);
});

test('regex Worker timeout terminates work and reset cancels pending previews', async () => {
  const page = toolPage('regex-tester', { source: 'aaa' }, { stalledWorker: true });
  await page.submit();
  await page.flush(800);
  assert.match(page.status.textContent, /超过 800 毫秒/);
  assert.equal(page.workerTerminations(), 1);
  assert.equal(page.copy.hidden, true);
  await page.submit();
  await page.reset();
  await page.flush(800);
  assert.equal(page.workerTerminations(), 2);
  assert.equal(page.status.textContent, '');
  const unsupported = toolPage('regex-tester', {}, { noWorker: true });
  await unsupported.submit();
  assert.match(unsupported.status.textContent, /不支持隔离/);
});

test('hub keeps search, category counts, empty state and clear action synchronized', () => {
  const handlers = {};
  const input = { value: '', addEventListener(event, handler) { handlers.search = handler; }, focus() { this.focused = true; } };
  const status = { textContent: '' };
  const empty = { hidden: true };
  const categories = ['developer', 'text', 'finance', 'life', 'datetime', 'media-fun'];
  const cards = categories.map((category) => ({
    hidden: false,
    getAttribute(name) { return name === 'data-tool-category' ? category : category === 'developer' ? '强密码 UUID' : category; }
  }));
  const sections = categories.map((category, index) => ({
    hidden: false, count: { textContent: '1 个工具' }, scrolled: false,
    querySelectorAll() { return [cards[index]]; }, querySelector() { return this.count; }, scrollIntoView() { this.scrolled = true; }
  }));
  const buttons = ['all', ...categories].map((category) => {
    const button = { attributes: {}, classList: { toggle() {} }, getAttribute() { return category; }, setAttribute(name, value) { this.attributes[name] = value; }, addEventListener(event, handler) { this.click = handler; } };
    return button;
  });
  const clear = { addEventListener(event, handler) { handlers.clear = handler; } };
  const hub = {
    querySelector(selector) {
      const surfaces = { '[data-tool-search-input]': input, '[data-tool-filter-status]': status, '[data-tools-empty]': empty, '[data-tools-clear]': clear };
      if (surfaces[selector]) return surfaces[selector];
      const category = selector.match(/data-tool-section="([^"]+)"/);
      return category ? sections[categories.indexOf(category[1])] : null;
    },
    querySelectorAll(selector) { return selector === '[data-tool-filter]' ? buttons : sections; }
  };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/js/tools-hub.js'), 'utf8'), {
    document: { querySelector() { return hub; } }, window: { matchMedia() { return { matches: true }; } }
  });
  buttons[1].click();
  assert.equal(status.textContent, '找到 1 个工具');
  assert.equal(buttons[1].attributes['aria-pressed'], 'true');
  assert.equal(sections[0].scrolled, true);
  assert.equal(sections[1].hidden, true);
  assert.equal(sections[1].count.textContent, '0 个工具');
  input.value = 'no-match'; handlers.search();
  assert.equal(status.textContent, '没有匹配的工具');
  assert.equal(empty.hidden, false);
  handlers.clear();
  assert.equal(input.value, '');
  assert.equal(input.focused, true);
  assert.equal(status.textContent, '找到 6 个工具');
  assert.equal(empty.hidden, true);
  assert.ok(sections.every((section) => section.count.textContent === '1 个工具' && !section.hidden));
});

const finance = require('../assets/js/tool-finance.js');
const life = require('../assets/js/tool-life.js');
function near(actual, expected, tolerance = 1e-7) { assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`); }
const loan = { remainingPrincipal: 120000, annualRate: 6, remainingMonths: 120, prepaymentAmount: 30000, repaymentMethod: 'equal-payment' };
const fireInputs = { annualExpense: 4000, withdrawalRate: 4, currentAssets: 0, monthlySavings: 1000, annualReturn: 0 };
const bodyInputs = { sex: 'male', age: 30, heightCm: 175, weightKg: 70, activityLevel: 'moderate' };

test('prepayment compares amortization schedules with a smaller final installment', () => {
  const plan = finance.calculateMortgagePrepayment(loan);
  near(plan.baseline.monthlyPayment, 1332.246023299699);
  near(plan.baseline.totalInterest, 39869.52279596376);
  assert.equal(plan.shortenTerm.remainingMonths, 83);
  near(plan.shortenTerm.monthlyPayment, plan.baseline.monthlyPayment);
  near(plan.reducePayment.monthlyPayment, plan.baseline.monthlyPayment * 0.75);
  assert.equal(plan.reducePayment.remainingMonths, 120);
  assert.equal(plan.shortenTerm.monthsSaved, 37);
  assert.ok(plan.shortenTerm.savedInterest > plan.reducePayment.savedInterest);
  for (const result of [plan.shortenTerm, plan.reducePayment]) {
    near(result.schedule.reduce((sum, row) => sum + row.principal, 0), 90000);
    near(result.totalInterest + result.savedInterest, plan.baseline.totalInterest);
    near(result.schedule.at(-1).remaining, 0);
  }
  assert.ok(plan.shortenTerm.schedule.at(-1).payment < plan.baseline.monthlyPayment);
});

test('equal-principal prepayment preserves principal installments and reduces declining payments', () => {
  const plan = finance.calculateMortgagePrepayment({ ...loan, repaymentMethod: 'equal-principal' });
  near(plan.baseline.totalInterest, 36300);
  assert.equal(plan.shortenTerm.remainingMonths, 90);
  near(plan.shortenTerm.monthlyPayment, 1450);
  near(plan.reducePayment.monthlyPayment, 1200);
  near(plan.shortenTerm.totalInterest, 20475);
  near(plan.reducePayment.totalInterest, 27225);
  assert.equal(plan.shortenTerm.schedule[1].principal, 1000);
  assert.ok(plan.shortenTerm.schedule[1].payment < plan.shortenTerm.schedule[0].payment);
});

test('both repayment methods handle zero interest, no prepayment, full payoff, and one remaining month', () => {
  for (const repaymentMethod of ['equal-payment', 'equal-principal']) {
    const zero = finance.calculateMortgagePrepayment({ ...loan, repaymentMethod, annualRate: 0 });
    assert.equal(zero.baseline.totalInterest, 0);
    assert.equal(zero.shortenTerm.remainingMonths, 90);
    assert.equal(zero.shortenTerm.monthlyPayment, 1000);
    assert.equal(zero.reducePayment.monthlyPayment, 750);
    for (const amount of [120000, 150000]) {
      const full = finance.calculateMortgagePrepayment({ ...loan, repaymentMethod, prepaymentAmount: amount });
      assert.equal(full.prepaymentAmount, loan.remainingPrincipal);
      for (const result of [full.shortenTerm, full.reducePayment]) {
        assert.equal(result.remainingMonths, 0);
        assert.equal(result.monthlyPayment, 0);
        assert.equal(result.savedInterest, full.baseline.totalInterest);
        assert.equal(result.monthsSaved, 120);
      }
    }
    const unchanged = finance.calculateMortgagePrepayment({ ...loan, repaymentMethod, prepaymentAmount: 0 });
    near(unchanged.shortenTerm.savedInterest, 0);
    near(unchanged.shortenTerm.monthlyPayment, unchanged.baseline.monthlyPayment);
    const last = finance.calculateMortgagePrepayment({ ...loan, repaymentMethod, remainingMonths: 1 });
    assert.equal(last.shortenTerm.remainingMonths, 1);
    near(last.shortenTerm.totalInterest, 450);
  }
});

test('prepayment rejects invalid amounts, rates, terms, and repayment methods', () => {
  for (const invalid of [{ remainingPrincipal: 0 }, { remainingPrincipal: NaN }, { annualRate: -1 }, { prepaymentAmount: -1 }, { prepaymentAmount: Infinity }, { remainingMonths: 1.5 }, { remainingMonths: 0 }, { remainingMonths: 1201 }, { repaymentMethod: 'other' }]) {
    assert.throws(() => finance.calculateMortgagePrepayment({ ...loan, ...invalid }));
  }
});

test('FIRE zero return reaches the exact target with annual and final partial-year milestones', () => {
  const plan = finance.calculateFirePlan(fireInputs);
  assert.equal(plan.target, 100000);
  assert.equal(plan.status, 'reachable');
  assert.equal(plan.monthsToFire, 100);
  near(plan.yearsToFire, 100 / 12);
  assert.equal(plan.projection.length, 10);
  assert.equal(plan.projection[1].assets, 12000);
  assert.equal(plan.projection.at(-1).assets, 100000);
  const already = finance.calculateFirePlan({ ...fireInputs, currentAssets: 125000 });
  assert.equal(already.status, 'already-reached');
  assert.equal(already.monthsToFire, 0);
  assert.equal(already.progressPercent, 100);
  assert.equal(already.projection.length, 1);
});

test('FIRE compounds monthly at the effective annual rate with month-end contributions', () => {
  const plan = finance.calculateFirePlan({ ...fireInputs, annualExpense: 1e5, currentAssets: 50000, annualReturn: 12 });
  const rate = Math.pow(1.12, 1 / 12) - 1;
  near(plan.projection[1].assets, 50000 * 1.12 + 1000 * (1.12 - 1) / rate);
  near(plan.projection[1].contributed, 62000);
  assert.ok(plan.projection.at(-1).assets >= plan.target);
  assert.ok(plan.projection.at(-2).assets < plan.target);
  const negative = finance.calculateFirePlan({ ...fireInputs, annualReturn: -5 });
  assert.equal(negative.status, 'reachable');
  assert.ok(negative.monthsToFire > 100);
});

test('FIRE reports stalled savings, negative-return limits, and the 100-year cap without false dates', () => {
  const stalled = finance.calculateFirePlan({ ...fireInputs, monthlySavings: 0 });
  assert.equal(stalled.reason, 'no-growth');
  const limit = finance.calculateFirePlan({ ...fireInputs, monthlySavings: 100, annualReturn: -12 });
  assert.equal(limit.reason, 'return-limit');
  assert.equal(finance.calculateFirePlan({ ...fireInputs, annualReturn: -100 }).status, 'unreachable');
  const capped = finance.calculateFirePlan({ ...fireInputs, monthlySavings: 1 });
  assert.equal(capped.reason, 'projection-cap');
  for (const plan of [stalled, limit, capped]) {
    assert.equal(plan.status, 'unreachable');
    assert.equal(plan.monthsToFire, null);
    assert.equal(plan.yearsToFire, null);
    assert.equal(plan.capYears, 100);
    assert.equal(plan.projection.at(-1).months, 1200);
  }
  for (const invalid of [{ annualExpense: 0 }, { withdrawalRate: 0 }, { withdrawalRate: 101 }, { currentAssets: -1 }, { monthlySavings: -1 }, { annualReturn: -100.01 }, { annualReturn: NaN }]) assert.throws(() => finance.calculateFirePlan({ ...fireInputs, ...invalid }));
});

test('portfolio balances sales, purchases, extra cash, weights, and turnover without mutating input', () => {
  const items = [{ name: '股票', currentValue: 60000, targetWeight: 50 }, { name: '债券', currentValue: 20000, targetWeight: 30 }, { name: '现金', currentValue: 20000, targetWeight: 20 }];
  const original = structuredClone(items);
  const plan = finance.calculatePortfolioRebalance(items, 10000);
  assert.deepEqual(items, original);
  assert.deepEqual(plan.items.map((item) => item.delta), [-5000, 13000, 2000]);
  assert.deepEqual(plan.items.map((item) => item.currentWeight), [60, 20, 20]);
  assert.deepEqual(plan.items.map((item) => item.postWeight), [50, 30, 20]);
  assert.equal(plan.totalBuy, 15000);
  assert.equal(plan.totalSell, 5000);
  assert.equal(plan.turnover, 20000);
  near(plan.totalBuy - plan.totalSell, 10000);
});

test('portfolio accepts tolerance boundaries, normalizes targets, and handles empty portfolios and 0% assets', () => {
  for (const weight of [99.99, 100]) {
    const result = finance.calculatePortfolioRebalance([{ currentValue: 0, targetWeight: weight }], 100);
    assert.equal(result.items[0].targetValue, 100);
    assert.equal(result.items[0].postWeight, 100);
    assert.equal(result.items[0].currentWeight, 0);
  }
  const upper = finance.calculatePortfolioRebalance([{ currentValue: 0, targetWeight: 50.01 }, { currentValue: 0, targetWeight: 50 }], 1);
  near(upper.items.reduce((sum, item) => sum + item.delta, 0), 1);
  const zero = finance.calculatePortfolioRebalance([{ currentValue: 0, targetWeight: 100 }, { currentValue: 0, targetWeight: 0 }], 0);
  assert.equal(zero.total, 0);
  assert.equal(zero.turnover, 0);
  assert.equal(zero.items[0].postWeight, 0);
});

test('portfolio rejects invalid weight totals, negative values, nonfinite data and missing rows', () => {
  const valid = [{ currentValue: 100, targetWeight: 100 }];
  for (const items of [[], [{ currentValue: -1, targetWeight: 100 }], [{ currentValue: 1, targetWeight: 99.98 }], [{ currentValue: 1, targetWeight: 101 }], [{ currentValue: NaN, targetWeight: 100 }], [{ currentValue: 1, targetWeight: -1 }], [null]]) assert.throws(() => finance.calculatePortfolioRebalance(items, 0));
  for (const extra of [-1, NaN, Infinity]) assert.throws(() => finance.calculatePortfolioRebalance(valid, extra));
});

test('TDEE uses both sex adjustments, all activity factors and the specified calorie and macro ranges', () => {
  const plan = life.calculateTdee(bodyInputs);
  assert.equal(plan.bmr, 1648.75);
  near(plan.tdee, 2555.5625);
  const female = life.calculateTdee({ ...bodyInputs, sex: 'female' });
  assert.equal(female.bmr, 1482.75);
  for (const [activityLevel, multiplier] of Object.entries({ sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, 'very-active': 1.9 })) near(life.calculateTdee({ ...bodyInputs, activityLevel }).tdee, plan.bmr * multiplier);
  near(plan.targets.mildFatLoss, plan.tdee * 0.9);
  near(plan.targets.standardFatLoss, plan.tdee * 0.8);
  near(plan.targets.maintenance, plan.tdee);
  near(plan.targets.leanBulk, plan.tdee * 1.1);
  assert.deepEqual(plan.macros.protein, { min: 84, max: 140 });
  near(plan.macros.carbs.min * 4, plan.tdee * 0.45);
  near(plan.macros.carbs.max * 4, plan.tdee * 0.65);
  near(plan.macros.fat.min * 9, plan.tdee * 0.2);
  near(plan.macros.fat.max * 9, plan.tdee * 0.35);
});

test('TDEE rejects nonadult, malformed, out-of-range body inputs and unknown activity levels', () => {
  for (const invalid of [{ sex: 'unknown' }, { age: 17 }, { age: 30.5 }, { age: 121 }, { heightCm: 99 }, { heightCm: Infinity }, { weightKg: -1 }, { weightKg: NaN }, { activityLevel: 'other' }, { activityLevel: 'toString' }]) assert.throws(() => life.calculateTdee({ ...bodyInputs, ...invalid }));
});

test('sleep wake-at recommendations include latency and correctly cross into the previous day', () => {
  const plan = life.calculateSleepCycles({ mode: 'wake-at', time: '07:00', fallAsleepMinutes: 15 });
  assert.deepEqual(plan.map((item) => item.time), ['21:45', '23:15', '00:45', '02:15']);
  assert.deepEqual(plan.map((item) => item.dayOffset), [-1, -1, 0, 0]);
  assert.deepEqual(plan.map((item) => item.cycles), [6, 5, 4, 3]);
  assert.deepEqual(plan.map((item) => item.sleepMinutes), [540, 450, 360, 270]);
});

test('sleep-now recommendations wrap midnight, preserve zero latency, and reject invalid clock input', () => {
  const plan = life.calculateSleepCycles({ mode: 'sleep-now', time: '23:45', fallAsleepMinutes: 15 });
  assert.deepEqual(plan.map((item) => item.time), ['09:00', '07:30', '06:00', '04:30']);
  assert.ok(plan.every((item) => item.dayOffset === 1));
  assert.equal(life.calculateSleepCycles({ mode: 'wake-at', time: '09:00', fallAsleepMinutes: 0 })[0].time, '00:00');
  const valid = { mode: 'wake-at', time: '07:00', fallAsleepMinutes: 15 };
  for (const time of ['24:00', '12:60', '7:00', 'bad', '']) assert.throws(() => life.calculateSleepCycles({ ...valid, time }));
  for (const invalid of [{ mode: 'other' }, { fallAsleepMinutes: -1 }, { fallAsleepMinutes: 1.5 }, { fallAsleepMinutes: NaN }, { fallAsleepMinutes: 181 }]) assert.throws(() => life.calculateSleepCycles({ ...valid, ...invalid }));
});

test('pomodoro follows four focus rounds, short breaks, long break, and a fresh repeated cycle immutably', () => {
  const initial = life.createPomodoroState();
  assert.equal(initial.remainingSeconds, 1500);
  let state = initial;
  for (let round = 1; round <= 8; round += 1) {
    assert.equal(state.phase, 'focus');
    const previous = structuredClone(state);
    const breakState = life.advancePomodoroPhase(state);
    assert.deepEqual(state, previous);
    assert.equal(breakState.completedFocusCount, round);
    assert.equal(breakState.phase, round % 4 === 0 ? 'long-break' : 'short-break');
    assert.equal(breakState.remainingSeconds, round % 4 === 0 ? 900 : 300);
    state = life.advancePomodoroPhase(breakState);
    assert.equal(state.completedFocusCount, round);
    assert.equal(state.remainingSeconds, 1500);
  }
  assert.equal(initial.completedFocusCount, 0);
});

test('pomodoro supports custom durations, a long break every round, clock boundaries, and config validation', () => {
  const config = { focusMinutes: 1, shortBreakMinutes: 2, longBreakMinutes: 3, cyclesBeforeLongBreak: 1 };
  const state = life.createPomodoroState(config);
  config.focusMinutes = 5;
  assert.equal(state.config.focusMinutes, 1);
  assert.equal(life.advancePomodoroPhase(state).phase, 'long-break');
  assert.equal(life.advancePomodoroPhase(state).remainingSeconds, 180);
  for (const [seconds, expected] of [[0, '00:00'], [9, '00:09'], [60, '01:00'], [3599, '59:59'], [3600, '60:00'], [10800, '180:00'], [-1, '00:00'], [1.9, '00:01']]) assert.equal(life.formatClockSeconds(seconds), expected);
  for (const invalid of [NaN, Infinity]) assert.throws(() => life.formatClockSeconds(invalid));
  for (const invalid of [{ focusMinutes: 0 }, { shortBreakMinutes: 181 }, { longBreakMinutes: 1.2 }, { cyclesBeforeLongBreak: 0 }, { cyclesBeforeLongBreak: 13 }]) assert.throws(() => life.createPomodoroState(invalid));
  assert.throws(() => life.advancePomodoroPhase({ phase: 'other' }));
});

test('watermark layouts are deterministic, normalized, bounded, and limit grid size even for huge images', () => {
  for (const dimensions of [[800, 600], [1, 1], [32000, 32000], [1, 32000]]) {
    const [width, height] = dimensions;
    const layout = life.buildWatermarkLayout(width, height, { fontSize: 1 });
    assert.deepEqual(layout, life.buildWatermarkLayout(width, height, { fontSize: 1 }));
    assert.ok(layout.positions.length >= 1 && layout.positions.length <= 4096);
    assert.ok(layout.positions.every((point) => point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1));
    assert.ok(layout.fontSize >= 1 && layout.fontSize <= 512);
  }
  assert.deepEqual(life.buildWatermarkLayout(800, 600, { mode: 'center' }).positions, [{ x: 0.5, y: 0.5 }]);
  assert.deepEqual(life.buildWatermarkLayout(800, 600, { mode: 'corner' }).positions, [{ x: 0.9, y: 0.9 }]);
});

test('watermark clamps font, opacity, and rotation and rejects invalid sizes, colors, and modes', () => {
  const options = { mode: 'center', fontSize: 10000, opacity: 2, angle: -999, color: '#AbC123' };
  const original = { ...options };
  const layout = life.buildWatermarkLayout(100, 80, options);
  assert.deepEqual(options, original);
  assert.equal(layout.fontSize, 20);
  assert.equal(layout.opacity, 1);
  assert.equal(layout.angle, -180);
  near(layout.rotation, -Math.PI);
  const lower = life.buildWatermarkLayout(800, 600, { fontSize: -1, opacity: -1, angle: 999 });
  assert.equal(lower.fontSize, 1);
  assert.equal(lower.opacity, 0);
  assert.equal(lower.angle, 180);
  for (const dimensions of [[0, 600], [-1, 600], [800, Infinity], [NaN, 600], [1.2, 2], [32001, 1]]) assert.throws(() => life.buildWatermarkLayout(...dimensions));
  for (const invalid of [{ mode: 'other' }, { opacity: NaN }, { angle: Infinity }, { fontSize: NaN }, { color: 'red' }, { color: '#fff' }]) assert.throws(() => life.buildWatermarkLayout(800, 600, invalid));
});

function actionControl() {
  const handlers = {};
  return { disabled: false, textContent: '', value: 0, addEventListener(event, handler) { handlers[event] = handler; }, click() { handlers.click?.(); } };
}

function portfolioFixture() {
  const original = [{ name: '<股票>', value: '60000', weight: '50' }, { name: '债券', value: '20000', weight: '30' }, { name: '现金', value: '20000', weight: '20' }];
  const container = {
    rows: [], get children() { return this.rows; },
    querySelectorAll() { return this.rows; }, querySelector() { return this.rows[0]; },
    appendChild(row) { row.container = this; this.rows.push(row); },
    get innerHTML() { return 'starter'; }, set innerHTML(value) { this.rows = []; original.forEach((item) => this.appendChild(row(item))); }
  };
  function row(item) {
    const fields = { assetName: { value: item.name, focus() {} }, currentValue: { value: item.value }, targetWeight: { value: item.weight } };
    return {
      fields, legend: {}, button: null,
      querySelector(selector) { return selector === 'legend' ? this.legend : selector === '.repeat-remove' ? this.button : selector === 'input' ? fields.assetName : fields[selector.match(/name="([^"]+)"/)[1]]; },
      querySelectorAll() { return []; },
      appendChild(button) { this.button = button; button.remove = () => { this.button = null; }; },
      remove() { this.container.rows.splice(this.container.rows.indexOf(this), 1); },
      cloneNode() { return row({ name: fields.assetName.value, value: fields.currentValue.value, weight: fields.targetWeight.value }); }
    };
  }
  container.innerHTML = 'starter';
  return container;
}

test('finance and TDEE pages submit real controls, show numeric results, reject errors and escape names', async () => {
  const mortgage = toolPage('mortgage-prepayment', Object.fromEntries(Object.entries(loan).map(([key, value]) => [key, String(value)])));
  await mortgage.submit();
  assert.match(mortgage.result.innerHTML, /缩短年限/);
  assert.match(mortgage.result.innerHTML, /39869|39,869/);
  mortgage.elements.prepaymentAmount.value = '-1';
  await mortgage.submit();
  assert.match(mortgage.status.textContent, /不能为负/);
  const fire = toolPage('fire-calculator', Object.fromEntries(Object.entries(fireInputs).map(([key, value]) => [key, String(value)])));
  await fire.submit();
  assert.match(fire.result.innerHTML, /8 年 4 个月/);
  fire.elements.currentAssets.value = '200000';
  await fire.submit();
  assert.match(fire.result.innerHTML, /已达到目标/);
  const tdee = toolPage('tdee-calculator', Object.fromEntries(Object.entries(bodyInputs).map(([key, value]) => [key, String(value)])));
  await tdee.submit();
  assert.match(tdee.result.innerHTML, /2556 kcal/);
  assert.match(tdee.result.innerHTML, /84–140 克/);
  tdee.elements.age.value = '17';
  await tdee.submit();
  assert.match(tdee.status.textContent, /成人年龄/);
  const container = portfolioFixture();
  const add = actionControl();
  const portfolio = toolPage('portfolio-rebalance', { extraContribution: '10000' }, {
    formNodes: { '[data-portfolio-items]': container }, pageNodes: { '[data-add-portfolio]': add },
    formRows: { '[data-repeat-row]': container.rows }, createElement() { return actionControl(); }
  });
  await portfolio.submit();
  assert.match(portfolio.result.innerHTML, /&lt;股票&gt;/);
  assert.match(portfolio.result.innerHTML, /卖出 ¥5,000/);
  assert.match(portfolio.result.innerHTML, /买入 ¥13,000/);
  container.rows[0].fields.targetWeight.value = '0';
  await portfolio.submit();
  assert.match(portfolio.status.textContent, /100%/);
  add.click();
  assert.equal(container.rows.length, 4);
  assert.equal(container.rows[3].fields.currentValue.value, '0');
  container.rows[3].button.click();
  assert.equal(container.rows.length, 3);
  await portfolio.reset();
  assert.equal(container.rows[0].fields.targetWeight.value, '50');
  assert.equal(container.rows.length, 3);
});

test('sleep page switches labels, uses the current clock, and renders previous-day recommendations', async () => {
  const label = actionControl();
  const now = actionControl();
  const page = toolPage('sleep-cycle', {}, { pageNodes: { '[data-sleep-time-label]': label, '[data-sleep-now]': now } });
  await page.submit();
  assert.match(page.result.innerHTML, /21:45/);
  assert.match(page.result.innerHTML, /前一天上床/);
  page.elements.mode.value = 'sleep-now';
  page.elements.time.value = '23:45';
  await page.fieldChange('mode');
  assert.equal(label.textContent, '准备上床时间');
  await page.submit();
  assert.match(page.result.innerHTML, /09:00/);
  assert.match(page.result.innerHTML, /次日起床/);
  now.click();
  assert.equal(page.elements.mode.value, 'sleep-now');
  assert.match(page.elements.time.value, /^\d{2}:\d{2}$/);
  page.elements.time.value = '24:00';
  await page.submit();
  assert.match(page.status.textContent, /HH:MM/);
});

function pomodoroPage(config = {}, environment = {}) {
  let now = 0;
  class ClockDate extends Date { static now() { return now; } }
  const start = actionControl(), pause = actionControl(), skip = actionControl(), fields = actionControl();
  const clock = actionControl(), progress = actionControl(), status = actionControl();
  const page = toolPage('pomodoro-timer', { focusMinutes: '1', shortBreakMinutes: '1', longBreakMinutes: '2', cyclesBeforeLongBreak: '2', ...config }, {
    ...environment, Date: ClockDate,
    pageNodes: { '[data-pomodoro-start]': start, '[data-pomodoro-pause]': pause, '[data-pomodoro-skip]': skip },
    formNodes: { '[data-pomodoro-config]': fields },
    resultNodes: { '[data-pomodoro-clock]': clock, '[data-pomodoro-progress]': progress, '[data-pomodoro-status]': status }
  });
  return Object.assign(page, { start, pause, skip, fields, clock, progress, timerStatus: status, advance(seconds) { now += seconds * 1000; this.tick(); } });
}

test('pomodoro UI immediately previews the ready focus state and uses settings edited before starting', async () => {
  const page = pomodoroPage({ focusMinutes: '25' });
  assert.match(page.result.innerHTML, /data-phase="focus"[^>]*>专注/);
  assert.match(page.result.innerHTML, /已完成 0 轮/);
  assert.doesNotMatch(page.result.innerHTML, /填写左侧内容/);
  assert.equal(page.clock.textContent, '25:00');
  assert.equal(page.progress.value, 0);
  assert.equal(page.timerStatus.textContent, '已就绪 · 点击开始专注');
  assert.equal(page.status.textContent, '已就绪，点击开始专注。');
  assert.equal(page.fields.disabled, false);
  assert.equal(page.start.disabled, false);
  assert.equal(page.pause.disabled, true);
  assert.equal(page.skip.disabled, true);
  assert.equal(page.copy.hidden, true);
  assert.equal(page.intervals.size, 0);
  assert.equal(page.document.title, '工具');
  page.elements.focusMinutes.value = '10';
  await page.submit('start');
  assert.equal(page.clock.textContent, '10:00');
  assert.equal(page.status.textContent, '计时已开始。');
  assert.equal(page.intervals.size, 1);
});

test('pomodoro UI tracks wall time, pauses, resumes, skips without credit, and resets intervals and title', async () => {
  const page = pomodoroPage();
  await page.submit('start');
  assert.equal(page.fields.disabled, true);
  assert.equal(page.clock.textContent, '01:00');
  assert.equal(page.intervals.size, 1);
  await page.submit('start');
  assert.equal(page.intervals.size, 1);
  page.advance(15);
  assert.equal(page.clock.textContent, '00:45');
  assert.equal(page.progress.value, 15);
  assert.match(page.document.title, /00:45 · 专注/);
  page.pause.click();
  assert.equal(page.status.textContent, '计时已暂停。');
  assert.equal(page.timerStatus.textContent, '已暂停 · 点击开始继续');
  page.advance(100);
  assert.equal(page.clock.textContent, '00:45');
  assert.equal(page.intervals.size, 0);
  await page.submit('start');
  assert.equal(page.status.textContent, '计时已开始。');
  page.advance(10);
  assert.equal(page.clock.textContent, '00:35');
  page.skip.click();
  assert.equal(page.status.textContent, '已跳过阶段，点击开始继续。');
  assert.equal(page.intervals.size, 0);
  assert.match(page.result.innerHTML, /短休/);
  assert.match(page.result.innerHTML, /已完成 0 轮/);
  page.skip.click();
  await page.submit('start');
  await page.reset();
  assert.equal(page.intervals.size, 0);
  assert.equal(page.fields.disabled, false);
  assert.equal(page.start.disabled, false);
  assert.equal(page.pause.disabled, true);
  assert.equal(page.skip.disabled, true);
  assert.equal(page.clock.textContent, '01:00');
  assert.equal(page.timerStatus.textContent, '已就绪 · 点击开始专注');
  assert.equal(page.status.textContent, '计时已重置，点击开始专注。');
  assert.equal(page.document.title, '工具');
});

test('pomodoro UI handles background gaps and long-break completion with AudioContext unavailable', async () => {
  const page = pomodoroPage();
  await page.submit('start');
  page.advance(1000);
  assert.match(page.result.innerHTML, /短休/);
  assert.match(page.result.innerHTML, /已完成 1 轮/);
  assert.equal(page.intervals.size, 0);
  await page.submit('start');
  page.advance(60);
  assert.match(page.result.innerHTML, /data-phase="focus"/);
  await page.submit('start');
  page.advance(60);
  assert.match(page.result.innerHTML, /长休/);
  assert.equal(page.clock.textContent, '02:00');
  assert.match(page.result.innerHTML, /已完成 2 轮/);
  await page.submit('start');
  page.hide();
  assert.equal(page.intervals.size, 0);
  assert.equal(page.start.disabled, false);
  assert.equal(page.document.title, '工具');
  const invalid = pomodoroPage({ focusMinutes: '0' });
  await invalid.submit('start');
  assert.equal(invalid.intervals.size, 0);
  assert.match(invalid.status.textContent, /1 到 180/);
});

function watermarkPage(environment = {}) {
  const drawing = [], exports = [], closed = [];
  const imageNode = {}, downloadNode = {};
  const context = {
    fillRect(...args) { drawing.push(['background', ...args]); }, drawImage() { drawing.push(['image']); },
    measureText(text) { return { width: text.length * 20 }; }, save() {}, restore() {},
    translate(x, y) { drawing.push(['translate', x, y]); }, rotate(angle) { drawing.push(['rotate', angle]); }, scale() {},
    fillText(text) { drawing.push(['text', text]); }
  };
  const page = toolPage('image-watermark', {}, {
    ...environment,
    resultNodes: { '.image-preview img': imageNode, '.tool-download': downloadNode },
    createImageBitmap: environment.createImageBitmap || (async () => ({ width: 80, height: 60, close() { closed.push(true); } })),
    createElement() { return { getContext() { return context; }, toBlob(callback, type) { exports.push(type); callback(environment.failedExport ? null : { type: environment.wrongFormat || type, size: 1234 }); } }; }
  });
  page.elements.image.files = [{ type: 'image/png', size: 100 }];
  return Object.assign(page, { drawing, exports, closed, imageNode, downloadNode });
}

test('watermark page previews locally, exports all three formats, fits anchors, revokes old URLs, and resets', async () => {
  const page = watermarkPage();
  page.elements.mode.value = 'corner';
  await page.change('image');
  await page.flush(200);
  assert.match(page.result.innerHTML, /下载水印图片/);
  assert.equal(page.closed.length, 1);
  assert.equal(page.blobs.size, 1);
  assert.equal(page.imageNode.src, page.downloadNode.href);
  assert.equal(page.drawing.filter((item) => item[0] === 'text').length, 1);
  const point = page.drawing.find((item) => item[0] === 'translate');
  assert.ok(point[1] > 0 && point[1] < 80 && point[2] > 0 && point[2] < 60);
  for (const format of ['image/jpeg', 'image/webp']) {
    page.elements.format.value = format;
    await page.submit('preview');
    assert.equal(page.exports.at(-1), format);
    assert.equal(page.blobs.size, 1);
  }
  assert.ok(page.drawing.some((item) => item[0] === 'background'));
  await page.reset();
  assert.equal(page.blobs.size, 0);
  assert.match(page.result.innerHTML, /填写左侧内容/);
  page.elements.image.files = [];
  await page.submit('preview');
  assert.match(page.status.textContent, /先选择图片/);
});

test('watermark page rejects broken export, oversized images and stale async work after reset', async () => {
  const broken = watermarkPage({ failedExport: true });
  await broken.submit('preview');
  assert.match(broken.status.textContent, /不支持导出/);
  assert.equal(broken.closed.length, 1);
  const wrong = watermarkPage({ wrongFormat: 'image/png' });
  wrong.elements.format.value = 'image/webp';
  await wrong.submit('preview');
  assert.match(wrong.status.textContent, /不支持导出/);
  let closed = false;
  const huge = watermarkPage({ createImageBitmap: async () => ({ width: 10000, height: 10000, close() { closed = true; } }) });
  await huge.submit('preview');
  assert.match(huge.status.textContent, /4000 万像素/);
  assert.equal(closed, true);
  let resolveImage;
  const pending = watermarkPage({ createImageBitmap: () => new Promise((resolve) => { resolveImage = resolve; }) });
  await pending.submit('preview');
  await pending.reset();
  resolveImage({ width: 80, height: 60, close() { closed = true; } });
  await pending.flush(200);
  assert.match(pending.result.innerHTML, /填写左侧内容/);
  assert.equal(pending.exports.length, 0);
  assert.equal(pending.blobs.size, 0);
});


test('prepayment remains stable near zero rates and rejects numeric overflow', () => {
  const tiny = finance.calculateMortgagePrepayment({ ...loan, annualRate: 1e-15 });
  near(tiny.baseline.monthlyPayment, 1000);
  near(tiny.reducePayment.monthlyPayment, 750);
  assert.equal(tiny.shortenTerm.remainingMonths, 90);
  assert.throws(() => finance.calculateMortgagePrepayment({ ...loan, remainingPrincipal: 1e308, annualRate: 1e308 }), /可测算范围/);
  assert.throws(() => finance.calculateFirePlan({ ...fireInputs, annualExpense: 1e306, annualReturn: 1e308, currentAssets: 1e306 }), /可测算范围/);
});


test('pomodoro plays a gentle completion tone only when enabled and survives unavailable audio devices', async () => {
  let tones = 0;
  class AudioContext {
    constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
    createOscillator() { return { frequency: {}, connect() {}, disconnect() {}, start() { tones += 1; }, stop() {} }; }
    createGain() { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} }; }
    async close() {}
  }
  const page = pomodoroPage({}, { AudioContext });
  await page.submit('start');
  page.advance(60);
  assert.equal(tones, 1);
  page.elements.soundEnabled.checked = false;
  await page.submit('start');
  page.advance(60);
  assert.equal(tones, 1);
  class BrokenAudio { constructor() { throw new Error('Unavailable audio device'); } }
  const silent = pomodoroPage({}, { AudioContext: BrokenAudio });
  await silent.submit('start');
  silent.advance(60);
  assert.match(silent.result.innerHTML, /已完成 1 轮/);
  assert.equal(silent.intervals.size, 0);
});
