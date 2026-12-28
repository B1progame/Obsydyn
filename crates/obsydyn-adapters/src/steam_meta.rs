//! Read-only readers for two of Steam's own local files, for the game page:
//! `steamapps/workshop/appworkshop_<appid>.acf` (what Workshop items are installed) and
//! `appcache/appinfo.vdf` (the launch entries the developer shipped). Nothing here writes.
use std::fs;
use std::path::Path;

/// A value in Valve's key-value formats, text or binary.
#[derive(Debug, Clone, PartialEq)]
pub enum Kv {
    Obj(Vec<(String, Kv)>),
    Str(String),
    Int(i64),
}

impl Kv {
    pub fn get(&self, key: &str) -> Option<&Kv> {
        match self {
            Kv::Obj(v) => v.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v),
            _ => None,
        }
    }
    pub fn text(&self) -> Option<String> {
        match self {
            Kv::Str(s) => Some(s.clone()),
            Kv::Int(i) => Some(i.to_string()),
            Kv::Obj(_) => None,
        }
    }
    pub fn num(&self) -> Option<i64> {
        match self {
            Kv::Int(i) => Some(*i),
            Kv::Str(s) => s.trim().parse().ok(),
            Kv::Obj(_) => None,
        }
    }
    fn s(&self, key: &str) -> String {
        self.get(key).and_then(|v| v.text()).unwrap_or_default()
    }
    fn n(&self, key: &str) -> i64 {
        self.get(key).and_then(|v| v.num()).unwrap_or(0)
    }
}

/// Valve's text key-value format (`"key" "value"` and `"key" { ... }`), as in .acf files.
pub fn parse_kv_text(text: &str) -> Kv {
    fn token(it: &mut std::iter::Peekable<std::str::Chars>) -> Option<String> {
        let mut t = String::new();
        loop {
            match it.next()? {
                '\\' => { if let Some(n) = it.next() { t.push(match n { 'n' => '\n', 't' => '\t', o => o }) } }
                '"' => return Some(t),
                c => t.push(c),
            }
        }
    }
    fn block(it: &mut std::iter::Peekable<std::str::Chars>, depth: usize) -> Vec<(String, Kv)> {
        let mut out = Vec::new();
        let mut key: Option<String> = None;
        while let Some(c) = it.next() {
            match c {
                '"' => {
                    let Some(t) = token(it) else { break };
                    match key.take() {
                        None => key = Some(t),
                        Some(k) => out.push((k, Kv::Str(t))),
                    }
                }
                '{' if depth < 32 => {
                    let k = key.take().unwrap_or_default();
                    out.push((k, Kv::Obj(block(it, depth + 1))));
                }
                '}' => break,
                '/' if it.peek() == Some(&'/') => { while it.next_if(|c| *c != '\n').is_some() {} }
                _ => {}
            }
        }
        out
    }
    Kv::Obj(block(&mut text.chars().peekable(), 0))
}

// ---------------------------------------------------------------- Workshop

#[derive(Debug, Clone, PartialEq, Default)]
pub struct WorkshopItem {
    pub id: String,
    pub size: u64,
    pub updated: u64,
    /// Steam knows a newer version than the installed one
    pub pending: bool,
}

#[derive(Debug, Clone, PartialEq, Default)]
pub struct WorkshopState {
    pub size_on_disk: u64,
    pub last_updated: u64,
    /// Steam still has Workshop downloads for this game to do (`NeedsDownload` / `NeedsUpdate`)
    pub needs_download: bool,
    pub needs_update: bool,
    pub items: Vec<WorkshopItem>,
}

