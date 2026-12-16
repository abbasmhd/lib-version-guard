# lib-version-guard

A small Node.js script that checks that the versions declared in each library's `package.json` match the root `package.json`.

## What it checks

- **peerDependencies**: compared with the root's entry as an exact string (ranges such as `^1.1.1` included).
- **dependencies**: the range string must match the root's entry exactly.
- **Local workspace packages**: compared with the library's own `version` field.

Entries that are missing from the root, or that use `file:` links, are skipped or reported.

The script exits with code `1` when it finds mismatches, so it can be used in CI.

## Usage

```bash
node lib-version-guard.js
```

Or, after installing the package:

```bash
npx lib-version-guard
```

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
