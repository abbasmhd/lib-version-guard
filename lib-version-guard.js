#!/usr/bin/env node
// Checks that each library's versions match the root package.json:
//   - peerDependencies: compared with the root's entry as an exact string (ranges like "^1.1.1" included)
//   - dependencies: the range string must match the root's entry exactly
//   - local workspace packages are compared with the library's own "version" field
// Entries that are not in the root, or that use file: links, are skipped.
//
// Usage:
//   node lib-version-guard.js          check only (exits 1 on mismatches)
//   node lib-version-guard.js --fix    rewrite mismatched library entries to the expected values
//
// Optional config file: lib-version-guard.config.json in the root directory.
//   {
//     "libsDir": "projects",            directory to scan for library package.json files
//     "skipDirs": ["node_modules", "dist"],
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

const FIX = process.argv.slice(2).includes('--fix');

const root = path.resolve(__dirname, '..');
const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const rootVersions = { ...rootPkg.dependencies, ...rootPkg.devDependencies };

const DEFAULT_CONFIG = {
  libsDir: 'projects',
  skipDirs: ['node_modules', 'dist'],
  checkPeers: true,
  checkDependencies: true,
  ignore: [],
};

const configPath = path.join(root, 'lib-version-guard.config.json');
const config = {
  ...DEFAULT_CONFIG,
  ...(fs.existsSync(configPath) ? JSON.parse(fs.readFileSync(configPath, 'utf8')) : {}),
};
const SKIP_DIRS = new Set(config.skipDirs);
const IGNORE = new Set(config.ignore);

// Finds every package.json under the libraries directory that has a "name".
// Skips directories listed in skipDirs so built output is never treated as a source project.
function findPackageJsonFiles(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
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

const libs = findPackageJsonFiles(path.join(root, config.libsDir))
  .map((file) => ({ file, pkg: JSON.parse(fs.readFileSync(file, 'utf8')) }))
  .filter(({ pkg }) => typeof pkg.name === 'string');

// Map of local library name (e.g. "@scope/models") -> its version
const localVersions = Object.fromEntries(libs.map(({ pkg }) => [pkg.name, pkg.version]));

const isExactVersion = (value) => /^\d+\.\d+\.\d+(-[\w.]+)?$/.test(value);

const problems = [];
const notInRoot = [];

for (const { file, pkg } of libs) {
  const library = path.relative(root, file);

  if (config.checkPeers) {
    const peers = pkg.peerDependencies || {};

    for (const [name, wanted] of Object.entries(peers)) {
      if (IGNORE.has(name)) continue;
      if (!(name in localVersions) && rootVersions[name] === undefined) {
        notInRoot.push({ library, type: 'peer', package: name, version: wanted });
        continue;
      }
      // Local workspace packages must be exact pins; third-party ranges (e.g. "^1.1.1") are compared as strings.
      if (!isExactVersion(wanted) && name in localVersions) continue;

      let actual;
      let expectedFrom;
      if (name in localVersions) {
        actual = localVersions[name];
        expectedFrom = 'library version';
      } else {
        actual = rootVersions[name];
        expectedFrom = 'root';
        if (actual === undefined || actual.startsWith('file:')) continue;
      }

      if (actual !== wanted) {
        problems.push({
          file,
          pkg,
          section: 'peerDependencies',
          library,
          type: 'peer',
          package: name,
          libraryValue: wanted,
          expectedFrom,
          expectedValue: actual,
        });
      }
    }
  }

  if (config.checkDependencies) {
    // dependencies: compare the exact range string with the root's entry
    const deps = pkg.dependencies || {};
    for (const [name, wanted] of Object.entries(deps)) {
      if (IGNORE.has(name)) continue;
      if (name in localVersions) continue;
      const actual = rootVersions[name];
      if (actual === undefined) {
        notInRoot.push({ library, type: 'dependency', package: name, version: wanted });
        continue;
      }
      if (actual.startsWith('file:')) continue;

      if (actual !== wanted) {
        problems.push({
          file,
          pkg,
          section: 'dependencies',
          library,
          type: 'dependency',
          package: name,
          libraryValue: wanted,
          expectedFrom: 'root',
          expectedValue: actual,
        });
      }
    }
  }
}

// --fix: write the expected value into each mismatched library entry.
if (FIX && problems.length > 0) {
  const touched = new Set();
  for (const p of problems) {
    p.pkg[p.section][p.package] = p.expectedValue;
    touched.add(p.file);
  }
  for (const file of touched) {
    const pkg = libs.find((l) => l.file === file).pkg;
    fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n');
  }
  console.log(
    `${GREEN}Fixed ${problems.length} mismatch(es) in ${touched.size} library file(s).${RESET}`
  );
  problems.length = 0;
}

// Draws a bordered table. Headers are white. Each column has its own cell color.
function renderTable(headers, rows, columnColors) {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => String(r[i]).length))
  );
  const line = (l, m, r) =>
    l + widths.map((w) => '─'.repeat(w + 2)).join(m) + r;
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
  console.log(`${YELLOW}${notInRoot.length} peer/dependency entries are not in the root package.json:${RESET}`);
  console.log(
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
  console.error(`${YELLOW}Align the versions above, or run with --fix to align them automatically.${RESET}`);
  process.exit(1);
}

if (notInRoot.length > 0) {
  console.error(
    `${RED}Add the entries above to the root package.json, or remove them from the libraries, then run this script again.${RESET}`
  );
  process.exit(1);
}

console.log(`${GREEN}Peer versions are in sync across ${libs.length} libraries.${RESET}`);
