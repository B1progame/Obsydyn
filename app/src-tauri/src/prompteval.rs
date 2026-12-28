//! Measured evaluation of the prompt detector: synthetic screens with prompts (positive) and with
//! round things that are not prompts (negative). Screenshots of games stay in review/ (never
//! committed); they are used only when the folder is there.

use super::*;

const N: usize = 480;

struct Rng(u64);
impl Rng {
    fn f(&mut self) -> f32 { self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (self.0 >> 40) as f32 / 16777216.0 }
    fn range(&mut self, a: f32, b: f32) -> f32 { a + (b - a) * self.f() }
    fn pick<T: Copy>(&mut self, v: &[T]) -> T { v[(self.f() * v.len() as f32) as usize % v.len()] }
}

fn background(kind: usize, r: &mut Rng) -> Rgb {
    let mut px = vec![0u8; N * N * 3];
    let base = [r.range(20.0, 210.0), r.range(20.0, 210.0), r.range(20.0, 210.0)];
    let (p1, p2) = (r.f() * 6.0, r.f() * 6.0);
    for y in 0..N { for x in 0..N {
        let k = match kind % 4 {
            0 => (r.f() - 0.5) * 4.0,
            1 => 30.0 * ((x as f32 / 47.0 + p1).sin() + (y as f32 / 31.0 + p2).cos()) + (r.f() - 0.5) * 14.0,
            2 => (x + y) as f32 / 8.0 - 60.0,
            _ => (((x / 23 + y / 17) % 3) as f32 - 1.0) * 22.0 + (r.f() - 0.5) * 8.0,
        };
        for c in 0..3 { px[(y * N + x) * 3 + c] = (base[c] + k).clamp(0.0, 255.0) as u8 }
    } }
    Rgb { w: N, h: N, px }
}

/// Paints where `f` (badge coordinates, radius 1) gives a colour, anti-aliased.
fn paint(img: &mut Rgb, cx: f32, cy: f32, r: f32, f: impl Fn(f32, f32) -> Option<[u8; 3]>) {
    let e = r * 1.3 + 2.0;
    for y in (cy - e).max(0.0) as usize..(cy + e).min(img.h as f32) as usize {
        for x in (cx - e).max(0.0) as usize..(cx + e).min(img.w as f32) as usize {
            let o = (y * img.w + x) * 3;
            let old = [img.px[o], img.px[o + 1], img.px[o + 2]];
            let mut sum = [0f32; 3];
            for sy in 0..3 { for sx in 0..3 {
                let u = (x as f32 + (sx as f32 + 0.5) / 3.0 - cx) / r;
                let v = (y as f32 + (sy as f32 + 0.5) / 3.0 - cy) / r;
                let c = f(u, v).unwrap_or(old);
                for k in 0..3 { sum[k] += c[k] as f32 }
            } }
            for k in 0..3 { img.px[o + k] = (sum[k] / 9.0) as u8 }
        }
    }
}

fn blur(img: &mut Rgb, times: usize) {
    for _ in 0..times {
        let src = img.px.clone();
        for y in 1..img.h - 1 { for x in 1..img.w - 1 { for c in 0..3 {
            let mut s = 0u32;
            for (dy, wy) in [(0usize, 1u32), (1, 2), (2, 1)] { for (dx, wx) in [(0usize, 1u32), (1, 2), (2, 1)] { s += wy * wx * src[((y + dy - 1) * img.w + x + dx - 1) * 3 + c] as u32 } }
            img.px[(y * img.w + x) * 3 + c] = (s / 16) as u8;
        } } }
    }
}

fn near(u: f32, v: f32, segs: &[[f32; 4]], half: f32) -> bool { segs.iter().any(|s| seg_dist(u, v, s) < half) }

fn lines(p: &[(f32, f32)]) -> Vec<[f32; 4]> { p.windows(2).map(|w| [w[0].0, w[0].1, w[1].0, w[1].1]).collect() }

fn arc(cx: f32, cy: f32, rx: f32, ry: f32, a0: f32, a1: f32) -> Vec<(f32, f32)> {
    (0..=10).map(|i| { let a = (a0 + (a1 - a0) * i as f32 / 10.0).to_radians(); (cx + rx * a.cos(), cy + ry * a.sin()) }).collect()
}

