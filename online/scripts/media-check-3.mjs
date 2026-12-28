// A group of three, delete for everyone in a group, blocking, and a photo during a running call.
import { people, away, openChat, attach, loaded, messagesText, kept, menu, click, say, check, until, sleep, api, done } from "./media-lib.mjs";
const [alice, bob, cara] = await people("alice", "bobby", "carla");
const group = (await api(alice, "POST", "/api/groups", { name: "Crew", members: [bob.id, cara.id] })).id;
for (const u of [alice, bob, cara]) await openChat(u, group);

await attach(alice, ["photo"], "for all");
check(await until(async () => (await loaded(bob)) === 1 && (await loaded(cara)) === 1), "a photo reaches both members, who need not know each other");
await say(alice, "ä".repeat(1999));
check(await until(async () => (await messagesText(cara)).includes("ä".repeat(1999))), "2000 umlauts go to a group");
await menu(alice, ".messages .media", "Delete for everyone");
const gone = await until(async () => (await kept(bob)) === 0 && (await kept(cara)) === 0, 25000);
if (!gone) console.log("FAILED detail: bob", await kept(bob), "cara", await kept(cara), "|", (await messagesText(bob)).slice(0, 120).replace(/\n/g, " / "));
check(gone, "delete for everyone in a group removes the file at both");
check(/Message deleted/.test(await messagesText(cara)), "and leaves the line");

// one who was away: by then the server has removed the message itself, and the file must still go
await attach(alice, ["photo"], "while you are away");
check(await until(async () => (await kept(bob)) === 1), "a second photo arrives");
await away(bob);
await menu(alice, ".messages .media", "Delete for everyone");
check(await until(async () => (await kept(cara)) === 0, 25000), "the one who is there drops it");
await openChat(bob, group);
check(await until(async () => (await kept(bob)) === 0, 25000), "the one who was away drops it on coming back");

// a call, a photo while it runs, a hidden page as under the iPhone's photo picker; the draft stays
await openChat(alice, bob.id);
await openChat(bob, alice.id);
const inCall = (u) => u.page.evaluate(() => !!document.querySelector("dialog.call") || !!document.documentElement.dataset.ring);
await alice.page.type(".composer textarea", "half a sentence");
await alice.page.$eval(".thread-head .icon-btn:not(.back)", (b) => b.click());
check(await until(async () => !!(await bob.page.$("dialog.call .ctl.go"))), "the other side rings");
await bob.page.$eval("dialog.call .ctl.go", (b) => b.click());
await sleep(5000);
// the call screen covers the chat: the page is driven underneath it, as a minimised call would allow
await attach(alice, ["photo"]);
check(await until(async () => (await loaded(bob)) === 1), "a photo goes through while the call runs");
check((await alice.page.$eval(".composer textarea", (e) => e.value)) === "half a sentence", "the draft is still there");
const hide = (u, v) => u.page.evaluate((v) => { Object.defineProperty(document, "visibilityState", { value: v, configurable: true }); Object.defineProperty(document, "hidden", { value: v === "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, v);
await hide(alice, "hidden"); await sleep(3000); await hide(alice, "visible"); await sleep(1500);
check((await inCall(alice)) && (await inCall(bob)), "the call survives the page being hidden for a moment");
check((await alice.page.$eval(".composer textarea", (e) => e.value)) === "half a sentence", "and so does the draft");

// blocking: nothing more arrives, and nothing is offered
await alice.page.$eval("dialog.call .ctl.end", (b) => b.click()).catch(() => {});
await sleep(1500);
const device = (await api(alice, "GET", "/api/friends")).friends.find((f) => f.id === bob.id).devices[0].id;
await api(bob, "POST", "/api/blocks", { userId: alice.id });
const after = await alice.page.evaluate(async (d) => (await fetch("/api/p2p", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ device: d, blob: "A".repeat(80) }) })).json(), device);
check(after.delivered === false, "after blocking the server passes on no set-up");
await done();
