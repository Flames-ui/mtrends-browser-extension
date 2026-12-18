// Run with: npm test   (Node.js built-in test runner; no dependencies)
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { MAX_ITEMS, safeUrl, sanitizeFeed, sanitizeTopics, searchTopics, needsRefresh, isStale, FRESH_MS, STALE_MS } from '../extension/lib.js'
import { pickAlert, sanitizePrefs, COOLDOWN_MS, DAILY_MAX, MAX_AGE_MS } from '../extension/alerts.js'
import { checkCaption, draftCaption, keyTerms } from '../extension/caption.js'
import { TARGETS, firefoxManifest, operaManifest, validateExtension, validateChromium, validateFirefox, validateOpera } from '../scripts/build-extension.mjs'

const manifest = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'))

/** Tiny expect() over node:assert so the tests read the same as the website repo's Vitest suite. */
function expect(actual, msg) {
  const m = {
    toBe: (v) => assert.strictEqual(actual, v, msg),
    toEqual: (v) => assert.deepStrictEqual(actual, v, msg),
    toHaveLength: (n) => assert.strictEqual(actual?.length, n, msg),
    toBeNull: () => assert.strictEqual(actual, null, msg),
    toBeUndefined: () => assert.strictEqual(actual, undefined, msg),
    toContain: (v) => assert.ok(actual.includes(v), msg ?? `expected ${JSON.stringify(actual)} to contain ${JSON.stringify(v)}`),
    toMatch: (re) => assert.match(actual, re, msg),
    toBeGreaterThan: (n) => assert.ok(actual > n, msg ?? `expected ${actual} > ${n}`),
  }
  m.not = {
    toContain: (v) => assert.ok(!actual.includes(v), msg ?? `expected ${JSON.stringify(actual)} not to contain ${JSON.stringify(v)}`),
    toMatch: (re) => assert.doesNotMatch(actual, re, msg),
  }
  return m
}

const NOW = Date.parse('2026-12-18T12:00:00Z')
const tick = (i, o = {}) => ({ slug: `t-${i}`, term: `Topic ${i}`, label: 'Rising', breaking: false, evidence: 'confirmed', why: 'Because', platforms: ['facebook', 'instagram'],
  countries: ['US', 'WW'], categories: ['music'], updatedAt: '2026-12-18T11:00:00Z', publishedAt: '2026-12-18T11:00:00Z', url: `https://mtrends.online/trends/t-${i}`, ...o })

