#!/usr/bin/env node
/**
 * Validates the Manifest V3 extension and packages it for every supported browser from one source folder.
 *   node scripts/build-extension.mjs            → all targets
 *   node scripts/build-extension.mjs opera      → one target
 * For each target it writes
 *     public/downloads/ (website repo) or dist/ (extension repo): mtrends-extension-<version>-<target>.zip (+ .sha256), manifest.json at the ZIP root
 *     build/extension/<target>/                                     the same files unpacked, for "Load unpacked"
 * Targets: chrome, edge, brave, vivaldi (Chromium side panel), opera (Opera sidebar_action), firefox (Firefox sidebar_action).
 * Only the packaged manifest differs between targets (see TARGETS); the code is identical.
 * Fails (exit 1) on any manifest problem: missing referenced file, wrong icon size, unexpected permission,
 * remote code in the CSP, or a host outside mtrends.online.
 */
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const EXT = join(ROOT, 'extension')
const EXCLUDE = new Set(['README.md'])

/** Why each permission is needed (also printed into the store listings and the privacy policy). */
export const PERMISSION_REASONS = {
  alarms: 'Refreshes the public MTrends feed every 15 minutes in the background.',
  storage: 'Keeps the last feed, your alert preferences and alert history in this browser (local), and your caption draft until the browser closes (session).',
  sidePanel: 'Shows the MTrends sidebar (Chrome, Edge, Brave and Vivaldi side panel).',
  notifications: 'Optional — requested only when you switch on Breaking Trend Alerts.',
}
export const ALLOWED_PERMISSIONS = new Set(['alarms', 'storage', 'sidePanel'])
export const ALLOWED_OPTIONAL = new Set(['notifications'])

