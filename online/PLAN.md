# Obsydyn Online: Plan

Die zweite Website ("PlayStation-App für Obsydyn"). Die GitHub-Pages-Seite (`site/`) bleibt für Downloads. Dieser Ordner (`online/`) ist komplett getrennt davon.

## Was gebaut ist
- **Anmeldung** mit Passkeys (WebAuthn), Benutzername ohne E-Mail, **kein Passwort** irgendwo gespeichert. Neue Leute brauchen einen **Einladungscode** oder werden vom Besitzer freigeschaltet. Optional Google, Microsoft, GitHub, E-Mail-Link, Discord.
- **Startseite** mit Passkey-Anmeldung und **Demo** (`/?demo`): alles mit Beispieldaten im Browser, das Netz ist dabei gesperrt, Neuladen setzt zurück.
- **Leiste unten** mit Start, Freunde, Chats, Party, Familie, Profil.
- **Freunde** mit Anfrage und Annehmen, Online-Anzeige.
- **Gruppenchats** (bis 8, jede Nachricht einzeln pro Gerät jedes Mitglieds versiegelt) und **Party** (bis 5, Sprache/Video/Bildschirm, jeder mit jedem direkt).
- **Benachrichtigungen** in der Seite und als Browser-Meldung, solange die Seite offen ist.
- **Chat** (wie WhatsApp), Ende-zu-Ende verschlüsselt, mit Sicherheitsnummer zum Prüfen.
- **Anrufe** mit Sprache, Video und Bildschirm teilen, direkt von Gerät zu Gerät (WebRTC).
- **Eltern-Ansicht** mit Tabs Übersicht, Spiele, Alle Apps, Wrapped, Store, Spielzeit pro Tag/Woche/Monat. Spielzeit der Spiele und Zeit aller Apps sind getrennt, Erfolge nur für Spiele.
- **Einstellungen**: Profil, Sprache (Deutsch/Englisch), Akzentfarbe, Geräte, Admin (Einladungen, Sperren), Konto löschen.

## Architektur
```
Browser (Svelte 5, TypeScript)  ──HTTPS──►  Cloudflare Worker  ──►  D1 (SQLite)
   │  Schlüssel nur hier (IndexedDB)            │   ▲
   │                                            ▼   │
   └────── WebSocket ───────────────►  Durable Object "Hub" (pro Nutzer)
   └────── WebRTC (DTLS-SRTP) ◄──────────────────────────► anderer Browser
                                  (STUN/TURN nur zum Verbinden)
```
- **Ein Deployment** liefert Frontend (`web/dist`, "Workers Static Assets", gleiche Technik wie Pages) und API unter **derselben Adresse**. Dadurch: Cookie `SameSite=Strict`, kein CORS nötig, strenge CSP. (Abweichung von "Pages + Workers": ein Projekt statt zwei, gleiche Gratis-Stufe. Pages geht auch, dann braucht es CORS und `SameSite=None`; das ist bewusst nicht gebaut.)
- **D1** speichert Konten, öffentliche Schlüssel, Freundschaften, verschlüsselte Blöcke. **Durable Object** pro Nutzer hält dessen WebSockets (schlafend, kostet im Leerlauf nichts), verteilt Pushes und Online-Status.
- **Anrufe**: Signalisierung läuft über den Server, aber jede Nachricht ist an den Schlüssel des Gegenübers versiegelt. Der Server kann den DTLS-Fingerabdruck also nicht austauschen (kein heimlicher Mithörer). Medien gehen direkt (P2P). Cloudflare TURN ist optional als Rückfall (Umgebungsvariablen `TURN_KEY_ID`, `TURN_API_TOKEN`), Medien bleiben auch dort verschlüsselt.

