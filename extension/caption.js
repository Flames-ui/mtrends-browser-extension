// Caption checker and trend-to-caption drafts. Runs entirely on the device: drafts are never sent anywhere.
// These are writing checks, not predictions — nothing here can tell how a post will rank or perform.
const STOP = new Set(('a an and are as at be been but by for from has have he her his how i if in into is it its me my no not of on or our she so than that the their them '
  + 'then there these they this to up us was we were what when where which who why will with you your after over under about more most new just can could would should '
  + 'says said amid vs via out off all any one two get gets got make made being do does did').split(' '))

const norm = (s) => String(s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
/** Meaningful words in a trend title or keyword list (no stop words, no hashtag symbols, no 1–2 letter words). */
export function keyTerms(trend) {
  const words = new Set()
  const add = (s) => { for (const w of norm(s).replace(/[#@]/g, ' ').split(/[^a-z0-9']+/)) { const x = w.replace(/^'+|'+$/g, '').replace(/'s$/, ''); if (x.length > 2 && !STOP.has(x) && !/^\d+$/.test(x)) words.add(x) } }
  add(trend?.term)
  for (const k of trend?.keywords ?? []) add(k)
  return [...words].slice(0, 12)
}

const CTA = /\b(comment|share|save|tag|follow|tell (me|us)|let (me|us) know|drop|reply|vote|which|what do you think|would you|have you|link in bio|dm|subscribe|repost|try)\b/i
const sentences = (t) => t.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean)
const HASHTAG = /#[\p{L}\p{N}_]+/gu

export const LIMITS = {
  instagram: { max: 2200, tags: 30, preview: 125, name: 'Instagram' },
  facebook: { max: 63206, tags: null, preview: 125, name: 'Facebook' },
}

/**
 * Checks a draft against a selected trend. Returns plain findings and suggestions; scores are simple word-match
 * percentages, labelled as such in the UI.
 */
export function checkCaption(draft, trend, platform = 'instagram') {
  const text = String(draft ?? '').trim()
  const lim = LIMITS[platform] ?? LIMITS.instagram
  const out = { platform, length: [...text].length, findings: [], suggestions: {} }
  if (!text) return { ...out, empty: true }
  const terms = trend ? keyTerms(trend) : []
  const hay = norm(text)
  const matched = terms.filter((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(hay))
  const missing = terms.filter((w) => !matched.includes(w))
  const coverage = terms.length ? Math.round((matched.length / terms.length) * 100) : null
  out.relevance = { coverage, matched, missing, label: coverage === null ? 'No trend selected' : coverage >= 60 ? 'Clearly about this trend' : coverage >= 30 ? 'Partly about this trend' : 'Barely mentions this trend' }

  const ss = sentences(text.replace(HASHTAG, ''))
  const words = text.replace(HASHTAG, '').split(/\s+/).filter(Boolean)
  const avg = ss.length ? Math.round(words.length / ss.length) : 0
  const longest = ss.reduce((m, s) => Math.max(m, s.split(/\s+/).length), 0)
  const caps = (text.match(/\b[A-Z]{4,}\b/g) ?? []).length
  out.clarity = { sentences: ss.length, words: words.length, avgWords: avg, longest, label: avg <= 18 && longest <= 30 ? 'Easy to read' : avg <= 25 ? 'Fairly easy to read' : 'Hard to read — sentences are long' }
  if (longest > 30) out.findings.push(`One sentence has ${longest} words. Splitting it makes the caption easier to read on a phone.`)
  if (caps > 2) out.findings.push('Several words are in capitals. A lot of capitals can read as shouting.')

  const firstLine = text.split('\n')[0].trim()
  const hookHasTopic = terms.length ? terms.some((w) => norm(firstLine).includes(w)) : true
  out.hook = { firstLine: firstLine.slice(0, 200), length: [...firstLine].length, mentionsTopic: hookHasTopic }
  if ([...firstLine].length > lim.preview) out.findings.push(`The first line is ${[...firstLine].length} characters. ${lim.name} shows only the start of a caption before “… more”, so put the point first.`)
  if (!hookHasTopic) out.findings.push('The first line does not mention the trend. Readers decide in the first line whether to keep reading.')
  if (!hookHasTopic || [...firstLine].length > lim.preview) out.suggestions.hook = suggestHook(trend)

  const hasCta = CTA.test(text) || /\?\s*$/.test(ss[ss.length - 1] ?? '')
  out.cta = { present: hasCta }
  if (!hasCta) { out.findings.push('There is no call to action. Ask a question or tell readers what to do next.'); out.suggestions.cta = suggestCta(trend, platform) }

  const tags = [...new Set(text.match(HASHTAG) ?? [])]
  out.hashtags = { count: tags.length, used: tags }
  if (lim.tags && tags.length > lim.tags) out.findings.push(`${lim.name} allows at most ${lim.tags} hashtags; this draft has ${tags.length}.`)
  if (platform === 'facebook' && tags.length > 5) out.findings.push('Long hashtag lists are uncommon on Facebook; a few relevant ones read better.')
  const usedLower = new Set(tags.map((t) => t.toLowerCase()))
  const fresh = (arr) => (arr ?? []).filter((t) => !usedLower.has(t.toLowerCase()))
  out.suggestions.hashtags = { observed: fresh(trend?.hashtags?.observed).slice(0, 5), suggested: fresh(trend?.hashtags?.suggested).slice(0, 3) }

  if (lim.max && out.length > lim.max) out.findings.push(`${lim.name} captions can be at most ${lim.max} characters; this draft has ${out.length}.`)
  if (missing.length && coverage !== null && coverage < 60) out.findings.push(`Words from the trend that the draft does not use: ${missing.slice(0, 5).join(', ')}.`)
  return out
}

export function suggestHook(trend) {
  if (!trend) return null
  if (trend.hook) return trend.hook
  return `${trend.term}: here’s what you need to know.`
}
export function suggestCta(trend, platform = 'instagram') {
  if (trend?.cta) return trend.cta
  return platform === 'facebook' ? 'What do you think? Tell us in the comments.' : 'What’s your take? Comment below and save this for later.'
}

/**
 * A first draft built only from the trend's own MTrends data (hook, call to action, hashtags). The angle is shown
 * separately as the content idea, because it is advice to the creator, not caption text.
 * Observed hashtags come first; suggested ones are added only when there are fewer than three observed.
 */
export function draftCaption(trend, platform = 'instagram') {
  if (!trend) return ''
  const hook = suggestHook(trend)
  const cta = suggestCta(trend, platform)
  const obs = trend.hashtags?.observed ?? [], sug = trend.hashtags?.suggested ?? []
  const n = platform === 'facebook' ? 2 : 5
  const tags = [...obs.slice(0, n), ...(obs.length < 3 ? sug.slice(0, n - Math.min(n, obs.length)) : [])].slice(0, n)
  return [hook, cta, tags.length ? tags.join(' ') : null].filter(Boolean).join('\n\n')
}
