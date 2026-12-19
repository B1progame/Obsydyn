//! Per-game screen looks: ReShade on Windows (a dll next to the game's program) and vkBasalt on Linux
//! (environment variables for the start). One own effect file (Obsydyn.fx) carries every slider, so both
//! tools show the same look. Nothing is installed without a confirmation; every file Obsydyn adds is listed in
//! `obsydyn-reshade.json` in the game's folder, and Uninstall removes exactly those and restores a backed up dll.
//! Games with anti-cheat are refused: a proxy dll next to them can get an account banned.

use crate::{err, App, Shared};
use obsydyn_core::GameId;
use serde::{Deserialize, Serialize};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use tauri::Manager;

// ---------------------------------------------------------------- the look

/// One look. Sliders: sharpness, vibrance, grain, vignette, bloom 0..100; saturation and contrast -50..50
/// (0 = unchanged). `mono` (black and white) and `scan` (CRT lines) come from the presets.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct Look { pub preset: String, pub on: bool, pub sharpness: i32, pub saturation: i32, pub contrast: i32, pub vibrance: i32, pub grain: i32, pub vignette: i32, pub bloom: i32, pub mono: i32, pub scan: i32 }

impl Default for Look {
    fn default() -> Self { Look { preset: "off".into(), on: false, sharpness: 0, saturation: 0, contrast: 0, vibrance: 0, grain: 0, vignette: 0, bloom: 0, mono: 0, scan: 0 } }
}

impl Look {
    pub fn clamped(mut self) -> Look {
        let c = |v: i32, lo: i32, hi: i32| v.clamp(lo, hi);
        self.sharpness = c(self.sharpness, 0, 100); self.vibrance = c(self.vibrance, 0, 100); self.grain = c(self.grain, 0, 100);
        self.vignette = c(self.vignette, 0, 100); self.bloom = c(self.bloom, 0, 100); self.mono = c(self.mono, 0, 100); self.scan = c(self.scan, 0, 100);
        self.saturation = c(self.saturation, -50, 50); self.contrast = c(self.contrast, -50, 50);
        if self.preset.len() > 24 || !self.preset.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '_') { self.preset = "custom".into() }
        self
    }
    /// The values the effect file reads, in its own units.
    pub fn uniforms(&self) -> Vec<(&'static str, f32)> {
        let f = |v: i32| v as f32 / 100.0;
        vec![
            ("Sharpness", f(self.sharpness) * 1.5),
            ("Saturation", 1.0 + self.saturation as f32 / 50.0),
            ("Contrast", 1.0 + self.contrast as f32 / 50.0 * 0.6),
            ("Vibrance", f(self.vibrance)),
            ("Grain", f(self.grain) * 0.08),
            ("Vignette", f(self.vignette)),
            ("Bloom", f(self.bloom) * 0.6),
            ("Mono", f(self.mono)),
            ("Scanlines", f(self.scan)),
        ]
    }
}

pub const PRESETS: [&str; 7] = ["natural", "vivid", "cinematic", "sharp", "retro_crt", "bw", "off"];

/// The curated looks. Unknown names give "off".
pub fn preset(name: &str) -> Look {
    let l = |on, sharpness, saturation, contrast, vibrance, grain, vignette, bloom, mono, scan| Look { preset: name.into(), on, sharpness, saturation, contrast, vibrance, grain, vignette, bloom, mono, scan };
    match name {
        "natural" => l(true, 20, 5, 5, 20, 0, 0, 0, 0, 0),
        "vivid" => l(true, 30, 25, 10, 50, 0, 10, 10, 0, 0),
        "cinematic" => l(true, 10, -10, 20, 0, 25, 40, 20, 0, 0),
        "sharp" => l(true, 70, 0, 8, 10, 0, 0, 0, 0, 0),
        "retro_crt" => l(true, 0, 15, 15, 0, 10, 45, 25, 0, 60),
        "bw" => l(true, 15, 0, 15, 0, 10, 20, 0, 100, 0),
        _ => Look { preset: "off".into(), ..Look::default() },
    }
}

/// The effect file written next to the game (ReShade) or into Obsydyn's own folder (vkBasalt). It carries no
/// include, so it works without the shader pack.
pub const EFFECT: &str = r#"// Obsydyn look. Written by Obsydyn: changes are overwritten when the look is saved.
uniform float Sharpness < ui_type = "slider"; ui_min = 0.0; ui_max = 1.5; > = 0.0;
uniform float Saturation < ui_type = "slider"; ui_min = 0.0; ui_max = 2.0; > = 1.0;
uniform float Contrast < ui_type = "slider"; ui_min = 0.4; ui_max = 1.6; > = 1.0;
uniform float Vibrance < ui_type = "slider"; ui_min = 0.0; ui_max = 1.0; > = 0.0;
uniform float Grain < ui_type = "slider"; ui_min = 0.0; ui_max = 0.08; > = 0.0;
uniform float Vignette < ui_type = "slider"; ui_min = 0.0; ui_max = 1.0; > = 0.0;
uniform float Bloom < ui_type = "slider"; ui_min = 0.0; ui_max = 0.6; > = 0.0;
uniform float Mono < ui_type = "slider"; ui_min = 0.0; ui_max = 1.0; > = 0.0;
uniform float Scanlines < ui_type = "slider"; ui_min = 0.0; ui_max = 1.0; > = 0.0;
uniform float Timer < source = "timer"; >;

texture2D ObsydynBack : COLOR;
sampler2D ObsydynSampler { Texture = ObsydynBack; AddressU = CLAMP; AddressV = CLAMP; };

float3 tap(float2 uv) { return tex2Dlod(ObsydynSampler, float4(uv, 0.0, 0.0)).rgb; }

void ObsydynVS(in uint id : SV_VertexID, out float4 position : SV_Position, out float2 texcoord : TEXCOORD)
{
    texcoord.x = (id == 2) ? 2.0 : 0.0;
    texcoord.y = (id == 1) ? 2.0 : 0.0;
    position = float4(texcoord * float2(2.0, -2.0) + float2(-1.0, 1.0), 0.0, 1.0);
}

