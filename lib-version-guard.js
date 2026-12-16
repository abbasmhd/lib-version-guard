#!/usr/bin/env node
// Checks that each library's versions match the repository root package.json:
//   - peerDependencies and dependencies: exact string match with the root entry
//   - local workspace packages in either section: exact match with that package's "version"
// Third-party file: links are skipped. Entries missing from the root fail the run.
//
// Run from the repository root (or pass --root):
//   node lib-version-guard.js          check only (exits 1 on mismatches)
//   node lib-version-guard.js --fix    rewrite mismatched library entries to the expected values
//   node lib-version-guard.js --root <dir>
//
// Optional config file: lib-version-guard.config.json in the root directory.
//   {
//     "libsDir": "projects",            directory to scan for library package.json files
//     "skipDirs": ["coverage"],         added to the defaults: node_modules and dist
//     "checkPeers": true,               compare peerDependencies
//     "checkDependencies": true,        compare dependencies
//     "ignore": ["some-package"]        package names to skip
//   }

const fs = require('fs');
const path = require('path');

const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const WHITE = '\x1b[97m';
const RESET = '\x1b[0m';

const DEFAULT_CONFIG = {
  libsDir: 'projects',
  skipDirs: ['node_modules', 'dist'],
  checkPeers: true,
  checkDependencies: true,
  ignore: [],
};

function fail(message) {
  console.error(`${RED}${message}${RESET}`);
  process.exit(1);
}

function parseArgs(argv) {
  let fix = false;
  let root = process.cwd();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--fix') {
      fix = true;
    } else if (arg === '--root' || arg.startsWith('--root=')) {
      const value = arg === '--root' ? argv[++i] : arg.slice('--root='.length);
      if (!value) fail('Missing value for --root');
      root = path.resolve(value);
    } else {
      fail(`Unknown argument: ${arg}`);
    }
  }
  return { fix, root };
}

function readJson(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    fail(`Cannot read ${file}: ${err.message}`);
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    fail(`Invalid JSON in ${file}: ${err.message}`);
  }
}

function requireStringArray(value, label) {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    fail(`${label} must be an array of strings`);
  }
  return value;
}

function optionalBoolean(value, label, fallback) {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') fail(`${label} must be a boolean`);
  return value;
}

function objectSection(pkg, section, label) {
  const value = pkg[section];
  if (value === undefined) return undefined;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fail(`${label} ${section} must be an object`);
  }
  return value;
}

function loadConfig(root) {
  const configPath = path.join(root, 'lib-version-guard.config.json');
  let user = {};
  if (fs.existsSync(configPath)) {
    user = readJson(configPath);
    if (user === null || typeof user !== 'object' || Array.isArray(user)) {
      fail('lib-version-guard.config.json must be a JSON object');
    }
  }
  if (user.libsDir !== undefined && typeof user.libsDir !== 'string') {
    fail('libsDir must be a string');
  }
  const extraSkip = user.skipDirs === undefined ? [] : requireStringArray(user.skipDirs, 'skipDirs');
  const ignore = user.ignore === undefined ? [] : requireStringArray(user.ignore, 'ignore');
  return {
    libsDir: user.libsDir === undefined ? DEFAULT_CONFIG.libsDir : user.libsDir,
    skipDirs: [...new Set([...DEFAULT_CONFIG.skipDirs, ...extraSkip])],
    checkPeers: optionalBoolean(user.checkPeers, 'checkPeers', DEFAULT_CONFIG.checkPeers),
    checkDependencies: optionalBoolean(
      user.checkDependencies,
      'checkDependencies',
      DEFAULT_CONFIG.checkDependencies
    ),
    ignore,
  };
}

const { fix: FIX, root } = parseArgs(process.argv.slice(2));

const rootPkgPath = path.join(root, 'package.json');
if (!fs.existsSync(rootPkgPath)) fail(`No package.json found in ${root}`);
const rootPkg = readJson(rootPkgPath);
if (rootPkg === null || typeof rootPkg !== 'object' || Array.isArray(rootPkg)) {
  fail(`${rootPkgPath} must contain a JSON object`);
}
const rootVersions = Object.assign(
  Object.create(null),
  objectSection(rootPkg, 'dependencies', 'Root package.json'),
  objectSection(rootPkg, 'devDependencies', 'Root package.json')
);

const config = loadConfig(root);
const SKIP_DIRS = new Set(config.skipDirs);
const IGNORE = new Set(config.ignore);

// Finds every package.json under the libraries directory that has a "name".
// Skips directories listed in skipDirs so built output and installed packages are never treated as source projects.
function findPackageJsonFiles(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (err) {
    fail(`Cannot read libraries directory ${dir}: ${err.message}`);
  }
  const found = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        found.push(...findPackageJsonFiles(path.join(dir, entry.name)));
      }
    } else if (entry.name === 'package.json') {
      found.push(path.join(dir, entry.name));
    }
  }
  return found;
}

const libsDir = path.join(root, config.libsDir);
if (!fs.existsSync(libsDir)) fail(`Libraries directory not found: ${libsDir}`);

