# Changelog

Versions follow the `version` in `extension/manifest.json` (1–4 dot-separated integers, no leading zeroes).

## 1.4.0 — 2026-12-18

- **Trend Ticker:** the toolbar popup lists up to five topics MTrends currently ranks as Rising or Breaking — only those with confirmed, fresh, independent evidence. Each shows why it matters, Facebook/Instagram relevance, countries (only when the data has them), status, last update and a link to the topic on mtrends.online. The list is never padded; when fewer topics qualify, fewer are shown, with an explanation. Loading, empty, stale and error states, plus a Refresh button.
- **Sidebar:** Opera sidebar (`sidebar_action`), Chrome/Edge/Brave/Vivaldi side panel (`chrome.sidePanel`) and Firefox sidebar (`sidebar_action`), with the ticker, a search of the topics MTrends ranks right now, the caption checker and alert settings.
- **Caption checker:** for Facebook or Instagram drafts — key-word coverage for the chosen trend, readability, call to action, length and hashtag limits, a suggested opening hook and call to action, and hashtags split into *observed* and *suggested*. “Turn into a caption” starts a draft from the trend’s own hook and call to action. Runs on the device; it never predicts reach or engagement.
- **Breaking Trend Alerts:** opt-in desktop notifications for confirmed Breaking topics in the categories you choose; never the same topic twice, at most one every 30 minutes and four a day. The `notifications` permission is optional and requested only when you switch alerts on; switching off releases it.
- **Efficiency:** one background refresh every 15 minutes; the popup re-uses a feed younger than 10 minutes instead of calling the server on every open.
- **Packages:** separate, reproducible packages for Chrome, Edge, Brave, Vivaldi, Opera and Firefox 140+.
- **Permissions:** `alarms`, `storage`, `sidePanel` (Chromium browsers except Opera), optional `notifications`, host `https://mtrends.online/*` only. No content scripts.

## 1.3.0

- Firefox package (Firefox 140+) built from the same code. No change to permissions or data.

## 1.2.2

- Topic chips show MTrends’ evidence-based status instead of the raw momentum code.

## 1.2.1

- Popup wording no longer names the sources MTrends watches.

## 1.2.0

- Live topics and rising items from the unified signals feed.
