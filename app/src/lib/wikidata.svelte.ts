// The game wiki shown inside Obsydyn: which wiki, which page, and the page made safe to show.
import { api, type WikiSite } from './api'
import { gs, setG, openOv } from './state.svelte'
import type { Game } from './types'

export const PCGW: WikiSite = { name: 'PCGamingWiki', base: 'https://www.pcgamingwiki.com', icon: null }

export const wiki = $state({
  game: null as Game | null,
  /** 'fan': the game's Fandom wiki; 'pc': PCGamingWiki */
  kind: 'fan' as 'fan' | 'pc',
  site: null as WikiSite | null,
  /** a search to open with, and a page to start on (from Game help) */
  query: '',
  start: '' as string,
})

/** The game's Fandom wiki, looked up once and remembered ('-' when there is none). */
export async function fanWiki(g: Game): Promise<WikiSite | null> {
  const saved = gs('wiki:' + g.id, '')
  if (saved === '-') return null
  if (saved) try { return JSON.parse(saved) } catch {}
  const s = await api.wikiFind(g.title)
  await setG('wiki:' + g.id, s ? JSON.stringify(s) : '-')
  return s
}

/** The pages last read in a game's wiki, newest first. */
export const recentPages = (g: Game): string[] => { try { const v = JSON.parse(gs('wikirecent:' + g.id, '[]')); return Array.isArray(v) ? v : [] } catch { return [] } }
export function rememberPage(g: Game, title: string) { setG('wikirecent:' + g.id, JSON.stringify([title, ...recentPages(g).filter(t => t !== title)].slice(0, 6))) }

export function openWiki(g: Game, kind: 'fan' | 'pc' = 'fan', opt: { query?: string; start?: string } = {}) {
  wiki.query = opt.query ?? ''
  wiki.start = opt.start ?? ''
  wiki.game = g
  wiki.kind = kind
  wiki.site = null
  openOv('wiki')
}

const IMG_HOSTS = ['https://static.wikia.nocookie.net/', 'https://images.wikia.com/', 'https://vignette.wikia.nocookie.net/', 'https://thumbnails.pcgamingwiki.com/', 'https://images.pcgamingwiki.com/']
const KEEP = new Set(['P', 'H2', 'H3', 'H4', 'UL', 'OL', 'LI', 'B', 'STRONG', 'I', 'EM', 'BR', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH', 'FIGURE', 'FIGCAPTION', 'BLOCKQUOTE', 'DL', 'DT', 'DD', 'IMG', 'A', 'ASIDE', 'H1'])
const DROP = 'script, style, noscript, link, meta, iframe, form, input, button, .mw-editsection, .toc, #toc, .navbox, .reference, sup, .mw-references-wrap, .references, .reflist, .printfooter, .mw-empty-elt, .article-media-placeholder, .wds-tabs__wrapper, .pi-media-collection-tabs, .catlinks, .noprint, .gallery-toggle'

/**
 * The wiki page as plain, safe markup: text, headings, lists, tables and the wiki's own pictures.
 * Links to other pages of the same wiki become in-app links (data-wiki); everything else is text.
 */
export function cleanWiki(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll(DROP).forEach(n => n.remove())
  const out = document.createElement('div')
  const walk = (from: Node, to: HTMLElement) => {
    for (const n of Array.from(from.childNodes)) {
      if (n.nodeType === Node.TEXT_NODE) { to.append(n.textContent ?? ''); continue }
      if (!(n instanceof Element)) continue
      const tag = n.tagName
      if (!KEEP.has(tag)) { walk(n, to); continue }
      if (tag === 'IMG') {
        const src = n.getAttribute('data-src') || n.getAttribute('src') || ''
        const w = Number(n.getAttribute('width') || 999)
        if (!IMG_HOSTS.some(h => src.startsWith(h)) || w < 40) continue
        const img = document.createElement('img')
        img.src = src; img.loading = 'lazy'; img.alt = n.getAttribute('alt') ?? ''
        to.append(img); continue
      }
      if (tag === 'A') {
        const href = n.getAttribute('href') || ''
        const m = href.match(/^(?:https:\/\/[a-z0-9.-]+)?\/wiki\/([^?#]+)/)
        const page = m ? decodeURIComponent(m[1]).replace(/_/g, ' ') : ''
        // an image inside a link keeps the image; links to files, categories and talk pages are text
        if (!page || page.includes(':') || n.classList.contains('new') || href.includes('redlink=1') || n.querySelector('img')) { walk(n, to); continue }
        const a = document.createElement('a')
        a.setAttribute('data-wiki', page); a.setAttribute('data-f', ''); a.tabIndex = 0
        walk(n, a); to.append(a); continue
      }
      const el = document.createElement(tag === 'ASIDE' ? 'div' : tag === 'H1' ? 'h2' : tag.toLowerCase())
      if (tag === 'ASIDE') el.className = 'infobox'
      if (tag === 'TD' || tag === 'TH') for (const k of ['colspan', 'rowspan']) { const v = n.getAttribute(k); if (v && /^\d{1,2}$/.test(v)) el.setAttribute(k, v) }
      walk(n, el)
      // empty leftovers (a paragraph that only held a removed box) are skipped
      if (!el.textContent?.trim() && !el.querySelector('img') && tag !== 'BR') continue
      to.append(el)
    }
  }
  walk(doc.body, out)
  return out.innerHTML
}
