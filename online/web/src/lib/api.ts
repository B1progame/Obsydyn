export class ApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

import { net, size } from "./net";

type Local = (method: string, path: string, body?: unknown) => Promise<unknown>;
let local: Local | null = null;

/** Demo mode: every API call is answered in the browser. Once set there is no way back to the network. */
export function useLocalBackend(handler: Local) { local = handler; }

export async function api<T = any>(method: string, path: string, body?: unknown, signal?: AbortSignal, keepalive = false): Promise<T> {
  if (local) return (await local(method, path, body)) as T;
  const sent = body === undefined ? undefined : JSON.stringify(body);
  net.up += path.length + (sent ? size(sent) : 0);
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: sent,
    signal,
    keepalive,
  });
  const text = await res.text();
  net.down += size(text);
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not json */ }
  // Cloudflare answers with its own error page (429, no JSON) once the free daily requests are used up
  if (!res.ok) throw new ApiError(res.status, data?.error ?? (res.status === 429 ? "limit_reached" : "network"));
  return data as T;
}
