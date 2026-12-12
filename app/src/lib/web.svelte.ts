// Sites opened in Obsydyn's own browser: the media list, game sites, and sites the person added.
import { api } from './api'
import { tr } from './lang.svelte'
import { app, gs, setG, toast, pid } from './state.svelte'

export type Site = { id: string; name: string; url: string; kind: 'game' | 'app' }
export const sites = (): Site[] => { try { return JSON.parse(gs('web_sites', '[]')) } catch { return [] } }
export async function addSite(url: string, kind: Site['kind'], name = '') {
  let u: URL
  try { u = new URL(/^https?:\/\//i.test(url.trim()) ? url.trim() : 'https://' + url.trim()) } catch { toast('That is not a web address'); return false }
  const host = u.hostname.replace(/^www\./, '')
  const n = name.trim() || host.split('.')[0].replace(/^./, c => c.toUpperCase())
  await setG('web_sites', JSON.stringify([...sites().filter(s => s.url !== u.href), { id: 'w' + Date.now().toString(36), name: n, url: u.href, kind }]))
  toast(`${n} added`)
  return true
}
export async function removeSite(id: string) {
  const s = sites().find(x => x.id === id)
  await setG('web_sites', JSON.stringify(sites().filter(x => x.id !== id)))
  if (s) toast(`${s.name} removed`)
}
/** Opens a site: in Obsydyn's browser, or the system's browser when chosen in Settings. */
export async function openSite(url: string, name: string, kind: 'media' | 'game' = 'media') {
  if (app.offline) { toast('Offline. This needs the internet.'); return }
  if (!app.native || gs('web_in', 'obsydyn') === 'system') { api.openUrl(url).then(() => toast(`${name} opens in your browser`)).catch(e => toast(String(e))); return }
  try { await api.webOpen(url, name, kind, accentHex(), pid(), tr('Hold Esc to close')) } catch (e) { toast(String(e)) }
}
export const iconOf = (url: string) => { try { return new URL(url).origin + '/favicon.ico' } catch { return '' } }

/** The theme's accent colour as #rrggbb, for the browser bar. */
function accentHex() {
  const c = document.createElement('canvas').getContext('2d')
  if (!c) return '#ffffff'
  c.fillStyle = '#ffffff'
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ac').trim() || '#ffffff'
  return /^#[0-9a-f]{6}$/i.test(c.fillStyle) ? c.fillStyle : '#ffffff'
}
