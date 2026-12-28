// Short helpers for the media parts; their texts are in texts.ts (part of lang.ts).
import { i18n, t } from "../i18n.svelte";

export const mt = (key: string, params?: Record<string, string | number>) => t(key, params);

export function fileSize(n: number): string {
  if (n < 1024 * 1024) return Math.max(1, Math.round(n / 1024)) + " KB";
  return (n / 1024 / 1024).toLocaleString(i18n.lang, { maximumFractionDigits: n < 10 * 1024 * 1024 ? 1 : 0 }) + " MB";
}