/// An `appworkshop_<appid>.acf`: the installed items with size and update time, and whether Steam
/// has something left to download or update.
pub fn parse_workshop_acf(text: &str) -> Option<WorkshopState> {
    let root = parse_kv_text(text);
    let st = root.get("AppWorkshop")?;
    let details = st.get("WorkshopItemDetails");
    let mut items = Vec::new();
    if let Some(Kv::Obj(v)) = st.get("WorkshopItemsInstalled") {
        for (id, it) in v {
            if id.is_empty() || !id.chars().all(|c| c.is_ascii_digit()) { continue }
            let d = details.and_then(|d| d.get(id));
            // a newer manifest than the installed one: Steam has an update waiting
            let pending = d.is_some_and(|d| { let l = d.s("latest_manifest"); !l.is_empty() && l != "0" && l != it.s("manifest") });
            items.push(WorkshopItem { id: id.clone(), size: it.n("size").max(0) as u64, updated: it.n("timeupdated").max(0) as u64, pending });
        }
    }
    // subscribed but not installed yet: listed in the details only
    if let Some(Kv::Obj(v)) = details {
        for (id, d) in v {
            if items.iter().any(|i| &i.id == id) || id.is_empty() || !id.chars().all(|c| c.is_ascii_digit()) { continue }
            items.push(WorkshopItem { id: id.clone(), size: 0, updated: d.n("latest_timeupdated").max(0) as u64, pending: true });
        }
    }
    Some(WorkshopState {
        size_on_disk: st.n("SizeOnDisk").max(0) as u64,
        last_updated: st.n("TimeLastUpdated").max(0) as u64,
        needs_download: st.n("NeedsDownload") != 0,
        needs_update: st.n("NeedsUpdate") != 0,
        items,
    })
}

/// Reads `<steamapps>/workshop/appworkshop_<appid>.acf` of one library.
pub fn read_workshop(steamapps: &Path, appid: &str) -> Option<WorkshopState> {
    let text = fs::read_to_string(steamapps.join("workshop").join(format!("appworkshop_{appid}.acf"))).ok()?;
    parse_workshop_acf(&text)
}

// ---------------------------------------------------------------- appinfo.vdf

/// One entry of an app's `config/launch` list, as the developer shipped it.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct LaunchEntry {
    /// the key in the list ("0", "1", ...)
    pub key: String,
    pub executable: String,
    pub arguments: String,
    pub description: String,
    /// the description in each language the developer gave ("english", "german", ...)
    pub description_loc: Vec<(String, String)>,
    /// "default", "option1", "vr", "none", ...
    pub kind: String,
    pub oslist: String,
    pub osarch: String,
    /// only for people on this beta branch
    pub betakey: String,
    /// only for people who own this DLC
    pub ownsdlc: String,
    pub workingdir: String,
}

struct Cur<'a> {
    d: &'a [u8],
    p: usize,
}
impl<'a> Cur<'a> {
    fn u8(&mut self) -> Option<u8> { let v = *self.d.get(self.p)?; self.p += 1; Some(v) }
    fn take(&mut self, n: usize) -> Option<&'a [u8]> { let s = self.d.get(self.p..self.p.checked_add(n)?)?; self.p += n; Some(s) }
    fn u32(&mut self) -> Option<u32> { Some(u32::from_le_bytes(self.take(4)?.try_into().ok()?)) }
    fn u64(&mut self) -> Option<u64> { Some(u64::from_le_bytes(self.take(8)?.try_into().ok()?)) }
    fn cstr(&mut self) -> Option<String> {
        let rest = self.d.get(self.p..)?;
        let n = rest.iter().position(|b| *b == 0)?;
        let s = String::from_utf8_lossy(&rest[..n]).into_owned();
        self.p += n + 1;
        Some(s)
    }
}

/// Binary key-value data. Keys are inline C strings (appinfo versions 0x27, 0x28) or indexes into
/// the file's string table (0x29).
fn binary_obj(c: &mut Cur, table: Option<&[String]>, depth: usize) -> Option<Vec<(String, Kv)>> {
    if depth > 32 { return None }
    let mut out = Vec::new();
    loop {
        let t = c.u8()?;
        if t == 8 { return Some(out) }
        let key = match table {
            Some(tb) => tb.get(c.u32()? as usize)?.clone(),
            None => c.cstr()?,
        };
        let v = match t {
            0 => Kv::Obj(binary_obj(c, table, depth + 1)?),
            1 => Kv::Str(c.cstr()?),
            2 => Kv::Int(c.u32()? as i32 as i64),
            3 | 4 | 6 => { c.take(4)?; Kv::Int(0) }
            5 => { loop { let b = c.take(2)?; if b == [0, 0] { break } } Kv::Str(String::new()) }
            7 => Kv::Int(c.u64()? as i64),
            10 => Kv::Int(c.u64()? as i64),
            _ => return None,
        };
        out.push((key, v));
    }
}

