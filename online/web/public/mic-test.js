// Finds out what this phone really does with an open microphone while the page is not on screen.
// Everything stays here: two connections of this page to each other, no recording, nothing is sent.
// chosen on the page, else the browser's; anything else reads as English
const wanted = localStorage.getItem("lang") || navigator.language || "en";
const lang = /^pt-br$/i.test(wanted) ? "pt-BR" : wanted.split("-")[0].toLowerCase();
const T = {
  back: ["Zurück", "Back"], title: ["Mikrofon-Test", "Microphone test"],
  lead: ["Drei Versuche, je etwa 20 Sekunden. Starten, zum Home-Bildschirm wechseln, dabei weiterreden, nach 15 Sekunden zurückkommen.", "Three tries of about 20 seconds. Start, go to the Home Screen, keep talking, come back after 15 seconds."],
  t1: ["1. Wie bisher", "1. As it is now"], d1: ["Nur das Mikrofon, wie heute in der Party.", "Only the microphone, as in a party today."],
  t2: ["2. Mit leisem Dauerton", "2. With a very quiet tone"], d2: ["Die Seite spielt dabei einen kaum hörbaren Ton.", "Meanwhile the page plays a barely audible tone."],
  t3: ["3. Mit Bild im Bild", "3. With picture in picture"], d3: ["Ein kleines Videofenster bleibt über den anderen Apps stehen.", "A small video window stays above the other apps."],
  start: ["Starten", "Start"], stop: ["Beenden", "Stop"], pip: ["Kleines Fenster öffnen", "Open the small window"], copy: ["Ergebnis kopieren", "Copy the result"],
  private: ["Es wird nichts aufgenommen und nichts gesendet.", "Nothing is recorded and nothing is sent."],
  go: ["Jetzt zum Home-Bildschirm wechseln und weiterreden.", "Now go to the Home Screen and keep talking."],
  goPip: ["Erst das kleine Fenster öffnen, dann zum Home-Bildschirm wechseln und weiterreden.", "First open the small window, then go to the Home Screen and keep talking."],
  noPip: ["Bild im Bild geht hier nicht.", "Picture in picture does not work here."], denied: ["Kein Zugriff auf das Mikrofon.", "No access to the microphone."],
  copied: ["Kopiert", "Copied"], short: ["Zu kurz weg. Bitte mindestens 10 Sekunden.", "Too short. Please stay away for at least 10 seconds."],
  blind: ["Nicht messbar: auch vorne kam kein Ton an.", "Cannot be measured: no sound even in front."],
};
// the other languages, in the order of the keys above, then "works", "does not work" and the sentence after them
const MORE = {
  "es": ["Atrás","Prueba de micrófono","Tres intentos de unos 20 segundos. Empieza, ve a la pantalla de inicio sin dejar de hablar y vuelve a los 15 segundos.","1. Como ahora","Solo el micrófono, como hoy en una fiesta.","2. Con un tono muy bajo","La página emite mientras un tono apenas audible.","3. Con imagen en imagen","Una ventanita de vídeo se queda sobre las otras apps.","Empezar","Parar","Abrir la ventanita","Copiar el resultado","No se graba ni se envía nada.","Ahora ve a la pantalla de inicio y sigue hablando.","Primero abre la ventanita, luego ve a la pantalla de inicio y sigue hablando.","Aquí no funciona la imagen en imagen.","Sin acceso al micrófono.","Copiado","Fuera muy poco tiempo. Quédate fuera al menos 10 segundos.","No se puede medir: tampoco llegó sonido en primer plano.","Funciona","No funciona","sonido durante {heard} de {away} segundos en segundo plano"],
  "fr": ["Retour","Test du micro","Trois essais d'environ 20 secondes. Démarre, va à l'écran d'accueil en continuant à parler et reviens après 15 secondes.","1. Comme maintenant","Seulement le micro, comme aujourd'hui dans une fête.","2. Avec un son très faible","La page joue pendant ce temps un son à peine audible.","3. Avec image dans l'image","Une petite fenêtre vidéo reste au-dessus des autres applis.","Démarrer","Arrêter","Ouvrir la petite fenêtre","Copier le résultat","Rien n'est enregistré ni envoyé.","Va maintenant à l'écran d'accueil et continue à parler.","Ouvre d'abord la petite fenêtre, puis va à l'écran d'accueil et continue à parler.","L'image dans l'image ne marche pas ici.","Pas d'accès au micro.","Copié","Parti trop peu de temps. Reste au moins 10 secondes ailleurs.","Impossible à mesurer : aucun son même au premier plan.","Ça marche","Ça ne marche pas","du son pendant {heard} secondes sur {away} en arrière-plan"],
  "it": ["Indietro","Test del microfono","Tre prove di circa 20 secondi. Avvia, vai alla schermata Home continuando a parlare e torna dopo 15 secondi.","1. Come adesso","Solo il microfono, come oggi in una festa.","2. Con un tono molto basso","Intanto la pagina riproduce un tono appena udibile.","3. Con picture in picture","Una finestrella video resta sopra le altre app.","Avvia","Ferma","Apri la finestrella","Copia il risultato","Non viene registrato né inviato nulla.","Ora vai alla schermata Home e continua a parlare.","Prima apri la finestrella, poi vai alla schermata Home e continua a parlare.","Qui il picture in picture non funziona.","Nessun accesso al microfono.","Copiato","Via troppo poco. Resta fuori almeno 10 secondi.","Non misurabile: nessun suono neanche in primo piano.","Funziona","Non funziona","audio per {heard} secondi su {away} in background"],
  "nl": ["Terug","Microfoontest","Drie pogingen van ongeveer 20 seconden. Start, ga naar het beginscherm, blijf praten en kom na 15 seconden terug.","1. Zoals nu","Alleen de microfoon, zoals nu in een feest.","2. Met een heel zachte toon","De pagina speelt ondertussen een nauwelijks hoorbare toon.","3. Met beeld-in-beeld","Een klein videovenster blijft boven de andere apps staan.","Starten","Stoppen","Klein venster openen","Resultaat kopiëren","Er wordt niets opgenomen en niets verstuurd.","Ga nu naar het beginscherm en blijf praten.","Open eerst het kleine venster, ga dan naar het beginscherm en blijf praten.","Beeld-in-beeld werkt hier niet.","Geen toegang tot de microfoon.","Gekopieerd","Te kort weg. Blijf minstens 10 seconden weg.","Niet te meten: ook op de voorgrond kwam er geen geluid.","Werkt","Werkt niet","geluid tijdens {heard} van {away} seconden op de achtergrond"],
  "pl": ["Wstecz","Test mikrofonu","Trzy próby po około 20 sekund. Zacznij, przejdź na ekran początkowy, mów dalej i wróć po 15 sekundach.","1. Tak jak teraz","Sam mikrofon, jak dziś na imprezie.","2. Z bardzo cichym tonem","Strona odtwarza przy tym ledwo słyszalny ton.","3. Z obrazem w obrazie","Małe okno wideo zostaje nad innymi aplikacjami.","Zacznij","Zakończ","Otwórz małe okno","Kopiuj wynik","Nic nie jest nagrywane ani wysyłane.","Przejdź teraz na ekran początkowy i mów dalej.","Najpierw otwórz małe okno, potem przejdź na ekran początkowy i mów dalej.","Obraz w obrazie tu nie działa.","Brak dostępu do mikrofonu.","Skopiowano","Za krótko. Zostań poza stroną co najmniej 10 sekund.","Nie da się zmierzyć: dźwięku nie było nawet na pierwszym planie.","Działa","Nie działa","dźwięk w tle przez {heard} z {away} sekund"],
  "pt": ["Voltar","Teste do microfone","Três tentativas de cerca de 20 segundos. Começa, vai para o ecrã principal, continua a falar e volta após 15 segundos.","1. Como está","Só o microfone, como hoje numa festa.","2. Com um som muito baixo","A página toca entretanto um som quase inaudível.","3. Com imagem na imagem","Uma janelinha de vídeo fica por cima das outras apps.","Começar","Parar","Abrir a janelinha","Copiar o resultado","Nada é gravado nem enviado.","Agora vai para o ecrã principal e continua a falar.","Primeiro abre a janelinha, depois vai para o ecrã principal e continua a falar.","A imagem na imagem não funciona aqui.","Sem acesso ao microfone.","Copiado","Fora por pouco tempo. Fica fora pelo menos 10 segundos.","Não é possível medir: nem em primeiro plano houve som.","Funciona","Não funciona","som durante {heard} de {away} segundos em segundo plano"],
  "pt-BR": ["Voltar","Teste de microfone","Três tentativas de uns 20 segundos. Comece, vá para a Tela de Início, continue falando e volte depois de 15 segundos.","1. Como está","Só o microfone, como hoje em uma festa.","2. Com um som bem baixo","Enquanto isso a página toca um som quase inaudível.","3. Com imagem na imagem","Uma janelinha de vídeo fica sobre os outros apps.","Começar","Parar","Abrir a janelinha","Copiar o resultado","Nada é gravado nem enviado.","Agora vá para a Tela de Início e continue falando.","Primeiro abra a janelinha, depois vá para a Tela de Início e continue falando.","Imagem na imagem não funciona aqui.","Sem acesso ao microfone.","Copiado","Pouco tempo fora. Fique fora pelo menos 10 segundos.","Não dá para medir: nem em primeiro plano veio som.","Funciona","Não funciona","som por {heard} de {away} segundos em segundo plano"],
  "tr": ["Geri","Mikrofon testi","Yaklaşık 20 saniyelik üç deneme. Başlat, konuşmayı sürdürerek ana ekrana geç, 15 saniye sonra geri dön.","1. Şimdiki gibi","Yalnızca mikrofon, bugün partide olduğu gibi.","2. Çok kısık bir sesle","Sayfa bu sırada zor duyulan bir ses çalar.","3. Resim içinde resimle","Küçük bir video penceresi diğer uygulamaların üstünde kalır.","Başlat","Durdur","Küçük pencereyi aç","Sonucu kopyala","Hiçbir şey kaydedilmez ve gönderilmez.","Şimdi ana ekrana geç ve konuşmaya devam et.","Önce küçük pencereyi aç, sonra ana ekrana geçip konuşmaya devam et.","Resim içinde resim burada çalışmıyor.","Mikrofona erişim yok.","Kopyalandı","Çok kısa ayrıldın. En az 10 saniye uzak kal.","Ölçülemiyor: önde de ses gelmedi.","Çalışıyor","Çalışmıyor","arka planda {away} saniyenin {heard} saniyesinde ses var"],
};
const KEYS = ["back","title","lead","t1","d1","t2","d2","t3","d3","start","stop","pip","copy","private","go","goPip","noPip","denied","copied","short","blind","works","fails","result"];
const de = lang === "de", more = MORE[lang];
const t = (k) => more?.[KEYS.indexOf(k)] ?? T[k][de ? 0 : 1], $ = (id) => document.getElementById(id);
document.documentElement.lang = more ? lang : de ? "de" : "en";
document.title = t("title");
document.querySelectorAll("[data-t]").forEach((e) => (e.textContent = t(e.dataset.t)));
const app = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const lines = [`${app ? "Home Screen" : "Browser"}; ${(/OS [\d_]+/.exec(navigator.userAgent) || ["not iOS"])[0]}; ${(/Version\/[\d.]+/.exec(navigator.userAgent) || [""])[0]}`];
let run = null;

