// Asks for a folder or a program with Obsydyn's own file browser (Browse.svelte), which a controller can use.
import { openOv } from './state.svelte'

export const br = $state({ folder: false, title: '', done: null as null | ((p: string | null) => void) })

export function browseFor(folder: boolean, title: string): Promise<string | null> {
  br.done?.(null)
  br.folder = folder
  br.title = title
  const answer = new Promise<string | null>(res => { br.done = res })
  openOv('browse')
  return answer
}