describe('browser extension', () => {
  it('requests only alarms, storage and the side panel; notifications are optional; no content scripts', () => {
    expect(manifest.manifest_version).toBe(3)
    expect([...manifest.permissions].sort()).toEqual(['alarms', 'sidePanel', 'storage'])
    expect(manifest.optional_permissions).toEqual(['notifications'])
    expect(manifest.content_scripts).toBeUndefined()
    expect(manifest.host_permissions).toEqual(['https://mtrends.online/*'])
  })
  it('never pads lists and caps at five', () => {
    const t = (i) => ({ term: `t${i}`, status: 'rising', confidence: 'medium', sources: 3, rank: i, url: `https://mtrends.online/topics/t${i}` })
    const f = sanitizeFeed({ generatedAt: '2026-12-18T00:00:00Z', liveTopics: Array.from({ length: 9 }, (_, i) => t(i)), rising: [t(1)], ticker: [tick(1), tick(2)],
      opportunities: [{ topic: 'A', hook: 'Specific hook', url: 'https://mtrends.online/topics/a' }, { topic: 'no hook' }] })
    expect(f.liveTopics).toHaveLength(MAX_ITEMS)
    expect(f.rising).toHaveLength(1)
    expect(f.ticker).toHaveLength(2)
    expect(f.opportunities).toHaveLength(1)
    expect(sanitizeFeed({}).ticker).toEqual([])
    expect(sanitizeFeed({ ticker: Array.from({ length: 8 }, (_, i) => tick(i)) }).ticker).toHaveLength(5)
  })
  it('only calls an item Breaking when the feed flags it and labels it so', () => {
    const [a, b, c] = sanitizeFeed({ ticker: [tick(1, { label: 'Breaking', breaking: true }), tick(2, { label: 'Breaking', breaking: false }), tick(3, { breaking: true })] }).ticker
    expect(a.breaking).toBe(true); expect(a.label).toBe('Breaking')
    expect(b.breaking).toBe(false); expect(b.label).toBe('Rising')
    expect(c.breaking).toBe(false)
  })
  it('drops worldwide and invalid countries and unknown platforms', () => {
    const [t] = sanitizeFeed({ ticker: [tick(1, { countries: ['us', 'WW', 'XYZ'], platforms: ['facebook', 'tiktok'] })] }).ticker
    expect(t.countries).toEqual(['US'])
    expect(t.platforms).toEqual(['facebook'])
  })
  it('keeps only https links to MTrends', () => {
    expect(safeUrl('javascript:alert(1)')).toBeNull()
    expect(safeUrl('http://mtrends.online/x')).toBeNull()
    expect(safeUrl('https://evil.example/x')).toBeNull()
    expect(safeUrl('https://mtrends.online.evil.example/x')).toBeNull()
    expect(safeUrl('https://mtrends.online/topics/x')).toBe('https://mtrends.online/topics/x')
    expect(sanitizeFeed({ ticker: [tick(1, { url: 'https://evil.example' })] }).ticker[0].url).toBe('https://mtrends.online/trends')
  })
  it('re-uses a fresh feed and flags stale rankings', () => {
    expect(needsRefresh(null, NOW)).toBe(true)
    expect(needsRefresh(new Date(NOW - FRESH_MS + 1000).toISOString(), NOW)).toBe(false)
    expect(needsRefresh(new Date(NOW - FRESH_MS - 1000).toISOString(), NOW)).toBe(true)
    expect(isStale(new Date(NOW - STALE_MS - 1).toISOString(), NOW)).toBe(true)
    expect(isStale(new Date(NOW - 60_000).toISOString(), NOW)).toBe(false)
  })
  it('searches topics on the device, accent- and case-insensitively', () => {
    const topics = sanitizeTopics({ data: [{ slug: 'a', title: 'Beyoncé tour', categories: ['music'], countries: ['US'] }, { slug: 'b', title: 'Election', categories: ['politics'], countries: [] }, { title: 'no slug' }] })
    expect(topics).toHaveLength(2)
    expect(searchTopics(topics, 'BEYONCE').map((t) => t.slug)).toEqual(['a'])
    expect(searchTopics(topics, 'music tour')).toHaveLength(1)
    expect(searchTopics(topics, '')).toHaveLength(2)
    expect(topics[0].url).toBe('https://mtrends.online/trends/a')
  })
})

describe('breaking trend alerts', () => {
  const brk = (i, o = {}) => tick(i, { label: 'Breaking', breaking: true, ...o })
  it('are off by default and need opting in', () => {
    expect(sanitizePrefs(undefined)).toEqual({ enabled: false, categories: [] })
    expect(pickAlert([brk(1)], undefined, undefined, NOW).item).toBeNull()
  })
  it('announce only confirmed, fresh, breaking items in the chosen categories', () => {
    const on = { enabled: true, categories: ['sports'] }
    expect(pickAlert([brk(1)], on, {}, NOW).item).toBeNull()
    expect(pickAlert([brk(1, { categories: ['sports'] })], on, {}, NOW).item?.slug).toBe('t-1')
    expect(pickAlert([tick(1, { categories: ['sports'] })], on, {}, NOW).item).toBeNull() // rising, not breaking
    expect(pickAlert([brk(1, { categories: ['sports'], evidence: 'developing' })], on, {}, NOW).item).toBeNull()
    expect(pickAlert([brk(1, { categories: ['sports'], publishedAt: new Date(NOW - MAX_AGE_MS - 1).toISOString() })], on, {}, NOW).item).toBeNull()
    expect(pickAlert([brk(1, { categories: ['sports'], publishedAt: null })], on, {}, NOW).item).toBeNull()
  })
  it('never repeat a topic, respect the cooldown and the daily cap', () => {
    const on = { enabled: true, categories: [] }
    const first = pickAlert([brk(1), brk(2)], on, {}, NOW)
    expect(first.item.slug).toBe('t-1')
    expect(pickAlert([brk(1), brk(2)], on, first.history, NOW + 60_000).reason).toBe('cooldown')
    const later = pickAlert([brk(1), brk(2)], on, first.history, NOW + COOLDOWN_MS + 1)
    expect(later.item.slug).toBe('t-2')
    expect(pickAlert([brk(1)], on, later.history, NOW + 2 * COOLDOWN_MS + 2).item).toBeNull()
    const full = { sent: {}, log: Array.from({ length: DAILY_MAX }, (_, i) => NOW - (i + 1) * 3_600_000) }
    expect(pickAlert([brk(9)], on, full, NOW).reason).toBe('daily-limit')
  })
})

