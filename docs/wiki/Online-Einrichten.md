# Obsydyn Online: eigenen Server einrichten

English: [Online-Setup](Online-Setup.md)

Obsydyn Online ist eine Website mit Freunden, Chats, Fotos und Videos, Stickern, Anrufen, Partys bis fünf Personen, vier kleinen Spielen und einer Möglichkeit für Eltern, das Konto eines Kindes zu sperren und zu öffnen. Es gibt keinen zentralen Obsydyn-Server. Jemand betreibt einen auf dem eigenen Cloudflare-Konto und entscheidet, wer hineindarf. Für die App ab Beta 28 (Website 0.6.5).

<img src="img/online-start-de.png" alt="Die Startseite" width="80%" />

## Die meisten brauchen nur eine Einladung

Betreibt schon ein Freund oder jemand aus der Familie einen Server, richtest du nichts ein:

1. Bitte um eine Einladung (Link, QR-Code oder Code).
2. Öffne den Link, wähle **Konto erstellen**, such dir einen Benutzernamen aus und bestätige mit Fingerabdruck, Gesicht oder PIN (ein Passkey). Ein Passwort gibt es nicht.
3. Muss man dich noch annehmen, warte kurz. Die Seite geht von selbst weiter. Fertig.

Du brauchst kein Cloudflare-Konto, kein Terminal und kein Geld. Der Rest dieser Seite ist für die Person, die den Server **betreibt**.

## Was du bekommst und was du nicht brauchst

Du bekommst eine eigene Website (zum Beispiel `https://hub-example.your-name.workers.dev`), Konten nur mit Einladung, Ende-zu-Ende-verschlüsselte Nachrichten und Anrufe, Mitteilungen, und du bist Besitzer.

Du brauchst nicht: einen Computer, der immer läuft, eine eigene Domain, eine Zahlungsart (außer für das freiwillige Relay) oder Firebase (nur für Anmeldung mit Google und E-Mail).

<img src="img/online-home-de.png" alt="Die Startseite nach der Anmeldung" width="80%" />

## Was es kostet

Für eine Familie oder einen Freundeskreis reicht der kostenlose Tarif von Cloudflare. Zahlen geprüft am 24.12.2026; die Anbieter ändern sie.

