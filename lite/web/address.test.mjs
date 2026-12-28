import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAddress, parseLink } from "./address.mjs";

const O = "https://hub.example.org";

test("addresses and invitation links", () => {
  assert.equal(parseAddress("hub.example.org").origin, O);
  assert.equal(parseAddress("  HTTPS://Hub.Example.org/#/join/abc ").url, O + "/#/join/abc");
  assert.equal(parseAddress("hub.example.org:8443/x").origin, O + ":8443");
});

test("refuses what is not a plain https server", () => {
  const why = (t) => parseAddress(t).error;
  assert.equal(why("http://hub.example.org"), "https");
  assert.equal(why("javascript:alert(1)"), "https");
  assert.equal(why("file:///etc/passwd"), "https");
  assert.equal(why("data:text/html,x"), "https");
  assert.equal(why("https://hub.example.org@evil.example/"), "user");
  assert.equal(why("https://a:b@hub.example.org/"), "user");
  assert.equal(why("https://@evil.example/"), "user");
  assert.equal(why("https://hub.еxample.org/"), "lookalike"); // Cyrillic e
  assert.equal(why("https://xn--hub-example.org/"), "lookalike");
  assert.equal(why("https://hub%2eexample.org/"), "lookalike");
  assert.equal(why("https://hub.example.org\\@evil.example"), "invalid");
  assert.equal(why("https://hub.example org"), "invalid");
  assert.equal(why("localhost"), "invalid");
  assert.equal(why("http://localhost:8787"), "https");
  assert.equal(parseAddress("http://localhost:8787", { allowLocal: true }).origin, "http://localhost:8787");
  assert.equal(parseAddress("http://evil.example", { allowLocal: true }).error, "https");
});

test("later links: the saved server only", () => {
  assert.equal(parseLink(O + "/?fb=login&oobCode=1", O).mail, false);
  assert.equal(parseLink("https://my-proj.firebaseapp.com/__/auth/action?x=1", O).mail, true);
  for (const t of ["https://hub.example.org.evil.example/", "https://evil.example/", "https://hub.example.org:444/", "https://my-proj.firebaseapp.com/else", "https://a.b.firebaseapp.com.evil.example/__/auth/x"])
    assert.ok(parseLink(t, O).error, t);
  assert.equal(parseLink("javascript:alert(1)", O).error, "https");
});
