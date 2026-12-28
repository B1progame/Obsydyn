// The profile's own pictures: added from a phone over the QR code or from this PC, kept on this PC only.
import { api } from './api'
import { pid } from './state.svelte'
import type { SaverPic } from './saverpics'

export const ownList = () => api.picsList(pid())
export const ownPics = async (): Promise<SaverPic[]> => (await ownList()).map(name => ({ title: '', credit: '', load: () => api.picsImage(pid(), name) }))
