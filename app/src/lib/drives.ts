// Pure, tested in tools/drives.test.mjs.

/** A drive or card that was not there the last time it was looked. The first look reports nothing. */
export const appeared = (before: string[] | null, now: string[]) => before !== null && now.some(d => !before.includes(d))
