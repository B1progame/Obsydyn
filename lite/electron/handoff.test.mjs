import { test } from "node:test";
import assert from "node:assert/strict";
import { connect } from "node:net";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gate, serve, socketPath } from "./handoff.mjs";

const S = "https://hub.example.org";
function fake() {
  const f = { time: 1_000_000, server: S, user: "mika", yes: true, think: 1000, approved: [], asked: 0, n: 0 };
  const host = {
    origin: () => f.server,
    account: async () => (f.user ? { id: f.user, name: "Mika" } : null),
    confirm: async () => { f.asked++; f.time += f.think; return f.yes; },
    approve: async (code) => (f.approved.push(code), true),
  };
  const answer = gate(host, () => f.time, () => "t" + ++f.n);
  const who = async () => (await answer('{"v":1,"op":"who"}')).ticket;
  const approve = async (ticket, server = S, user = "mika") => {
    const r = await answer(JSON.stringify({ v: 1, op: "approve", ticket, server, user, code: "BCDF-2345" }));
    return r.ok ? "ok" : r.error;
  };
  return { f, host, answer, who, approve };
}

test("asked, then approved once", async () => {
  const { f, who, approve } = fake();
  const t = await who();
  assert.equal(await approve(t), "ok");
  assert.equal(await approve(t), "ticket");
  assert.equal(await approve("invented"), "ticket");
  assert.equal(f.approved.length, 1);
});

test("refused, too late, old ticket, other server, other account, nobody", async () => {
  const { f, answer, who, approve } = fake();
  f.yes = false;
  assert.equal(await approve(await who()), "refused");
  f.yes = true; f.think = 120_000;
  assert.equal(await approve(await who()), "expired");
  f.think = 1000;
  const t = await who();
  f.time += 61_000;
  assert.equal(await approve(t), "expired");
  assert.equal(await approve(await who(), "https://evil.example"), "server");
  assert.equal(await approve(await who(), S, "someoneelse"), "changed");
  assert.equal(f.approved.length, 0);
  f.user = "";
  assert.equal((await answer('{"v":1,"op":"who"}')).error, "nobody");
  for (const junk of ["", "{}", '{"v":2,"op":"who"}', '{"v":1,"op":"token"}']) assert.equal((await answer(junk)).ok, false, junk);
});

test("only a few questions in ten minutes", async () => {
  const { f, who, approve } = fake();
  for (let i = 0; i < 3; i++) assert.equal(await approve(await who()), "ok");
  assert.equal(await approve(await who()), "rate");
  f.time += 601_000;
  assert.equal(await approve(await who()), "ok");
});

test("over the socket, which only this user may open", async () => {
  assert.equal(socketPath({ XDG_RUNTIME_DIR: "/run/user/1000" }), "/run/user/1000/obsydyn-lite/handoff.sock");
  assert.equal(socketPath({ XDG_RUNTIME_DIR: "/run/user/1000", FLATPAK_ID: "dev.obsydyn.lite" }), "/run/user/1000/app/dev.obsydyn.lite/handoff.sock");
  assert.equal(socketPath({}), "");
  const win = process.platform === "win32";
  const path = win ? `\\\\.\\pipe\\obsydyn-test-${process.pid}` : join(mkdtempSync(join(tmpdir(), "h-")), "sub", "handoff.sock");
  const server = serve(path, fake().host);
  await new Promise((r) => server.once("listening", r));
  if (!win) assert.equal(statSync(path).mode & 0o777, 0o600);
  const line = await new Promise((done, fail) => {
    let got = "";
    const c = connect(path, () => c.write('{"v":1,"op":"who"}\n'));
    c.setEncoding("utf8").on("data", (d) => (got += d)).on("end", () => done(got)).on("error", fail);
  });
  assert.equal(JSON.parse(line).account.name, "Mika");
  server.close();
});
