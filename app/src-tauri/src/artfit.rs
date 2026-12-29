//! A background made for the screen it is shown on: cut to the part that is seen, brought to the screen's own size and
//! kept on disk, so it is worked out once. Enlarging follows the edges of the picture (the method of AMD's FidelityFX
//! Super Resolution 1, EASU and RCAS, written anew for the processor) instead of smearing over them.
//! A picture with far more pixels than the screen is made smaller: less to hold and to draw on every frame.
use image::{imageops, RgbImage};
use std::path::Path;

/// Nothing is made larger than this, whatever the screen.
const MAX_W: u32 = 3840;
const MAX_H: u32 = 2160;
/// How many finished backgrounds stay on disk.
const KEEP: usize = 240;

type Px = [f32; 3];
struct Pic { w: usize, h: usize, p: Vec<Px> }
impl Pic {
    fn at(&self, x: isize, y: isize) -> Px { self.p[y.clamp(0, self.h as isize - 1) as usize * self.w + x.clamp(0, self.w as isize - 1) as usize] }
}

/// Runs `f` for every row, on at most half of the processor's cores: the interface goes on meanwhile.
fn rows(w: usize, h: usize, f: impl Fn(usize, &mut [Px]) + Sync) -> Pic {
    let mut p = vec![[0f32; 3]; w * h];
    let n = std::thread::available_parallelism().map(|n| n.get() / 2).unwrap_or(1).clamp(1, 8);
    let each = h.div_ceil(n).max(1);
    std::thread::scope(|s| {
        for (i, part) in p.chunks_mut(each * w).enumerate() {
            let f = &f;
            s.spawn(move || for (j, row) in part.chunks_mut(w).enumerate() { f(i * each + j, row) });
        }
    });
    Pic { w, h, p }
}

fn luma(c: Px) -> f32 { c[2] * 0.5 + c[0] * 0.5 + c[1] }

/// One corner's share of the edge direction and of how much of an edge it is.
fn edge(dir: &mut [f32; 2], len: &mut f32, w: f32, up: f32, left: f32, mid: f32, right: f32, down: f32) {
    for (i, (a, b)) in [(left, right), (up, down)].into_iter().enumerate() {
        let d = b - a;
        dir[i] += d * w;
        let most = (b - mid).abs().max((mid - a).abs());
        let l = if most > 0.0 { (d.abs() / most).min(1.0) } else { 0.0 };
        *len += l * l * w;
    }
}

/// Edge-following enlargement, meant for up to twice the size at a time.
fn easu(s: &Pic, w: usize, h: usize) -> Pic {
    let (kx, ky) = (s.w as f32 / w as f32, s.h as f32 / h as f32);
    rows(w, h, |y, row| {
        let fy = (y as f32 + 0.5) * ky - 0.5;
        let (iy, py) = (fy.floor() as isize, fy - fy.floor());
        for (x, out) in row.iter_mut().enumerate() {
            let fx = (x as f32 + 0.5) * kx - 0.5;
            let (ix, px) = (fx.floor() as isize, fx - fx.floor());
            const TAPS: [(isize, isize); 12] = [(0, -1), (1, -1), (-1, 0), (0, 0), (1, 0), (2, 0), (-1, 1), (0, 1), (1, 1), (2, 1), (0, 2), (1, 2)];
            let t: [Px; 12] = TAPS.map(|(a, b)| s.at(ix + a, iy + b));
            let l = t.map(luma);
            let [b, c, e, f, g, hh, i, j, k, ll, n, o] = l;
            let (mut dir, mut len) = ([0f32; 2], 0f32);
            edge(&mut dir, &mut len, (1.0 - px) * (1.0 - py), b, e, f, g, j);
            edge(&mut dir, &mut len, px * (1.0 - py), c, f, g, hh, k);
            edge(&mut dir, &mut len, (1.0 - px) * py, f, i, j, k, n);
            edge(&mut dir, &mut len, px * py, g, j, k, ll, o);
            let r = dir[0] * dir[0] + dir[1] * dir[1];
            let d = if r < 1.0 / 32768.0 { [1.0, 0.0] } else { let q = r.sqrt().recip(); [dir[0] * q, dir[1] * q] };
            let len = (len * 0.5) * (len * 0.5);
            let stretch = (d[0] * d[0] + d[1] * d[1]) / d[0].abs().max(d[1].abs());
            let size = [1.0 + (stretch - 1.0) * len, 1.0 - 0.5 * len];
            let lob = 0.5 + (0.25 - 0.04 - 0.5) * len;
            let clip = 1.0 / lob;
            let (mut sum, mut all) = ([0f32; 3], 0f32);
            for (&(a, b), c) in TAPS.iter().zip(&t) {
                let (ox, oy) = (a as f32 - px, b as f32 - py);
                let (vx, vy) = ((ox * d[0] + oy * d[1]) * size[0], (oy * d[0] - ox * d[1]) * size[1]);
                let d2 = (vx * vx + vy * vy).min(clip);
                let (wb, wa) = (0.4 * d2 - 1.0, lob * d2 - 1.0);
                let weight = (25.0 / 16.0 * wb * wb - 9.0 / 16.0) * wa * wa;
                for q in 0..3 { sum[q] += c[q] * weight }
                all += weight;
            }
            // never brighter or darker than the four pixels around: no halos
            for q in 0..3 {
                let near = [t[3][q], t[4][q], t[7][q], t[8][q]];
                let (lo, hi) = near.iter().fold((f32::MAX, f32::MIN), |(l, h), &v| (l.min(v), h.max(v)));
                out[q] = (sum[q] / all).clamp(lo, hi);
            }
        }
    })
}

