// Does a game run on this PC? Reads a store page's published requirements (German or English) and
// compares them with the PC line by line. Pure: nothing is fetched or sent from here. An unknown
// graphics card or processor is never guessed at.

export type Gpu = { name: string; vram_mb: number }
export type PcSpecs = { os: string; windows: number; x64: boolean; cpu: string; cores: number; threads: number; ghz: number; ram_mb: number; gpus: Gpu[]; free_mb: number }
export type Requirements = { minimum: string; recommended: string }

export type Field = 'os' | 'cpu' | 'ram' | 'gpu' | 'storage'
export type Verdict = 'ok' | 'probably' | 'no' | 'unknown'
/** `why` is an English text with {0} for `args`, translated where it is shown. */
export type Line = { field: Field; need: string; have: string; verdict: Verdict; why: string; args: (string | number)[] }
export type Result = { overall: Verdict; lines: Line[] }

const LABELS: [Field, RegExp][] = [
  ['os', /^(os|operating system|betriebssystem|supported os|unterstützte betriebssysteme)$/],
  ['cpu', /^(processor|cpu|prozessor)$/],
  ['ram', /^(memory|ram|system memory|arbeitsspeicher|speicher)$/],
  ['gpu', /^(graphics|graphics card|video card|video|gpu|grafik|grafikkarte)$/],
  ['storage', /^(storage|hard drive|hard disk|hard disk space|hard drive space|disk space|speicherplatz|festplatte|festplattenspeicher|freier speicherplatz)$/],
]

