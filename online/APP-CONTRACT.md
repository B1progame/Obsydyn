# Vertrag zwischen Obsydyn-App (Konsole) und Online-Server

Die App-Seite schickt seit 28.7 die Art `day` (`crates/obsydyn-online/src/report.rs`, `app/src-tauri/src/reportx.rs`); `wrapped`, `store` und Erfolge noch nicht. Dies ist die Schnittstelle, die `online/worker` schon bedient und gegen die `web/src/lib/demo.ts` (spielt die App nach) getestet wird.

Alle Endpunkte unter `/api/app/` brauchen **keine Cookies** und kein Origin. Alles Verschlüsselte nutzt das **Box-v1-Format** aus `web/src/lib/crypto.ts` (X25519 + HKDF-SHA256 + XChaCha20-Poly1305, base64url). Zahlen und Texte sind UTF-8-JSON vor dem Versiegeln.

## 1. Gerätschlüssel der App
Beim Einrichten erzeugt die App einmal ein X25519-Schlüsselpaar `appPriv/appPub` (privat nur lokal, z. B. im Betriebssystem-Schlüsselbund). Dazu ein zufälliges Token (32 Byte, base64url) `appToken`.

## 2. Verknüpfen (Code zeigen)
Die App zeigt: "Mit Online-Elternkonto verknüpfen" und einen Code aus 8 Zeichen `A-Z` ohne `I O`, plus `2-9` (z. B. `ABCD-2345`), 10 Minuten gültig.

`POST /api/app/link/offer`
```json
{ "codeHash": "<sha256 hex des Codes ohne Bindestrich, GROSS>", "tokenHash": "<sha256 hex von appToken>", "appPub": "<base64url, 43 Zeichen>" }
```
Antwort `{ "ok": true, "expiresInSec": 600 }`. (Limit 30/Stunde je IP.) Der Server kennt nie Code oder Token im Klartext.

Die Eltern tippen den Code auf der Website ein (`POST /api/parent/link`). Die App fragt alle 3 s:

`GET /api/app/link/status?codeHash=<hex>` → `{ "state": "waiting" | "linked" | "expired" | "unknown" }`

Bei `linked` zeigt die App eine **Prüfzahl** zur Kontrolle: `shortCheck(appPub)` (siehe `crypto.ts`, 6 Ziffern "123 456"). Die Website zeigt dieselbe Zahl. Stimmen sie nicht, trennen und neu verknüpfen.

## 3. Schlüssel der Eltern holen
`GET /api/app/keys` mit `Authorization: Bearer <appToken>` →
```json
{ "parentDevices": [ { "id": "…", "pub": "<base64url>" } ], "version": "a1b2c3d4e5f60718" }
```
Ein Kind kann bis zu 4 Elternteile haben (auf der Website eingeladen); `parentDevices` enthält die Geräte **aller** (höchstens 40). `version` ändert sich, wenn ein Elternteil dazukommt, geht oder ein Gerät hinzufügt/entfernt. Die App holt die Schlüssel vor jedem Upload und lädt bei geänderter Version die **letzten 35 Tage** neu hoch (neue Geräte können Älteres sonst nicht lesen).

## 4. Berichte hochladen
`PUT /api/app/report` mit Bearer-Token:
```json
{ "kind": "day" | "wrapped" | "store", "key": "2026-12-21" | "2026" | "current",
  "copies": [ { "device": "<parentDevices[i].id>", "blob": "<Box v1, versiegelt mit appPriv an parentDevices[i].pub>" } ] }
```
- Es muss **genau eine Kopie je aktuellem Gerät aller Elternteile** enthalten sein, sonst `409 devices_changed` (Schlüssel neu holen).
- `key` bei `day`: `YYYY-MM-DD` (lokaler Tag des Kindes); bei `wrapped` das Jahr; bei `store` immer `current`. Ein erneuter Upload ersetzt den alten.
- Größe je Blob maximal 96 KB, Rate-Limit 60 Uploads/Stunde. Empfehlung: heutigen Tag alle 5 Minuten bei Änderung, abgeschlossene Tage einmal.
- Tage älter als 400 Tage löscht der Server.