/// Sharpens as far as nothing clips, and less where it is only noise.
fn rcas(s: &Pic, amount: f32) -> Pic {
    rows(s.w, s.h, |y, row| {
        for (x, out) in row.iter_mut().enumerate() {
            let (x, y) = (x as isize, y as isize);
            let (e, near) = (s.at(x, y), [s.at(x, y - 1), s.at(x - 1, y), s.at(x + 1, y), s.at(x, y + 1)]);
            let mut lobe = f32::MIN;
            for q in 0..3 {
                let (lo, hi) = near.iter().fold((f32::MAX, f32::MIN), |(l, h), v| (l.min(v[q]), h.max(v[q])));
                let (a, b) = (lo.min(e[q]) / (4.0 * hi).max(1e-5), (1.0 - hi.max(e[q])) / (4.0 * lo - 4.0).min(-1e-5));
                lobe = lobe.max((-a).max(b));
            }
            let l = near.map(luma);
            let le = luma(e);
            let (lo, hi) = l.iter().fold((le, le), |(a, b), &v| (a.min(v), b.max(v)));
            let noise = if hi > lo { ((l.iter().sum::<f32>() * 0.25 - le).abs() / (hi - lo)).min(1.0) } else { 0.0 };
            let lobe = lobe.clamp(-0.1875, 0.0) * amount * (1.0 - 0.5 * noise);
            for q in 0..3 { out[q] = ((near.iter().map(|v| v[q]).sum::<f32>() * lobe + e[q]) / (4.0 * lobe + 1.0)).clamp(0.0, 1.0) }
        }
    })
}

/// The part of a `w` x `h` picture that fills a `tw` x `th` area, at `at` (0 to 1) like CSS `object-position`.
fn seen(w: u32, h: u32, tw: u32, th: u32, at: (f32, f32)) -> (u32, u32, u32, u32) {
    let k = (w as f64 / tw as f64).min(h as f64 / th as f64);
    let (cw, ch) = (((tw as f64 * k).round() as u32).clamp(1, w), ((th as f64 * k).round() as u32).clamp(1, h));
    let place = |room: u32, a: f32| (room as f32 * a.clamp(0.0, 1.0)).round() as u32;
    (place(w - cw, at.0), place(h - ch, at.1), cw, ch)
}

/// `None`: the picture suits the screen as it is.
fn fit(bytes: &[u8], tw: u32, th: u32, at: (f32, f32)) -> Result<Option<Vec<u8>>, String> {
    let img = image::load_from_memory(bytes).map_err(|e| e.to_string())?;
    let (w, h) = (img.width(), img.height());
    if w < 64 || h < 64 || tw < 64 || th < 64 { return Ok(None) }
    let k = (MAX_W as f64 / tw as f64).min(MAX_H as f64 / th as f64).min(1.0);
    let (tw, th) = ((tw as f64 * k).round() as u32, (th as f64 * k).round() as u32);
    let (x, y, cw, ch) = seen(w, h, tw, th, at);
    let grow = tw as f32 / cw as f32;
    if grow <= 1.05 && (w as u64 * h as u64) < tw as u64 * th as u64 * 3 / 2 { return Ok(None) }
    let cut = imageops::crop_imm(&img.to_rgb8(), x, y, cw, ch).to_image();
    drop(img);
    let out = if grow <= 1.05 {
        imageops::resize(&cut, tw, th, imageops::FilterType::Lanczos3)
    } else {
        let mut p = Pic { w: cw as usize, h: ch as usize, p: cut.pixels().map(|c| c.0.map(|v| v as f32 / 255.0)).collect() };
        // in even steps of at most double: one big step leaves stairs
        let n = grow.log2().ceil().clamp(1.0, 4.0) as i32;
        for i in 1..=n {
            let g = (grow as f64).powf(i as f64 / n as f64);
            let (a, b) = if i == n { (tw as usize, th as usize) } else { ((cw as f64 * g).round() as usize, (ch as f64 * g).round() as usize) };
            p = easu(&p, a, b);
        }
        let p = rcas(&p, 0.87);
        RgbImage::from_raw(tw, th, p.p.iter().flat_map(|c| c.map(|v| (v * 255.0 + 0.5) as u8)).collect()).ok_or("size")?
    };
    let mut o = std::io::Cursor::new(Vec::new());
    out.write_with_encoder(image::codecs::jpeg::JpegEncoder::new_with_quality(&mut o, 92)).map_err(|e| e.to_string())?;
    Ok(Some(o.into_inner()))
}

