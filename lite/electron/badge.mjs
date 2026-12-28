// A red dot with the number of unread messages for the taskbar (Windows), drawn here: digits of 3x5 squares.
const DIGITS = [0b111101101101111, 0b010110010010111, 0b111001111100111, 0b111001111001111, 0b101101111001001,
  0b111100111001111, 0b111100111101111, 0b111001001001001, 0b111101111101111, 0b111101111001111];
// more than 9: a plus sign
const PLUS = 0b000010111010000;

/** 32x32 pixels, four bytes each, blue first (what Electron's bitmaps want on Windows) */
export function badge(n) {
  const glyph = n > 9 ? PLUS : DIGITS[n], out = Buffer.alloc(32 * 32 * 4);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const edge = Math.min(1, Math.max(0, 16 - Math.hypot(x * 2 - 31, y * 2 - 31) / 2));
    const col = Math.floor((x - 9) / 5), row = Math.floor((y - 4) / 5);
    const ink = col >= 0 && col < 3 && row >= 0 && row < 5 && ((glyph >> (14 - (row * 3 + col))) & 1) === 1;
    const [r, g, b] = ink ? [255, 255, 255] : [214, 48, 84];
    const a = Math.round(edge * 255);
    // premultiplied
    out.set([(b * a) / 255, (g * a) / 255, (r * a) / 255, a], (y * 32 + x) * 4);
  }
  return out;
}
