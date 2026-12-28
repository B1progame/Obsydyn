// Night mode, per profile: inside Obsydyn. The PC's own volume or brightness only with its own switch (nightpc).
import { pv, setP } from './state.svelte'
import { inNight, nightId } from './nighttime'

export const clock = $state({ minute: minutes() })
function minutes() { const d = new Date(); return d.getHours() * 60 + d.getMinutes() }
if (typeof window !== 'undefined') setInterval(() => (clock.minute = minutes()), 30_000)

const span = () => [parseInt(pv('night_from', '21:00'), 10), parseInt(pv('night_to', '07:00'), 10)] as const
const tonight = () => nightId(...span(), clock.minute, new Date())
/** Night mode is on and the clock is inside its hours (whether or not it was switched off for tonight). */
export const nightHours = () => pv('night', 'false') === 'true' && inNight(...span(), clock.minute)
export const skippedTonight = () => pv('night_skip') === tonight()
export const skipTonight = (off: boolean) => setP('night_skip', off ? tonight() : '')
export const night = () => nightHours() && !skippedTonight()
/** Music and interface sounds are softer at night. */
export const nightGain = () => (night() ? 0.55 : 1)
