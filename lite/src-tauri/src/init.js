// Runs inside the server's page before its own scripts. It gets no way to the app: it only keeps track of
// the page's own microphone tracks (so the tray can mute them) and of its unread number (the app reads it,
// the page sends nothing), asks the webview for notifications and makes the page behave like a program.
(() => {
  if (window.__lite) return;
  const tracks = new Set();
  let muted = false, unread = 0;
  const live = () => [...tracks].filter((t) => t.readyState === "live" || (tracks.delete(t), false));
  const media = navigator.mediaDevices;
  if (media?.getUserMedia) {
    const ask = media.getUserMedia.bind(media);
    media.getUserMedia = async (c) => {
      const stream = await ask(c);
      for (const t of stream.getAudioTracks()) { tracks.add(t); if (muted) t.enabled = false; }
      return stream;
    };
  }
  // "Use this account in Obsydyn": who is signed in here (name and picture, nothing else), and "connect" for a
  // link code after the person said yes in the program's own question. The page's sign-in stays where it is.
  let account = null, approved = "";
  const get = (path) => fetch(path, { credentials: "same-origin" });
  async function askAccount() {
    account = null;
    try {
      const me = await (await get("/api/me")).json();
      if (!me?.user?.id || me.status !== "approved") return void (account = {});
      let picture = null;
      const p = await get("/api/avatar/" + encodeURIComponent(me.user.id)).catch(() => null);
      if (p?.ok) {
        const blob = await p.blob();
        if (blob.size <= 200000) picture = await new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result); r.onerror = () => done(null); r.readAsDataURL(blob); });
      }
      account = { id: me.user.id, username: me.user.username, name: me.user.displayName, picture };
    } catch { account = {}; }
  }
  async function approve(code) {
    approved = "";
    try {
      const r = await fetch("/api/devices/link", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ code, approve: true }) });
      approved = r.ok ? "ok" : "failed";
    } catch { approved = "failed"; }
  }
  Object.defineProperty(window, "__lite", { value: Object.freeze({
    askAccount() { void askAccount(); },
    account: () => account,
    approve(code) { void approve(code); },
    approved: () => approved,
    mute(on) { muted = !!on; for (const t of live()) t.enabled = !on; },
    live: () => live().length > 0,
    unread: () => unread,
    // the language chosen on the website, so the shell's menu speaks it too
    lang: () => localStorage.getItem("lang") ?? "",
  }) });
  // the number for the taskbar icon
  Object.defineProperty(navigator, "setAppBadge", { configurable: true, value: async (n = 1) => { unread = Math.max(0, Math.min(999, n | 0)); } });
  Object.defineProperty(navigator, "clearAppBadge", { configurable: true, value: async () => { unread = 0; } });

  // the browser's menu only where it helps: text fields, selected text, links and pictures
  const field = "input:not([type=button],[type=submit],[type=checkbox],[type=radio],[type=range]), textarea, [contenteditable]:not([contenteditable=false])";
  const at = (e, sel) => e.target instanceof Element && e.target.closest(sel);
  addEventListener("contextmenu", (e) => { if (!at(e, field + ", a[href], img, video") && !String(getSelection())) e.preventDefault(); }, true);
  // Ctrl + wheel and pinch do not zoom the program
  addEventListener("wheel", (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false, capture: true });
  // Ctrl+, settings; Esc goes back from a page inside a page, unless something on screen wants the key
  addEventListener("keydown", (e) => {
    if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key === ",") { e.preventDefault(); location.hash = "#/settings"; return; }
    if (e.key !== "Escape" || e.repeat || e.ctrlKey || e.altKey) return;
    if (at(e, field) || document.querySelector("dialog[open], [role=dialog], [aria-modal=true], [role=menu]")) return;
    const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    if (parts.length < 2 || parts[0] === "play") return;
    setTimeout(() => { if (!e.defaultPrevented) history.back(); }, 0);
  }, true);

  if (window.Notification && location.protocol !== "about:") {
    if (localStorage.getItem("notify") === null) localStorage.setItem("notify", "1");
    if (Notification.permission === "default") Notification.requestPermission().catch(() => {});
  }
})();
