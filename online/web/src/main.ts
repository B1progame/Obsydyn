import { mount } from "svelte";
import "./app.css";
import App from "./App.svelte";
import "./lib/media/media.svelte";
import { startFx } from "./lib/fx";
import { blockNetwork } from "./lib/demo/guard";
import { showLang } from "./lib/i18n.svelte";
import { takeInvite } from "./lib/invite";
import { iosApp, inLite } from "./lib/platform";

// "?demo" is the whole switch: a reload starts over, and the network is locked before the app exists.
const demo = new URLSearchParams(location.search).has("demo");
if (demo) blockNetwork();

const accent = localStorage.getItem("accent");
if (accent) document.documentElement.dataset.accent = accent;
startFx();
document.documentElement.classList.toggle("shell", iosApp());
// Obsydyn Lite has its own title bar: the page leaves out its brand row
document.documentElement.classList.toggle("lite", inLite());
// a sign-in link from a mail brings its own parameters
if (new URLSearchParams(location.search).has("fb")) location.hash = "#/email";
if (!demo) {
  // the route was read before the address changed, so it has to look again
  if (takeInvite()) dispatchEvent(new HashChangeEvent("hashchange"));
  // the same for a link pasted into a tab that is already open
  addEventListener("hashchange", () => { if (takeInvite()) location.reload(); });
}
// the texts of the chosen language are there before the first one is drawn
void showLang().finally(() => mount(App, { target: document.getElementById("app")!, props: { demo } }));
