// Stand-in for the app's state: the call code only shows quiet notes, which the app's own window draws.
import { host } from './host'
export const toast = (text: string, _ms?: number) => host.emit('toast', { text })
