// Pure helpers shared by the background script and the extension pages (unit-tested in worker/test/extension.test.ts).
// No network, no browser APIs here.
export const SITE_URL = 'https://mtrends.online'
export const FEED_URL = `${SITE_URL}/api/feed/extension`
/** Up to 50 current topics for the sidebar's local search (public, edge-cached). The search itself runs on the device. */
export const TOPICS_URL = `${SITE_URL}/api/live/topics?section=live&pageSize=50`
export const MAX_ITEMS = 5
/** Background refresh cadence. The feed is cached for 5 minutes at Cloudflare, so 15 minutes never hits a cold Worker more than needed. */
export const REFRESH_MINUTES = 15
/** Opening the popup re-uses a feed younger than this instead of calling the server again. */
export const FRESH_MS = 10 * 60_000
/** Older than this, the popup says the data is stale instead of presenting it as current. */
export const STALE_MS = 3 * 60 * 60_000

const str = (v, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const iso = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null)
const strs = (a, max = 12, len = 60) => (Array.isArray(a) ? a.map((x) => str(x, len)).filter(Boolean).slice(0, max) : [])

/** Only https links back to MTrends are ever opened from the extension. */
export function safeUrl(u) {
  try {
    const url = new URL(u)
    if (url.protocol !== 'https:') return null
    const h = url.hostname
    return h === 'mtrends.online' || h.endsWith('.mtrends.online') ? url.href : null
  } catch { return null }
}
const PLATFORMS = new Set(['facebook', 'instagram'])
const COUNTRY = /^[A-Z]{2}$/

const topic = (t) => t && typeof t === 'object' && str(t.term) ? {
  term: str(t.term, 120), status: str(t.status, 20), label: str(t.label, 24), confidence: str(t.confidence, 10), sources: num(t.sources), rank: typeof t.rank === 'number' ? t.rank : null,
  url: safeUrl(t.url) ?? `${SITE_URL}/trends`,
} : null
const idea = (o) => o && typeof o === 'object' && str(o.topic) && str(o.hook) ? { topic: str(o.topic, 120), hook: str(o.hook, 280), url: safeUrl(o.url) ?? `${SITE_URL}/what-to-post` } : null

/** One Trend Ticker item. Every field comes from the MTrends feed; missing data stays missing (null / empty). */
export function tickerItem(t) {
  if (!t || typeof t !== 'object' || !str(t.term) || !str(t.slug, 200)) return null
  const label = str(t.label, 24)
  const breaking = t.breaking === true && label === 'Breaking'
  return {
    slug: str(t.slug, 200), term: str(t.term, 120), label: breaking ? 'Breaking' : (label === 'Breaking' ? 'Rising' : label),
    breaking, evidence: str(t.evidence, 20), why: str(t.why, 300),
    platforms: strs(t.platforms, 2, 10).filter((p) => PLATFORMS.has(p)),
    countries: strs(t.countries, 6, 3).map((c) => c.toUpperCase()).filter((c) => COUNTRY.test(c) && c !== 'WW'),
    categories: strs(t.categories, 6, 40), updatedAt: iso(t.updatedAt), publishedAt: iso(t.publishedAt),
    url: safeUrl(t.url) ?? `${SITE_URL}/trends`,
    hook: str(t.hook, 280), angle: str(t.angle, 400), cta: str(t.cta, 200),
    keywords: strs(t.keywords, 12, 40),
    hashtags: { observed: strs(t.hashtags?.observed, 10, 40), suggested: strs(t.hashtags?.suggested, 10, 40) },
  }
}

/** Validates the feed. Never pads: fewer real items → fewer rows. */
export function sanitizeFeed(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return null
  const list = (arr, fn, n = MAX_ITEMS) => (Array.isArray(arr) ? arr.map(fn).filter(Boolean).slice(0, n) : [])
  const cats = Array.isArray(raw.categories) ? raw.categories.filter((c) => c && str(c.id, 40) && str(c.label, 60)).map((c) => ({ id: str(c.id, 40), label: str(c.label, 60) })).slice(0, 40) : []
  return {
    generatedAt: iso(raw.generatedAt),
    ticker: list(raw.ticker, tickerItem),
    liveTopics: list(raw.liveTopics, topic),
    rising: list(raw.rising, topic),
    opportunities: list(raw.opportunities, idea),
    categories: cats,
    note: str(raw.note, 400),
    fetchedAt: new Date(now).toISOString(),
  }
}

/** Topics from /api/live/topics for the sidebar's on-device search. */
export function sanitizeTopics(raw) {
  const data = Array.isArray(raw?.data) ? raw.data : []
  return data.map((t) => t && str(t.slug, 200) && str(t.title, 160) ? {
    slug: str(t.slug, 200), term: str(t.title, 160), categories: strs(t.categories, 6, 40),
    countries: strs(t.countries, 6, 3).filter((c) => COUNTRY.test(c) && c !== 'WW'),
    label: str(t.evidence?.trend, 20), updatedAt: iso(t.updatedAt), url: `${SITE_URL}/trends/${encodeURIComponent(t.slug)}`,
  } : null).filter(Boolean).slice(0, 50)
}

/** Case- and accent-insensitive local search; nothing typed here leaves the device. */
export function searchTopics(topics, q) {
  const norm = (s) => s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  const words = norm(q || '').split(/\s+/).filter(Boolean)
  if (!words.length) return topics
  return topics.filter((t) => { const hay = norm(`${t.term} ${t.categories.join(' ')}`); return words.every((w) => hay.includes(w)) })
}

export function ago(isoStr, now = Date.now()) {
  if (!isoStr) return 'never'
  const m = Math.round((now - new Date(isoStr).getTime()) / 60000)
  if (!Number.isFinite(m)) return 'unknown'
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`
}

/** Should the popup fetch again, or is the stored feed fresh enough? */
export const needsRefresh = (fetchedAt, now = Date.now()) => !fetchedAt || !Number.isFinite(Date.parse(fetchedAt)) || now - Date.parse(fetchedAt) > FRESH_MS
export const isStale = (generatedAt, now = Date.now()) => !generatedAt || now - Date.parse(generatedAt) > STALE_MS

const REGION = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }) } catch { return null } })()
export const countryName = (c) => { try { return REGION?.of(c) ?? c } catch { return c } }
export const platformText = (p) => (p.length === 2 ? 'Facebook & Instagram' : p[0] === 'facebook' ? 'Facebook' : p[0] === 'instagram' ? 'Instagram' : '')
