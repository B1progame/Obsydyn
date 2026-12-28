//! Ad blocking for Obsydyn's own browser (see docs/research/adblock.md).
//!
//! - Network requests are matched against filter lists with Brave's `adblock` engine and cancelled
//!   inside WebView2 (`WebResourceRequested`). The lists are downloaded on first use into the data
//!   folder and never shipped with Obsydyn.
//! - On Linux (WebKitGTK) the same lists are turned into WebKit's content-blocking rules, compiled once
//!   by WebKit itself and kept in the data folder.
//! - Page-specific element hiding from the same lists is added as a style sheet after navigation.
//! - YouTube's ads come from the same host as the video, so a small script of our own removes the ad
//!   data from the player's answers (and skips what still gets through).

use adblock::lists::{FilterSet, ParseOptions};
use adblock::request::Request;
use adblock::Engine;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};

/// A filter list Obsydyn can download. `id` is also the file name and the setting key.
pub struct ListDef { pub id: &'static str, pub name: &'static str, pub url: &'static str, pub about: &'static str }

pub const LISTS: [ListDef; 3] = [
    ListDef { id: "easylist", name: "EasyList", url: "https://easylist.to/easylist/easylist.txt", about: "Banners, pop-ups and ad frames on most websites" },
    ListDef { id: "ubo", name: "uBlock filters", url: "https://ublockorigin.github.io/uAssets/filters/filters.txt", about: "Extra ad rules from uBlock Origin, tuned for streaming and video sites" },
    ListDef { id: "easyprivacy", name: "EasyPrivacy", url: "https://easylist.to/easylist/easyprivacy.txt", about: "Trackers and analytics" },
];

/// The blocker that is not a list: ad removal in YouTube's player.
pub const YOUTUBE: &str = "youtube";

#[derive(Serialize)]
pub struct ListInfo { pub id: String, pub name: String, pub about: String, pub updated: Option<u64>, pub bytes: u64 }

fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    let d = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("ads");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

/// What is downloaded, and when it was last updated (seconds since 1970).
pub fn info(app: &AppHandle) -> Vec<ListInfo> {
    let d = dir(app).ok();
    LISTS.iter().map(|l| {
        let m = d.as_ref().and_then(|d| std::fs::metadata(d.join(format!("{}.txt", l.id))).ok());
        let updated = m.as_ref().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|t| t.as_secs());
        ListInfo { id: l.id.into(), name: l.name.into(), about: l.about.into(), updated, bytes: m.map(|m| m.len()).unwrap_or(0) }
    }).collect()
}

/// A downloaded list must look like a filter list, not an error page.
fn plausible(text: &str) -> bool {
    text.len() > 5_000 && text.lines().take(5).any(|l| l.starts_with('!') || l.starts_with("[Adblock"))
}

/// Downloads every list again. Returns how many succeeded; a failed list keeps its older copy.
pub fn update(app: &AppHandle) -> Result<usize, String> {
    use std::io::Read;
    let d = dir(app)?;
    let mut ok = 0;
    let mut last = String::new();
    for l in LISTS.iter() {
        let got = ureq::get(l.url).timeout(std::time::Duration::from_secs(40)).set("User-Agent", "Obsydyn").call().map_err(|e| e.to_string()).and_then(|r| {
            let mut s = String::new();
            r.into_reader().take(40_000_000).read_to_string(&mut s).map_err(|e| e.to_string())?;
            if plausible(&s) { Ok(s) } else { Err(format!("{} sent something that is not a filter list", l.name)) }
        });
        match got {
            Ok(s) => {
                let tmp = d.join(format!("{}.tmp", l.id));
                if std::fs::write(&tmp, s).and_then(|_| std::fs::rename(&tmp, d.join(format!("{}.txt", l.id)))).is_ok() { ok += 1 } else { last = format!("{} could not be saved", l.name) }
            }
            Err(e) => last = e,
        }
    }
    *CACHE.lock().unwrap() = None;
    if ok == 0 { Err(if last.is_empty() { "No list could be downloaded".into() } else { last }) } else { Ok(ok) }
}

type Cached = Option<(String, Arc<Engine>)>;
static CACHE: Mutex<Cached> = Mutex::new(None);

