// The one rule a translated text must keep, shared by the app and tools/langcheck.mjs: it says something,
// and it has exactly the same placeholders ({0}, {1}) and button marks ([a], [lb]) as the English text.
const marks = s => [...new Set(s.match(/\{\d\}|\[(?:a|b|x|y|lb|rb|menu|view|guide)\]/g) ?? [])].sort().join()

/** @param {string} key @param {unknown} value */
export function sound(key, value) {
  if (typeof value !== 'string' || !value.trim()) return false
  // "@tab.home" names a place, not an English text
  return key.startsWith('@') || marks(key) === marks(value)
}
