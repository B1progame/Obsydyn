/** The offered language that fits the PC's: the same region first, then the language, else English. */
export function pickLanguage(system: string, offered: string[]): string {
  const [lang, region] = system.split(/[-_]/)
  const exact = region ? offered.find(o => o.toLowerCase() === `${lang}-${region}`.toLowerCase()) : undefined
  return exact ?? offered.find(o => o === lang.toLowerCase()) ?? offered.find(o => o.startsWith(lang.toLowerCase() + '-')) ?? 'en'
}