float4 ObsydynPS(float4 position : SV_Position, float2 uv : TEXCOORD) : SV_Target
{
    float2 px = float2(BUFFER_RCP_WIDTH, BUFFER_RCP_HEIGHT);
    float3 c = tap(uv);

    if (Bloom > 0.0)
    {
        float3 glow = 0.0;
        for (int i = 0; i < 8; i++)
        {
            float a = 0.7853982 * i;
            float2 d = float2(cos(a), sin(a));
            glow += max(tap(uv + d * px * 5.0) - 0.6, 0.0);
            glow += max(tap(uv + d * px * 12.0) - 0.6, 0.0);
        }
        c += glow * (Bloom / 16.0) * 2.5;
    }

    float3 blur = (tap(uv + float2(px.x, 0.0)) + tap(uv - float2(px.x, 0.0)) + tap(uv + float2(0.0, px.y)) + tap(uv - float2(0.0, px.y))) * 0.25;
    c += (c - blur) * Sharpness;

    c = (c - 0.5) * Contrast + 0.5;

    float luma = dot(c, float3(0.2126, 0.7152, 0.0722));
    float spread = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    c = lerp(luma.xxx, c, 1.0 + Vibrance * (1.0 - spread));
    luma = dot(c, float3(0.2126, 0.7152, 0.0722));
    c = lerp(luma.xxx, c, Saturation);
    luma = dot(c, float3(0.2126, 0.7152, 0.0722));
    c = lerp(c, luma.xxx, Mono);

    float line = 0.5 + 0.5 * sin(uv.y * BUFFER_HEIGHT * 3.14159265);
    c *= 1.0 - Scanlines * 0.35 * line;

    float2 d = (uv - 0.5) * float2(BUFFER_WIDTH / BUFFER_HEIGHT, 1.0);
    c *= 1.0 - Vignette * smoothstep(0.35, 0.95, length(d));

    float n = frac(sin(dot(uv + frac(Timer * 0.001), float2(12.9898, 78.233))) * 43758.5453) - 0.5;
    c += n * Grain;

    return float4(saturate(c), 1.0);
}

technique ObsydynLook
{
    pass
    {
        VertexShader = ObsydynVS;
        PixelShader = ObsydynPS;
    }
}
"#;

/// ReShade's per-game preset: the one technique and its values. An off look keeps the dll but loads nothing.
pub fn preset_ini(look: &Look) -> String {
    let mut s = String::new();
    s += &format!("PreprocessorDefinitions=\nTechniques={}\nTechniqueSorting={}\n\n", if look.on { "ObsydynLook@Obsydyn.fx" } else { "" }, if look.on { "ObsydynLook@Obsydyn.fx" } else { "" });
    s += "[Obsydyn.fx]\n";
    for (k, v) in look.uniforms() { s += &format!("{k}={v:.4}\n") }
    s
}

/// ReShade.ini for a game: where the effects and the preset are. The overlay opens with Home.
pub fn reshade_ini() -> String {
    "[GENERAL]\nEffectSearchPaths=.\\reshade-shaders\\Shaders\\**\nTextureSearchPaths=.\\reshade-shaders\\Textures\\**\nPresetPath=.\\ReShadePreset.ini\nPerformanceMode=1\nSkipLoadingDisabledEffects=1\n\n[INPUT]\nKeyOverlay=36,0,0,0\n\n[SCREENSHOT]\nSavePath=.\\\n".into()
}

/// vkBasalt's config for a game.
pub fn vkbasalt_conf(look: &Look, effect_file: &Path) -> String {
    let dir = effect_file.parent().map(|p| p.to_string_lossy().replace('\\', "/")).unwrap_or_default();
    let mut s = format!("# Written by Obsydyn for one game.\neffects = obsydyn\nobsydyn = {}\nreshadeTexturePath = {dir}\nreshadeIncludePath = {dir}\ndepthCapture = off\nenableOnLaunch = True\ntoggleKey = Home\n", effect_file.to_string_lossy().replace('\\', "/"));
    for (k, v) in look.uniforms() { s += &format!("{k} = {v:.4}\n") }
    s
}

// ---------------------------------------------------------------- render API detection

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Api { Dx12, Dx11, Dx10, Dx9, Vulkan, OpenGl }

impl Api {
    pub fn label(self) -> &'static str { match self { Api::Dx12 => "DirectX 12", Api::Dx11 => "DirectX 11", Api::Dx10 => "DirectX 10", Api::Dx9 => "DirectX 9", Api::Vulkan => "Vulkan", Api::OpenGl => "OpenGL" } }
    /// The dll ReShade takes the place of for this API; Vulkan uses a layer, not a dll.
    pub fn dll(self) -> Option<&'static str> { match self { Api::Dx12 | Api::Dx11 | Api::Dx10 => Some("dxgi.dll"), Api::Dx9 => Some("d3d9.dll"), Api::OpenGl => Some("opengl32.dll"), Api::Vulkan => None } }
}

const API_ORDER: [Api; 6] = [Api::Dx12, Api::Dx11, Api::Dx10, Api::Dx9, Api::Vulkan, Api::OpenGl];
const NEEDLES: [(&str, Api); 7] = [("d3d12.dll", Api::Dx12), ("d3d11.dll", Api::Dx11), ("d3d10.dll", Api::Dx10), ("d3d10_1.dll", Api::Dx10), ("d3d9.dll", Api::Dx9), ("vulkan-1.dll", Api::Vulkan), ("opengl32.dll", Api::OpenGl)];

pub fn api_from_dll(name: &str) -> Option<Api> {
    let n = name.to_ascii_lowercase();
    NEEDLES.iter().find(|(d, _)| *d == n).map(|(_, a)| *a)
}

#[derive(Debug, Default)]
pub struct Pe { pub bits: u32, pub imports: Vec<String> }

fn rd(f: &mut std::fs::File, off: u64, n: usize) -> Vec<u8> {
    let mut b = Vec::new();
    if f.seek(SeekFrom::Start(off)).is_ok() { let _ = f.by_ref().take(n as u64).read_to_end(&mut b); }
    b
}
fn le16(b: &[u8], o: usize) -> Option<u32> { Some(u16::from_le_bytes(b.get(o..o + 2)?.try_into().ok()?) as u32) }
fn le32(b: &[u8], o: usize) -> Option<u32> { Some(u32::from_le_bytes(b.get(o..o + 4)?.try_into().ok()?)) }

/// Bit width and imported dll names (normal and delay-load) of a Windows program, read from its headers.
pub fn parse_pe(path: &Path) -> Option<Pe> {
    let mut f = std::fs::File::open(path).ok()?;
    let h = rd(&mut f, 0, 64);
    if h.get(..2)? != b"MZ" { return None }
    let pe = le32(&h, 0x3c)? as u64;
    let nt = rd(&mut f, pe, 264);
    if nt.get(..4)? != b"PE\0\0" { return None }
    let nsec = le16(&nt, 6)? as usize;
    let opt_size = le16(&nt, 20)? as u64;
    let magic = le16(&nt, 24)?;
    let (bits, dd) = match magic { 0x10b => (32, 24 + 96), 0x20b => (64, 24 + 112), _ => return None };
    let secs = rd(&mut f, pe + 24 + opt_size, nsec.min(96) * 40);
    let to_off = |rva: u32| -> Option<u64> {
        for s in secs.chunks_exact(40) {
            let (vs, va, rs, rp) = (le32(s, 8)?, le32(s, 12)?, le32(s, 16)?, le32(s, 20)?);
            if rva >= va && rva < va.saturating_add(vs.max(rs)) { return Some(rp as u64 + (rva - va) as u64) }
        }
        None
    };
    let mut imports = Vec::new();
    // (directory index, descriptor size, where the name is inside one)
    for (idx, size, name_at) in [(1usize, 20usize, 12usize), (13, 32, 4)] {
        let Some(rva) = le32(&nt, dd + idx * 8) else { continue };
        let Some(start) = (rva != 0).then(|| to_off(rva)).flatten() else { continue };
        let table = rd(&mut f, start, size * 400);
        for d in table.chunks_exact(size) {
            if d.iter().all(|&b| b == 0) { break }
            let Some(nrva) = le32(d, name_at) else { break };
            let Some(no) = (nrva != 0).then(|| to_off(nrva)).flatten() else { continue };
            let raw = rd(&mut f, no, 64);
            let end = raw.iter().position(|&b| b == 0).unwrap_or(raw.len());
            if let Ok(s) = std::str::from_utf8(&raw[..end]) { if !s.is_empty() { imports.push(s.to_ascii_lowercase()) } }
        }
    }
    Some(Pe { bits, imports })
}

