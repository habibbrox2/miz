# Publishing `miz` to npm

Status: **prepared, not published.** `"private": false` is set in `package.json`, `npm run build` passes, and the tarball was inspected with `npm pack --dry-run`. Publishing is an owner action and needs explicit approval.

## Current state (checked 2026-12-25)

- Package: `miz@0.3.0`, unscoped, registry `https://registry.npmjs.org/`.
- `npm whoami` fails with `E401 Unauthorized` / `ENEEDAUTH`. The machine is not logged in.
- `npm view miz` returns `404`. The name was free at the time of the check.
- `npm run build` exits `0` and writes `dist/src/mcp/server.js` (MCP stdio server) and the other compiled files.
- `npm pack --dry-run` reports 252 files, 230.0 kB packed (1.2 MB unpacked). It includes `package.json` and all compiled runtime files under `dist/src/`, including the UAB and enterprise security modules. It does not include `tests/`, `dist/tests/` or source files.
- Bin entries: `miz`, `made-in-zinjira`, and `specweft`, all pointing to `dist/src/mcp/server.js`.
- The extracted tarball starts with `node dist/src/mcp/server.js`, answers an MCP `initialize` request, and lists the `miz.*` tools without the DSH files present.

## Before you start

- Get explicit owner approval to publish. The license is approved: MIT. `package.json` sets `"license": "MIT"`, and `LICENSE` holds the MIT text (see `docs/governance/license-evaluation.md`).
- Log in to the owner npm account. Enable two-factor authentication (2FA).
- Work from the repository root (`F:\Development\Tools\MIZ`) on an approved branch, with a clean working tree.

## Exact publish steps

### 1. Log in to npm

```powershell
npm login
npm whoami
```

`npm whoami` must print your npm username. If it fails with `ENEEDAUTH`, log in again.

### 2. Confirm the package name is free

```powershell
npm view miz version
```

Expected before the first publish: `404 Not Found`. If the name exists, stop and choose a scoped name such as `@miz-bangladesh-labs/miz`.

### 3. Run the checks

```powershell
npm run lint
npm run build
npm test
```

Expected: lint exits `0`, build exits `0`, all tests pass.

### 4. Preview the tarball (no upload)

```powershell
npm pack --dry-run
```

Check the output:

- Name is `miz`, version is `0.3.0`.
- `dist/src/mcp/server.js` is listed.
- No `tests/`, `dist/tests/`, `src/`, `docs/`, `website/`, `widget/`, `.env`, token, `node_modules`, `runtime`, or `deepseek-harness-bridge` files are listed.
- Run `npm run build` first so `dist/` is current; the `files` list ships the built `dist/src` folders.

Optional local install test (still no upload):

```powershell
npm pack
# Copy miz-0.3.0.tgz to a temp folder, then:
npm init -y
npm install .\miz-0.3.0.tgz
dir node_modules\.bin
```

Delete the `.tgz` file after the test.

### 5. Dry-run publish (optional final gate, no upload)

```powershell
npm publish --dry-run --access public
```

### 6. Publish (owner only, explicit approval required)

```powershell
npm publish --access public
```

If the account uses 2FA for writes, add the current code:

```powershell
npm publish --access public --otp 123456
```

Wait for the registry confirmation for `miz@0.3.0`.

### 7. Verify the published package

```powershell
npm view miz version
npm view miz dist-tags
npm view miz bin
```

Expected: version `0.3.0`, tag `latest`, and all bin names (`miz`, `made-in-zinjira`, `specweft`).

Install test in a temp folder:

```powershell
npm init -y
npm install miz@0.3.0
dir node_modules\.bin
```

Confirm that `node_modules\miz\dist\src\mcp\server.js` exists and that both command shims exist. Each shim starts the MCP stdio server; send an MCP `initialize` request on stdin to check it responds.

### 8. Publish a later release

1. Change the version (`npm version patch`, `minor`, or `major`; add `--no-git-tag-version` if you do not want a commit or tag).
2. Run `npm run lint`, `npm run build`, and `npm test`.
3. Run `npm pack --dry-run`.
4. Run `npm publish --access public`.

Never reuse a version that is already published. npm rejects it.

## Rollback

- Prefer deprecation:

```powershell
npm deprecate miz@0.3.0 "Reason for deprecation"
```

- Unpublish only within 72 hours and only with explicit owner approval (this is destructive):

```powershell
npm unpublish miz@0.3.0
```

## Security rules

- Never commit `.npmrc` or npm tokens.
- Use `npm login` on the owner machine. In CI, store a granular read/write token as a secret named `NODE_AUTH_TOKEN`.
- Do not paste tokens into chat, logs, or issues.
- Keep 2FA enabled.
- Agents must not run `npm publish` without explicit owner approval.

## Known notes

- `package.json` has a `files` list that ships only the runtime folders under `dist/src/` plus `README.md`, `README.bn.md`, and `LICENSE` (npm always adds `package.json`). Tests, source, docs, website, widget, compiled tests, and the DSH bridge files are excluded. The DSH source (`src/deepseek-harness-bridge.ts`) and test (`tests/unit/deepseek-harness-bridge.test.ts`) are tracked in Git, but the `files` allowlist keeps them, and their `dist` output, out of the npm tarball.
- `dist/` is generated and ignored by git. Run `npm run build` before `npm pack` or `npm publish`; otherwise the tarball has no compiled runtime files.
- The DSH bridge is loaded lazily. A packed install without the DSH files starts normally; DSH tool calls return the error `DeepSeek Harness integration is not available in this package build`. To ship DSH later, include its compiled output in the `files` allowlist.
- The `files` list names each shipped `dist/src` folder. If a new top-level module is added directly under `src/`, add its folder or file to `files`.
- `dist/bin` (including the optional native runner exe) is not shipped. The active host-native command path does not need it.
- `npm pack --dry-run` is the source of truth for the exact tarball contents.
