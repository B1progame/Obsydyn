import { S } from "./lang";

/** German and English are side by side in lang.ts; each other language is one file in ./locales,
 *  fetched only when it is chosen. A key that file does not have reads as English. */
export const LANGS = ["de", "en", "es", "fr", "it", "nl", "pl", "pt", "pt-BR", "tr"] as const;
export type Lang = (typeof LANGS)[number];
export const NAMES: Record<Lang, string> = { de: "Deutsch", en: "English", es: "Español", fr: "Français", it: "Italiano", nl: "Nederlands", pl: "Polski", pt: "Português (Portugal)", "pt-BR": "Português (Brasil)", tr: "Türkçe" };

const FILES = import.meta.glob<Record<string, string>>("./locales/*.json", { import: "default" });
const TABLES: Partial<Record<Lang, Record<string, string>>> = {};
let extra: Record<string, string> = {};

const isLang = (l: unknown): l is Lang => (LANGS as readonly unknown[]).includes(l);

/** the first of the browser's languages that there is; Brazil's Portuguese is its own */
export function fromBrowser(tags: readonly string[]): Lang {
  for (const tag of tags) {
    const low = tag.toLowerCase();
    if (low === "pt-br") return "pt-BR";
    const base = low.split("-")[0];
    if (isLang(base)) return base;
  }
  return "en";
}

function initial(): Lang {
  const saved = typeof localStorage === "undefined" ? null : localStorage.getItem("lang");
  if (isLang(saved)) return saved;
  return typeof navigator === "undefined" ? "en" : fromBrowser(navigator.languages?.length ? navigator.languages : [navigator.language ?? "en"]);
}

export const i18n = $state({ lang: initial() });

async function table(l: Lang): Promise<Record<string, string>> {
  const file = FILES[`./locales/${l}.json`];
  if (!file) return {};
  return (TABLES[l] ??= await file());
}

let wanted: Lang = i18n.lang;
/** Shows a language. The texts are there before anything is drawn in it; without a network it stays
 *  readable in English. The service worker reads the note to word its notifications the same way. */
export async function showLang(l: Lang = i18n.lang): Promise<void> {
  wanted = l;
  const next = await table(l).catch(() => ({}));
  if (wanted !== l) return; // something newer was picked meanwhile
  extra = next;
  i18n.lang = l;
  if (typeof document !== "undefined") document.documentElement.lang = l;
  if (typeof caches !== "undefined") void caches.open("obsydyn-lang").then((c) => c.put("/lang", new Response(l))).catch(() => {});
}

/** the person's own choice: remembered, and from then on it wins over the browser and the system */
export function setLang(l: Lang): Promise<void> {
  localStorage.setItem("lang", l);
  return showLang(l);
}

/** a sentence that lives next to its code as German and English; the other files know it by the English */
export function tx(de: string, en: string): string {
  return i18n.lang === "de" ? de : i18n.lang === "en" ? en : (extra["x:" + en] ?? en);
}

let rules: Intl.PluralRules;
export function t(key: string, params?: Record<string, string | number>): string {
  const lang = i18n.lang;
  // a count of one has its own wording where there is one: "<key>.1", or "<key>.d1" for one day
  const count = params && (params.n ?? params.done ?? params.games);
  const oneKey = params && (String(count) === "1" && S[key + ".1"] ? key + ".1" : String(params.days) === "1" && S[key + ".d1"] ? key + ".d1" : undefined);
  let s: string | undefined;
  if (lang !== "de" && lang !== "en") {
    if (oneKey) s = extra[oneKey];
    else {
      // some languages word a count differently again (Polish: 2, 3, 4): "<key>.few" where needed
      const n = count ?? params?.days;
      if (n !== undefined && !Number.isNaN(Number(n))) {
        if (rules?.resolvedOptions().locale !== lang) rules = new Intl.PluralRules(lang);
        s = extra[key + "." + rules.select(Number(n))];
      }
      s ??= extra[key];
    }
  }
  if (s === undefined) {
    const pair = S[oneKey ?? key];
    s = pair ? pair[lang === "de" ? 0 : 1] : key;
  }
  if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

export function errText(code: string): string {
  return S["err." + code] ? t("err." + code) : t("err.generic");
}

export function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString(i18n.lang, { hour: "2-digit", minute: "2-digit" });
}

/** time today, "yesterday", otherwise the date */
export function when(ms: number): string {
  const day = new Date(ms).toDateString();
  if (day === new Date().toDateString()) return clock(ms);
  if (day === new Date(Date.now() - 86400_000).toDateString()) return t("chat.yesterday");
  return new Date(ms).toLocaleDateString(i18n.lang, { day: "2-digit", month: "short" });
}

export function dayLabel(ms: number): string {
  const day = new Date(ms).toDateString();
  if (day === new Date().toDateString()) return t("chat.today");
  if (day === new Date(Date.now() - 86400_000).toDateString()) return t("chat.yesterday");
  return new Date(ms).toLocaleDateString(i18n.lang, { day: "numeric", month: "long" });
}