fn find(hay: &[u8], needle: &[u8]) -> bool { hay.windows(needle.len()).any(|w| w == needle) }

/// The APIs whose dll names appear as text in a file (first 64 MB). Used when the program itself imports none
/// (Unity and other engines load the graphics dlls themselves).
pub fn scan_text(path: &Path) -> Vec<Api> {
    let Ok(mut f) = std::fs::File::open(path) else { return vec![] };
    let mut found: Vec<Api> = vec![];
    let mut tail: Vec<u8> = vec![];
    let mut buf = vec![0u8; 1 << 20];
    let mut total = 0usize;
    while total < 64 << 20 {
        let Ok(n) = f.read(&mut buf) else { break };
        if n == 0 { break }
        total += n;
        let mut chunk = std::mem::take(&mut tail);
        chunk.extend_from_slice(&buf[..n]);
        chunk.make_ascii_lowercase();
        for (needle, api) in NEEDLES { if !found.contains(&api) && find(&chunk, needle.as_bytes()) { found.push(api) } }
        tail = chunk[chunk.len().saturating_sub(16)..].to_vec();
    }
    found
}

#[derive(Serialize, Default, Debug)]
pub struct Detected { pub bits: u32, pub apis: Vec<Api>, /** "imports", "text", "folder" or "none" */ pub how: String }

fn ordered(found: &[Api]) -> Vec<Api> { API_ORDER.iter().copied().filter(|a| found.contains(a)).collect() }

/// What a game's program uses to draw: its imports first, then dll names found as text in it and in the Unity
/// engine dll, then a hint from the folder (a `*_Data` folder means Unity, which draws with DirectX 11).
pub fn detect(exe: &Path, folder: &Path) -> Detected {
    let pe = parse_pe(exe);
    let bits = pe.as_ref().map(|p| p.bits).unwrap_or(0);
    let from_imports: Vec<Api> = pe.as_ref().map(|p| p.imports.iter().filter_map(|i| api_from_dll(i)).collect()).unwrap_or_default();
    if !from_imports.is_empty() { return Detected { bits, apis: ordered(&from_imports), how: "imports".into() } }
    let mut text = scan_text(exe);
    let unity = folder.join("UnityPlayer.dll");
    if unity.is_file() { for a in scan_text(&unity) { if !text.contains(&a) { text.push(a) } } }
    if !text.is_empty() { return Detected { bits, apis: ordered(&text), how: "text".into() } }
    let has_data = std::fs::read_dir(folder).map(|d| d.flatten().any(|e| e.path().is_dir() && e.file_name().to_string_lossy().to_lowercase().ends_with("_data"))).unwrap_or(false);
    if has_data { return Detected { bits, apis: vec![Api::Dx11], how: "folder".into() } }
    Detected { bits, apis: vec![], how: "none".into() }
}

/// The dll names that could carry ReShade for these APIs, best first.
pub fn dll_choices(apis: &[Api]) -> Vec<&'static str> {
    let mut v: Vec<&'static str> = vec![];
    for a in apis { if let Some(d) = a.dll() { if !v.contains(&d) { v.push(d) } } }
    v
}

// ---------------------------------------------------------------- anti-cheat

fn shallow_anticheat(dir: &Path) -> Option<String> {
    for e in std::fs::read_dir(dir).ok()?.flatten() {
        let n = e.file_name().to_string_lossy().to_string();
        if crate::filepatch::anticheat_names(&n) { return Some(n) }
    }
    None
}

/// Anti-cheat files in the game's folder (two levels down) or directly in the three folders above it (a
/// program in Binaries/Win64 has its anti-cheat in the game's root). A shared library folder is not searched.
pub fn anticheat(dir: &Path) -> Option<String> {
    if let Some(f) = crate::filepatch::anticheat_found(dir) { return Some(f) }
    // only while the folder is an engine's program folder (Binaries/Win64, bin, x64 ...): then the game's root is above it
    let mut cur = dir;
    for _ in 0..3 {
        let name = cur.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
        if !["win64", "win32", "x64", "x86", "binaries", "bin", "bin64", "bin32", "shipping"].contains(&name.as_str()) { break }
        let Some(up) = cur.parent() else { break };
        if let Some(f) = shallow_anticheat(up) { return Some(f) }
        cur = up;
    }
    None
}

// ---------------------------------------------------------------- zip (the installer carries one)

pub struct ZipEntry { pub name: String, method: u16, crc: u32, csize: usize, lho: usize }

fn crc32(data: &[u8]) -> u32 {
    let mut c = 0xFFFF_FFFFu32;
    for &b in data { c ^= b as u32; for _ in 0..8 { c = if c & 1 != 0 { (c >> 1) ^ 0xEDB8_8320 } else { c >> 1 } } }
    !c
}

/// Entries of a zip that may start after some other bytes (a self-extracting installer). Zip64 is not read.
pub fn zip_entries(d: &[u8]) -> Result<(Vec<ZipEntry>, usize), String> {
    let bad = || "The download is not the file it should be".to_string();
    let from = d.len().saturating_sub(70_000);
    let eocd = (from..d.len().saturating_sub(21)).rev().find(|&i| d[i..i + 4] == [0x50, 0x4b, 0x05, 0x06]).ok_or_else(bad)?;
    let n = le16(d, eocd + 10).ok_or_else(bad)? as usize;
    let cd_size = le32(d, eocd + 12).ok_or_else(bad)? as usize;
    let cd_off = le32(d, eocd + 16).ok_or_else(bad)? as usize;
    let delta = eocd.checked_sub(cd_size).and_then(|x| x.checked_sub(cd_off)).ok_or_else(bad)?;
    let mut p = delta + cd_off;
    let mut out = vec![];
    for _ in 0..n {
        if d.get(p..p + 4) != Some(&[0x50, 0x4b, 0x01, 0x02]) { return Err(bad()) }
        let (nl, el, cl) = (le16(d, p + 28).ok_or_else(bad)? as usize, le16(d, p + 30).ok_or_else(bad)? as usize, le16(d, p + 32).ok_or_else(bad)? as usize);
        let name = String::from_utf8_lossy(d.get(p + 46..p + 46 + nl).ok_or_else(bad)?).to_string();
        out.push(ZipEntry { name, method: le16(d, p + 10).ok_or_else(bad)? as u16, crc: le32(d, p + 16).ok_or_else(bad)?, csize: le32(d, p + 20).ok_or_else(bad)? as usize, lho: le32(d, p + 42).ok_or_else(bad)? as usize });
        p += 46 + nl + el + cl;
    }
    Ok((out, delta))
}

