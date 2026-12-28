// Picture frame: the settings, who owns which screenshot, and the watch for a quiet room.
import { app, gs, setG, pv, profile, pid, openOv, hasOv } from './state.svelte'
import { frameDue, parseOwners, type Viewer } from './framecalc'
import { idleSince } from './couch.svelte'
import { roleOf } from './roles.svelte'
import { saverBlocked, saverMinutes, saverStyle, type SaverNow } from './savercalc'
import { rows } from './dl.svelte'
import { call } from './chat/web/call/call.svelte'
import { party } from './chat/web/call/party.svelte'

export const frameMinutes = () => saverMinutes(app.ps.saver_min, app.ps.frame_min)
export const styleNow = () => saverStyle(app.ps.saver_style, app.ps.frame_min)
export const owners = () => parseOwners(gs('shot_owners', '{}'))
/** Called for every screenshot taken, also while the frame is off: switching it on later must still be private. */
export function noteShot(path: string) {
  const id = profile()?.id
  if (path && id != null) void setG('shot_owners', JSON.stringify({ ...owners(), [path]: id }))
}
export const viewerIsAdult = () => profile()?.kind.kind === 'full' && roleOf(profile()?.id) === 'adult'
export const viewer = (): Viewer => ({ id: pid(), adult: viewerIsAdult(), alone: app.profiles.length === 1, claimOld: pv('frame_old', 'false') === 'true' })

const playing = () => [...document.querySelectorAll<HTMLMediaElement>('video, audio')].some(m => !m.paused && !m.muted && !m.loop)
/** A game, a video, an open card or another window in front: the frame stays away. */
export const frameBusy = () => !app.ready || !!app.intro || !!app.launching || app.running.length > 0 || document.hidden || !document.hasFocus() || playing()

/** What the screensaver looks at before it starts, and all the time while it shows. */
export const saverNow = (): SaverNow => ({
  ready: app.ready, intro: !!app.intro, launching: !!app.launching, running: app.running.length > 0, hidden: document.hidden, focused: document.hasFocus(), media: playing(),
  call: call.phase !== 'idle', party: !!party.id, downloading: rows().some(r => r.state === 'active' || r.state === 'queued'),
  overlays: app.ov.filter(o => o !== 'rahmen'),
})

export function initFrame(): () => void {
  const t = setInterval(() => {
    if (!hasOv('rahmen') && frameDue(Date.now(), idleSince(), frameMinutes(), saverBlocked(saverNow()))) openOv('rahmen')
  }, 2000)
  return () => clearInterval(t)
}
