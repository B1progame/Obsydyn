# Firebase einrichten (Anmelden mit Google, E-Mail-Link und mehr)

Ohne Firebase läuft alles mit Passkeys. Firebase prüft nur, **wer** jemand ist. Konten, Nachrichten und Freunde bleiben bei Cloudflare.

**Warum du das selbst machen musst:** Es hängt an deinem Google-Konto, du stimmst dabei Nutzungsbedingungen zu und gibst bei GitHub, Microsoft und Discord Geheimnisse ein. Alles andere ist schon gebaut.

**Geheimnisse** (Client-Secrets) tippst du nur auf der Seite des Anbieters und bei Firebase ein, niemals in einen Chat oder eine Datei. Die Web-Config aus Schritt 8 ist dagegen **öffentlich**.

Die Namen der Knöpfe stammen aus der Firebase-Dokumentation (Stand Dezember 2026). Die Konsole ändert sich gelegentlich.

## Pflichtteil: Google und E-Mail-Link

1. Öffne https://console.firebase.google.com und melde dich mit deinem Google-Konto an.
   *Warum:* Das Projekt gehört dir, nicht uns.
2. **Create a Firebase project** (Projekt erstellen), Name z. B. `obsydyn`. Google Analytics ausschalten, dann **Create project**.
   *Warum:* Der Behälter für die Anmeldung. Analytics brauchen wir nicht.
3. Links **Security → Authentication**, dann **Get started**.
   *Warum:* Schaltet den Anmeldedienst ein.
4. Reiter **Sign-in method → Google** → Schalter **Enable**, Support-E-Mail wählen, **Save**.
   *Warum:* Damit funktioniert "Mit Google anmelden".
5. **Sign-in method → Email/Password** → **Enable**, darunter zusätzlich **Email link (passwordless sign-in)** einschalten, **Save**.
   *Warum:* Firebase verlangt den ersten Schalter für den zweiten. Unsere Seite zeigt trotzdem nie ein Passwortfeld.
6. Reiter **Settings → Authorized domains → Add domain**: deine Website-Adresse ohne `https://` (z. B. `obsydyn-online.deinname.workers.dev`).
   *Warum:* Nur von dort darf die Anmeldung starten.
   Zum Testen auf dem eigenen PC zusätzlich `localhost` hinzufügen (bei neuen Projekten nicht mehr automatisch dabei), vor dem Start für andere wieder entfernen.
7. Zahnrad → **Project settings** → **General** → **Your apps** → Web-Symbol `</>`, Spitzname eingeben, **Register app**. Kein Hosting nötig.
   *Warum:* Damit bekommt die Website ihre Kennung.
8. Den angezeigten Block `const firebaseConfig = { ... };` kopieren. Dann im Ordner `online`:
   ```
   node scripts/setup-login.mjs
   ```
   Block einfügen, Enter. Das Skript prüft die Werte, trägt sie für den lokalen Test und die Veröffentlichung ein und zeigt, was noch fehlt.
   *Warum:* Nur so weiß der Server, welches Projekt er prüfen soll.

Die Adresse für Schritt 6 entsteht beim Veröffentlichen (`PLAN.md`, Schritte 3 und 4). Veröffentlicht wird nur, wenn du es willst.

Schaltest du später GitHub oder Microsoft ein, führe `node scripts/setup-login.mjs --detect` aus und starte neu (vor dem Veröffentlichen). Erst dann erscheint der Knopf.

## Prüfen, ob es klappt
1. `node scripts/setup-login.mjs --check` zeigt bei beiden Anmelde-Zeilen **bereit**.
2. Lokal starten (`PLAN.md`, "Lokal starten"), http://localhost:8787/#/signin öffnen: die Knöpfe sind da.
3. Mit Google anmelden. Ohne Einladungscode erscheint "Fast geschafft".
4. Als Besitzer unter **Profil → Verwaltung** annehmen. Die Seite der anderen Person geht von selbst weiter.
5. In Firebase unter **Authentication → Users** steht die Person.

