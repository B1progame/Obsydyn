export const CATS = [
  { id: 'look', icon: 'palette', key: 'set.look', kw: 'theme wallpaper background colour accent winter snow glass season top row text size contrast motion' },
  { id: 'sound', icon: 'volume', key: 'set.sound', kw: 'sound volume mute audio music' },
  { id: 'controllers', icon: 'pad', key: 'set.controllers', kw: 'controller gamepad remap buttons test haptics lightbar dualsense' },
  { id: 'profiles', icon: 'users', key: 'set.profiles', kw: 'profile guest pin limit time family sharing children' },
  { id: 'accounts', icon: 'key', key: 'set.accounts', kw: 'account steam epic gog login default sign in' },
  { id: 'library', icon: 'folder', key: 'set.library', kw: 'library scan folders ports recomp emulators games find' },
  { id: 'storage', icon: 'folder', key: 'set.storage', kw: 'storage disk drive space size move games free' },
  { id: 'pc', icon: 'wifi', key: 'set.pc', kw: 'wifi wi-fi bluetooth network ethernet devices apple home homekit siri' },
  { id: 'display', icon: 'monitor', key: 'set.display', kw: 'display resolution refresh rate hdr screen tv upscaling fps' },
  { id: 'startup', icon: 'power', key: 'set.startup', kw: 'startup autostart boot animation fullscreen language sleep record recorder background playtime tracking' },
  { id: 'extras', icon: 'box', key: 'set.extras', kw: 'extras tools download umu launcher proton ge-proton mangohud gamescope gamemode winetricks yt-dlp youtube trailers setup install' },
  { id: 'updates', icon: 'refresh', key: 'set.updates', kw: 'update upgrade version nightly channel' },
  { id: 'about', icon: 'gem', key: 'set.about', kw: 'about version system github' },
] as const
export type CatId = (typeof CATS)[number]['id']
