export type Source = 'steam' | 'epic' | 'gog' | 'minecraft_java' | 'minecraft_bedrock' | 'recomp' | 'emulator' | 'lutris' | 'xbox' | 'app' | 'native'
export type Scene = 'peaks' | 'forest' | 'city' | 'space' | 'ocean' | 'blocks' | 'dunes' | 'aurora' | 'snowpeaks' | 'sakura' | 'ember' | 'liquid' | 'galaxy' | 'facets' | 'maple' | 'bamboo' | 'fields' | 'glacier' | 'lighthouse' | 'canyon' | 'volcano'
export type SharePolicy = 'always_allow' | 'ask_owner' | 'block'

export interface CoreGame {
  id: string
  title: string
  source: Source
  exe: string | null
  args: string[]
  native_id: string | null
  owner: number | null
  share: SharePolicy
  installed: boolean
}

export interface Profile {
  id: number | null
  name: string
  kind: { kind: 'full' } | { kind: 'guest'; temporary: boolean }
  pin: string | null
}

/** Owned or installed through Heroic (`native_id` is `heroic:<runner>:<app>`). */
export const isHeroic = (g: { native_id: string | null }) => !!g.native_id?.startsWith('heroic:')

/** A game as the UI shows it: core data plus presentation. */
export interface Game extends CoreGame {
  /** real artwork: square cover, wide background, logo. Missing parts fall back to drawn art. */
  /** icon: the program's own icon, for games and apps without cover art */
  img?: { tile?: string; hero?: string; logo?: string; icon?: string }
  sub: string
  palette: [string, string, string, string]
  scene: Scene
  seed: number
  /** which page layout to use */
  page: 'standard' | 'minecraft' | 'recomp' | 'emulator' | 'launcher'
  /** seconds played by the active profile */
  secs: number
  lastPlayed: string
  guestFriendly: boolean | null
  coop: boolean
  news?: string
}

export interface Bootstrap {
  profiles: Profile[]
  games: CoreGame[]
  settings: Record<string, string>
  platform: 'windows' | 'linux'
}

export interface LaunchResult { ok: boolean; status: string; message: string }
export interface RunInfo { game: string; profile: number; elapsed_secs: number; force_offered: boolean; starting?: boolean; /** what a start through umu is doing */ phase?: '' | 'download' | 'unpack' | 'setup'; outside?: boolean }
export type TabId = 'home' | 'library' | 'minecraft' | 'modrinth' | 'emulation' | 'media' | 'store' | 'apps' | 'captures'