### Form des entschlüsselten JSON (v = 1)
**day**
```json
{ "v": 1, "day": "2026-12-21",
  "games": { "seconds": 5400, "items": [ { "id": "steam:252950", "name": "Rocket League", "seconds": 3600, "sessions": 2 } ] },
  "apps":  { "seconds": 14400, "items": [ { "name": "Firefox", "seconds": 3000 } ] },
  "achievements": [ { "game": "Hollow Knight", "name": "Fool's Errand", "at": "2026-12-21T17:42:00Z" } ],
  "limitSeconds": 7200 }
```
- `games` = nur als Spiel erkannte Programme. `apps` = **alle** Programme (Spiele zählen dort mit). Die Zeiten sind getrennt gerechnet, wie in Obsydyn. Erfolge nur für Spiele.
- `limitSeconds` optional (Tageslimit des Kinderprofils).

**wrapped**
```json
{ "v": 1, "year": 2026, "gamesSeconds": 2203200, "appsSeconds": 5328000, "achievements": 94,
  "longestSessionSeconds": 19200, "busiestDay": "Saturday", "topGames": [ { "name": "Minecraft", "seconds": 864000 } ] }
```
**store**
```json
{ "v": 1, "updatedAt": "2026-12-21T18:00:00Z",
  "library": [ { "id": "steam:1", "name": "Celeste", "source": "Steam", "installed": true } ],
  "wishlist": [ { "name": "Terraria" } ],
  "requests": [ { "name": "Terraria", "at": "2026-12-20T10:00:00Z" } ] }
```
Unbekannte Felder müssen Leser ignorieren; neue Pflichtfelder bekommen `v: 2`.

## 5. Fehler
`401 unauthorized` (Token unbekannt, Kind wurde getrennt: App löscht Verknüpfung), `400 bad_*` (Form), `409 devices_changed`, `429 rate_limited`, `413 too_large`.

## 6. Trennen
Eltern trennen das Kind auf der Website: der Server löscht Kind und alle Berichte, das Token ist ungültig (`401`). Die App kann jederzeit einfach aufhören zu senden und lokal vergessen.

## Datenschutz
Kinder haben kein Konto, keine E-Mail, kein Geburtsdatum. Der Server speichert nur Spitzname, `appPub`, Hash des Tokens, Zeitpunkte und die verschlüsselten Blöcke. Die Obsydyn-App sollte dem Kind immer zeigen, dass die Verknüpfung besteht und was hochgeladen wird (keine heimliche Überwachung, keine Chats, keine Bildschirmfotos).

---

# Teil 2: Die App als angemeldetes Gerät (Freunde, Online-Status, Chat)

Der Teil oben (Elternberichte) braucht kein Konto. Dieser Teil verbindet die App mit dem **eigenen Konto** einer freigeschalteten Person. Die App ist danach ein normales Gerät mit eigenem Schlüssel und spricht dieselbe Schnittstelle wie die Website. Server-Seite gebaut und getestet (`worker/test/access.test.ts`, `scripts/e2e.mjs`); die App-Seite noch nicht.

## A. Verbinden (Code auf dem Gerät, Bestätigung auf der Website)
1. Die App erzeugt ein X25519-Paar (privat im Schlüsselbund) und ruft
   `POST /api/app/device/start` `{ "devicePub": "<base64url>", "label": "Obsydyn auf <PC-Name>" }` auf.
   Antwort: `{ "deviceCode": "…", "userCode": "ABCD-EFGH", "verifyUrl": "<Seite>/#/link", "verifyUrlComplete": "<Seite>/#/link/ABCD-EFGH", "interval": 3, "expiresIn": 600 }`
2. Anzeigen: `userCode`, QR-Code von `verifyUrlComplete` und die Prüfzahl `shortCheck(devicePub)`. `deviceCode` bleibt geheim in der App.
3. Alle `interval` Sekunden `POST /api/app/device/token` `{ "deviceCode": "…" }`:
   - `200 { "status": "pending" }`: weiter warten.
   - `200 { "status": "ok", "token": "…", "deviceId": "…", "user": {…} }`: fertig. Diese Antwort kommt **genau einmal**.
   - `403 access_denied`: abgelehnt. `400 expired_token`: abgelaufen, neu beginnen.

