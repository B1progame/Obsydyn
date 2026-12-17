// The Windows components people can pick (winetricks verbs) and the checks on names that reach a command line.
// Plain data and functions, no framework: tested with `npm test`. Every verb id was checked against the
// winetricks source (`w_metadata <id>`). The same rules are enforced again in tricks.rs.

export type Part = { id: string; name: string; help: string; group: string; /** at most one of its group */ one?: boolean }

export const GROUPS = ['Most games', 'Older Visual C++', '.NET', 'Game parts', 'Videos in games', 'Windows version'] as const

export const PARTS: Part[] = [
  { id: 'vcrun2022', name: 'Visual C++ 2015 to 2022', help: 'Needed by most games of the last ten years. Fixes errors about msvcp140 or vcruntime140.', group: 'Most games' },
  { id: 'd3dcompiler_47', name: 'Direct3D shader compiler', help: 'Helps games and launchers that crash or stay black at the start.', group: 'Most games' },
  { id: 'd3dx9', name: 'DirectX 9 helper files', help: 'For older games that say d3dx9_xx.dll is missing.', group: 'Most games' },
  { id: 'd3dx11_43', name: 'DirectX 11 helper files', help: 'For games that say d3dx11_43.dll is missing.', group: 'Most games' },
  { id: 'corefonts', name: 'Windows fonts', help: 'Arial, Times and Courier. Fixes missing or broken text in launchers.', group: 'Most games' },
  { id: 'vcrun2013', name: 'Visual C++ 2013', help: 'For games from about 2013 and 2014.', group: 'Older Visual C++' },
  { id: 'vcrun2010', name: 'Visual C++ 2010', help: 'For games from about 2010 to 2012.', group: 'Older Visual C++' },
  { id: 'vcrun2008', name: 'Visual C++ 2008', help: 'For games from about 2008 and 2009.', group: 'Older Visual C++' },
  { id: 'dotnet48', name: '.NET Framework 4.8', help: 'For games, launchers and mod tools written in .NET.', group: '.NET' },
  { id: 'dotnet40', name: '.NET Framework 4.0', help: 'For older tools that ask for .NET 4. Often fails in a 64-bit Windows folder.', group: '.NET' },
  { id: 'dotnet35', name: '.NET Framework 3.5', help: 'For very old tools. Often fails in a 64-bit Windows folder, so try .NET 4.8 first.', group: '.NET' },
  { id: 'dotnetdesktop8', name: '.NET Desktop 8', help: 'For newer launchers and mod tools built on .NET 8.', group: '.NET' },
  { id: 'xna40', name: 'XNA Framework 4.0', help: 'Many indie games from 2008 to 2014 need it.', group: 'Game parts' },
  { id: 'xact', name: 'XAudio and XACT', help: 'The sound engine of older Xbox-era games. Fixes missing sound and xactengine errors.', group: 'Game parts' },
  { id: 'physx', name: 'PhysX', help: 'Nvidia physics for some older games.', group: 'Game parts' },
  { id: 'openal', name: 'OpenAL', help: 'An audio library some games forget to ship.', group: 'Game parts' },
  { id: 'quartz', name: 'Video playback', help: 'Fixes cutscenes that show nothing in older games.', group: 'Videos in games' },
  { id: 'lavfilters', name: 'Video codecs', help: 'Plays many video formats in cutscenes. Try after Video playback.', group: 'Videos in games' },
  { id: 'wmp11', name: 'Windows Media Player 11', help: 'Large. Only for games whose videos still fail after the two above.', group: 'Videos in games' },
  { id: 'win7', name: 'Report as Windows 7', help: 'For old games that refuse to start on a newer Windows.', group: 'Windows version', one: true },
  { id: 'win10', name: 'Report as Windows 10', help: 'The usual setting. Use it to undo Windows 7.', group: 'Windows version', one: true },
]

/** A verb name as winetricks allows people to type it: no option, no path, no shell. Same rule as tricks.rs. */
export const validVerb = (s: string) => /^[A-Za-z0-9][A-Za-z0-9_.]{0,39}$/.test(s)

/** Typed verbs (spaces, commas, semicolons) as a list: null when one is not allowed or there are none. */
export function verbList(text: string): string[] | null {
  const out: string[] = []
  for (const v of text.split(/[\s,;]+/).filter(Boolean)) { if (!validVerb(v)) return null; if (!out.includes(v)) out.push(v) }
  return out.length && out.length <= 16 ? out : null
}

// ---- DLL overrides: the common mod case ----
export const COMMON_DLLS: { id: string; name: string; help: string }[] = [
  { id: 'dinput8', name: 'dinput8', help: 'Mod loaders such as ASI loaders and Special K.' },
  { id: 'version', name: 'version', help: 'Many mod loaders and ReShade setups.' },
  { id: 'winmm', name: 'winmm', help: 'Older mod loaders.' },
  { id: 'dxgi', name: 'dxgi', help: 'ReShade and graphics mods.' },
]
const dllOk = (s: string) => /^[a-z0-9][a-z0-9_-]{0,31}$/.test(s)
/** Names from text, like tricks.rs: lower case, no .dll, only allowed characters. */
export function dllNames(text: string): string[] {
  const out: string[] = []
  for (const raw of text.split(/[\s,;]+/).filter(Boolean)) { const t = raw.toLowerCase().replace(/\.dll$/, ''); if (dllOk(t) && !out.includes(t)) out.push(t) }
  return out.slice(0, 16)
}

