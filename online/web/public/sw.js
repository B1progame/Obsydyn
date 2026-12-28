// Shows that something happened. A push carries no content; the service worker asks the server, with the
// person's own session, what it was. Message text is end-to-end encrypted and never appears here.
// The person's name is the title (as on any messenger), the body says what happened. Without a name
// (switched off, or no network) the app's name is the title and the body is a whole sentence.
const TEXT = {
  de: {
    msg: (n, c) => (c > 1 ? c + " neue Nachrichten" : "Neue Nachricht"),
    call: (n) => (n ? "Ruft dich an" : "Jemand ruft dich an"),
    missed: () => "Verpasster Anruf",
    party: (n) => (n ? "Lädt dich in eine Party ein" : "Einladung in eine Party"),
    friend: (n) => (n ? "Möchte mit dir befreundet sein" : "Neue Freundschaftsanfrage"),
    plan: () => "Spielabend",
    test: () => "Test: Benachrichtigungen funktionieren",
    "": () => "Es gibt etwas Neues",
    answer: () => "Zum Anruf",
  },
  en: {
    msg: (n, c) => (c > 1 ? c + " new messages" : "New message"),
    call: (n) => (n ? "Is calling you" : "Someone is calling you"),
    missed: () => "Missed call",
    party: (n) => (n ? "Invites you to a party" : "Party invitation"),
    friend: (n) => (n ? "Wants to be your friend" : "New friend request"),
    plan: () => "Game night",
    test: () => "Test: notifications work",
    "": () => "Something new happened",
    answer: () => "Open call",
  },
  es: {
    msg: (n, c) => (c > 1 ? c + " mensajes nuevos" : "Mensaje nuevo"),
    call: (n) => (n ? "Te está llamando" : "Alguien te llama"),
    missed: () => "Llamada perdida",
    party: (n) => (n ? "Te invita a una fiesta" : "Invitación a una fiesta"),
    friend: (n) => (n ? "Quiere ser tu amigo" : "Nueva solicitud de amistad"),
    plan: () => "Noche de juego",
    test: () => "Prueba: las notificaciones funcionan",
    "": () => "Hay algo nuevo",
    answer: () => "Ir a la llamada",
  },
  fr: {
    msg: (n, c) => (c > 1 ? c + " nouveaux messages" : "Nouveau message"),
    call: (n) => (n ? "T'appelle" : "Quelqu'un t'appelle"),
    missed: () => "Appel manqué",
    party: (n) => (n ? "T'invite à une fête" : "Invitation à une fête"),
    friend: (n) => (n ? "Veut être ton ami" : "Nouvelle demande d'ami"),
    plan: () => "Soirée jeu",
    test: () => "Test : les notifications marchent",
    "": () => "Il y a du nouveau",
    answer: () => "Ouvrir l'appel",
  },
  it: {
    msg: (n, c) => (c > 1 ? c + " nuovi messaggi" : "Nuovo messaggio"),
    call: (n) => (n ? "Ti sta chiamando" : "Qualcuno ti chiama"),
    missed: () => "Chiamata persa",
    party: (n) => (n ? "Ti invita a una festa" : "Invito a una festa"),
    friend: (n) => (n ? "Vuole essere tuo amico" : "Nuova richiesta di amicizia"),
    plan: () => "Serata di gioco",
    test: () => "Prova: le notifiche funzionano",
    "": () => "C'è qualcosa di nuovo",
    answer: () => "Vai alla chiamata",
  },
  nl: {
    msg: (n, c) => (c > 1 ? c + " nieuwe berichten" : "Nieuw bericht"),
    call: (n) => (n ? "Belt je" : "Iemand belt je"),
    missed: () => "Gemiste oproep",
    party: (n) => (n ? "Nodigt je uit voor een feest" : "Feestuitnodiging"),
    friend: (n) => (n ? "Wil vrienden worden" : "Nieuw vriendschapsverzoek"),
    plan: () => "Spelavond",
    test: () => "Test: meldingen werken",
    "": () => "Er is iets nieuws",
    answer: () => "Naar het gesprek",
  },
  pl: {
    msg: (n, c) => (c > 1 ? c + (c % 10 >= 2 && c % 10 <= 4 && (c % 100 < 12 || c % 100 > 14) ? " nowe wiadomości" : " nowych wiadomości") : "Nowa wiadomość"),
    call: (n) => (n ? "Dzwoni do ciebie" : "Ktoś do ciebie dzwoni"),
    missed: () => "Nieodebrane połączenie",
    party: (n) => (n ? "Zaprasza cię na imprezę" : "Zaproszenie na imprezę"),
    friend: (n) => (n ? "Chce być twoim znajomym" : "Nowe zaproszenie do znajomych"),
    plan: () => "Wieczór z grami",
    test: () => "Test: powiadomienia działają",
    "": () => "Jest coś nowego",
    answer: () => "Do rozmowy",
  },
  pt: {
    msg: (n, c) => (c > 1 ? c + " mensagens novas" : "Nova mensagem"),
    call: (n) => (n ? "Está a ligar-te" : "Alguém está a ligar-te"),
    missed: () => "Chamada perdida",
    party: (n) => (n ? "Convida-te para uma festa" : "Convite para uma festa"),
    friend: (n) => (n ? "Quer ser teu amigo" : "Novo pedido de amizade"),
    plan: () => "Noite de jogo",
    test: () => "Teste: as notificações funcionam",
    "": () => "Há novidades",
    answer: () => "Ir para a chamada",
  },
  "pt-BR": {
    msg: (n, c) => (c > 1 ? c + " mensagens novas" : "Nova mensagem"),
    call: (n) => (n ? "Está ligando para você" : "Alguém está ligando para você"),
    missed: () => "Chamada perdida",
    party: (n) => (n ? "Convida você para uma festa" : "Convite para uma festa"),
    friend: (n) => (n ? "Quer ser seu amigo" : "Novo pedido de amizade"),
    plan: () => "Noite de jogo",
    test: () => "Teste: as notificações funcionam",
    "": () => "Tem novidade",
    answer: () => "Ir para a chamada",
  },
  tr: {
    msg: (n, c) => (c > 1 ? c + " yeni mesaj" : "Yeni mesaj"),
    call: (n) => (n ? "Seni arıyor" : "Biri seni arıyor"),
    missed: () => "Cevapsız arama",
    party: (n) => (n ? "Seni partiye davet ediyor" : "Parti daveti"),
    friend: (n) => (n ? "Arkadaşın olmak istiyor" : "Yeni arkadaşlık isteği"),
    plan: () => "Oyun gecesi",
    test: () => "Test: bildirimler çalışıyor",
    "": () => "Yeni bir şey var",
    answer: () => "Aramaya git",
  },
};
const PLACE = { msg: "/#/chats", call: "/#/chats", missed: "/#/chats", party: "/#/party", friend: "/#/friends", plan: "/#/chats", test: "/#/settings", "": "/#/home" };
const ID = /^[A-Za-z0-9_-]{1,80}$/;
// Apple's engine takes the subscription away from a site that receives a push and shows nothing
const ALWAYS = /AppleWebKit/.test(self.navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(self.navigator.userAgent);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// the language chosen on the page (it leaves a note in the cache), before one is chosen the browser's
async function language() {
  let chosen;
  try { chosen = await (await (await self.caches.open("obsydyn-lang")).match("/lang"))?.text(); } catch { /* no note yet */ }
  const has = (l) => Object.prototype.hasOwnProperty.call(TEXT, l);
  if (chosen && has(chosen)) return chosen;
  for (const tag of self.navigator.languages ?? [self.navigator.language || "en"]) {
    if (tag.toLowerCase() === "pt-br") return "pt-BR";
    const base = tag.toLowerCase().split("-")[0];
    if (has(base)) return base;
  }
  return "en";
}

async function ask(path) {
  // a sleeping phone may have no network yet: better a general notification than none at all
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 4000);
  try { return await (await fetch(path, { signal: stop.signal })).json(); }
  catch { return {}; }
  finally { clearTimeout(timer); }
}