Das Token gilt 90 Tage. Im Betriebssystem-Schlüsselbund speichern, nie protokollieren.

## B. Aufrufe
Jede Anfrage: `Authorization: Bearer <token>`, ohne Cookie, ohne Origin. Fehler haben die Form `{ "error": "<code>" }`.

| Zweck | Aufruf |
|---|---|
| Eigenes Konto und eigene Geräte | `GET /api/me` |
| Freunde mit Geräteschlüsseln, offene Anfragen | `GET /api/friends` → `{ friends: [{ id, username, displayName, devices: [{ id, pub, label }] }], incoming, outgoing }` |
| Anfrage senden / beantworten / Freund entfernen | `POST /api/friends/request` `{ username }`, `POST /api/friends/respond` `{ userId, accept }`, `DELETE /api/friends/:id` |
| Letzte Nachricht je Chat | `GET /api/inbox` |
| Verlauf | `GET /api/messages?conv=<userId>&limit=100&before=<ms>` → `{ messages: [{ msgId, from, fromDevice, blob, at }] }` |
| Senden | `POST /api/messages` `{ to, copies: [{ device, blob }] }` → `{ msgId, at }` |
| Verlauf leeren | `DELETE /api/messages?conv=<userId>` |
| Nur Neues holen | `GET /api/messages?...&after=<ms>` (ab diesem Zeitpunkt); die Antwort hat zusätzlich `delivered: [msgId]` (eigene, die angekommen sind) |
| Ohne Dubletten senden | beim Senden optional `cid` (zufällige ID, 8 bis 64 Zeichen base64url): derselbe `cid` desselben Geräts wird nur einmal gespeichert |
| Angekommen melden | `POST /api/messages/ack` `{ ids: [msgId] }` (höchstens 100, nur Kopien für dieses Gerät) |
| Anruf-Signale | `POST /api/signal` `{ to, callId, copies }`, `GET /api/ice` (Inhalt der Signale wie in `web/src/lib/call.svelte.ts`; beim Einladen zusätzlich `ring: "start"`, beim unbeantworteten Auflegen `ring: "end"`: nur daran erkennt der Server, dass er das Handy des anderen mit "ruft an" bzw. "Verpasster Anruf" wecken soll) |
| Gruppen, Party | `/api/groups…`, `/api/party…` wie in `web/src/lib` |
| Abmelden / Trennen | `POST /api/auth/logout` (mit Bearer): Token wird ungültig, das Gerät der App verschwindet aus der Liste und erhält nichts mehr. Erneutes Verbinden mit demselben Schlüssel ist erlaubt. |

## C. Nachrichten (Ende-zu-Ende)
Box v1 wie oben (`web/src/lib/crypto.ts`). Klartext vor dem Versiegeln: `{ "t": "text", "text": "…", "to": "<userId des Empfängers>" }`, in Gruppen statt `to` das Feld `"g": "<Gruppen-ID>"`.
- `copies` enthält **genau eine** Kopie je Gerät des Freundes **und** je **bestätigtem** eigenem Gerät (`approved`, nicht `revoked`; auch dem sendenden). Sonst `409 devices_changed`: Freunde und `/api/me` neu laden, einmal wiederholen.
- Beim Entschlüsseln `to`/`g` gegen den Chat prüfen, in dem die Nachricht ankam, und sonst verwerfen.
- Absenderschlüssel immer aus der Geräteliste nehmen, nie aus der Nachricht. Sicherheitsnummer: `safetyNumber()` über die bestätigten Geräte beider Seiten.