/** a tone at the edge of hearing, as a file, so that it counts as playing sound */
function tone() {
  const rate = 8000, n = rate * 2, b = new DataView(new ArrayBuffer(44 + n * 2)), text = (at, s) => [...s].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF"); b.setUint32(4, 36 + n * 2, true); text(8, "WAVEfmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); text(36, "data"); b.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.round(60 * Math.sin((2 * Math.PI * 100 * i) / rate)), true);
  const a = new Audio(URL.createObjectURL(new Blob([b], { type: "audio/wav" })));
  a.loop = true;
  return a;
}
/** a small moving picture for the window */
function picture() {
  const c = document.createElement("canvas"), x = c.getContext("2d");
  c.width = 320; c.height = 180;
  const draw = () => {
    x.fillStyle = "#0b0d14"; x.fillRect(0, 0, 320, 180); x.fillStyle = "#8ea2ff"; x.beginPath(); x.arc(160 + 90 * Math.cos(Date.now() / 700), 90, 14, 0, 7); x.fill();
    x.fillStyle = "#f2f3f7"; x.font = "600 20px sans-serif"; x.textAlign = "center"; x.fillText("Obsydyn", 160, 40);
  };
  draw();
  return { stream: c.captureStream(15), id: setInterval(draw, 66) };
}
async function energy(pcs) {
  let sum = 0;
  for (const pc of pcs) (await pc.getStats()).forEach((s) => { if (s.kind === "audio" && (s.type === "media-source" || s.type === "inbound-rtp")) sum += s.totalAudioEnergy || 0; });
  return sum;
}

