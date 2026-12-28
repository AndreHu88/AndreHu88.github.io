const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/site.js'), 'utf8');
const head = fs.readFileSync(path.join(__dirname, '../_includes/head.html'), 'utf8');
const bootstrap = head.match(/<script>([\s\S]*?)<\/script>/)[1];

function element(properties = {}) {
  const listeners = {};
  const classes = new Set();
  return Object.assign({
    dataset: {}, attributes: {}, style: {}, children: [], textContent: '', id: '',
    classList: {
      add(name) { classes.add(name); },
      remove(name) { classes.delete(name); },
      contains(name) { return classes.has(name); },
      toggle(name, force = !classes.has(name)) {
        if (force) classes.add(name); else classes.delete(name);
        return force;
      }
    },
    addEventListener(type, listener) { (listeners[type] ||= []).push(listener); },
    dispatch(type, event = {}) { (listeners[type] || []).forEach((listener) => listener({ type, ...event })); },
    closest() { return null; },
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
    appendChild(child) { this.children.push(child); },
    querySelector() { return null; },
    focus() { this.focused = true; }
  }, properties);
}

function loadPage(options = {}) {
  const root = element({ style: { setProperty(name, value) { this[name] = value; } } });
  const meta = element();
  const buttons = [element(), element()];
  let preference = options.preference ?? null;
  const storage = {
    getItem() {
      if (options.blockStorage) throw new Error('Storage unavailable');
      return preference;
    },
    setItem(key, value) {
      if (options.blockStorage) throw new Error('Storage unavailable');
      preference = value;
    }
  };
  const system = element({ matches: options.dark ?? false });
  const header = element({ bottom: 74, getBoundingClientRect() { return { bottom: this.bottom }; } });
  const shortcuts = element({ offsetHeight: 66 });
  const summary = element();
  const directory = element({
    open: false,
    contains(target) { return target === summary; },
    querySelector(selector) { return selector === 'summary' ? summary : null; }
  });
  const layout = element();
  const containers = [element({ hidden: true }), element({ hidden: true })];
  const lists = [element(), element()];
  const progress = element();
  const bounds = { top: 300, height: 2000 };
  const headings = (options.headings || []).map((heading, index) => element({
    tagName: 'H2', top: 400 + index * 400,
    getBoundingClientRect() { return { top: this.top }; },
    ...heading
  }));
  const otherAnchors = (options.otherIds || []).map((id) => element({ id }));
  const content = element({
    closest: () => layout, querySelectorAll: () => headings, getBoundingClientRect: () => bounds
  });
  const document = element({
    documentElement: root,
    getElementById(id) { return [...otherAnchors, ...headings].find((item) => item.id === id) || null; },
    createElement: () => element(),
    querySelector(selector) {
      return {
        '[data-site-header]': header,
        '[data-cockpit-bar]': shortcuts,
        '[data-site-directory]': directory,
        'meta[name="theme-color"]': meta,
        '.article-content': options.article ? content : null,
        '[data-reading-progress] span': progress
      }[selector] || null;
    },
    querySelectorAll(selector) {
      return {
        '[data-theme-toggle]': buttons,
        '[data-article-toc], [data-article-toc-mobile]': containers,
        '[data-toc-list], [data-toc-mobile-list]': lists,
        '[id]': [...otherAnchors, ...headings].filter((item) => item.id)
      }[selector] || [];
    }
  });
  const frames = [];
  const window = element({ innerHeight: 800, scrollY: 0, matchMedia: () => system,
    requestAnimationFrame: (callback) => frames.push(callback) });
  const observers = [];
  class IntersectionObserver {
    constructor(callback) { this.callback = callback; this.headings = []; observers.push(this); }
    observe(heading) { this.headings.push(heading); }
  }
  if (options.observer) window.IntersectionObserver = IntersectionObserver;
  const context = { document, window, localStorage: storage, IntersectionObserver };
  vm.runInNewContext(options.bootstrap ? bootstrap : source, context);
  return {
    root, meta, buttons, storage, system, header, shortcuts, directory, summary, layout, containers,
    lists, progress, bounds, headings, window, document, observers, frames,
    flush() { while (frames.length) frames.shift()(); }
  };
}

