# lib-version-guard

A small Node.js script that checks that the versions declared in each library's `package.json` match the root `package.json`.

## What it checks

- **peerDependencies**: compared with the root's entry as an exact string (ranges such as `^1.1.1` included).
- **dependencies**: the range string must match the root's entry exactly.
- **Local workspace packages** in either section: the specifier must equal that package's `version` field. A range, a `workspace:` protocol, or a `file:` link is a mismatch.

Entries missing from the root are reported and fail the run. Third-party `file:` links are skipped.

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

Run it from the repository root. That working directory is the root the script reads. `--root` points at a different directory.

```bash
npx lib-version-guard
npx lib-version-guard --fix
npx lib-version-guard --root path/to/repo
```

### Fixing mismatches

`--fix` rewrites each mismatched entry in the library `package.json` files to the expected value. It doesn't touch the root `package.json`. Entries missing from the root are still reported. A library that has no `version` is reported and left unchanged.

## Configuration

Optional. Create `lib-version-guard.config.json` in the root directory:

```json
{
  "libsDir": "projects",
  "skipDirs": ["coverage"],
  "checkPeers": true,
  "checkDependencies": true,
  "ignore": ["some-package"]
}
```

| Option | Default | Description |
| --- | --- | --- |
| `libsDir` | `"projects"` | Directory to scan for library `package.json` files |
| `skipDirs` | `node_modules`, `dist` | Extra directory names to skip. Configured names are added to those two defaults |
| `checkPeers` | `true` | Compare `peerDependencies` |
| `checkDependencies` | `true` | Compare `dependencies` |
| `ignore` | `[]` | Package names to skip |

## Expected layout

The script reads `package.json` from the working directory (or from `--root`) and scans `projects/` there:

```
my-repo/
├── package.json        <- root, versions are read from here
├── lib-version-guard.config.json   <- optional
└── projects/
    ├── lib-a/package.json
    └── lib-b/package.json
```

Install the package and run `lib-version-guard` from `my-repo`. The script does not need to live inside that repository.

## License

MIT. See [LICENSE](LICENSE).