/// The engine for the chosen lists (ids from `LISTS`), built from the downloaded files; kept for the
/// next window. None when nothing is chosen or nothing is downloaded yet.
pub fn engine(app: &AppHandle, ids: &[String]) -> Option<Arc<Engine>> {
    let mut want: Vec<&str> = LISTS.iter().map(|l| l.id).filter(|id| ids.iter().any(|x| x == id)).collect();
    want.sort();
    let key = want.join(",");
    if key.is_empty() { return None }
    if let Some((k, e)) = CACHE.lock().unwrap().as_ref() { if *k == key { return Some(e.clone()) } }
    let d = dir(app).ok()?;
    let texts: Vec<String> = want.iter().filter_map(|id| std::fs::read_to_string(d.join(format!("{id}.txt"))).ok()).collect();
    let e = Arc::new(build(&texts)?);
    *CACHE.lock().unwrap() = Some((key, e.clone()));
    Some(e)
}

pub fn build(texts: &[String]) -> Option<Engine> {
    if texts.is_empty() { return None }
    let mut set = FilterSet::new(false);
    for t in texts { set.add_filter_list(t.clone(), ParseOptions::default()); }
    Some(Engine::new_with_filter_set(set))
}

/// WebView2's resource context, as the engine's request type.
pub fn kind_name(context: i32) -> &'static str {
    // COREWEBVIEW2_WEB_RESOURCE_CONTEXT values
    match context {
        1 => "document", 2 => "stylesheet", 3 => "image", 4 => "media", 5 => "font", 6 => "script",
        7 => "xhr", 8 => "fetch", 11 => "websocket", 14 => "ping", 15 => "csp",
        _ => "other",
    }
}

/// Whether a request should be cancelled. Page navigations are never blocked.
pub fn should_block(e: &Engine, url: &str, source: &str, kind: &str) -> bool {
    if kind == "document" { return false }
    if !(url.starts_with("http://") || url.starts_with("https://") || url.starts_with("ws://") || url.starts_with("wss://")) { return false }
    match Request::new(url, source, kind, "") {
        Ok(r) => e.check_network_request(&r).should_block(),
        Err(_) => false,
    }
}

/// A script that hides the page's ad elements (from the lists' cosmetic rules for this address).
/// Uses a constructed style sheet, which a page's content security policy cannot refuse.
pub fn cosmetic_script(e: &Engine, url: &str) -> String {
    if !(url.starts_with("http://") || url.starts_with("https://")) { return String::new() }
    let r = e.url_cosmetic_resources(url);
    let mut sel: Vec<String> = r.hide_selectors.into_iter().filter(|s| !s.contains('{') && !s.contains('}') && !s.contains('\\') && s.len() < 400).collect();
    if sel.is_empty() { return String::new() }
    sel.sort();
    // chunks, so one selector the engine of the page rejects does not drop all the others
    let css: Vec<String> = sel.chunks(40).map(|c| format!("{}{{display:none!important}}", c.join(","))).collect();
    let css = serde_json::to_string(&css).unwrap_or_else(|_| "[]".into());
    format!(r#"(()=>{{const chunks={css};const go=()=>{{if(!document.documentElement)return setTimeout(go,30);try{{const sh=new CSSStyleSheet();let n=0;for(const c of chunks){{try{{sh.insertRule(c,n);n++}}catch(e){{}}}}document.adoptedStyleSheets=[...document.adoptedStyleSheets.filter(s=>s.__obsAds!==1),Object.assign(sh,{{__obsAds:1}})]}}catch(e){{}}}};go()}})()"#)
}

/// YouTube, its TV view and embedded players. Removes the ad data from what the player is sent (the
/// same approach as uBlock Origin's `json-prune`), hides ad elements, and skips an ad that slips
/// through. Runs in every frame; only acts on YouTube's own hosts.
pub const YOUTUBE_JS: &str = r##"
(() => {
  if (window.__obsYt) return
  if (!window.__obsYtForce && !/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname)) return
  window.__obsYt = true
  const KEYS = ['adPlacements', 'playerAds', 'adSlots', 'legacyImportant']
  const isObj = v => v && typeof v === 'object'
  const prune = o => {
    if (!isObj(o)) return o
    for (const holder of [o, o.playerResponse, o.response && o.response.playerResponse]) {
      if (isObj(holder)) for (const k of KEYS) if (k in holder) { try { delete holder[k] } catch (e) { holder[k] = undefined } }
    }
    return o
  }
  const AD_URL = /\/youtubei\/v1\/(player|get_watch|next|browse)|\/get_video_info/
  // 1. JSON.parse, Response.json: what the player reads
  const parse = JSON.parse
  JSON.parse = function (...a) { return prune(parse.apply(this, a)) }
  const rj = Response.prototype.json
  Response.prototype.json = function () { return rj.call(this).then(prune) }
  // 2. Response.text, XHR: rewritten only for the player's own calls
  const fix = t => { try { const o = parse(t); if (isObj(o)) { prune(o); return JSON.stringify(o) } } catch (e) {} return t }
  const rt = Response.prototype.text
  Response.prototype.text = function () { return AD_URL.test(this.url || '') ? rt.call(this).then(fix) : rt.call(this) }
  const open = XMLHttpRequest.prototype.open
  XMLHttpRequest.prototype.open = function (m, u, ...r) { this.__obsU = String(u); return open.call(this, m, u, ...r) }
  for (const name of ['response', 'responseText']) {
    const d = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, name)
    if (!d || !d.get) continue
    Object.defineProperty(XMLHttpRequest.prototype, name, { ...d, get() {
      const v = d.get.call(this)
      if (!this.__obsU || !AD_URL.test(this.__obsU)) return v
      if (typeof v === 'string') return fix(v)
      if (isObj(v) && this.responseType === 'json') return prune(v)
      return v
    } })
  }
  // 3. the first page's player data
  for (const n of ['ytInitialPlayerResponse', 'ytInitialData']) {
    let val
    try { Object.defineProperty(window, n, { configurable: true, get: () => val, set: v => { val = prune(v) } }) } catch (e) {}
  }
  // 4. elements, and an ad that still plays
  const css = '#masthead-ad,#player-ads,#panels ytd-ads-engagement-panel-content-renderer,ytd-ad-slot-renderer,ytd-in-feed-ad-layout-renderer,ytd-display-ad-renderer,ytd-promoted-sparkles-web-renderer,ytd-banner-promo-renderer,ytd-statement-banner-renderer,.ytp-ad-overlay-container,.ytp-ad-image-overlay,.ytp-paid-content-overlay,.ytd-merch-shelf-renderer{display:none!important}'
  const addCss = () => {
    if (!document.documentElement) return setTimeout(addCss, 30)
    try { const s = new CSSStyleSheet(); s.replaceSync(css); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s] } catch (e) {}
  }
  addCss()
  const SKIP = '.ytp-ad-skip-button,.ytp-ad-skip-button-modern,.ytp-skip-ad-button,button[class*="skip-button"]'
  setInterval(() => {
    const p = document.querySelector('.html5-video-player.ad-showing, .ad-showing, .ad-interrupting, [class*="ad-showing"]')
    if (!p) return
    const skip = document.querySelector(SKIP)
    if (skip) try { skip.click() } catch (e) {}
    const v = document.querySelector('video')
    if (v && isFinite(v.duration) && v.duration > 0 && v.duration < 180) { try { v.muted = true; v.currentTime = v.duration } catch (e) {} }
  }, 400)
})()
"##;

