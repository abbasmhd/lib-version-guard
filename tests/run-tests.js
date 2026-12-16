#!/usr/bin/env node
// Runs lib-version-guard against each fixture in tests/fixtures.
// The script reads the repository root from the working directory, or from --root.
//
// Usage: node tests/run-tests.js

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const SCRIPT = path.join(__dirname, '..', 'lib-version-guard.js');
const FIXTURES = path.join(__dirname, 'fixtures');
const temps = [];

function tempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lvg-'));
  temps.push(dir);
  return dir;
}

function setup(name) {
  const dir = tempDir();
  fs.cpSync(path.join(FIXTURES, name), dir, { recursive: true });
  return dir;
}

function run(dir, args = [], options = {}) {
  const result = spawnSync(process.execPath, [SCRIPT, ...args], {
    encoding: 'utf8',
    cwd: options.cwd ?? dir,
  });
  if (result.error) return { status: result.status, output: String(result.error) };
  return { status: result.status, output: (result.stdout || '') + (result.stderr || '') };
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

  'local range: non-exact local specifiers fail'() {
    const r = run(setup('local-range'));
    assert.strictEqual(r.status, 1);
    assert.match(r.output, /Found 2 version mismatch/);
    assert.match(r.output, /\^0\.1\.0/);
    assert.match(r.output, /workspace:\*/);
  },

  'local dependency: a wrong pin fails'() {
    const r = run(setup('local-dep'));
    assert.strictEqual(r.status, 1);
    assert.match(r.output, /dependency/);
    assert.match(r.output, /library version/);
    assert.match(r.output, /0\.0\.1/);
    assert.match(r.output, /0\.1\.0/);
  },

  'local file: a file: link to a sibling fails'() {
    const r = run(setup('local-file'));
    assert.strictEqual(r.status, 1);
    assert.match(r.output, /file:\.\.\/lib-b/);
    assert.match(r.output, /library version/);
  },

  'local fix: rewrites local peers and dependencies to the library version'() {
    const dir = setup('local-fix');
    const fixed = run(dir, ['--fix']);
    assert.strictEqual(fixed.status, 0);
    assert.match(fixed.output, /Fixed 2 mismatch\(es\) in 1 library file/);

    const lib = readJson(path.join(dir, 'projects', 'lib-a', 'package.json'));
    assert.strictEqual(lib.peerDependencies['lib-b'], '0.1.0');
    assert.strictEqual(lib.dependencies['lib-b'], '0.1.0');
    assert.strictEqual(run(dir).status, 0);
  },

  'local missing version: --fix leaves the dependency in place'() {
    const dir = setup('local');
    const libBPath = path.join(dir, 'projects', 'lib-b', 'package.json');
    const libB = readJson(libBPath);
    delete libB.version;
    fs.writeFileSync(libBPath, JSON.stringify(libB, null, 2) + '\n');

    const libAPath = path.join(dir, 'projects', 'lib-a', 'package.json');
    const before = fs.readFileSync(libAPath, 'utf8');
    const r = run(dir, ['--fix']);
    assert.strictEqual(r.status, 1);
    assert.match(r.output, /missing version/);
    assert.strictEqual(fs.readFileSync(libAPath, 'utf8'), before);
  },

  'file links: third-party file: specifiers are left unchanged'() {
    const dir = setup('file-link');
    const file = path.join(dir, 'projects', 'lib-a', 'package.json');
    const before = fs.readFileSync(file, 'utf8');
    const r = run(dir, ['--fix']);
    assert.strictEqual(r.status, 0);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), before);
  },

  'config: ignore list skips the listed package'() {
    const r = run(setup('config'));
    assert.strictEqual(r.status, 0);
    assert.match(r.output, /in sync/);
  },

  'config: skipDirs are added to the defaults'() {
    const r = run(setup('skip-dirs'));
    assert.strictEqual(r.status, 0);
    assert.match(r.output, /in sync across 1 library/);
  },

  'config: skipDirs must be an array of strings'() {
    const dir = setup('in-sync');
    fs.writeFileSync(
      path.join(dir, 'lib-version-guard.config.json'),
      JSON.stringify({ skipDirs: 'coverage' })
    );
    const r = run(dir);
    assert.strictEqual(r.status, 1);
    assert.match(r.output, /skipDirs must be an array of strings/);
  },

  'root: --root overrides the working directory'() {
    const dir = setup('in-sync');
    const r = run(dir, ['--root', dir], { cwd: os.tmpdir() });
    assert.strictEqual(r.status, 0);
    assert.match(r.output, /in sync across 2 libraries/);
  },

  'root: missing package.json exits with a clear error'() {
    const r = run(tempDir());
    assert.strictEqual(r.status, 1);
    assert.match(r.output, /No package.json found/);
  },

  'root: missing libraries directory exits with a clear error'() {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"t"}\n');
    const r = run(dir);
    assert.strictEqual(r.status, 1);
    assert.match(r.output, /Libraries directory not found/);
  },
};

let failed = 0;
try {
  for (const [name, test] of Object.entries(tests)) {
    try {
      test();
      console.log(`PASS ${name}`);
    } catch (err) {
      failed++;
      console.log(`FAIL ${name}\n  ${err.message}`);
    }
  }
} finally {
  for (const dir of temps) fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`\n${Object.keys(tests).length - failed}/${Object.keys(tests).length} passed`);
process.exit(failed > 0 ? 1 : 0);
