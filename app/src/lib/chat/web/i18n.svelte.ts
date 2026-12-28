// Stand-in: the website's language helpers that the copies use, over the app's language files.
import { locale, tr } from '../../lang.svelte'
export const i18n = { get lang(): 'de' | 'en' { return locale().startsWith('de') ? 'de' : 'en' } }
/** a pair written in place (sticker names): German as it is, else the English text in the app's language */
export const tx = (de: string, en: string): string => (locale().startsWith('de') ? de : tr(en))
