// Stand-in: "missed call" and "party invitation" become one quiet toast.
import { toast } from '../../../state.svelte'
let quiet = (_who: string) => false
export const quietBanners = (f: (who: string) => boolean) => { quiet = f }
export const banner = (note: { title?: string; line?: string; who?: string; [more: string]: unknown }) => {
  if (quiet(note.who ?? '')) return toast([note.title, note.line].filter(Boolean).join(' · ')) }
