// The drawn button symbols live in public/glyphs.js, so the pop-up window and the app draw the same ones.
// @ts-ignore plain JavaScript, shared with public/pop.html
import { glyphSvg as g } from '../../public/glyphs.js'
export const glyphSvg = (set: string, id: string, height = 36): string => g(set, id, height)
