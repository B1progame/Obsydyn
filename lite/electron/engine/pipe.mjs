// The pipe to Obsydyn: one JSON object per line, both ways, with a limit. Same limit as enginex.rs.
export const MAX_LINE = 3 << 20

/** feeds chunks in, calls `line` for every complete JSON line; `broken` once if a line is over the limit */
export function reader(line, broken, max = MAX_LINE) {
  let parts = [], size = 0, dead = false
  return chunk => {
    let from = 0
    while (!dead) {
      const end = chunk.indexOf(10, from)
      const part = chunk.subarray(from, end < 0 ? chunk.length : end)
      size += part.length
      if (size > max) { dead = true; parts = []; broken(); return }
      parts.push(part)
      if (end < 0) return
      const text = Buffer.concat(parts).toString('utf8')
      parts = []; size = 0; from = end + 1
      let v
      try { v = JSON.parse(text) } catch { continue }
      if (v && typeof v === 'object') line(v)
    }
  }
}

/** the line to write, or null if it would be over the limit */
export function frame(v, max = MAX_LINE) {
  const s = JSON.stringify(v)
  return Buffer.byteLength(s) > max ? null : s + '\n'
}