export function validateExtension(dir = EXT, manifest) {
  const problems = []
  const m = manifest ?? JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  const exists = (p) => { try { return statSync(join(dir, p)).isFile() } catch { return false } }
  const pngSize = (p) => { const b = readFileSync(join(dir, p)); return b.toString('ascii', 1, 4) === 'PNG' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null }
  if (m.manifest_version !== 3) problems.push('manifest_version must be 3')
  if (!/^\d+(\.\d+){0,3}$/.test(m.version ?? '')) problems.push('version must be 1–4 dot-separated integers')
  if (!m.name || m.name.length > 75) problems.push('name is required and at most 75 characters')
  if ((m.description ?? '').length > 132) problems.push('description must be at most 132 characters (Chrome Web Store limit)')
  if (!/MTrends/.test(m.name)) problems.push('name must carry the MTrends brand')
  for (const p of m.permissions ?? []) if (!ALLOWED_PERMISSIONS.has(p)) problems.push(`unexpected permission: ${p}`)
  for (const p of m.optional_permissions ?? []) if (!ALLOWED_OPTIONAL.has(p)) problems.push(`unexpected optional permission: ${p}`)
  for (const h of m.host_permissions ?? []) if (!/^https:\/\/(www\.)?mtrends\.online\/\*$/.test(h)) problems.push(`host permission outside mtrends.online: ${h}`)
  if (m.content_scripts) problems.push('content scripts are not allowed (the extension never reads pages)')
  const csp = m.content_security_policy?.extension_pages ?? ''
  if (!/script-src 'self'/.test(csp) || /unsafe-eval|unsafe-inline|https?:\/\/[^ ;]*\s*;?\s*object-src/.test(csp.split('connect-src')[0])) problems.push('CSP must allow only local scripts')
  const icons = { ...(m.icons ?? {}) }
  for (const [s, p] of Object.entries(m.action?.default_icon ?? {})) icons[`action-${s}`] = p
  for (const need of ['16', '32', '48', '128']) if (!m.icons?.[need]) problems.push(`icons.${need} missing`)
  for (const [k, p] of Object.entries(icons)) {
    if (!exists(p)) { problems.push(`missing icon file ${p}`); continue }
    const size = pngSize(p), want = Number(k.replace('action-', ''))
    if (!size) problems.push(`${p} is not a PNG`)
    else if (size[0] !== want || size[1] !== want) problems.push(`${p} is ${size[0]}×${size[1]}, expected ${want}×${want}`)
  }
  const refs = [m.background?.service_worker, ...(m.background?.scripts ?? []), m.action?.default_popup, m.side_panel?.default_path, m.options_ui?.page, m.sidebar_action?.default_panel].filter(Boolean)
  for (const r of refs) if (!exists(r)) problems.push(`missing file ${r}`)
  // every script/stylesheet/image the popup and modules reference must ship
  for (const f of readdirSync(dir).filter((f) => /\.(html|js)$/.test(f))) {
    const src = readFileSync(join(dir, f), 'utf8')
    for (const [, ref] of src.matchAll(/(?:src|href)="(?!https?:)([^"#]+)"|from '\.\/([^']+)'/g)) if (ref && !exists(ref)) problems.push(`${f} references missing ${ref}`)
    for (const [, ref] of src.matchAll(/from '\.\/([^']+)'/g)) if (!exists(ref)) problems.push(`${f} imports missing ${ref}`)
    if (/\beval\(|new Function\(/.test(src)) problems.push(`${f} uses eval`)
    if (/<script[^>]+src="https?:/.test(src)) problems.push(`${f} loads remote script`)
  }
  return { manifest: m, problems }
}

/** Firefox MV3: event-page background (no service workers), a fixed add-on ID, the data-collection declaration AMO
 * requires for new add-ons, and Firefox's own sidebar_action instead of Chrome's side panel. The extension sends no
 * personal data — it only downloads public MTrends feeds; drafts, searches and preferences stay on the device — so it
 * declares "none". */
export const GECKO_ID = 'extension@mtrends.online'
const SIDEBAR_ICONS = { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png' }
const withoutSidePanel = (m) => {
  const f = structuredClone(m)
  delete f.side_panel
  f.permissions = (f.permissions ?? []).filter((p) => p !== 'sidePanel')
  return f
}
export function firefoxManifest(m) {
  const f = withoutSidePanel(m)
  f.background = { scripts: [m.background.service_worker], type: m.background.type ?? 'module' }
  delete f.minimum_chrome_version
  f.sidebar_action = { default_panel: 'sidebar.html', default_title: 'MTrends', default_icon: SIDEBAR_ICONS, open_at_install: false }
  // desktop Firefox 140+; Firefox for Android only from 142, the first version that reads data_collection_permissions
  f.browser_specific_settings = { gecko: { id: GECKO_ID, strict_min_version: '140.0', data_collection_permissions: { required: ['none'] } }, gecko_android: { strict_min_version: '142.0' } }
  return f
}
/** Opera: its own sidebar (sidebar_action, documented at help.opera.com/en/extensions/sidebar-action-api/). Opera has no
 * chrome.sidePanel, so the side_panel key and permission are removed. */
export function operaManifest(m) {
  const f = withoutSidePanel(m)
  f.sidebar_action = { default_panel: 'sidebar.html', default_title: 'MTrends', default_icon: SIDEBAR_ICONS }
  return f
}
export function validateFirefox(f) {
  const p = []
  if (!f.background?.scripts?.length || f.background.service_worker) p.push('Firefox background must use scripts, not service_worker')
  const g = f.browser_specific_settings?.gecko
  if (!g?.id || !/^[a-z0-9.@_-]+$/i.test(g.id)) p.push('Firefox add-on ID missing or invalid')
  if (!Array.isArray(g?.data_collection_permissions?.required) || !g.data_collection_permissions.required.length) p.push('data_collection_permissions.required missing')
  if (f.minimum_chrome_version) p.push('minimum_chrome_version must not ship to Firefox')
  if (f.side_panel || f.permissions.includes('sidePanel')) p.push('Firefox has no side panel API')
  if (!f.sidebar_action?.default_panel) p.push('Firefox sidebar_action missing')
  return p
}
export function validateOpera(f) {
  const p = []
  if (f.side_panel || f.permissions.includes('sidePanel')) p.push('Opera has no chrome.sidePanel; use sidebar_action')
  if (!f.sidebar_action?.default_panel || !f.sidebar_action?.default_icon) p.push('Opera sidebar_action needs default_panel and default_icon')
  return p
}
export function validateChromium(f) {
  const p = []
  if (!f.side_panel?.default_path || !f.permissions.includes('sidePanel')) p.push('Chromium build needs side_panel + sidePanel permission')
  if (f.sidebar_action || f.browser_specific_settings) p.push('Chromium build must not carry Opera/Firefox keys')
  return p
}

/** Every package built, the manifest it uses, and who it is for. */
export const TARGETS = [
  { id: 'chrome', label: 'Google Chrome', manifest: (m) => structuredClone(m), check: validateChromium },
  { id: 'edge', label: 'Microsoft Edge', manifest: (m) => structuredClone(m), check: validateChromium },
  { id: 'brave', label: 'Brave', manifest: (m) => structuredClone(m), check: validateChromium },
  { id: 'vivaldi', label: 'Vivaldi', manifest: (m) => structuredClone(m), check: validateChromium },
  { id: 'opera', label: 'Opera', manifest: operaManifest, check: validateOpera },
  { id: 'firefox', label: 'Firefox 140+', manifest: firefoxManifest, check: validateFirefox },
]

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

/** Minimal deterministic ZIP. Entries are stored (no compression) with fixed timestamps, so the same sources give the
 * same bytes with any Node.js/zlib version — deflate output differs between zlib builds. */
export function zip(files) {
  const locals = [], centrals = []; let offset = 0
  const DOS_TIME = 0, DOS_DATE = (2026 - 1980) << 9 | 12 << 5 | 17
  for (const { name, data } of files) {
    const nameB = Buffer.from(name), comp = data, crc = crc32(data)
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(10, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8)
    lh.writeUInt16LE(DOS_TIME, 10); lh.writeUInt16LE(DOS_DATE, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nameB.length, 26)
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(10, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0, 10)
    ch.writeUInt16LE(DOS_TIME, 12); ch.writeUInt16LE(DOS_DATE, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nameB.length, 28); ch.writeUInt32LE(offset, 42)
    locals.push(lh, nameB, comp); centrals.push(ch, nameB); offset += 30 + nameB.length + comp.length
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, end])
}

const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p] })

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const only = process.argv[2]
  const targets = TARGETS.filter((t) => !only || t.id === only)
  if (!targets.length) { console.error(`Unknown target ${only}. Use one of: ${TARGETS.map((t) => t.id).join(', ')}`); process.exit(1) }
  const { manifest, problems } = validateExtension()
  const built = targets.map((t) => ({ ...t, m: t.manifest(manifest) }))
  for (const t of built) {
    problems.push(...t.check(t.m).map((x) => `${t.id}: ${x}`))
    problems.push(...validateExtension(EXT, t.m).problems.map((x) => `${t.id}: ${x}`))
  }
  if (problems.length) { console.error('Extension validation failed:\n- ' + problems.join('\n- ')); process.exit(1) }
  const files = walk(EXT).map((p) => relative(EXT, p).split('\\').join('/')).filter((n) => !EXCLUDE.has(n)).sort()
    .map((name) => ({ name, data: readFileSync(join(EXT, name)) }))
  for (const f of files) if (/(api[_-]?key|secret|password|bearer\s+[a-z0-9]|service_role|sk_live|-----BEGIN)/i.test(f.data.toString('utf8'))) { console.error(`${f.name} looks like it contains a credential`); process.exit(1) }
  // main website repo: public/downloads (served at mtrends.online/downloads); standalone extension repo: dist/
  const out = existsSync(join(ROOT, 'public')) ? join(ROOT, 'public', 'downloads') : join(ROOT, 'dist'); mkdirSync(out, { recursive: true })
  for (const t of built) {
    const tfiles = files.map((f) => (f.name === 'manifest.json' ? { name: f.name, data: Buffer.from(JSON.stringify(t.m, null, 2) + '\n') } : f))
    const name = `mtrends-extension-${manifest.version}-${t.id}.zip`
    const file = join(out, name), buf = zip(tfiles)
    writeFileSync(file, buf)
    const sha = createHash('sha256').update(buf).digest('hex')
    writeFileSync(`${file}.sha256`, `${sha}  ${name}\n`)
    const dir = join(ROOT, 'build', 'extension', t.id); rmSync(dir, { recursive: true, force: true })
    for (const f of tfiles) { mkdirSync(dirname(join(dir, f.name)), { recursive: true }); writeFileSync(join(dir, f.name), f.data) }
    console.log(`OK ${t.label}: ${relative(ROOT, file)} — ${tfiles.length} files, ${buf.length} bytes, sha256 ${sha}; unpacked in ${relative(ROOT, dir)}`)
  }
  for (const f of files) console.log(`  ${f.name} (${f.data.length} B)`)
}
