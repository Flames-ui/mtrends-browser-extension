// Breaking Trend Alerts: which ticker items may trigger a desktop notification. Pure and unit-tested.
export const DEFAULT_PREFS = { enabled: false, categories: [] }
/** A topic is announced at most once in this period. */
export const REPEAT_MS = 7 * 24 * 60 * 60_000
/** At most one notification in this period, and at most DAILY_MAX a day, however many topics break. */
export const COOLDOWN_MS = 30 * 60_000
export const DAILY_MAX = 4
/** Only reports published in the last 6 hours count as breaking for an alert. */
export const MAX_AGE_MS = 6 * 60 * 60_000

export function sanitizePrefs(p) {
  return { enabled: p?.enabled === true, categories: Array.isArray(p?.categories) ? p.categories.filter((c) => typeof c === 'string' && /^[a-z0-9-]{1,40}$/.test(c)).slice(0, 40) : [] }
}

/**
 * Returns the one item to announce now (or null) and the updated history.
 * history = { sent: { [slug]: timestampMs }, log: [timestampMs, ...] }
 */
export function pickAlert(ticker, prefs, history, now = Date.now()) {
  const h = { sent: { ...(history?.sent ?? {}) }, log: [...(history?.log ?? [])].filter((t) => now - t < 24 * 60 * 60_000) }
  for (const [slug, t] of Object.entries(h.sent)) if (now - t > REPEAT_MS) delete h.sent[slug]
  const p = sanitizePrefs(prefs)
  if (!p.enabled) return { item: null, history: h, reason: 'disabled' }
  if (h.log.length >= DAILY_MAX) return { item: null, history: h, reason: 'daily-limit' }
  if (h.log.length && now - Math.max(...h.log) < COOLDOWN_MS) return { item: null, history: h, reason: 'cooldown' }
  const item = (ticker ?? []).find((t) => t.breaking && t.evidence === 'confirmed' && t.publishedAt && now - Date.parse(t.publishedAt) <= MAX_AGE_MS && now - Date.parse(t.publishedAt) >= -5 * 60_000
    && !h.sent[t.slug] && (!p.categories.length || t.categories.some((c) => p.categories.includes(c))))
  if (!item) return { item: null, history: h, reason: 'none-qualifying' }
  h.sent[item.slug] = now; h.log.push(now)
  return { item, history: h, reason: 'ok' }
}