async function start(kind) {
  if (run) return;
  const me = (run = { kind, seconds: [], events: [], stops: [], hidden: 0 });
  document.querySelectorAll("[data-run]").forEach((b) => (b.disabled = true));
  try { navigator.audioSession.type = "play-and-record"; } catch { /* not here */ }
  const sound = kind > 1 ? tone() : null;
  sound?.play().catch(() => me.events.push("tone refused"));
  let mic;
  try { mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false } }); }
  catch { $("r" + kind).textContent = t("denied"); sound?.pause(); return end(); }
  if (sound) { sound.play().catch(() => {}); me.stops.push(() => sound.pause()); }
  const track = mic.getAudioTracks()[0], since = () => (me.hidden ? ((Date.now() - me.hidden) / 1000).toFixed(1) + "s" : "front");
  for (const e of ["mute", "unmute", "ended"]) track.addEventListener(e, () => me.events.push(e + " " + since()));
  const a = new RTCPeerConnection(), b = new RTCPeerConnection();
  a.onicecandidate = (e) => e.candidate && b.addIceCandidate(e.candidate).catch(() => {});
  b.onicecandidate = (e) => e.candidate && a.addIceCandidate(e.candidate).catch(() => {});
  a.addTrack(track, mic);
  await a.setLocalDescription(); await b.setRemoteDescription(a.localDescription); await b.setLocalDescription(); await a.setRemoteDescription(b.localDescription);
  me.stops.push(() => { mic.getTracks().forEach((x) => x.stop()); a.close(); b.close(); });
  if (kind === 3) {
    const p = picture(), v = $("pip");
    v.srcObject = p.stream; v.muted = true; v.hidden = false; v.play().catch(() => {});
    $("pipGo").hidden = false;
    v.addEventListener("enterpictureinpicture", () => me.events.push("window open"), { once: true });
    me.stops.push(() => { clearInterval(p.id); if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {}); try { v.webkitSetPresentationMode?.("inline"); } catch { /* closed */ } v.srcObject = null; v.hidden = true; $("pipGo").hidden = true; });
  }
  $("live").hidden = false; $("now").textContent = t("t" + kind); $("todo").textContent = t(kind === 3 ? "goPip" : "go");
  $("live").scrollIntoView({ block: "start" });
  let before = await energy([a, b]), busy = false;
  const id = setInterval(async () => {
    if (busy) return;
    busy = true;
    const now = await energy([a, b]).catch(() => before), diff = now - before;
    before = now; busy = false;
    me.seconds.push({ at: Date.now(), hidden: document.visibilityState === "hidden", sound: diff > 1e-9 });
    $("level").style.transform = `scaleX(${Math.min(1, Math.sqrt(Math.max(0, diff)) * 4)})`;
  }, 1000);
  me.stops.push(() => clearInterval(id));
}
function end() {
  run?.stops.forEach((f) => f());
  run = null;
  $("live").hidden = true;
  document.querySelectorAll("[data-run]").forEach((b) => (b.disabled = false));
}
function judge(me) {
  const away = Math.round((Date.now() - me.hidden) / 1000), out = $("r" + me.kind);
  const back = me.seconds.filter((s) => s.at > me.hidden + 1500 && s.hidden), heard = back.filter((s) => s.sound).length, front = me.seconds.filter((s) => !s.hidden && s.sound).length;
  lines.push(`#${me.kind}: away ${away}s, page awake ${back.length}s, sound ${heard}s, front ${front}s; ${me.events.join(", ") || "no events"}`);
  out.className = "result";
  if (away < 10) out.textContent = t("short");
  else if (!front) out.textContent = t("blind");
  else {
    const good = heard >= (away - 3) * 0.8;
    out.classList.add(good ? "good" : "bad");
    out.textContent = more ? `${t(good ? "works" : "fails")}: ${t("result").replace("{heard}", heard).replace("{away}", away)}` : de ? `${good ? "Geht" : "Geht nicht"}: ${heard} von ${away} Sekunden Ton im Hintergrund` : `${good ? "Works" : "Does not work"}: sound for ${heard} of ${away} seconds in the background`;
  }
}
document.addEventListener("visibilitychange", () => {
  if (!run) return;
  if (document.visibilityState === "hidden") run.hidden = Date.now();
  else if (run.hidden) { const me = run; setTimeout(() => { if (run === me) { judge(me); end(); } }, 300); }
});
document.querySelectorAll("[data-run]").forEach((b) => b.addEventListener("click", () => start(+b.dataset.run)));
$("stop").addEventListener("click", end);
$("pipGo").addEventListener("click", async () => {
  const v = $("pip");
  try { if (v.requestPictureInPicture) await v.requestPictureInPicture(); else v.webkitSetPresentationMode("picture-in-picture"); $("todo").textContent = t("go"); }
  catch (e) { run?.events.push("no window: " + (e?.name || "")); $("todo").textContent = t("noPip"); }
});
$("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(lines.join("\n")); $("copy").textContent = t("copied"); setTimeout(() => ($("copy").textContent = t("copy")), 1500); } catch { prompt("", lines.join("\n")); }
});