pub const APPINFO_V27: u32 = 0x0756_4427;
pub const APPINFO_V28: u32 = 0x0756_4428;
pub const APPINFO_V29: u32 = 0x0756_4429;
/// one file of the split app info in `appcache/appinfo/`
pub const APPINFO_SHARD: u32 = 0x0756_442A;

/// The whole `appinfo` tree of one app out of the bytes of `appinfo.vdf`. See `appinfo_apps`.
pub fn appinfo_app(data: &[u8], appid: u32) -> Result<Option<Kv>, String> {
    Ok(appinfo_apps(data, &[appid])?.into_iter().next().map(|(_, k)| k))
}

/// The `appinfo` trees of several apps in one pass over the bytes of `appinfo.vdf`. Layouts (little endian):
/// - header: magic u32, universe u32; v29 adds the string table offset (u64)
/// - per app: appid u32 (0 ends the list), size u32, then `size` bytes: state u32, last updated
///   u32, PICS token u64, SHA-1 of the text (20), change number u32, and from v28 the SHA-1 of the
///   binary data (20), then the binary key-value data
/// - v29 string table at that offset: count u32 and C strings; keys in the data are indexes into it
pub fn appinfo_apps(data: &[u8], wanted: &[u32]) -> Result<Vec<(u32, Kv)>, String> {
    let mut c = Cur { d: data, p: 0 };
    let magic = c.u32().ok_or("empty file")?;
    if magic == APPINFO_SHARD { return shard_apps(data, wanted) }
    if !matches!(magic, APPINFO_V27 | APPINFO_V28 | APPINFO_V29) {
        return Err(format!("appinfo version {:#x} is not supported", magic));
    }
    c.u32().ok_or("short file")?; // universe
    let mut table: Option<Vec<String>> = None;
    if magic == APPINFO_V29 {
        let off = c.u64().ok_or("short file")? as usize;
        let mut t = Cur { d: data, p: off };
        let n = t.u32().ok_or("bad string table")? as usize;
        let mut v = Vec::with_capacity(n.min(1 << 20));
        for _ in 0..n { v.push(t.cstr().ok_or("bad string table")?) }
        table = Some(v);
    }
    let fixed = if magic == APPINFO_V27 { 4 + 4 + 8 + 20 + 4 } else { 4 + 4 + 8 + 20 + 4 + 20 };
    let mut out = Vec::new();
    loop {
        let id = c.u32().ok_or("short file")?;
        if id == 0 { return Ok(out) }
        let size = c.u32().ok_or("short file")? as usize;
        let body = c.take(size).ok_or("short file")?;
        if !wanted.contains(&id) { continue }
        if size < fixed { return Err("bad entry".into()) }
        let mut b = Cur { d: &body[fixed..], p: 0 };
        let root = binary_obj(&mut b, table.as_deref(), 0).ok_or("bad data")?;
        out.push((id, Kv::Obj(root)));
        if out.len() == wanted.len() { return Ok(out) }
    }
}

/// One file of the newer split app info, `appcache/appinfo/appinfo_XX.vdf` (little endian):
/// - header (44 bytes): magic, universe, file number, file count, app count, app table size, string
///   count, string table size, data size (u32 each), 8 more bytes
/// - app table, 80 bytes per app: appid u32, offset into the data u32, size u32, further facts
/// - string table (C strings), then the data: per app a SHA-1 (20) and the binary key-value data
fn shard_apps(data: &[u8], wanted: &[u32]) -> Result<Vec<(u32, Kv)>, String> {
    let at = |p: usize| Cur { d: data, p }.u32().map(|v| v as usize).ok_or("short file");
    let (count, apps, strings) = (at(16)?, at(20)?, at(28)?);
    let strings_at = 44usize.checked_add(apps).ok_or("short file")?;
    let data_at = strings_at.checked_add(strings).ok_or("short file")?;
    if count.checked_mul(80) != Some(apps) || data_at > data.len() { return Err("bad entry".into()) }
    let mut t = Cur { d: &data[strings_at..data_at], p: 0 };
    let mut table = Vec::new();
    while let Some(s) = t.cstr() { table.push(s) }
    let mut out = Vec::new();
    for i in 0..count {
        let id = at(44 + i * 80)? as u32;
        if !wanted.contains(&id) { continue }
        let (off, size) = (at(44 + i * 80 + 4)?, at(44 + i * 80 + 8)?);
        let body = Cur { d: data, p: data_at.saturating_add(off) }.take(size).ok_or("short file")?;
        // an app Steam has only a token for carries no readable data: leave it out
        let Some(root) = body.get(20..).and_then(|d| binary_obj(&mut Cur { d, p: 0 }, Some(&table), 0)) else { continue };
        out.push((id, Kv::Obj(root)));
    }
    Ok(out)
}