/// One entry's bytes, checked against the checksum in the zip.
pub fn zip_read(d: &[u8], delta: usize, e: &ZipEntry) -> Result<Vec<u8>, String> {
    let bad = || "The download is damaged".to_string();
    let p = delta + e.lho;
    if d.get(p..p + 4) != Some(&[0x50, 0x4b, 0x03, 0x04]) { return Err(bad()) }
    let start = p + 30 + le16(d, p + 26).ok_or_else(bad)? as usize + le16(d, p + 28).ok_or_else(bad)? as usize;
    let raw = d.get(start..start + e.csize).ok_or_else(bad)?;
    let out = match e.method {
        0 => raw.to_vec(),
        8 => miniz_oxide::inflate::decompress_to_vec_with_limit(raw, 256 << 20).map_err(|_| bad())?,
        _ => return Err(bad()),
    };
    if crc32(&out) != e.crc { return Err(bad()) }
    Ok(out)
}

// ---------------------------------------------------------------- install and uninstall in a game folder

const MANIFEST: &str = "obsydyn-reshade.json";
pub const OTHER_DLL: &str = "Another file with this name is already in the game's folder.";

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
#[serde(default)]
pub struct Manifest { pub dll: String, pub dll_size: u64, pub backup: Option<String>, pub version: String, pub created: Vec<String>, pub shaders_dir: bool }

pub fn read_manifest(dir: &Path) -> Option<Manifest> { serde_json::from_str(&std::fs::read_to_string(dir.join(MANIFEST)).ok()?).ok() }
fn write_manifest(dir: &Path, m: &Manifest) -> Result<(), String> { std::fs::write(dir.join(MANIFEST), serde_json::to_string_pretty(m).map_err(err)?).map_err(err) }

/// Writes the current look as ReShade's preset and the effect file.
pub fn write_look(dir: &Path, look: &Look) -> Result<(), String> {
    let sh = dir.join("reshade-shaders").join("Shaders");
    std::fs::create_dir_all(&sh).map_err(err)?;
    std::fs::create_dir_all(dir.join("reshade-shaders").join("Textures")).map_err(err)?;
    std::fs::write(sh.join("Obsydyn.fx"), EFFECT).map_err(err)?;
    std::fs::write(dir.join("ReShadePreset.ini"), preset_ini(look)).map_err(err)
}

/// Puts ReShade into a game folder. `dll_bytes` is the official ReShade dll; `target` is dxgi.dll, d3d9.dll or opengl32.dll.
/// A different file with that name is only replaced when `replace_other` is true, and then it is kept as a backup.
pub fn install(dir: &Path, target: &str, dll_bytes: &[u8], version: &str, replace_other: bool, look: &Look) -> Result<(), String> {
    if !["dxgi.dll", "d3d9.dll", "opengl32.dll"].contains(&target) { return Err("This dll name is not supported".into()) }
    if let Some(f) = anticheat(dir) { return Err(format!("This game has anti-cheat ({f}). Obsydyn leaves it alone.")) }
    let old = read_manifest(dir);
    let dest = dir.join(target);
    let mut m = Manifest { dll: target.into(), dll_size: dll_bytes.len() as u64, version: version.into(), ..Default::default() };
    match &old {
        // our own earlier install: replaced in place, and its backup and file list stay
        Some(o) if o.dll == target => { m.backup = o.backup.clone(); m.created = o.created.clone(); m.shaders_dir = o.shaders_dir }
        Some(_) => return Err("ReShade is already installed here under another name. Uninstall it first.".into()),
        None if dest.exists() => {
            if !replace_other { return Err(OTHER_DLL.into()) }
            let bak = format!("{target}.obsydyn-backup");
            if dir.join(&bak).exists() { return Err("A backup of the other file already exists. Nothing was changed.".into()) }
            std::fs::rename(&dest, dir.join(&bak)).map_err(err)?;
            m.backup = Some(bak);
        }
        None => {}
    }
    std::fs::write(&dest, dll_bytes).map_err(err)?;
    let mut add = |rel: &str| if !m.created.iter().any(|c| c == rel) { m.created.push(rel.into()) };
    if !dir.join("ReShade.ini").exists() { std::fs::write(dir.join("ReShade.ini"), reshade_ini()).map_err(err)?; add("ReShade.ini") }
    if !dir.join("ReShadePreset.ini").exists() { add("ReShadePreset.ini") }
    if !dir.join("reshade-shaders").exists() { m.shaders_dir = true }
    write_look(dir, look)?;
    write_manifest(dir, &m)
}

/// Removes what `install` added and puts a backed up dll back.
pub fn uninstall(dir: &Path) -> Result<(), String> {
    let m = read_manifest(dir).ok_or("Obsydyn did not install ReShade in this folder")?;
    let dll = dir.join(&m.dll);
    // only our own dll is removed: a file of another size was put there by someone else since
    match std::fs::metadata(&dll) { Ok(md) if md.len() == m.dll_size => std::fs::remove_file(&dll).map_err(err)?, Ok(_) => return Err("The dll in the folder is not the one Obsydyn installed. Nothing was removed.".into()), Err(_) => {} }
    if let Some(b) = &m.backup { if dir.join(b).exists() { std::fs::rename(dir.join(b), &dll).map_err(err)? } }
    for rel in &m.created { let p = dir.join(rel); if p.is_file() && !rel.contains("..") { let _ = std::fs::remove_file(p); } }
    if m.shaders_dir { let _ = std::fs::remove_dir_all(dir.join("reshade-shaders")); } else { let _ = std::fs::remove_file(dir.join("reshade-shaders").join("Shaders").join("Obsydyn.fx")); }
    let _ = std::fs::remove_file(dir.join("ReShade.log"));
    std::fs::remove_file(dir.join(MANIFEST)).map_err(err)
}

/// Copies the standard shader pack (a zip of the reshade-shaders repository) into the game's folder.
/// Only files under Shaders/ and Textures/, with safe relative paths.
pub fn unpack_shaders(zip: &[u8], dir: &Path) -> Result<usize, String> {
    let (entries, delta) = zip_entries(zip)?;
    let root = dir.join("reshade-shaders");
    let mut n = 0;
    for e in entries {
        if e.name.ends_with('/') { continue }
        let parts: Vec<&str> = e.name.split('/').collect();
        let Some(i) = parts.iter().position(|p| *p == "Shaders" || *p == "Textures") else { continue };
        let rel = &parts[i..];
        if rel.iter().any(|p| p.is_empty() || *p == ".." || p.contains(':') || p.contains('\\')) { continue }
        if rel.last() == Some(&"Obsydyn.fx") { continue }
        let out = rel.iter().fold(root.clone(), |a, p| a.join(p));
        if let Some(p) = out.parent() { std::fs::create_dir_all(p).map_err(err)? }
        std::fs::write(out, zip_read(zip, delta, &e)?).map_err(err)?;
        n += 1;
    }
    if n == 0 { return Err("The shader download holds no shaders".into()) }
    Ok(n)
}

