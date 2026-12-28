// Version of this page: one source file for page and server, the build date is stamped by vite (vite.config.ts).
import release from "../../../version.json";

declare const __BUILD_DATE__: string;
export const VERSION: string = release.version;
export const BUILT: string = typeof __BUILD_DATE__ === "string" ? __BUILD_DATE__ : release.date;
export const NEWS: { de: string[]; en: string[] } = release.news;

/** is `server` a later version than `page`? */
export function newer(server: string, page: string): boolean {
  const a = server.split(".").map(Number), b = page.split(".").map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

/** the kind of device and browser, for a bug report: nothing that says who */
export function browserKind(ua: string): string {
  const os = /iPhone|iPad|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "?";
  const [, name = "?", v = ""] = /(Edg|OPR|Firefox|CriOS|FxiOS|Chrome)\/(\d+)/.exec(ua) ?? (/Version\/(\d+).*Safari/.exec(ua) ? ["", "Safari", /Version\/(\d+)/.exec(ua)![1]] : []);
  return `${os}, ${name} ${v}`.trim();
}
