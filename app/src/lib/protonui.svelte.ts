// The Proton setup offer shared by Add a game and Scan: what is being added, and a Windows installer when there is one.
import { openOv } from './state.svelte'
import type { InstallerInfo } from './api'

export const offer = $state<{ title: string; exe: string; installer: InstallerInfo | null; after: (() => void) | null; without: (() => void) | null }>({ title: '', exe: '', installer: null, after: null, without: null })

export const isWindowsProgram = (p: string) => /\.(exe|msi|bat)$/i.test(p.trim())

/** Open the "Set up with Proton" panel for a program or a Windows installer. */
export function offerProton(title: string, exe: string, installer: InstallerInfo | null = null, after: (() => void) | null = null, without: (() => void) | null = null) {
  offer.title = title; offer.exe = exe; offer.installer = installer; offer.after = after; offer.without = without
  openOv('protonsetup')
}
