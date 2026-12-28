// The egg films: short H.264 clips on pure black, in /eggs/. Nothing of them is loaded before it is wanted.
export const FILMS = ["prism", "gem", "xmas", "newyear", "midnight", "shake", "score", "shatter", "room", "aurora", "night", "orbit", "moon", "comet", "genie"] as const;
export type Film = (typeof FILMS)[number];

export const shape = () => (innerHeight > innerWidth ? "port" : "land");
export const filmUrl = (film: Film, base = "/eggs/") => `${base}${film}-${shape()}.mp4`;
export const stillUrl = (film: Film, base = "/eggs/") => `${base}${film}-${shape()}.jpg`;
