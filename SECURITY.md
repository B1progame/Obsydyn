# Security policy

## Supported versions

Obsydyn is in beta. Only the **latest release** (including its pre-release builds) receives fixes. Obsydyn updates itself from Settings, Updates.

## Report a vulnerability privately

Please do not open a public issue for a security problem.

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability** (GitHub Security Advisories): https://github.com/B1progame/Obsydyn/security/advisories/new
3. Describe what you found, the Obsydyn version, your operating system, and how to reproduce it. Keep the details in the advisory.

You will get a first answer as soon as one person can read it; Obsydyn is a one-person project, so please allow a few days. A fix is released as a new beta, and you are credited in the advisory if you want to be.

## What counts

Anything that lets someone outside your PC read your data, run something on your PC, or get around a safety you configured. Examples: the update path, the phone controller connection, the built-in browser, handling of PINs and limits, and downloaded helper tools.

Known hardening work is tracked in the [roadmap](ROADMAP.md) under "Safety and trust". You do not need to report items listed there, but a detailed analysis is welcome in a private advisory.

## Not in scope

- Problems that need an attacker to already control your account on the PC.
- Game files, cracks or protections of third-party games. Obsydyn does not read or remove them.
- Missing code signing on the Windows installer, which is known.

## Privacy

Obsydyn sends nothing about you by default. See [Privacy](docs/wiki/Privacy.md) for exactly what it can send.