## Ende-zu-Ende-Verschlüsselung
- Jedes Gerät (Browser) erzeugt beim ersten Start ein **X25519-Schlüsselpaar**. Der private Teil wird mit einem **nicht exportierbaren** AES-GCM-Schlüssel (WebCrypto) verschlüsselt in IndexedDB abgelegt und verlässt das Gerät nie. Der Server kennt nur den öffentlichen Teil.
- Eine Nachricht wird **pro Empfängergerät** (inkl. eigener Geräte) versiegelt: `HKDF(DH(ephemer, Empfänger) ‖ DH(Absender, Empfänger))` → **XChaCha20-Poly1305**, zufällige 24-Byte-Nonce, Länge auf 64 Byte aufgefüllt. Details in `web/src/lib/crypto.ts`.
- Die Absender-DH beweist, wer geschrieben hat. Die ephemere DH schützt alte Nachrichten, falls nur der Absenderschlüssel später gestohlen wird.
- **Ehrlich**: Es gibt kein Double Ratchet. Wird der private Schlüssel eines *Empfängergeräts* gestohlen, sind dessen gespeicherte Nachrichten lesbar. Gegenmittel: Nachrichten werden nach `RETENTION_DAYS` (30) auf dem Server gelöscht, Geräte lassen sich entfernen. Ein Ratchet (MLS/Signal) ist ein möglicher späterer Ausbau.
- **Sicherheitsnummer** (60 Ziffern, auf beiden Seiten gleich) bestätigt, dass kein Schlüssel untergeschoben wurde. Der Server könnte sonst bei der Freundschaft einen falschen Schlüssel ausliefern. Wer das ausschließen will, vergleicht die Zahl einmal persönlich.
- **Neues Gerät** = neuer Schlüssel. Alte Nachrichten sind darauf nicht lesbar (bewusst, wie bei Signal ohne Backup). Maximal 5 Geräte.
- **Eltern-Berichte**: Die Konsole verschlüsselt jeden Bericht an alle Geräte der Eltern (gleiches Format, siehe `APP-CONTRACT.md`). Verknüpfung per einmaligem Code aus der Obsydyn-App, dazu eine 6-stellige Prüfzahl auf beiden Seiten.
- Bildschirm teilen nur nach Klick, mit deutlichem Hinweis für alle Beteiligten. Der Browser lässt den Nutzer Fenster oder Bildschirm wählen; die Einschränkung "nur Obsydyn" setzt später die Obsydyn-App selbst (sie teilt nur ihr Fenster). Die Seite bevorzugt ein einzelnes Fenster, erzwingen kann sie das im Browser nicht.
- **Gruppen und Partys ehrlich**: Die Mitgliederliste und deren Schlüssel kommen vom Server. Ein bösartiger Server könnte ein Mitglied dazuschreiben; die Liste ist deshalb in der Gruppe sichtbar. Mitglieder müssen mit dem Ersteller befreundet sein, nicht untereinander.
- **Anruf-Signale** warten bis zu 40 Sekunden im Hub, wenn die Gegenseite noch nicht verbunden ist, und Einladung, Annahme und Angebot werden wiederholt.

## Bedrohungsmodell
| Angreifer | Was er sieht / kann | Schutz |
|---|---|---|
| Netzwerk | nichts Lesbares | TLS, DTLS-SRTP, versiegelte Blöcke |
| Cloudflare / Betreiber / gestohlene Datenbank | Benutzernamen, Anzeigenamen, wer mit wem befreundet ist, Zeitpunkte und Größen (auf 64 B gerundet) von Nachrichten, öffentliche Schlüssel | Inhalte nur als Chiffretext, keine Passwörter, Einladungscodes nur als Hash |
| Aktiver bösartiger Server | könnte beim Freunde-Hinzufügen falsche Schlüssel ausliefern | Sicherheitsnummer vergleichen; Anrufe: Signalisierung ist versiegelt |
| Fremder mit Konto | Anfragen stellen, Nutzernamen erraten | Rate-Limits, Einladungspflicht, Freundeslimit 40, nur Freunde dürfen schreiben/anrufen |
| Web-Angriffe (XSS, CSRF) | | Strenge CSP (`script-src 'self'`), kein `innerHTML`, Svelte escaped, Cookie `HttpOnly; SameSite=Strict`, Origin-Prüfung bei jeder ändernden Anfrage, kein CORS-Header |
| Gestohlenes Gerät/Browserprofil | Schlüssel liegen dort | Passkey/Geräte-Sperre; Gerät in Einstellungen entfernen löscht dessen Nachrichten und Sitzungen |
| Verlorener Passkey | kein Zugang | Passkeys synchronisieren meist (iCloud, Google, Windows). Sonst legt der Admin ein neues Konto per Einladung an. Ein Wiederherstellungscode rettet die Nachrichten-Schlüssel, nicht den Passkey selbst. |
Nicht geschützt: Metadaten (wer, wann) gegenüber dem Betreiber. Ein kompromittiertes Gerät. Ein Betreiber, der das Frontend selbst manipuliert (wie bei jeder Web-App; Abhilfe wäre die Desktop-App).

## Kostenlose Grenzen (Cloudflare Free, Stand Dez. 2026, bitte vor dem Livegang nochmal auf developers.cloudflare.com prüfen)
- **Workers**: 100 000 Anfragen/Tag, 10 ms CPU pro Anfrage. Darüber werden Anfragen abgelehnt (keine Rechnung).
- **D1**: 5 Mio. gelesene und 100 000 geschriebene Zeilen pro Tag, 500 MB pro Datenbank, 5 GB gesamt.
- **Durable Objects** (nur SQLite-Variante gratis): 100 000 Anfragen/Tag, 13 000 GB-s Laufzeit/Tag. WebSocket-Nachrichten zählen 20:1.
- **Static Assets**: gratis und unbegrenzt.
- **TURN** (Cloudflare Realtime): ein großes Freikontingent pro Monat (zuletzt 1 000 GB); optional.
- Überschlag: ein Chat-Nachrichtensenden = ~3 Anfragen + 2–6 Schreibzeilen (eine Kopie pro Gerät). Ein paar Dutzend Freunde, die viel schreiben, passen locker; viele hundert aktive Nutzer nicht. Für die Beta (Einladung) reicht es. Die Schreibgrenze von D1 ist der erste Engpass.

## Veröffentlichen: was DU tun musst (Schritt für Schritt)
Ein Cloudflare-Konto hast du schon. Anmelden und hochladen machst nur du.

