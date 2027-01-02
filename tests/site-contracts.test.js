const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { readNavigation, validateNavigation } = require('./navigation');

const projectRoot = path.resolve(__dirname, '..');

function readProjectFile(relativePath) {
  return fs.readFileSync(path.join(projectRoot, relativePath), 'utf8');
}

function flatYamlRecords(relativePath, recordKey) {
  const source = readProjectFile(relativePath);
  const records = [];
  let current = null;
  source.split(/\r?\n/).forEach((line) => {
    const recordMatch = line.match(new RegExp(`^- ${recordKey}:\\s*(.+)$`));
    if (recordMatch) {
      current = { [recordKey]: recordMatch[1].trim() };
      records.push(current);
      return;
    }
    const fieldMatch = current && line.match(/^  ([a-z_]+):\s*(.*)$/);
    if (fieldMatch) current[fieldMatch[1]] = fieldMatch[2].trim();
  });
  return records;
}

function mortgageControl(value) {
  const listeners = {};
  return {
    value: value || '', required: false, textContent: '', hidden: false, attributes: {}, focused: false,
    addEventListener(type, listener) { listeners[type] = listener; },
    removeAttribute(name) { delete this.attributes[name]; },
    setAttribute(name, nextValue) { this.attributes[name] = String(nextValue); },
    getAttribute(name) { return this.attributes[name]; },
    focus() { this.focused = true; },
    dispatch(type, event) {
      listeners[type]({ currentTarget: this, key: event && event.key, preventDefault() {} });
    }
  };
}

function loadMortgagePage() {
  const names = [
    'principalA', 'rateA', 'yearsA', 'principalB', 'rateB', 'yearsB', 'paidMonths',
    'adjustmentPrincipalA', 'adjustmentYearsA', 'oldRateA', 'newRateA',
    'adjustmentPrincipalB', 'adjustmentYearsB', 'oldRateB', 'newRateB'
  ];
  const elements = Object.fromEntries(names.map((name) => [name, mortgageControl()]));
  elements.loanType = mortgageControl('commercial');
  elements.mortgageMode = mortgageControl('new');
  const newTab = mortgageControl();
  newTab.setAttribute('data-mortgage-mode-tab', 'new');
  const adjustmentTab = mortgageControl();
  adjustmentTab.setAttribute('data-mortgage-mode-tab', 'adjustment');
  const panels = {
    '[data-new-loan-fields]': { hidden: false }, '[data-adjustment-fields]': { hidden: true },
    '[data-new-combination-fields]': { hidden: true }, '[data-adjustment-combination-fields]': { hidden: true },
    '[data-mortgage-mode-description]': mortgageControl(), '[data-mortgage-submit]': mortgageControl()
  };
  const formListeners = {};
  const form = {
    elements, addEventListener(type, listener) { formListeners[type] = listener; }, querySelectorAll() { return []; },
    dispatch(type) { formListeners[type]({ preventDefault() {} }); }
  };
  const result = { innerHTML: '', _copyValue: '', _downloadUrl: '', classList: { add() {}, remove() {} } };
  const copyButton = { hidden: true, addEventListener() {}, innerHTML: '' };
  const formStatus = { textContent: '', classList: { toggle() {} } };
  const resultTitle = { textContent: '计算结果' };
  const page = {
    getAttribute() { return 'mortgage'; },
    querySelector(selector) {
      if (selector === '[data-tool-form]') return form;
      if (selector === '[data-tool-result]') return result;
      if (selector === '[data-copy-result]') return copyButton;
      if (selector === '[data-tool-form-status]') return formStatus;
      if (selector === '#tool-result-title') return resultTitle;
      if (selector === '[data-tool-swap]') return null;
      return panels[selector];
    },
    querySelectorAll(selector) {
      if (selector === '[data-mortgage-mode-tab]') return [newTab, adjustmentTab];
      if (selector === '[data-primary-loan-label]') return [{ textContent: '' }, { textContent: '' }];
      return [];
    }
  };
  vm.runInNewContext(readProjectFile('assets/js/tool-app.js'), {
    document: { querySelector() { return page; }, createElement() { return mortgageControl(); } },
    window: { JackToolsCore: {}, setTimeout(callback) { callback(); } }, Intl, URL: { revokeObjectURL() {} }
  });
  return { elements, newTab, adjustmentTab, panels, form, result, copyButton, formStatus, resultTitle };
}

test('site head declares the responsive mobile viewport', () => {
  assert.match(readProjectFile('_includes/head.html'), /<meta name="viewport" content="width=device-width, initial-scale=1">/);
});