fn inside_tri(u: f32, v: f32, p: [(f32, f32); 3]) -> bool {
    let s: Vec<f32> = (0..3).map(|i| { let (a, b) = (p[i], p[(i + 1) % 3]); (b.0 - a.0) * (v - a.1) - (b.1 - a.1) * (u - a.0) }).collect();
    s.iter().all(|&x| x >= 0.0) || s.iter().all(|&x| x <= 0.0)
}

/// The signs of the positive set, drawn independently of the detector's templates.
fn sign(g: Glyph, u: f32, v: f32, half: f32) -> bool {
    let l = |p: &[(f32, f32)]| near(u, v, &lines(p), half);
    match g {
        Glyph::A => l(&[(-0.40, 0.52), (0.0, -0.52), (0.40, 0.52)]) || l(&[(-0.22, 0.20), (0.22, 0.20)]),
        Glyph::B => { let mut p = vec![(-0.28, 0.52), (-0.28, -0.52)]; p.extend(arc(-0.02, -0.27, 0.28, 0.25, -90.0, 90.0)); p.push((-0.28, -0.02)); let mut q = vec![(-0.28, -0.02)]; q.extend(arc(0.0, 0.25, 0.31, 0.27, -90.0, 90.0)); q.push((-0.28, 0.52)); l(&p) || l(&q) }
        Glyph::X => l(&[(-0.36, -0.50), (0.36, 0.50)]) || l(&[(0.36, -0.50), (-0.36, 0.50)]),
        Glyph::Y => l(&[(-0.38, -0.50), (0.0, 0.02), (0.38, -0.50)]) || l(&[(0.0, 0.02), (0.0, 0.52)]),
        Glyph::Plus => l(&[(-0.48, 0.0), (0.48, 0.0)]) || l(&[(0.0, -0.48), (0.0, 0.48)]),
        Glyph::Minus => l(&[(-0.45, 0.0), (0.45, 0.0)]),
        Glyph::Menu => [-0.3, 0.0, 0.3].iter().any(|&y| near(u, v, &lines(&[(-0.42, y), (0.42, y)]), half * 0.8)),
        Glyph::View => near(u, v, &lines(&[(-0.45, -0.1), (-0.45, -0.38), (0.1, -0.38), (0.1, -0.1), (-0.45, -0.1)]), half * 0.7) || near(u, v, &lines(&[(-0.1, 0.1), (-0.1, 0.38), (0.45, 0.38), (0.45, 0.1), (-0.1, 0.1)]), half * 0.7),
        Glyph::CUp => inside_tri(u, v, [(0.0, -0.48), (0.46, 0.34), (-0.46, 0.34)]),
        Glyph::CDown => inside_tri(u, v, [(0.0, 0.48), (0.46, -0.34), (-0.46, -0.34)]),
        Glyph::CLeft => inside_tri(u, v, [(-0.48, 0.0), (0.34, 0.46), (0.34, -0.46)]),
        Glyph::CRight => inside_tri(u, v, [(0.48, 0.0), (-0.34, 0.46), (-0.34, -0.46)]),
    }
}

/// (label, fill, ink, glyphs that look like this)
fn styles() -> Vec<(Glyph, [u8; 3], [u8; 3])> {
    use Glyph::*;
    let (white, dark, black, light) = ([245, 245, 245], [32, 32, 36], [20, 20, 20], [232, 232, 232]);
    let xbox = [(A, [60, 170, 70]), (B, [205, 60, 55]), (X, [55, 105, 210]), (Y, [230, 185, 40])];
    let mut v = Vec::new();
    for (g, c) in xbox {
        v.push((g, c, if g == Y { black } else { white }));
        v.push((g, dark, c));
        v.push((g, dark, white));
        v.push((g, light, black));
    }
    for g in [Plus, Minus, Menu, View] { v.push((g, dark, white)); v.push((g, light, black)); }
    for g in [CUp, CDown, CLeft, CRight] { v.push((g, [235, 190, 30], black)); }
    v
}

struct Case { img: Rgb, want: Vec<(f32, f32, f32, Glyph)>, what: String }

