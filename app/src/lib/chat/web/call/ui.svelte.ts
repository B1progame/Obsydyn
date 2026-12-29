// Stand-in: toasts are the app's; the system notification of the website is not needed inside the app.
export { toast } from '../../../state.svelte'
export const announce = (_text: string, _note?: unknown) => {}
export const announceDesk = (_note: unknown) => {}
export const closeDesk = (_tag: string) => {}
