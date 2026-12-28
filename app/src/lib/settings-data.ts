export const CATS = [
  { id: 'look', icon: 'palette', key: 'set.look', kw: 'theme wallpaper background colour accent winter snow glass season top row text size contrast motion' },
  { id: 'sound', icon: 'volume', key: 'set.sound', kw: 'sound volume mute audio music' },
  { id: 'controllers', icon: 'pad', key: 'set.controllers', kw: 'controller gamepad remap buttons test haptics lightbar dualsense' },
  { id: 'profiles', icon: 'users', key: 'set.profiles', kw: 'profile guest pin limit time family sharing children history play history played sessions', rows: ['Play history'] },
  { id: 'accounts', icon: 'key', key: 'set.accounts', kw: 'account steam epic gog login default sign in online friends chat obsydyn link', rows: ['Friends', 'Sign in with account'] },
  { id: 'library', icon: 'folder', key: 'set.library', kw: 'library scan folders ports recomp emulators games find' },
  { id: 'storage', icon: 'drive', key: 'set.storage', kw: 'storage disk drive space size move games free' },
  { id: 'pc', icon: 'wifi', key: 'set.pc', kw: 'wifi wi-fi bluetooth network ethernet devices apple home homekit siri' },
  { id: 'display', icon: 'monitor', key: 'set.display', kw: 'display resolution refresh rate hdr screen tv upscaling fps' },
  { id: 'startup', icon: 'power', key: 'set.startup', kw: 'startup autostart boot animation fullscreen language sleep record recorder background playtime tracking' },
  { id: 'extras', icon: 'box', key: 'set.extras', kw: 'extras tools download umu launcher proton ge-proton mangohud gamescope gamemode winetricks yt-dlp youtube trailers setup install' },
  { id: 'updates', icon: 'refresh', key: 'set.updates', kw: 'update upgrade version nightly channel' },
  { id: 'about', icon: 'gem', key: 'set.about', kw: 'about version system github' },
] as const
export type CatId = (typeof CATS)[number]['id']

/** The side bar's groups: a short list per heading, so nothing needs a long scroll. Every category stays reachable. */
export const SET_GROUPS = [
  { key: 'You', ids: ['look', 'profiles', 'accounts'] },
  { key: 'Games', ids: ['library', 'storage', 'extras'] },
  { key: 'Controllers and sound', ids: ['controllers', 'sound'] },
  { key: 'Home and network', ids: ['pc'] },
  { key: 'System', ids: ['display', 'startup', 'updates', 'about'] },
] as const
export const SET_ORDER: string[] = SET_GROUPS.flatMap(g => [...g.ids])