test('the shared header includes shortcuts and a grouped directory on every layout', () => {
  const header = readProjectFile('_includes/site-header.html');
  const cockpit = readProjectFile('_includes/cockpit-bar.html');
  const defaultLayout = readProjectFile('_layouts/default.html');
  assert.match(defaultLayout, /include site-header.html/);
  assert.match(readProjectFile('404.html'), /^---\s+layout: default\s/);
  assert.doesNotMatch(defaultLayout, /include cockpit-bar.html/);
  assert.match(header, /site.navigation \| where_exp: "item", "item.pin" \| sort: "pin"/);
  assert.match(header, /include cockpit-bar.html/);
  assert.match(cockpit, /for item in pinned/);
  assert.doesNotMatch(cockpit, /<small\b|cb_\w+_count/);
  assert.match(header, /site.navigation \| group_by: "group"/);
  assert.match(header, /<details[^>]+data-site-directory[\s\S]*?全部栏目[\s\S]*?for item in group.items/);
  const link = readProjectFile('_includes/navigation-link.html');
  for (const template of [header, cockpit]) {
    assert.match(template, /include navigation-link.html item=item/);
  }
  assert.match(link, /href="{{ site.baseurl }}{{ include.item.url \| escape }}"/);
  assert.match(link, /include.item.url == current_item.url[\s\S]*?aria-current=/);
  assert.match(link, /include.item.name \| escape/);
  assert.match(header, /item.url.size > matched_length/);
  assert.match(header, /item.collection == page.collection/);
  assert.match(header, /current_item and current_item.pin == nil[\s\S]*?class="is-current"/);
  assert.doesNotMatch(header, /\/archive\/|\/topics\//);
  assert.match(header, /include navigation-icon.html group=group.name/);
  assert.doesNotMatch(link, /include navigation-icon\.html/);

  const resetScss = readProjectFile('_sass/_reset.scss');
  const rootStyleScss = readProjectFile('style.scss');
  assert.match(
    resetScss,
    /\.material-symbols-rounded\s*\{[\s\S]*?display:\s*inline-flex[\s\S]*?align-items:\s*center[\s\S]*?justify-content:\s*center/,
    'base .material-symbols-rounded in _reset.scss must center icons on both axes'
  );
  assert.doesNotMatch(
    rootStyleScss,
    /^\s*\.material-symbols-rounded\s*\{/m,
    'style.scss must not redefine bare .material-symbols-rounded after @use partials'
  );

  assert.doesNotMatch(readProjectFile('_includes/footer.html'), /\/lab\/|\/ai\//);
  assert.match(readProjectFile('_includes/footer.html'), /\/topics\/">知识库/);
  assert.match(readProjectFile('_includes/footer.html'), /\/models\/">模型图谱/);
  assert.match(readProjectFile('_includes/footer.html'), /\/models\/cost\/">成本罗盘/);
  assert.match(readProjectFile('_includes/footer.html'), /\/models\/jargon\/">黑话辞典/);
  assert.match(readProjectFile('_includes/footer.html'), /\/skills\/">Skills/);

  const home = readProjectFile('index.html');
  assert.match(home, /{% if paginator.page == 1 %}\s*{% include home-brief.html %}/);
  assert.ok(home.indexOf('include home-brief.html') < home.indexOf('id="home-featured"'));
  assert.ok(home.indexOf('id="home-featured"') < home.indexOf('id="home-ai"'));
  assert.ok(home.indexOf('id="home-ai"') < home.indexOf('id="latest"'));
  const homeFeatured = flatYamlRecords('_data/home_featured.yml', 'id');
  assert.ok(homeFeatured.length >= 4, 'expected at least 4 home featured showcase items');
  homeFeatured.forEach((item) => {
    assert.ok(item.title && item.url && item.tagline, `invalid home_featured item ${item.id}`);
  });
  for (const url of ['/housing/', '/population/', '/indie/', '/models/', '/models/cost/', '/models/subscriptions/', '/models/jargon/', '/skills/']) {
    const linkedDirectly = home.includes('href="{{ site.baseurl }}' + url + '"');
    const linkedViaFeatured = homeFeatured.some((item) => item.url === url);
    assert.ok(linkedDirectly || linkedViaFeatured, url);
  }
  assert.match(home, /post\.excerpt/);
  assert.match(home, /paginator\.next_page_path/);
  assert.match(home, /top_hot_id/);
  assert.match(home, /stars_7d_delta/);
});

test('navigation URLs and pin positions are unique and all frequent destinations are pinned', () => {
  const items = readNavigation();
  validateNavigation(items);
  const pins = items.filter(item => item.pin);
  for (const collection of ['posts', 'library']) {
    assert.ok(items.some(item => item.collection === collection), 'missing collection ' + collection);
  }
  for (const url of [
    '/', '/brief/', '/pulse/', '/market/', '/housing/', '/population/', '/models/', '/tools/'
  ]) {
    assert.ok(pins.some(item => item.url === url), 'missing shortcut ' + url);
  }
  assert.equal(pins.length, 8, 'top navigation should stay focused on 8 pinned destinations');
  for (const url of ['/indie/', '/models/subscriptions/', '/models/cost/', '/models/jargon/', '/skills/', '/releases/', '/tags/', '/about/']) {
    assert.ok(items.some(item => item.url === url), 'missing directory link ' + url);
  }
});

test('navigation validates YAML pins even with comments, blank lines and reordered fields', () => {
  const items = readNavigation(`navigation:
  - {name: 市场看板, group: 雷达, url: /market/, pin: 1}
  - url: /brief/
    name: 早报
    group: 雷达
    # Show the brief in the shortcut row.

    pin: 1 # conflicts with the market
`);
  assert.throws(() => validateNavigation(items), /duplicate pin 1/);
  items[1].pin = 2;
  assert.doesNotThrow(() => validateNavigation(items));
  for (const invalid of [0, -1, 1.5, '2', true, null]) {
    items[1].pin = invalid;
    assert.throws(() => validateNavigation(items), /positive integer/);
  }
});

test('unified library collection, topics hub, skills plaza, and reading tokens are wired cleanly', () => {
  const config = readProjectFile('_config.yml');
  assert.match(config, /collections:\s*\n\s+library:\s*\n\s+output:\s*true/);

  const libraryFiles = [];
  (function walk(dir) {
    fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.md')) libraryFiles.push(full);
    });
  })(path.join(projectRoot, '_library'));
  assert.ok(libraryFiles.length >= 150, `expected migrated library articles, got ${libraryFiles.length}`);

  const searchJson = readProjectFile('search.json');
  assert.match(searchJson, /for doc in site\.library/);
  assert.match(searchJson, /for skill in site\.data\.skills/);

  const skills = flatYamlRecords('_data/skills.yml', 'id');
  assert.ok(skills.length >= 6);
  skills.forEach((skill) => {
    assert.match(skill.github_url, /^https:\/\/github\.com\/[^/]+\/[^/]+/, `${skill.id} must link to GitHub`);
    assert.ok(skill.repo && skill.title && skill.summary && skill.category, `${skill.id} missing required field`);
  });

  const styles = readProjectFile('style.scss');
  assert.match(styles, /--reading-bg:\s*#FFFFFF/i);
  assert.match(styles, /--reading-body:\s*#334155/i);
  assert.match(styles, /body:has\(\.article-page--reading\)/);
});

test('timestamp current-time action bypasses empty required input validation', () => {
  const forms = readProjectFile('_includes/tool-forms/developer.html');
  assert.match(forms, /value="now"[^>]*formnovalidate/);
});

test('mortgage form exposes accessible mode tabs and repayment explanations', () => {
  const forms = readProjectFile('_includes/tool-forms/finance.html');
  const app = readProjectFile('assets/js/tool-app.js');
  const styles = readProjectFile('style.scss');
  const mortgageForm = forms.slice(forms.indexOf("{% when 'mortgage' %}"), forms.indexOf("{% when 'compound-interest' %}"));

  assert.match(mortgageForm, /role="tablist"/);
  assert.match(mortgageForm, /name="mortgageMode" type="hidden" value="new"/);
  assert.match(mortgageForm, /data-mortgage-mode-tab="new"[^>]*aria-selected="true"/);
  assert.match(mortgageForm, /data-mortgage-mode-tab="adjustment"[^>]*aria-selected="false"/);
  assert.match(mortgageForm, /data-new-loan-fields[^>]*role="tabpanel"/);
  assert.match(mortgageForm, /data-adjustment-fields[^>]*role="tabpanel"[^>]*hidden/);
  assert.doesNotMatch(mortgageForm, /<select[^>]*name="mortgageMode"/);
  assert.match(mortgageForm, /每月还款额基本固定，前期利息占比较高，月供压力更平稳。/);
  assert.match(mortgageForm, /每月偿还相同本金，月供逐月减少；前期月供更高，总利息通常更少。/);
  assert.match(mortgageForm, /贷款金额、利率和期限相同/);
  assert.match(mortgageForm, /name="paidMonths"/);
  assert.match(mortgageForm, /name="remainingPrincipalA"/);
  assert.match(mortgageForm, /name="remainingPrincipalB"/);
  assert.match(app, /className: 'is-change ' \+ change\.className/);
  assert.match(styles, /\.tool-summary-grid > div\.is-saving/);
  assert.match(styles, /\.tool-summary-grid > div\.is-increase/);
});

test('mortgage tab click switches modes and clears only stale results', () => {
  const { elements, newTab, adjustmentTab, panels, result, copyButton, formStatus, resultTitle } = loadMortgagePage();
  assert.equal(newTab.getAttribute('aria-selected'), 'true');
  assert.equal(adjustmentTab.getAttribute('aria-selected'), 'false');
  assert.equal(elements.principalA.required, true);
  assert.equal(elements.adjustmentPrincipalA.required, false);
  result.innerHTML = '<p>旧计算结果</p>';
  result._copyValue = '旧计算结果';
  copyButton.hidden = false;
  formStatus.textContent = '输入已就绪';
  adjustmentTab.dispatch('click');
  assert.equal(elements.mortgageMode.value, 'adjustment');
  assert.equal(panels['[data-new-loan-fields]'].hidden, true);
  assert.equal(panels['[data-adjustment-fields]'].hidden, false);
  assert.equal(elements.principalA.required, false);
  assert.equal(elements.adjustmentPrincipalA.required, true);
  assert.match(result.innerHTML, /填写原贷款及新旧利率/);
  assert.equal(result._copyValue, '');
  assert.equal(copyButton.hidden, true);
  assert.equal(formStatus.textContent, '');
  assert.equal(panels['[data-mortgage-submit]'].textContent, '比较调息变化');
  assert.equal(resultTitle.textContent, '调息变化结果');

  result.innerHTML = '<p>保留当前结果</p>';
  adjustmentTab.dispatch('click');
  assert.equal(result.innerHTML, '<p>保留当前结果</p>');
});

test('mortgage tabs support arrow, Home, and End keyboard navigation', () => {
  const { elements, newTab, adjustmentTab, resultTitle } = loadMortgagePage();
  adjustmentTab.dispatch('click');
  adjustmentTab.dispatch('keydown', { key: 'ArrowLeft' });
  assert.equal(elements.mortgageMode.value, 'new');
  assert.equal(newTab.focused, true);
  assert.equal(resultTitle.textContent, '新贷款测算结果');
  newTab.dispatch('keydown', { key: 'End' });
  assert.equal(elements.mortgageMode.value, 'adjustment');
  adjustmentTab.dispatch('keydown', { key: 'Home' });
  assert.equal(elements.mortgageMode.value, 'new');
  newTab.dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(elements.mortgageMode.value, 'adjustment');
});

test('mortgage form reset restores the new-loan tab and result prompt', () => {
  const { elements, newTab, adjustmentTab, panels, form, result, copyButton } = loadMortgagePage();
  adjustmentTab.dispatch('click');
  elements.mortgageMode.value = 'new';
  result.innerHTML = '<p>重置前结果</p>';
  copyButton.hidden = false;
  form.dispatch('reset');
  assert.equal(newTab.getAttribute('aria-selected'), 'true');
  assert.equal(adjustmentTab.getAttribute('aria-selected'), 'false');
  assert.match(result.innerHTML, /填写贷款信息/);
  assert.equal(copyButton.hidden, true);
  assert.equal(panels['[data-mortgage-submit]'].textContent, '计算月供');
});

test('mortgage combination fields follow the active tab requirements', () => {
  const { elements, adjustmentTab, panels } = loadMortgagePage();
  elements.loanType.value = 'combination';
  elements.loanType.dispatch('change');
  assert.equal(panels['[data-new-combination-fields]'].hidden, false);
  assert.equal(elements.principalB.required, true);
  adjustmentTab.dispatch('click');
  assert.equal(panels['[data-adjustment-combination-fields]'].hidden, false);
  assert.equal(elements.principalB.required, false);
  assert.equal(elements.adjustmentPrincipalB.required, true);
});

test('article cards support explicit and tag-based local covers', () => {
  assert.match(readProjectFile('index.html'), /include article-grid.html/);
  const home = readProjectFile('_includes/article-grid.html');
  const coverData = readProjectFile('_data/post_covers.yml');
  assert.match(home, /post\.cover/);
  assert.match(home, /site\.data\.post_covers/);
  assert.doesNotMatch(home, /article-card__media-link--plain/);
  ['金融', '读书笔记', '随笔', 'iOS', 'Linux', 'Java', '数据结构', '工具'].forEach((tag) => {
    assert.match(coverData, new RegExp('- ' + tag));
  });
});

test('tool metadata contains exactly 56 unique tools in six balanced categories', () => {
  const tools = flatYamlRecords('_data/tools.yml', 'slug');
  const categories = flatYamlRecords('_data/tool_categories.yml', 'id');
  assert.equal(tools.length, 56);
  assert.equal(new Set(tools.map((tool) => tool.slug)).size, 56);
  assert.deepEqual(categories.map((category) => category.id), [
    'developer', 'text', 'finance', 'life', 'datetime', 'media-fun'
  ]);

  const counts = tools.reduce((result, tool) => {
    result[tool.category] = (result[tool.category] || 0) + 1;
    return result;
  }, {});
  assert.deepEqual(counts, {
    developer: 10, text: 7, finance: 11, life: 14, datetime: 7, 'media-fun': 7
  });
  const categoryNames = Object.fromEntries(categories.map((category) => [category.id, category.name]));
  tools.forEach((tool) => {
    assert.equal(tool.category_name, categoryNames[tool.category], `${tool.slug} category label is out of sync`);
    assert.ok(['text', 'developer', 'finance', 'life', 'fun'].includes(tool.module || tool.category), `${tool.slug} has an unknown script module`);
  });
  assert.deepEqual(
    tools.slice(40, 48).map((tool) => tool.slug),
    ['password-uuid', 'regex-tester', 'jwt-decoder', 'cron-parser', 'radix-converter', 'text-diff', 'copy-formatter', 'markdown-preview']
  );
  tools.forEach((tool) => {
    ['title', 'category', 'category_name', 'icon', 'summary', 'keywords'].forEach((field) => {
      assert.ok(tool[field], `${tool.slug} is missing ${field}`);
    });
  });
  assert.deepEqual(tools.filter((tool) => tool.networked === 'true').map((tool) => tool.slug), ['exchange-rate']);
  assert.deepEqual(tools.filter((tool) => tool.extra_script).map((tool) => tool.slug), ['qr-generator']);
  assert.deepEqual(tools.filter((tool) => tool.featured === 'true').map((tool) => tool.slug).sort(), ['json-formatter', 'password-uuid', 'regex-tester', 'text-diff', 'mortgage', 'mortgage-prepayment', 'pomodoro-timer', 'meal-picker'].sort());
  ['base64', 'url-codec'].forEach((slug) => assert.equal(tools.find((tool) => tool.slug === slug).module, 'text'));
  const existingModules = {
    text: 'base64 url-codec json-formatter text-stats case-converter list-cleaner',
    developer: 'timestamp hash color-converter date-difference',
    finance: 'mortgage compound-interest cagr recurring-investment savings-goal exchange-rate rmb-uppercase tax-converter discount bill-split unit-price percentage travel-budget',
    life: 'unit-converter age-calculator timezone-converter fuel-cost electricity-cost recipe-scaler bmi workday image-compressor time-calculator countdown dimensional-weight renovation-estimator',
    fun: 'qr-generator random-picker dice-roller meal-picker'
  };
  Object.entries(existingModules).forEach(([module, slugs]) => slugs.split(' ').forEach((slug) => {
    const current = tools.find((tool) => tool.slug === slug);
    assert.ok(current, slug + ' must remain available');
    assert.equal(current.module || current.category, module, slug + ' module changed');
  }));
});

test('pomodoro and common sizes load local modules and expose complete controls', () => {
  const metadata = readProjectFile('_data/tools.yml');
  const forms = readProjectFile('_includes/tool-forms/life.html');
  const app = readProjectFile('assets/js/tool-app.js');
  const pomodoroApp = readProjectFile('assets/js/pomodoro-app.js');

  assert.match(metadata, /slug: pomodoro-timer[\s\S]*?pre_scripts:[\s\S]*?- pomodoro-timer/);
  assert.match(metadata, /slug: common-sizes[\s\S]*?pre_scripts:[\s\S]*?- common-sizes-data/);
  assert.match(forms, /when 'pomodoro-timer'[\s\S]*?data-pomodoro-clock[\s\S]*?data-pomodoro-noise/);
  assert.match(forms, /when 'common-sizes'[\s\S]*?data-size-search[\s\S]*?data-size-results[\s\S]*?data-size-layout/);
  assert.match(app, /'pomodoro-timer'\s*:\s*handlePomodoroTimer/);
  assert.match(app, /'common-sizes'\s*:\s*handleCommonSizes/);
  assert.match(pomodoroApp, /requestNotificationPermission/);
  assert.match(pomodoroApp, /navigator\.wakeLock/);
  assert.match(pomodoroApp, /keydown/);
});

test('every tool metadata record has a matching route page', () => {
  const tools = flatYamlRecords('_data/tools.yml', 'slug');
  const expectedPages = new Set(tools.map((tool) => `${tool.slug}.html`));
  const actualPages = new Set(fs.readdirSync(path.join(projectRoot, 'tools')).filter((file) => file.endsWith('.html') && file !== 'index.html'));
  assert.deepEqual(actualPages, expectedPages);

  tools.forEach((tool) => {
    const page = readProjectFile(`tools/${tool.slug}.html`);
    assert.match(page, new RegExp(`^---\\n[\\s\\S]*?tool: ${tool.slug}\\n[\\s\\S]*?permalink: /tools/${tool.slug}/\\n---`), `${tool.slug} page front matter does not match metadata`);
  });
});

test('category dispatcher and forms cover every tool slug', () => {
  const tools = flatYamlRecords('_data/tools.yml', 'slug');
  const formDispatcher = readProjectFile('_includes/tool-form.html');
  assert.match(formDispatcher, /include\.tool\.module \| default: include\.tool\.category/);
  ['text', 'developer', 'finance', 'life', 'fun'].forEach((category) => {
    assert.match(formDispatcher, new RegExp(`include tool-forms/${category}\\.html`));
    const categoryForm = readProjectFile(`_includes/tool-forms/${category}.html`);
    tools.filter((tool) => (tool.module || tool.category) === category).forEach((tool) => {
      assert.match(categoryForm, new RegExp(`(?:include\\.tool\\.slug ==|when) '${tool.slug}'`), `${tool.slug} has no form branch`);
    });
  });
});

test('tool application uses a complete explicit handler registry', () => {
  const tools = flatYamlRecords('_data/tools.yml', 'slug');
  const app = readProjectFile('assets/js/tool-app.js');
  assert.match(app, /var toolHandlers\s*=\s*\{/);
  tools.forEach((tool) => {
    assert.match(app, new RegExp(`['"]${tool.slug}['"]\\s*:`), `${tool.slug} has no registered handler`);
  });
  assert.doesNotMatch(app, /if \(tool === ['"][^'"]+['"]\)[\s\S]{0,80}else if \(tool ===/);
});

test('tool layout loads category modules, optional local scripts and privacy notices', () => {
  const layout = readProjectFile('_layouts/tool.html');
  assert.match(layout, /tool\.module \| default: tool\.category/);
  assert.match(layout, /tool-\{\{ tool_module \}\}\.js/);
  assert.match(layout, /tool_module == 'finance'/);
  assert.match(layout, /assets\/js\/vendor\/\{\{ tool\.extra_script \}\}\.js/);
  assert.match(layout, /if tool\.networked/);
  assert.match(layout, /输入金额不会发送或保存/);
  assert.match(layout, /tool\.slug == 'bmi'/);
  assert.match(readProjectFile('assets/js/vendor/qrcode-generator.LICENSE'), /MIT License|Licensed under the MIT license/i);
});

test('tools hub provides data-driven categories, search, filtering and local-first copy', () => {
  const hub = readProjectFile('tools/index.html');
  assert.match(hub, /site\.data\.tool_categories/);
  assert.match(hub, /data-tool-search-input/);
  assert.match(hub, /data-tool-filter=/);
  assert.match(hub, /data-tool-filter-status/);
  assert.match(hub, /category_tools \| size/);
  assert.match(hub, /data-category-count/);
  assert.match(hub, /data-tools-empty/);
  assert.match(hub, /assign tool_count = site\.data\.tools \| size/);
  assert.match(hub, /\{\{ tool_count \}\} 个工具/);
  assert.doesNotMatch(hub, /32 个工具/);
  assert.match(hub, /大多数工具完全在浏览器本地运行/);
  assert.match(hub, /汇率工具仅联网请求币种对应的最新参考汇率/);
  const behavior = readProjectFile('assets/js/tools-hub.js');
  assert.match(behavior, /data-tool-search-input/);
  assert.match(behavior, /data-tool-filter/);
  assert.match(behavior, /data-tools-clear/);
  assert.match(behavior, /scrollIntoView/);
  const styles = readProjectFile('style.scss');
  assert.match(styles, /\.tool-category[^}]*scroll-margin-top/);
  assert.match(styles, /\.tools-hub \[hidden\][^}]*display: none !important/);
});

test('pages without a tool slug do not inherit the first tool metadata record', () => {
  const head = readProjectFile('_includes/head.html');
  const meta = readProjectFile('_includes/meta.html');
  assert.match(head, /if page\.tool[\s\S]*assign head_tool/);
  assert.match(meta, /if page\.tool[\s\S]*assign meta_tool/);
});


test('final tools keep the specified modules, routes, forms, and health disclaimer', () => {
  const tools = flatYamlRecords('_data/tools.yml', 'slug');
  const slugs = ['mortgage-prepayment', 'fire-calculator', 'portfolio-rebalance', 'tdee-calculator', 'sleep-cycle', 'pomodoro-timer', 'image-watermark', 'common-sizes'];
  assert.deepEqual(tools.slice(48).map((tool) => tool.slug), slugs);
  tools.slice(48).forEach((tool, index) => {
    assert.equal(tool.module, index < 3 ? 'finance' : 'life');
    const source = readProjectFile('_includes/tool-forms/' + tool.module + '.html');
    const branch = source.split("{% when '" + tool.slug + "' %}")[1].split(/{% (?:when|endcase)/)[0];
    assert.match(branch, /<form[^>]+data-tool-form/);
    assert.match(branch, /<label[\s>]/);
    assert.match(branch, /type="reset"/);
  });
  assert.equal(tools.find((tool) => tool.slug === 'tdee-calculator').disclaimer, '热量与营养素结果仅供健康成人日常饮食参考，不能替代专业营养师或医疗建议。');
});


test('legacy /lab/ and /ai/ are removed while /models/ and /models/cost/ are cleanly split', () => {
  [
    'lab',
    'ai',
    '_data/labs.yml',
    '_sass/_lab.scss',
    'assets/js/spend-billion-app.js',
    'tests/spend-billion.test.js'
  ].forEach((removedPath) => {
    assert.equal(fs.existsSync(path.join(projectRoot, removedPath)), false, `${removedPath} should be removed`);
  });

  assert.doesNotMatch(readProjectFile('tools/index.html'), /\/lab\//);
  assert.doesNotMatch(readProjectFile('search.json'), /site\.data\.labs|"实验室"|\/ai\/#/);
  assert.match(readProjectFile('search.json'), /for model in site\.data\.ai_models\.models/);
  assert.match(readProjectFile('search.json'), /\/models\/#/);
  assert.match(readProjectFile('search.json'), /"source": "AI 模型"/);
  assert.match(readProjectFile('style.scss'), /@use "reset";\s*@use "ai-models";/);

  const modelsPage = readProjectFile('models/index.html');
  assert.match(modelsPage, /permalink: \/models\//);
  assert.match(modelsPage, /ai-subnav\.html/);
  assert.match(modelsPage, /assets\/js\/ai-models-catalog\.js/);

  const costPage = readProjectFile('models/cost.html');
  assert.match(costPage, /permalink: \/models\/cost\//);
  assert.match(costPage, /ai-subnav\.html/);
  assert.match(costPage, /assets\/js\/ai-models-app\.js/);

  for (const aiPage of ['models/subscriptions.html', 'skills/index.html', 'releases/index.html', 'models/jargon.html']) {
    assert.match(readProjectFile(aiPage), /ai-subnav\.html/, `${aiPage} should include ai-subnav.html`);
  }

  assert.doesNotMatch(readProjectFile('tools/index.html'), /工具矩阵概览/);
});

test('expanded skills plaza covers 6 categories, featured picks, and non-nested copy controls', () => {
  const categories = flatYamlRecords('_data/skill_categories.yml', 'id');
  const categoryIds = new Set(categories.map((cat) => cat.id));
  assert.equal(categories.length, 6);

  const skills = flatYamlRecords('_data/skills.yml', 'id');
  assert.ok(skills.length >= 26, `expected >= 26 skills, got ${skills.length}`);
  assert.equal(new Set(skills.map((skill) => skill.id)).size, skills.length, 'skill ids must be unique');

  const counts = Object.fromEntries(categories.map((cat) => [cat.id, 0]));
  skills.forEach((skill) => {
    assert.ok(categoryIds.has(skill.category), `${skill.id} has unknown category ${skill.category}`);
    counts[skill.category] += 1;
  });
  categories.forEach((cat) => {
    assert.ok(counts[cat.id] > 0, `category ${cat.id} must have at least 1 skill`);
  });

  const featured = skills.filter((skill) => skill.featured === 'true');
  assert.ok(featured.length >= 3, `expected at least 3 featured skills, got ${featured.length}`);

  const skillsPage = readProjectFile('skills/index.html');
  assert.match(skillsPage, /<article[\s\S]*class="skill-repo-card"/);
  assert.match(skillsPage, /data-skill-copy=/);
  assert.doesNotMatch(skillsPage, /<a\b[^>]*\bclass="skill-repo-card"/);

  const homePage = readProjectFile('index.html');
  assert.match(homePage, /where:\s*"featured",\s*true/);
});

test('skills-hub script filters cards and handles copy feedback with timer reset and fallback', async () => {
  function makeClassList(initial) {
    const set = new Set(initial || []);
    return {
      add(name) { set.add(name); },
      remove(name) { set.delete(name); },
      contains(name) { return set.has(name); },
      toggle(name, force) {
        if (force === undefined) {
          if (set.has(name)) { set.delete(name); return false; }
          set.add(name); return true;
        }
        if (force) set.add(name);
        else set.delete(name);
        return Boolean(force);
      }
    };
  }

  function makeNode(attrs, extra) {
    const listeners = {};
    const node = Object.assign({
      attributes: Object.assign({}, attrs),
      hidden: false,
      value: '',
      textContent: '',
      classList: makeClassList(),
      children: [],
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      dispatch(type, event) {
        (listeners[type] || []).forEach((fn) => fn(Object.assign({ target: this, currentTarget: this }, event)));
      },
      querySelector(sel) {
        if (sel === '[data-skill-cat-count]') return this._catCountEl || null;
        if (sel === '.material-symbols-rounded') return this._iconEl || null;
        if (sel === '[data-skill-copy-label]') return this._labelEl || null;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === '[data-skill-card]') return this._cards || [];
        return [];
      },
      closest(sel) {
        return sel === '[data-skill-copy]' && this.attributes['data-skill-copy'] !== undefined ? this : null;
      }
    }, extra);
    return node;
  }

  const card1 = makeNode({ 'data-skill-search': 'google skills cloud npx skills add google/skills' });
  const card2 = makeNode({ 'data-skill-search': 'impeccable design ui npx impeccable install' });
  const secOfficial = makeNode({ 'data-skill-section': 'official' }, { _cards: [card1], _catCountEl: makeNode({}) });
  const secDesign = makeNode({ 'data-skill-section': 'design' }, { _cards: [card2], _catCountEl: makeNode({}) });

  const btnAll = makeNode({ 'data-skill-filter': 'all', 'aria-pressed': 'true' });
  btnAll.classList.add('is-active');
  const btnDesign = makeNode({ 'data-skill-filter': 'design', 'aria-pressed': 'false' });
  const searchInput = makeNode({});
  const statusEl = makeNode({});
  const emptyEl = makeNode({}, { hidden: true });
  const clearBtn = makeNode({});

  const copyIcon = makeNode({}, { textContent: 'content_copy' });
  const copyLabel = makeNode({}, { textContent: '复制' });
  const copyBtn = makeNode(
    { 'data-skill-copy': 'npx skills add google/skills' },
    { _iconEl: copyIcon, _labelEl: copyLabel }
  );

  const hub = makeNode({}, {});
  hub.querySelector = (sel) => ({
    '[data-skill-search-input]': searchInput,
    '[data-skill-filter-status]': statusEl,
    '[data-skills-empty]': emptyEl,
    '[data-skills-clear]': clearBtn
  }[sel] || null);
  hub.querySelectorAll = (sel) => ({
    '[data-skill-filter]': [btnAll, btnDesign],
    '[data-skill-section]': [secOfficial, secDesign],
    '[data-skill-card]': [card1, card2]
  }[sel] || []);

  let clipboardShouldFail = false;
  const copiedValues = [];
  let nextTimerId = 1;
  const activeTimers = new Map();
  const clearedTimers = [];

  vm.runInNewContext(readProjectFile('assets/js/skills-hub.js'), {
    document: {
      querySelector(sel) { return sel === '[data-skills-hub]' ? hub : null; },
      body: null
    },
    navigator: {
      clipboard: {
        writeText(text) {
          if (clipboardShouldFail) return Promise.reject(new Error('denied'));
          copiedValues.push(text);
          return Promise.resolve();
        }
      }
    },
    WeakMap,
    setTimeout(fn) {
      const id = nextTimerId++;
      activeTimers.set(id, fn);
      return id;
    },
    clearTimeout(id) {
      clearedTimers.push(id);
      activeTimers.delete(id);
    }
  });

  btnDesign.dispatch('click');
  assert.equal(card1.hidden, true);
  assert.equal(card2.hidden, false);
  assert.equal(secOfficial.hidden, true);
  assert.equal(secDesign.hidden, false);
  assert.equal(statusEl.textContent, '匹配 1 / 2 个精选 Skill');

  searchInput.value = 'impeccable';
  searchInput.dispatch('input');
  assert.equal(card2.hidden, false);

  searchInput.value = 'nonexistent';
  searchInput.dispatch('input');
  assert.equal(emptyEl.hidden, false);

  clearBtn.dispatch('click');
  assert.equal(card1.hidden, false);
  assert.equal(card2.hidden, false);
  assert.equal(emptyEl.hidden, true);
  assert.equal(statusEl.textContent, '显示全部 2 个精选 Skill');

  hub.dispatch('click', { target: copyBtn });
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(copiedValues, ['npx skills add google/skills']);
  assert.equal(copyBtn.classList.contains('is-copied'), true);
  assert.equal(copyIcon.textContent, 'check');
  assert.equal(copyLabel.textContent, '已复制');

  hub.dispatch('click', { target: copyBtn });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(clearedTimers.length, 1);

  const remainingCallbacks = Array.from(activeTimers.values());
  assert.equal(remainingCallbacks.length, 1);
  remainingCallbacks[0]();
  assert.equal(copyBtn.classList.contains('is-copied'), false);
  assert.equal(copyIcon.textContent, 'content_copy');
  assert.equal(copyLabel.textContent, '复制');

  clipboardShouldFail = true;
  hub.dispatch('click', { target: copyBtn });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(copyBtn.classList.contains('is-copied'), false);
  assert.equal(copyLabel.textContent, '失败');
});

test('skills-hub script supports global leaderboard sorting, archived sinking/hiding, and release toggle', () => {
  const skillsPage = readProjectFile('skills/index.html');
  assert.match(skillsPage, /data-skills-barometer/);
  assert.match(skillsPage, /data-skill-leaderboard/);
  assert.doesNotMatch(skillsPage, /data-skills-spotlight/);

  function makeClassList(initial) {
    const set = new Set(initial || []);
    return {
      add() { for (const n of arguments) set.add(n); },
      remove() { for (const n of arguments) set.delete(n); },
      contains(name) { return set.has(name); },
      toggle(name, force) {
        if (force === undefined) {
          if (set.has(name)) { set.delete(name); return false; }
          set.add(name); return true;
        }
        if (force) set.add(name);
        else set.delete(name);
        return Boolean(force);
      }
    };
  }

  function makeNode(attrs, extra) {
    const listeners = {};
    const node = Object.assign({
      attributes: Object.assign({}, attrs),
      hidden: false,
      value: '',
      textContent: '',
      classList: makeClassList(),
      children: [],
      appendChild(child) {
        this.children = this.children.filter((c) => c !== child);
        this.children.push(child);
        return child;
      },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? this.attributes[k] : null; },
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      dispatch(type, event) {
        (listeners[type] || []).forEach((fn) => fn(Object.assign({ target: this, currentTarget: this }, event)));
      },
      querySelector(sel) {
        if (sel === '[data-skill-rank]') return this._rankEl || null;
        if (sel === '[data-skill-cat-chip]') return this._catChipEl || null;
        if (sel === '[data-skill-cat-count]') return this._catCountEl || null;
        if (sel === '[data-skill-section-grid]') return this._gridEl || null;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === '[data-skill-card]') return this._gridEl ? this._gridEl.children : [];
        return [];
      }
    }, extra);
    return node;
  }

  const cardA = makeNode({
    'data-skill-id': 'a',
    'data-skill-index': '1',
    'data-skill-category': 'official',
    'data-skill-stars': '500',
    'data-skill-delta': '20',
    'data-skill-updated': '2026-12-20T00:00:00Z',
    'data-skill-archived': 'false',
    'data-skill-status': 'new_release',
    'data-skill-search': 'alpha official'
  }, { _rankEl: makeNode({}, { hidden: true }), _catChipEl: makeNode({}, { hidden: true }) });

  const cardB = makeNode({
    'data-skill-id': 'b',
    'data-skill-index': '2',
    'data-skill-category': 'design',
    'data-skill-stars': '9000',
    'data-skill-delta': '10',
    'data-skill-updated': '2026-12-10T00:00:00Z',
    'data-skill-archived': 'true',
    'data-skill-status': 'archived',
    'data-skill-search': 'beta design archived'
  }, { _rankEl: makeNode({}, { hidden: true }), _catChipEl: makeNode({}, { hidden: true }) });

  const cardC = makeNode({
    'data-skill-id': 'c',
    'data-skill-index': '3',
    'data-skill-category': 'design',
    'data-skill-stars': '3000',
    'data-skill-delta': '180',
    'data-skill-updated': '2026-12-24T00:00:00Z',
    'data-skill-archived': 'false',
    'data-skill-status': 'active',
    'data-skill-search': 'gamma design rising'
  }, { _rankEl: makeNode({}, { hidden: true }), _catChipEl: makeNode({}, { hidden: true }) });

  const gridOfficial = makeNode({ 'data-skill-section-grid': 'official' }, { children: [cardA] });
  const gridDesign = makeNode({ 'data-skill-section-grid': 'design' }, { children: [cardB, cardC] });
  const secOfficial = makeNode({ 'data-skill-section': 'official' }, { _gridEl: gridOfficial, _catCountEl: makeNode({}) });
  const secDesign = makeNode({ 'data-skill-section': 'design' }, { _gridEl: gridDesign, _catCountEl: makeNode({}) });

  const leaderboardGrid = makeNode({ 'data-skill-leaderboard-grid': '' });
  const leaderboardEl = makeNode({ 'data-skill-leaderboard': '' }, { hidden: true });
  const leaderboardTitle = makeNode({});
  const leaderboardCount = makeNode({});

  const sortCat = makeNode({ 'data-skill-sort': 'category', 'aria-pressed': 'true' });
  const sortStars = makeNode({ 'data-skill-sort': 'stars', 'aria-pressed': 'false' });
  const sortRising = makeNode({ 'data-skill-sort': 'rising', 'aria-pressed': 'false' });
  const toggleRelease = makeNode({ 'data-skill-toggle-release': '', 'aria-pressed': 'false' });
  const toggleArchived = makeNode({ 'data-skill-toggle-archived': '', 'aria-pressed': 'false' });
  const statusEl = makeNode({});
  const emptyEl = makeNode({}, { hidden: true });

  const hub = makeNode({});
  hub.querySelector = (sel) => ({
    '[data-skill-leaderboard]': leaderboardEl,
    '[data-skill-leaderboard-grid]': leaderboardGrid,
    '[data-leaderboard-title]': leaderboardTitle,
    '[data-leaderboard-count]': leaderboardCount,
    '[data-skill-toggle-release]': toggleRelease,
    '[data-skill-toggle-archived]': toggleArchived,
    '[data-skill-filter-status]': statusEl,
    '[data-skills-empty]': emptyEl
  }[sel] || null);
  hub.querySelectorAll = (sel) => ({
    '[data-skill-sort]': [sortCat, sortStars, sortRising],
    '[data-skill-section]': [secOfficial, secDesign],
    '[data-skill-card]': [cardA, cardB, cardC]
  }[sel] || []);

  vm.runInNewContext(readProjectFile('assets/js/skills-hub.js'), {
    document: { querySelector(sel) { return sel === '[data-skills-hub]' ? hub : null; } },
    Date,
    WeakMap
  });

  // On initial category load, archived cardB (index 2) must already sink below active cardC (index 3)
  assert.deepEqual(gridDesign.children.map((c) => c.getAttribute('data-skill-id')), ['c', 'b']);

  // Sort by stars: archived cardB (9000★) must sink below active cardC (3000★) and cardA (500★)
  sortStars.dispatch('click');
  assert.equal(leaderboardEl.hidden, false);
  assert.equal(secOfficial.hidden, true);
  assert.deepEqual(leaderboardGrid.children.map((c) => c.getAttribute('data-skill-id')), ['c', 'a', 'b']);
  assert.equal(cardC._rankEl.textContent, '#01');
  assert.equal(cardC._rankEl.classList.contains('is-top-1'), true);
  assert.equal(cardC._catChipEl.hidden, false);

  // Hide archived toggle removes cardB
  toggleArchived.dispatch('click');
  assert.equal(cardB.hidden, true);
  assert.equal(leaderboardCount.textContent, '2 个');

  // Toggle new release only leaves cardA
  toggleRelease.dispatch('click');
  assert.equal(cardA.hidden, false);
  assert.equal(cardC.hidden, true);
  assert.equal(leaderboardCount.textContent, '1 个');

  // Switch back to category restores cards to original sections with archived still sunk
  toggleRelease.dispatch('click');
  toggleArchived.dispatch('click');
  sortCat.dispatch('click');
  assert.equal(leaderboardEl.hidden, true);
  assert.equal(secOfficial.hidden, false);
  assert.equal(secDesign.hidden, false);
  assert.deepEqual(gridDesign.children.map((c) => c.getAttribute('data-skill-id')), ['c', 'b']);
  assert.equal(cardC._rankEl.hidden, true);
  assert.equal(cardC._catChipEl.hidden, true);
});

test('tools-hub matrix supports featured/local toggles, view switching, keyboard navigation, and clear reset', () => {
  function makeClassList(initial = []) {
    const set = new Set(initial);
    return {
      add(c) { set.add(c); },
      remove(c) { set.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (set.has(c)) { set.delete(c); return false; }
          set.add(c); return true;
        }
        if (force) set.add(c); else set.delete(c);
        return Boolean(force);
      },
      contains(c) { return set.has(c); }
    };
  }

  function makeNode(attrs = {}, opts = {}) {
    const map = { ...attrs };
    const listeners = {};
    let clicked = 0;
    let focused = 0;
    const node = {
      hidden: Boolean(opts.hidden),
      value: opts.value || '',
      textContent: opts.textContent || '',
      classList: makeClassList(opts.classes || []),
      style: { setProperty() {} },
      getAttribute(k) { return k in map ? map[k] : null; },
      setAttribute(k, v) { map[k] = String(v); },
      addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
      dispatch(type, evt = {}) { (listeners[type] || []).forEach((fn) => fn(evt)); },
      click() { clicked += 1; node.dispatch('click', { target: node }); },
      focus() { focused += 1; },
      blur() {},
      scrollIntoView() {},
      querySelector() { return null; },
      querySelectorAll() { return []; },
      get clicked() { return clicked; },
      get focused() { return focused; }
    };
    return node;
  }

  const cardJson = makeNode({
    'data-tool-slug': 'json-formatter',
    'data-tool-title': 'JSON 格式化',
    'data-tool-icon': 'data_object',
    'data-tool-category': 'text',
    'data-tool-featured': 'true',
    'data-tool-networked': 'false',
    'data-tool-search': 'JSON 格式化 校验 json-formatter',
    href: '/tools/json-formatter/'
  });
  const cardFx = makeNode({
    'data-tool-slug': 'exchange-rate',
    'data-tool-title': '汇率换算',
    'data-tool-icon': 'currency_exchange',
    'data-tool-category': 'finance',
    'data-tool-featured': 'false',
    'data-tool-networked': 'true',
    'data-tool-search': '汇率换算 外币 exchange-rate',
    href: '/tools/exchange-rate/'
  });

  const countText = makeNode({});
  const countFinance = makeNode({});
  const secText = makeNode({ 'data-tool-section': 'text' });
  secText.querySelector = (s) => (s === '[data-category-count]' ? countText : null);
  secText.querySelectorAll = (s) => (s === '[data-tool-card]' ? [cardJson] : []);
  const secFinance = makeNode({ 'data-tool-section': 'finance' });
  secFinance.querySelector = (s) => (s === '[data-category-count]' ? countFinance : null);
  secFinance.querySelectorAll = (s) => (s === '[data-tool-card]' ? [cardFx] : []);

  const searchInput = makeNode({});
  const searchClear = makeNode({}, { hidden: true });
  const filterAll = makeNode({ 'data-tool-filter': 'all', 'aria-pressed': 'true' }, { classes: ['is-active'] });
  const filterFinance = makeNode({ 'data-tool-filter': 'finance', 'aria-pressed': 'false' });
  const viewGrid = makeNode({ 'data-tool-view': 'grid', 'aria-pressed': 'true' }, { classes: ['is-active'] });
  const viewCompact = makeNode({ 'data-tool-view': 'compact', 'aria-pressed': 'false' });
  const featuredToggle = makeNode({ 'data-tool-featured-toggle': '', 'aria-pressed': 'false' });
  const localToggle = makeNode({ 'data-tool-local-toggle': '', 'aria-pressed': 'false' });
  const statusEl = makeNode({});
  const emptyEl = makeNode({}, { hidden: true });
  const clearBtn = makeNode({});

  const hub = makeNode({ 'data-view': 'grid' });
  hub.querySelector = (sel) => ({
    '[data-tool-search-input]': searchInput,
    '[data-tool-search-clear]': searchClear,
    '[data-tool-featured-toggle]': featuredToggle,
    '[data-tool-local-toggle]': localToggle,
    '[data-tool-filter-status]': statusEl,
    '[data-tools-empty]': emptyEl,
    '[data-tools-clear]': clearBtn,
    '[data-tool-section="text"]': secText,
    '[data-tool-section="finance"]': secFinance
  }[sel] || null);
  hub.querySelectorAll = (sel) => {
    if (sel === '[data-tool-filter]') return [filterAll, filterFinance];
    if (sel === '[data-tool-view]') return [viewGrid, viewCompact];
    if (sel === '.tool-category') return [secText, secFinance];
    if (sel === '[data-tool-card]') return [cardJson, cardFx];
    if (sel === '[data-tool-card].is-kbd-active') return [cardJson, cardFx].filter((c) => c.classList.contains('is-kbd-active'));
    return [];
  };

  const storage = {};
  const docListeners = {};
  vm.runInNewContext(readProjectFile('assets/js/tools-hub.js'), {
    document: {
      querySelector(sel) { return sel === '[data-tools-hub]' ? hub : null; },
      addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); }
    },
    window: {
      localStorage: {
        getItem(k) { return k in storage ? storage[k] : null; },
        setItem(k, v) { storage[k] = String(v); },
        removeItem(k) { delete storage[k]; }
      }
    }
  });

  // View switch persists to localStorage
  viewCompact.dispatch('click');
  assert.equal(hub.getAttribute('data-view'), 'compact');
  assert.equal(storage['blog.tools.view'], 'compact');

  // Featured toggle filters to featured cards only
  featuredToggle.dispatch('click');
  assert.equal(cardJson.hidden, false);
  assert.equal(cardFx.hidden, true);
  assert.equal(secFinance.hidden, true);
  assert.match(statusEl.textContent, /精选.*找到 1 个工具/);

  // Keyboard ArrowDown + Enter triggers card click
  docListeners.keydown.forEach((fn) => fn({ key: 'ArrowDown', target: searchInput, preventDefault() {} }));
  assert.equal(cardJson.classList.contains('is-kbd-active'), true);
  docListeners.keydown.forEach((fn) => fn({ key: 'Enter', target: searchInput, preventDefault() {} }));
  assert.equal(cardJson.clicked, 1);

  // Clear button resets filters and restores all cards
  clearBtn.dispatch('click');
  assert.equal(cardJson.hidden, false);
  assert.equal(cardFx.hidden, false);
  assert.equal(emptyEl.hidden, true);
});

test('repository tracked files contain no local machine absolute paths or private agent paths', () => {
  const { execFileSync } = require('node:child_process');
  const tracked = execFileSync('git', ['ls-files'], { cwd: projectRoot, encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean);
  const textExt = /\.(md|markdown|html|yml|yaml|json|js|mjs|scss|css|sh|txt)$/i;
  const forbidden = [
    /\/Users\/[A-Za-z0-9._-]+\//,
    /[A-Za-z]:\\Users\\[A-Za-z0-9._-]+\\/,
    /\.codex\/generated_images/,
    /Desktop\/blog\b/
  ];
  const violations = [];
  for (const rel of tracked) {
    if (!textExt.test(rel) || rel === 'tests/site-contracts.test.js') continue;
    const full = path.join(projectRoot, rel);
    if (!fs.existsSync(full)) continue;
    const content = fs.readFileSync(full, 'utf8');
    for (const re of forbidden) {
      if (re.test(content)) {
        violations.push(`${rel} matched ${re}`);
        break;
      }
    }
  }
  assert.deepEqual(violations, [], `Found forbidden local paths: ${violations.join('; ')}`);
});

test('social share metadata supports WeChat/QQ crawlers with PNG fallback, itemprop, apple-touch-icon, and non-blocking fonts', () => {
  const meta = readProjectFile('_includes/meta.html');
  const head = readProjectFile('_includes/head.html');
  const fonts = readProjectFile('_includes/fonts.html');
  const layout = readProjectFile('_layouts/default.html');

  // Schema itemprop tags for WeChat/QQ fallback crawlers
  assert.match(meta, /<meta itemprop="name" content="/);
  assert.match(meta, /<meta itemprop="description" content="/);
  assert.match(meta, /<meta itemprop="image" content="\{\{\s*share_image_url\s*\}\}"/);
  // .webp / .svg covers must fall back to a PNG share image
  assert.match(meta, /share_image_down contains '\.webp'/);
  assert.match(meta, /assign share_image = "\/images\/jack-avatar\.png"/);
  assert.match(meta, /<meta property="og:image" content="\{\{\s*share_image_url\s*\}\}"/);

  // Explicit PNG icon and apple-touch-icon in head
  assert.match(head, /<link rel="icon" href="\{\{\s*site\.baseurl\s*\}\}\/images\/jack-avatar\.png"[^>]*type="image\/png"/);
  assert.match(head, /<link rel="apple-touch-icon" href="\{\{\s*site\.baseurl\s*\}\}\/images\/jack-avatar\.png"/);

  // Visually hidden (non display:none) WeChat fallback image inside body
  assert.match(layout, /class="wx-share-fallback"[^>]*aria-hidden="true"/);
  assert.doesNotMatch(layout, /class="wx-share-fallback"[^>]*display\s*:\s*none/i);
  assert.match(layout, /<img src="\{\{\s*wx_share_img \| absolute_url\s*\}\}" width="460" height="460"/);

  // Google Fonts must not use render-blocking <link rel="stylesheet"> outside <noscript>
  const fontsWithoutNoscript = fonts.replace(/<noscript>[\s\S]*?<\/noscript>/gi, '');
  assert.doesNotMatch(
    fontsWithoutNoscript,
    /<link[^>]+fonts\.googleapis\.com[^>]+rel="stylesheet"|<link[^>]+rel="stylesheet"[^>]+fonts\.googleapis\.com/i
  );

  // Core top-level pages all declare explicit front matter descriptions
  const corePages = [
    'index.html',
    'about.md',
    'brief/index.html',
    'market/index.html',
    'housing/index.html',
    'population/index.html',
    'releases/index.html',
    'indie/index.html',
    'models/index.html',
    'tools/index.html',
    'skills/index.html',
    'archive/index.html',
    'topics/index.html',
    'tags/index.html'
  ];
  for (const rel of corePages) {
    const content = readProjectFile(rel);
    const fm = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    assert.ok(fm, `${rel} should have front matter`);
    assert.match(fm[1], /^description:\s*\S+/m, `${rel} should define a non-empty description`);
  }
});
