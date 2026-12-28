// Real news: a game's Steam announcements and patch notes, Minecraft releases. Articles are
// turned into plain text blocks and pictures here, so no page HTML is ever inserted as markup.

import { api, type NewsItem } from './api'
import type { Game } from './types'
import { steamIdOf } from './steamid'

export type Block = { kind: 'h' | 'h2' | 'p' | 'li' | 'img'; text: string }

/** What the news page shows: a list of articles and the one open. */
export const news = $state({ title: '', items: [] as NewsItem[], at: 0 })

const cache = new Map<string, Promise<NewsItem[]>>()

/** The latest news of a game: Steam games by their id, other games by a Steam store match. */
export function newsFor(g: Game): Promise<NewsItem[]> {
  if (!cache.has(g.id)) {
    cache.set(g.id, (async () => {
      if (g.source === 'minecraft_java' || g.source === 'minecraft_bedrock' || /minecraft/i.test(g.title)) {
        try { return [await api.minecraftLatest()] } catch { return [] }
      }
      const appid = await steamIdOf(g)
      if (!appid) return []
      return api.steamNews(String(appid), 8).catch(() => [])
    })())
  }
  const p = cache.get(g.id)!
  // nothing (offline, or the store did not answer): ask again next time
  p.then(v => { if (!v.length) cache.delete(g.id) })
  return p
}

const CLAN = 'https://clan.akamai.steamstatic.com/images/'
const decode = (s: string) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))

/** An article's BBCode or HTML as headings, paragraphs, list items and pictures. */
export function blocks(body: string): Block[] {
  const out: Block[] = []
  let s = body.replace(/\{STEAM_CLAN_IMAGE\}\//g, CLAN).replace(/\r/g, '')
  // pictures become their own markers, so they keep their place in the text
  s = s.replace(/\[img(?:=[^\]]*)?\]([^[]+)\[\/img\]/gi, (_, u) => `\n\u0001${u.trim()}\n`)
  s = s.replace(/\[img\s+src="([^"]+)"[^\]]*\](?:\[\/img\])?/gi, (_, u) => `\n\u0001${u}\n`)
  s = s.replace(/<img[^>]+src="([^"]+)"[^>]*>/gi, (_, u) => `\n\u0001${u}\n`)
  s = s.replace(/\[(h[1-6])\]/gi, '\n\u0002').replace(/\[\/h[1-6]\]/gi, '\n').replace(/<h[1-6][^>]*>/gi, '\n\u0002').replace(/<\/h[1-6]>/gi, '\n')
  s = s.replace(/\[\*\]|<li[^>]*>/gi, '\n\u0003')
  // a line that is only bold text is a small heading (patch notes: [b]General[/b])
  s = s.replace(/^[ \t]*\[b\]\s*([^\n[]{2,80}?)\s*\[\/b\][ \t]*:?[ \t]*$/gim, '\n\u0004$1\n')
  s = s.replace(/<(?:b|strong)>\s*([^<\n]{2,80}?)\s*<\/(?:b|strong)>/gi, (m, t, off, str) => (str[off - 1] === '\n' || off === 0 ? `\n\u0004${t}\n` : m))
  s = s.replace(/\[(?:hr|\/?list|\/?olist|\/?table|\/?tr|\/?td|\/?th|\/?quote|\/?code|\/?noparse)(?:=[^\]]*)?\]/gi, '\n')
  s = s.replace(/\[\/?p\]|<\/?p[^>]*>|<br\s*\/?>|\[br\]/gi, '\n')
  // everything else that is markup goes; the words stay
  s = s.replace(/\[\/?[a-z0-9*]+(?:=[^\]]*)?\]/gi, '').replace(/<[^>]+>/g, '')
  for (const raw of s.split('\n')) {
    const l = decode(raw).trim()
    if (!l) continue
    if (l.startsWith('\u0001')) { const u = l.slice(1).trim(); if (/^https:\/\//.test(u) && !/\.(mp4|webm)$/i.test(u)) out.push({ kind: 'img', text: u }); continue }
    if (l.startsWith('\u0002')) { const t = l.slice(1).trim(); if (t) out.push({ kind: 'h', text: t }); continue }
    if (l.startsWith('\u0004')) { const t = l.slice(1).trim(); if (t) out.push({ kind: 'h2', text: t }); continue }
    if (l.startsWith('\u0003')) { const t = l.slice(1).trim(); if (t) out.push({ kind: 'li', text: t }); continue }
    // "- Fixed ..." and "• Added ..." lines are list items
    const dash = /^(?:[-–•*·])\s+(.+)$/.exec(l)
    out.push(dash ? { kind: 'li', text: dash[1] } : { kind: 'p', text: l })
  }
  return out
}

/** The first plain sentence of an article, for a card. */
export function teaser(body: string) {
  return blocks(body).find(b => b.kind === 'p')?.text.slice(0, 160) ?? ''
}

const stored = (s: string): string[] => { try { return JSON.parse(s) } catch { return [] } }
/** A player's view of a game's news: hidden sources left out, and whether the newest one is still unread. */
export function forReader(items: NewsItem[], newsOff: string, newsRead: string) {
  const off = new Set(stored(newsOff)), read = new Set(stored(newsRead))
  const shown = items.filter(n => !off.has(n.feed))
  return { latest: shown[0], items: shown, unread: !!shown[0] && !read.has(shown[0].url || shown[0].title) }
}
