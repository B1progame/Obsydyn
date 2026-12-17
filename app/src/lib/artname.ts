// What to search for when looking up a game's pictures. A library entry is often not the name of a game:
// "Fabric 1.21.4" or "Minecraft: Java Edition 1.20.1" is a Minecraft version or profile, "Cyberpunk 2077 Ultimate
// Edition (x64)" has words no picture database knows. Plain code, no framework: tested with `npm test`.

const MARKS = /[\u2122\u00ae\u00a9]|\((?:tm|r|c)\)/gi
// a bracket group that is only a version, build, platform or edition note, never part of a name
const NOTE = /\d+\.\d+|\bbuild\s*\d+|\b(?:edition|x64|x86|64-?bit|32-?bit|demo|beta|steam|gog|epic|early access|version)\b/i
const VERSION = /\bv?\d+(?:\.\d+){1,3}[a-z]?\b/gi
const MODS = '(?:standard|deluxe|digital|premium|ultimate|complete|definitive|gold|platinum|enhanced|special|collector\'?s|anniversary|game of the year|goty|legendary|director\'?s cut|remastered|steam|epic|windows|pc|java|bedrock|launch|day one)'
const EDITION = new RegExp(`(?:\\s*[-\\u2013:]\\s*|\\s+)(?:${MODS}\\s+)*(?:edition|version)\\b.*$`, 'i')

/** The name to search a picture database for. A Minecraft profile or version is just "Minecraft". */
export function searchName(title: string, source = ''): string {
  const raw = title.trim()
  if (source.startsWith('minecraft') || /^minecraft\b/i.test(raw)) return 'Minecraft'
  let s = raw.replace(MARKS, ' ')
  s = s.replace(/[(\[][^()\[\]]*[)\]]/g, m => (NOTE.test(m) ? ' ' : m))
  s = s.replace(VERSION, ' ')
  s = s.replace(EDITION, '')
  s = s.replace(/\s+/g, ' ').replace(/^[\s\-\u2013:,.]+|[\s\-\u2013:,.]+$/g, '')
  return s.length >= 2 ? s : raw
}

/** The names to try one after the other: the clean one first for Minecraft, else the title as it is, then the clean one. */
export function searchNames(title: string, source = ''): string[] {
  const clean = searchName(title, source)
  if (clean === 'Minecraft' || clean === title.trim()) return [clean]
  return [title.trim(), clean]
}

export type LookKind = 'tile' | 'hero' | 'logo'
const WORD: Record<LookKind, string> = { tile: 'cover', hero: 'wallpaper', logo: 'logo' }

/** The Google Images search for a game's picture: "Minecraft cover", "Hades wallpaper". */
export const imageQuery = (title: string, source: string, kind: LookKind) => `${searchName(title, source)} ${WORD[kind]}`