#[cfg(windows)]
pub fn attach(w: &tauri::WebviewWindow, engine: Arc<Engine>) {
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::{take_pwstr, WebResourceRequestedEventHandler};
    use windows::core::{HSTRING, PWSTR};
    let _ = w.with_webview(move |pw| unsafe {
        let Ok(core) = pw.controller().CoreWebView2() else { return };
        let env = pw.environment();
        let core_h = core.clone();
        let handler = WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let req = args.Request()?;
            let mut uri = PWSTR::null();
            req.Uri(&mut uri)?;
            let uri = take_pwstr(uri);
            let mut ctx = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL;
            args.ResourceContext(&mut ctx)?;
            let kind = kind_name(ctx.0);
            if kind == "document" { return Ok(()) }
            let mut src = PWSTR::null();
            let source = if core_h.Source(&mut src).is_ok() { take_pwstr(src) } else { String::new() };
            if should_block(&engine, &uri, &source, kind) {
                let resp = env.CreateWebResourceResponse(None, 403, &HSTRING::from("Blocked"), &HSTRING::from(""))?;
                args.SetResponse(&resp)?;
            }
            Ok(())
        }));
        let mut token = Default::default();
        let _ = core.AddWebResourceRequestedFilter(&HSTRING::from("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL);
        let _ = core.add_WebResourceRequested(&handler, &mut token);
    });
}

/// WebKit takes at most 150 000 rules in one filter: block rules are cut into parts of this size.
#[cfg(any(target_os = "linux", test))]
const PART: usize = 50_000;