| Was | Kostenlos pro Tag | Quelle |
| --- | --- | --- |
| Anfragen an den Server | 100 000, danach Fehler bis 00:00 UTC | [Workers-Grenzen](https://developers.cloudflare.com/workers/platform/limits/) |
| Datenbank (D1) | 5 Mio. gelesene, 100 000 geschriebene Zeilen, 5 GB Speicher gesamt | [D1-Preise](https://developers.cloudflare.com/d1/platform/pricing/) |
| Live-Verbindung (Durable Objects) | 100 000 Anfragen, 13 000 GB-Sekunden; 5 Mio. gelesene, 100 000 geschriebene Zeilen, 5 GB Speicher | [Durable-Objects-Preise](https://developers.cloudflare.com/durable-objects/platform/pricing/) |

Im kostenlosen Tarif wird beim Erreichen einer Grenze nichts berechnet; Anfragen schlagen bis zum nächsten Tag fehl. Eine Datenbank darf höchstens 500 MB groß sein ([D1-Grenzen](https://developers.cloudflare.com/d1/platform/limits/)). Zahlen zur Datenbankgröße und zur Live-Verbindung geprüft am 25.12.2026. Fotos und Videos belegen diesen Speicher nicht: Sie gehen direkt zwischen den Geräten.

**Das Anruf-Relay (TURN) ist freiwillig.** Anrufe gehen normalerweise direkt von Gerät zu Gerät. Nur manche Mobilfunk-, Schul- oder Firmennetze erlauben das nicht. Fang ohne Relay an und nimm es dazu, wenn ein Anruf „Keine Verbindung möglich“ meldet ([Relay](#relay-anrufe-zwischen-schwierigen-netzen)). Schaltest du es ein:

- Cloudflare verlangt beim Einschalten von Realtime eine Zahlungsart (Karte oder PayPal) und die Erlaubnis, Verbrauch über dem Freikontingent abzubuchen. An dem Tag ist nichts fällig. (So im Cloudflare-Dashboard gesehen am 24.12.2026.)
- Die ersten 1 000 GB im Monat sind frei, danach 0,05 US-Dollar pro GB ([Preise](https://developers.cloudflare.com/realtime/sfu/platform/pricing/), [TURN-Fragen](https://developers.cloudflare.com/realtime/turn/faq/), geprüft am 24.12.2026).
- Obsydyn hat eine eigene Grenze von 200 GB im Monat (`RELAY_GB_LIMIT`). Ist sie erreicht, gehen Anrufe nur noch direkt. Das ist die eigene Zählung von Obsydyn, keine Ausgabensperre bei Cloudflare.

## Was du brauchst

- Ein kostenloses Cloudflare-Konto: [anmelden](https://dash.cloudflare.com/sign-up). Schalte dort die Zwei-Faktor-Anmeldung ein.
- **Node.js 22.19 oder neuer**: [nodejs.org](https://nodejs.org) (LTS- oder Current-Installer). Das Cloudflare-Werkzeug in diesem Projekt verlangt diese Version.
- Das Projekt: auf der [Releases-Seite](https://github.com/B1progame/Obsydyn/releases) bei Beta 28 oder neuer **Source code (zip)** laden und entpacken.
- Einen Windows- oder Linux-Rechner und etwa eine halbe Stunde.

## Schritt für Schritt

### 1. Ein Terminal im Ordner `online` öffnen

- Windows: den entpackten Ordner öffnen, dann `online`, oben in die Adresszeile des Explorers klicken, `cmd` tippen, Enter. Ein schwarzes Fenster geht auf. (Nimm dieses Fenster; PowerShell blockiert `npm` manchmal wegen seiner [Ausführungsrichtlinie](https://learn.microsoft.com/de-de/powershell/module/microsoft.powershell.core/about/about_execution_policies).)
- Linux: Rechtsklick auf den Ordner `online`, "Im Terminal öffnen".

Tippe jeden Befehl ein und drücke Enter. Zuerst Node prüfen:

```
node --version
```

Es muss `v22.19.0` oder höher erscheinen.

### Erst am eigenen Computer ausprobieren (freiwillig, ohne Konto)

```
cd web
npm ci
npm run build
cd ../worker
npm ci
npm run migrate:local
npm run dev
```

Fragt es, ob es weitermachen soll, tippe `y`. Öffne `http://localhost:8787`, wähle **Konto erstellen** und nimm `dev-bootstrap-invite` als Einladungscode. Alles bleibt auf diesem Computer. Mitteilungen, Google-Anmeldung und Relay gehen hier nicht. Beenden mit `Strg+C`, dann mit `cd ..` zurück. Diese Testdaten kommen nicht auf deinen Server.

### 2. Bei Cloudflare anmelden

```
cd worker
npm ci
npx wrangler login
cd ..
```

`npm ci` lädt die Werkzeuge (ein, zwei Minuten). Zeilen mit `npm warn install-scripts` sind in Ordnung. `npx wrangler login` öffnet den Browser; du klickst **Allow**. Dein Passwort tippst du nie ins Terminal.

Dann einmalig: im [Cloudflare-Dashboard](https://dash.cloudflare.com) auf **Workers & Pages** gehen und, falls gefragt, eine `workers.dev`-Unterdomain wählen. Sie wird Teil deiner Adresse ([über workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)). Nimm nichts Persönliches.

### 3. Probelauf

```
node scripts/setup.mjs --dry-run --lang de
```

Er stellt die Fragen (hier reicht Enter) und zeigt jeden Schritt. Eine Anmeldung braucht er nicht. Zeilen mit `>` sind Befehle, die er ausführen **würde**. Am Ende steht `Probelauf beendet: nichts wurde angelegt, gespeichert oder gesendet.`

### 4. Wirklich einrichten

```
node scripts/setup.mjs --lang de
```

| Die Frage | Antwort |
| --- | --- |
| `Name deines Servers (sehen deine Gäste)` | ein beliebiger Name, z. B. `Beispiel-Hub` |
| `Technischer Name (steht in der Adresse, nimm nichts Persönliches)` | Enter für den Zufallsnamen wie `hub-1a2b3c4d` |
| `Deine E-Mail für die Besitzer-Rechte (...)` | deine Google-Adresse, wenn du später die Google-Anmeldung willst, sonst Enter |
| `Eigene Domain, z. B. online.example.com (...)` | Enter |
| `Jetzt wirklich online stellen? (ja/nein)` | `ja` |
| `TURN-Key-ID (Eingabe bleibt unsichtbar)` | Enter (kein Relay) |

Das Skript baut die Website, legt die Datenbank an, speichert die Geheimnisse und veröffentlicht. Am Ende steht:

```
Fertig. Deine Seite: https://hub-example.your-name.workers.dev
Startcode für das erste Konto (nur jetzt sichtbar): ...
```

**Schreib Adresse und Startcode jetzt auf.** Die Adresse steht auch in `worker/wrangler.prod.toml`. Behalte diese Datei; du brauchst sie für jedes Update.

Passkeys hängen an der Adresse. Entscheide dich für eine eigene Domain, **bevor** jemand ein Konto anlegt.

## Dein Besitzer-Konto

1. Öffne deine Adresse und wähle **Konto erstellen**.
2. Benutzernamen eingeben, als **Einladungscode** den Startcode.
3. Mit Fingerabdruck, Gesicht oder PIN bestätigen. Du bist Besitzer.

Der Startcode gilt nur, solange es noch gar kein Konto gibt. Vorher verloren? Setz einen neuen (mindestens 16 Zeichen, zufällig):

```
cd worker
npx wrangler secret put BOOTSTRAP_INVITE --config wrangler.prod.toml
```

**Passkeys** speichert dein Gerät oder Passwortmanager (z. B. Windows Hello, iCloud-Schlüsselbund, Google Passwortmanager). Erstelle danach unter **Ich -> Einstellungen** den **Wiederherstellungscode** und schreib ihn auf. Ohne ihn und ohne ein schon bestätigtes Gerät sind alte Nachrichten nicht lesbar.

Ein neues Gerät bestätigst du einmal auf einem deiner anderen Geräte: Prüfzahl vergleichen, **Bestätigen**.

## Anmelden mit Google und E-Mail (freiwillig, Firebase)

Firebase prüft nur, wer jemand ist. Konten und Nachrichten bleiben auf deinem Cloudflare-Server. Das machst du selbst, weil du dabei Googles Bedingungen zustimmst. Knopfnamen können sich ändern; siehe Googles Anleitungen zu [Google-Anmeldung](https://firebase.google.com/docs/auth/web/google-signin) und [E-Mail-Link](https://firebase.google.com/docs/auth/web/email-link-auth) (geprüft am 24.12.2026).

1. Öffne die [Firebase-Konsole](https://console.firebase.google.com) und erstelle ein Projekt (Google Analytics aus).
2. **Authentication -> Get started**.
3. **Sign-in method -> Google -> Enable**, Support-E-Mail wählen, **Save**.
4. **Sign-in method -> Email/Password -> Enable**, zusätzlich **Email link** einschalten, **Save**. Obsydyn zeigt nie ein Passwortfeld.
5. **Settings -> Authorized domains -> Add domain**: deine Adresse ohne `https://`, z. B. `hub-example.your-name.workers.dev`.
6. **Project settings -> General -> Your apps -> `</>`**, Spitznamen eingeben, **Register app**. Den Block `const firebaseConfig = { ... };` kopieren.
7. Im Ordner `online`:

```
node scripts/setup-login.mjs --lang de
```

Block einfügen, Enter. Es antwortet `Gespeichert.` und zeigt, was bereit ist. Die vier Werte sind öffentlich. Füge nie ein Geheimnis ein.

8. Prüfen, dann veröffentlichen:

```
node scripts/setup-login.mjs --check --lang de
node scripts/setup.mjs --update --lang de
```

Die vier Zeilen der Prüfung sollen `bereit` zeigen. Die Firebase-Konsole kann sie nicht prüfen.

**Nur 5 Anmelde-Mails (E-Mail-Link) pro Tag** im kostenlosen Firebase-Tarif, für alle zusammen ([Grenzen](https://firebase.google.com/docs/auth/limits), geprüft am 24.12.2026). Der normale Weg sind Google oder Passkeys.

Hast du in Schritt 4 keine Besitzer-E-Mail eingegeben: im Ordner `worker` `npx wrangler secret put ADMIN_EMAILS --config wrangler.prod.toml`. Die Besitzer-Rechte per E-Mail gelten nur, wenn Google oder der E-Mail-Link die Adresse bestätigt hat.

GitHub, Microsoft und Discord gehen auch; Schritte in [FIREBASE-ANLEITUNG.md](../../online/FIREBASE-ANLEITUNG.md).

## Einladungen

**Ich -> Verwaltung -> Einladungen**. Für wen, wie viele Personen und wie viele Tage gültig eintragen, dann **Einladung erstellen**. Link, QR-Code und Code sind nur sichtbar, bis du den Tab schließt.

**Ich muss die Person noch annehmen** ist eingeschaltet: Die Person wartet, bis du unter **Anfragen** auf **Annehmen** tippst. Du kannst Einladungen **Widerrufen** und Mitglieder **Sperren** oder **Entfernen**.

<img src="img/online-invite-de.png" alt="Einladungen" width="80%" />

## iPhone und iPad

1. Öffne deine Adresse in **Safari**, tippe auf **Teilen**, dann **Zum Home-Bildschirm**.
2. Öffne Obsydyn vom Home-Bildschirm und melde dich noch einmal an (die Web-App hat ihren eigenen Speicher):
   - mit deinem Passkey, oder
   - **Mit anderem Gerät anmelden**: ein Code erscheint. Dort, wo du schon angemeldet bist, **Ich -> Einstellungen -> Gerät verbinden** öffnen, Code eingeben, Prüfzahl vergleichen, **Verbinden**. Oder **In Safari weiter** antippen, dort verbinden und zurückkommen.
   - **Mit Google anmelden** geht denselben Weg über Safari.
3. Falls gefragt, das neue Gerät bestätigen.
4. **Ich -> Einstellungen -> Benachrichtigungen einschalten**, dann **Test-Mitteilung senden**.

Mitteilungen brauchen iOS oder iPadOS 16.4 oder neuer und die App vom Home-Bildschirm ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), geprüft am 24.12.2026). Ein Anruf kommt als Mitteilung an, nicht wie ein Telefonanruf.

<img src="img/online-connect-de.png" alt="Einstellungen: Gerät verbinden und Benachrichtigungen" width="80%" />

Bestätige nur einen Code, den du gerade selbst auf deinem eigenen Gerät siehst. Nie einen, den dir jemand geschickt hat.

## Die App am PC verbinden

1. In Obsydyn: **Einstellungen -> Konten -> Obsydyn Online -> Serveradresse eingeben**.
2. Adresse tippen, **Adresse prüfen**, dann **Diesen Server verwenden**.
3. **Mit Konto anmelden**. Es erscheinen QR-Code, Webadresse, Code und Prüfzahl.
4. QR-Code scannen, oder auf der Website (angemeldet) **Gerät verbinden** öffnen und den Code eintippen.
5. Prüfzahl vergleichen, **Verbinden**. Der Code gilt 10 Minuten.

Jedes Profil am PC verbindet sein eigenes Konto. Gib nur Serveradressen von Leuten ein, denen du vertraust.

<img src="img/online-link-de.png" alt="Die Seite Gerät verbinden" width="80%" />

## Anrufe und Party in der PC-App

Mit verbundenem Konto (Beta 28) kann die App selbst anrufen. Am Server ist nichts weiter einzurichten.

- **Anrufen** oder **Videoanruf**: unter **Freunde** die Person öffnen.
- **Party**: das Kontrollzentrum öffnen, dann **Sprach-Party**. Dort wählst du Mikrofon, Lautsprecher und Push-to-talk.
- Eine minimierte App zeigt eine Systemmitteilung, wenn jemand anruft. Eine geschlossene App kann nicht klingeln. Läuft ein Spiel im Vordergrund, bleibt sie still, außer du schaltest die Anrufhinweise über Spielen ein.
- Sagt die App, dieses System könne nicht anrufen (unter Linux möglich), nimm die Website.

## Obsydyn Lite: ohne den Spiele-Launcher

Ein kleines Programm, das deinen Server in einem eigenen Fenster zeigt, für Chat, Anrufe und Bildschirm teilen an einem PC, der den ganzen Launcher nicht braucht. Windows: die `Obsydyn-Lite_..._x64-installer.exe` aus dem Release (etwa 2,5 MB, ohne Admin-Rechte). Linux: AppImage (als `.tar.gz` verpackt), deb, rpm oder Flatpak (`dev.obsydyn.lite`), alle viel größer, weil sie ihre eigene Browser-Technik mitbringen.

- **Erster Start:** füge deinen Einladungslink ein oder tippe die Adresse. Nur `https://`.
- **Kann:** Chat, Anrufe, Party, Kamera, Bildschirm teilen, Mitteilungen, Klingeln aus dem Infobereich, Stummschalten dort, Nicht stören, Start mit dem System.
- **Kann nicht:** Spiele starten oder verwalten. "Mit Google anmelden" geht darin nicht: nimm **Mit anderem Gerät anmelden**. Einen Anmeldelink aus einer E-Mail fügst du unter **Menü, Link öffnen** ein. Unter Linux wird der Ton des Computers nicht mitgeteilt. Im Spielemodus von Steam gibt es keinen Infobereich, Schließen beendet es also.
- Es klingelt nur, solange es läuft.

## Die vier kleinen Spiele

Auf der Website und in Lite unten **Spielen** öffnen. Es ist nichts einzurichten, und sie gehen mit Tastatur, Maus, Finger und Controller.

| Spiel | Was es ist |
| --- | --- |
| **Orbit** | Halten zum Eintauchen, loslassen zum Steigen. Von Planet zu Planet. |
| **Flow** | Flieg durch das Licht und weich dem Kristall aus. |
| **Welle** | Halte bergab, lass los und flieg über Wellen aus Glas. |
| **Redline** | Ein Jetrennen über Meer, Brücken und Berge. |

## Mitteilungen am Computer

**Ich -> Einstellungen -> Benachrichtigungen einschalten**, dann im Browser erlauben.

- **Solange die Website offen ist** (auch minimiert oder hinter einem anderen Fenster), zeigt der Browser Nachrichten und Anrufe selbst.
- **Ist die Website geschlossen**, muss der Push-Dienst des Browsers sie wecken. Chrome, Edge und Firefox machen das von allein. Bei **Brave** ist er ausgeschaltet: `brave://settings/privacy` öffnen, **Google-Dienste für Push-Nachrichten verwenden** einschalten, Brave neu starten, dann auf der Website **Erneut versuchen**.
- Ohne Browser: **Obsydyn Lite** oder die Obsydyn-App klingeln, solange sie laufen.

## Fotos und Videos

Dateien gehen **direkt von einem Gerät zum anderen**, nie über deinen Server und nie über das Relay. Beide Seiten müssen gleichzeitig online sein; bis dahin wartet die Datei. Bis zu 10 auf einmal, Fotos und GIFs bis 15 MB, Videos bis 210 MB pro Stück. Sperren beide Netze direkte Verbindungen, kommt die Datei nicht an, auch nicht mit Relay. Die Datei liegt nur auf den Geräten und ist deshalb nicht in deiner Server-Sicherung.

## Eltern: am PC sperren und öffnen

Das Konto eines Kindes ist ein normales Konto.

1. Lade das Kind ein; es erstellt ein Konto.
2. Am PC im Profil des Kindes dieses Konto verbinden (oben). Ein Elternteil bestätigt mit seiner PIN (**Ein Elternteil erlaubt es**).
3. Im Profil eines Elternteils: **Einstellungen -> Profile -> Online für Kinder**, das Kind öffnen, **Einschalten**.
4. Das Kind bestätigt auf der Website, mit seinem Konto angemeldet, **Ja, das sind meine Eltern** (innerhalb von 10 Minuten).
5. Jetzt kannst du dort Chats, Anrufe und Partys sperren und öffnen, auch zu festen Zeiten. Das gilt auf allen Geräten des Kindes, im Browser und in der PC-App (Chat, Dateien, Anrufe und Partys). Erreicht der PC den Server nicht, bleibt eine ihm bekannte Sperre bestehen, auch nach einem Neustart.

Du siehst den Namen, ob gesperrt ist, und Meldungen, die das Kind an dich schickt. Nachrichten und Freundesliste siehst du darüber nicht. Das ersetzt kein Gespräch, und ein Kind mit einer zweiten Einladung könnte ein zweites Konto anlegen.

## Updates und Prüfung

1. Neue Version laden und entpacken.
2. Deine alte `online/worker/wrangler.prod.toml` in den neuen Ordner `online/worker` kopieren.
3. In `online/worker`: `npm ci` (und `npx wrangler login`, falls verlangt).
4. In `online`: `node scripts/setup.mjs --update --lang de`, mit `ja` antworten. Fragt es nach einem TURN-Schlüssel, Enter drücken.

Daten und Geheimnisse bleiben. Was in einer Version neu ist, zeigt die Website selbst unter **Ich -> Einstellungen**.

Für spätere Updates im selben Ordner macht `node scripts/deploy.mjs --lang de` dasselbe ohne Fragen (`--dry-run` prüft nur das Paket). Danach prüfen:

```
node scripts/check-live.mjs https://hub-example.your-name.workers.dev
```

Jede Zeile soll mit `ok` beginnen (die Ausgabe ist englisch). Das Skript meldet sich nirgends an und ändert nichts. Es zeigt, dass die geprüften Türen zu sind, nicht dass es keine Fehler gibt.

## Sicherung

In `online/worker`:

```
npx wrangler d1 export DB --remote --config wrangler.prod.toml --output backup.sql
```

Während sie läuft, antwortet die Seite vielleicht kurz nicht. Die Datei enthält Kontodaten; Nachrichten bleiben verschlüsselt. Fotos und Videos sind nicht darin. Halte sie und `wrangler.prod.toml` privat. Jede Person sollte ihren eigenen Wiederherstellungscode aufbewahren.

## Eigene Domain (kurz)

Die Domain muss schon in deinem Cloudflare-Konto liegen ([Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/); eine Domain kostet Geld). Trag sie bei der ersten Einrichtung bei der Frage `Eigene Domain` ein. Änderst du die Adresse später, gehen vorhandene Passkeys nicht mehr.

## Alles wieder entfernen

In `online/worker`:

```
npx wrangler delete --config wrangler.prod.toml
npx wrangler d1 delete obsydyn-online
```

Das lässt sich nicht rückgängig machen. Danach Firebase-Projekt und TURN-Schlüssel in deren Dashboards löschen, falls du sie angelegt hast.

## Relay: Anrufe zwischen schwierigen Netzen

Ein Relay (TURN) reicht einen Anruf weiter, wenn zwei Netze die Geräte nicht zueinander lassen. Der Anruf bleibt Ende-zu-Ende verschlüsselt, das Relay kann nicht mithören. Es trägt Anrufe und Partys, keine Fotos oder Videos.

Lies zuerst [Was es kostet](#was-es-kostet): Cloudflare verlangt dafür eine Zahlungsart.

1. Das [Cloudflare-Dashboard](https://dash.cloudflare.com) öffnen, dann **Realtime -> TURN**, und einen Schlüssel anlegen. Der Name ist egal.
2. Cloudflare zeigt eine **Key ID** und einen **API-Token**. Lass die Seite offen, der Token ist geheim.
3. Im Ordner `online`:

```
node scripts/setup-turn.mjs --lang de
```

4. Key ID einfügen, Enter, API-Token einfügen, Enter. Beides bleibt unsichtbar. Das Skript probiert sie einmal bei Cloudflare aus und speichert sie nur dann als Geheimnis deines Servers, wenn sie funktionieren. In eine Datei kommen sie nie.
5. Es meldet `Fertig. Neue Anrufe und Partys benutzen das Relay ab sofort.` Kein Neustart und kein Update nötig.

**Prüfen:** Ruf jemanden an, der mobile Daten benutzt, während du im WLAN bist. Wird das Relay benutzt, steht im Anruf **Über Relay, weiter verschlüsselt**. Steht es nicht da, geht der Anruf direkt, das ist noch besser.

**Verbrauch sehen:** Der Besitzer findet **Anruf-Umleitung diesen Monat** in der Verwaltung. `RELAY_GB_LIMIT` in `online/worker/wrangler.prod.toml` ist die eigene Grenze von Obsydyn (200 GB); nach einer Änderung `node scripts/setup.mjs --update --lang de` ausführen.

**Ausschalten:** in `online/worker` `npx wrangler secret delete TURN_API_TOKEN --config wrangler.prod.toml` ausführen und den Schlüssel im Dashboard löschen.

## Fehlerhilfe

| Problem | Was tun |
| --- | --- |
| `Bitte zuerst ... anmelden: npx wrangler login` | Schritt 2 ausführen. |
| `Node.js 22.19 oder neuer wird gebraucht` | Neueres Node.js installieren, neues Fenster öffnen. |
| `Adresse nicht erkannt` | `RP_ID` (nur der Hostname) und `ORIGINS` (mit `https://`) in `worker/wrangler.prod.toml` eintragen, `--update` starten. |
| "Einladungscode ungültig oder schon benutzt" | Neue Einladung erstellen. Der Startcode gilt nur für das allererste Konto. |
| "Der Code ist abgelaufen" | Neu beginnen; Codes gelten 10 Minuten. |
| "Zu viele Versuche" | Kurz warten. |
| "Kein Weg" in einer Party oder "Keine Verbindung möglich" | Ein Netz sperrt direkte Verbindungen. Anderes WLAN oder mobile Daten versuchen, oder das Relay einrichten. |
| Ein Foto oder Video bleibt bei "Wartet auf ..." | Beide Geräte müssen gleichzeitig offen sein. |
| "Keine direkte Verbindung" bei einer Datei | Anderes Netz versuchen. Das Relay überträgt keine Dateien. |
| `npm warn install-scripts` | Harmlos, weitermachen. |
| Die PC-App klingelt nicht | Sie muss laufen (minimiert reicht), Nicht stören aus, die Person nicht stummgeschaltet. |
| Keine Mitteilung | Auf dem iPhone die App vom Home-Bildschirm nehmen; Mitteilungen in den Systemeinstellungen erlauben; Test senden. |
| "Auf diesem Gerät nicht lesbar" | Die Nachricht wurde versiegelt, bevor es dieses Gerät gab. Wiederherstellungscode nutzen oder auf dem alten Gerät lesen. |
| "Das kostenlose Tageskontingent ist aufgebraucht" | Bis 00:00 UTC warten. |
| Kein Google-Knopf | `setup-login.mjs --check`, dann `setup.mjs --update`. |
| "Diese Adresse ist bei Firebase noch nicht freigegeben" | Genau den Hostnamen bei den freigegebenen Domains eintragen. |
| Zu viele Geräte | Unter **Ich -> Einstellungen** eines entfernen. |

## Wenn du einen Server für andere betreibst

Die [Lizenz](../../LICENSE) erlaubt einen privaten, nicht kommerziellen Server für dich, deine Familie und eingeladene Freunde. Ein öffentlicher Server oder Geld dafür zu verlangen braucht eine schriftliche Erlaubnis.

Du hältst Daten anderer Menschen: Namen, wer mit wem befreundet ist, Zeitpunkte und Größen, Profilbilder. Nachrichten und Anrufe sind Ende-zu-Ende verschlüsselt, aber du lieferst die Website aus, also müssen die Leute dir vertrauen. Je nach Wohnort und Gästen können rechtliche Pflichten gelten, zum Beispiel Datenschutzerklärung, Kontaktangaben, Löschen auf Anfrage, Regeln für Kinder und Zustimmung der Eltern, Umgang mit Meldungen. Das ist keine Rechtsberatung; kläre es, bevor du Fremde oder Kinder einlädst. Überlege vorher, was du bei einer Meldung über Drohungen oder Gefahr für ein Kind tust (im Notfall Polizei 110).

---

<div align="center"><sub><a href="Home.md">Home</a></sub></div>
