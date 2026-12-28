// The title bar and the two own pages (welcome, offline). The only page that may talk to the shell:
// window.shell is set by the Linux shell's preload, on Windows it is Tauri's own call.
import { parseAddress, parseLink } from "./address.mjs";
import { pick, word } from "./lang.mjs";

const NAMES = { state: "state_now", menu: "show_menu" };
const call = window.shell?.call ?? ((cmd, args) => window.__TAURI_INTERNALS__.invoke(NAMES[cmd] ?? cmd, args));
const $ = (id) => document.getElementById(id);
const TEXT = {
  en: { menu: "Menu", welcome: "Welcome", intro: "Paste your invitation link, or type the address of your Obsydyn server.", go: "Continue",
    placeholder: "Invitation link or address", google: "Google opens briefly in your normal browser, then it continues here.",
    offline: "No connection", offlineText: "Your server cannot be reached right now.", again: "It tries again by itself.", retry: "Try again", change: "Change server", linkTitle: "Open a link",
    invalid: "That is not an address.", https: "Only addresses starting with https:// work.", user: "This link hides its real address. Do not use it.",
    lookalike: "This address uses look-alike letters.", other: "This link does not belong to your server.", nothere: "No Obsydyn server answers at this address." },
  de: { menu: "Menü", welcome: "Willkommen", intro: "Füge deinen Einladungslink ein oder tippe die Adresse deines Obsydyn-Servers.", go: "Weiter",
    placeholder: "Einladungslink oder Adresse", google: "Google öffnet sich kurz in deinem normalen Browser, danach geht es hier weiter.",
    offline: "Keine Verbindung", offlineText: "Dein Server ist gerade nicht erreichbar.", again: "Es wird von selbst erneut versucht.", retry: "Erneut versuchen", change: "Server wechseln", linkTitle: "Link öffnen",
    invalid: "Das ist keine Adresse.", https: "Es gehen nur Adressen mit https://.", user: "Dieser Link versteckt seine echte Adresse. Benutze ihn nicht.",
    lookalike: "Diese Adresse benutzt Buchstaben, die nur ähnlich aussehen.", other: "Dieser Link gehört nicht zu deinem Server.", nothere: "Unter dieser Adresse antwortet kein Obsydyn-Server." },
};
let t;
/** the website's choice where one was made, else the system's language */
function speak(chosen) {
  const lang = pick(chosen, navigator.languages ?? [navigator.language]);
  t = TEXT[lang] ?? Object.fromEntries(Object.entries(TEXT.en).map(([key, en]) => [key, word(lang, TEXT.de[key], en)]));
  document.documentElement.lang = lang;
  for (const e of document.querySelectorAll("[data-t]")) e.textContent = t[e.dataset.t];
  for (const e of document.querySelectorAll("[data-p]")) e.placeholder = t[e.dataset.p];
}
speak("");

let state = { origin: "", dev: false };
let linkMode = false;
/** without a connection it tries again: after 3, 6, 12, 24 and then every 30 seconds */
let tries = 0, timer;
const again = () => { clearTimeout(timer); tries++; call("retry").catch(() => {}); };
addEventListener("online", () => { if (!$("offline").hidden) again(); });
/** the shell says what to show: "welcome", "link", "offline" or "site" (only the title bar is seen then) */
window.show = (page) => {
  linkMode = page === "link";
  $("welcome").hidden = !(page === "welcome" || linkMode);
  $("offline").hidden = page !== "offline";
  $("loading").hidden = page !== "site";
  document.body.classList.toggle("in-site", page === "site");
  clearTimeout(timer);
  if (page === "offline") timer = setTimeout(again, Math.min(30000, 3000 * 2 ** tries));
  if (page === "site") tries = 0;
  $("welcome").querySelector("h1").textContent = linkMode ? t.linkTitle : t.welcome;
  $("error").textContent = "";
  if (!$("welcome").hidden) $("address").focus();
};

