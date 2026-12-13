# Xbox achievements: the Microsoft app (client) ID

Obsydyn signs in to Xbox with the device code flow (`login.microsoftonline.com/consumers/oauth2/v2.0/devicecode`, scope `XboxLive.signin offline_access`), then exchanges the Microsoft token for Xbox tokens (`user.auth.xboxlive.com`, `xsts.auth.xboxlive.com`) and reads `titlehub.xboxlive.com` and `achievements.xboxlive.com`. Microsoft requires an app registration (an Application / client ID) for this. Creating an Azure app registration is creating an account resource, which only the person can do, so Obsydyn ships no ID and has a field for theirs.

## What the person does (shown in Settings, Accounts)

1. portal.azure.com, App registrations, New registration.
2. Name: anything (Obsydyn). Supported account types: personal Microsoft accounts only (or any directory plus personal).
3. Authentication: add a "Mobile and desktop applications" platform with the first suggested redirect address, and turn on "Allow public client flows". The device code flow fails with `AADSTS70002` / `AADSTS7000218` without this; Obsydyn explains it.
4. Copy the Application (client) ID and paste it in Settings. Only a GUID is accepted.

Alternative: an OpenXBL key (xbl.io, free plan about 150 requests an hour), also in Settings.

## Is there a public client ID open-source launchers use?

- OpenXbox's `xbox-webapi-python` says its example uses "the global default client identification by OpenXbox" and tells people to register their own Azure app ("Personal Microsoft accounts only") if they are allowed to (github.com/OpenXbox/xbox-webapi-python README).
- Some launchers and Minecraft tools have used Microsoft first-party IDs (Xbox app, old Minecraft launcher). Those IDs belong to Microsoft products; borrowing them impersonates those apps, can stop working at any time, and is not something Obsydyn should ship. Not used.
- A project-owned registration is the clean answer for a release: the project registers one app (free, no secret needed for a public client) and ships its ID. That is the project owner's choice, in their own Microsoft account; until then the field in Settings is the way.

Status: the code is written to the documented flows and tested for ID validation and error explanations. A full sign-in was not run (no ID available).
