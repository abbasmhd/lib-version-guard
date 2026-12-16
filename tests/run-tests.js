#!/usr/bin/env node
// Runs lib-version-guard against each fixture in tests/fixtures.
// Each fixture is copied to a temp folder with the script placed in scripts/,
// because the script reads the root package.json from the folder above it.
//
// Usage: node tests/run-tests.js

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'lib-version-guard.js');
const FIXTURES = path.join(__dirname, 'fixtures');

function setup(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvg-'));
  fs.cpSync(path.join(FIXTURES, name), dir, { recursive: true });
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.copyFileSync(SCRIPT, path.join(dir, 'scripts', 'lib-version-guard.js'));
  return dir;
}

function run(dir, args = []) {
  const result = spawnSync(
    process.execPath,
    [path.join(dir, 'scripts', 'lib-version-guard.js'), ...args],
    { encoding: 'utf8' }
  );
  return { status: result.status, output: result.stdout + result.stderr };
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

const tests = {
  'in-sync: passes with exit 0'() {
    const r = run(setup('in-sync'));
    assert.strictEqual(r.status, 0);
    assert.match(r.output, /in sync across 2 libraries/);
  },

  'mismatch: fails with exit 1'() {
    const r = run(setup('mismatch'));
    assert.strictEqual(r.status, 1);
    assert.match(r.output, /Found 1 version mismatch/);
  },

  'fix: corrects mismatches and the next check passes'() {
    const dir = setup('fix');
    const fixed = run(dir, ['--fix']);
    assert.strictEqual(fixed.status, 0);
    assert.match(fixed.output, /Fixed 2 mismatch\(es\) in 1 library file/);

    const lib = readJson(path.join(dir, 'projects', 'lib-a', 'package.json'));
    assert.strictEqual(lib.peerDependencies.x, '1.0.0');
    assert.strictEqual(lib.dependencies.x, '1.0.0');

    assert.strictEqual(run(dir).status, 0);
  },

  'not-in-root: reports entries missing from the root and exits 1'() {
    const r = run(setup('not-in-root'));
    assert.strictEqual(r.status, 1);
    assert.match(r.output, /not in the root package.json/);
    assert.match(r.output, /3\.0\.0/);
  },

  'local: compares local packages against the library version'() {
    const r = run(setup('local'));
    assert.strictEqual(r.status, 1);
    assert.match(r.output, /library version/);
    assert.match(r.output, /0\.2\.0/);
  },

  'config: ignore list skips the listed package'() {
    const r = run(setup('config'));
    assert.strictEqual(r.status, 0);
    assert.match(r.output, /in sync/);
  },
};

let failed = 0;
for (const [name, test] of Object.entries(tests)) {
  try {
    test();
    console.log(`PASS ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL ${name}\n  ${err.message}`);
  }
}

console.log(`\n${Object.keys(tests).length - failed}/${Object.keys(tests).length} passed`);
process.exit(failed > 0 ? 1 : 0);