$("form").onsubmit = async (event) => {
  event.preventDefault();
  const opts = { allowLocal: state.dev };
  const found = linkMode ? parseLink($("address").value, state.origin, opts) : parseAddress($("address").value, opts);
  $("error").textContent = "";
  if (found.error) return void ($("error").textContent = t[found.error]);
  try {
    if (linkMode) await call("open_link", { url: found.url, mail: found.mail });
    else await call("connect", { origin: found.origin, url: found.url });
    // a new server replaces the old one (a pasted link has no origin of its own)
    if (found.origin) state.origin = found.origin;
    $("address").value = "";
    // the start screen until the server's page is there
    window.show("site");
  } catch (e) { $("error").textContent = t[String(e)] ?? t.nothere; }
};
// ---- the menu: the shell's own, drawn here, so a controller, keys and the mouse work it ----
let menuOpen = false, from = null;
const CHECK = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.5l2.5 2.5 4.5-5.5"/></svg>';
async function openMenu() {
  if (asked) return;
  if (menuOpen) return closeMenu("");
  menuOpen = true;
  from = document.activeElement;
  const list = await call("menu").catch(() => null);
  if (!list || !menuOpen) return void (menuOpen = false);
  $("menu-list").replaceChildren(...list.map((e) => {
    if (e.id === "-") return document.createElement("hr");
    const b = Object.assign(document.createElement("button"), { type: "button", onclick: () => closeMenu(e.id) });
    b.setAttribute("role", e.check === null ? "menuitem" : "menuitemcheckbox");
    if (e.check !== null) b.setAttribute("aria-checked", String(e.check));
    b.append(Object.assign(document.createElement("span"), { textContent: e.text }));
    if (e.check) b.insertAdjacentHTML("beforeend", CHECK);
    return b;
  }));
  $("menu-list").setAttribute("aria-label", t.menu);
  $("menu-panel").hidden = false;
  $("menu-list").querySelector("button")?.focus();
}
function hideMenu() {
  menuOpen = false;
  $("menu-panel").hidden = true;
}
function closeMenu(id) {
  if (!menuOpen) return;
  hideMenu();
  from?.focus?.();
  call("menu_do", { id }).catch(() => {});
}
window.openMenu = openMenu;
$("menu").onclick = openMenu;
$("menu-panel").onclick = (e) => { if (e.target === $("menu-panel")) closeMenu(""); };
addEventListener("keydown", (e) => {
  if (e.key === "F10") { e.preventDefault(); return void openMenu(); }
  if (!menuOpen) return;
  const all = [...$("menu-list").querySelectorAll("button")], i = all.indexOf(document.activeElement);
  const go = { ArrowDown: i + 1, ArrowUp: i < 0 ? -1 : i - 1, Home: 0, End: -1, Tab: i + (e.shiftKey ? -1 : 1) }[e.key];
  if (e.key === "Escape") { e.preventDefault(); closeMenu(""); }
  else if (go !== undefined) { e.preventDefault(); all.at(go % all.length)?.focus(); }
});

for (const [id, cmd] of [["retry", "retry"], ["change", "change_server"]]) $(id).onclick = () => call(cmd);
for (const what of ["min", "max", "close"]) $(what).onclick = () => call("window_do", { what });

// no browser menu on our own pages, except to paste into the field
addEventListener("contextmenu", (e) => { if (e.target !== $("address")) e.preventDefault(); });

// ---- the shell's own question ("Obsydyn wants to use this account") ----
// Only real input answers it: the server's page is another webview, hidden meanwhile, with no way in here.
// "No" is selected, and nothing counts until a moment has passed and every controller button was let go.
let asked = null;
function answer(yes) {
  if (!asked || (yes && !asked.armed)) return;
  const id = asked.id;
  asked = null;
  $("ask").hidden = true;
  call("answer_ask", { id, yes }).catch(() => {});
}
window.ask = (q) => {
  hideMenu();
  asked = { id: q.id, armed: false, at: performance.now() };
  $("ask-title").textContent = q.title;
  $("ask-lines").replaceChildren(...q.lines.map((line) => Object.assign(document.createElement("div"), { textContent: line })));
  $("ask-no").textContent = q.no;
  $("ask-yes").textContent = q.yes;
  $("ask").hidden = false;
  $("ask-no").focus();
  // tells the shell the question stands here
  call("answer_ask", { id: q.id, yes: null }).catch(() => {});
};
window.askDone = () => { asked = null; $("ask").hidden = true; };
$("ask-no").onclick = (e) => e.isTrusted && answer(false);
$("ask-yes").onclick = (e) => e.isTrusted && answer(true);
addEventListener("keydown", (e) => {
  if (!asked) return;
  if (e.key === "Escape") { e.preventDefault(); answer(false); }
  else if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Tab") { e.preventDefault(); (document.activeElement === $("ask-no") ? $("ask-yes") : $("ask-no")).focus(); }
  else if (e.repeat) e.preventDefault();
});

