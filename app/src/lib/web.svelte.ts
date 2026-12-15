// Sites opened in Obsydyn's own browser: the media list, game sites, and sites the person added.
import { api } from './api'
import { tr } from './lang.svelte'
import { app, gs, gbool, setG, toast, pid } from './state.svelte'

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
/** YouTube in its TV view (made for a controller) unless "YouTube in TV mode" is off; with it off the TV address goes back to the normal site. */
export function youtubeUrl(url: string, tv = gbool('web_yt_tv', true)): string {
  let u: URL
  try { u = new URL(url) } catch { return url }
  if (u.hostname !== 'www.youtube.com' && u.hostname !== 'youtube.com') return url
  const isTv = u.pathname === '/tv' || u.pathname.startsWith('/tv/')
  if (!tv) return isTv ? 'https://www.youtube.com/' : url
  if (isTv) return url
  const q = u.searchParams.get('search_query'), v = u.searchParams.get('v')
  if (u.pathname === '/results' && q) return 'https://www.youtube.com/tv#/search?q=' + encodeURIComponent(q)
  if (u.pathname === '/watch' && v) return 'https://www.youtube.com/tv#/watch?v=' + encodeURIComponent(v)
  return u.pathname === '/' ? 'https://www.youtube.com/tv' : url
}
/** Opens a site: in Obsydyn's browser, or the system's browser when chosen in Settings. */
export async function openSite(url: string, name: string, kind: 'media' | 'game' = 'media') {
  if (app.offline) { toast('Offline. This needs the internet.'); return }
  if (!app.native || gs('web_in', 'obsydyn') === 'system') { api.openUrl(url).then(() => toast(`${name} opens in your browser`)).catch(e => toast(String(e))); return }
  try {
    let block = blockers()
    // the filter lists are downloaded the first time they are needed, not shipped with Obsydyn
    if (block.some(b => b !== 'youtube')) {
      const have = new Set((await api.adsLists().catch(() => [])).filter(l => l.updated).map(l => l.id))
      if (block.some(b => b !== 'youtube' && !have.has(b))) {
        toast('Downloading the ad block lists')
        await Promise.race([api.adsUpdate().catch(() => 0), new Promise(r => setTimeout(r, 25000))])
      }
    }
    await api.webOpen(youtubeUrl(url), name, kind, accentHex(), pid(), tr('Hold Esc to close'), block.join(','))
  } catch (e) { toast(String(e)) }
}

/** The ad blockers: the lists (downloaded) and the one for YouTube's player. Each can be switched off. */
export const BLOCKERS = ['easylist', 'ubo', 'easyprivacy', 'youtube']
export const adsOn = () => gbool('web_ads', true)
export const blockerOn = (id: string) => gbool('web_ad_' + id, true)
/** The blockers that apply to the next site: none when "Block ads" is off. */
export const blockers = () => (adsOn() ? BLOCKERS.filter(blockerOn) : [])
export const iconOf = (url: string) => { try { return new URL(url).origin + '/favicon.ico' } catch { return '' } }

/** The theme's accent colour as #rrggbb, for the browser bar. */
function accentHex() {
  const c = document.createElement('canvas').getContext('2d')
  if (!c) return '#ffffff'
  c.fillStyle = '#ffffff'
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ac').trim() || '#ffffff'
  return /^#[0-9a-f]{6}$/i.test(c.fillStyle) ? c.fillStyle : '#ffffff'
}
