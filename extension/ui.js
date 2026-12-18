import { ext, hasNotificationPermission, openSidebar, openTab, requestNotificationPermission, sidebarKind } from './api.js'
import { ago, countryName, isStale, MAX_ITEMS, needsRefresh, platformText, safeUrl, sanitizeTopics, searchTopics, SITE_URL, TOPICS_URL } from './lib.js'
import { checkCaption, draftCaption } from './caption.js'
import { sanitizePrefs } from './alerts.js'

const MODE = document.body.dataset.mode // popup | sidebar | options
const app = document.getElementById('app')
const state = { tab: MODE === 'options' ? 'alerts' : 'ticker', feed: null, error: null, fetchedAt: null, topics: null, topicsError: null, q: '', trendSlug: null, platform: 'instagram', draft: '', prefs: sanitizePrefs(null), perm: false, busy: false }

const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) { if (v === false || v == null) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v) }
  e.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false))
  return e
}
const withRef = (u, src) => { const s = safeUrl(u); if (!s) return `${SITE_URL}/trends`; const x = new URL(s); x.searchParams.set('ref', `extension-${src}`); return x.href }
const link = (href, text, cls) => el('a', { href: withRef(href, MODE), target: '_blank', rel: 'noopener', class: cls }, text)

// ------------------------------------------------------------------ data
async function load() {
  const s = await ext.storage.local.get(['feed', 'error', 'fetchedAt', 'alertPrefs'])
  Object.assign(state, { feed: s.feed ?? null, error: s.error ?? null, fetchedAt: s.fetchedAt ?? null, prefs: sanitizePrefs(s.alertPrefs) })
  state.perm = await hasNotificationPermission().catch(() => false)
  const sess = await ext.storage.session?.get(['draft', 'trendSlug', 'platform']).catch(() => ({})) ?? {}
  if (typeof sess.draft === 'string') state.draft = sess.draft
  if (typeof sess.trendSlug === 'string') state.trendSlug = sess.trendSlug
  if (sess.platform === 'facebook' || sess.platform === 'instagram') state.platform = sess.platform
  render()
  // a fresh enough feed is used as is; the background refreshes every 15 minutes anyway
  if (needsRefresh(state.fetchedAt)) refreshNow()
  if (MODE === 'sidebar') loadTopics()
}
async function refreshNow() {
  state.busy = true; render()
  try { await ext.runtime.sendMessage('refresh') } catch { /* the background restarts on its own */ }
  const s = await ext.storage.local.get(['feed', 'error', 'fetchedAt'])
  Object.assign(state, { feed: s.feed ?? state.feed, error: s.error ?? null, fetchedAt: s.fetchedAt ?? state.fetchedAt, busy: false })
  render()
}
async function loadTopics() {
  try {
    const r = await fetch(TOPICS_URL, { headers: { Accept: 'application/json' }, credentials: 'omit' })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    state.topics = sanitizeTopics(await r.json()); state.topicsError = null
  } catch (e) { state.topicsError = String(e?.message || e) }
  render()
}
const saveSession = () => ext.storage.session?.set({ draft: state.draft, trendSlug: state.trendSlug, platform: state.platform }).catch(() => {})

const trends = () => {
  const t = state.feed?.ticker ?? []
  const extra = (state.topics ?? []).filter((x) => !t.some((y) => y.slug === x.slug))
  return [...t, ...extra]
}
const selected = () => trends().find((t) => t.slug === state.trendSlug) ?? null

// ------------------------------------------------------------------ views
function chip(t) { return t.label ? el('span', { class: `chip${t.breaking ? ' hot' : ''}` }, t.label) : null }
function meta(t) {
  const bits = []
  if (t.platforms?.length) bits.push(`Post ideas for ${platformText(t.platforms)}`)
  if (t.countries?.length) bits.push(t.countries.slice(0, 3).map(countryName).join(', '))
  if (t.updatedAt) bits.push(`updated ${ago(t.updatedAt)}`)
  return bits.length ? el('div', { class: 'meta' }, bits.join(' · ')) : null
}
function tickerRow(t) {
  return el('li', { class: 'item' },
    el('div', { class: 'row' }, link(t.url, t.term, 'term'), chip(t)),
    t.why ? el('p', { class: 'why' }, t.why) : null,
    meta(t),
    el('div', { class: 'acts' },
      el('button', { type: 'button', class: 'mini', onclick: () => { state.trendSlug = t.slug; state.draft = draftCaption(t, state.platform); state.tab = 'caption'; saveSession(); render() } }, 'Turn into a caption'),
      link(t.url, 'Open in MTrends', 'mini ghost')))
}

