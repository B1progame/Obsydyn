# Apple Home

Obsydyn can show up in the Apple Home app as a bridge with one switch per game. Then a game can be started from the Home app, with Siri, in a scene or from an automation.

**Status: tested with a simulated controller, not with real Apple devices.** The protocol was checked against its own test vectors and a program that behaves like a Home app controller (pairing, encrypted session, reading and writing switches). It has not yet been tried with an iPhone, an iPad, a HomePod or an Apple TV. If you try it, please report what happened.

## Turn it on

1. Open Settings, then the "Network and devices" tab, then "Apple Home".
2. Read the notice and press "Turn on" twice. The notice says: devices on your home network can find Obsydyn, whoever has the setup code can pair with it and start the games you chose, and Obsydyn itself sends nothing to the internet.
3. The status line changes from "Starting" to "Running".

## Scan the code

1. In the window, press "Show the code". The code is never shown by itself.
2. On the iPhone or iPad: open the Home app, tap Add accessory, and scan the code. Or choose More options and type the number.
3. The Home app says the accessory is not certified. That is expected: Obsydyn is not an Apple-certified product. Accept it.
4. Hide the code again when you are done. Anyone who sees it can pair.

## Choose games

"Games in the Home app" opens a list of your installed games, with a search and "All" and "None". Each game you switch on becomes a switch in the Home app. Two more options:

- "Show new games automatically": games you install later appear by themselves.
- "Show the Obsydyn switch": one extra switch that brings Obsydyn to the front.

Other options: "Show which game is running" makes a game's switch follow the real state. "Turning a switch off closes the game" lets the Home app ask a game to close normally, like closing its window. It is off by default, and unsaved progress is not guaranteed to survive.

Starting a game goes through the normal start of Obsydyn, so profile rules such as bedtime, approval and daily time apply. A refused start puts the switch back to off.

## Siri and scenes

Once a game is a switch in the Home app, you can rename it there, put it in a room, and use it like any other switch: "Hey Siri, turn on Hollow Skies", a scene ("Movie night" starts a game and dims the lights), or an automation. Siri and automations from outside the house need a home hub (a HomePod or Apple TV). That is Apple's rule, not Obsydyn's.

## Reset

- "Remove" on a device forgets that one device.
- "Reset pairing" forgets every device. The same code can pair again.
- "New code" makes new keys and a new code. The Home app sees it as a new bridge, and you pair again.

Each of these needs a second press: the button changes to "Confirm".

## Network

- The iPhone or iPad and the PC must be on the same network. A guest network that separates devices will not work.
- Obsydyn announces itself with mDNS (`_hap._tcp`) and listens on a TCP port (47811, or another free one if that is taken). On Windows the firewall may ask the first time: allow Obsydyn on private networks. If you refused, Obsydyn still shows "Running", because opening the port works, but the iPhone cannot reach it and the Home app does not find Obsydyn. In that case allow Obsydyn on private networks in the Windows firewall settings. The window shows this hint under the code while nothing is paired. The status line shows an error only when the system refuses to open the port at all.
- The Flatpak build already has network access.
- Obsydyn itself sends nothing to the internet. If you have an Apple home hub (HomePod or Apple TV), Apple's own Home setup can allow access from outside the house; that is a Home app setting, not something Obsydyn does.

## Limits

- The PC must be on, and Obsydyn must be running. Otherwise the switches show "No Response" in the Home app.
- A HomeKit bridge can hold at most 149 switches. With the Obsydyn switch on, 148 games fit. The window shows a note when the limit is reached.
- The bridge is not certified by Apple and has no Apple hardware authentication, so some Home app versions show the notice mentioned above.

## Play for a set time, by voice (Siri, Google Home)
"Hey Siri, play Portal for 20 minutes." Apple Home switches have no time, so this uses a Shortcut that calls Obsydyn's local API. After the time the game closes and the console locks until a parent code.

Before you start: in Settings, Local API, switch the API on for the home network and copy the token. Make a parent PIN in Settings, Family: without one nothing can lock. The API listens on port 47810 of the PC. Every request needs the token (`Authorization: Bearer <token>` or `?token=`), and a web page can never call it.

Siri Shortcut, once:
1. Open the Shortcuts app, tap +, name the shortcut "Play game".
2. Add "Ask for Input" (Text), question "Which game?". Add a second one (Number), question "How many minutes?".
3. Add "Get Contents of URL". URL: `http://<PC address>:47810/play?game=` then the first answer, then `&minutes=` then the second answer. Method POST. Add the header `Authorization` with the value `Bearer ` and your token.
4. Say "Hey Siri, Play game" and answer the two questions. For one fixed game, make a shortcut named "Play Portal for 20 minutes" with the game and minutes typed into the URL and no questions.
5. Add a second shortcut "Stop the game" with the URL `http://<PC address>:47810/stop`, method POST.

What the PC does: the game name may be a part of the title if only one game fits (otherwise the answer is "more than one game fits"). The clock starts when the game has really started. The child gets a warning 5 minutes and 1 minute before the end, then the game is asked to close, and ended 30 seconds later if it does not. Then Obsydyn locks: games are refused until the parent PIN, or a time code from a parent, is entered. While the console is locked `/play` answers "locked", so nobody can start again by voice. `GET /kid` shows the lock, the running time and the open codes.

Use your own voice only: in the Home app, Siri, "Recognise My Voice" for the HomePod, so a child cannot run the shortcut with a spoken sentence.

Google Home: Google Assistant routines cannot call a private address on their own. Use Home Assistant (it can call the same `/play` address from a script and Google Home can run that script), or Tasker on an Android phone. Obsydyn does not need anything else.

Wake the PC: see "Wake-up" below.

## Wake-up
By controller: Obsydyn cannot switch this on for you, and never does. Open Settings, Time codes, Voice and wake-up and press "Open Device Manager". Open Bluetooth, double-click your adapter, Power Management, tick "Allow this device to wake the computer". The PS button then wakes the PC from sleep. From a full shutdown Bluetooth cannot wake a PC. Some PCs also need a BIOS option such as "Wake on USB". The screen shows whether Windows lists a Bluetooth device as able to wake.

By voice or phone: Wake-on-LAN. In the BIOS switch on "Wake on LAN" (or "Power on by PCI-E"). In Device Manager, open the network adapter, Advanced, "Wake on Magic Packet" Enabled, and under Power Management tick "Allow this device to wake the computer" and "Only allow a magic packet". Switch off "Fast startup" in the power options. Use a cable: over Wi-Fi it works on very few PCs. The screen lists your adapters, their addresses and whether Wake on Magic Packet is on.

A sleeping PC cannot serve its own phone page, so the magic packet must come from a device that stays on: the router, Home Assistant, or a second PC or Steam Deck with Obsydyn on. On that one, save this PC's address ("PC to wake"). Its phone page then shows a "Wake the PC" button for the family manager, and `POST /wake` with the token sends the packet, so a Siri Shortcut can use it. Apple Shortcuts cannot send a magic packet itself.