self.addEventListener("push", (event) => {
  event.waitUntil((async () => {
    const info = await ask("/api/push/kind");
    const lang = await language();
    const kind = Object.prototype.hasOwnProperty.call(TEXT[lang], info.kind) ? info.kind : "";
    const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!ALWAYS && kind !== "test" && open.some((c) => c.visibilityState === "visible")) return; // the page itself already shows it
    const name = typeof info.name === "string" ? info.name.slice(0, 60) : "";
    const who = ID.test(info.who || info.conv || "") ? info.who || info.conv : "";
    const place = kind === "msg" && ID.test(info.conv || "") ? "/#/chats/" + info.conv
      : (kind === "call" || kind === "missed" || kind === "plan") && who ? "/#/chats/" + who : PLACE[kind];
    // one notification per chat and per caller: "missed call" takes the place of "is calling"
    const tag = "obsydyn-" + (kind === "missed" ? "call" : kind) + (who ? ":" + who : "");
    // the iPhone does not replace by tag (WebKit bug 258922), so the older one is closed by hand
    try { for (const n of (await self.registration.getNotifications?.()) ?? []) if (n.tag === tag) n.close(); } catch { /* not supported */ }
    // badge, actions and requireInteraction are for Chrome, Edge and Android; the iPhone leaves them out.
    // No picture of the person: those are end-to-end encrypted. "answer" only opens the app at the call
    await self.registration.showNotification(name || "Obsydyn Online", {
      body: TEXT[lang][kind](name, info.count), tag, renotify: true, icon: "/icon-192.png", badge: "/badge-96.png", data: place,
      requireInteraction: kind === "call", actions: kind === "call" ? [{ action: "answer", title: TEXT[lang].answer() }] : [],
    });
    if (info.unread > 0) await self.navigator.setAppBadge?.(info.unread)?.catch(() => {});
    else if (info.unread === 0) await self.navigator.clearAppBadge?.()?.catch(() => {});
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = event.notification.data || "/#/home";
    const [page] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!page) return self.clients.openWindow(url);
    // an open page changes its place itself: loading it again would end a running call
    page.postMessage({ type: "open", url });
    await page.focus().catch(() => {});
  })());
});

// the push service replaced the subscription: tell the server the new address
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil((async () => {
    let sub = event.newSubscription;
    if (!sub) {
      const options = event.oldSubscription?.options;
      if (!options?.applicationServerKey) return; // the page subscribes again when it is next opened
      sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: options.applicationServerKey });
    }
    await fetch("/api/push/subscribe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
  })().catch(() => {}));
});
