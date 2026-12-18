# MTrends – Social Trend Intelligence (browser extension)

MTrends helps creators discover emerging Facebook and Instagram content opportunities, monitor relevant trends, and decide what to post next. This repository is the complete source of the MTrends browser extension for Chrome, Microsoft Edge, Brave, Vivaldi, Opera and Firefox.

- Website: https://mtrends.online/
- Support and install guide: https://mtrends.online/extension-support
- Privacy policy: https://mtrends.online/extension-privacy (summary in [PRIVACY.md](PRIVACY.md))
- Build instructions for developers and store reviewers: [BUILD.md](BUILD.md)
- Licence: [MIT](LICENSE) — see [NOTICE.md](NOTICE.md) for the brand assets
- Changes: [CHANGELOG.md](CHANGELOG.md) · Releasing: [RELEASING.md](RELEASING.md)

## What it does

| Feature | Where | Notes |
| --- | --- | --- |
| Trend Ticker | Toolbar popup and sidebar | Up to five topics MTrends ranks as Rising or Breaking with confirmed, fresh evidence. Never padded. Shows why it matters, Facebook/Instagram relevance, countries when known, status, last update and a link to MTrends. |
| Topic search | Sidebar | Filters the topics MTrends ranks right now, on your device. |
| Caption checker | Popup and sidebar | Key-word coverage, readability, call to action, length and hashtag limits, suggested hook and call to action. Observed and suggested hashtags are labelled separately. Never predicts reach. Runs on your device. |
| Turn a trend into a caption | Popup and sidebar | Starts a draft from the trend's own hook and call to action, and shows the content angle as an idea. |
| Breaking Trend Alerts | Settings tab / options page | Opt-in, by category; no repeats, one every 30 minutes at most, four a day. |

No account is needed. The extension downloads one public feed from mtrends.online; it never reads the pages you visit.

## Browser support

| Package | Browser | Sidebar technology | Background |
| --- | --- | --- | --- |
| `chrome` | Google Chrome 116+ | `chrome.sidePanel` | service worker |
| `edge` | Microsoft Edge 116+ | `chrome.sidePanel` | service worker |
| `brave` | Brave (Chromium 116+) | `chrome.sidePanel` | service worker |
| `vivaldi` | Vivaldi (Chromium 116+) | `chrome.sidePanel` where Vivaldi exposes it; otherwise use the popup | service worker |
| `opera` | Opera (Chromium 116+) | Opera `sidebar_action` (opened from Opera's sidebar) | service worker |
| `firefox` | Firefox 140+ desktop | Firefox `sidebar_action` | event page (`background.scripts`) |

The code is identical in every package; only `manifest.json` differs (see `TARGETS` in `scripts/build-extension.mjs`). `extension/api.js` picks the available sidebar API at runtime; when a browser offers none, the "Open sidebar" button is hidden and everything stays available in the popup.

Safari is not supported (it needs an Xcode app wrapper).

## Permissions

| Permission | Why |
| --- | --- |
| `alarms` | Refresh the public feed every 15 minutes in the background. |
| `storage` | Keep the last feed, alert settings and alert history on the device (`storage.local`), and the caption draft until the browser closes (`storage.session`). |
| `sidePanel` | Chrome, Edge, Brave, Vivaldi only: show the sidebar. Not requested in Opera or Firefox. |
| `notifications` (optional) | Requested only when you switch on Breaking Trend Alerts; released when you switch them off. |
| `https://mtrends.online/*` | Download the public feed. No other host. |

No content scripts, no `tabs`, `activeTab`, `scripting`, `cookies`, `history` or `<all_urls>`. The content security policy allows only the extension's own scripts.

## Quick start

```sh
git clone https://github.com/Flames-ui/mtrends-browser-extension.git
cd mtrends-browser-extension
npm test          # 18 tests, Node.js built-in runner
npm run build     # all six packages into dist/
```

Full details, per-browser loading and how to reproduce a submitted package: [BUILD.md](BUILD.md).

## Layout

```
extension/            the extension (loaded as-is; manifest.json is the Chromium manifest)
  manifest.json
  background.js       15-minute refresh, badge, Breaking Trend Alerts
  popup.html, sidebar.html, options.html
  ui.js, ui.css       the shared interface for popup, sidebar and options
  lib.js              feed validation, safe links, freshness, topic search
  alerts.js           alert eligibility, cooldown, daily cap, no-repeat
  caption.js          caption checker and trend-to-caption drafts
  api.js              browser compatibility layer (chrome.* / browser.* / opr.*)
  icons/
scripts/build-extension.mjs   validates manifests and writes the per-browser packages
test/extension.test.mjs       automated tests
```

## Reporting problems

- Bugs and questions: open an issue here or email hello@mtrends.online.
- Security issues: email hello@mtrends.online with "Security" in the subject; please do not open a public issue for vulnerabilities.

MTrends is independent and not affiliated with Facebook, Instagram or Meta.
