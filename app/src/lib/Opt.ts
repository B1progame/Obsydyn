export type Opt = { v: string; l: string }
export const opts = (...a: string[]): Opt[] => a.map(x => ({ v: x, l: x }))
export const pairs = (a: [string, string][]): Opt[] => a.map(([v, l]) => ({ v, l }))