/// Where this Steam installation keeps its app info: the folder of newer versions, else the one file.
pub fn appinfo_path(steam_root: &Path) -> Option<std::path::PathBuf> {
    let cache = steam_root.join("appcache");
    let dir = cache.join("appinfo");
    if dir.join("appinfo_00.vdf").is_file() { return Some(dir) }
    Some(cache.join("appinfo.vdf")).filter(|p| p.is_file())
}

/// The trees of several apps from what `appinfo_path` found (read-only).
pub fn read_apps(path: &Path, wanted: &[u32]) -> Result<Vec<(u32, Kv)>, String> {
    if !path.is_dir() { return appinfo_apps(&fs::read(path).map_err(|e| e.to_string())?, wanted) }
    let mut out = Vec::new();
    for f in fs::read_dir(path).map_err(|e| e.to_string())?.flatten() {
        let name = f.file_name().to_string_lossy().to_lowercase();
        if !name.starts_with("appinfo_") || !name.ends_with(".vdf") { continue }
        // one file that Steam is rewriting must not hide the others
        if let Ok(found) = fs::read(f.path()).map_err(|e| e.to_string()).and_then(|d| appinfo_apps(&d, wanted)) { out.extend(found) }
    }
    Ok(out)
}

/// What Steam's app info says about controllers for one app.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ControllerInfo {
    /// `common/controller_support`: "full", "partial" or empty
    pub support: String,
    /// the developer ships a Steam Input action manifest or marks the game as native Steam controller (it uses the Steam Input API)
    pub input_manifest: bool,
}

/// The controller facts of an app tree. Read-only.
pub fn controller_info(app: &Kv) -> ControllerInfo {
    let root = app.get("appinfo").unwrap_or(app);
    let support = root.get("common").map(|c| c.s("controller_support")).unwrap_or_default().to_lowercase();
    let cfg = root.get("config");
    // `steaminputmanifestpath`: an Input Action Manifest; `nativesteamcontroller`: the game says it speaks Steam's controller API itself
    let input_manifest = cfg.map(|c| !c.s("steaminputmanifestpath").is_empty() || c.n("nativesteamcontroller") == 1).unwrap_or(false);
    ControllerInfo { support, input_manifest }
}

/// The controller facts of several apps from `appinfo.vdf` (read-only), by app id.
pub fn read_controller_info(appinfo_vdf: &Path, appids: &[u32]) -> Result<Vec<(u32, ControllerInfo)>, String> {
    Ok(read_apps(appinfo_vdf, appids)?.into_iter().map(|(id, k)| (id, controller_info(&k))).collect())
}

fn entry_of(k: &str, v: &Kv) -> LaunchEntry {
    let cfg = v.get("config");
    let mut loc = Vec::new();
    if let Some(Kv::Obj(l)) = v.get("description_loc") {
        for (lang, d) in l { if let Some(t) = d.text() { loc.push((lang.clone(), t)) } }
    }
    let c = |key: &str| cfg.map(|c| c.s(key)).unwrap_or_default();
    LaunchEntry {
        key: k.to_string(),
        executable: v.s("executable"),
        arguments: v.s("arguments"),
        description: v.s("description"),
        description_loc: loc,
        kind: v.s("type"),
        oslist: c("oslist"),
        osarch: c("osarch"),
        betakey: c("betakey"),
        ownsdlc: c("ownsdlc"),
        workingdir: v.s("workingdir"),
    }
}

/// The launch entries (`appinfo/config/launch`) of an app, in the order Steam keeps them.
pub fn launch_entries(app: &Kv) -> Vec<LaunchEntry> {
    let launch = app.get("appinfo").unwrap_or(app).get("config").and_then(|c| c.get("launch"));
    let Some(Kv::Obj(v)) = launch else { return Vec::new() };
    let mut out: Vec<LaunchEntry> = v.iter().filter(|(_, e)| matches!(e, Kv::Obj(_))).map(|(k, e)| entry_of(k, e)).collect();
    out.sort_by_key(|e| e.key.parse::<u32>().unwrap_or(u32::MAX));
    out
}

