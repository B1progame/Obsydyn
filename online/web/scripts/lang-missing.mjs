// What the other languages still miss.   node scripts/lang-missing.mjs [--json]
// German and English are the source: lang.ts (with the files it takes in) and the sentences that live next
// to their code, written as tx("de", "en") or say2("de", "en"), plus stickers, dares, the flight game and the news.
import { build } from "esbuild";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const web = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(web, "src");
export const OTHERS = ["es", "fr", "it", "nl", "pl", "pt", "pt-BR", "tr"];

async function tables() {
  const out = await build({
    stdin: { contents: 'export { S } from "./lib/lang"; export { STICKERS } from "./lib/stickers/ids"; export { TEXT } from "./lib/flow/text"; export { WORDS } from "./lib/game/dare";', resolveDir: src, loader: "ts" },
    bundle: true, format: "esm", write: false, platform: "neutral",
    plugins: [{ name: "no-i18n", setup: (b) => {
      b.onResolve({ filter: /i18n\.svelte$/ }, () => ({ path: "i18n", namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const tx = (de, en) => en;" }));
    } }],
  });
  return import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].contents).toString("base64"));
}

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== "locales" && !e.name.startsWith("harness")) yield* files(p); }
    else if (/\.(ts|svelte)$/.test(e.name) && !/\.test\./.test(e.name)) yield p;
  }
}

/** id -> [German, English]; the id is the key, or "x:<English>" for a sentence written next to its code */
export async function source() {
  const { S, STICKERS, TEXT, WORDS } = await tables();
  const all = new Map(Object.entries(S));
  const add = (de, en) => all.set("x:" + en, [de, en]);
  for (const [de, en] of Object.values(STICKERS)) add(de, en);
  for (const [de, en] of WORDS) add(de, en);
  for (const k of Object.keys(TEXT.en)) add(TEXT.de[k], TEXT.en[k]);
  const { news } = JSON.parse(readFileSync(join(web, "..", "version.json"), "utf8"));
  news.en.forEach((en, i) => add(news.de[i], en));
  const loose = [];
  const lit = String.raw`("(?:[^"\\\n]|\\.)*")`;
  const call = new RegExp(String.raw`\b(?:tx|say2)\(\s*${lit},\s*${lit}\s*\)`, "g");
  for (const file of files(src)) {
    const text = readFileSync(file, "utf8");
    for (const [, de, en] of text.matchAll(call)) add(JSON.parse(de), JSON.parse(en));
    // a two-language choice that nobody else can follow
    for (const m of text.matchAll(/(?:lang === "de"|\bde) \? ["'`][^\n]{0,60}/g)) if (!/de-DE/.test(m[0])) loose.push(relative(web, file) + ": " + m[0]);
  }
  return { all, loose };
}

const marks = (s) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort().join("");

export async function check() {
  const { all, loose } = await source();
  const report = { loose };
  for (const lang of OTHERS) {
    const file = join(src, "lib", "locales", lang + ".json");
    const have = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
    const missing = [...all.keys()].filter((k) => !(k in have));
    const unknown = [], wrong = [];
    for (const [k, v] of Object.entries(have)) {
      // a count form of its own, like Polish "<key>.few"
      const base = all.has(k) ? k : k.replace(/\.(zero|one|two|few|many)$/, "");
      if (!all.has(base)) unknown.push(k);
      else if (typeof v !== "string" || !v.trim() ? all.get(base)[1].trim() : marks(v) !== marks(all.get(base)[1])) wrong.push(k);
    }
    report[lang] = { missing, unknown, wrong };
  }
  return report;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const report = await check();
  if (process.argv.includes("--json")) console.log(JSON.stringify(report));
  else {
    const { all } = await source();
    for (const lang of OTHERS) {
      const r = report[lang];
      console.log(`${lang}: ${r.missing.length} missing, ${r.unknown.length} unknown, ${r.wrong.length} with other placeholders`);
    }
    for (const k of new Set(OTHERS.flatMap((l) => [...report[l].missing, ...report[l].wrong]))) console.log("  " + k + "  " + JSON.stringify(all.get(k) ?? ""));
    for (const l of report.loose) console.log("only German/English: " + l);
  }
}