test('theme bootstrap honors saved preference and applies the matching browser color', () => {
  const page = loadPage({ bootstrap: true, preference: 'dark' });
  assert.equal(page.root.dataset.theme, 'dark');
  assert.equal(page.meta.attributes.content, '#0B0F17');
  const light = loadPage({ bootstrap: true, preference: 'light', dark: true });
  assert.equal(light.root.dataset.theme, 'light');
  assert.equal(light.meta.attributes.content, '#F8F9FB');
});

test('bootstrap and deferred theme setup agree when storage is invalid or inaccessible', () => {
  for (const bootstrap of [true, false]) {
    for (const settings of [{ preference: 'invalid' }, { blockStorage: true }]) {
      assert.equal(loadPage({ bootstrap, dark: true, ...settings }).root.dataset.theme, 'dark');
    }
  }
});

test('theme controls stay synchronized, persist the choice, and override system changes', () => {
  const page = loadPage();
  page.buttons[0].dispatch('click');
  assert.equal(page.storage.getItem('theme'), 'dark');
  assert.equal(page.meta.attributes.content, '#0B0F17');
  page.buttons.forEach((button) => {
    assert.equal(button.attributes['aria-pressed'], 'true');
  });
  page.system.dispatch('change', { matches: false });
  assert.equal(page.root.dataset.theme, 'dark');
  page.buttons[1].dispatch('click');
  assert.equal(page.storage.getItem('theme'), 'light');
  page.buttons.forEach((button) => {
    assert.equal(button.attributes['aria-pressed'], 'false');
  });
});

test('system changes apply without a saved preference and storage events synchronize tabs', () => {
  const page = loadPage();
  page.system.dispatch('change', { matches: true });
  assert.equal(page.root.dataset.theme, 'dark');
  page.storage.setItem('theme', 'light');
  page.window.dispatch('storage', { key: 'theme' });
  assert.equal(page.root.dataset.theme, 'light');
  page.system.dispatch('change', { matches: true });
  assert.equal(page.root.dataset.theme, 'light');
  page.storage.setItem('theme', null);
  page.system.matches = true;
  page.window.dispatch('storage', { key: null });
  assert.equal(page.root.dataset.theme, 'dark');
});

test('theme control remains usable when localStorage writes fail', () => {
  const page = loadPage({ blockStorage: true });
  page.buttons[1].dispatch('click');
  assert.equal(page.root.dataset.theme, 'dark');
  page.system.dispatch('change', { matches: false });
  assert.equal(page.root.dataset.theme, 'dark');
});

test('short articles keep both TOCs hidden and use the full reading layout', () => {
  for (const headings of [[], [{ textContent: 'Only heading' }]]) {
    const page = loadPage({ article: true, headings });
    assert.equal(page.layout.classList.contains('article-layout--no-toc'), true);
    assert.equal(page.containers.every((container) => container.hidden), true);
    assert.equal(page.lists[0].children.length, 0);
  }
});

test('TOCs preserve existing anchors, resolve collisions and indent third-level headings', () => {
  const page = loadPage({ article: true, otherIds: ['outside'], headings: [
    { textContent: 'Existing' }, { id: 'existing', textContent: 'Original anchor' },
    { id: 'existing', textContent: 'Duplicate anchor', tagName: 'H3' },
    { id: 'outside', textContent: 'External collision' },
    { textContent: '中文 标题', tagName: 'H3' }, { textContent: '中文 标题' }, { textContent: '!!!' }
  ] });
  assert.deepEqual(page.headings.map((heading) => heading.id), [
    'existing-2', 'existing', 'existing-3', 'outside-2', '中文-标题', '中文-标题-2', 'section-7'
  ]);
  assert.equal(page.containers.every((container) => !container.hidden), true);
  page.lists.forEach((list) => {
    assert.equal(list.children.length, 7);
    assert.equal(list.children[2].className, 'toc-level-3');
    assert.equal(list.children[0].className, 'toc-level-2');
    assert.equal(list.children[4].href, '#' + encodeURIComponent('中文-标题'));
  });
});