const libs = findPackageJsonFiles(libsDir)
  .map((file) => {
    const pkg = readJson(file);
    if (pkg === null || typeof pkg !== 'object' || Array.isArray(pkg)) {
      fail(`${file} must contain a JSON object`);
    }
    return { file, pkg };
  })
  .filter(({ pkg }) => typeof pkg.name === 'string');

// Map of local library name (e.g. "@scope/models") -> its version.
// A null prototype keeps names such as "constructor" from matching Object.prototype.
const localVersions = Object.create(null);
for (const { pkg } of libs) localVersions[pkg.name] = pkg.version;

const problems = [];
const notInRoot = [];

function isFileLink(value) {
  return typeof value === 'string' && value.startsWith('file:');
}

function checkEntries(file, pkg, library, section, type) {
  const deps = objectSection(pkg, section, library);
  if (deps === undefined) return;

  for (const [name, wanted] of Object.entries(deps)) {
    if (IGNORE.has(name)) continue;

    if (name in localVersions) {
      const expected = localVersions[name];
      if (expected !== wanted) {
        const fixable = typeof expected === 'string';
        problems.push({
          file,
          pkg,
          section,
          library,
          type,
          package: name,
          libraryValue: wanted,
          expectedFrom: 'library version',
          expectedValue: fixable ? expected : '(missing version)',
          fixable,
        });
      }
      continue;
    }

    if (rootVersions[name] === undefined) {
      notInRoot.push({ library, type, package: name, version: wanted });
      continue;
    }

    const actual = rootVersions[name];
    // Third-party file: links are local paths, not versions to align.
    if (isFileLink(actual) || isFileLink(wanted)) continue;

    if (actual !== wanted) {
      problems.push({
        file,
        pkg,
        section,
        library,
        type,
        package: name,
        libraryValue: wanted,
        expectedFrom: 'root',
        expectedValue: actual,
        fixable: typeof actual === 'string',
      });
    }
  }
}

for (const { file, pkg } of libs) {
  const library = path.relative(root, file);
  if (config.checkPeers) checkEntries(file, pkg, library, 'peerDependencies', 'peer');
  if (config.checkDependencies) checkEntries(file, pkg, library, 'dependencies', 'dependency');
}

// --fix: write the expected value into each mismatched library entry.
// Entries with no string to write (for example a library that has no version) stay in the report.
if (FIX && problems.some((p) => p.fixable)) {
  const touched = new Set();
  let fixed = 0;
  for (const p of problems) {
    if (!p.fixable) continue;
    p.pkg[p.section][p.package] = p.expectedValue;
    touched.add(p.file);
    fixed++;
  }
  for (const file of touched) {
    const pkg = libs.find((l) => l.file === file).pkg;
    fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
  }
  console.log(`${GREEN}Fixed ${fixed} mismatch(es) in ${touched.size} library file(s).${RESET}`);
  const remaining = problems.filter((p) => !p.fixable);
  problems.length = 0;
  problems.push(...remaining);
}

// Draws a bordered table. Headers are white. Each column has its own cell color.
function renderTable(headers, rows, columnColors) {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => String(r[i]).length))
  );
  const line = (l, m, r) => l + widths.map((w) => '─'.repeat(w + 2)).join(m) + r;
  const cells = (values, colors) =>
    '│' +
    values
      .map((v, i) => ` ${colors[i]}${String(v).padEnd(widths[i])}${RESET} `)
      .join('│') +
    '│';

  const headerColors = headers.map(() => WHITE);
  const out = [line('┌', '┬', '┐'), cells(headers, headerColors), line('├', '┼', '┤')];
  for (const row of rows) out.push(cells(row, columnColors));
  out.push(line('└', '┴', '┘'));
  return out.join('\n');
}

// Dependencies that the libraries declare but the root does not.
if (notInRoot.length > 0) {
  console.error(
    `${YELLOW}${notInRoot.length} peer/dependency entries are not in the root package.json:${RESET}`
  );
  console.error(
    renderTable(
      ['Library', 'Type', 'Package', 'Version'],
      notInRoot.map((d) => [d.library, d.type, d.package, d.version]),
      [YELLOW, YELLOW, YELLOW, YELLOW]
    )
  );
}

if (problems.length > 0) {
  console.error(`${RED}Found ${problems.length} version mismatch(es):${RESET}`);
  console.error(
    renderTable(
      ['Library', 'Type', 'Package', 'Library value', 'Expected from', 'Expected value'],
      problems.map((p) => [
        p.library,
        p.type,
        p.package,
        p.libraryValue,
        p.expectedFrom,
        p.expectedValue,
      ]),
      // Version cells are red so mismatches stand out; other cells are yellow.
      [YELLOW, YELLOW, YELLOW, RED, YELLOW, RED]
    )
  );
  console.error(
    `${YELLOW}Align the versions above, or run with --fix to align them automatically.${RESET}`
  );
  process.exit(1);
}

if (notInRoot.length > 0) {
  console.error(
    `${RED}Add the entries above to the root package.json, or remove them from the libraries, then run this script again.${RESET}`
  );
  process.exit(1);
}

const libraryNoun = libs.length === 1 ? 'library' : 'libraries';
console.log(`${GREEN}Versions are in sync across ${libs.length} ${libraryNoun}.${RESET}`);
