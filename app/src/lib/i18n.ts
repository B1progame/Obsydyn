import { tr } from './lang.svelte'

const en: Record<string, string> = {
  'tab.home': 'Home', 'tab.library': 'Library', 'tab.minecraft': 'Minecraft', 'tab.modrinth': 'Modrinth',
  'tab.emulation': 'Emulation', 'tab.media': 'Media', 'tab.store': 'Store',
  'play': 'Play', 'resume': 'Resume', 'options': 'Options', 'back': 'Back', 'select': 'Select', 'close': 'Close',
  'continue': 'Continue playing', 'news': 'News and updates', 'stats': 'Achievements and stats', 'status': 'Downloads and system',
  'played': 'Played', 'lastplayed': 'Last played', 'never': 'Never played', 'hours': 'h', 'minutes': 'min',
  'search': 'Search games and settings', 'settings': 'Settings', 'scan': 'Find games', 'who': 'Who is playing?',
  'guest': 'Guest', 'addGuest': 'Add a guest', 'addProfile': 'Add a profile', 'keep': 'Keep guest', 'remove': 'Remove',
  'locked': 'Needs the owner', 'missing': 'Not found on disk', 'empty.title': 'No games yet',
  'empty.text': 'Obsydyn looks for games from Steam, Epic, Heroic, Xbox, GOG, RecompLauncher and more. Add a folder if yours are somewhere else.',
  'addFolder': 'Add a games folder', 'loadingGames': 'Looking for games',
  'cc.edit': 'Edit control center', 'cc.hide': 'Hide', 'cc.left': 'Move left', 'cc.right': 'Move right',
  'quit': 'Close game', 'force': 'Force close', 'desktop': 'Switch to desktop', 'sleep': 'Sleep', 'restart': 'Restart', 'shutdown': 'Shut down',
  'launching': 'Starting', 'cancel': 'Cancel', 'ok': 'OK', 'next': 'Next', 'skip': 'Skip', 'done': 'Done',
  'guide.welcome': 'Welcome to Obsydyn', 'guide.welcome.text': 'Your games in one calm place. This short guide sets things up and shows you around. It takes about two minutes.',
  'guide.start': 'Start the guide', 'guide.later': 'Not now',
  'set.sound': 'Sound', 'set.look': 'Appearance', 'set.controllers': 'Controllers', 'set.profiles': 'Profiles', 'set.accounts': 'Accounts',
  'set.library': 'Library', 'set.storage': 'Storage', 'set.pc': 'Network and devices', 'set.display': 'Display', 'set.startup': 'Startup', 'set.extras': 'Extras', 'set.updates': 'Updates', 'set.about': 'About',
  'offline': 'Offline',
}
export function t(key: string): string {
  const own = tr('@' + key)
  return own !== '@' + key ? own : tr(en[key] ?? key)
}

export function duration(secs: number): string {
  if (secs < 60) return `0 ${t('minutes')}`
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  return h > 0 ? `${h} ${t('hours')} ${m} ${t('minutes')}` : `${m} ${t('minutes')}`
}
