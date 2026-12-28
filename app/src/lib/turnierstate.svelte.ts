// The sofa tournament's one stored state. It lies with the PC's settings, not a profile's: the whole sofa plays it.
import { gs, setG, openOv } from './state.svelte'
import { parse, type Tourney } from './turniercalc'

export const tourney = (): Tourney | null => parse(gs('tournament', ''))
export const saveTourney = (t: Tourney | null) => setG('tournament', t ? JSON.stringify(t) : '')
export const openTournament = () => openOv('turnier')
