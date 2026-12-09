#!/usr/bin/env bash
# Install Obsydyn on Bazzite (or any Linux) from the AppImage, then open it.
# The first start runs the guide: profiles, family, the family account, automatic sign-in.
#   bash install-bazzite.sh [path/to/Obsydyn.AppImage]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
src="${1:-$(ls -t "$here"/Obsydyn*.AppImage "$HOME"/Downloads/Obsydyn*.AppImage 2>/dev/null | head -n1 || true)}"
if [ -z "$src" ] || [ ! -f "$src" ]; then echo "Obsydyn AppImage not found. Pass its path: bash install-bazzite.sh ~/Downloads/Obsydyn.AppImage"; exit 1; fi

mkdir -p "$HOME/Applications" "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/256x256/apps"
install -m755 "$src" "$HOME/Applications/Obsydyn.AppImage"
[ -f "$here/obsydyn.png" ] && cp "$here/obsydyn.png" "$HOME/.local/share/icons/hicolor/256x256/apps/obsydyn.png"
cat > "$HOME/.local/share/applications/obsydyn.desktop" <<DESK
[Desktop Entry]
Type=Application
Name=Obsydyn
Comment=Console-style game launcher
Exec=$HOME/Applications/Obsydyn.AppImage
Icon=obsydyn
Categories=Game;
DESK
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
echo "Obsydyn is installed. Opening it now."
nohup "$HOME/Applications/Obsydyn.AppImage" >/dev/null 2>&1 &