describe('caption checker', () => {
  const trend = { term: 'Champions League final tickets', keywords: ['UEFA'], hook: 'The Champions League final tickets are gone in minutes.', cta: 'Did you get one?',
    hashtags: { observed: ['#UCLFinal'], suggested: ['#Football', '#Tickets'] } }
  it('extracts meaningful words only', () => expect(keyTerms(trend)).toEqual(['champions', 'league', 'final', 'tickets', 'uefa']))
  it('scores coverage from the words actually used', () => {
    const r = checkCaption('Champions League final tickets sold out today. Did you get one?', trend, 'instagram')
    expect(r.relevance.coverage).toBe(80)
    expect(r.relevance.missing).toEqual(['uefa'])
    expect(r.cta.present).toBe(true)
    expect(r.suggestions.hook).toBeUndefined()
  })
  it('suggests a hook and CTA when the draft lacks them, and keeps observed and suggested hashtags apart', () => {
    const r = checkCaption('Big day for football fans everywhere.', trend, 'facebook')
    expect(r.relevance.coverage).toBe(0)
    expect(r.suggestions.hook).toBe(trend.hook)
    expect(r.suggestions.cta).toBe(trend.cta)
    expect(r.suggestions.hashtags).toEqual({ observed: ['#UCLFinal'], suggested: ['#Football', '#Tickets'] })
    expect(r.findings.join(' ')).toMatch(/first line does not mention/)
  })
  it('flags Instagram limits and never predicts performance', () => {
    const tags = Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ')
    const r = checkCaption(`Champions League final tickets ${tags}`, trend, 'instagram')
    expect(r.findings.join(' ')).toMatch(/at most 30 hashtags/)
    expect(JSON.stringify(r)).not.toMatch(/viral|guarantee|reach \d|will rank/i)
  })
  it('handles an empty draft and no trend', () => {
    expect(checkCaption('', trend).empty).toBe(true)
    expect(checkCaption('Hello there?', null).relevance.coverage).toBeNull()
  })
  it('drafts a caption from the trend’s own data only', () => {
    const d = draftCaption(trend, 'instagram')
    expect(d).toContain(trend.hook); expect(d).toContain(trend.cta); expect(d).toContain('#UCLFinal')
    expect(draftCaption(null)).toBe('')
  })
})

describe('browser packages', () => {
  it('builds a valid manifest for every target', () => {
    expect(TARGETS.map((t) => t.id)).toEqual(['chrome', 'edge', 'brave', 'vivaldi', 'opera', 'firefox'])
    expect(validateExtension().problems).toEqual([])
    for (const t of TARGETS) {
      const m = t.manifest(manifest)
      expect(t.check(m), t.id).toEqual([])
      expect(validateExtension(undefined, m).problems, t.id).toEqual([])
    }
  })
  it('gives Opera and Firefox their own sidebar and no Chrome side panel', () => {
    const o = operaManifest(manifest), f = firefoxManifest(manifest)
    expect(o.sidebar_action.default_panel).toBe('sidebar.html'); expect(o.side_panel).toBeUndefined(); expect(o.permissions).not.toContain('sidePanel')
    expect(f.sidebar_action.default_panel).toBe('sidebar.html'); expect(f.background.scripts).toEqual(['background.js']); expect(f.browser_specific_settings.gecko.id).toBe('extension@mtrends.online')
    expect(validateOpera(manifest).length).toBeGreaterThan(0)
    expect(validateFirefox(manifest).length).toBeGreaterThan(0)
    expect(validateChromium(o).length).toBeGreaterThan(0)
  })
})