## D. Live-Verbindung und Online-Status
`GET /api/ws` als WebSocket mit dem `Authorization`-Header. Die App sendet nur den Text `ping` (Antwort `pong`, gut für die Latenzanzeige, etwa alle 25 s reicht). Vom Server kommen JSON-Meldungen:
- `{ "type": "hello", "online": ["<userId>"] }` direkt nach dem Verbinden
- `{ "type": "presence", "user": "<userId>", "online": true }`
- `{ "type": "msg", msgId, from, fromDevice, toDevice, conv, blob, at }` (nur auswerten, wenn `toDevice` die eigene ist)
- `{ "type": "signal", callId, from, fromDevice, toDevice, blob }`
- `{ "type": "friends" }`: Liste neu laden (danach folgt ein neues `hello`, das die Online-Liste ersetzt).
- `{ "type": "devices" }`: eigene Geräteliste (`GET /api/me`) neu laden. Unbekannte Typen ignorieren.

Online ist, wer mindestens eine Verbindung offen hat. Bei Abbruch mit wachsender Pause neu verbinden.

## E. Wenn etwas nicht mehr gilt
- `401 unauthorized`: Token abgelaufen oder Gerät entfernt (Profil, Geräte). Token löschen, neu verbinden.
- `403 waiting`: Konto wartet auf Freischaltung oder wurde abgelehnt. Token behalten, den Hinweis zeigen, später erneut.
- `403 blocked`: Konto ist gesperrt. Nichts weiter versuchen, den Hinweis zeigen.
- `403 device_pending`: dieses Gerät ist noch nicht bestätigt (bei der App nach dem Verbinden nicht zu erwarten).
- `429 rate_limited`: später erneut.

# Teil 3: Die Adresse, die jemand eintippt

Jeder hostet seine eigene Website. Die App kennt keine eingebaute Adresse.

`GET <adresse>/api/server-info`, ohne Anmeldung:

```json
{ "product": "obsydyn-online", "protocol": 1, "minProtocol": 1, "name": "Familie Beispiel" }
```

- `product` muss genau `obsydyn-online` sein, sonst ist es keine Obsydyn-Seite.
- `protocol`: höchste Version dieses Vertrags, die der Server spricht. `minProtocol`: niedrigste, die er noch annimmt.
- Die App unterstützt einen Bereich `[appMin, appMax]` (derzeit `[1, 1]`). Sie verbindet, wenn `appMax >= minProtocol` und `appMin <= protocol`, und benutzt `min(appMax, protocol)`. Sonst: "App aktualisieren" (`appMax < minProtocol`) oder "Server aktualisieren" (`appMin > protocol`).
- `name`: vom Besitzer gewählt, höchstens 60 Zeichen, nur als Text anzeigen.
- Nur `https://` annehmen (Ausnahme: `http://localhost` zum Testen), keinen Weiterleitungen auf andere Hosts folgen, und vor dem Verbinden Name und Adresse zeigen.


# Teil 4: Gruppenchat, genaues Format

Stand des Codes: `worker/src/groups.ts`, `web/src/lib/crypto.ts`, `web/src/lib/state.svelte.ts`.

## Schlüssel
Es gibt **keinen Gruppenschlüssel**. Jede Nachricht wird für jedes Zielgerät einzeln versiegelt (Box v1), mit dem statischen Schlüssel des sendenden Geräts und dem öffentlichen Schlüssel des Zielgeräts.

Box v1, base64url ohne Auffüllzeichen, Bytes:
`0x01 | eph (32) | nonce (24) | XChaCha20-Poly1305(Klartext mit Füllung) + Tag (16)`
- `key = HKDF-SHA256(ikm = X25519(eph, Empfänger) || X25519(Sender, Empfänger), salt = eph || Senderschlüssel || Empfängerschlüssel, info = "obsydyn-online/v1/box", 32 Byte)`
- Klartext mit Füllung: 4 Byte Länge (big endian), die Daten, Nullen bis zum nächsten Vielfachen von 64.

