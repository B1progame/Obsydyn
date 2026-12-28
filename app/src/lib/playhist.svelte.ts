// Opens the play history and the comparison at home (History.svelte) for a profile.
import { openOv } from './state.svelte'

export const hist = $state({ profile: null as number | null, tab: 'timeline' as 'timeline' | 'compare' })

/** `profile` null: the profile that is signed in. */
export function openHistory(profile: number | null, tab: 'timeline' | 'compare' = 'timeline') {
  hist.profile = profile; hist.tab = tab
  openOv('history')
}
