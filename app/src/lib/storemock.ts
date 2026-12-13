// Browser preview only: a small pretend store, so the Store pages can be developed and photographed
// without the Obsydyn app. Real game numbers, so their pictures come from Steam's picture servers.
import type { Compare, FreeGame, Rich, StoreDetails, StoreItem, StoreSection, Reviews, WishNow } from './api'

// appid, title, price in cents, discount %, genres, user rating %, players now, release (days ago; negative = coming)
const G: [number, string, number, number, string, number, number, number][] = [
  [1145360, 'Hades', 2499, 0, 'Action,Indie,RPG', 98, 31000, 1800],
  [1091500, 'Cyberpunk 2077', 5999, 65, 'Action,RPG', 87, 80000, 1500],
  [1245620, 'ELDEN RING', 5999, 0, 'Action,RPG', 92, 250000, 1400],
  [1086940, "Baldur's Gate 3", 5999, 0, 'RPG,Strategy', 96, 140000, 1000],
  [367520, 'Hollow Knight', 1479, 50, 'Action,Indie', 97, 9000, 3000],
  [413150, 'Stardew Valley', 1399, 0, 'Indie,Simulation,RPG', 98, 60000, 3200],
  [620, 'Portal 2', 969, 75, 'Action,Adventure', 98, 4000, 5000],
  [105600, 'Terraria', 999, 0, 'Action,Adventure,Indie', 97, 38000, 5200],
  [504230, 'Celeste', 1999, 75, 'Indie,Adventure', 97, 2500, 2900],
  [1794680, 'Vampire Survivors', 499, 0, 'Action,Indie', 97, 22000, 1200],
  [632360, 'Risk of Rain 2', 2499, 60, 'Action,Indie', 94, 12000, 2000],
  [1174180, 'Red Dead Redemption 2', 5999, 67, 'Action,Adventure', 91, 33000, 1800],
  [1030300, 'Hollow Knight: Silksong', 2000, 0, 'Action,Indie,Adventure', 94, 70000, 400],
  [892970, 'Valheim', 1999, 25, 'Adventure,Indie,Simulation', 95, 30000, 2000],
  [1593500, 'God of War', 4999, 40, 'Action,Adventure', 96, 15000, 1400],
  [1659420, 'UNCHARTED: Legacy of Thieves', 4999, 50, 'Action,Adventure', 85, 2000, 1200],
  [1888930, 'The Last of Us Part I', 5999, 30, 'Action,Adventure', 79, 3000, 1300],
  [1868140, 'DAVE THE DIVER', 1999, 0, 'Indie,Adventure,Simulation', 97, 9000, 900],
  [1623730, 'Palworld', 2999, 0, 'Adventure,Simulation', 90, 70000, 700],
  [1966720, 'Lethal Company', 949, 0, 'Indie,Action', 97, 20000, 800],
  [2358720, 'Black Myth: Wukong', 5999, 20, 'Action,RPG', 95, 40000, 600],
  [1850570, 'DEATH STRANDING DIRECTOR’S CUT', 3999, 66, 'Action,Adventure', 88, 3000, 1200],
  [2050650, 'Resident Evil 4', 3999, 50, 'Action,Adventure', 96, 12000, 1000],
  [1817070, 'Marvel’s Spider-Man Remastered', 5999, 33, 'Action,Adventure', 93, 8000, 1500],
  [1190460, 'DEATH STRANDING 2', 6999, 0, 'Action,Adventure', 0, 0, -45],
  [2054970, 'Dune: Awakening', 4999, 0, 'RPG,Massively Multiplayer', 0, 0, -30],
]
const eur = (c: number) => (c ? (c / 100).toFixed(2).replace('.', ',') + ' €' : 'Free')
const cdn = (id: number, f: string) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/${f}`
const item = (g: (typeof G)[number], tag = ''): Rich => {
  const [id, title, c, off, genres, rating, pop, ago] = g
  const cents = off ? Math.round((c * (100 - off)) / 100) : c
  return { id: 'steam:' + id, title, sub: 'Steam', store: 'Steam', img: cdn(id, 'header.jpg'), small: cdn(id, 'capsule_184x69.jpg'), hero: cdn(id, 'library_hero.jpg'), url: 'https://store.steampowered.com/app/' + id, price: ago < 0 ? 'Soon' : eur(cents), was: off ? eur(c) : '', tag: off ? '-' + off + '%' : tag || (ago < 0 ? 'Soon' : ''), cents: ago < 0 ? 0 : cents, off, linux: genres.includes('Indie'), pad: rating > 0, score: rating ? rating - 8 : 0, rating, pop, release: Math.round(Date.now() / 1000 - ago * 86400) }
}
const byId = (id: string) => G.find(g => 'steam:' + g[0] === id)

function feed(): StoreSection[] {
  return [
    { name: 'On sale', items: G.filter(g => g[3] > 0).sort((a, b) => b[3] - a[3]).map(g => item(g)) },
    { name: 'Top sellers', items: [...G].filter(g => g[7] >= 0).sort((a, b) => b[6] - a[6]).slice(0, 14).map(g => item(g)) },
    { name: 'New releases', items: G.filter(g => g[7] >= 0 && g[7] < 1000).map(g => item(g, 'New')) },
    { name: 'Coming soon', items: G.filter(g => g[7] < 0).map(g => item(g, 'Soon')) },
  ]
}

const FREE: FreeGame[] = [
  { id: 'epic:lantern', title: 'Lantern Fields', sub: 'Free until 2026-12-18', store: 'Epic', img: '', url: 'https://store.epicgames.com/en-US/p/lantern-fields', when: 'now' },
  { id: 'epic:iron', title: 'Iron Tide', sub: 'Free until 2026-12-18', store: 'Epic', img: '', url: 'https://store.epicgames.com/en-US/p/iron-tide', when: 'now' },
  { id: 'epic:frost', title: 'Frost Line', sub: 'Free from 2026-12-18', store: 'Epic', img: '', url: 'https://store.epicgames.com/en-US/p/frost-line', when: 'soon' },
  { id: 'steam:' + 440, title: 'Team Fortress 2', sub: 'Free to play', store: 'Steam', img: cdn(440, 'header.jpg'), url: 'https://store.steampowered.com/app/440', when: 'now' },
  { id: 'steam:' + 570, title: 'Dota 2', sub: 'Free to play', store: 'Steam', img: cdn(570, 'header.jpg'), url: 'https://store.steampowered.com/app/570', when: 'now' },
]
const MORE: FreeGame[] = [{ id: 'cs:9001', title: 'Night Courier', sub: 'Free on GOG', store: 'GOG', img: '', url: 'https://www.gog.com/', when: 'now' }]

function other(term = ''): Rich[] {
  const t = term.toLowerCase()
  return G.filter(g => g[7] >= 0 && g[3] > 0 && g[1].toLowerCase().includes(t)).slice(0, 12).map((g, i) => {
    const it = item(g)
    const store = ['GOG', 'Humble Store', 'Fanatical', 'Epic'][i % 4]
    const cents = Math.round(it.cents! * 0.82 * 1.08)
    return { ...it, id: 'cs:' + (7000 + i), sub: store, store, price: '$' + (cents / 100).toFixed(2), was: '$' + (g[2] / 100 * 1.08).toFixed(2), cents, url: 'https://www.cheapshark.com/' }
  })
}

const ABOUT: Record<string, string> = {
  Action: 'Fast, precise combat that rewards patience and a steady hand. Learn each enemy, find your own way through it, and come back stronger every time you fall.',
  RPG: 'A big world, a party that grows with you and choices that stay with you. Build the character you want and see where the story goes.',
  Indie: 'A small team, a clear idea and a lot of care. Quick to learn, hard to put down.',
  Adventure: 'Explore at your own pace: quiet places, strange people and a story told as much by the world as by its words.',
}

/** Demo games exist only when a test asks for them (localStorage obsydyn.mock.store = 1). Otherwise the preview shows what a failed or offline store shows: nothing, and a Retry. */
const demo = () => typeof localStorage !== 'undefined' && localStorage.getItem('obsydyn.mock.store') === '1'

export function storeMock(cmd: string, a: Record<string, any>): unknown {
  if (!demo()) {
    if (cmd === 'store_details') return Promise.reject('The store needs the Obsydyn app')
    if (cmd === 'store_reviews') return null
    if (cmd === 'store_compare') return { game: '', steam_app: '', offers: [], lowest: '', lowest_cents: 0, lowest_when: 0 } as Compare
    return []
  }
  switch (cmd) {
    case 'store_feed': return feed()
    case 'free_games': return FREE
    case 'store_free_more': return MORE
    case 'store_deals': return other(a.term)
    case 'store_search': {
      const t = String(a.term).toLowerCase()
      return G.filter(g => g[1].toLowerCase().includes(t)).map(g => item(g)).slice(0, 25) as StoreItem[]
    }
    case 'store_genre': return G.filter(g => g[4].split(',').includes(a.genre) && g[7] >= 0).sort((x, y) => y[6] - x[6]).map(g => item(g))
    case 'store_details': {
      const g = byId('steam:' + a.appid)
      if (!g) return Promise.reject('Steam has no page for this game')
      const it = item(g), genres = g[4].split(',')
      const d: StoreDetails = {
        about: ABOUT[genres[0]] + ' ' + (ABOUT[genres[1]] ?? ''), genres, developers: ['Studio North'], released: g[7] < 0 ? 'Coming soon' : new Date(Date.now() - g[7] * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
        metacritic: g[5] ? g[5] - 8 : null, shots: ['library_hero.jpg', 'header.jpg', 'capsule_616x353.jpg', 'library_600x900.jpg'].map(f => cdn(g[0], f)), trailer: null, controller: g[5] ? 'full' : '', platforms: ['windows', ...(genres.includes('Indie') ? ['linux'] : [])],
        price: it.price, was: it.was, soon: g[7] < 0, cents: it.cents, off: g[3], modes: ['Single-player', ...(genres.includes('Indie') ? ['Co-op'] : [])],
      }
      return d
    }
    case 'store_reviews': {
      const g = byId('steam:' + a.appid)
      return g && g[5] ? ({ label: g[5] >= 95 ? 'Overwhelmingly Positive' : g[5] >= 80 ? 'Very Positive' : 'Mostly Positive', percent: g[5], total: 20000 + g[6] * 7 } as Reviews) : null
    }
    case 'store_compare': {
      const g = byId('steam:' + a.appid) ?? G.find(x => x[1] === a.title)
      if (!g) return { game: '', steam_app: '', offers: [], lowest: '', lowest_cents: 0, lowest_when: 0 } as Compare
      const usd = (c: number) => '$' + (c / 100).toFixed(2)
      const base = Math.round(g[2] * 1.08), now = Math.round(base * (100 - g[3]) / 100)
      const mk = (store: string, cents: number) => ({ store, logo: '', cur: 'USD', price: usd(cents), was: cents < base ? usd(base) : '', off: Math.round((1 - cents / base) * 100), cents, url: 'https://www.cheapshark.com/redirect?dealID=x' })
      const offers = [mk('GOG', Math.round(now * 0.92)), mk('Fanatical', Math.round(now * 0.95)), mk('Steam', now), mk('Epic', Math.round(base * 0.9))].sort((x, y) => x.cents - y.cents)
      return { game: '1', steam_app: String(g[0]), offers, lowest: usd(Math.round(now * 0.85)), lowest_cents: Math.round(now * 0.85), lowest_when: Math.round(Date.now() / 1000) - 86400 * 120 } as Compare
    }
    case 'store_wish_check': {
      const drop = typeof localStorage !== 'undefined' && localStorage.getItem('obsydyn.mock.drop')
      return (a.items as { id: string; cents: number; soon: boolean }[]).map((it): WishNow => {
        const g = byId(it.id)
        const cents = g ? item(g).cents! : it.cents
        const now = drop ? Math.round(cents * 0.6) : cents
        const alert = it.cents > 0 && now < it.cents ? 'cheaper' : ''
        return { id: it.id, cents: now, was: g ? g[2] : now, off: g ? g[3] : 0, text: eur(now), soon: it.soon, alert }
      })
    }
  }
  return null
}
