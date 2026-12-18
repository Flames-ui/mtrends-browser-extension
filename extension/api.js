// Browser compatibility layer. Firefox exposes promise-based `browser.*`; Chromium browsers (Chrome, Edge, Brave,
// Vivaldi, Opera) expose `chrome.*`, which returns promises in Manifest V3. Opera adds `opr.sidebarAction`.
export const ext = globalThis.browser ?? globalThis.chrome

/** Which sidebar technology this browser offers, decided from the APIs that actually exist at runtime. */
export function sidebarKind() {
  if (globalThis.opr?.sidebarAction) return 'opera'
  if (ext?.sidePanel?.open) return 'sidePanel'
  if (ext?.sidebarAction?.open) return 'firefox'
  return null
}

/** Opens the sidebar from a click (all three APIs require a user gesture). Returns false if this browser has none. */
export async function openSidebar() {
  const kind = sidebarKind()
  try {
    if (kind === 'sidePanel') { const w = await ext.windows.getCurrent(); await ext.sidePanel.open({ windowId: w.id }); return true }
    if (kind === 'firefox') { await ext.sidebarAction.open(); return true }
  } catch { /* fall through */ }
  return false
}

export const hasNotificationPermission = () => ext.permissions.contains({ permissions: ['notifications'] })
/** Must be called from a click handler: the browser shows its own permission prompt. */
export const requestNotificationPermission = () => ext.permissions.request({ permissions: ['notifications'] })
export const dropNotificationPermission = () => ext.permissions.remove({ permissions: ['notifications'] }).catch(() => false)

export const openTab = (url) => ext.tabs.create({ url })
