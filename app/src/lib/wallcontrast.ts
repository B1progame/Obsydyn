// Keeps text readable over own backgrounds. Pure colour maths (WCAG contrast).
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
export const luminance = (hex: string) => { const [r, g, b] = rgb(hex).map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export const contrast = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }

/** The least darkening (0..1) so white text keeps 4.5:1 over a picture whose bright parts have this grey level (0..1). */
export function minDim(bright: number): number {
  // sRGB grey 0.46 is the brightest background white text still reads on at 4.5:1
  return bright <= 0.46 ? 0 : Math.ceil((1 - 0.46 / Math.min(1, bright)) * 100) / 100
}
export const wallDim = (chosen: number, bright: number) => Math.min(0.85, Math.max(chosen, minDim(bright)))

/** The grey level that 90% of the pixels stay under (RGBA data). */
export function brightLevel(data: Uint8ClampedArray): number {
  const hist = new Array(256).fill(0)
  let n = 0
  for (let i = 0; i + 3 < data.length; i += 4) { hist[Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])]++; n++ }
  for (let v = 0, sum = 0; v < 256; v++) { sum += hist[v]; if (sum >= n * 0.9) return v / 255 }
  return 1
}

/** An accent colour that stays visible on the dark interface: lightened towards white until it has 3:1. */
export function readableAccent(hex: string, on = '#0b0d14'): string {
  let c = rgb(hex)
  let out = hex
  for (let i = 0; i < 20 && contrast(out, on) < 3; i++) {
    c = c.map(v => v + (1 - v) * 0.12)
    out = '#' + c.map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('')
  }
  return out
}