// ---------------------------------------------------------------- downloads (reshade.me, github.com)

/// The newest normal (not Addon) installer link on reshade.me's start page: (version, url).
pub fn parse_setup_link(html: &str) -> Option<(String, String)> {
    let key = "downloads/ReShade_Setup_";
    let mut best: Option<(Vec<u32>, String)> = None;
    for (i, _) in html.match_indices(key) {
        let rest = &html[i + key.len()..];
        let Some(end) = rest.find(".exe") else { continue };
        let ver = &rest[..end];
        if ver.is_empty() || !ver.chars().all(|c| c.is_ascii_digit() || c == '.') { continue }
        let nums: Vec<u32> = ver.split('.').filter_map(|p| p.parse().ok()).collect();
        if best.as_ref().map(|(b, _)| nums > *b).unwrap_or(true) { best = Some((nums, ver.to_string())) }
    }
    best.map(|(_, v)| (v.clone(), format!("https://reshade.me/downloads/ReShade_Setup_{v}.exe")))
}

fn get(url: &str, max: u64) -> Result<Vec<u8>, String> {
    let r = ureq::AgentBuilder::new().timeout(std::time::Duration::from_secs(120)).user_agent("Obsydyn").build().get(url).call().map_err(|_| "The download failed. Check the connection.".to_string())?;
    let mut v = Vec::new();
    r.into_reader().take(max + 1).read_to_end(&mut v).map_err(err)?;
    if v.len() as u64 > max { return Err("The download is larger than expected".into()) }
    Ok(v)
}

/// Downloads the official installer and takes the right dll out of it. The zip checksum is verified; reshade.me
/// publishes no hash, so this checks the file is intact, not who made it.
pub fn fetch_reshade_dll(bits: u32) -> Result<(String, Vec<u8>), String> {
    let page = String::from_utf8_lossy(&get("https://reshade.me/", 4 << 20)?).to_string();
    let (ver, url) = parse_setup_link(&page).ok_or("The ReShade download page changed. Install ReShade yourself from reshade.me.")?;
    let exe = get(&url, 40 << 20)?;
    if exe.get(..2) != Some(b"MZ") { return Err("The download is not the file it should be".into()) }
    let want = if bits == 32 { "ReShade32.dll" } else { "ReShade64.dll" };
    let (entries, delta) = zip_entries(&exe)?;
    let e = entries.iter().find(|e| e.name.eq_ignore_ascii_case(want)).ok_or("The installer does not hold the dll")?;
    let dll = zip_read(&exe, delta, e)?;
    if dll.get(..2) != Some(b"MZ") { return Err("The download is not the file it should be".into()) }
    Ok((ver, dll))
}

// ---------------------------------------------------------------- Linux: vkBasalt

pub fn vkbasalt_installed() -> bool {
    let mut roots: Vec<PathBuf> = ["/usr", "/usr/local", "/run/host/usr"].iter().map(PathBuf::from).collect();
    if let Some(h) = std::env::var_os("HOME") { roots.push(PathBuf::from(h).join(".local")) }
    let layer = ["share/vulkan/implicit_layer.d/vkBasalt.json", "share/vulkan/implicit_layer.d/vkBasalt.x86_64.json"];
    let lib = ["lib/libvkbasalt.so", "lib64/libvkbasalt.so", "lib/x86_64-linux-gnu/libvkbasalt.so", "lib/vkbasalt/libvkbasalt.so"];
    roots.iter().any(|r| layer.iter().chain(lib.iter()).any(|p| r.join(p).exists())) || Path::new("/usr/lib/extensions/vulkan/vkBasalt").exists()
}

fn safe(id: &str) -> String { id.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '_' }).collect() }

/// Writes the effect file and config for one game and returns the config path.
pub fn write_vkbasalt(data: &Path, id: &str, look: &Look) -> Result<PathBuf, String> {
    let d = data.join("vkbasalt").join(safe(id));
    std::fs::create_dir_all(&d).map_err(err)?;
    let fx = d.join("Obsydyn.fx");
    std::fs::write(&fx, EFFECT).map_err(err)?;
    let conf = d.join("vkBasalt.conf");
    std::fs::write(&conf, vkbasalt_conf(look, &fx)).map_err(err)?;
    Ok(conf)
}

/// The environment that turns vkBasalt on for one start, or nothing when the look is off or vkBasalt is missing.
pub fn env_for(look: &Look, conf: &Path) -> Vec<(String, String)> {
    if !look.on { return vec![] }
    vec![("ENABLE_VKBASALT".into(), "1".into()), ("VKBASALT_CONFIG_FILE".into(), conf.to_string_lossy().into())]
}

fn load_look(a: &App, id: &str) -> Look {
    a.store.get_setting(None, &format!("look:{id}")).ok().flatten().and_then(|j| serde_json::from_str::<Look>(&j).ok()).map(Look::clamped).unwrap_or_default()
}

/// Called at a game's start on Linux: writes the config again from the saved look and returns the environment.
pub fn launch_env(a: &App, h: &tauri::AppHandle, id: &str) -> Vec<(String, String)> {
    if cfg!(windows) { return vec![] }
    let look = load_look(a, id);
    if !look.on || !vkbasalt_installed() { return vec![] }
    // never next to anti-cheat
    let Ok(Some(g)) = a.store.get_game(&GameId(id.into())) else { return vec![] };
    if crate::game_folder(&g).and_then(|d| anticheat(&d)).is_some() { return vec![] }
    let Ok(data) = h.path().app_data_dir() else { return vec![] };
    match write_vkbasalt(&data, id, &look) { Ok(conf) => env_for(&look, &conf), Err(_) => vec![] }
}

// ---------------------------------------------------------------- commands

#[derive(Serialize, Default)]
pub struct Status {
    pub platform: String, pub folder: String, pub exe: String, pub bits: u32,
    pub apis: Vec<String>, pub how: String, pub dll: String, pub dlls: Vec<String>,
    /** Why nothing can be installed, in plain English; empty when it can. */
    pub blocker: String, pub anticheat: String,
    pub installed: bool, pub installed_dll: String, pub version: String, pub backup: bool, pub other_dll: bool, pub shaders: bool,
    pub vkbasalt: bool, pub look: Look, pub presets: Vec<Look>,
}

fn exe_of(g: &obsydyn_core::Game) -> Option<PathBuf> {
    let e = g.exe.clone()?;
    if e.is_file() { return Some(e) }
    // a folder: its biggest program
    std::fs::read_dir(&e).ok()?.flatten().filter(|f| f.path().extension().map(|x| x.eq_ignore_ascii_case("exe")).unwrap_or(false)).max_by_key(|f| f.metadata().map(|m| m.len()).unwrap_or(0)).map(|f| f.path())
}