/// Reads one app's launch entries from `appinfo.vdf` (read-only).
pub fn read_launch_entries(appinfo_vdf: &Path, appid: &str) -> Result<Vec<LaunchEntry>, String> {
    let id: u32 = appid.parse().map_err(|_| "bad app id".to_string())?;
    Ok(read_apps(appinfo_vdf, &[id])?.first().map(|(_, a)| launch_entries(a)).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    const ACF: &str = "\"AppWorkshop\"\n{\n\t\"appid\"\t\t\"255710\"\n\t\"SizeOnDisk\"\t\t\"1000\"\n\t\"NeedsUpdate\"\t\t\"0\"\n\t\"NeedsDownload\"\t\t\"1\"\n\t\"TimeLastUpdated\"\t\t\"1797023735\"\n\t\"WorkshopItemsInstalled\"\n\t{\n\t\t\"445589127\"\n\t\t{\n\t\t\t\"size\"\t\t\"45056\"\n\t\t\t\"timeupdated\"\t\t\"1634739348\"\n\t\t\t\"manifest\"\t\t\"111\"\n\t\t}\n\t\t\"502750307\"\n\t\t{\n\t\t\t\"size\"\t\t\"900\"\n\t\t\t\"timeupdated\"\t\t\"1679485086\"\n\t\t\t\"manifest\"\t\t\"222\"\n\t\t}\n\t}\n\t\"WorkshopItemDetails\"\n\t{\n\t\t\"445589127\"\n\t\t{\n\t\t\t\"manifest\"\t\t\"111\"\n\t\t\t\"latest_manifest\"\t\t\"111\"\n\t\t}\n\t\t\"502750307\"\n\t\t{\n\t\t\t\"manifest\"\t\t\"222\"\n\t\t\t\"latest_manifest\"\t\t\"333\"\n\t\t}\n\t\t\"999\"\n\t\t{\n\t\t\t\"latest_timeupdated\"\t\t\"5\"\n\t\t}\n\t}\n}\n";

    #[test]
    fn workshop_acf_items_sizes_and_pending() {
        let w = parse_workshop_acf(ACF).unwrap();
        assert_eq!(w.size_on_disk, 1000);
        assert!(w.needs_download && !w.needs_update);
        assert_eq!(w.last_updated, 1797023735);
        assert_eq!(w.items.len(), 3);
        assert_eq!(w.items[0], WorkshopItem { id: "445589127".into(), size: 45056, updated: 1634739348, pending: false });
        assert!(w.items[1].pending, "newer manifest than the installed one");
        assert_eq!(w.items[2].id, "999");
        assert_eq!(w.items[2].size, 0);
        assert!(parse_workshop_acf("garbage").is_none());
    }

    // -- fixtures: the binary appinfo layouts
    fn put_str(v: &mut Vec<u8>, s: &str) { v.extend(s.as_bytes()); v.push(0) }
    /// key as the version stores it: inline, or an index into `table`
    fn key(v: &mut Vec<u8>, table: &mut Option<Vec<String>>, k: &str) {
        match table {
            None => put_str(v, k),
            Some(t) => {
                let i = t.iter().position(|x| x == k).unwrap_or_else(|| { t.push(k.into()); t.len() - 1 });
                v.extend((i as u32).to_le_bytes());
            }
        }
    }
    fn s(v: &mut Vec<u8>, t: &mut Option<Vec<String>>, k: &str, val: &str) { v.push(1); key(v, t, k); put_str(v, val) }
    fn obj(v: &mut Vec<u8>, t: &mut Option<Vec<String>>, k: &str) { v.push(0); key(v, t, k) }

    fn vdf(table: &mut Option<Vec<String>>) -> Vec<u8> {
        let mut v = Vec::new();
        obj(&mut v, table, "appinfo");
        v.push(2); key(&mut v, table, "appid"); v.extend(620u32.to_le_bytes());
        obj(&mut v, table, "config");
        obj(&mut v, table, "launch");
        obj(&mut v, table, "0");
        s(&mut v, table, "executable", "game.exe");
        s(&mut v, table, "type", "default");
        v.push(8);
        obj(&mut v, table, "1");
        s(&mut v, table, "executable", "game_noeac.exe");
        s(&mut v, table, "arguments", "-offline");
        s(&mut v, table, "description", "Play without anti-cheat");
        obj(&mut v, table, "description_loc");
        s(&mut v, table, "german", "Ohne Anti-Cheat spielen");
        v.push(8);
        obj(&mut v, table, "config");
        s(&mut v, table, "oslist", "windows");
        v.push(8);
        v.push(8); // 1
        v.push(8); // launch
        v.push(8); // config
        v.push(8); // appinfo
        v.push(8); // end of root
        v
    }

    fn file(magic: u32) -> Vec<u8> {
        let mut table = if magic == APPINFO_V29 { Some(Vec::new()) } else { None };
        let other = { let mut v = Vec::new(); obj(&mut v, &mut table, "appinfo"); v.push(8); v.push(8); v };
        let mine = vdf(&mut table);
        let mut out = Vec::new();
        out.extend(magic.to_le_bytes());
        out.extend(1u32.to_le_bytes());
        if magic == APPINFO_V29 { out.extend(0u64.to_le_bytes()) }
        for (id, data) in [(10u32, other), (620, mine)] {
            let mut body = Vec::new();
            body.extend(2u32.to_le_bytes());
            body.extend(1u32.to_le_bytes());
            body.extend(0u64.to_le_bytes());
            body.extend([0u8; 20]);
            body.extend(7u32.to_le_bytes());
            if magic != APPINFO_V27 { body.extend([0u8; 20]) }
            body.extend(data);
            out.extend(id.to_le_bytes());
            out.extend((body.len() as u32).to_le_bytes());
            out.extend(body);
        }
        out.extend(0u32.to_le_bytes());
        if let Some(t) = table {
            let off = out.len() as u64;
            out[8..16].copy_from_slice(&off.to_le_bytes());
            out.extend((t.len() as u32).to_le_bytes());
            for x in t { put_str(&mut out, &x) }
        }
        out
    }

    fn check(magic: u32) {
        let data = file(magic);
        let app = appinfo_app(&data, 620).unwrap().unwrap();
        let e = launch_entries(&app);
        assert_eq!(e.len(), 2);
        assert_eq!(e[0].executable, "game.exe");
        assert_eq!(e[0].kind, "default");
        assert_eq!(e[1].key, "1");
        assert_eq!(e[1].arguments, "-offline");
        assert_eq!(e[1].description, "Play without anti-cheat");
        assert_eq!(e[1].description_loc, vec![("german".to_string(), "Ohne Anti-Cheat spielen".to_string())]);
        assert_eq!(e[1].oslist, "windows");
        assert_eq!(app.get("appinfo").unwrap().get("appid").unwrap().num(), Some(620));
        assert!(appinfo_app(&data, 7).unwrap().is_none());
    }

    #[test]
    fn the_split_app_info_folder_is_read() {
        let mut table = Some(Vec::new());
        let data = [vec![0u8; 20], vdf(&mut table)].concat();
        let strings: Vec<u8> = table.unwrap().iter().flat_map(|s| [s.as_bytes(), &[0]].concat()).collect();
        let mut f: Vec<u8> = [APPINFO_SHARD, 1, 0, 1, 2, 160, 9, strings.len() as u32, data.len() as u32, 0, 0].iter().flat_map(|v| v.to_le_bytes()).collect();
        // app 10 has a token only, app 620 everything
        for (id, off, size) in [(10u32, 0u32, 0u32), (620, 0, data.len() as u32)] {
            let mut rec = [0u8; 80];
            for (i, v) in [id, off, size].iter().enumerate() { rec[i * 4..i * 4 + 4].copy_from_slice(&v.to_le_bytes()) }
            f.extend(rec);
        }
        f.extend(strings);
        f.extend(data);
        let t = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(t.path().join("appcache/appinfo")).unwrap();
        std::fs::write(t.path().join("appcache/appinfo/appinfo_00.vdf"), &f).unwrap();
        let path = appinfo_path(t.path()).unwrap();
        assert!(path.is_dir());
        assert_eq!(read_apps(&path, &[10, 620]).unwrap().len(), 1);
        assert_eq!(read_launch_entries(&path, "620").unwrap()[0].executable, "game.exe");
        assert!(appinfo_apps(&f[..100], &[620]).is_err());
    }

    #[test]
    fn appinfo_v27_inline_keys() { check(APPINFO_V27) }
    #[test]
    fn appinfo_v28_inline_keys_with_binary_hash() { check(APPINFO_V28) }
    #[test]
    fn appinfo_v29_string_table() { check(APPINFO_V29) }

    #[test]
    fn controller_facts_come_from_common_and_config() {
        let mut t = Some(Vec::new());
        let mut v = Vec::new();
        obj(&mut v, &mut t, "appinfo");
        obj(&mut v, &mut t, "common");
        s(&mut v, &mut t, "controller_support", "Full");
        v.push(8);
        obj(&mut v, &mut t, "config");
        s(&mut v, &mut t, "steaminputmanifestpath", "steam_input/manifest.vdf");
        v.push(8);
        v.push(8);
        v.push(8);
        let tree = Kv::Obj(binary_obj(&mut Cur { d: &v, p: 0 }, t.as_deref(), 0).unwrap());
        assert_eq!(controller_info(&tree), ControllerInfo { support: "full".into(), input_manifest: true });
        assert_eq!(controller_info(&Kv::Obj(vec![])), ControllerInfo::default());
        // several apps in one pass
        let data = file(APPINFO_V29);
        assert_eq!(appinfo_apps(&data, &[620, 10]).unwrap().len(), 2);
        assert!(appinfo_apps(&data, &[7]).unwrap().is_empty());
    }

    /// Prints the controller-related keys of a few real apps (set OBSYDYN_APPINFO to appinfo.vdf).
    #[test]
    #[ignore]
    fn real_appinfo_controller_keys() {
        let Ok(p) = std::env::var("OBSYDYN_APPINFO") else { return };
        let data = fs::read(p).unwrap();
        for (id, k) in appinfo_apps(&data, &(1u32..3_000_000).collect::<Vec<_>>()).unwrap().into_iter().take(40) {
            let root = k.get("appinfo").unwrap_or(&k);
            let mut keys = Vec::new();
            for sec in ["common", "config"] {
                if let Some(Kv::Obj(o)) = root.get(sec) { for (n, v) in o { let l = n.to_lowercase(); if l.contains("input") || l.contains("controller") { keys.push(format!("{sec}.{n}={}", v.text().unwrap_or_else(|| "{..}".into()))) } } }
            }
            println!("{id}: {:?} => {:?}", controller_info(&k), keys.iter().map(|k| k.split('=').next().unwrap_or("").to_string()).collect::<Vec<_>>())
        }
    }

    /// Reads this PC's real appinfo.vdf (set OBSYDYN_APPINFO to its path); prints counts only.
    #[test]
    #[ignore]
    fn real_appinfo_counts() {
        let Ok(p) = std::env::var("OBSYDYN_APPINFO") else { return };
        let data = fs::read(p).unwrap();
        let (mut apps, mut with, mut entries, mut multi) = (0, 0, 0, 0);
        let mut c = Cur { d: &data, p: 0 };
        let magic = c.u32().unwrap();
        c.u32();
        let mut ids = Vec::new();
        if magic == APPINFO_V29 { c.u64(); }
        let fixed = if magic == APPINFO_V27 { 40 } else { 60 };
        let _ = fixed;
        loop {
            let id = c.u32().unwrap();
            if id == 0 { break }
            let size = c.u32().unwrap() as usize;
            c.take(size).unwrap();
            ids.push(id);
        }
        let step = (ids.len() / 1500).max(1);
        for id in ids.iter().step_by(step) {
            apps += 1;
            if let Some(app) = appinfo_app(&data, *id).unwrap() {
                let l = launch_entries(&app);
                if !l.is_empty() { with += 1; entries += l.len() }
                if l.len() > 1 { multi += 1 }
            }
        }
        println!("apps {apps} with-launch {with} entries {entries} multi {multi}");
    }

    #[test]
    fn appinfo_rejects_unknown_versions_and_truncation() {
        assert!(appinfo_app(&0x0756_442Au32.to_le_bytes(), 1).is_err());
        let d = file(APPINFO_V29);
        assert!(appinfo_app(&d[..d.len() / 2], 620).is_err());
        assert!(appinfo_app(&[], 1).is_err());
    }
}