function tickerView() {
  const f = state.feed
  if (!f) return el('div', { class: 'state' }, state.error ? [el('p', { class: 'err' }, `Couldn’t load trends (${state.error.message}).`), el('p', { class: 'muted' }, 'Check your connection, then press Refresh.')] : el('p', { class: 'muted' }, 'Loading the latest trends…'))
  const items = f.ticker.slice(0, MAX_ITEMS)
  const stale = isStale(f.generatedAt)
  return el('div', {},
    stale ? el('p', { class: 'warn' }, `This ranking is from ${ago(f.generatedAt)}. MTrends has not published a newer one yet, so treat it as out of date.`) : null,
    items.length ? el('ol', { class: 'list' }, items.map(tickerRow))
      : el('div', { class: 'state' }, el('p', {}, 'Nothing is rising or breaking with enough evidence right now.'), el('p', { class: 'muted' }, 'MTrends only lists topics confirmed by fresh public evidence, so this list is sometimes short or empty. Check back later.')),
    items.length && items.length < MAX_ITEMS ? el('p', { class: 'muted small' }, `Only ${items.length} topic${items.length === 1 ? '' : 's'} meet${items.length === 1 ? 's' : ''} the evidence bar right now — MTrends never pads this list.`) : null,
    state.error ? el('p', { class: 'muted small' }, `Last refresh failed (${state.error.message}); showing the previous ranking.`) : null)
}

function searchView() {
  const input = el('input', { type: 'search', placeholder: 'Search current topics', 'aria-label': 'Search current topics', value: state.q, oninput: (e) => { state.q = e.target.value; renderResults() } })
  const box = el('div', { id: 'results' })
  const renderResults = () => {
    if (state.topicsError) return box.replaceChildren(el('p', { class: 'err' }, `Couldn’t load topics (${state.topicsError}).`))
    if (!state.topics) return box.replaceChildren(el('p', { class: 'muted' }, 'Loading topics…'))
    const r = searchTopics(state.topics, state.q).slice(0, 20)
    box.replaceChildren(r.length ? el('ul', { class: 'list' }, r.map((t) => el('li', { class: 'item' },
      el('div', { class: 'row' }, link(t.url, t.term, 'term'), t.label ? el('span', { class: 'chip' }, t.label.replace('_', ' ')) : null),
      el('div', { class: 'acts' }, el('button', { type: 'button', class: 'mini', onclick: () => { state.trendSlug = t.slug; state.tab = 'caption'; saveSession(); render() } }, 'Check a caption for this')))))
      : el('p', { class: 'muted' }, 'No current topic matches. Try fewer words.'))
  }
  renderResults()
  return el('div', {}, el('p', { class: 'muted small' }, 'Searches the top 50 topics MTrends ranks right now. Your search stays on this device.'), input, box)
}

