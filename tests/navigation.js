const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// Use the site's Ruby YAML parser so comments and field order do not affect validation.
function readNavigation(source = fs.readFileSync(path.join(__dirname, '../_config.yml'), 'utf8')) {
  const json = execFileSync('ruby', [
    '-ryaml', '-rjson', '-e',
    'puts JSON.generate(YAML.safe_load(STDIN.read, permitted_classes: [Symbol]).fetch("navigation"))'
  ], { input: source, encoding: 'utf8' });
  return JSON.parse(json);
}

function validateNavigation(items) {
  const urls = new Set();
  const pins = new Set();
  const collections = new Set();
  for (const { name, url, group, collection, pin } of items) {
    assert.ok(name && url && group, 'missing navigation name, url or group');
    assert.ok(!urls.has(url), 'duplicate navigation URL ' + url);
    urls.add(url);
    if (collection !== undefined) {
      assert.ok(!collections.has(collection), 'duplicate navigation collection ' + collection);
      collections.add(collection);
    }
    if (pin === undefined) continue;
    assert.ok(Number.isSafeInteger(pin) && pin > 0, 'pin must be a positive integer for ' + name);
    assert.ok(!pins.has(pin), 'duplicate pin ' + pin);
    pins.add(pin);
  }
}

module.exports = { readNavigation, validateNavigation };
