/** Once a day; a clock that was set back does not stop it for ever. */
export const due = (last: string | null, now: number) => { const t = Number(last); return !last || !Number.isFinite(t) || now - t >= 86400000 || now < t }