test('scroll spy updates both TOCs with and without IntersectionObserver', () => {
  for (const observer of [false, true]) {
    const page = loadPage({ article: true, observer, headings: [{ textContent: 'A' }, { textContent: 'B' }] });
    page.flush();
    assert.equal(page.lists[0].children[0].attributes['aria-current'], 'location');
    page.headings[0].top = -200;
    page.headings[1].top = 100;
    if (observer) {
      assert.equal(page.observers[0].headings.length, 2);
      page.observers[0].callback();
    } else {
      page.window.dispatch('scroll');
      page.flush();
    }
    page.lists.forEach((list) => {
      assert.equal(list.children[0].classList.contains('is-active'), false);
      assert.equal(list.children[1].classList.contains('is-active'), true);
      assert.equal(list.children[1].attributes['aria-current'], 'location');
    });
  }
});

test('reading progress clamps at both ends, batches scroll events and responds to resize', () => {
  const page = loadPage({ article: true });
  page.flush();
  assert.equal(page.progress.style.width, '0%');
  page.bounds.top = -563;
  page.window.dispatch('scroll');
  page.window.dispatch('scroll');
  assert.equal(page.frames.length, 1);
  page.flush();
  assert.equal(page.progress.style.width, '50%');
  page.window.innerHeight = 1000;
  page.window.dispatch('resize');
  page.flush();
  assert.ok(parseFloat(page.progress.style.width) > 50);
  page.bounds.top = -3000;
  page.window.dispatch('scroll');
  page.flush();
  assert.equal(page.progress.style.width, '100%');
});

test('progress handles articles shorter than the viewport without division by zero', () => {
  const page = loadPage({ article: true });
  page.bounds.height = 100;
  page.flush();
  assert.equal(page.progress.style.width, '0%');
  page.bounds.top = 74;
  page.window.dispatch('scroll');
  page.flush();
  assert.equal(page.progress.style.width, '100%');
});

test('the directory closes on outside interaction and Escape returns focus to the summary', () => {
  const { directory, summary, document } = loadPage();
  directory.open = true;
  document.dispatch('click', { target: summary });
  assert.equal(directory.open, true);
  document.dispatch('keydown', { key: 'Escape' });
  assert.equal(directory.open, false);
  assert.equal(summary.focused, true);
  for (const event of ['click', 'focusin']) {
    directory.open = true;
    document.dispatch(event, { target: element({ matches: selector => selector === ':focus-visible' }) });
    assert.equal(directory.open, false);
  }
});

test('pointer focus keeps the shortcut in place until the click is dispatched', () => {
  const { document, directory } = loadPage();
  const shortcut = element({ matches: () => false });
  directory.open = true;
  document.dispatch('focusin', { target: shortcut });
  assert.equal(directory.open, true);
  document.dispatch('click', { target: shortcut });
  assert.equal(directory.open, false);
});

test('reading progress uses only the visible portion of the sticky header', () => {
  const page = loadPage({ article: true });
  page.header.bottom = 89;
  page.bounds.top = -555.5;
  page.flush();
  assert.equal(page.progress.style.width, '50%');
});

test('anchor offsets follow the shortcut rows on resize without ResizeObserver', () => {
  const page = loadPage();
  assert.equal(page.root.style['--sticky-height'], '67px');
  page.shortcuts.offsetHeight = 88;
  page.window.dispatch('resize');
  assert.equal(page.root.style['--sticky-height'], '89px');
});