/// The lists' network rules as WebKit content-blocking JSON, in parts. Exceptions and "a page itself is never
/// blocked" (as `should_block`) go at the end of every part, since they only reach the rules of their own filter.
/// Element hiding is left to `cosmetic_script`.
#[cfg(any(target_os = "linux", test))]
pub fn webkit_rules(texts: &[String]) -> Vec<String> {
    use adblock::content_blocking::CbType;
    let mut set = FilterSet::new(true);
    for t in texts { set.add_filter_list(t.clone(), ParseOptions::default()); }
    let Ok((rules, _)) = set.into_content_blocking() else { return vec![] };
    let (mut block, mut keep) = (Vec::new(), Vec::new());
    for r in rules {
        let to = match r.action.typ { CbType::Block => &mut block, CbType::IgnorePreviousRules => &mut keep, _ => continue };
        if let Ok(v) = serde_json::to_value(&r) { to.push(v) }
    }
    keep.push(serde_json::json!({"action": {"type": "ignore-previous-rules"}, "trigger": {"url-filter": ".*", "resource-type": ["document"]}}));
    block.chunks(PART).filter_map(|c| serde_json::to_string(&c.iter().chain(keep.iter()).collect::<Vec<_>>()).ok()).collect()
}

#[cfg(target_os = "linux")]
pub fn attach(w: &tauri::WebviewWindow, engine: Arc<Engine>) {
    // the lists this engine was built from
    let Some(ids) = CACHE.lock().unwrap().as_ref().filter(|(_, e)| Arc::ptr_eq(e, &engine)).map(|(k, _)| k.clone()) else { return };
    let Ok(d) = dir(w.app_handle()) else { return };
    webkit::attach(w.clone(), d, ids);
}

#[cfg(target_os = "linux")]
mod webkit {
    use std::ffi::CString;
    use std::path::{Path, PathBuf};
    use webkit2gtk::glib::translate::ToGlibPtr;
    use webkit2gtk::{ffi, gio, glib, WebViewExt};

    /// Which lists, in which state: a new download makes new rules.
    fn stamp(d: &Path, ids: &str) -> String {
        ids.split(',').map(|id| {
            let t = std::fs::metadata(d.join(format!("{id}.txt"))).ok().and_then(|m| m.modified().ok()).and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |t| t.as_secs());
            format!("{id}-{t}")
        }).collect::<Vec<_>>().join("_")
    }

    pub fn attach(w: tauri::WebviewWindow, d: PathBuf, ids: String) {
        std::thread::spawn(move || {
            let all = d.join("webkit");
            let store = all.join(stamp(&d, &ids));
            let ready = store.join("parts");
            let parts: Option<usize> = std::fs::read_to_string(&ready).ok().and_then(|s| s.parse().ok());
            let json: Vec<String> = if parts.is_some() { vec![] } else {
                let texts: Vec<String> = ids.split(',').filter_map(|id| std::fs::read_to_string(d.join(format!("{id}.txt"))).ok()).collect();
                super::webkit_rules(&texts)
            };
            let n = parts.unwrap_or(json.len());
            if n == 0 || std::fs::create_dir_all(&store).is_err() { return }
            if parts.is_none() {
                // rules of older downloads go; the other choices of lists are made again when asked for
                for old in std::fs::read_dir(&all).into_iter().flatten().flatten() { if old.path() != store { let _ = std::fs::remove_dir_all(old.path()); } }
                let _ = std::fs::write(&ready, n.to_string());
            }
            let _ = w.with_webview(move |pw| {
                let view = pw.inner();
                let Some(manager) = view.user_content_manager() else { return };
                let Ok(path) = CString::new(store.to_string_lossy().as_bytes()) else { return };
                unsafe {
                    let filters = ffi::webkit_user_content_filter_store_new(path.as_ptr());
                    for i in 0..n {
                        let Ok(name) = CString::new(format!("obsydyn-{i}")) else { continue };
                        let job = Box::into_raw(Box::new(Job { manager: manager.clone(), ready: ready.clone(), compiled: !json.is_empty() })) as glib::ffi::gpointer;
                        match json.get(i) {
                            Some(j) => {
                                let bytes = glib::Bytes::from(j.as_bytes());
                                ffi::webkit_user_content_filter_store_save(filters, name.as_ptr(), bytes.to_glib_none().0, std::ptr::null_mut(), Some(done), job);
                            }
                            None => ffi::webkit_user_content_filter_store_load(filters, name.as_ptr(), std::ptr::null_mut(), Some(done), job),
                        }
                    }
                    // each running job holds its own reference
                    glib::gobject_ffi::g_object_unref(filters as *mut _);
                }
            });
        });
    }

    struct Job { manager: webkit2gtk::UserContentManager, ready: PathBuf, compiled: bool }

    /// On the main loop, once a part is compiled or read again: it is switched on for this window.
    unsafe extern "C" fn done(source: *mut glib::gobject_ffi::GObject, result: *mut gio::ffi::GAsyncResult, data: glib::ffi::gpointer) {
        let job = Box::from_raw(data as *mut Job);
        let store = source as *mut ffi::WebKitUserContentFilterStore;
        let mut error: *mut glib::ffi::GError = std::ptr::null_mut();
        let filter = if job.compiled { ffi::webkit_user_content_filter_store_save_finish(store, result, &mut error) } else { ffi::webkit_user_content_filter_store_load_finish(store, result, &mut error) };
        if !error.is_null() {
            eprintln!("ad block rules: {}", std::ffi::CStr::from_ptr((*error).message).to_string_lossy());
            glib::ffi::g_error_free(error);
        }
        if filter.is_null() { let _ = std::fs::remove_file(&job.ready); return }
        ffi::webkit_user_content_manager_add_filter(job.manager.to_glib_none().0, filter);
        ffi::webkit_user_content_filter_unref(filter);
    }
}

