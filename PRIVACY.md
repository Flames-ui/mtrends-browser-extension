# Privacy

The official, maintained privacy policy for this extension is published at **https://mtrends.online/extension-privacy**.

Summary of what the code in this repository actually does (verifiable in `extension/`):

- **Network:** only `GET https://mtrends.online/api/feed/extension` (in the background every 15 minutes, when you open the popup or sidebar and the stored copy is older than 10 minutes, and when you press Refresh) and `GET https://mtrends.online/api/live/topics?section=live&pageSize=50` (when you open the sidebar, for its topic search). Both are sent with `credentials: 'omit'`, so no cookies or MTrends login are sent. Like any web request, mtrends.online receives your IP address and browser user-agent.
- **Links:** MTrends links you click carry a `ref=extension-…` parameter so MTrends can tell the visit came from the extension.
- **Page content:** none. There are no content scripts and no `tabs`, `activeTab`, `scripting`, `cookies` or `history` permission. The extension cannot read Facebook, Instagram or any other page.
- **Caption drafts:** checked entirely on your device by `extension/caption.js`. The draft is kept in `storage.session` (cleared when the browser closes) and is never sent anywhere.
- **Stored locally (`storage.local`):** the last downloaded public feed and its time, the last error message, your alert settings (on/off and categories) and alert history (which topic slugs were announced and when, for the no-repeat rule and daily cap).
- **Not stored on MTrends servers:** nothing from the extension. No account, no sign-in, no analytics, no diagnostics, no ads, no sharing with third parties.
- **Delete it:** remove the extension (or clear its data in the browser's extension settings); all stored data is deleted with it.
