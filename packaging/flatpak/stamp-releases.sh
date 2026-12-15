#!/usr/bin/env bash
# Rewrites the <releases> block of the metainfo from the git tags, so the software center
# shows the real version history. Run it before flatpak-builder (release.yml does).
#   stamp-releases.sh <metainfo.xml>
set -euo pipefail
file=$1
git config --global --add safe.directory "$PWD" 2>/dev/null || true
tmp=$(mktemp)
{
  echo "  <releases>"
  git tag --list 'v*' --sort=-version:refname | head -15 | while read -r tag; do
    version=${tag#v}; version=${version/-/\~}
    date=$(git log -1 --format=%cs "$tag")
    type=stable; case "$tag" in *-*) type=development;; esac
    echo "    <release version=\"$version\" date=\"$date\" type=\"$type\">"
    echo "      <url type=\"details\">https://github.com/B1progame/Obsydyn/releases/tag/$tag</url>"
    echo "    </release>"
  done
  echo "  </releases>"
} > "$tmp"
if [ "$(grep -c '<release ' "$tmp")" -eq 0 ]; then echo "no release tags found, keeping the metainfo as it is" >&2; exit 0; fi
awk -v block="$tmp" '
  /<releases>/ { while ((getline line < block) > 0) print line; skip=1 }
  !skip { print }
  /<\/releases>/ { skip=0 }
' "$file" > "$file.new"
mv "$file.new" "$file"
