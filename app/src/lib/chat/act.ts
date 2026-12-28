// The call and party buttons: the website's own functions here, or the same ones inside the call engine (Linux).
import * as c from './web/call/call.svelte'
import * as p from './web/call/party.svelte'
import { act, remote } from './remote.svelte'

export const startCall = (id: string, video: boolean) => (remote.on ? act('startCall', [id, video]) : c.startCall(id, video))
export const acceptCall = () => (remote.on ? act('acceptCall') : c.acceptCall())
export const declineCall = async () => { if (!remote.on) await c.declineCall(); else if (remote.running) await act('declineCall') }
export const hangup = async () => { if (!remote.on) await c.hangup(); else if (remote.running) await act('hangup') }
export const toggleMute = () => (remote.on ? void act('toggleMute') : c.toggleMute())
export const toggleCamera = () => (remote.on ? act('toggleCamera') : c.toggleCamera())
export const toggleShare = () => (remote.on ? act('toggleShare') : c.toggleShare())

export const createParty = (ids: string[], video: boolean) => (remote.on ? act('createParty', [ids, video]) : p.createParty(ids, video))
export const joinParty = (id: string, video: boolean) => (remote.on ? act('joinParty', [id, video]) : p.joinParty(id, video))
export const leaveParty = async () => { if (!remote.on) await p.leaveParty(); else if (remote.running) await act('leaveParty') }
// these two only ask the server, so they need no engine while none is running
export const declineParty = (id: string) => (remote.running ? act('declineParty', [id]) : p.declineParty(id))
export const loadParties = () => (remote.running ? act('loadParties') : p.loadParties())
export const inviteMore = (ids: string[]) => (remote.on ? act('inviteMore', [ids]) : p.inviteMore(ids))
export const muteParty = () => (remote.on ? void act('muteParty') : p.toggleMute())
export const partyCamera = () => (remote.on ? act('partyCamera') : p.toggleCamera())
export const partyShare = () => (remote.on ? act('partyShare') : p.toggleShare())