## Freiwillig: GitHub
1. https://github.com/settings/applications/new öffnen. Homepage: deine Website-Adresse. **Authorization callback URL**: die Adresse, die Firebase beim GitHub-Anbieter anzeigt (`https://DEIN-PROJEKT.firebaseapp.com/__/auth/handler`). **Register application**.
   *Warum:* GitHub muss Firebase kennen.
2. **Generate a new client secret**.
   *Warum:* Damit weist Firebase sich bei GitHub aus.
3. Firebase: **Sign-in method → GitHub** → Enable, Client ID und Secret einfügen, **Save**.
   *Warum:* Das Geheimnis bleibt bei Firebase.

## Freiwillig: Microsoft
1. https://entra.microsoft.com (oder portal.azure.com) → **App registrations → New registration**. Kontotypen: **Accounts in any organizational directory and personal Microsoft accounts**. Redirect URI (Web): die Adresse aus Firebase. **Register**.
   *Warum:* Damit sich private und Firmen-Konten anmelden können.
2. **Certificates & secrets → New client secret**, den **Value** kopieren. Ablaufdatum notieren.
   *Warum:* Das Geheimnis läuft ab (höchstens 24 Monate), danach geht Microsoft nicht mehr, bis du ein neues einträgst.
3. Firebase: **Sign-in method → Microsoft** → Enable, **Application (client) ID** und Secret einfügen, **Save**.
   *Warum:* Wie bei GitHub.

Beim ersten Mal kann bei Microsoft (selten bei GitHub) eine Bestätigungs-Mail kommen: Link anklicken, noch einmal anmelden. Wir lassen nur bestätigte Adressen herein.

## Freiwillig: Discord (läuft ohne Firebase)
1. https://discord.com/developers/applications → **New Application** → **OAuth2**.
   *Warum:* Firebase kennt Discord nicht, unser Server macht das selbst.
2. **Redirects → Add Redirect**: `https://DEINE-ADRESSE/api/auth/discord/callback`, speichern.
   *Warum:* Discord schickt nur an bekannte Adressen zurück.
3. Im Ordner `online/worker` beide Werte in die verschlüsselte Cloudflare-Abfrage tippen:
   `npx wrangler secret put DISCORD_CLIENT_ID --config wrangler.prod.toml`
   `npx wrangler secret put DISCORD_CLIENT_SECRET --config wrangler.prod.toml`
   *Warum:* So stehen sie in keiner Datei.

## Kostenlose Grenzen (Spark-Tarif)
| Was | Grenze |
|---|---|
| **Anmelde-Mails (E-Mail-Link)** | **nur 5 pro Tag** (für alle zusammen) |
| Bestätigungs-Mails | 1000 pro Tag |
| Monatlich aktive Nutzer | 50 000 |
| Täglich aktive Nutzer | 3000 |

Der E-Mail-Link reicht also nur für einzelne Fälle. Für die Familie sind Google oder Passkeys der normale Weg. Mehr Mails gibt es erst mit hinterlegter Zahlungsart (Blaze). Quellen: https://firebase.google.com/docs/auth/limits und https://firebase.google.com/pricing

## Häufige Fehler
| Meldung auf der Seite | Ursache und Lösung |
|---|---|
| Keine Anbieter-Knöpfe | Config fehlt: `--check` ausführen, Server neu starten. |
| Diese Adresse ist bei Firebase noch nicht freigegeben | Schritt 6, die genaue Adresse aus der Adresszeile (ohne `https://` und Port). |
| Diese Anmeldung ist noch nicht eingeschaltet | Anbieter unter **Sign-in method** einschalten. |
| Die Anmeldung beim Anbieter hat nicht geklappt | Config falsch kopiert, oder Client-ID/Secret falsch bzw. abgelaufen. |
| Der Browser hat das Anmeldefenster blockiert | Pop-ups für die Seite erlauben. |
| Heute sind keine weiteren Anmelde-Mails möglich | Die 5 pro Tag sind verbraucht. |
| Für diese Adresse nutzt du schon eine andere Anmeldung | Mit der früheren Anmeldung rein, dann in den Einstellungen verknüpfen. |
| `setup-login` sagt "GEHEIMNIS ERKANNT" | Du hast das Falsche kopiert (z. B. eine Dienstkonto-Datei). Dort einen neuen Schlüssel erzeugen und den alten löschen. |