/** The labelled lines of one requirements text (Steam's HTML, or plain text with line breaks). */
export function parseReqs(html: string): Partial<Record<Field, string>> {
  const text = html.replace(/<(br|\/li|\/p|\/ul)[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&(amp|quot|lt|gt|nbsp|reg|trade|#39);/g, (_, e) => (({ amp: '&', quot: '"', lt: '<', gt: '>', nbsp: ' ', '#39': "'" }) as Record<string, string>)[e] ?? '')
    .replace(/[®™©]/g, '')
  const out: Partial<Record<Field, string>> = {}
  for (const line of text.split('\n')) {
    const m = /^\s*([A-Za-zÄÖÜäöü ]{2,32}?)\s*\*?\s*:\s*(.+?)\s*$/.exec(line)
    if (!m) continue
    const field = LABELS.find(l => l[1].test(m[1].toLowerCase()))?.[0]
    if (field && !out[field]) out[field] = m[2]
  }
  return out
}

// ---------- graphics cards: rough desktop strength, only for cards named here ----------
const GPU_TABLE: Record<string, string> = {
  nv: 'gt430:700 gt440:900 gt520:400 gt610:400 gt630:900 gt640:1300 gt710:600 gt730:900 gt740:1500 gt1030:2600 gts450:1500 gtx460:2400 gtx470:2900 gtx480:3500 gtx550ti:1700 gtx560:2700 gtx560ti:3100 gtx570:3600 gtx580:4100 gtx650:1800 gtx650ti:2600 gtx660:4000 gtx660ti:4500 gtx670:5300 gtx680:5700 gtx690:6500 gtx750:3300 gtx750ti:3900 gtx760:4700 gtx770:6000 gtx780:7800 gtx780ti:9000 gtx950:5300 gtx960:6000 gtx970:9600 gtx980:11000 gtx980ti:13800 gtx1050:4900 gtx1050ti:6200 gtx1060:10000 gtx1070:13400 gtx1070ti:14500 gtx1080:15400 gtx1080ti:18500 gtx1630:4500 gtx1650:7800 gtx1650super:10000 gtx1660:11700 gtx1660super:12700 gtx1660ti:12800 rtx2060:14000 rtx2060super:16500 rtx2070:16000 rtx2070super:18000 rtx2080:18700 rtx2080super:19500 rtx2080ti:21700 rtx3050:12800 rtx3060:17000 rtx3060ti:20500 rtx3070:22300 rtx3070ti:23500 rtx3080:25000 rtx3080ti:27000 rtx3090:26800 rtx3090ti:29500 rtx4060:19500 rtx4060ti:22500 rtx4070:27000 rtx4070super:30000 rtx4070ti:31500 rtx4070tisuper:32500 rtx4080:34500 rtx4080super:34800 rtx4090:38800 rtx5050:17500 rtx5060:21000 rtx5060ti:24000 rtx5070:29000 rtx5070ti:33000 rtx5080:36500 rtx5090:39500',
  amd: 'hd5770:1800 hd5850:2700 hd5870:3000 hd6850:2800 hd6870:3100 hd6950:3600 hd6970:3900 hd7750:1700 hd7770:2100 hd7850:4000 hd7870:4600 hd7950:5300 hd7970:6000 r7250:1500 r7260x:2900 r7265:3900 r7370:4400 r9270:4600 r9270x:4900 r9280:5600 r9280x:6200 r9285:6000 r9290:7600 r9290x:8200 r9380:6200 r9390:8900 r9390x:9500 r9fury:9800 rx460:3900 rx470:7900 rx480:8800 rx550:2800 rx560:3600 rx570:7000 rx580:8900 rx590:9800 vega56:13000 vega64:14500 rx5500xt:9200 rx5600xt:13800 rx5700:14700 rx5700xt:16800 rx6400:7800 rx6500xt:9300 rx6600:15000 rx6600xt:16500 rx6650xt:17500 rx6700:18000 rx6700xt:19500 rx6750xt:20500 rx6800:22000 rx6800xt:25000 rx6900xt:27000 rx6950xt:28000 rx7600:16800 rx7600xt:17500 rx7700xt:22500 rx7800xt:25000 rx7900gre:27000 rx7900xt:29000 rx7900xtx:31500 rx9060xt:22000 rx9070:31000 rx9070xt:34000',
  intel: 'hd3000:350 hd4000:450 hd4400:550 hd4600:700 hd520:850 hd530:1000 hd620:950 hd630:1100 uhd620:1000 uhd630:1200 uhd730:1400 uhd770:1600 a310:5500 a380:6500 a580:12000 a750:13500 a770:14500 b570:15000 b580:16500',
}
const GPUS = new Map(Object.values(GPU_TABLE).flatMap(t => t.split(' ')).map(e => { const [k, v] = e.split(':'); return [k, Number(v)] as const }))

/** Every card in the table that a text names. "GTX 1060/1070" counts as the first. */
export function gpusNamed(text: string): { key: string; score: number; laptop: boolean }[] {
  const t = text.toLowerCase().replace(/[®™()]/g, ' ')
  const found: string[] = []
  const tail = (s?: string) => (s ?? '').replace(/[\s-]/g, '')
  for (const m of t.matchAll(/\b(gtx|rtx|gts|gt)[\s-]*(\d{3,4})(?:[\s-]*(ti[\s-]*super|ti|super))?\b/g)) found.push(m[1] + m[2] + tail(m[3]))
  for (const m of t.matchAll(/\brx[\s-]*vega[\s-]*(56|64)\b|\bvega[\s-]*(56|64)\b/g)) found.push('vega' + (m[1] ?? m[2]))
  for (const m of t.matchAll(/\brx[\s-]*(\d{3,4})(?:[\s-]*(xtx|xt|gre))?\b/g)) found.push('rx' + m[1] + (m[2] ?? ''))
  for (const m of t.matchAll(/\b(r[79])[\s-]*(\d{3}x?|fury)\b/g)) found.push(m[1] + m[2])
  for (const m of t.matchAll(/\b(uhd|hd)(?:\s+graphics)?[\s-]*(\d{3,4})\b/g)) found.push(m[1] + m[2])
  for (const m of t.matchAll(/\barc[\s-]*([ab]\d{3})\b/g)) found.push(m[1])
  const laptop = /laptop|mobile|max-q|notebook|\b\d{3,4}m\b/.test(t)
  return [...new Set(found)].flatMap(key => (GPUS.has(key) ? [{ key, score: GPUS.get(key)!, laptop }] : []))
}

/** "6 GB", "2048 MB" or "3 GB VRAM" as MB; the smallest named, since alternatives are allowed. */
function sizeMb(text: string): number | null {
  const all = [...text.matchAll(/(\d+(?:[.,]\d+)?)\s*(tb|gb|mb)\b/gi)].map(m => parseFloat(m[1].replace(',', '.')) * ({ tb: 1024 * 1024, gb: 1024, mb: 1 } as Record<string, number>)[m[2].toLowerCase()])
  return all.length ? Math.min(...all) : null
}
const gbText = (mb: number) => (mb >= 1024 ? `${Math.round(mb / 1024)} GB` : `${Math.round(mb)} MB`)

// ---------- processors: an estimate from family and generation, only for families known here ----------
const INTEL = [0, 45, 55, 58, 63, 65, 70, 72, 76, 80, 86, 92, 105, 112, 120]
const RYZEN: Record<number, number> = { 1: 68, 2: 72, 3: 90, 4: 90, 5: 108, 7: 128, 8: 122, 9: 140 }
const CORES: Record<number, number> = { 3: 0.72, 5: 1, 7: 1.18, 9: 1.3 }
const OLD: [RegExp, number][] = [[/core ?2 ?duo/, 20], [/core ?2 ?quad/, 32], [/pentium (4|d)\b/, 8], [/athlon (64|ii)/, 20], [/phenom/, 35], [/fx[\s-]*4\d{3}/, 40], [/fx[\s-]*6\d{3}/, 50], [/fx[\s-]*8\d{3}/, 60]]

/** A rough strength of one processor name; null for one that is not recognised. */
export function cpuScore(name: string): number | null {
  const t = name.toLowerCase().replace(/\((r|tm)\)|[®™]/g, '')
  const low = (suffix: string) => (/^(u|y|g\d)/.test(suffix) ? 0.65 : /^(h|hs|hq|p)$/.test(suffix) ? 0.88 : 1)
  let m = /\bi([3579])[\s-]+(\d{3,5})([a-z]{0,2}\d?)\b/.exec(t)
  if (m) {
    const n = m[2]
    // 3 digits is the first generation; 1035G1 and 12400 start with a two digit generation
    const gen = n.length === 3 ? 1 : n.length === 5 || n.startsWith('1') ? Number(n.slice(0, 2)) : Number(n[0])
    return INTEL[gen] ? Math.round(INTEL[gen] * CORES[Number(m[1])] * low(m[3])) : null
  }
  m = /\bcore ultra ([3579])[\s-]+\d{3}([a-z]{0,2})/.exec(t)
  if (m) return Math.round(130 * CORES[Number(m[1])] * low(m[2]))
  m = /\bryzen (?:\w+ )?([3579])[\s-]+(?:pro )?(\d)\d{3}([a-z0-9]{0,3})/.exec(t)
  if (m) return RYZEN[Number(m[2])] ? Math.round(RYZEN[Number(m[2])] * CORES[Number(m[1])] * low(m[3]) * (m[3].includes('x3d') ? 1.12 : 1)) : null
  return OLD.find(o => o[0].test(t))?.[1] ?? null
}

const CORE_WORDS: [RegExp, number][] = [[/(octa|eight|8)[\s-]*(core|kern)|achtkern/i, 8], [/(hexa|six|6)[\s-]*(core|kern)|sechskern/i, 6], [/(quad|four|4)[\s-]*(core|kern)|vierkern/i, 4], [/(dual|two|2)[\s-]*(core|kern)|zweikern/i, 2]]

const line = (field: Field, need: string, have: string, verdict: Verdict, why: string, ...args: (string | number)[]): Line => ({ field, need, have, verdict, why, args })

function os(need: string, pc: PcSpecs): Line {
  if (pc.os !== 'windows') return line('os', need, 'Linux', 'unknown', 'Windows games run through Proton here; the page cannot say how well.')
  const have = pc.windows ? `Windows ${pc.windows}${pc.x64 ? ' 64-bit' : ''}` : 'Windows'
  const versions = [...need.matchAll(/(?:windows|win)[^,;(]*/gi)].flatMap(m => [...m[0].matchAll(/\b(11|10|8\.1|8|7|vista|xp)\b/gi)].map(v => ({ xp: 5, vista: 6 } as Record<string, number>)[v[1].toLowerCase()] ?? parseFloat(v[1])))
  if (!versions.length || !pc.windows) return line('os', need, have, 'unknown', 'The page does not name a Windows version that can be compared.')
  return pc.windows >= Math.min(...versions) ? line('os', need, have, 'ok', 'Your Windows is new enough.') : line('os', need, have, 'no', 'The game asks for a newer Windows.')
}

function ram(need: string, pc: PcSpecs): Line {
  const want = sizeMb(need), have = `${Math.round(pc.ram_mb / 1024)} GB`
  if (want === null || !pc.ram_mb) return line('ram', need, have, 'unknown', 'No amount of memory can be read here.')
  // a PC reports a little less than it has (firmware and built-in graphics keep some)
  return pc.ram_mb >= want - 600 ? line('ram', need, have, 'ok', 'Enough memory.') : line('ram', need, have, 'no', 'Needs {0} of memory.', gbText(want))
}

function storage(need: string, pc: PcSpecs): Line {
  const want = sizeMb(need), have = pc.free_mb ? gbText(pc.free_mb) : '?'
  if (want === null || !pc.free_mb) return line('storage', need, have, 'unknown', 'The free space cannot be compared.')
  return pc.free_mb >= want ? line('storage', need, have, 'ok', 'Enough free space.') : line('storage', need, have, 'no', 'Needs {0} of free space. Make space first.', gbText(want))
}

function gpu(need: string, pc: PcSpecs): Line {
  const mine = pc.gpus.flatMap(g => gpusNamed(g.name).map(n => ({ ...n, name: g.name, vram: g.vram_mb }))).sort((a, b) => b.score - a.score)[0]
  const vram = Math.max(0, ...pc.gpus.map(g => g.vram_mb))
  const have = mine?.name ?? pc.gpus.map(g => g.name).join(', ')
  const wantVram = /(?:vram|video ?memory|videospeicher|grafikspeicher)/i.test(need) || /\d\s*gb/i.test(need) ? sizeMb(need) : null
  // video memory is measured, so too little of it is certain even for an unnamed card
  if (wantVram !== null && vram > 0 && vram < wantVram * 0.9) return line('gpu', need, have || '?', 'no', 'Needs {0} of video memory.', gbText(wantVram))
  if (!have) return line('gpu', need, '?', 'unknown', 'The graphics card of this PC cannot be read.')
  if (!mine) return line('gpu', need, have, 'unknown', 'Your graphics card is not in the list, so no guess is made.')
  const wanted = gpusNamed(need)
  if (!wanted.length) return line('gpu', need, have, 'unknown', 'The page names no graphics card that is in the list.')
  const min = Math.min(...wanted.map(w => w.score))
  const ratio = (mine.score * (mine.laptop ? 0.75 : 1)) / min
  if (ratio >= 1.1) return line('gpu', need, have, 'ok', 'Stronger than the card the page names.')
  if (ratio >= 0.92) return line('gpu', need, have, 'probably', 'About as strong as the card the page names.')
  if (ratio >= 0.8) return line('gpu', need, have, 'unknown', 'Close to the card the page names, too close to say.')
  return line('gpu', need, have, 'no', 'Weaker than the card the page names.')
}

function cpu(need: string, pc: PcSpecs): Line {
  const have = pc.cpu || '?'
  const mine = cpuScore(pc.cpu)
  const wanted = need.split(/\/|\||,|;|\bor\b|\boder\b/i).map(cpuScore).filter((x): x is number => x !== null)
  if (mine !== null && wanted.length) {
    const ratio = mine / Math.min(...wanted)
    if (ratio >= 1.1) return line('cpu', need, have, 'ok', 'Stronger than the processor the page names.')
    if (ratio >= 0.9) return line('cpu', need, have, 'probably', 'About as strong as the processor the page names.')
    if (ratio >= 0.75) return line('cpu', need, have, 'unknown', 'Close to the processor the page names, too close to say.')
    return line('cpu', need, have, 'no', 'Weaker than the processor the page names.')
  }
  const cores = CORE_WORDS.find(c => c[0].test(need))?.[1]
  if (cores && pc.cores) {
    if (pc.cores < cores) return line('cpu', need, have, 'no', 'Needs {0} processor cores.', cores)
    if (mine !== null && mine >= 55) return line('cpu', need, have, 'probably', 'Enough cores, and a recent processor.')
  }
  return line('cpu', need, have, 'unknown', mine === null ? 'Your processor is not in the list, so no guess is made.' : 'The page names no processor that is in the list.')
}

const CHECKS: [Field, (need: string, pc: PcSpecs) => Line][] = [['os', os], ['cpu', cpu], ['gpu', gpu], ['ram', ram], ['storage', storage]]

/** One requirements text against this PC. */
export function compare(text: string, pc: PcSpecs): Result {
  const need = parseReqs(text)
  const lines = CHECKS.flatMap(([f, check]) => (need[f] ? [check(need[f]!, pc)] : []))
  const by = (f: Field) => lines.find(l => l.field === f)
  // without a graphics card and memory line, a yes would rest on nothing
  const told = !!by('gpu') && !!by('ram')
  const open = lines.some(l => l.verdict === 'unknown' && (l.field === 'cpu' || l.field === 'gpu' || l.field === 'ram'))
  const overall: Verdict = lines.some(l => l.verdict === 'no') ? 'no' : !told || open ? 'unknown' : lines.some(l => l.verdict === 'probably') ? 'probably' : 'ok'
  return { overall, lines }
}
