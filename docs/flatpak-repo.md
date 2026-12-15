# Flatpak repository and website (GitHub Pages)

Obsydyn publishes a signed Flatpak repository next to the website, so Linux users install once and then
get updates through `flatpak update`, GNOME Software or KDE Discover.

| What | URL |
| --- | --- |
| Website | https://b1progame.github.io/Obsydyn/ |
| ostree repository | https://b1progame.github.io/Obsydyn/repo/ |
| One-click install file | https://b1progame.github.io/Obsydyn/obsydyn.flatpakref |
| Repository file (remote only) | https://b1progame.github.io/Obsydyn/obsydyn.flatpakrepo |
| Public signing key | https://b1progame.github.io/Obsydyn/obsydyn-repo.gpg |

App ID: `dev.obsydyn.app`, branch `master`.

Users install with:

```
flatpak install --user https://b1progame.github.io/Obsydyn/obsydyn.flatpakref
```

The ref adds the `obsydyn` remote by itself. Runtimes come from Flathub.

## How it works

1. `release.yml` builds every release for Windows and Linux. Its `flatpak` job stamps the release
   history into the metainfo (`packaging/flatpak/stamp-releases.sh`), builds the Flatpak and attaches
   `Obsydyn_<version>_x86_64.flatpak` to the GitHub release.
2. When `Release` finishes successfully, `pages.yml` starts. It also runs on every push to `master` that
   touches `site/**`, and by hand (Actions, Pages, Run workflow, optionally with a tag).
3. It builds the website (`npm run build` in `site/` if it has a `package.json`, otherwise `site/` is copied).
4. With the signing key present it downloads the repository that is deployed now (history), imports the
   newest release bundle, signs the commit, regenerates the summary, the appstream data and the static
   deltas, and writes `obsydyn.flatpakrepo` and `obsydyn.flatpakref` with the public key inside.
5. It installs from the new repository once as a test, then deploys everything with `actions/deploy-pages`.

Without the secret `FLATPAK_GPG_PRIVATE_KEY` the workflow prints a warning and deploys only the website.

## One-time setup

Do this once. Use Git Bash (it ships with `gpg`) or any shell that has `gpg` and `gh`, and run `gh auth login` first.

### 1. Create the signing key (no passphrase) and back it up

```bash
mkdir -p "$USERPROFILE/.obsydyn-signing"
cd "$USERPROFILE/.obsydyn-signing"
export GNUPGHOME="$PWD/gnupg"; mkdir -m 700 "$GNUPGHOME"

gpg --batch --pinentry-mode loopback --passphrase '' \
    --quick-generate-key "Obsydyn Flatpak Repository <obsydyn-flatpak@users.noreply.github.com>" rsa4096 sign never

KEYID=$(gpg --list-secret-keys --with-colons | awk -F: '/^fpr/{print $10; exit}')
gpg --armor --export-secret-keys "$KEYID" > obsydyn-flatpak-private.asc
gpg --export "$KEYID" > obsydyn-repo.gpg
echo "$KEYID"
```

The folder `%USERPROFILE%\.obsydyn-signing\` now holds the private key (`obsydyn-flatpak-private.asc`), the
public key and the keyring. Copy the whole folder to a second safe place (not the Git repository, not a public cloud folder).

**Warning:** the key is the identity of the repository. Installed copies only accept updates signed by the
same key. If you lose it, or replace it with a new one, every existing user must remove the remote and install
again (`flatpak remote-delete obsydyn`), and updates stop working until they do. Never commit the private key.

### 2. Put the private key into the repository secrets

```bash
gh secret set FLATPAK_GPG_PRIVATE_KEY --repo B1progame/Obsydyn < "$USERPROFILE/.obsydyn-signing/obsydyn-flatpak-private.asc"
```

PowerShell has no `<`; use
`Get-Content -Raw "$env:USERPROFILE\.obsydyn-signing\obsydyn-flatpak-private.asc" | gh secret set FLATPAK_GPG_PRIVATE_KEY --repo B1progame/Obsydyn`.

### 3. Turn on GitHub Pages with the source "GitHub Actions"

```bash
gh api --method POST repos/B1progame/Obsydyn/pages -f build_type=workflow
# if Pages already exists, switch it instead:
gh api --method PUT repos/B1progame/Obsydyn/pages -f build_type=workflow
```

### 4. First publication

```bash
gh workflow run pages.yml --repo B1progame/Obsydyn
gh run watch --repo B1progame/Obsydyn
```

If no release has a `.flatpak` bundle yet, run `release.yml` for a tag first (Actions, Release, Run workflow,
tag `v0.2.0-beta.22`); `pages.yml` follows by itself. Then check:

```bash
flatpak install --user https://b1progame.github.io/Obsydyn/obsydyn.flatpakref
flatpak remote-ls --user obsydyn
```

## Notes

- The bundles in releases are not signed by the repository key; the workflow signs the imported commit.
  Installing a downloaded `.flatpak` bundle directly works but does not add the update remote. Use the `.flatpakref`.
- The repository only grows. To trim it, delete old commits locally with `ostree prune` on a restored copy; do this rarely.
- The metainfo screenshots point at `https://b1progame.github.io/Obsydyn/assets/screenshots/`. The workflow copies
  `docs/screenshots/*.jpg` there (files the website already ships are not overwritten).
- Check the metadata locally with `appstreamcli validate --no-net packaging/flatpak/dev.obsydyn.app.metainfo.xml`.
