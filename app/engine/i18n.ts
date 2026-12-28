// Stand-in: the engine shows nothing itself. A text goes to the app as a mark it translates (lib/chat/remote).
const mark = (key: string, p: Record<string, unknown> = {}) => '\u0001' + JSON.stringify({ key, p }) + '\u0002'
export const t = (key: string, p: Record<string, string | number> = {}) => mark(key, p)
export const errText = (code: string) => mark('err:' + code)
