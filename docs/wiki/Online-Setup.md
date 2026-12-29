# Obsydyn Online: set up your own server

Deutsch: [Online-Einrichten](Online-Einrichten.md)

Obsydyn Online is a website with friends, chats, photos and videos, stickers, calls, parties with up to five people, four small games, and a way for parents to lock and unlock a child's account. There is no central Obsydyn server. Someone runs one on their own Cloudflare account and decides who gets in. For app version beta 28 and newer (website 0.6.5).

<img src="img/online-start-en.png" alt="The start page" width="80%" />

## Most people only need an invitation

If a friend or someone in your family already runs a server, you set up nothing:

1. Ask them for an invitation (a link, a QR code or a code).
2. Open the link, choose **Create account**, pick a username and confirm with your fingerprint, face or PIN (a passkey). There is no password.
3. If they still have to accept you, wait. The page continues by itself. Done.

You need no Cloudflare account, no terminal and no money. The rest of this page is for the person who **runs** the server.

## What you get and what you do not need

You get your own website (for example `https://hub-example.your-name.workers.dev`), accounts by invitation only, end-to-end encrypted messages and calls, notifications, and you are the owner.

You do not need: your own computer running all day, your own domain, a payment method (unless you choose the optional relay), or Firebase (only for Google and e-mail sign-in).

<img src="img/online-home-en.png" alt="The home screen" width="80%" />

## What it costs

The server fits into Cloudflare's free plan for a family or a group of friends. Figures checked on 24 December 2026; providers change them.

| What | Free per day | Source |
| --- | --- | --- |
| Requests to the server | 100,000, then errors until 00:00 UTC | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Database (D1) | 5 million rows read, 100,000 rows written, 5 GB storage in total | [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) |
| Live connection (Durable Objects) | 100,000 requests, 13,000 GB-seconds; 5 million rows read, 100,000 written, 5 GB storage | [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) |

On the free plan nothing is billed when a limit is reached; requests fail until the next day. One database may hold at most 500 MB ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)). Figures for the database size and the live connection checked on 25 December 2026. Photos and videos use none of this storage: they go straight between the devices.