## Gruppen lesen, anlegen, verlassen
- `GET /api/groups` → `{ "groups": [{ "id", "name", "owner": "<userId>", "members": [{ "id", "username", "displayName", "devices": [{ "id", "pub", "label" }] }] }] }`. `members` enthält auch die eigene Person, `devices` nur bestätigte, nicht entfernte Geräte.
- `POST /api/groups` `{ "name": "1 bis 40 Zeichen", "members": ["<userId>", …] }` → `{ "id" }`. Die eigene ID muss nicht dabei sein. 1 bis 7 weitere Personen (höchstens 8 insgesamt), alle müssen Freunde der anlegenden Person sein (untereinander nicht). Fehler: `bad_name`, `bad_members`, `not_friends`.
- `DELETE /api/groups/:id` = selbst verlassen. Verlässt die Besitzerin oder der Besitzer die Gruppe, oder bliebe nur eine Person, werden Gruppe und alle ihre Nachrichten gelöscht. Sonst werden nur die eigenen Kopien gelöscht. `404 no_group`, wenn man nicht Mitglied ist.
- **Es gibt kein Hinzufügen und kein Entfernen anderer.** Wer jemanden aufnehmen will, legt eine neue Gruppe an. Der Name lässt sich nicht ändern.
- Nach jeder Änderung bekommen alle (bisherigen) Mitglieder über den WebSocket `{ "type": "groups" }`: Liste neu laden.

## Senden
`POST /api/groups/:id/messages`
```json
{ "copies": [ { "device": "<Geräte-ID>", "blob": "<Box v1>" } ] }
```
- **Genau eine** Kopie je bestätigtem Gerät **jedes** Mitglieds, auch für alle eigenen Geräte samt dem sendenden. Fehlt eins oder ist eins zu viel: `409 devices_changed` (Gruppen und `/api/me` neu laden, einmal wiederholen).
- Höchstens 40 Kopien, je `blob` 60 bis 5120 Zeichen, Anfrage höchstens 256 KB, 120 Nachrichten pro Minute.
- Antwort `{ "msgId", "at" }`.

Klartext in jeder Kopie (JSON, UTF-8): `{ "t": "text", "text": "…", "g": "<Gruppen-ID>" }`. Kein Feld `to`.

## Empfangen
- Live: `{ "type": "msg", "msgId", "from", "fromDevice", "toDevice", "conv": "<Gruppen-ID>", "blob", "at" }`, nur auswerten, wenn `toDevice` das eigene Gerät ist.
- Verlauf: `GET /api/messages?conv=<Gruppen-ID>&limit=100&before=<ms>`; letzte je Chat: `GET /api/inbox` (Feld `conv`). Beide liefern nur die Kopien des eigenen Geräts.
- Öffnen mit dem öffentlichen Schlüssel von `fromDevice` aus der Geräteliste der Person `from` (nie aus der Nachricht). Danach **verwerfen, wenn `g` nicht gleich `conv` ist**.
- `DELETE /api/messages?conv=<Gruppen-ID>` leert nur die eigenen Kopien auf diesem Gerät.


# PROPOSAL (not agreed, not implemented on the website): game round invitations

Today the app sends an invitation as an ordinary `t: "text"` message with a readable sentence, so the website already
shows it. Proposed structured type for later, sealed and addressed exactly like a text message (`to` or `g`):

```json
{ "t": "invite", "text": "readable fallback sentence", "game": "Game title, 1 to 100 characters",
  "at": 1797980400000, "to": "<userId>" }
```

- `text` stays mandatory: a client that does not know `invite` shows it as a message.
- `game` is a title only (no local ids or paths); `at` is the planned start, Unix milliseconds.
- Answers are ordinary text messages. No new server endpoint and nothing readable by the server.
- Before the app sends `t: "invite"`, both sides must accept unknown types by showing `text`.

# My PC, trophies for friends, block and mute (migration 0006)

All blobs are "Box v1", sealed per receiving device with the sender's static device key. The server stores and relays
them, limits their size and cannot open them.

| Call | Who | Body / answer |
| --- | --- | --- |
| `PUT /api/pc/snapshot` | app | `{copies:[{device,blob}]}`, own approved devices except itself, at most 5 of 128 KB |
| `DELETE /api/pc/snapshot` | own devices | switches it off |
| `GET /api/pc` | own devices | `{pcs:[{device,label,blob,at,online}]}` |
| `POST /api/pc/command`, `/result` | own devices | `{to,blob}` (2 KB); only to a connected device, nothing is queued (409 `pc_offline`) |
| `PUT`/`DELETE /api/trophies` | app | `{copies}` for friends' devices, at most 200 of 12 KB; blocked pairs are dropped silently |
| `GET /api/trophies/:userId` | friend | `{trophies:[{device,blob,at}]}` |
| `GET`/`POST /api/blocks`, `DELETE /api/blocks/:id` | session | `{userId}` |
| `GET`/`PUT /api/mutes` | session | `{conv,hours}` with 1, 8, 0 (until switched on) or null (off) |
| `POST /api/push/test` | session | a test push to this device only, 3 per minute |

