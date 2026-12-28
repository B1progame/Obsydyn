// Away and back: offline receiver, offline sender, a 30 MB video interrupted in the middle.
import { people, openChat, away, attach, loaded, messagesText, click, check, until, sleep, done } from "./media-lib.mjs";
const [alice, bob] = await people("alice", "bobby");
await openChat(alice, bob.id);
await away(bob);

await attach(alice, ["photo"]);
check(await until(async () => /Waiting for bobby/.test(await messagesText(alice))), "receiver away: the sender sees whom it waits for");
await openChat(bob, alice.id);
check(await until(async () => (await loaded(bob)) === 1), "it arrives when the receiver opens the app");

await away(bob);
await attach(alice, ["photo"]);
await sleep(2500);
await away(alice);
await openChat(bob, alice.id);
check(await until(async () => /Loads once alice is online/.test(await messagesText(bob))), "sender away: the receiver is told what it waits for");
await openChat(alice, bob.id);
check(await until(async () => (await loaded(bob)) === 2), "it arrives by itself once the sender is back");

await attach(alice, ["video"]);
check(await until(async () => !!(await bob.page.$(".messages .media .pill")), 60000), "a video is not loaded without a tap");
await bob.page.$eval(".messages .media .pill", (b) => b.click());
const part = () => bob.page.$$eval(".messages .media .say", (e) => e.map((x) => parseInt(x.textContent)).find((n) => n >= 0) ?? -1);
check(await until(async () => (await part()) >= 10, 30000), "loading shows how far it is");
await openChat(bob, alice.id);
await until(async () => !!(await bob.page.$(".messages .media .pill")), 30000);
const t0 = Date.now();
await bob.page.$eval(".messages .media .pill", (b) => b.click());
check(await until(async () => (await loaded(bob, ".messages .media video")) === 1, 90000), "after an interruption the 30 MB video completes (" + (Date.now() - t0) + " ms)");
await done();