1. Anmelden: im Ordner `online/worker` `npx wrangler login` (der Browser öffnet sich, du bestätigst).
2. Probelauf, ändert nichts: in `online` `node scripts/setup.mjs --dry-run`.
3. Einrichten: `node scripts/setup.mjs`. Fragt nach Servername, Besitzer-E-Mail und Domain, fragt vor dem Hochladen noch einmal nach, legt Datenbank und Geheimnisse an und veröffentlicht. Deine Werte stehen danach in `worker/wrangler.prod.toml` (nicht im Repository).
4. Später aktualisieren: `node scripts/setup.mjs --update`.
5. Anmeldung mit Google oder E-Mail-Link: `FIREBASE-ANLEITUNG.md`. Passkeys hängen an der Adresse: die später nicht mehr ändern.
6. Optional, für Anrufe hinter strengen Routern: TURN-Schlüssel unter Realtime anlegen, dann `npx wrangler secret put TURN_KEY_ID --config wrangler.prod.toml` und ebenso `TURN_API_TOKEN`.

Die ausführliche Anleitung zum Selbst-Hosten liegt als Wiki-Entwurf in `review/online/wiki/`.

Rechtliches (Impressum, Datenschutzerklärung, Kinderdaten, DSGVO) vor dem öffentlichen Start von jemandem prüfen lassen.

## Anmelden mit Google, Microsoft, GitHub, E-Mail-Link und Discord (freiwillig)
Ohne diese Schritte gibt es nur Passkeys, und es erscheint kein Anbieter-Knopf. Passwörter gibt es nirgends. Cloudflare speichert weiterhin alle Daten; Firebase prüft nur, wer jemand ist.

Schritt für Schritt, mit Begründung, Grenzen und Fehlerhilfe: **`FIREBASE-ANLEITUNG.md`**. Kurz: Projekt anlegen, Google und E-Mail-Link einschalten, Domain freigeben, Web-Config mit `node scripts/setup-login.mjs` einfügen. GitHub, Microsoft und Discord sind freiwillig.

## Wer hineindarf
Ein Konto gibt es nur mit gültigem Einladungscode, bei jeder Anmeldeart. Jeder Code hat den Schalter "Ich muss die Person noch annehmen" (an, wenn du nichts änderst): dann wartet die Person, bis du unter "Verwaltung" auf Annehmen tippst; bis dahin sieht sie nichts und ist für niemanden sichtbar. Aus: wer den Code hat, ist sofort dabei. Ablehnen sperrt neue Anfragen für 24 Stunden, Sperren für immer. Bestehende Konten melden sich ohne Code an. Das allererste Konto braucht den geheimen Start-Code. Der Besitzer, dessen Adresse im Geheimnis `ADMIN_EMAILS` steht, wird nach der Anmeldung mit Google oder E-Mail-Link ohne Code Admin.

## Neue Geräte
Die Schlüssel für Nachrichten bleiben auf den Geräten. Ein neues Gerät bestätigst du im Profil eines alten (Prüfzahl vergleichen). Ist keines da, hilft der Wiederherstellungscode aus dem Profil. Ist beides weg, kann man neu anfangen: alte Nachrichten sind dann unlesbar.

## Lokal starten (ohne Cloudflare-Konto)
```
cd online/worker && npm install && npx wrangler d1 migrations apply obsydyn-online --local --persist-to .wrangler/state
cd ../web && npm install && npm run build      # ODER: npm run dev (Port 5173, leitet /api an 8787 weiter)
cd ../worker && npx wrangler dev --local --persist-to .wrangler/state   # http://localhost:8787
```
Der Start-Code lokal ist `dev-bootstrap-invite`. Ein Browser ohne Passkey-Gerät: Chrome DevTools → WebAuthn → virtuellen Authenticator anlegen. `online/scripts/e2e.mjs` fährt den kompletten Ablauf mit zwei Nutzern (braucht eine leere Datenbank, z. B. `--persist-to` auf einen neuen Ordner), `online/scripts/shots.mjs` fotografiert alle Demo-Seiten. Tests: `npm test` in `worker` und `web`. Wichtig: nicht neu bauen, während `wrangler dev` läuft (der Datei-Beobachter ist unter Windows unzuverlässig): erst beenden, bauen, starten.

## Noch nicht gebaut
- Die Obsydyn-App-Seite (Hochladen der Berichte, Konto verbinden, Code anzeigen): nur der Vertrag steht in `APP-CONTRACT.md`.
- Web Push (Meldungen bei geschlossener Seite): bräuchte Service Worker, VAPID-Schlüssel und eigene Verschlüsselung der Meldungen; kostet nichts, ist aber nicht "einfach" und deshalb weggelassen. Außerdem: Anhänge/Bilder, Double Ratchet.
- Eltern: Zeitlimits setzen oder +15 Min. schicken (Richtung Eltern → Konsole). Der Vertrag ist so gebaut, dass das mit einem zweiten, ebenfalls versiegelten Kanal nachgerüstet werden kann.
