const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readFile(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('dead legacy assets and unused templates are removed', () => {
  assert.equal(fs.existsSync(path.join(ROOT, '_includes/nav.html')), false, '_includes/nav.html should be removed');
  assert.equal(fs.existsSync(path.join(ROOT, 'music/bg.mp3')), false, 'music/bg.mp3 should be removed');
});

test('head and fonts avoid render-blocking third-party scripts and duplicate viewport tags', () => {
  const head = readFile('_includes/head.html');
  const meta = readFile('_includes/meta.html');
  const fonts = readFile('_includes/fonts.html');

  assert.doesNotMatch(head, /kit\.fontawesome\.com/, 'unused FontAwesome script must not be loaded');
  assert.doesNotMatch(head, /html5shiv/, 'obsolete IE9 html5shiv must not be loaded');
  assert.match(head, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.doesNotMatch(meta, /name=['"]viewport['"]/, 'meta.html must not emit a duplicate viewport tag');
  assert.doesNotMatch(meta, /maximum-scale/, 'viewport must never block pinch-to-zoom');

  assert.match(fonts, /rel="preload" as="style"/, 'webfonts CSS should preload non-blockingly');
  assert.match(fonts, /Material\+Symbols\+Rounded[^"]+display=block/, 'Material Symbols should prevent ligature flash');
});

test('SEO metadata includes canonical URL, Open Graph image/type, and Twitter card', () => {
  const meta = readFile('_includes/meta.html');
  assert.match(meta, /<link rel="canonical" href="/);
  assert.match(meta, /property="og:type"/);
  assert.match(meta, /property="og:url"/);
  assert.match(meta, /property="og:image"/);
  assert.match(meta, /name="twitter:card" content="summary_large_image"/);
});

test('config enables compressed Sass, local favicon, RSS link, and excludes dev scripts', () => {
  const config = readFile('_config.yml');
  assert.match(config, /sass:\s*\n\s+style:\s*:compressed/);
  assert.match(config, /^favicon:\s*\/images\/favicon\.svg/m);
  assert.ok(fs.existsSync(path.join(ROOT, 'images', 'favicon.svg')), 'images/favicon.svg must exist');
  assert.match(config, /^\s+rss:\s*feed\.xml/m);
  assert.match(config, /- scripts/);
  assert.match(config, /- serve\.sh/);
  assert.match(config, /- upload\.sh/);
});

test('Disqus comments are click-to-load with zero eager third-party embed on initial render', () => {
  const disqus = readFile('_includes/disqus.html');
  assert.doesNotMatch(disqus, /disqus\.com\/embed\.js/, 'disqus.html must not inject embed.js eagerly');
  assert.match(disqus, /data-load-disqus=/);
  assert.match(disqus, /id="disqus_thread" hidden/);

  const siteJs = readFile('assets/js/site.js');
  assert.match(siteJs, /setupOnDemandComments/);
  assert.match(siteJs, /setupArticleImages/);
  assert.match(siteJs, /setupScrollChrome/);
  assert.match(siteJs, /prefetchSearchIndex/);
  assert.doesNotMatch(siteJs, /search_plus_index\.json/, 'legacy GitBook search fetch must be removed');
});

test('post layout renders tag-matched related reading and default layout exposes back-to-top', () => {
  const postLayout = readFile('_layouts/post.html');
  assert.match(postLayout, /class="related-posts"/);
  assert.match(postLayout, /相关阅读/);

  const defaultLayout = readFile('_layouts/default.html');
  assert.match(defaultLayout, /data-back-to-top/);
});

test('Baidu Analytics is configured and loaded asynchronously without blocking or local pollution', () => {
  const config = readFile('_config.yml');
  assert.match(config, /^baidu_analytics:\s*ee103fe8165dc72eb3fd485fbb7b9c6c/m);

  const analytics = readFile('_includes/analytics.html');
  assert.match(analytics, /hm\.async = true;/);
  assert.match(analytics, /https:\/\/hm\.baidu\.com\/hm\.js\?\{\{ site\.baidu_analytics \}\}/);
  assert.match(analytics, /localhost/);
});