Pushes: `pc`, `mutes`, `friends`, `pc-command`/`pc-result` `{fromDevice,toDevice,blob}`.
`GET /api/push/kind` answers `{kind,conv,unread}` for this device.

Plain texts: snapshot `{t:"pc",v:1,at,name,allowStart,running,games:[{id,title,min}],drives:[{name,free,total}],downloads:[{title,pct,state}]}`;
command `{t:"start",id,to,at,nonce}` (only this type; over 60 s old, replayed, wrong target or more than 4 a minute is
refused); result `{t:"result",nonce,status}`; trophies `{t:"trophies",v:1,earned,total,games,showcase:[{name,game,at}],latest:[...]}`.

## Parents' lock (manage)

Account side (session): `GET /api/manage` (managed, locked, opensAt, by, calls, friends, groups, offer, infoSeen), `POST /api/manage/offer {secretHash, pc}`, `POST /api/manage/confirm {id, accept}` (another sign-in than the offer's), `POST /api/info/seen {version}`, `GET /api/report/people`, `POST /api/report`.
Parent side (no session, header `x-manage-secret`): `GET|PUT|DELETE /api/app/manage`; PUT takes `locked`, `for` (open, today, time), `time`, `tz`, `calls`, `friends`, `groups`, `schedule {tz, wake, bed[7]}`.
While locked every other request answers 403 `locked`; a push `{type: "manage"}` says look again.

# Spielabend, Wochenaufgaben, Lieblingserfolge (Migration 0012)
Alle Blobs "Box v1" je Empfängergerät, mit dem statischen Schlüssel des Absendergeräts.
- `GET /api/plans` -> `{plans:[{id,owner,group,conv,at,updated,device,blob,answers:[{user,device,blob}]}]}` (`at` in ms; `conv` = Freund bzw. Gruppe).
  `POST /api/plans {to|group, at, copies:[{device,blob}]}`, `PUT /api/plans/:id {at,copies}` und `DELETE` nur Ersteller, `POST /api/plans/:id/answer {remind, copies}`.
  Kopien für jedes freigegebene Gerät aller Mitglieder (sonst 409 `devices_changed`). Neue Zeit löscht Antworten. Push `{type:"plans"}`, `{type:"plan-remind",id}`; Erinnerung 30 Min. vorher.
- Klartext Termin: `{t:"plan",v:1,by,conv,at,title(60),games[<=3, je 60],note(200)}`; `conv` = Gruppen-ID oder beide Nutzer-IDs sortiert mit `~`. Leser prüfen `by`, `conv`, `at` gegen die Server-Werte.
- Antwort: `{t:"plan-answer",v:1,by,plan,answer:"yes"|"maybe"|"no"}`.
- Aufgaben: `GET|POST /api/quests {invite:[ids]}`, `POST /api/quests/:id/join|leave`, `PUT /api/quests/:id/state {copies}`. Klartext `{t:"quest",v:1,by,week:"2026-W52",kind,done}` (nie ein Spielname).
- Favoriten: `GET|PUT|DELETE /api/showcase`, `PUT|DELETE /api/showcase/list` (nur App, nur eigene Geräte), `GET /api/showcase/:userId` (nur Freunde).
  Auswahl `{t:"showcase",v:1,by,items:[<=6 {name,game,at}]}`; Liste der App `{t:"mytrophies",v:1,items:[<=400 {name,game,at}]}`, Blob höchstens 48 KB.
- Der PC-Schnappschuss nennt je Spiel `last` (ms), wenn bekannt. Die App schickt die Liste nur, solange "Erfolge für Freunde" an ist.