// ---- controller on the shell's own pages (welcome, offline, the question) ----
const KEYS = [..."abcdefghijklmnopqrstuvwxyz1234567890.-:/_?=&#"];
function keys() {
  if ($("keys")) return;
  const box = Object.assign(document.createElement("div"), { id: "keys" });
  const key = (text, press, wide) => {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: text, className: wide ? "wide" : "", onclick: press });
    box.append(b);
  };
  for (const c of KEYS) key(c, () => { $("address").value += c; });
  key("\u232b", () => { $("address").value = $("address").value.slice(0, -1); }, true);
  key("https://", () => { $("address").value = "https://" + $("address").value.replace(/^https?:\/\//, ""); }, true);
  $("form").after(box);
}
/** what the controller can select now */
function targets() {
  const root = asked ? $("ask") : menuOpen ? $("menu-list") : document.querySelector("section:not([hidden])");
  if (!root) return [];
  const all = [...root.querySelectorAll("button, input")];
  // the title bar's menu button, last so it is never where the controller starts
  if (!asked && !menuOpen && root.id !== "loading") all.push($("menu"));
  return all.filter((e) => e.offsetParent !== null);
}
function step(dir) {
  const all = targets(), now = document.activeElement;
  if (!all.length) return;
  if (!all.includes(now)) return all[0].focus();
  const at = (e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const [x, y] = at(now);
  const side = dir === "left" || dir === "right", sign = dir === "right" || dir === "down" ? 1 : -1;
  let best, score = Infinity;
  for (const e of all) {
    const [ex, ey] = at(e), along = (side ? ex - x : ey - y) * sign, off = Math.abs(side ? ey - y : ex - x);
    if (e === now || along < 4 || (side && off > 24)) continue;
    const s = along + off * (side ? 4 : 0.5);
    if (s < score) { best = e; score = s; }
  }
  best?.focus();
  best?.scrollIntoView({ block: "nearest" });
}
function back() {
  if (asked) return answer(false);
  if (menuOpen) return closeMenu("");
  // "Open a link" from the menu: back to the server's page
  if (linkMode && !$("welcome").hidden) call("retry").then(() => window.show("site")).catch(() => {});
}
let held = {}, both = 0;
function pads(now) {
  const list = [...(navigator.getGamepads?.() ?? [])].filter(Boolean);
  const down = (i) => list.some((p) => p.buttons[i]?.pressed);
  const axis = (i, sign) => list.some((p) => (p.axes[i] ?? 0) * sign > 0.6);
  const st = { up: down(12) || axis(1, -1), down: down(13) || axis(1, 1), left: down(14) || axis(0, -1), right: down(15) || axis(0, 1), a: down(0) || down(17), b: down(1) };
  const any = Object.values(st).some(Boolean);
  if (any) document.body.classList.add("pad");
  if (asked && !asked.armed) {
    if (!any && now - asked.at > 700) asked.armed = true;
    for (const k in st) held[k] = st[k] ? (held[k] ?? Infinity) : undefined;
    return;
  }
  // Start opens the menu on the shell's own pages. Over the server's page the buttons belong to that page:
  // there only View and Start held together for a second do it.
  const start = down(9), inSite = document.body.classList.contains("in-site") && !menuOpen;
  if (inSite) {
    if (!(start && down(8))) both = 0;
    else if (!both) both = now;
    else if (both > 0 && now - both > 1000) { both = -1; openMenu(); }
    for (const k in st) held[k] = st[k] ? (held[k] ?? Infinity) : undefined;
    held.start = start ? Infinity : undefined;
    return;
  }
  if (start && held.start === undefined && !asked) openMenu();
  held.start = start ? Infinity : undefined;
  if (start) document.body.classList.add("pad");
  if (any && !$("welcome").hidden && !asked && !menuOpen) keys();
  for (const k in st) {
    if (!st[k]) { held[k] = undefined; continue; }
    const first = held[k] === undefined;
    if (!first && (k === "a" || k === "b" || now < held[k])) continue;
    held[k] = now + (first ? 420 : 130);
    if (k === "b") back();
    else if (k !== "a") step(k);
    else {
      const e = document.activeElement;
      if (!targets().includes(e)) step("down");
      else if (e.tagName === "INPUT") keys();
      // a controller press is not a "trusted" click: the question is answered here
      else if (e.id === "ask-yes") answer(true);
      else if (e.id === "ask-no") answer(false);
      else e.click();
    }
  }
}
(function frame(now) { pads(now); requestAnimationFrame(frame); })(0);

window.speak = (chosen) => { speak(chosen); if (!$("welcome").hidden) $("welcome").querySelector("h1").textContent = linkMode ? t.linkTitle : t.welcome; };
call("state").then((s) => { state = s; window.speak(s.lang); window.show(s.page); });
