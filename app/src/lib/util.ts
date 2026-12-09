export function hash(s: string) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 }
export function avatarGradient(name: string) {
  const h = hash(name) % 360
  return `conic-gradient(from 210deg, hsl(${h} 80% 62%), hsl(${(h + 70) % 360} 80% 58%), hsl(${(h + 150) % 360} 75% 60%), hsl(${h} 80% 62%))`
}
export const pad2 = (n: number) => String(n).padStart(2, '0')
export function greeting(d = new Date(), lang: 'en' | 'de' = 'en') {
  const h = d.getHours()
  const k = h < 5 ? 'night' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'
  const en = { night: 'Good night', morning: 'Good morning', afternoon: 'Good afternoon', evening: 'Good evening' }
  const de = { night: 'Gute Nacht', morning: 'Guten Morgen', afternoon: 'Guten Tag', evening: 'Guten Abend' }
  return (lang === 'de' ? de : en)[k]
}