fn positives() -> Vec<Case> {
    let mut r = Rng(12345);
    let mut out = Vec::new();
    for (i, &(g, fill, ink)) in styles().iter().enumerate() {
        for (j, &rad) in [11.0f32, 15.0, 20.0, 27.0, 36.0].iter().enumerate() {
            let mut img = background(i + j, &mut r);
            let (cx, cy) = (r.range(100.0, 380.0), r.range(100.0, 380.0));
            let half = r.range(0.085, 0.12);
            let outline = r.f() < 0.3;
            paint(&mut img, cx, cy, rad, |u, v| { let d = (u * u + v * v).sqrt(); if d > 1.0 { None } else if sign(g, u, v, half) { Some(ink) } else if outline && d > 0.9 { Some(ink) } else { Some(fill) } });
            let b = [0, 0, 1, 2][(i + j * 3) % 4].min(if rad < 14.0 { 1 } else { 2 });
            blur(&mut img, b);
            out.push(Case { img, want: vec![(cx, cy, rad, g)], what: format!("{g:?} r{rad} blur{b} fill{fill:?} ink{ink:?} outline{outline}") });
        }
    }
    out
}

/// One thing that is not a prompt, of kind `k`.
fn distractor(k: usize, img: &mut Rgb, cx: f32, cy: f32, rad: f32, r: &mut Rng) {
    let col = |r: &mut Rng| -> [u8; 3] { r.pick(&[[245, 245, 245], [20, 20, 20], [32, 32, 36], [60, 170, 70], [205, 60, 55], [55, 105, 210], [230, 185, 40], [220, 120, 30], [128, 128, 128]]) };
    let a = col(r);
    let mut b = col(r);
    while (a[0] as i32 - b[0] as i32).abs() + (a[1] as i32 - b[1] as i32).abs() + (a[2] as i32 - b[2] as i32).abs() < 150 { b = col(r) }
    let (rot, sides) = (r.range(0.0, 6.3), r.pick(&[7.0f32, 9.0, 12.0, 16.0, 60.0]));
    // radius of a low-poly circle in a direction
    let poly = move |u: f32, v: f32| { let s = std::f32::consts::TAU / sides; let t = (v.atan2(u) + rot).rem_euclid(s) - s / 2.0; (u * u + v * v).sqrt() * t.cos() / (s / 2.0).cos() };
    let (px, py) = (r.range(-0.35, 0.35), r.range(-0.35, 0.35));
    let pr = r.range(0.18, 0.55);
    let th = r.range(0.2, 0.55);
    let h = r.range(0.06, 0.13);
    let ang = r.range(0.0, 6.3);
    let dir = |a: f32, l: f32| (l * a.cos(), l * a.sin());
    let spokes = r.pick(&[3usize, 4, 5, 6, 8]);
    paint(img, cx, cy, rad, |u, v| {
        let d = (u * u + v * v).sqrt();
        let disc = |ink: bool| if d > 1.0 { None } else if ink { Some(b) } else { Some(a) };
        match k {
            // letter O, 0: a ring, the middle shows the background
            0 => { let p = poly(u, v); (p <= 1.0 && p >= 1.0 - th).then_some(a) }
            1 => { let p = poly(u / 0.8, v); (p <= 1.0 && p >= 1.0 - th).then_some(a) }
            // Q
            2 => { let p = poly(u, v); ((p <= 1.0 && p >= 1.0 - th) || seg_dist(u, v, &[0.3, 0.3, 1.0, 1.0]) < h * 1.5).then_some(a) }
            // O with a filled hole
            3 => { let p = poly(u, v); if p > 1.0 { None } else if p >= 1.0 - th { Some(a) } else { Some(b) } }
            // eye: white with a pupil and perhaps a glint
            4 => if d > 1.0 { None } else if ((u - px).powi(2) + (v - py).powi(2)).sqrt() < pr { if ((u - px + 0.1).powi(2) + (v - py + 0.1).powi(2)).sqrt() < 0.09 { Some([250, 250, 250]) } else { Some([15, 15, 18]) } } else { Some([240, 240, 236]) },
            // wheel with spokes
            5 => { let sp = (0..spokes).any(|i| { let e = dir(rot + i as f32 * std::f32::consts::TAU / spokes as f32, 0.85); seg_dist(u, v, &[0.0, 0.0, e.0, e.1]) < h }); disc(sp || d > 0.8 || d < 0.2) }
            // coin: inner ring, maybe a figure
            6 => disc((d > 0.6 && d < 0.72) || (px > 0.0 && near(u, v, &lines(&[(-0.12, -0.25), (0.05, -0.38), (0.05, 0.38)]), h))),
            // clock: two hands and ticks
            7 => { let (e, f) = (dir(rot, 0.65), dir(ang, 0.45)); let tick = (0..12).any(|i| { let t = i as f32 * std::f32::consts::TAU / 12.0; let (p, q) = (dir(t, 0.8), dir(t, 0.92)); seg_dist(u, v, &[p.0, p.1, q.0, q.1]) < 0.04 }); disc(tick || seg_dist(u, v, &[0.0, 0.0, e.0, e.1]) < h || seg_dist(u, v, &[0.0, 0.0, f.0, f.1]) < h) }
            // plain round button, maybe with a soft shade
            8 => if d > 1.0 { None } else { let s = 1.0 + 0.35 * (u * px + v * py); Some([(a[0] as f32 * s).min(255.0) as u8, (a[1] as f32 * s).min(255.0) as u8, (a[2] as f32 * s).min(255.0) as u8]) },
            // button with a dot
            9 => disc(((u - px * 0.3).powi(2) + (v - py * 0.3).powi(2)).sqrt() < pr),
            // UI arrows with a shaft, in the four directions
            10 => { let (c, s) = ((rot / 1.5708).round() * 1.5708).sin_cos(); let (x, y) = (u * s + v * c, -u * c + v * s); disc(near(x, y, &lines(&[(-0.45, 0.0), (0.45, 0.0)]), h) || near(x, y, &lines(&[(0.1, -0.35), (0.45, 0.0), (0.1, 0.35)]), h)) }
            // chevron
            11 => { let (c, s) = ((rot / 1.5708).round() * 1.5708).sin_cos(); let (x, y) = (u * s + v * c, -u * c + v * s); disc(near(x, y, &lines(&[(-0.15, -0.4), (0.25, 0.0), (-0.15, 0.4)]), h)) }
            // play / warning triangle, not on yellow
            12 => { let (c, s) = ((rot / 1.5708).round() * 1.5708).sin_cos(); let (x, y) = (u * s + v * c, -u * c + v * s); let t = inside_tri(x, y, [(0.5, 0.0), (-0.28, 0.45), (-0.28, -0.45)]); if d > 1.0 { None } else if t { Some([245, 245, 245]) } else { Some([40, 60, 90]) } }
            // PlayStation circle, square, triangle: not replaced
            13 => disc((d - 0.46).abs() < h),
            14 => disc(near(u, v, &lines(&[(-0.4, -0.4), (0.4, -0.4), (0.4, 0.4), (-0.4, 0.4), (-0.4, -0.4)]), h)),
            15 => disc(near(u, v, &lines(&[(0.0, -0.5), (0.45, 0.3), (-0.45, 0.3), (0.0, -0.5)]), h)),
            // other letters and figures on a round badge
            16 => disc(near(u, v, &lines(&[(-0.3, -0.5), (-0.3, 0.5), (0.3, 0.5)]), h)),
            17 => disc(near(u, v, &lines(&[(-0.35, -0.5), (0.35, -0.5), (-0.05, 0.5)]), h)),
            18 => disc(near(u, v, &lines(&arc(0.0, 0.0, 0.34, 0.5, 0.0, 360.0)), h)),
            // low-poly disc with shaded facets
            _ => if poly(u, v) > 1.0 { None } else { let f = (((v.atan2(u) + rot) / 0.7).floor() * 2.7).sin() * 0.25 + 1.0; Some([(a[0] as f32 * f).min(255.0) as u8, (a[1] as f32 * f).min(255.0) as u8, (a[2] as f32 * f).min(255.0) as u8]) },
        }
    });
}

