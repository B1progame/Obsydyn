//! Trailers from YouTube through yt-dlp, for games whose store has none (or when YouTube is
//! preferred). yt-dlp is looked for next to Obsydyn's data, then on PATH; Settings can fetch the
//! official release into Obsydyn's data folder.

use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

#[cfg(windows)]
const EXE: &str = "yt-dlp.exe";
#[cfg(not(windows))]
const EXE: &str = "yt-dlp";

#[cfg(windows)]
const RELEASE: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe";
#[cfg(all(not(windows), target_arch = "aarch64"))]
const RELEASE: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux_aarch64";
#[cfg(all(not(windows), not(target_arch = "aarch64")))]
const RELEASE: &str = "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux";

pub(crate) fn own_path(dir: &Path) -> PathBuf { own(dir) }

fn own(dir: &Path) -> PathBuf {
    dir.join("tools").join(EXE)
}

/// Where yt-dlp is: Obsydyn's own copy first, then PATH.
pub fn find(dir: &Path) -> Option<PathBuf> {
    let mine = own(dir);
    if mine.is_file() { return Some(mine) }
    std::env::var_os("PATH").and_then(|p| std::env::split_paths(&p).map(|d| d.join(EXE)).find(|f| f.is_file()))
}

/// Downloads the official yt-dlp release into Obsydyn's data folder.
pub fn install(dir: &Path) -> Result<PathBuf, String> {
    let res = ureq::get(RELEASE).timeout(Duration::from_secs(120)).call().map_err(|e| e.to_string())?;
    let mut bytes = Vec::new();
    res.into_reader().take(80 * 1024 * 1024).read_to_end(&mut bytes).map_err(|e| e.to_string())?;
    if bytes.len() < 1024 * 1024 { return Err("the download was incomplete".into()) }
    let to = own(dir);
    std::fs::create_dir_all(to.parent().unwrap()).map_err(|e| e.to_string())?;
    let part = to.with_extension("part");
    std::fs::write(&part, &bytes).map_err(|e| e.to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&part, std::fs::Permissions::from_mode(0o755)).map_err(|e| e.to_string())?;
    }
    std::fs::rename(&part, &to).map_err(|e| e.to_string())?;
    Ok(to)
}

/// The search YouTube gets for a game's trailer.
pub fn query(title: &str) -> String {
    let t: String = title.chars().filter(|c| !c.is_control()).take(80).collect();
    format!("ytsearch3:{} official trailer", t.trim())
}

/// H.264 up to 1080p for Windows; on Linux the WebKitGTK may have no H.264 decoder and decodes in software, so a 720p VP9 WebM is wanted first.
fn format() -> &'static str {
    if cfg!(windows) { "bv*[height<=1080][vcodec^=avc1][ext=mp4]/bv*[height<=1080][ext=mp4]/b[ext=mp4]/b" }
    else { "bv*[height<=720][vcodec^=vp09][ext=webm]/bv*[height<=1080][vcodec^=avc1][ext=mp4]/bv*[height<=1080][ext=mp4]/b[ext=mp4]/b" }
}

/// A direct address of the first short trailer YouTube finds for the game: video only (the
/// background is muted), H.264 up to 1080p so every webview plays it.
pub fn trailer(bin: &Path, title: &str) -> Result<Option<String>, String> {
    if title.trim().is_empty() { return Ok(None) }
    let mut cmd = Command::new(bin);
    cmd.args([
        "--no-warnings", "--no-playlist", "--quiet", "--simulate", "--get-url",
        "--match-filter", "duration < 600 & !is_live",
        "-f", format(),
    ]);
    cmd.arg(query(title)).stdout(Stdio::piped()).stderr(Stdio::null()).stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // no console window
    }
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let out = child.stdout.take().ok_or("no output")?;
    // the first address is enough: stop yt-dlp once it is there, or after half a minute
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let line = BufReader::new(out).lines().map_while(Result::ok).find(|l| l.starts_with("https://"));
        let _ = tx.send(line);
    });
    let got = rx.recv_timeout(Duration::from_secs(30)).ok().flatten();
    let _ = child.kill();
    let _ = child.wait();
    Ok(got)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_youtube_for_the_game_s_trailer() {
        assert_eq!(query("Trailmakers"), "ytsearch3:Trailmakers official trailer");
        assert_eq!(query("  A\nB  "), "ytsearch3:AB official trailer");
    }

    #[test]
    fn finds_nothing_without_yt_dlp() {
        let d = std::env::temp_dir().join("obs-ytdlp-none");
        assert!(own(&d).ends_with(Path::new("tools").join(EXE)));
    }
}
