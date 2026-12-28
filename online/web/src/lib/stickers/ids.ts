// Our own stickers are sent as their id alone; the drawing is part of the app. `text` is what an older app shows.
const NAMES = {
  yes: ["Ja", "Yes"], no: ["Nein", "No"], soon: ["Gleich da", "On my way"], gg: ["GG", "GG"], lol: ["LOL", "LOL"], go: ["Los geht's", "Let's go"],
  wait: ["Moment", "One sec"], thanks: ["Danke", "Thanks"], gn: ["Gute Nacht", "Good night"], hi: ["Hi", "Hi"], wow: ["Wow", "Wow"], win: ["Gewonnen", "We won"],
  morning: ["Guten Morgen", "Good morning"], birthday: ["Alles Gute", "Happy birthday"], love: ["Hab dich lieb", "Love you"], sorry: ["Sorry", "Sorry"],
  pizza: ["Hunger", "Hungry"], coffee: ["Kaffee?", "Coffee?"], rage: ["Rage Quit", "Rage quit"], afk: ["AFK", "AFK"],
  sad: ["Traurig", "Sad"], angry: ["Sauer", "Angry"], tired: ["Müde", "Tired"], playing: ["Zocke gerade", "Gaming"], onemore: ["Noch eine Runde", "One more"], lag: ["Lag", "Lag"],
  back: ["Wieder da", "I'm back"], online: ["Online?", "Online?"], party: ["Party heute", "Party tonight"], luck: ["Viel Glück", "Good luck"], wp: ["Gut gespielt", "Well played"],
  congrats: ["Glückwunsch", "Congrats"], facepalm: ["Facepalm", "Facepalm"], thinking: ["Hmm", "Thinking"], fire: ["On fire", "On fire"], call: ["Ruf an", "Call me"],
} as const satisfies Record<string, readonly [de: string, en: string]>;
export type StickerId = keyof typeof NAMES;
/** the two names as plain strings, so that they can be handed on as a pair */
export const STICKERS: Readonly<Record<StickerId, readonly [de: string, en: string]>> = NAMES;
export const STICKER_IDS = Object.keys(STICKERS) as StickerId[];
export const isSticker = (v: unknown): v is StickerId => typeof v === "string" && Object.hasOwn(STICKERS, v);
