// "Use this account in Obsydyn" on Linux: a Unix socket only the same user can open. The same rules as on
// Windows (lite/src-tauri/src/handoff.rs): a short ticket used once, the server and account must match, at
// most three questions in ten minutes, and nothing is confirmed without the person's yes in Lite.
import { createServer } from "node:net";
import { chmodSync, lstatSync, mkdirSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname } from "node:path";

const TICKET = 60_000, DIALOG = 60_000, ASKS = 3, WHOS = 30;
const no = (error) => ({ ok: false, error });

/** host: origin(), account() and confirm(code, account), approve(code) (the last three may be promises). */
export function gate(host, now = Date.now, random = () => randomBytes(16).toString("hex")) {
  const tickets = new Map();
  let asks = [], whos = [], asking = false;
  return async function answer(line) {
    let v;
    try { v = JSON.parse(line); } catch { return no("failed"); }
    if (v?.v !== 1) return no("failed");
    if (v.op === "who") {
      whos = whos.filter((t) => now() - t < 60_000);
      if (whos.length >= WHOS) return no("rate");
      whos.push(now());
      const server = host.origin();
      const account = server ? await host.account() : null;
      if (!account) return no("nobody");
      for (const [t, made] of tickets) if (now() - made >= TICKET) tickets.delete(t);
      if (tickets.size >= 8) tickets.delete(tickets.keys().next().value);
      const ticket = random();
      tickets.set(ticket, now());
      return { ok: true, server, ticket, account };
    }
    if (v.op !== "approve") return no("failed");
    const at = now(), made = tickets.get(v.ticket);
    if (made === undefined) return no("ticket");
    tickets.delete(v.ticket);
    if (at - made >= TICKET) return no("expired");
    if (typeof v.code !== "string" || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(v.code)) return no("failed");
    if (v.server !== host.origin()) return no("server");
    const account = await host.account();
    if (!account) return no("nobody");
    if (v.user !== account.id) return no("changed");
    if (asking) return no("busy");
    asks = asks.filter((t) => at - t < 600_000);
    if (asks.length >= ASKS) return no("rate");
    asks.push(at);
    asking = true;
    let yes = false;
    try { yes = await host.confirm(v.code, account); } finally { asking = false; }
    if (yes !== true) return no("refused");
    if (now() - at >= DIALOG) return no("expired");
    if (v.server !== host.origin() || (await host.account())?.id !== account.id) return no("changed");
    return (await host.approve(v.code)) ? { ok: true } : no("failed");
  };
}

/** Where the socket goes. A Flatpak writes to the one folder of the runtime directory the host can read. */
export function socketPath(env = process.env) {
  if (!env.XDG_RUNTIME_DIR) return "";
  return env.XDG_RUNTIME_DIR + (env.FLATPAK_ID ? `/app/${env.FLATPAK_ID}` : "/obsydyn-lite") + "/handoff.sock";
}

export function serve(path, host) {
  if (!path) return null;
  const answer = gate(host);
  let open = 0;
  const server = createServer((socket) => {
    socket.on("error", () => {});
    if (open >= 4) return socket.destroy();
    open++;
    socket.on("close", () => open--);
    socket.setTimeout(5000, () => socket.destroy());
    let line = "";
    const read = (chunk) => {
      line += chunk;
      if (line.length > 2048) return socket.destroy();
      const end = line.indexOf("\n");
      if (end < 0) return;
      socket.off("data", read);
      socket.setTimeout(0);
      answer(line.slice(0, end)).catch(() => no("failed")).then((reply) => socket.end(JSON.stringify(reply) + "\n"));
    };
    socket.setEncoding("utf8");
    socket.on("data", read);
  });
  server.on("error", () => {});
  // a Windows pipe is only used by a test run of this shell
  if (path.startsWith("\\\\")) return server.listen(path);
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    // only our own old socket is ever removed
    const old = lstatSync(path, { throwIfNoEntry: false });
    if (old?.isSocket() && old.uid === process.getuid()) rmSync(path);
  } catch { return null; }
  const mask = process.umask(0o177);
  server.listen(path, () => chmodSync(path, 0o600));
  process.umask(mask);
  return server;
}
