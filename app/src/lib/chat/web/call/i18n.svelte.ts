// Stand-in: the website's text keys the call code uses, in the app's translation.
import { raw, tf, tr } from '../../../lang.svelte'

export function t(key: string, p: Record<string, string | number> = {}): string {
  const name = String(p.name ?? '')
  switch (key) {
    case 'call.incoming': return tf('{0} is calling', raw(name))
    case 'call.incomingVideo': return tf('{0} is video calling', raw(name))
    case 'call.busy': return tr('They are in another call.')
    case 'call.declined': return tr('Call declined')
    case 'call.ended': return tr('Call ended')
    case 'call.failed': return tr('Could not connect')
    case 'call.lost': return tr('Connection lost')
    case 'call.noRoute': return tr('No connection possible: one of the two networks does not allow a direct connection.')
    case 'call.mediaDenied': return tr('Camera or microphone is blocked. Allow access in the system settings.')
    case 'call.mediaMissing': return tr('No microphone found.')
    case 'call.micGone': return tr('The microphone is gone.')
    case 'call.noCamera': return tr('No camera found or allowed, continuing with sound only.')
    case 'call.otherTab': return tr('You are already in a call.')
    case 'call.partyMuted': return tr('Your party microphone is muted meanwhile.')
    case 'banner.missed': return tr('Missed call')
    case 'banner.party': return tr('Invitation to a party')
    case 'nav.party': return tr('Party')
    case 'toast.party': return tf('{0} invites you to a party', raw(name))
    case 'safari.moved': return tr('The party now runs on your other device')
    default: return tr('That did not work.')
  }
}

export const errText = (code: string) => (code === 'locked' ? tr('Calls are locked right now.') : code === 'network' ? tr('No connection to the server.') : tr('That did not work.'))