fn build_status(a: &App, id: &str) -> Result<Status, String> {
    let g = a.store.get_game(&GameId(id.into())).map_err(err)?.ok_or("unknown game")?;
    let look = load_look(a, id);
    let mut s = Status { platform: if cfg!(windows) { "windows" } else { "linux" }.into(), look, presets: PRESETS.iter().map(|p| preset(p)).collect(), vkbasalt: vkbasalt_installed(), ..Default::default() };
    if !cfg!(windows) {
        if g.exe.is_none() { s.blocker = "This game is started through its store, so Obsydyn cannot add an effect to it.".into() }
        if let Some(f) = crate::game_folder(&g).and_then(|d| anticheat(&d)) { s.blocker = format!("This game has anti-cheat ({f}). Obsydyn leaves it alone, because a changed dll next to it can get an account banned."); s.anticheat = f }
        return Ok(s);
    }
    let Some(folder) = crate::game_folder(&g) else { s.blocker = "This game has no folder on this PC (it is started through its store).".into(); return Ok(s) };
    s.folder = folder.to_string_lossy().into();
    let m = read_manifest(&folder);
    if let Some(m) = &m {
        s.installed = folder.join(&m.dll).is_file(); s.installed_dll = m.dll.clone(); s.version = m.version.clone(); s.backup = m.backup.is_some();
        s.shaders = folder.join("reshade-shaders").join("Shaders").read_dir().map(|d| d.flatten().count() > 1).unwrap_or(false);
    }
    if let Some(f) = anticheat(&folder) { s.anticheat = f.clone(); s.blocker = format!("This game has anti-cheat ({f}). Obsydyn leaves it alone, because a changed dll next to it can get an account banned."); return Ok(s) }
    let Some(exe) = exe_of(&g) else { s.blocker = "Obsydyn does not know this game's program yet.".into(); return Ok(s) };
    s.exe = exe.to_string_lossy().into();
    let d = detect(&exe, &folder);
    s.bits = d.bits; s.how = d.how.clone();
    s.apis = d.apis.iter().map(|a| a.label().to_string()).collect();
    let dlls = dll_choices(&d.apis);
    s.dlls = dlls.iter().map(|d| d.to_string()).collect();
    s.dll = dlls.first().map(|d| d.to_string()).unwrap_or_default();
    s.other_dll = !s.dll.is_empty() && !s.installed && folder.join(&s.dll).exists();
    if s.dll.is_empty() {
        s.blocker = if d.apis.contains(&Api::Vulkan) { "This game draws with Vulkan. ReShade needs its own installer for Vulkan games, which changes the system, so Obsydyn does not do it.".into() } else { "Obsydyn could not tell how this game draws.".into() };
    }
    Ok(s)
}

#[tauri::command(async)]
pub fn reshade_status(app: Shared, id: String) -> Result<Status, String> { let a = app.lock().map_err(err)?; build_status(&a, &id) }

/// Saves the look; writes it into ReShade's preset when ReShade is installed here, and into vkBasalt's config on Linux.
#[tauri::command(async)]
pub fn reshade_save(app: Shared, h: tauri::AppHandle, id: String, look: Look) -> Result<Status, String> {
    let look = look.clamped();
    let a = app.lock().map_err(err)?;
    a.store.set_setting(None, &format!("look:{id}"), &serde_json::to_string(&look).map_err(err)?).map_err(err)?;
    if cfg!(windows) {
        let g = a.store.get_game(&GameId(id.clone())).map_err(err)?.ok_or("unknown game")?;
        if let Some(f) = crate::game_folder(&g) { if read_manifest(&f).is_some() { write_look(&f, &look)? } }
    } else if let Ok(data) = h.path().app_data_dir() { let _ = write_vkbasalt(&data, &id, &look); }
    build_status(&a, &id)
}

/// Installs ReShade into the game's folder. The screen asks first and passes `replace_other` only after the
/// player agreed to keep a different dll as a backup.
#[tauri::command]
pub async fn reshade_install(app: Shared<'_>, id: String, dll: Option<String>, replace_other: bool) -> Result<Status, String> {
    if !cfg!(windows) { return Err("ReShade is for Windows. On Linux Obsydyn uses vkBasalt.".into()) }
    let (st, folder, look) = {
        let a = app.lock().map_err(err)?;
        let st = build_status(&a, &id)?;
        let g = a.store.get_game(&GameId(id.clone())).map_err(err)?.ok_or("unknown game")?;
        (st, crate::game_folder(&g), load_look(&a, &id))
    };
    if !st.blocker.is_empty() { return Err(st.blocker) }
    let folder = folder.ok_or("This game has no folder")?;
    let target = dll.filter(|d| st.dlls.contains(d)).unwrap_or(st.dll.clone());
    let bits = if st.bits == 32 { 32 } else { 64 };
    let (ver, bytes) = tauri::async_runtime::spawn_blocking(move || fetch_reshade_dll(bits)).await.map_err(err)??;
    install(&folder, &target, &bytes, &ver, replace_other, &look)?;
    let a = app.lock().map_err(err)?;
    build_status(&a, &id)
}

#[tauri::command(async)]
pub fn reshade_uninstall(app: Shared, id: String) -> Result<Status, String> {
    let a = app.lock().map_err(err)?;
    let g = a.store.get_game(&GameId(id.clone())).map_err(err)?.ok_or("unknown game")?;
    let folder = crate::game_folder(&g).ok_or("This game has no folder")?;
    uninstall(&folder)?;
    build_status(&a, &id)
}

/// Downloads the standard shader pack (the reshade-shaders repository) into the game's folder.
#[tauri::command]
pub async fn reshade_shaders(app: Shared<'_>, id: String) -> Result<Status, String> {
    let folder = {
        let a = app.lock().map_err(err)?;
        let g = a.store.get_game(&GameId(id.clone())).map_err(err)?.ok_or("unknown game")?;
        let f = crate::game_folder(&g).ok_or("This game has no folder")?;
        if read_manifest(&f).is_none() { return Err("Install ReShade for this game first.".into()) }
        f
    };
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        let zip = get("https://github.com/crosire/reshade-shaders/archive/refs/heads/slim.zip", 30 << 20)?;
        unpack_shaders(&zip, &folder).map(|_| ())
    }).await.map_err(err)??;
    let a = app.lock().map_err(err)?;
    build_status(&a, &id)
}