const KINDS: usize = 20;

fn negatives() -> Vec<Case> {
    let mut r = Rng(98765);
    let mut out = Vec::new();
    for k in 0..KINDS {
        for i in 0..40 {
            let mut img = background(i, &mut r);
            let rad = r.range(11.0, 40.0);
            distractor(k, &mut img, r.range(100.0, 380.0), r.range(100.0, 380.0), rad, &mut r);
            blur(&mut img, [0, 0, 1][i % 3]);
            out.push(Case { img, want: Vec::new(), what: format!("kind{k} #{i} r{rad:.0}") });
        }
    }
    // busy noise
    for i in 0..30 {
        let mut img = background(1, &mut r);
        for _ in 0..60 { let k = (r.f() * KINDS as f32) as usize; let (x, y, rad) = (r.range(0.0, N as f32), r.range(0.0, N as f32), r.range(6.0, 30.0)); if k == 4 || k == 5 || k >= 8 { distractor(8, &mut img, x, y, rad, &mut r) } else { distractor(k, &mut img, x, y, rad, &mut r) } }
        out.push(Case { img, want: Vec::new(), what: format!("clutter #{i}") });
    }
    out
}

fn load(path: &std::path::Path) -> Option<Rgb> {
    let i = image::open(path).ok()?.to_rgb8();
    Some(Rgb { w: i.width() as usize, h: i.height() as usize, px: i.into_raw() })
}