#[cfg(not(any(windows, target_os = "linux")))]
pub fn attach(_w: &tauri::WebviewWindow, _engine: Arc<Engine>) {}

#[cfg(test)]
mod tests {
    use super::*;

    fn eng() -> Engine {
        build(&["||ads.example.com^\n||tracker.net^$third-party\n@@||ads.example.com/ok.js\nexample.org##.banner\n##.sponsored".to_string()]).unwrap()
    }

    #[test]
    fn blocks_ad_hosts_but_not_pages_or_exceptions() {
        let e = eng();
        assert!(should_block(&e, "https://ads.example.com/x.js", "https://site.com/", "script"));
        assert!(!should_block(&e, "https://ads.example.com/ok.js", "https://site.com/", "script"));
        assert!(!should_block(&e, "https://ads.example.com/", "https://site.com/", "document"));
        assert!(!should_block(&e, "https://site.com/app.js", "https://site.com/", "script"));
        assert!(!should_block(&e, "data:text/plain,hi", "https://site.com/", "image"));
    }

    #[test]
    fn third_party_rules_only_apply_to_other_sites() {
        let e = eng();
        assert!(should_block(&e, "https://tracker.net/p.gif", "https://site.com/", "image"));
        assert!(!should_block(&e, "https://tracker.net/p.gif", "https://tracker.net/", "image"));
    }

    #[test]
    fn element_hiding_is_per_site_and_safe() {
        let e = eng();
        let s = cosmetic_script(&e, "https://example.org/page");
        assert!(s.contains(".banner") && s.contains("display:none!important"));
        assert!(!cosmetic_script(&e, "https://other.com/").contains(".banner"));
        assert!(cosmetic_script(&e, "about:blank").is_empty());
    }

    #[test]
    fn webkit_rules_keep_exceptions_and_pages() {
        let parts = webkit_rules(&["||ads.example.com^\n||tracker.net^$third-party\n@@||ads.example.com/ok.js\n##.sponsored".to_string()]);
        assert_eq!(parts.len(), 1);
        let v: Vec<serde_json::Value> = serde_json::from_str(&parts[0]).unwrap();
        let kinds: Vec<&str> = v.iter().map(|r| r["action"]["type"].as_str().unwrap()).collect();
        assert_eq!(&kinds[..2], ["block", "block"]);
        assert!(kinds[2..].iter().all(|k| *k == "ignore-previous-rules") && kinds.len() >= 4);
        assert_eq!(v.last().unwrap()["trigger"]["resource-type"][0], "document");
        assert!(v.iter().any(|r| r["trigger"]["load-type"][0] == "third-party"));
        assert!(webkit_rules(&[]).is_empty());
    }

    #[test]
    fn resource_contexts_map_to_request_types() {
        assert_eq!(kind_name(1), "document");
        assert_eq!(kind_name(6), "script");
        assert_eq!(kind_name(8), "fetch");
        assert_eq!(kind_name(99), "other");
    }

    #[test]
    fn plausible_lists_only() {
        assert!(!plausible("<html>Not found</html>"));
        assert!(plausible(&format!("! Title: x\n{}", "||a.com^\n".repeat(900))));
    }
}

/// Settings, for the page: the lists with their update time.
#[tauri::command(async)]
pub fn ads_lists(app: AppHandle) -> Vec<ListInfo> { info(&app) }

/// Downloads the lists again. Returns how many were updated.
#[tauri::command]
pub async fn ads_update(app: AppHandle) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || update(&app)).await.map_err(|e| e.to_string())?
}