function captionView() {
  const all = trends()
  const t = selected()
  const select = el('select', { 'aria-label': 'Trend', onchange: (e) => { state.trendSlug = e.target.value || null; saveSession(); render() } },
    el('option', { value: '' }, all.length ? 'Choose a trend…' : 'No trends loaded yet'),
    all.map((x) => el('option', { value: x.slug, selected: x.slug === state.trendSlug }, x.term.slice(0, 80))))
  const plat = el('div', { class: 'seg', role: 'group', 'aria-label': 'Platform' }, ['instagram', 'facebook'].map((p) =>
    el('button', { type: 'button', 'aria-pressed': String(state.platform === p), onclick: () => { state.platform = p; saveSession(); render() } }, p === 'instagram' ? 'Instagram' : 'Facebook')))
  const ta = el('textarea', { rows: MODE === 'sidebar' ? 8 : 5, placeholder: 'Paste or write your caption draft here', 'aria-label': 'Caption draft', oninput: (e) => { state.draft = e.target.value; saveSession(); renderResult() } })
  ta.value = state.draft
  const result = el('div', { id: 'check', 'aria-live': 'polite' })
  const renderResult = () => result.replaceChildren(...resultView(checkCaption(state.draft, t, state.platform), t))
  renderResult()
  return el('div', {},
    el('label', { class: 'lbl' }, 'Trend'), select,
    t?.angle ? el('p', { class: 'idea' }, el('b', {}, 'Content idea: '), t.angle) : null,
    el('div', { class: 'row gap' }, plat,
      el('button', { type: 'button', class: 'mini', disabled: !t, onclick: () => { state.draft = draftCaption(t, state.platform); saveSession(); render() } }, 'Draft from trend'),
      el('button', { type: 'button', class: 'mini ghost', disabled: !state.draft, onclick: async (e) => { await navigator.clipboard.writeText(state.draft); e.target.textContent = 'Copied'; setTimeout(() => { e.target.textContent = 'Copy' }, 1500) } }, 'Copy')),
    ta, result,
    el('p', { class: 'muted small' }, 'Checks run on this device and your draft is never sent anywhere. They are writing tips, not a prediction of reach or engagement.'))
}
function resultView(r, t) {
  if (r.empty) return [el('p', { class: 'muted' }, t ? 'Write a draft, or press “Draft from trend” to start from this trend.' : 'Choose a trend, then write or paste a draft.')]
  const out = []
  const scoreRow = (name, value, note) => el('div', { class: 'score' }, el('b', {}, name), el('span', {}, value), note ? el('span', { class: 'muted small' }, note) : null)
  if (r.relevance.coverage !== null) out.push(scoreRow('Topic relevance', r.relevance.label, `${r.relevance.coverage}% of the trend’s key words`))
  if (r.relevance.matched.length || r.relevance.missing.length) out.push(el('p', { class: 'small' }, r.relevance.matched.length ? `Uses: ${r.relevance.matched.join(', ')}` : '', r.relevance.missing.length ? el('span', { class: 'muted' }, `${r.relevance.matched.length ? ' · ' : ''}Missing: ${r.relevance.missing.slice(0, 6).join(', ')}`) : ''))
  out.push(scoreRow('Clarity', r.clarity.label, `${r.clarity.words} words, about ${r.clarity.avgWords} per sentence`))
  out.push(scoreRow('Call to action', r.cta.present ? 'Present' : 'Missing'))
  out.push(scoreRow('Length', `${r.length} characters`, r.hashtags.count ? `${r.hashtags.count} hashtag${r.hashtags.count === 1 ? '' : 's'}` : 'no hashtags'))
  if (r.findings.length) out.push(el('ul', { class: 'findings' }, r.findings.map((f) => el('li', {}, f))))
  if (r.suggestions.hook) out.push(el('div', { class: 'sugg' }, el('b', {}, 'Try this opening: '), r.suggestions.hook))
  if (r.suggestions.cta) out.push(el('div', { class: 'sugg' }, el('b', {}, 'Try this call to action: '), r.suggestions.cta))
  const hs = r.suggestions.hashtags
  if (hs?.observed.length) out.push(el('div', { class: 'sugg' }, el('b', {}, 'Hashtags seen in public posts on this topic: '), hs.observed.join(' ')))
  if (hs?.suggested.length) out.push(el('div', { class: 'sugg' }, el('b', {}, 'Suggested by MTrends (not observed in use): '), hs.suggested.join(' ')))
  return out
}