/// The two screenshots of the false positives, with the overlay's circles painted back to what was
/// under them (the hole of the O, two eyes). Only when review/prompts/shots is there.
fn shots() -> Vec<Case> {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../review/prompts/shots");
    let mut out = Vec::new();
    let eye = |img: &mut Rgb, x: f32, y: f32| paint(img, x, y, 25.0, |u, v| { let d = (u * u + v * v).sqrt(); if d > 1.0 { None } else if ((u - 0.1).powi(2) + (v - 0.05).powi(2)).sqrt() < 0.42 { Some([25, 20, 20]) } else { Some([240, 238, 232]) } });
    if let Some(mut img) = load(&dir.join("85.png")) {
        paint(&mut img, 505.0, 326.0, 71.0, |u, v| (u * u + v * v <= 1.0).then_some([150, 160, 160]));
        eye(&mut img, 202.0, 703.0); eye(&mut img, 251.0, 703.0);
        out.push(Case { img, want: Vec::new(), what: "screenshot 85".into() });
    }
    if let Some(mut img) = load(&dir.join("77.png")) {
        eye(&mut img, 210.0, 267.0); eye(&mut img, 250.0, 267.0);
        out.push(Case { img, want: Vec::new(), what: "screenshot 77".into() });
    }
    // the game at full size too: the screenshots above are crops
    let more: Vec<Case> = out.iter().map(|c| { let i = image::RgbImage::from_raw(c.img.w as u32, c.img.h as u32, c.img.px.clone()).unwrap(); let s = image::imageops::resize(&i, c.img.w as u32 * 3 / 4, c.img.h as u32 * 3 / 4, image::imageops::FilterType::Triangle); Case { img: Rgb { w: s.width() as usize, h: s.height() as usize, px: s.into_raw() }, want: Vec::new(), what: format!("{} at 75%", c.what) } }).collect();
    out.extend(more);
    out
}

/// (true positives, wanted, false detections, cases with a false detection)
fn score(cases: &[Case], log: &mut Vec<String>) -> (usize, usize, usize, usize) {
    let (mut tp, mut want, mut fp, mut bad) = (0, 0, 0, 0);
    for c in cases {
        let d = detect(&c.img);
        let mut used = vec![false; d.len()];
        for w in &c.want {
            want += 1;
            match (0..d.len()).find(|&i| !used[i] && d[i].glyph == w.3 && (d[i].cx - w.0).hypot(d[i].cy - w.1) < 0.5 * w.2) {
                Some(i) => { used[i] = true; tp += 1 }
                None => log.push(format!("MISS {}", c.what)),
            }
        }
        let wrong: Vec<String> = (0..d.len()).filter(|&i| !used[i]).map(|i| format!("{} {:.2} r{:.0} at {:.0},{:.0}", glyph_name(d[i].glyph), d[i].conf, d[i].r, d[i].cx, d[i].cy)).collect();
        if !wrong.is_empty() { bad += 1; fp += wrong.len(); log.push(format!("FALSE {}: {}", c.what, wrong.join("; "))) }
    }
    (tp, want, fp, bad)
}

#[test]
fn prompt_evaluation() {
    let mut log = Vec::new();
    let (p, n, s) = (positives(), negatives(), shots());
    let (tp, want, fp1, _) = score(&p, &mut log);
    let (_, _, fp2, bad) = score(&n, &mut log);
    let (_, _, fp3, bad3) = score(&s, &mut log);
    let fp = fp1 + fp2 + fp3;
    eprintln!("EVAL positives {tp}/{want} recall {:.3} | precision {:.3} | false: in positives {fp1}, negatives {fp2} in {bad}/{} pictures, screenshots {fp3} in {bad3}/{}", tp as f32 / want as f32, tp as f32 / (tp + fp).max(1) as f32, n.len(), s.len());
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../review/prompts");
    if path.is_dir() { let _ = std::fs::write(path.join("eval.log"), log.join("\n")); }
    assert_eq!(fp2 + fp3, 0, "false prompts; first: {:?}", log.iter().filter(|l| l.starts_with("FALSE")).take(12).collect::<Vec<_>>());
    assert!(tp * 100 >= want * 70, "recall too low: {tp}/{want}");
}
