/** What to remember as the last look: when files were left over (a game started, the line broke), the next one comes in about half an hour. */
export const lookedAt = (now: number, left: number) => (left ? now - 5400000 : now)
/** Every two hours; a clock that was set back does not stop it for ever. */
export const due = (last: string | null, now: number) => { const t = Number(last); return !last || !Number.isFinite(t) || now - t >= 7200000 || now < t }
