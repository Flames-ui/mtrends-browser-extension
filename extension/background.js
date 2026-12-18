import { ext } from './api.js'
import { FEED_URL, REFRESH_MINUTES, sanitizeFeed } from './lib.js'
import { pickAlert, sanitizePrefs } from './alerts.js'

// One request every 15 minutes to one public, edge-cached feed. No tabs, cookies, history or page access.
// The browser starts this script only for alarms, messages and notification clicks, so it costs nothing at startup.
let inflight = null
function refresh() {
  inflight ??= (async () => {
    try {
      const r = await fetch(FEED_URL, { headers: { Accept: 'application/json' }, credentials: 'omit' })
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const feed = sanitizeFeed(await r.json())
      if (!feed) throw new Error('The feed was not in the expected format')
      await ext.storage.local.set({ feed, error: null, fetchedAt: feed.fetchedAt })
      const n = feed.ticker.filter((t) => t.breaking).length
      await ext.action.setBadgeText({ text: n ? String(n) : '' })
      await ext.action.setBadgeBackgroundColor({ color: '#833AB4' })
      await maybeAlert(feed)
    } catch (e) {
      await ext.storage.local.set({ error: { message: String(e?.message || e), at: new Date().toISOString() } })
    } finally { inflight = null }
  })()
  return inflight
}

async function maybeAlert(feed) {
  const { alertPrefs, alertHistory } = await ext.storage.local.get(['alertPrefs', 'alertHistory'])
  const prefs = sanitizePrefs(alertPrefs)
  if (!prefs.enabled || !ext.notifications) return
  const granted = await ext.permissions.contains({ permissions: ['notifications'] })
  if (!granted) return
  const { item, history } = pickAlert(feed.ticker, prefs, alertHistory)
  await ext.storage.local.set({ alertHistory: history })
  if (!item) return
  await ext.notifications.create(`mt:${item.slug}`, {
    type: 'basic', iconUrl: ext.runtime.getURL('icons/128.png'), title: `Breaking: ${item.term}`.slice(0, 120),
    message: (item.why ?? 'Confirmed by independent reports. Open MTrends for the evidence.').slice(0, 240), priority: 0,
  })
}

function schedule() { ext.alarms.get('refresh').then((a) => { if (!a || a.periodInMinutes !== REFRESH_MINUTES) ext.alarms.create('refresh', { periodInMinutes: REFRESH_MINUTES, delayInMinutes: 1 }) }) }

ext.runtime.onInstalled.addListener(() => { schedule(); refresh() })
ext.runtime.onStartup.addListener(schedule)
ext.alarms.onAlarm.addListener((a) => { if (a.name === 'refresh') refresh() })
ext.runtime.onMessage.addListener((m, _s, reply) => { if (m === 'refresh') { refresh().then(() => reply(true)); return true } })
// notifications is an optional permission, so the listener exists only once the user has allowed it
const listen = () => { if (ext.notifications && !ext.notifications.onClicked.hasListener(onClick)) ext.notifications.onClicked.addListener(onClick) }
function onClick(id) {
  if (!id.startsWith('mt:')) return
  ext.tabs.create({ url: `https://mtrends.online/trends/${encodeURIComponent(id.slice(3))}?ref=extension-alert` })
  ext.notifications.clear(id)
}
listen()
ext.permissions.onAdded?.addListener(listen)
