// "What do I play next": three calm suggestions from the own library, each with a reason. Pure and local.
export type Time = 'short' | 'medium' | 'long'
export type Mood = 'any' | 'relaxed' | 'action' | 'story' | 'together'
export type Item = { id: string; genre: string; coop: boolean; secs: number; lastAt: number; status: '' | 'backlog' | 'finished' }
export type Pick = { id: string; why: string }

const MOODS: Record<Exclude<Mood, 'any' | 'together'>, RegExp> = {
  relaxed: /casual|puzzle|simulat|strategy|building|sandbox|platform|family/i,
  action: /action|shooter|fighting|racing|sport|arcade/i,
  story: /rpg|role|adventure|story|narrative|visual novel/i,
}
const QUICK = /racing|arcade|puzzle|fighting|platform|sport|casual|roguel/i
const DEEP = /rpg|role|strategy|adventure|simulat|open world/i

export function suggest(items: Item[], time: Time, mood: Mood, excluded: Set<string>, now: number, round = 0): Pick[] {
  const scored = items.filter(i => !excluded.has(i.id)).flatMap(i => {
    if (mood === 'together' && !i.coop) return []
    const fits = mood !== 'any' && mood !== 'together' && MOODS[mood].test(i.genre)
    // a mood asked for, and the genre is known and says otherwise: leave it out
    if (mood !== 'any' && mood !== 'together' && i.genre && !fits) return []
    const days = i.lastAt ? (now - i.lastAt) / 86400 : Infinity
    let score = fits ? 4 : 0
    let why = 'Something from your library'
    if (i.status === 'finished') { score -= 3; why = 'You finished it, and it is still there' }
    else if (i.status === 'backlog') { score += 4; why = 'Still in your backlog' }
    else if (!i.secs) { score += 3; why = 'You have not tried it yet' }
    else if (days <= 10) { score += 3; why = 'Pick up where you left off' }
    else if (days > 60) { score += 2; why = 'You have not played it for a while' }
    if (time === 'short') score += QUICK.test(i.genre) ? 3 : DEEP.test(i.genre) ? -2 : 0
    if (time === 'long') score += DEEP.test(i.genre) ? 3 : 0
    if (mood === 'together') why = 'Made for playing together'
    return [{ id: i.id, why, score: score + spread(i.id) }]
  }).sort((a, b) => b.score - a.score)
  if (!scored.length) return []
  // "three others" walks down the list and starts again at the top
  const from = (round * 3) % scored.length
  return [...scored.slice(from), ...scored.slice(0, from)].slice(0, 3).map(({ id, why }) => ({ id, why }))
}

/** A fixed fraction per game: equal games keep one order instead of jumping around. */
function spread(id: string) {
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 997
  return h / 1000
}