// ---------------------------------------------------------------- tests

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("obsydyn-reshade-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    /// A tiny PE file: one section whose virtual address equals its file offset, with an import table.
    fn fake_pe(bits64: bool, dlls: &[&str]) -> Vec<u8> {
        let mut b = vec![0u8; 0x1000];
        b[0] = b'M'; b[1] = b'Z'; b[0x3c..0x40].copy_from_slice(&0x80u32.to_le_bytes());
        let pe = 0x80;
        b[pe..pe + 4].copy_from_slice(b"PE\0\0");
        b[pe + 6..pe + 8].copy_from_slice(&1u16.to_le_bytes());
        let opt_size: u16 = if bits64 { 240 } else { 224 };
        b[pe + 20..pe + 22].copy_from_slice(&opt_size.to_le_bytes());
        b[pe + 24..pe + 26].copy_from_slice(&(if bits64 { 0x20bu16 } else { 0x10b }).to_le_bytes());
        let dd = pe + 24 + if bits64 { 112 } else { 96 };
        let table = 0x400u32;
        b[dd + 8..dd + 12].copy_from_slice(&table.to_le_bytes());
        let sec = pe + 24 + opt_size as usize;
        b[sec + 8..sec + 12].copy_from_slice(&0xC00u32.to_le_bytes());
        b[sec + 12..sec + 16].copy_from_slice(&0x400u32.to_le_bytes());
        b[sec + 16..sec + 20].copy_from_slice(&0xC00u32.to_le_bytes());
        b[sec + 20..sec + 24].copy_from_slice(&0x400u32.to_le_bytes());
        let mut name_at = 0x800usize;
        for (i, d) in dlls.iter().enumerate() {
            let o = table as usize + i * 20;
            b[o + 12..o + 16].copy_from_slice(&(name_at as u32).to_le_bytes());
            b[name_at..name_at + d.len()].copy_from_slice(d.as_bytes());
            name_at += d.len() + 1;
        }
        b
    }

    #[test]
    fn detects_api_from_imports() {
        let d = tmp("pe");
        for (dlls, want, bits64) in [(vec!["KERNEL32.dll", "d3d11.dll"], Api::Dx11, true), (vec!["d3d9.dll"], Api::Dx9, false), (vec!["USER32.dll", "d3d12.dll", "dxgi.dll"], Api::Dx12, true), (vec!["vulkan-1.dll"], Api::Vulkan, true), (vec!["OPENGL32.dll"], Api::OpenGl, false)] {
            let f = d.join("game.exe");
            std::fs::write(&f, fake_pe(bits64, &dlls)).unwrap();
            let r = detect(&f, &d);
            assert_eq!(r.apis.first(), Some(&want), "{dlls:?}");
            assert_eq!(r.bits, if bits64 { 64 } else { 32 });
            assert_eq!(r.how, "imports");
        }
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn detects_from_text_and_folder() {
        let d = tmp("text");
        let f = d.join("engine.exe");
        let mut b = fake_pe(true, &["KERNEL32.dll"]);
        b.extend_from_slice(b"....D3D11.DLL....vulkan-1.dll");
        std::fs::write(&f, b).unwrap();
        let r = detect(&f, &d);
        assert_eq!(r.how, "text");
        assert_eq!(r.apis, vec![Api::Dx11, Api::Vulkan]);
        assert_eq!(dll_choices(&r.apis), vec!["dxgi.dll"]);
        // nothing in the file, a Unity data folder: DirectX 11
        let u = tmp("unity");
        std::fs::write(u.join("g.exe"), fake_pe(true, &["KERNEL32.dll"])).unwrap();
        std::fs::create_dir(u.join("g_Data")).unwrap();
        assert_eq!(detect(&u.join("g.exe"), &u).apis, vec![Api::Dx11]);
        let _ = std::fs::remove_dir_all(d); let _ = std::fs::remove_dir_all(u);
    }

    #[test]
    fn dlls_per_api() {
        assert_eq!(Api::Dx9.dll(), Some("d3d9.dll"));
        assert_eq!(Api::Dx12.dll(), Some("dxgi.dll"));
        assert_eq!(Api::OpenGl.dll(), Some("opengl32.dll"));
        assert_eq!(Api::Vulkan.dll(), None);
        assert_eq!(dll_choices(&[Api::Dx11, Api::Dx9]), vec!["dxgi.dll", "d3d9.dll"]);
    }

    #[test]
    fn ini_and_conf_text() {
        let l = preset("vivid");
        let p = preset_ini(&l);
        assert!(p.contains("Techniques=ObsydynLook@Obsydyn.fx"));
        assert!(p.contains("[Obsydyn.fx]") && p.contains("Saturation=1.5000") && p.contains("Sharpness=0.4500"));
        assert!(preset_ini(&preset("off")).contains("Techniques=\n"));
        let c = vkbasalt_conf(&l, Path::new("C:\\x\\Obsydyn.fx"));
        assert!(c.contains("effects = obsydyn") && c.contains("obsydyn = C:/x/Obsydyn.fx") && c.contains("Vibrance = 0.5000"));
        assert!(reshade_ini().contains("PresetPath=.\\ReShadePreset.ini"));
        assert_eq!(preset("nonsense"), Look::default());
        assert!(PRESETS.iter().all(|p| preset(p).clone().clamped() == preset(p)));
        let wild = Look { sharpness: 900, saturation: -900, preset: "a b".into(), ..Look::default() }.clamped();
        assert_eq!((wild.sharpness, wild.saturation, wild.preset.as_str()), (100, -50, "custom"));
    }

    #[test]
    fn install_backup_and_uninstall() {
        let d = tmp("inst");
        let look = preset("natural");
        // a different dxgi.dll is there: refused without consent, nothing changed
        std::fs::write(d.join("dxgi.dll"), b"OTHER").unwrap();
        assert_eq!(install(&d, "dxgi.dll", b"MZreshade", "6.9.0", false, &look).unwrap_err(), OTHER_DLL);
        assert_eq!(std::fs::read(d.join("dxgi.dll")).unwrap(), b"OTHER");
        assert!(!d.join(MANIFEST).exists());
        // with consent: kept as a backup
        install(&d, "dxgi.dll", b"MZreshade", "6.9.0", true, &look).unwrap();
        assert_eq!(std::fs::read(d.join("dxgi.dll")).unwrap(), b"MZreshade");
        assert_eq!(std::fs::read(d.join("dxgi.dll.obsydyn-backup")).unwrap(), b"OTHER");
        assert!(d.join("ReShade.ini").exists() && d.join("reshade-shaders/Shaders/Obsydyn.fx").exists());
        assert!(std::fs::read_to_string(d.join("ReShadePreset.ini")).unwrap().contains("ObsydynLook"));
        // a second install of ours updates in place and keeps the backup
        install(&d, "dxgi.dll", b"MZreshade2", "7.0.0", false, &look).unwrap();
        assert_eq!(read_manifest(&d).unwrap().backup.as_deref(), Some("dxgi.dll.obsydyn-backup"));
        // uninstall: the other dll is back, everything of ours is gone
        uninstall(&d).unwrap();
        assert_eq!(std::fs::read(d.join("dxgi.dll")).unwrap(), b"OTHER");
        for gone in ["ReShade.ini", "ReShadePreset.ini", "reshade-shaders", MANIFEST, "dxgi.dll.obsydyn-backup"] { assert!(!d.join(gone).exists(), "{gone}") }
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn uninstall_keeps_foreign_files() {
        let d = tmp("keep");
        std::fs::write(d.join("ReShade.ini"), "mine").unwrap();
        install(&d, "d3d9.dll", b"MZabc", "6.9.0", false, &preset("sharp")).unwrap();
        assert_eq!(std::fs::read_to_string(d.join("ReShade.ini")).unwrap(), "mine");
        // someone replaced the dll since: not removed
        std::fs::write(d.join("d3d9.dll"), b"MZsomething else entirely").unwrap();
        assert!(uninstall(&d).is_err());
        assert!(d.join("d3d9.dll").exists());
        std::fs::write(d.join("d3d9.dll"), b"MZabc").unwrap();
        uninstall(&d).unwrap();
        assert_eq!(std::fs::read_to_string(d.join("ReShade.ini")).unwrap(), "mine");
        assert!(!d.join("d3d9.dll").exists());
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn refuses_anticheat() {
        let d = tmp("ac");
        std::fs::create_dir(d.join("EasyAntiCheat")).unwrap();
        assert!(anticheat(&d).is_some());
        let e = install(&d, "dxgi.dll", b"MZ", "1", true, &preset("natural")).unwrap_err();
        assert!(e.contains("anti-cheat"), "{e}");
        assert!(!d.join("dxgi.dll").exists() && !d.join(MANIFEST).exists());
        // anti-cheat next to the program's parent (Binaries/Win64 under the game root)
        let root = tmp("ac2").join("one").join("two").join("Game");
        std::fs::create_dir_all(root.join("Binaries").join("Win64")).unwrap();
        std::fs::write(root.join("BEService.exe"), b"x").unwrap();
        assert!(anticheat(&root.join("Binaries").join("Win64")).is_some());
        let clean = tmp("ac3");
        assert!(anticheat(&clean).is_none());
        let _ = std::fs::remove_dir_all(d); let _ = std::fs::remove_dir_all(clean);
    }

    /// A zip with stored entries, written by hand, behind some bytes like an installer.
    fn make_zip(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut out = b"MZ-installer-stub".to_vec();
        let base = out.len();
        let mut cd = vec![];
        for (name, data) in files {
            let off = (out.len() - base) as u32;
            let crc = crc32(data);
            out.extend_from_slice(&[0x50, 0x4b, 3, 4, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            out.extend_from_slice(&crc.to_le_bytes()); out.extend_from_slice(&(data.len() as u32).to_le_bytes()); out.extend_from_slice(&(data.len() as u32).to_le_bytes());
            out.extend_from_slice(&(name.len() as u16).to_le_bytes()); out.extend_from_slice(&0u16.to_le_bytes());
            out.extend_from_slice(name.as_bytes()); out.extend_from_slice(data);
            cd.extend_from_slice(&[0x50, 0x4b, 1, 2, 20, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            cd.extend_from_slice(&crc.to_le_bytes()); cd.extend_from_slice(&(data.len() as u32).to_le_bytes()); cd.extend_from_slice(&(data.len() as u32).to_le_bytes());
            cd.extend_from_slice(&(name.len() as u16).to_le_bytes());
            cd.extend_from_slice(&[0; 12]); cd.extend_from_slice(&off.to_le_bytes()); cd.extend_from_slice(name.as_bytes());
        }
        let cd_off = (out.len() - base) as u32;
        out.extend_from_slice(&cd);
        out.extend_from_slice(&[0x50, 0x4b, 5, 6, 0, 0, 0, 0]);
        out.extend_from_slice(&(files.len() as u16).to_le_bytes()); out.extend_from_slice(&(files.len() as u16).to_le_bytes());
        out.extend_from_slice(&(cd.len() as u32).to_le_bytes()); out.extend_from_slice(&cd_off.to_le_bytes()); out.extend_from_slice(&0u16.to_le_bytes());
        out
    }

    #[test]
    fn zip_reads_and_unpacks_shaders() {
        let z = make_zip(&[("ReShade64.dll", b"MZ64"), ("ReShade32.dll", b"MZ32")]);
        let (e, delta) = zip_entries(&z).unwrap();
        let e64 = e.iter().find(|e| e.name == "ReShade64.dll").unwrap();
        assert_eq!(zip_read(&z, delta, e64).unwrap(), b"MZ64");
        // a flipped byte fails the checksum
        let mut bad = z.clone();
        let i = bad.windows(4).position(|w| w == b"MZ64").unwrap();
        bad[i + 2] = b'X';
        let (e, delta) = zip_entries(&bad).unwrap();
        assert!(zip_read(&bad, delta, e.iter().find(|e| e.name == "ReShade64.dll").unwrap()).is_err());
        assert!(zip_entries(b"not a zip at all, just text").is_err());

        let pack = make_zip(&[("reshade-shaders-slim/Shaders/Deband.fx", b"fx"), ("reshade-shaders-slim/Textures/lut.png", b"png"), ("reshade-shaders-slim/README.md", b"no"), ("reshade-shaders-slim/Shaders/../../evil.dll", b"x"), ("reshade-shaders-slim/Shaders/Obsydyn.fx", b"not ours")]);
        let d = tmp("pack");
        assert_eq!(unpack_shaders(&pack, &d).unwrap(), 2);
        assert!(d.join("reshade-shaders/Shaders/Deband.fx").exists() && d.join("reshade-shaders/Textures/lut.png").exists());
        assert!(!d.join("reshade-shaders/README.md").exists() && !d.join("evil.dll").exists() && !d.join("reshade-shaders/Shaders/Obsydyn.fx").exists());
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn finds_newest_installer_link() {
        let html = r#"<a href="downloads/ReShade_Setup_6.9.0.exe">x</a> <a href="downloads/ReShade_Setup_6.9.0_Addon.exe">y</a> <a href="downloads/ReShade_Setup_6.10.1.exe">z</a>"#;
        let (v, u) = parse_setup_link(html).unwrap();
        assert_eq!(v, "6.10.1");
        assert_eq!(u, "https://reshade.me/downloads/ReShade_Setup_6.10.1.exe");
        assert!(parse_setup_link("nothing here").is_none());
    }

    #[test]
    fn linux_config_and_env() {
        let d = tmp("vk");
        let look = preset("cinematic");
        let conf = write_vkbasalt(&d, "steam:123", &look).unwrap();
        assert!(conf.is_file() && conf.parent().unwrap().join("Obsydyn.fx").is_file());
        let env = env_for(&look, &conf);
        assert_eq!(env[0], ("ENABLE_VKBASALT".to_string(), "1".to_string()));
        assert_eq!(env[1].0, "VKBASALT_CONFIG_FILE");
        assert!(env_for(&preset("off"), &conf).is_empty());
        let _ = std::fs::remove_dir_all(d);
    }

    /// Real files on this PC: set OBSYDYN_TEST_ZIP (the installer or the shader zip). Nothing is written to a game.
    #[test]
    #[ignore = "needs a downloaded file"]
    fn real_archive() {
        let p = std::env::var("OBSYDYN_TEST_ZIP").unwrap();
        let z = std::fs::read(p).unwrap();
        let (e, delta) = zip_entries(&z).unwrap();
        for x in &e { if !x.name.ends_with('/') { zip_read(&z, delta, x).unwrap(); } }
        println!("{} entries ok", e.len());
    }
}
