# lib-version-guard

A small Node.js script that checks that the versions declared in each library's `package.json` match the root `package.json`.

## What it checks

- **peerDependencies**: compared with the root's entry as an exact string (ranges such as `^1.1.1` included).
- **dependencies**: the range string must match the root's entry exactly.
- **Local workspace packages**: compared with the library's own `version` field.

Entries that are missing from the root, or that use `file:` links, are skipped or reported.

The script exits with code `1` when it finds mismatches, so it can be used in CI.

## Example output

Output when a library's peer dependency doesn't match the root:

```
Found 1 version mismatch(es):
┌─────────────────────────────┬──────┬─────────┬───────────────┬───────────────┬────────────────┐
│ Library                     │ Type │ Package │ Library value │ Expected from │ Expected value │
├─────────────────────────────┼──────┼─────────┼───────────────┼───────────────┼────────────────┤
│ projects\lib-a\package.json │ peer │ x       │ 2.0.0         │ root          │ 1.0.0          │
└─────────────────────────────┴──────┴─────────┴───────────────┴───────────────┴────────────────┘
Align the versions above, or run with --fix to align them automatically.
```

## Good fits

- **React component libraries**: several packages that each list `react` and `react-dom` as peer dependencies.
- **Vue, Svelte, or Ember addon sets**: packages that must all target the same framework version.
- **Storybook addons**: addon packages that have to match the Storybook core version.
- **Design systems**: a set of UI packages that share tokens or base components.
- **Node.js monorepos** with shared internal packages, such as Nx, Turborepo, Lerna, or pnpm and npm workspaces.
- **Backend services** that split code into shared internal libraries.

## Usage

```bash
node lib-version-guard.js
```

Or, after installing the package:

```bash
npx lib-version-guard
```

To fix mismatches automatically:

```bash
npx lib-version-guard --fix
```

### Fixing mismatches

```bash
node lib-version-guard.js --fix
```

`--fix` rewrites each mismatched entry in the library `package.json` files to the expected value. It doesn't touch the root `package.json`, and entries missing from the root are still reported.

## Configuration

Optional. Create `lib-version-guard.config.json` in the root directory:

```json
{
  "libsDir": "projects",
  "skipDirs": ["node_modules", "dist"],
  "checkPeers": true,
  "checkDependencies": true,
  "ignore": ["some-package"]
}
```

| Option | Default | Description |
| --- | --- | --- |
| `libsDir` | `"projects"` | Directory to scan for library `package.json` files |
| `skipDirs` | `["node_modules", "dist"]` | Directory names to skip while scanning |
| `checkPeers` | `true` | Compare `peerDependencies` |
| `checkDependencies` | `true` | Compare `dependencies` |
| `ignore` | `[]` | Package names to skip |

## Expected layout

The script reads the root `package.json` from the parent directory of the script and scans `projects/` in that root for library `package.json` files:

```
my-repo/
├── package.json        <- root, versions are read from here
├── projects/
│   ├── lib-a/package.json
│   └── lib-b/package.json
└── scripts/
    └── lib-version-guard.js
```

## License

MIT. See [LICENSE](LICENSE).
