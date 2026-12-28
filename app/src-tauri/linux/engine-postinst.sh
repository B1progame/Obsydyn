#!/bin/sh
# The call engine (Chromium) keeps its sandbox on every system through this small helper, as Google Chrome and
# other Electron programs install it: owned by root, mode 4755. Without it, systems that forbid unprivileged user
# namespaces (Ubuntu 23.10 and newer) cannot start the engine. The sandbox is never switched off.
f=/usr/lib/Obsydyn/engine/chrome-sandbox
if [ -f "$f" ]; then
  chown root:root /usr/lib/Obsydyn/engine/chrome-sandbox
  chmod 4755 /usr/lib/Obsydyn/engine/chrome-sandbox
fi
exit 0
