# Releasing a new version

1. Update `version` in `extension/manifest.json` and `package.json` (1–4 dot-separated integers, no leading zeroes, higher than the last store version).
2. Add the release notes to the top of `CHANGELOG.md`.
3. `npm test` — must report `fail 0`.
4. `npm run build` — must print `OK` for all six targets. Note the SHA-256 values.
5. Load each package as described in BUILD.md §11 and check the popup, sidebar, caption checker and alert settings.
6. For Firefox: `npx addons-linter dist/mtrends-extension-<version>-firefox.zip` — 0 errors.
7. Update the checksum table in BUILD.md §15, commit, then tag and push:
   ```sh
   git tag -a v<version> -m "MTrends extension <version>"
   git push origin main --tags
   ```
8. Upload each `dist/` ZIP to its store (Opera add-ons, Chrome Web Store, Microsoft Edge Add-ons, Firefox Add-ons). Give reviewers the source URL `https://github.com/Flames-ui/mtrends-browser-extension/tree/v<version>` and BUILD.md.
9. In the MTrends website repository, copy the same `extension/` and `scripts/build-extension.mjs`, run its build so the website serves the identical ZIPs, and update the store links on the support page only after each listing is approved.

Never commit signing keys (`.pem`), store credentials or `.env` files; `.gitignore` excludes them.

## Store screenshots

Genuine Opera screenshots for this release are in `store/screenshots/opera/` (800 × 600, captured from Opera 142 running the
built `build/extension/opera` package against live mtrends.online data). Re-capture them whenever the interface changes; never
substitute screenshots from another browser or mock-ups.