function alertsView() {
  const cats = state.feed?.categories ?? []
  const save = async (p) => { state.prefs = sanitizePrefs(p); await ext.storage.local.set({ alertPrefs: state.prefs }); render() }
  const toggle = el('input', { type: 'checkbox', id: 'al-on', checked: state.prefs.enabled && state.perm, onchange: async (e) => {
    if (e.target.checked) {
      // Save the choice before asking: in Opera and Chrome the permission prompt closes the toolbar popup, so code after
      // the request may never run there. Alerts are only sent while the permission is actually granted.
      await ext.storage.local.set({ alertPrefs: sanitizePrefs({ ...state.prefs, enabled: true }) })
      const ok = await requestNotificationPermission().catch(() => false) // the browser asks the user
      state.perm = ok
      await save({ ...state.prefs, enabled: ok })
    } else await save({ ...state.prefs, enabled: false })
  } })
  return el('div', {},
    el('label', { class: 'switch', for: 'al-on' }, toggle, el('span', {}, 'Breaking Trend Alerts')),
    el('p', { class: 'muted small' }, 'A desktop notification when a topic in your chosen categories is confirmed as Breaking by independent reports published in the last 6 hours. At most one alert every 30 minutes and four a day; the same topic is never announced twice. Turning this off stops alerts at once; the browser permission can also be removed in its extension settings.'),
    state.prefs.enabled && !state.perm ? el('p', { class: 'warn' }, 'Notifications are not allowed for MTrends in this browser, so no alerts will show. Tick the switch to be asked again.') : null,
    el('label', { class: 'lbl' }, 'Categories (none ticked = all categories)'),
    cats.length ? el('div', { class: 'cats' }, cats.map((c) => el('label', { class: 'cat' },
      el('input', { type: 'checkbox', checked: state.prefs.categories.includes(c.id), onchange: (e) => save({ ...state.prefs, categories: e.target.checked ? [...state.prefs.categories, c.id] : state.prefs.categories.filter((x) => x !== c.id) }) }), c.label)))
      : el('p', { class: 'muted small' }, 'Categories appear once the first feed has loaded.'),
    el('p', { class: 'muted small' }, 'Preferences are saved in this browser only. The extension checks the public MTrends feed every 15 minutes; nothing about you is sent.'))
}

const TABS = { ticker: 'Ticker', search: 'Search', caption: 'Caption', alerts: 'Alerts' }
function render() {
  const tabs = MODE === 'sidebar' ? ['ticker', 'search', 'caption', 'alerts'] : MODE === 'options' ? ['alerts'] : ['ticker', 'caption', 'alerts']
  if (!tabs.includes(state.tab)) state.tab = tabs[0]
  const f = state.feed
  const header = el('header', {},
    el('a', { class: 'brand', href: withRef(`${SITE_URL}/trends`, MODE), target: '_blank', rel: 'noopener', 'aria-label': 'Open MTrends' }, el('img', { src: 'icons/32.png', width: 20, height: 20, alt: '' }), el('span', {}, el('b', {}, 'M'), el('i', {}, 'Trends'))),
    el('span', { class: 'upd', title: f?.generatedAt ? new Date(f.generatedAt).toLocaleString() : '' }, f?.generatedAt ? `Updated ${ago(f.generatedAt)}` : ''),
    el('button', { type: 'button', id: 'refresh', class: state.busy ? 'spin' : '', disabled: state.busy, title: 'Refresh now', 'aria-label': 'Refresh now', onclick: refreshNow }, '↻'))
  const nav = tabs.length > 1 ? el('nav', { role: 'tablist' }, tabs.map((k) => el('button', { type: 'button', role: 'tab', 'aria-selected': String(state.tab === k), onclick: () => { state.tab = k; render() } }, TABS[k]))) : null
  const view = { ticker: tickerView, search: searchView, caption: captionView, alerts: alertsView }[state.tab]()
  const kind = sidebarKind()
  const footer = el('footer', {},
    link(`${SITE_URL}/trends`, 'Full dashboard'),
    MODE === 'popup' && (kind === 'sidePanel' || kind === 'firefox') ? el('button', { type: 'button', class: 'linkish', onclick: async () => { if (await openSidebar()) window.close() } }, 'Open sidebar') : null,
    MODE === 'popup' && kind === 'opera' ? el('span', { class: 'muted' }, 'Sidebar: MTrends icon in Opera’s sidebar') : null,
    link(`${SITE_URL}/extension-support`, 'Help'),
    link(`${SITE_URL}/extension-privacy`, 'Privacy'))
  const focusTab = document.activeElement?.getAttribute?.('role') === 'tab'
  app.replaceChildren(...[header, nav, el('main', { role: 'tabpanel' }, view), footer].filter(Boolean)) // the options page has no tab bar
  if (focusTab) app.querySelector('[aria-selected="true"]')?.focus()
}

ext.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !('feed' in changes || 'error' in changes)) return
  if (changes.feed) state.feed = changes.feed.newValue ?? state.feed
  if (changes.error) state.error = changes.error.newValue ?? null
  if (changes.fetchedAt) state.fetchedAt = changes.fetchedAt.newValue ?? state.fetchedAt
  if (state.tab !== 'caption') render() // never re-render under someone typing
})
load()