**The call relay (TURN) is optional.** Calls normally go straight from device to device. Only some mobile, school or office networks do not allow that. Start without it, and add it when a call says "No connection possible" ([Relay](#relay-calls-between-difficult-networks)). If you switch it on:

- Cloudflare asks for a payment method (card or PayPal) when you activate Realtime, and for permission to charge use above the free amount. Nothing is due on that day. (Seen in the Cloudflare dashboard on 24 December 2026.)
- The first 1,000 GB per month are free, then 0.05 US dollars per GB ([pricing](https://developers.cloudflare.com/realtime/sfu/platform/pricing/), [TURN questions](https://developers.cloudflare.com/realtime/turn/faq/), checked 24 December 2026).
- Obsydyn has its own limit of 200 GB per month (`RELAY_GB_LIMIT`). When it is reached, calls only work directly. It is Obsydyn's own count, not a spending cap at Cloudflare.

## What you need

- A free Cloudflare account: [sign up](https://dash.cloudflare.com/sign-up). Switch on two-factor sign-in there.
- **Node.js 22.19 or newer**: [nodejs.org](https://nodejs.org) (take the LTS or Current installer). The Cloudflare tool in this project requires that version.
- The project: on the [releases page](https://github.com/B1progame/Obsydyn/releases) download **Source code (zip)** of beta 28 or newer and unpack it.
- A Windows or Linux computer and about half an hour.

## Step by step

### 1. Open a terminal in the `online` folder

- Windows: open the unpacked folder, open `online`, click into the address bar of Explorer, type `cmd`, press Enter. A black window opens. (Use this window; PowerShell may block `npm` because of its [execution policy](https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_execution_policies).)
- Linux: right-click the `online` folder, "Open in terminal".

Type each command and press Enter. Check Node first:

```
node --version
```

It must show `v22.19.0` or higher.

### Try it on your own computer first (optional, no account)

```
cd web
npm ci
npm run build
cd ../worker
npm ci
npm run migrate:local
npm run dev
```

If it asks whether to go ahead, type `y`. Open `http://localhost:8787`, choose **Create account** and use `dev-bootstrap-invite` as the invite code. Everything stays on this computer. Notifications, Google sign-in and the relay do not work here. Stop it with `Ctrl+C`, then go back with `cd ..`. This test data is not taken over to your server.

### 2. Sign in to Cloudflare

```
cd worker
npm ci
npx wrangler login
cd ..
```

`npm ci` downloads the tools (a minute or two). Lines starting with `npm warn install-scripts` are fine. `npx wrangler login` opens your browser; you click **Allow**. You never type your password into the terminal.

Then, once: open the [Cloudflare dashboard](https://dash.cloudflare.com), go to **Workers & Pages**, and if it asks you to choose a `workers.dev` subdomain, choose one. It becomes part of your address ([about workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)). Use nothing personal.

### 3. Practice run

```
node scripts/setup.mjs --dry-run --lang en
```

It asks the questions (pressing Enter is enough here) and lists every step. It needs no sign-in. Lines starting with `>` are commands it **would** run. It ends with `Dry run finished: nothing was created, saved or sent.`

### 4. Set up for real

```
node scripts/setup.mjs --lang en
```

| The screen asks | Answer |
| --- | --- |
| `Name of your server (your guests see it)` | any name, for example `Example Hub` |
| `Technical name (part of the address, use nothing personal)` | press Enter to keep the random one, like `hub-1a2b3c4d` |
| `Your e-mail for the owner role (...)` | your Google address if you want Google sign-in later, otherwise press Enter |
| `Own domain, e.g. online.example.com (...)` | press Enter |
| `Really put it online now? (yes/no)` | `yes` |
| `TURN key ID (input stays hidden)` | press Enter (no relay) |

It builds the website, creates the database, stores the secrets and publishes. At the end you see:

```
Done. Your site: https://hub-example.your-name.workers.dev
Start code for the first account (shown only now): ...
```

**Write down the address and the start code now.** The address is also in `worker/wrangler.prod.toml`. Keep that file; you need it for every update.

Passkeys are tied to the address. Decide on your own domain **before** anyone creates an account.

## Your owner account

1. Open your address and choose **Create account**.
2. Enter a username, and as **Invite code** the start code.
3. Confirm with fingerprint, face or PIN. You are the owner.

The start code works only while there is no account at all. Lost it before creating the first account? Set a new one (at least 16 characters, make it random):

```
cd worker
npx wrangler secret put BOOTSTRAP_INVITE --config wrangler.prod.toml
```

**Passkeys** are kept by your device or password manager (for example Windows Hello, iCloud Keychain, Google Password Manager). Then go to **Me -> Settings** and create the **Recovery code**. Write it down. Without it and without an already approved device, old messages cannot be read.

A new device must be approved once by one of your other devices: compare the check number, tap **Approve**.

## Google and e-mail sign-in (optional, Firebase)

Firebase only checks who someone is. Accounts and messages stay on your Cloudflare server. You do this yourself, because you accept Google's terms. Button names can change; see Google's guides for [Google sign-in](https://firebase.google.com/docs/auth/web/google-signin) and [e-mail link](https://firebase.google.com/docs/auth/web/email-link-auth) (checked 24 December 2026).

1. Open the [Firebase console](https://console.firebase.google.com), create a project (Google Analytics off).
2. **Authentication -> Get started**.
3. **Sign-in method -> Google -> Enable**, choose a support e-mail, **Save**.
4. **Sign-in method -> Email/Password -> Enable**, also enable **Email link**, **Save**. Obsydyn never shows a password field.
5. **Settings -> Authorised domains -> Add domain**: your address without `https://`, for example `hub-example.your-name.workers.dev`.
6. **Project settings -> General -> Your apps -> `</>`**, give a nickname, **Register app**. Copy the block `const firebaseConfig = { ... };`.
7. In the `online` folder:

```
node scripts/setup-login.mjs --lang en
```

Paste the block and press Enter. It answers `Stored.` and lists what is ready. The four values are public. Never paste a secret.

8. Check, then publish:

```
node scripts/setup-login.mjs --check --lang en
node scripts/setup.mjs --update --lang en
```

All four lines of the check should say `ready`. It cannot check the Firebase console.

**Only 5 e-mail link mails per day** on Firebase's free plan, for everyone together ([limits](https://firebase.google.com/docs/auth/limits), checked 24 December 2026). Use Google or passkeys as the normal way.

If you did not enter your owner e-mail in step 4: `npx wrangler secret put ADMIN_EMAILS --config wrangler.prod.toml` in the `worker` folder. The owner role by e-mail counts only when Google or the e-mail link proved the address.

GitHub, Microsoft and Discord sign-in are also possible; steps in German in [FIREBASE-ANLEITUNG.md](../../online/FIREBASE-ANLEITUNG.md).

## Invitations

**Me -> Administration -> Invitations**. Fill in who it is for, how many people, how many days it is valid, then **Create invitation**. Link, QR code and code are only visible until you close the tab.

**I still have to accept the person** is on by default: the person waits until you tap **Accept** under **Requests**. You can **Revoke** an invitation, and **Block** or **Remove** members.

<img src="img/online-invite-en.png" alt="Invitations" width="80%" />

## iPhone and iPad

1. Open your address in **Safari**, tap **Share**, then **Add to Home Screen**.
2. Open Obsydyn from the Home Screen and sign in again (the web app has its own storage):
   - with your passkey, or
   - **Sign in with another device**: a code appears. Where you are already signed in, open **Me -> Settings -> Connect a device**, enter the code, compare the check number, tap **Connect**. Or tap **Continue in Safari**, connect there and come back.
   - **Sign in with Google** takes the same way through Safari.
3. If asked, approve the new device.
4. **Me -> Settings -> Turn on notifications**, then **Send me a test notification**.

Notifications need iOS or iPadOS 16.4 or newer and the Home Screen app ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), checked 24 December 2026). A call arrives as a notification, not like a phone call.

<img src="img/online-connect-en.png" alt="Settings: connect a device and notifications" width="80%" />

Only confirm a code that you see on your own device right now. Never one that somebody sent you.

## Connect the app on the PC

1. In Obsydyn: **Settings -> Accounts -> Obsydyn Online -> Enter server address**.
2. Type your address, **Check address**, then **Use this server**.
3. **Sign in with account**. A QR code, a web address, a code and a check number appear.
4. Scan the QR code, or open **Connect a device** on the website (signed in) and type the code.
5. Compare the check number, then **Connect**. The code is valid for 10 minutes.

Each profile on the PC links its own account. Only enter server addresses from people you trust.

<img src="img/online-link-en.png" alt="The Connect a device page" width="80%" />

## Calls and party in the PC app

With a connected account (beta 28) the app itself can call. Nothing more to set up on the server.

- **Call** or **Video call**: in **Friends**, open the friend.
- **Party**: open the Control Center, then **Voice party**. Microphone, loudspeaker and push to talk are chosen there.
- A minimized app shows a system notification when somebody calls. A closed app cannot ring. While a game is in front it stays quiet unless you switch on **Call notices over games**.
- If the app says this system cannot make calls (possible on Linux), use the website.

## Obsydyn Lite: without the game launcher

A small program that shows your server in its own window, for chat, calls and screen sharing on a PC that does not need the whole launcher. Windows: the `Obsydyn-Lite_..._x64-installer.exe` from the release (about 2.5 MB, no admin rights). Linux: AppImage (packed as `.tar.gz`), deb, rpm or Flatpak (`dev.obsydyn.lite`), all much larger because they bring their own browser engine.

- **First start:** paste your invitation link or type the address. Only `https://`.
- **Can:** chat, calls, party, camera, screen sharing, notifications, ringing from the tray, mute from the tray, do not disturb, start with the system.
- **Cannot:** start games or manage them. "Sign in with Google" does not work inside it: use **Sign in with another device**. An e-mail sign-in link is pasted under **Menu, Open a link**. On Linux the sound of the computer is not shared. In Steam's game mode there is no tray, so closing quits it.
- It rings only while it is running.

## The four small games

On the website and in Lite open **Play** at the bottom. Nothing to set up, and they work with keyboard, mouse, touch and a controller.

| Game | What it is |
| --- | --- |
| **Orbit** | Hold to dive, let go to rise. From planet to planet. |
| **Flow** | Fly through the light and dodge the crystal. |
| **Wave** | Hold downhill, let go and fly over waves of glass. |
| **Redline** | A jet race over sea, bridges and mountains. |

## Notifications on a computer

**Me -> Settings -> Turn on notifications**, then allow them in the browser.

- **While the website is open** (also minimized or behind another window) messages and calls are shown by the browser itself.
- **When the website is closed** the browser's push service has to wake it. Chrome, Edge and Firefox do that by themselves. **Brave** has it switched off: open `brave://settings/privacy`, switch on **Use Google services for push messaging**, restart Brave, then press **Try again** on the website.
- Without a browser: **Obsydyn Lite** or the Obsydyn app ring as long as they are running.

## Photos and videos

Files go **straight from one device to the other**, never through your server and never through the relay. Both sides must be online at the same time; until then the file waits. Up to 10 at once, photos and GIFs up to 15 MB, videos up to 210 MB each. If both networks block direct connections, the file does not arrive, even with the relay. The file is stored only on the devices, so it is not part of your server backup.

## Parents: lock and unlock from the PC

A child's account is a normal account.

1. Invite the child; they create an account.
2. On the PC, in the child's profile, connect that account (above). A parent confirms with their PIN (**A parent allows it**).
3. In a parent's profile: **Settings -> Profiles -> Online for children**, open the child, **Switch on**.
4. Signed in to the child's account on the website, the child confirms **Yes, these are my parents** (within 10 minutes).
5. Now you can lock and unlock chats, calls and parties there, also at set times. It applies on all the child's devices, in the browser and in the PC app (chat, files, calls and parties). If the PC cannot reach the server, a lock it already knows stays, also after a restart.

You see the name, whether it is locked, and reports the child sends you. You do not see messages or the friend list through this. It is not a replacement for talking with your child, and a child with a second invitation could create a second account.

## Updates and check

1. Download and unpack the new version.
2. Copy your old `online/worker/wrangler.prod.toml` into the new `online/worker` folder.
3. In `online/worker`: `npm ci` (and `npx wrangler login` if asked).
4. In `online`: `node scripts/setup.mjs --update --lang en`, answer `yes`. If it asks for a TURN key, press Enter.

Your data and secrets stay. What is new in a version is shown on the website itself, under **Me -> Settings**.

For later updates of the same folder, `node scripts/deploy.mjs --lang en` does the same without questions (`--dry-run` only checks the package). Then check:

```
node scripts/check-live.mjs https://hub-example.your-name.workers.dev
```

Each line should start with `ok`. It signs in to nothing and changes nothing. It shows that the tested doors are shut, not that there are no flaws.

## Backup

In `online/worker`:

```
npx wrangler d1 export DB --remote --config wrangler.prod.toml --output backup.sql
```

While it runs, the site may not answer for a moment. The file contains account data; messages stay encrypted. Photos and videos are not in it. Keep it and `wrangler.prod.toml` private. Each person should keep their own recovery code.

## Own domain (short)

The domain must already be in your Cloudflare account ([custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/); a domain itself costs money). Enter it at the question `Own domain` during the first set-up. Changing the address later makes existing passkeys unusable.

## Removing everything

In `online/worker`:

```
npx wrangler delete --config wrangler.prod.toml
npx wrangler d1 delete obsydyn-online
```

This cannot be undone. Then delete the Firebase project and the TURN key in their dashboards if you made them.

## Relay: calls between difficult networks

A relay (TURN) passes a call on when two networks do not let the devices reach each other. The call stays end-to-end encrypted, the relay cannot listen. It carries calls and parties, not photos or videos.

Read [What it costs](#what-it-costs) first: Cloudflare wants a payment method for it.

1. Open the [Cloudflare dashboard](https://dash.cloudflare.com), then **Realtime -> TURN**, and create a key. Any name will do.
2. Cloudflare shows a **key ID** and an **API token**. Leave the page open, the token is a secret.
3. In the `online` folder:

```
node scripts/setup-turn.mjs --lang en
```

4. Paste the key ID, press Enter, paste the API token, press Enter. Both stay invisible. The script tries them once at Cloudflare and stores them as secrets of your server only if they work. They are never written to a file.
5. It says `Done. New calls and parties use the relay from now on.` No restart and no update is needed.

**Check it:** call somebody who is on mobile data while you are on Wi-Fi. If the relay is used, the call says **Via relay, still encrypted**. If it does not say so, the call goes directly, which is better still.

**See what it uses:** the owner finds **Call relay this month** in the administration. `RELAY_GB_LIMIT` in `online/worker/wrangler.prod.toml` is Obsydyn's own limit (200 GB); after changing it run `node scripts/setup.mjs --update --lang en`.

**Switch it off:** in `online/worker` run `npx wrangler secret delete TURN_API_TOKEN --config wrangler.prod.toml`, and delete the key in the dashboard.

## Troubleshooting

| Problem | What to do |
| --- | --- |
| `Please sign in first ... npx wrangler login` | Do step 2. |
| `Node.js 22.19 or newer is needed` | Install a newer Node.js, open a new window. |
| `Address not recognised` | Put `RP_ID` (host name only) and `ORIGINS` (with `https://`) into `worker/wrangler.prod.toml`, run `--update`. |
| "Invite code is invalid or already used" | Make a new invitation. The start code only works for the very first account. |
| Code "has expired" | Start again; codes last 10 minutes. |
| "Too many attempts" | Wait a while. |
| "No route" in a party, or "No connection possible" | One network blocks direct connections. Try other Wi-Fi or mobile data, or add the relay. |
| A photo or video stays on "Waiting for ..." | Both devices must be open at the same time. |
| "No direct connection" for a file | Try another network. The relay does not carry files. |
| `npm warn install-scripts` | Harmless, carry on. |
| The PC app does not ring | It must be running (minimized is fine), Do Not Disturb off, the friend not muted. |
| "Notifications while the site is closed" do not work in Brave | See [Notifications on a computer](#notifications-on-a-computer). |
| No notification | On iPhone use the Home Screen app; allow notifications in the system settings; send the test. |
| "Not readable on this device" | That message was sealed before this device existed. Use the recovery code, or read it on the old device. |
| "Today's free allowance is used up" | Wait until 00:00 UTC. |
| No Google button | Run `setup-login.mjs --check`, then `setup.mjs --update`. |
| "Address is not allowed" by Firebase | Add the exact host name to the authorised domains. |
| Too many devices | Remove one under **Me -> Settings**. |

## If you run a server for others

The [license](../../LICENSE) allows a private, non-commercial server for yourself, your family and friends you invite. A public server, or charging for it, needs written permission.

You hold other people's data: names, who is friends with whom, times and sizes, profile pictures. Messages and calls are end-to-end encrypted, but you deliver the website, so people have to trust you. Depending on where you live and whom you invite, legal duties can apply, for example a privacy notice, contact details, how people get their data deleted, rules for children and parental consent, and handling reports. This is not legal advice; find out before you invite strangers or children. Think beforehand what you do with a report about threats or danger to a child (in an emergency call the police).

---

<div align="center"><sub><a href="Home.md">Home</a></sub></div>
