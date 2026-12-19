# Google Home

**Status: the configuration is generated and checked by tests, but it has not been tried with a real Google Home or Home Assistant.**

Google Home cannot call Obsydyn directly. Google offers no keyless way for a Google Home routine to send a web request to a PC, and a custom Google smart home action needs a Google Cloud project, which is not something Obsydyn can ship. So the path goes through Home Assistant, a free program for the home network. If you only have an iPhone or an Apple Home, use the Apple Home guide instead.

## What you need
- Obsydyn on the PC, with "Home network" turned on under Settings, Network and devices, Local API. Anyone on your network who has the token can start games, so use it only on a network you trust.
- Home Assistant running on the same network (a Raspberry Pi, a mini PC or a container).
- Either Home Assistant Cloud (paid, one switch for Google) or the manual Google Assistant integration (free, needs a Google Cloud project; follow the Home Assistant documentation for it).

## Steps
1. In Obsydyn open Settings, Network and devices. Press "Copy for Home Assistant". The text holds the address of the PC and a placeholder for the token. The token is never copied.
2. Paste the text into the Home Assistant configuration (configuration.yaml or a package file).
3. In secrets.yaml add one line with the token from Obsydyn ("API token"): `obsydyn_token_header: Bearer <token>`.
4. In the pasted text change "YOUR GAME NAME" and the alias of the play script. Copy the script once per game or length you want.
5. Restart Home Assistant. Check the scripts under Settings, Automations and scenes, Scripts, and run one. The game starts for the time you set.
6. Expose the scripts to Google: with Home Assistant Cloud, open Settings, Home Assistant Cloud, Google Assistant, and switch the scripts on. With the manual integration, list them in the `google_assistant` entity config.
7. In the Google Home app the scripts appear as scenes. Say "Hey Google, activate Play my game", or use them in a routine.

## Finding the PC
While the home network option is on, Obsydyn announces itself on the network as `_obsydyn._tcp` (mDNS) with the port. Tools that browse mDNS can find it. Home Assistant does not use this by itself; you still need the address in the pasted text. Give the PC a fixed address in your router so the address stays the same.

## Time and codes
`/play` gives the game a set time, then a child needs a time code, as with Siri. The same /stop, /kid and /wake requests exist. See local-api.md.

## Privacy
Nothing leaves your home network except what Home Assistant Cloud or the Google Assistant integration sends to Google for the voice command. Obsydyn itself sends nothing to the internet.
