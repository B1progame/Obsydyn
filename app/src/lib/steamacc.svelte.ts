// The "Switching Steam to ..." state: Rust reports each step while it closes Steam, sets the account
// and starts Steam again. `ask` is the account Steam does not remember yet.
import { api } from './api'

export const steamSw = $state({ name: '', pct: 0, step: '', ask: '' })

export function steamSwitchReset() { steamSw.name = ''; steamSw.pct = 0; steamSw.step = ''; steamSw.ask = '' }

/** Listens for the steps while a launch screen is open. Returns the stop function. */
export async function watchSteamSwitch() {
  return api.onSteamSwitch(p => { steamSw.name = p.name; steamSw.pct = p.pct; steamSw.step = p.step })
}
