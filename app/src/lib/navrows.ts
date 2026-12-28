// Which focusable things form one visual row. Kept apart from nav.ts so it can be tested on real rectangles.
export type Box = { left: number; right: number; top: number; bottom: number; width: number; height: number }
export type Cell = { r: Box; cx: number; cy: number }
export type Row<T> = { top: number; bot: number; its: T[] }

/** One above the other: they share a column and do not share any height. Such two are never in the same row. */
const stacked = (a: Box, b: Box) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > Math.min(a.width, b.width) / 2 && (a.top >= b.bottom - 1 || b.top >= a.bottom - 1)

export function rowsOf<T extends Cell>(list: T[]): Row<T>[] {
  const rows: Row<T>[] = []
  for (const it of [...list].sort((a, b) => a.cy - b.cy)) {
    // a tall neighbour (the "Add a profile" card is as high as a card with its options button) widens a row's
    // height, so height alone would pull the button below a card into the cards' row
    const row = rows.find(r => it.cy >= r.top - 2 && it.cy <= r.bot + 2 && !r.its.some(o => stacked(o.r, it.r)))
    if (row) { row.its.push(it); row.top = Math.min(row.top, it.r.top); row.bot = Math.max(row.bot, it.r.bottom) }
    else rows.push({ top: it.r.top, bot: it.r.bottom, its: [it] })
  }
  for (const r of rows) r.its.sort((a, b) => a.cx - b.cx)
  return rows
}
