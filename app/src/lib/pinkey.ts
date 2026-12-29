// What a key does on the PIN pad: a digit, 'back' (take the last one away), 'eat' (nothing, and nobody else hears it)
// or null (not ours). By the character first, then by the key's place: the number pad without Num Lock and layouts
// where the digits need Shift give no digit as the character.
export type PinPress = { key: string; code: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean }
export function pinKey(e: PinPress, any: boolean, typing: boolean): string | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null
  if (/^[0-9]$/.test(e.key)) return e.key
  const at = /^(?:Digit|Numpad)([0-9])$/.exec(e.code)
  if (at) return at[1]
  // with nothing typed Backspace goes back as everywhere else
  if ((e.key === 'Backspace' || e.key === 'Delete') && any) return 'back'
  // whoever types ends with Enter: that must not press the button that happens to be selected
  if (e.key === 'Enter' && typing) return 'eat'
  return null
}
