import { tr } from './lang.svelte'

const WHY: Record<string, string> = {
  folder: 'Choose a backup folder that is there first.',
  unplugged: 'The backup drive is not plugged in.',
  full: 'There is not enough free space on the drive.',
  busy: 'A backup is already being made.',
  exists: 'A backup with this time is already there.',
  damaged: 'This backup is damaged or incomplete. Nothing was changed.',
  parent: 'That needs the PIN of a parent.',
  newpin: 'Some PINs cannot be restored. Type a new adult PIN to go on.',
}
export const EJECT = 'Before you pull the drive out, eject it safely in your system.'
export const backupWhy = (e: unknown) => tr(WHY[String(e)] ?? String(e))
