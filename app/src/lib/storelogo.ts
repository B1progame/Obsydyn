/** Where a store's own site icon lives, by the name the price sources give the store. */
const DOMAIN: Record<string, string> = {
  steam: 'store.steampowered.com', gog: 'www.gog.com', 'epic games store': 'store.epicgames.com', epic: 'store.epicgames.com',
  'instant gaming': 'www.instant-gaming.com', 'humble store': 'www.humblebundle.com', humble: 'www.humblebundle.com',
  fanatical: 'www.fanatical.com', gamersgate: 'www.gamersgate.com', greenmangaming: 'www.greenmangaming.com', 'green man gaming': 'www.greenmangaming.com',
  gamesplanet: 'uk.gamesplanet.com', gamesload: 'www.gamesload.com', gamebillet: 'www.gamebillet.com', voidu: 'www.voidu.com',
  'ubisoft store': 'store.ubisoft.com', uplay: 'store.ubisoft.com', origin: 'www.ea.com', 'ea app': 'www.ea.com', 'blizzard shop': 'shop.battle.net',
  'amazon': 'www.amazon.com', gamestop: 'www.gamestop.com', wingamestore: 'www.wingamestore.com', '2game': '2game.com', dlgamer: 'www.dlgamer.com',
  allyouplay: 'www.allyouplay.com', 'razer game store': 'www.razer.com', macgamestore: 'www.macgamestore.com', indiegala: 'www.indiegala.com', 'xbox': 'www.xbox.com', 'microsoft store': 'www.xbox.com',
}
/** The pictures to try for a store row, best first: the logo the data brought, then the store's site icon. */
export function storeIcons(store: string, logo = '', url = ''): string[] {
  const out: string[] = []
  if (logo) out.push(logo)
  let host = DOMAIN[store.trim().toLowerCase()]
  // a direct store address knows its own host; a price source's redirect link does not
  if (!host) { try { const h = new URL(url).hostname; if (!/cheapshark\.com$/.test(h)) host = h } catch {} }
  if (host) {
    if (host.endsWith('instant-gaming.com')) out.push('https://www.instant-gaming.com/apple-touch-icon.png?v=2')
    out.push('https://' + host + '/apple-touch-icon.png', 'https://' + host + '/favicon.ico')
  }
  return [...new Set(out)]
}
