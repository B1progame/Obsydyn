# Ad blocking in Obsydyn's browser

Decision: option (b), with a small YouTube script of our own. Not (a), not (c).

Obsydyn's browser is a Tauri 2 window (WebView2 on Windows, WebKitGTK on Linux). The blockers apply to
the first window and to every pop-up window it opens. "Block ads" is on by default, and every blocker
(EasyList, uBlock filters, EasyPrivacy, YouTube ads) has its own switch.

## What was compared

### (a) WebView2 browser extensions (uBlock Origin Lite)

- WebView2 supports extensions: `AreBrowserExtensionsEnabled` on the environment options, then
  `CoreWebView2Profile.AddBrowserExtension(folder)`. Tauri 2.13 exposes this as
  `WebviewWindowBuilder::browser_extensions_enabled(true)` and `extensions_path(..)` (Windows only).
- Microsoft documents only unpacked extensions from a local folder; the folder must stay in place and
  unchanged (changing files removes the extension from the profile). Extensions with UI load, but have no
  toolbar. The spec does not say which extension APIs work (Manifest V3, `declarativeNetRequest`
  rulesets, scripting). uBlock Origin Lite relies on exactly those, so whether it works is unproven
  and could change with every WebView2 release.
- uBlock Origin Lite is a Manifest V3 build with static rulesets: no list updates between releases,
  no per-list switches or update times that Obsydyn could show, and the YouTube fixes of full uBlock
  Origin (scriptlets) are limited.
- Linux: WebKitGTK has no extension support. This would be Windows only.
- Licence: uBlock Origin and uBO Lite are GPL-3.0. Downloading it for the user's own use is fine, but it
  cannot be bundled into Obsydyn's source-available licence, and its files have to be fetched and unpacked
  at runtime.

Not chosen: unverifiable API coverage, no control over lists and no Linux support.

### (b) Brave's `adblock` engine (adblock-rust) with downloaded lists

- Crate `adblock` 0.13 (crates.io, repository brave/adblock-rust), licence MPL-2.0: file-level copyleft.
  Used unmodified as a dependency, which the licence allows for a differently licensed program; the
  crate's own source stays available on crates.io.
- It parses Adblock Plus syntax (EasyList, EasyPrivacy, uBlock filters), matches a request in microseconds
  and returns element-hiding selectors for a page address.
- WebView2 lets the host see every request before it goes out: `ICoreWebView2::WebResourceRequested` with
  a `*` filter and `COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL`. A matching request is answered with an
  empty 403 response. Tauri gives access to the COM objects through `with_webview`; the `webview2-com`
  version in Cargo.toml has to match the one Tauri uses (0.39).
- Lists are downloaded on first use into the app's local data folder (`ads/<id>.txt`), checked to look
  like a filter list, written atomically, and can be updated from Settings. Nothing third party is in the
  repository, and no binary is committed.

### (c) Both

Doubles the work for little gain and brings the uncertainty of (a) back in.

## YouTube

YouTube's ads are not separate requests that a list can block: they come from the same host as the
video, inside the player's answers (`adPlacements`, `playerAds`, `adSlots`). uBlock Origin handles this
with a scriptlet (`json-prune`); its rules for YouTube are in `uAssets/filters/quick-fixes.txt`.
Those scriptlets need uBlock's own resource files (GPL-3.0), which Obsydyn does not use. Instead
`YOUTUBE_JS` in `ads.rs` is our own code:

1. wraps `JSON.parse`, `Response.json/text` and the XHR `response` getters, and removes the ad keys;
2. wraps `ytInitialPlayerResponse` / `ytInitialData` for the first page;
3. hides ad elements with a constructed style sheet (immune to a page's content security policy);
4. every 400 ms, if the player says an ad is showing, clicks Skip or jumps a short ad to its end.

It runs in every frame, so embedded YouTube players on other sites are covered. It uses the same
approach as the uBlock rule, but YouTube changes its player often: expect to maintain it.
It was tested on synthetic data (see below), not against YouTube's live TV view.

## Licences of the lists

| List | Licence | Notes |
| --- | --- | --- |
| EasyList, EasyPrivacy | GPL-3.0-or-later and CC BY-SA 3.0 (dual) | easylist.to/pages/licence.html. Redistribution needs attribution; Obsydyn only downloads them onto the user's own PC. |
| uBlock filters (uAssets) | repository LICENSE is GPL-3.0 | Downloaded, not redistributed. |

Because the lists are fetched by the user's copy at runtime and not shipped, their licences do not
touch Obsydyn's own. `ads.rs` names each list and its URL; Settings shows names and update times.

## What is and is not covered

- Covered: sub-resources of every page (scripts, images, XHR/fetch, media, fonts, web sockets) in
  WebView2, element hiding for rules tied to a site, YouTube's player data.
- Not covered: page navigations and iframes are never blocked (WebView2 reports iframes as
  "document"); generic element-hiding rules (those without a site) are skipped, which needs the page to
  report its class names back; scriptlets and redirect resources of uBlock; anti-ad-blocker
  detection on some sites.
- Linux (WebKitGTK): only the page-level parts work (element hiding, YouTube script). Network blocking
  would go through WebKit content filters (`WebKitUserContentFilterStore`, JSON from
  `adblock::lists::FilterSet::into_content_blocking`, feature `content-blocking`), reachable through
  `with_webview`. Not implemented: not testable on this machine.

## Sources

- WebView2 extensions: <https://github.com/MicrosoftEdge/WebView2Feedback/blob/main/specs/Extensions.md>,
  <https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2profile7>
- adblock-rust: <https://github.com/brave/adblock-rust>, <https://crates.io/crates/adblock> (MPL-2.0)
- EasyList licence: <https://easylist.to/pages/licence.html>
- uBlock filters: <https://github.com/uBlockOrigin/uAssets> (GPL-3.0), YouTube rules in `filters/quick-fixes.txt`
- uBlock Origin Lite: <https://github.com/uBlockOrigin/uBOL-home>
- Tauri `on_new_window`, `with_webview`, `browser_extensions_enabled`: tauri 2.13 sources, `src/webview/`
