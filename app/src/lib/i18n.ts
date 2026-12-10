import { app } from './state.svelte'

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
  'set.library': 'Library', 'set.pc': 'Network and devices', 'set.display': 'Display', 'set.startup': 'Startup', 'set.updates': 'Updates', 'set.about': 'About',
  'offline': 'Offline',
}
const de: Record<string, string> = {
  'tab.home': 'Start', 'tab.library': 'Bibliothek', 'tab.minecraft': 'Minecraft', 'tab.modrinth': 'Modrinth',
  'tab.emulation': 'Emulation', 'tab.media': 'Medien', 'tab.store': 'Store',
  'play': 'Spielen', 'resume': 'Fortsetzen', 'options': 'Optionen', 'back': 'Zurück', 'select': 'Auswählen', 'close': 'Schließen',
  'continue': 'Weiterspielen', 'news': 'Neuigkeiten und Updates', 'stats': 'Erfolge und Statistik', 'status': 'Downloads und System',
  'played': 'Gespielt', 'lastplayed': 'Zuletzt gespielt', 'never': 'Noch nie gespielt', 'hours': 'Std', 'minutes': 'Min',
  'search': 'Spiele und Einstellungen suchen', 'settings': 'Einstellungen', 'scan': 'Spiele suchen', 'who': 'Wer spielt?',
  'guest': 'Gast', 'addGuest': 'Gast hinzufügen', 'addProfile': 'Profil hinzufügen', 'keep': 'Gast behalten', 'remove': 'Entfernen',
  'locked': 'Besitzer nötig', 'missing': 'Nicht auf der Festplatte gefunden', 'empty.title': 'Noch keine Spiele',
  'empty.text': 'Suche deine installierten Spiele oder probiere die Demo-Bibliothek.',
  'addFolder': 'Spieleordner hinzufügen', 'loadingGames': 'Suche nach Spielen',
  'cc.edit': 'Kontrollzentrum bearbeiten', 'cc.hide': 'Ausblenden', 'cc.left': 'Nach links', 'cc.right': 'Nach rechts',
  'quit': 'Spiel beenden', 'force': 'Erzwingen', 'desktop': 'Zum Desktop wechseln', 'sleep': 'Ruhezustand', 'restart': 'Neustart', 'shutdown': 'Herunterfahren',
  'launching': 'Starte', 'cancel': 'Abbrechen', 'ok': 'OK', 'next': 'Weiter', 'skip': 'Überspringen', 'done': 'Fertig',
  'guide.welcome': 'Willkommen bei Obsydyn', 'guide.welcome.text': 'Deine Spiele an einem ruhigen Ort. Diese kurze Einführung richtet alles ein und zeigt dir die Oberfläche. Sie dauert etwa zwei Minuten.',
  'guide.start': 'Einführung starten', 'guide.later': 'Jetzt nicht',
  'set.sound': 'Ton', 'set.look': 'Darstellung', 'set.controllers': 'Controller', 'set.profiles': 'Profile', 'set.accounts': 'Konten',
  'set.library': 'Bibliothek', 'set.pc': 'Netzwerk und Geräte', 'set.display': 'Anzeige', 'set.startup': 'Start', 'set.updates': 'Updates', 'set.about': 'Info',
  'offline': 'Offline',
}

export function t(key: string): string {
  const d = app.lang === 'de' ? de : en
  return d[key] ?? en[key] ?? key
}

export function duration(secs: number): string {
  if (secs < 60) return `0 ${t('minutes')}`
  const h = Math.floor(secs / 3600)
  const m = Math.floor((secs % 3600) / 60)
  return h > 0 ? `${h} ${t('hours')} ${m} ${t('minutes')}` : `${m} ${t('minutes')}`
}
