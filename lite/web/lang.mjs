// Which of the ten languages the shell speaks: what was chosen on the website, else the system's.
import TEXTS from "./texts.mjs";

export const pick = (chosen, tags) => {
  const has = (l) => l === "de" || l === "en" || Object.hasOwn(TEXTS, l);
  if (chosen && has(chosen)) return chosen;
  for (const tag of tags) {
    if (/^pt[-_]br$/i.test(tag)) return "pt-BR";
    const base = String(tag).toLowerCase().split(/[-_]/)[0];
    if (has(base)) return base;
  }
  return "en";
};

/** one sentence that exists in German and English next to the code */
export const word = (lang, de, en) => (lang === "de" ? de : (TEXTS[lang]?.[en] ?? en));