/// The oldest finished backgrounds go once there are too many.
fn prune(dir: &Path) {
    let mut all: Vec<_> = std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path()))).collect();
    if all.len() <= KEEP { return }
    all.sort();
    for (_, p) in &all[..all.len() - KEEP] { let _ = std::fs::remove_file(p); }
}

/// The background at `src` (a web address or a data URL) for an area of `tw` x `th` screen pixels; empty when it is
/// good as it is. One at a time: racing through the games must not take the whole processor.
pub fn background(src: &str, tw: u32, th: u32, at: (f32, f32), cache: &Path) -> Result<Vec<u8>, String> {
    use std::hash::{Hash, Hasher};
    static ONE: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let mut h = std::collections::hash_map::DefaultHasher::new();
    (1u8, src, tw, th, (at.0 * 100.0) as i32, (at.1 * 100.0) as i32).hash(&mut h);
    let file = cache.join(format!("{:016x}", h.finish()));
    if let Ok(b) = std::fs::read(&file) { return Ok(b) }
    let _one = ONE.lock().unwrap_or_else(|e| e.into_inner());
    if let Ok(b) = std::fs::read(&file) { return Ok(b) }
    let bytes = crate::artimg::source(src)?;
    let done = fit(&bytes, tw, th, at)?.unwrap_or_default();
    let _ = std::fs::create_dir_all(cache);
    let part = file.with_extension("part");
    if std::fs::write(&part, &done).is_ok() { let _ = std::fs::rename(&part, &file); }
    prune(cache);
    Ok(done)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(w: u32, h: u32, f: impl Fn(u32, u32) -> [u8; 3]) -> Vec<u8> {
        let mut o = std::io::Cursor::new(Vec::new());
        RgbImage::from_fn(w, h, |x, y| image::Rgb(f(x, y))).write_to(&mut o, image::ImageFormat::Png).unwrap();
        o.into_inner()
    }

    #[test]
    fn a_banner_becomes_as_large_as_the_screen() {
        let out = fit(&png(480, 155, |x, _| [x as u8, 80, 200]), 960, 540, (0.85, 0.45)).unwrap().unwrap();
        let i = image::load_from_memory(&out).unwrap();
        assert_eq!((i.width(), i.height()), (960, 540));
    }

    #[test]
    fn what_fits_is_left_alone_and_what_is_far_too_large_made_smaller() {
        assert!(fit(&png(640, 360, |_, _| [9, 9, 9]), 640, 360, (0.5, 0.5)).unwrap().is_none());
        let i = image::load_from_memory(&fit(&png(1280, 720, |_, _| [9, 9, 9]), 640, 360, (0.5, 0.5)).unwrap().unwrap()).unwrap();
        assert_eq!((i.width(), i.height()), (640, 360));
        assert!(fit(b"no picture", 640, 360, (0.5, 0.5)).is_err());
    }

    #[test]
    fn the_same_part_is_seen_as_before() {
        assert_eq!(seen(1920, 620, 1920, 1080, (1.0, 0.5)), (818, 0, 1102, 620));
        assert_eq!(seen(1000, 1000, 1000, 500, (0.5, 0.0)), (0, 0, 1000, 500));
    }

    #[test]
    fn an_edge_stays_an_edge_without_halos_and_flat_stays_flat() {
        let half = |x: usize| if x < 20 { [0.2f32; 3] } else { [0.8; 3] };
        let s = Pic { w: 40, h: 20, p: (0..800).map(|i| half(i % 40)).collect() };
        let up = easu(&s, 80, 40);
        assert!(up.p.iter().all(|c| c.iter().all(|v| (0.1999..=0.8001).contains(v))));
        let row = &up.p[20 * 80..21 * 80];
        assert!((row[5][0] - 0.2).abs() < 1e-4 && (row[75][0] - 0.8).abs() < 1e-4);
        // plain smoothing spreads this step over about four pixels
        assert!(rcas(&up, 0.87).p[20 * 80..21 * 80].iter().filter(|c| c[0] > 0.26 && c[0] < 0.74).count() <= 2, "{row:?}");
    }

    /// `ART_IN=a.jpg ART_OUT=b.jpg cargo test --release -- --ignored a_real_background`
    #[test]
    #[ignore]
    fn a_real_background() {
        let b = std::fs::read(std::env::var("ART_IN").unwrap()).unwrap();
        let t = std::time::Instant::now();
        let out = fit(&b, 3840, 2160, (0.85, 0.45)).unwrap().unwrap();
        eprintln!("{:?}, {} KB", t.elapsed(), out.len() / 1024);
        std::fs::write(std::env::var("ART_OUT").unwrap(), out).unwrap();
    }
}
