import { test } from "node:test";
import assert from "node:assert/strict";
import { sameServer, mailStep, webLink, newer, ALLOWED, gate, loadWatch, shareSource } from "./rules.mjs";

const S = "https://hub.example.org";

test("only the saved server", () => {
  assert.ok(sameServer(S + "/#/home", S));
  for (const u of ["http://hub.example.org/", "https://hub.example.org.evil.example/", "https://hub.example.org@evil.example/", "https://a@hub.example.org/", "https://hub.example.org:444/", "javascript:alert(1)", "file:///x", "data:text/html,x"])
    assert.ok(!sameServer(u, S), u);
  assert.ok(!sameServer("https://evil.example/", ""));
  assert.ok(sameServer("http://localhost:8787/x", "http://localhost:8787", true));
});

test("links, permissions, versions", () => {
  assert.ok(mailStep("https://p.firebaseapp.com/__/auth/action"));
  assert.ok(!mailStep("https://a.b.firebaseapp.com/__/auth/x"));
  assert.ok(webLink("https://x.example") && !webLink("javascript:1") && !webLink("file:///x"));
  assert.ok(!ALLOWED.has("geolocation") && !ALLOWED.has("openExternal"));
  assert.ok(newer("0.2.0-beta.28", "0.2.0-beta.27.3") && newer("0.2.0", "0.2.0-beta.99") && !newer("0.2.0-beta.27.3", "0.2.0-beta.27.3"));
});

test("a redirect inside a frame is left alone", () => {
  const g = gate(() => S);
  assert.equal(g.stops("https://video.example/embed", false), false);
  assert.equal(g.stops("https://evil.example/", true), true);
  assert.equal(g.stops(S + "/x", true), false);
});

test("the sign-in mail step is used up when its page has loaded", () => {
  const step = "https://my-proj.firebaseapp.com/__/auth/action?a=1";
  const g = gate(() => S);
  g.mail(true);
  g.loaded();
  assert.equal(g.stops(step, true), true);
  g.mail(true);
  assert.equal(g.stops(step, true), false);
  assert.equal(g.stops(step, true), true);
});

test("the error page of a failed load does not count as the server", () => {
  const l = loadWatch();
  l.started(true, false);
  assert.equal(l.failed(true, -106), true);
  assert.equal(l.finished(), false);
  // a frame or a jump inside the page changes nothing
  l.started(false, false);
  l.started(true, true);
  assert.equal(l.finished(), false);
  l.started(true, false);
  assert.equal(l.failed(false, -106), false);
  assert.equal(l.failed(true, -3), false);
  assert.equal(l.finished(), true);
});

test("on X11 the person chooses what is shared, never the first screen silently", async () => {
  const two = [{ id: "screen:0" }, { id: "screen:1" }];
  let asked = 0;
  assert.equal(await shareSource(two, false, async () => (asked++, 1)), two[1]);
  assert.equal(await shareSource([two[0]], false, async () => (asked++, null)), null);
  assert.equal(asked, 2);
  assert.equal(await shareSource([two[1]], true, async () => assert.fail("the portal has asked already")), two[1]);
  assert.equal(await shareSource([], true, async () => 0), null);
});
