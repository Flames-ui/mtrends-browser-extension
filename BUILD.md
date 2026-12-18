# Building the MTrends extension from source

These steps reproduce the exact packages submitted to the browser stores. They were run as written for release 1.4.0.

## 1. Required software

| Software | Version | Notes |
| --- | --- | --- |
| Git | any recent 2.x | to clone and check out the release tag |
| Node.js | 22 or later (tested with 24.x) | build script and tests use only Node.js built-in modules |
| npm | ships with Node.js (tested with 11.x) | only runs the scripts in `package.json` |

There are **no dependencies to install** — no `node_modules`, no bundler, no transpiler, no minifier. The files in `extension/` are exactly the files in the packages, apart from the per-browser `manifest.json`.

Works on Linux, macOS and Windows (PowerShell or cmd). No environment variables, keys or accounts are needed.

## 2. Clone the repository

```sh
git clone https://github.com/Flames-ui/mtrends-browser-extension.git
cd mtrends-browser-extension
```

## 3. Check out the exact release

Every submitted version has a tag `v<version>`:

```sh
git fetch --tags
git checkout v1.4.0
```

The tag matches `version` in `extension/manifest.json`.

## 4. Install dependencies

None are required. (`npm install` is safe to run but installs nothing.)

## 5–9. Build the packages

All six packages at once:

```sh
npm run build
```

Or one browser at a time:

| Browser | Command | Output |
| --- | --- | --- |
| Opera | `npm run build:opera` | `dist/mtrends-extension-1.4.0-opera.zip` |
| Google Chrome | `npm run build:chrome` | `dist/mtrends-extension-1.4.0-chrome.zip` |
| Microsoft Edge | `npm run build:edge` | `dist/mtrends-extension-1.4.0-edge.zip` |
| Firefox | `npm run build:firefox` | `dist/mtrends-extension-1.4.0-firefox.zip` |
| Brave | `npm run build:brave` | `dist/mtrends-extension-1.4.0-brave.zip` |
| Vivaldi | `npm run build:vivaldi` | `dist/mtrends-extension-1.4.0-vivaldi.zip` |

(`npm run build:opera` is the same as `node scripts/build-extension.mjs opera`.)

Chrome, Edge, Brave and Vivaldi get the same Chromium manifest, so their ZIPs are byte-identical. Opera's manifest replaces `side_panel`/`sidePanel` with Opera's `sidebar_action`. Firefox's manifest uses `background.scripts`, `sidebar_action`, the add-on ID `extension@mtrends.online` and `data_collection_permissions: none`.

## 10. Where the packages are saved

- `dist/mtrends-extension-<version>-<target>.zip` — the package to upload
- `dist/mtrends-extension-<version>-<target>.zip.sha256` — its SHA-256 checksum
- `build/extension/<target>/` — the same files unpacked, for "Load unpacked"

Both folders are re-created on every build and are git-ignored.

## 11. Load each package for testing

- **Chrome:** `chrome://extensions` → turn on Developer mode → **Load unpacked** → `build/extension/chrome`.
- **Edge:** `edge://extensions` → Developer mode → **Load unpacked** → `build/extension/edge`.
- **Brave:** `brave://extensions` → Developer mode → **Load unpacked** → `build/extension/brave`.
- **Vivaldi:** `vivaldi:extensions` → Developer mode → **Load unpacked** → `build/extension/vivaldi`.
- **Opera:** `opera://extensions` → Developer mode → **Load unpacked** → `build/extension/opera`. The MTrends icon then appears in Opera's sidebar (enable it under the sidebar's "…" menu if hidden).
- **Firefox:** `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → choose `dist/mtrends-extension-1.4.0-firefox.zip` (or `build/extension/firefox/manifest.json`). Open the sidebar from View → Sidebar → MTrends.

## 12. Run the automated tests

```sh
npm test
```

Runs `test/extension.test.mjs` with Node's built-in test runner: feed validation and the never-padded five-item limit, Breaking labelling, safe links, freshness, topic search, alert opt-in/cooldown/daily cap/no-repeat, the caption checker, and manifest validation for every target. Expected result: `pass 18`, `fail 0`.

## 13. Verify the manifest and permissions

The build refuses to write any package (exit code 1, with the reasons listed) unless every target's manifest passes these checks in `scripts/build-extension.mjs`:

- Manifest V3; version of 1–4 dot-separated integers; name contains "MTrends"; description ≤ 132 characters.
- Permissions only `alarms`, `storage`, `sidePanel`; optional only `notifications`; host only `https://mtrends.online/*`.
- No `content_scripts`; content security policy allows only `'self'` scripts, no `unsafe-eval`/`unsafe-inline`.
- Every referenced file exists; every icon is a PNG of the declared size.
- Opera: has `sidebar_action`, no `side_panel`/`sidePanel`. Firefox: has `background.scripts`, `sidebar_action`, gecko ID and data-collection declaration. Chromium: has `side_panel`, no `sidebar_action`.
- No file contains anything that looks like a credential.

To read a packaged manifest yourself:

```sh
unzip -p dist/mtrends-extension-1.4.0-opera.zip manifest.json
```

For Firefox you can additionally run Mozilla's linter (release 1.4.0: 0 errors, 0 warnings, 0 notices with addons-linter 10.17.0):

```sh
npx addons-linter dist/mtrends-extension-1.4.0-firefox.zip
```

## 14. ZIP with the manifest at the root

The build script writes the ZIP itself (no external `zip` tool) with `manifest.json` and every other file at the root of the archive — no enclosing folder. Check with:

```sh
unzip -l dist/mtrends-extension-1.4.0-opera.zip
```

`manifest.json` is listed without any folder prefix. `unzip -t` checks the archive's integrity.

If you ever need to zip an unpacked folder by hand, zip its contents, not the folder:

```sh
cd build/extension/opera && zip -r -X ../../../opera-manual.zip . && cd -
```

(The hand-made ZIP works in the browser but will not be byte-identical to the official one, which uses fixed timestamps.)

## 15. Reproduce a submitted package

The packages are deterministic: files are sorted, timestamps are fixed and entries are stored without compression (deflate output varies between zlib builds), so the same source gives the same bytes on any machine and any Node.js version ≥ 22.

```sh
git checkout v1.4.0
npm run build
cat dist/mtrends-extension-1.4.0-opera.zip.sha256
```

Compare with the published checksum. Release 1.4.0:

| Package | SHA-256 |
| --- | --- |
| chrome, edge, brave, vivaldi | `86b5fb1ba55e9da0c0e03fb8e72107668161a718a39c057258f05f11ad65abed` |
| opera | `a578718b7c237c25bb98124cbb87abda515b1014f116023282aa977808bdf6fd` |
| firefox | `f68da3be0ae91850e7cfe52cc0062dbb1ca806293fc618423d58b927a226b648` |

The same files are published at `https://mtrends.online/downloads/mtrends-extension-1.4.0-<target>.zip` with a `.sha256` next to each.
