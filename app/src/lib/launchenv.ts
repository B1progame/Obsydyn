// The Environment line of a game's start settings: NAME=value, separated by semicolons. Quotes keep semicolons
// inside one value, and the lists of Wine and DXVK, which use semicolons themselves, stay in one piece without them.
const LISTS = /^(WINEDLLOVERRIDES|DXVK_CONFIG)=/

/** What the person typed, as one NAME=value per line (the form the app keeps). */
export function splitEnv(text: string): string {
  const parts: string[] = []
  let cur = '', quote = ''
  for (const c of text) {
    if (quote ? c === quote : c === '"' || c === "'") { quote = quote ? '' : c; cur += c }
    else if (!quote && (c === ';' || c === '\n')) { parts.push(cur); cur = '' }
    else cur += c
  }
  parts.push(cur)
  const out: string[] = []
  let closed = false
  for (const raw of parts) {
    const p = raw.trim()
    if (!p) continue
    const last = out[out.length - 1]
    // "dxgi=n,b" after WINEDLLOVERRIDES=... belongs to the list; a name in capitals starts a new variable
    if (last && !closed && LISTS.test(last) && !/^[A-Z_][A-Z0-9_]*=/.test(p)) { out[out.length - 1] = last + ';' + p; continue }
    const at = p.indexOf('=')
    const v = p.slice(at + 1).trim()
    const q = v[0]
    closed = at > 0 && (q === '"' || q === "'") && v.length > 1 && v.endsWith(q)
    out.push(closed ? p.slice(0, at).trim() + '=' + v.slice(1, -1) : p)
  }
  return out.join('\n')
}

/** The kept form as the line to edit: reading it again gives the same. */
export const joinEnv = (env: string) => env.split('\n').filter(Boolean).map(l => {
  const at = l.indexOf('=')
  return at > 0 && l.includes(';') ? l.slice(0, at) + '="' + l.slice(at + 1) + '"' : l
}).join('; ')
