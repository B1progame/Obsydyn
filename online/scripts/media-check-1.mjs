// Two friends: photo, GIF, sticker, text effect, reaction, delete with undo and delete for everyone.
import { people, openChat, say, attach, loaded, messagesText, kept, menu, click, check, until, sleep, api, done } from "./media-lib.mjs";
const [alice, bob] = await people("alice", "bobby");
await openChat(alice, bob.id);
await openChat(bob, alice.id);

await attach(alice, ["photo", "gif"], "look at this");
check(await until(async () => (await loaded(alice)) === 2), "the sender sees the album at once");
check(await until(async () => (await loaded(bob)) === 2), "photo and GIF arrive directly from device to device");
check(/look at this/.test(await messagesText(bob)), "with the caption");
check((await kept(bob)) === 2, "and are kept on the receiving device");
check(await until(async () => !/Waiting for/.test(await messagesText(alice))), "the sender's 'waiting' goes away");
const stored = await bob.page.evaluate(async (c) => (await (await fetch("/api/messages?conv=" + c)).text()).length, alice.id);
check(stored < 20000, "the server holds only the sealed note, not the files (" + stored + " bytes of answer)");

await click(alice, "button", "^Attach");
await click(alice, "[role=menuitem]", "GIF");
await sleep(500);
await click(alice, "dialog .cats button", "Everyday|Alltag");
await click(alice, "dialog .grid button", "\\bYes\\b|\\bJa\\b");
check(await until(async () => !!(await bob.page.$(".messages .sticker"))), "a sticker arrives");

await alice.page.type(".composer textarea", "wobble now");
await click(alice, "button", "^Attach");
await click(alice, "[role=menuitem]", "Text effects");
await click(alice, "dialog button.opt", "^\\s*Shake");
await click(alice, "dialog .btn.primary", "Send");
check(await until(async () => !!(await bob.page.$(".messages .fx .shake"))), "a text effect arrives");

await say(alice, "take me back");
check(await until(async () => /take me back/.test(await messagesText(bob))), "a text arrives");
await menu(bob, ".messages .bubble", "Heart");
check(await until(async () => !!(await alice.page.$(".messages .rx button"))), "a reaction reaches the writer");
await menu(bob, ".messages .bubble", "Thumbs up");
check(await until(async () => (await alice.page.$$(".messages .rx button")).length === 1), "one reaction per person: the second replaces the first");
check(!/Reaction/.test(await messagesText(alice)), "a reaction is no line of its own");

await menu(alice, ".messages .bubble", "Delete for everyone");
await click(alice, "button", "Undo");
await sleep(6000);
check(/take me back/.test(await messagesText(alice)) && /take me back/.test(await messagesText(bob)), "undo: nothing was deleted");
await menu(alice, ".messages .bubble", "Delete for everyone");
check(await until(async () => !/take me back/.test(await messagesText(bob)) && /Message deleted/.test(await messagesText(bob)), 20000), "delete for everyone: only the quiet line is left there");
check(!/take me back/.test(await messagesText(alice)), "and here");
await openChat(bob, alice.id);
check(await until(async () => /Message deleted/.test(await messagesText(bob)) && !/take me back/.test(await messagesText(bob))), "also after a reload");

await menu(alice, ".messages .media", "Delete for everyone");
check(await until(async () => (await kept(bob)) === 0, 20000), "deleting the album removes the files from the other device");
check(await until(async () => (await kept(alice)) === 0, 10000), "and from the sender's");
await done();
