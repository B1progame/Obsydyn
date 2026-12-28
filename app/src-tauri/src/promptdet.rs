//! Finds button prompts (a round badge with a letter or a sign inside) in a picture of a game, and
//! says which button of the controller in your hands each one should become.
//!
//! This file only looks at pixels it is given. It knows nothing about games, windows or capture, and
//! it never touches another process. The templates are drawn here from a few line segments; nothing
//! is copied from a game or a console.
//!
//! Steps: (1) gradient-direction circle Hough transform on a half-size grey picture finds round
//! shapes; (2) a ring check keeps only shapes whose edge is really a circle; (3) the inside is
//! resampled to a small grid and compared with the drawn templates by normalised cross-correlation
//! at three scales; (4) the colour of the badge tells the family (Xbox, Nintendo, N64); (5) a tracker
//! asks for a match to persist before it is shown and holds it briefly when it vanishes.
//! A plain letter in a line of text has no round edge, so it never becomes a candidate.

use std::sync::OnceLock;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Glyph { A, B, X, Y, Plus, Minus, Menu, View, CUp, CDown, CLeft, CRight }

pub const GLYPHS: [Glyph; 12] = [Glyph::A, Glyph::B, Glyph::X, Glyph::Y, Glyph::Plus, Glyph::Minus, Glyph::Menu, Glyph::View, Glyph::CUp, Glyph::CDown, Glyph::CLeft, Glyph::CRight];

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Family { Xbox, Nintendo, N64 }

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Tint { Mono, Green, Red, Blue, Yellow, Other }

/// A picture, three bytes per pixel (red, green, blue).
pub struct Rgb { pub w: usize, pub h: usize, pub px: Vec<u8> }

#[derive(Clone, Debug)]
pub struct Det { pub cx: f32, pub cy: f32, pub r: f32, pub glyph: Glyph, pub tint: Tint, pub conf: f32 }

// ---------- templates ----------

const G: usize = 24;
/// Inside this radius (of the badge radius) the pixels count; the rim is left out.
const MASK_R: f32 = 0.78;

type Seg = [f32; 4];

fn poly(pts: &[(f32, f32)], closed: bool) -> Vec<Seg> {
    let mut v = Vec::new();
    for i in 0..pts.len().saturating_sub(1) { v.push([pts[i].0, pts[i].1, pts[i + 1].0, pts[i + 1].1]) }
    if closed && pts.len() > 2 { let (a, b) = (pts[pts.len() - 1], pts[0]); v.push([a.0, a.1, b.0, b.1]) }
    v
}

/// The strokes of a glyph in a box from -0.5 to 0.5 (y points down).
fn strokes(g: Glyph, alt: bool) -> Vec<Seg> {
    match g {
        // the same letter with a flat or rounded top, as many fonts draw it
        Glyph::A if alt => { let mut v = poly(&[(-0.36, 0.5), (-0.2, -0.38), (-0.08, -0.5), (0.08, -0.5), (0.2, -0.38), (0.36, 0.5)], false); v.extend(poly(&[(-0.24, 0.12), (0.24, 0.12)], false)); v }
        Glyph::B if alt => poly(&[(-0.3, 0.5), (-0.3, -0.5), (0.05, -0.5), (0.28, -0.4), (0.28, -0.1), (0.05, 0.0), (-0.3, 0.0), (0.1, 0.0), (0.34, 0.1), (0.34, 0.4), (0.1, 0.5), (-0.3, 0.5)], false),
        Glyph::A => { let mut v = poly(&[(-0.36, 0.5), (0.0, -0.5), (0.36, 0.5)], false); v.extend(poly(&[(-0.2, 0.15), (0.2, 0.15)], false)); v }
        Glyph::B => poly(&[(-0.3, 0.5), (-0.3, -0.5), (0.1, -0.5), (0.3, -0.36), (0.3, -0.14), (0.1, 0.0), (-0.3, 0.0), (0.12, 0.0), (0.35, 0.16), (0.35, 0.36), (0.12, 0.5), (-0.3, 0.5)], false),
        Glyph::X => { let mut v = poly(&[(-0.36, -0.5), (0.36, 0.5)], false); v.extend(poly(&[(0.36, -0.5), (-0.36, 0.5)], false)); v }
        Glyph::Y => { let mut v = poly(&[(-0.36, -0.5), (0.0, 0.0), (0.36, -0.5)], false); v.extend(poly(&[(0.0, 0.0), (0.0, 0.5)], false)); v }
        Glyph::Plus => { let mut v = poly(&[(-0.45, 0.0), (0.45, 0.0)], false); v.extend(poly(&[(0.0, -0.45), (0.0, 0.45)], false)); v }
        Glyph::Minus => poly(&[(-0.45, 0.0), (0.45, 0.0)], false),
        Glyph::Menu => { let mut v = Vec::new(); for y in [-0.3, 0.0, 0.3] { v.extend(poly(&[(-0.45, y), (0.45, y)], false)) } v }
        Glyph::View => { let mut v = poly(&[(-0.45, -0.1), (-0.45, -0.38), (0.1, -0.38), (0.1, -0.1), (-0.45, -0.1)], false); v.extend(poly(&[(-0.1, 0.1), (-0.1, 0.38), (0.45, 0.38), (0.45, 0.1), (-0.1, 0.1)], false)); v }
        Glyph::CUp => poly(&[(0.0, -0.42), (0.4, 0.34), (-0.4, 0.34)], true),
        Glyph::CDown => poly(&[(0.0, 0.42), (0.4, -0.34), (-0.4, -0.34)], true),
        Glyph::CLeft => poly(&[(-0.42, 0.0), (0.34, 0.4), (0.34, -0.4)], true),
        Glyph::CRight => poly(&[(0.42, 0.0), (-0.34, 0.4), (-0.34, -0.4)], true),
    }
}

fn seg_dist(px: f32, py: f32, s: &Seg) -> f32 {
    let (dx, dy) = (s[2] - s[0], s[3] - s[1]);
    let l2 = dx * dx + dy * dy;
    let t = if l2 < 1e-9 { 0.0 } else { (((px - s[0]) * dx + (py - s[1]) * dy) / l2).clamp(0.0, 1.0) };
    let (qx, qy) = (s[0] + t * dx, s[1] + t * dy);
    ((px - qx).powi(2) + (py - qy).powi(2)).sqrt()
}

struct Tpl { glyph: Glyph, /** zero-mean, unit length inside the mask */ v: Vec<f32>, /** the stroke pixels */ ink: Vec<bool>, /** plain badge pixels, away from the strokes */ fill: Vec<bool> }

fn in_mask(i: usize, j: usize) -> bool {
    let u = (i as f32 + 0.5) / G as f32 * 2.0 - 1.0;
    let v = (j as f32 + 0.5) / G as f32 * 2.0 - 1.0;
    u * u + v * v <= MASK_R * MASK_R
}

fn templates() -> &'static Vec<Tpl> {
    static T: OnceLock<Vec<Tpl>> = OnceLock::new();
    T.get_or_init(|| {
        let mut out = Vec::new();
        for &g in &GLYPHS {
            for alt in [false, true] {
            // the C buttons are drawn as outlines and as solid triangles
            let solid = alt && matches!(g, Glyph::CUp | Glyph::CDown | Glyph::CLeft | Glyph::CRight);
            if alt && !solid && !matches!(g, Glyph::A | Glyph::B) { continue }
            let segs = strokes(g, alt);
            // sizes and stroke weights found in games: small or large sign, thin or bold
            for &(scale, half, wx) in &[(0.95f32, 0.09f32, 1.0f32), (0.95, 0.14, 1.0), (1.15, 0.09, 1.0), (1.15, 0.14, 1.0), (1.0, 0.11, 0.8), (1.0, 0.11, 1.3), (1.0, 0.16, 1.15)] {
                let mut raw = vec![0f32; G * G];
                let mut ink = vec![false; G * G];
                let px = 2.0 / G as f32 / scale;
                for j in 0..G { for i in 0..G {
                    let u = ((i as f32 + 0.5) / G as f32 * 2.0 - 1.0) / (scale * wx);
                    let v = ((j as f32 + 0.5) / G as f32 * 2.0 - 1.0) / scale;
                    // inside a triangle: on the same side of its three edges
                    let inside = solid && { let side: Vec<bool> = segs.iter().map(|s| (s[2] - s[0]) * (v - s[1]) - (s[3] - s[1]) * (u - s[0]) >= 0.0).collect(); side.iter().all(|&x| x) || side.iter().all(|&x| !x) };
                    let d = if inside { 0.0 } else { segs.iter().map(|s| seg_dist(u, v, s)).fold(f32::MAX, f32::min) };
                    let c = ((half - d) / px + 0.5).clamp(0.0, 1.0);
                    raw[j * G + i] = c;
                    ink[j * G + i] = c > 0.5 && in_mask(i, j);
                } }
                let mut fill = vec![false; G * G];
                for j in 0..G { for i in 0..G {
                    if !in_mask(i, j) { continue }
                    let mut near = false;
                    for dj in -1i32..=1 { for di in -1i32..=1 {
                        let (a, b) = (i as i32 + di, j as i32 + dj);
                        if a >= 0 && b >= 0 && (a as usize) < G && (b as usize) < G && raw[b as usize * G + a as usize] > 0.05 { near = true }
                    } }
                    fill[j * G + i] = !near;
                } }
                if let Some(v) = normalise(&raw) { out.push(Tpl { glyph: g, v, ink, fill }) }
            }
            }
        }
        out
    })
}

/// Shapes that are on round things and are not a prompt sign: pupils, holes, shading, other figures.
/// A candidate that looks as much like one of these as like a glyph is not a glyph.
fn nulls() -> &'static Vec<Vec<f32>> {
    static T: OnceLock<Vec<Vec<f32>>> = OnceLock::new();
    T.get_or_init(|| {
        let mut out = Vec::new();
        let mut add = |f: &dyn Fn(f32, f32) -> bool| {
            let mut raw = vec![0f32; G * G];
            for j in 0..G { for i in 0..G {
                let mut n = 0;
                for sy in 0..3 { for sx in 0..3 {
                    let u = (i as f32 + (sx as f32 + 0.5) / 3.0) / G as f32 * 2.0 - 1.0;
                    let v = (j as f32 + (sy as f32 + 0.5) / 3.0) / G as f32 * 2.0 - 1.0;
                    if f(u, v) { n += 1 }
                } }
                raw[j * G + i] = n as f32 / 9.0;
            } }
            if let Some(v) = normalise(&raw) { out.push(v) }
        };
        // a pupil or dot, centred or off centre
        for r in [0.15f32, 0.25, 0.35, 0.45, 0.55] { add(&move |u, v| u.hypot(v) < r) }
        for k in 0..8 {
            let a = k as f32 * std::f32::consts::FRAC_PI_4;
            let (c, s) = (a.cos(), a.sin());
            for (d, r) in [(0.2f32, 0.3f32), (0.3, 0.45), (0.45, 0.3), (0.3, 0.2)] { add(&move |u, v| (u - d * c).hypot(v - d * s) < r) }
            // shading across the disc
            add(&move |u, v| u * c + v * s > 0.0);
            add(&move |u, v| u * c + v * s > 0.35);
        }
        // rings, ovals (O, 0) and a square block
        for r in [0.35f32, 0.46, 0.58] { add(&move |u, v| (u.hypot(v) - r).abs() < 0.11); add(&move |u, v| ((u / 0.7).hypot(v) - r).abs() < 0.11) }
        for h in [0.28f32, 0.4] { add(&move |u, v| u.abs() < h && v.abs() < h) }
        // the outlines of a square and a triangle, an L, a 7, one upright bar
        let shapes: [&[(f32, f32)]; 5] = [
            &[(-0.4, -0.4), (0.4, -0.4), (0.4, 0.4), (-0.4, 0.4), (-0.4, -0.4)],
            &[(0.0, -0.5), (0.45, 0.3), (-0.45, 0.3), (0.0, -0.5)],
            &[(-0.3, -0.5), (-0.3, 0.5), (0.3, 0.5)],
            &[(-0.35, -0.5), (0.35, -0.5), (-0.05, 0.5)],
            &[(0.0, -0.5), (0.0, 0.5)],
        ];
        for p in shapes { let segs = poly(p, false); add(&move |u, v| segs.iter().any(|s| seg_dist(u, v, s) < 0.11)) }
        // chevrons and arrows with a shaft, four ways
        for k in 0..4 {
            let turn = move |u: f32, v: f32| match k { 0 => (u, v), 1 => (v, -u), 2 => (-u, -v), _ => (-v, u) };
            let chevron = poly(&[(-0.15, -0.4), (0.25, 0.0), (-0.15, 0.4)], false);
            add(&move |u, v| { let (x, y) = turn(u, v); chevron.iter().any(|s| seg_dist(x, y, s) < 0.11) });
            let mut arrow = poly(&[(0.1, -0.35), (0.45, 0.0), (0.1, 0.35)], false);
            arrow.extend(poly(&[(-0.45, 0.0), (0.45, 0.0)], false));
            add(&move |u, v| { let (x, y) = turn(u, v); arrow.iter().any(|s| seg_dist(x, y, s) < 0.11) });
        }
        out
    })
}

/// How well the strong pixels of the inside and the strokes of a template cover each other, each
/// allowed one cell of slack: (share of the picture's sign explained, share of the template found).
fn overlap(patch: &[f32], t: &Tpl, fill_mean: f32, ink_mean: f32) -> (f32, f32) {
    let d = ink_mean - fill_mean;
    let strong: Vec<bool> = (0..G * G).map(|k| in_mask(k % G, k / G) && (patch[k] - fill_mean) / d > 0.55).collect();
    let near = |m: &[bool], k: usize| {
        let (i, j) = ((k % G) as i32, (k / G) as i32);
        (-1i32..=1).any(|dj| (-1i32..=1).any(|di| { let (a, b) = (i + di, j + dj); a >= 0 && b >= 0 && (a as usize) < G && (b as usize) < G && m[b as usize * G + a as usize] }))
    };
    let share = |of: &[bool], by: &[bool]| { let (mut n, mut hit) = (0, 0); for k in 0..G * G { if of[k] { n += 1; if near(by, k) { hit += 1 } } } if n == 0 { 0.0 } else { hit as f32 / n as f32 } };
    (share(&strong, &t.ink), share(&t.ink, &strong))
}

/// Zero mean and unit length inside the mask; None when the patch is flat.
fn normalise(p: &[f32]) -> Option<Vec<f32>> {
    let mut n = 0f32; let mut s = 0f32;
    for j in 0..G { for i in 0..G { if in_mask(i, j) { s += p[j * G + i]; n += 1.0 } } }
    let m = s / n;
    let mut out = vec![0f32; G * G];
    let mut e = 0f32;
    for j in 0..G { for i in 0..G { if in_mask(i, j) { let d = p[j * G + i] - m; out[j * G + i] = d; e += d * d } } }
    if e < 1e-6 { return None }
    let k = 1.0 / e.sqrt();
    for x in out.iter_mut() { *x *= k }
    Some(out)
}

// ---------- the picture ----------

fn gray_of(img: &Rgb) -> Vec<u8> {
    img.px.chunks_exact(3).map(|p| ((p[0] as u32 * 77 + p[1] as u32 * 150 + p[2] as u32 * 29) >> 8) as u8).collect()
}

fn bilinear(g: &[u8], w: usize, h: usize, x: f32, y: f32) -> f32 {
    let x = x.clamp(0.0, (w - 1) as f32 - 0.001); let y = y.clamp(0.0, (h - 1) as f32 - 0.001);
    let (x0, y0) = (x as usize, y as usize);
    let (fx, fy) = (x - x0 as f32, y - y0 as f32);
    let a = g[y0 * w + x0] as f32; let b = g[y0 * w + x0 + 1] as f32;
    let c = g[(y0 + 1) * w + x0] as f32; let d = g[(y0 + 1) * w + x0 + 1] as f32;
    (a * (1.0 - fx) + b * fx) * (1.0 - fy) + (c * (1.0 - fx) + d * fx) * fy
}

/// Radii are in pixels of the full picture.
const R_MIN: f32 = 9.0;
const R_MAX: f32 = 44.0;
const EDGE_T: i32 = 70;
const MIN_RING: f32 = 0.75;
// chosen on the measured set in prompteval.rs: when in doubt, nothing is drawn
pub const MIN_SCORE: f32 = 0.80;
const MIN_MARGIN: f32 = 0.07;
/// How much better the best glyph must be than the best "this is no glyph" shape.
const MIN_NULL_MARGIN: f32 = 0.12;
/// Share of the strong pixels that the sign's strokes explain, and share of the strokes that are there.
const MIN_EXPLAINED: f32 = 0.95;
const MIN_FOUND: f32 = 0.90;
/// The badge colour may vary this much, as a share of the sign's contrast.
const MAX_FILL_NOISE: f32 = 0.20;

struct Grad { w: usize, h: usize, gx: Vec<i16>, gy: Vec<i16> }

/// Sobel on each colour channel; per pixel the strongest channel counts, so a red badge on a grey
/// scene of the same brightness still has an edge.
fn sobel(planes: [&[u8]; 3], w: usize, h: usize) -> Grad {
    let mut gx = vec![0i16; w * h]; let mut gy = vec![0i16; w * h];
    for y in 1..h.saturating_sub(1) {
        let (r0, r1, r2) = ((y - 1) * w, y * w, (y + 1) * w);
        for x in 1..w - 1 {
            let (mut bx, mut by, mut bm) = (0i32, 0i32, -1i32);
            for g in planes {
                let p = |i: usize| g[i] as i32;
                let sx = (p(r0 + x + 1) + 2 * p(r1 + x + 1) + p(r2 + x + 1)) - (p(r0 + x - 1) + 2 * p(r1 + x - 1) + p(r2 + x - 1));
                let sy = (p(r2 + x - 1) + 2 * p(r2 + x) + p(r2 + x + 1)) - (p(r0 + x - 1) + 2 * p(r0 + x) + p(r0 + x + 1));
                let m = sx.abs() + sy.abs();
                if m > bm { bm = m; bx = sx; by = sy }
            }
            gx[r1 + x] = bx as i16; gy[r1 + x] = by as i16;
        }
    }
    Grad { w, h, gx, gy }
}

/// Circle candidates (centre, radius, how much of the ring is a real edge) in the coordinates of `g`.
fn circles(gr: &Grad, rmin: usize, rmax: usize) -> Vec<(f32, f32, f32, f32)> {
    let (w, h) = (gr.w, gr.h);
    // a busy picture gets a higher edge threshold so the work stays bounded
    let mut t = EDGE_T;
    let mut edges: Vec<usize> = Vec::new();
    for _ in 0..8 {
        edges.clear();
        for i in 0..w * h { if (gr.gx[i] as i32).abs() + (gr.gy[i] as i32).abs() > t { edges.push(i) } }
        if edges.len() <= 40_000 { break }
        t = t * 4 / 3;
    }
    let mut acc = vec![0u16; w * h];
    for &i in &edges {
        let (gx, gy) = (gr.gx[i] as f32, gr.gy[i] as f32);
        let n = (gx * gx + gy * gy).sqrt();
        let (ux, uy) = (gx / n, gy / n);
        let (x, y) = ((i % w) as f32, (i / w) as f32);
        for r in rmin..=rmax {
            let r = r as f32;
            for s in [-1.0f32, 1.0] {
                let (px, py) = ((x + s * ux * r).round(), (y + s * uy * r).round());
                if px >= 0.0 && py >= 0.0 && (px as usize) < w && (py as usize) < h { let a = &mut acc[py as usize * w + px as usize]; *a = a.saturating_add(1) }
            }
        }
    }
    // 3x3 sum, then local maxima
    let mut hs = vec![0u16; w * h];
    for y in 0..h { for x in 1..w - 1 { let o = y * w + x; hs[o] = acc[o - 1].saturating_add(acc[o]).saturating_add(acc[o + 1]) } }
    let mut sm = vec![0u32; w * h];
    for y in 1..h - 1 { for x in 0..w { let o = y * w + x; sm[o] = hs[o - w] as u32 + hs[o] as u32 + hs[o + w] as u32 } }
    let vmin = 24u32;
    let mut peaks: Vec<(u32, usize, usize)> = Vec::new();
    for y in 2..h.saturating_sub(2) { for x in 2..w.saturating_sub(2) {
        let v = sm[y * w + x];
        if v < vmin { continue }
        let mut best = true;
        'n: for dy in 0..5 { for dx in 0..5 {
            let o = sm[(y + dy - 2) * w + x + dx - 2];
            if o > v || (o == v && (dy < 2 || (dy == 2 && dx < 2))) { best = false; break 'n }
        } }
        if best { peaks.push((v, x, y)) }
    } }
    peaks.sort_by(|a, b| b.0.cmp(&a.0));
    peaks.truncate(400);
    let tt = t / 2;
    let mut out = Vec::new();
    for (n, (_, cx, cy)) in peaks.into_iter().enumerate() {
        let mut best = ring_at(gr, cx as f32, cy as f32, rmin, rmax, tt);
        let mut at = (cx as f32, cy as f32);
        // the peak can sit a few pixels off the true centre, pulled by the strokes of the sign: look nearby
        if n < 40 && best.0 >= 0.4 && best.0 < MIN_RING + 0.15 {
            let (lo, hi) = (best.1.saturating_sub(3).max(rmin), (best.1 + 3).min(rmax));
            let mut step = 2.0f32;
            for round in 0..2 {
                let from = at;
                let n = if round == 0 { 2 } else { 1 };
                for dy in -n..=n { for dx in -n..=n {
                    if dx == 0 && dy == 0 { continue }
                    let c = (from.0 + dx as f32 * step, from.1 + dy as f32 * step);
                    let r = ring_at(gr, c.0, c.1, lo, hi, tt);
                    if r.0 > best.0 { best = r; at = c }
                } }
                step = 1.0;
            }
        }
        if best.0 >= MIN_RING && best.2 >= 0.7 { out.push((at.0, at.1, best.1 as f32, best.0)) }
    }
    out
}

/// How much of a circle around (cx, cy) is made of edges that point along the radius: the best radius,
/// the share of the ring, and how many of those edges agree on light-to-dark or dark-to-light.
fn ring_at(gr: &Grad, cx: f32, cy: f32, rmin: usize, rmax: usize, tt: i32) -> (f32, usize, f32) {
    const ANG: usize = 40;
    let (w, h) = (gr.w, gr.h);
    let mut hits = vec![[0i8; ANG]; rmax + 2];
    for r in rmin.saturating_sub(1)..=rmax + 1 {
        for k in 0..ANG {
            let a = k as f32 / ANG as f32 * std::f32::consts::TAU;
            let (c, s) = (a.cos(), a.sin());
            let (px, py) = ((cx + r as f32 * c).round(), (cy + r as f32 * s).round());
            if px < 1.0 || py < 1.0 || px >= (w - 1) as f32 || py >= (h - 1) as f32 { continue }
            let i = py as usize * w + px as usize;
            let (gx, gy) = (gr.gx[i] as f32, gr.gy[i] as f32);
            if ((gx.abs() + gy.abs()) as i32) < tt { continue }
            let n = (gx * gx + gy * gy).sqrt();
            let d = (gx * c + gy * s) / n;
            if d.abs() > 0.8 { hits[r][k] = if d > 0.0 { 1 } else { -1 } }
        }
    }
    let at = |r: usize, k: usize| -> i8 { [hits[r][k], hits[r - 1][k], hits[r + 1][k]].into_iter().find(|&v| v != 0).unwrap_or(0) };
    let mut best = (0f32, rmin);
    for r in rmin..=rmax {
        let n = (0..ANG).filter(|&k| at(r, k) != 0).count() as f32 / ANG as f32;
        if n >= best.0 { best = (n, r) }
    }
    let (mut pos, mut neg) = (0, 0);
    for k in 0..ANG { match at(best.1, k) { 1 => pos += 1, -1 => neg += 1, _ => {} } }
    let tot = pos + neg;
    (best.0, best.1, if tot == 0 { 0.0 } else { pos.max(neg) as f32 / tot as f32 })
}

fn tint_of(img: &Rgb, cx: f32, cy: f32, rad: f32, ink: &[bool]) -> Tint {
    // the badge colour is the colour of the fill, or of the sign when the fill is grey or dark
    let mut fill = [0f32; 3]; let mut nf = 0f32;
    let mut sign = [0f32; 3]; let mut ns = 0f32;
    for j in 0..G { for i in 0..G {
        if !in_mask(i, j) { continue }
        let u = ((i as f32 + 0.5) / G as f32 * 2.0 - 1.0) * rad;
        let v = ((j as f32 + 0.5) / G as f32 * 2.0 - 1.0) * rad;
        let (x, y) = ((cx + u).round() as i64, (cy + v).round() as i64);
        if x < 0 || y < 0 || x >= img.w as i64 || y >= img.h as i64 { continue }
        let o = (y as usize * img.w + x as usize) * 3;
        let c = [img.px[o] as f32, img.px[o + 1] as f32, img.px[o + 2] as f32];
        let (t, n) = if ink[j * G + i] { (&mut sign, &mut ns) } else { (&mut fill, &mut nf) };
        for k in 0..3 { t[k] += c[k] }
        *n += 1.0;
    } }
    let sat_hue = |c: [f32; 3], n: f32| -> (f32, f32, f32) {
        if n < 1.0 { return (0.0, 0.0, 0.0) }
        let (r, g, b) = (c[0] / n, c[1] / n, c[2] / n);
        let mx = r.max(g).max(b); let mn = r.min(g).min(b);
        if mx < 1.0 { return (0.0, 0.0, 0.0) }
        let d = mx - mn;
        let h = if d < 1e-3 { 0.0 } else if mx == r { 60.0 * (((g - b) / d) % 6.0) } else if mx == g { 60.0 * ((b - r) / d + 2.0) } else { 60.0 * ((r - g) / d + 4.0) };
        (d / mx, if h < 0.0 { h + 360.0 } else { h }, mx)
    };
    let (sf, hf, vf) = sat_hue(fill, nf);
    let (ss, hs, vs) = sat_hue(sign, ns);
    let (sat, hue, val) = if sf >= ss { (sf, hf, vf) } else { (ss, hs, vs) };
    if sat < 0.42 || val < 70.0 { return Tint::Mono }
    match hue {
        h if !(30.0..330.0).contains(&h) => Tint::Red,
        h if h < 70.0 => Tint::Yellow,
        h if (70.0..170.0).contains(&h) => Tint::Green,
        h if (185.0..265.0).contains(&h) => Tint::Blue,
        _ => Tint::Other,
    }
}

/// Finds the prompt badges in a picture, best match first, each place once.
pub fn detect(img: &Rgb) -> Vec<Det> {
    if img.w < 64 || img.h < 64 { return Vec::new() }
    let g = gray_of(img);
    // a large picture is halved for the search; the check of the inside uses the full picture
    let ds = if img.w >= 1000 { 2usize } else { 1 };
    let (w2, h2) = (img.w / ds, img.h / ds);
    // the search picture: one plane per colour, halved when the picture is large
    let planes: Vec<Vec<u8>> = (0..3).map(|c| {
        let mut s = vec![0u8; w2 * h2];
        for y in 0..h2 { for x in 0..w2 {
            let o = ((ds * y) * img.w + ds * x) * 3 + c;
            s[y * w2 + x] = if ds == 1 { img.px[o] } else { ((img.px[o] as u32 + img.px[o + 3] as u32 + img.px[o + img.w * 3] as u32 + img.px[o + img.w * 3 + 3] as u32 + 2) / 4) as u8 };
        } }
        s
    }).collect();
    let gr = sobel([&planes[0], &planes[1], &planes[2]], w2, h2);
    // a prompt is not tiny: the smallest round letters of running text are left out
    let rmin = ((R_MIN.max(img.h as f32 / 80.0) / ds as f32).ceil() as usize).max(4);
    let rmax = (R_MAX / ds as f32) as usize;
    let tpls = templates();
    let mut found: Vec<Det> = Vec::new();
    for (cx, cy, r, ring) in circles(&gr, rmin, rmax) {
        let (fx, fy, fr) = (cx * ds as f32 + (ds as f32 - 1.0) / 2.0, cy * ds as f32 + (ds as f32 - 1.0) / 2.0, (r + 0.5) * ds as f32);
        // three scales: the radius from the edge can be a pixel off
        let mut best: Option<(f32, usize, f32)> = None;
        let mut best_patch: Vec<f32> = Vec::new();
        let mut second_other = 0f32;
        let mut per_glyph: Vec<(Glyph, f32)> = Vec::new();
        let mut null = 0f32;
        let mut at = (fx, fy);
        // three scales and a small step each way: the circle from the edge can be a pixel or two off
        for (k, ox, oy) in [0.92f32, 1.0, 1.08].iter().flat_map(|&k| [(0.0f32, 0.0f32), (-0.07, 0.0), (0.07, 0.0), (0.0, -0.07), (0.0, 0.07)].map(|o| (k, o.0, o.1))) {
            let rad = fr * k;
            let (x0, y0) = (fx + ox * fr, fy + oy * fr);
            let mut patch = vec![0f32; G * G];
            for j in 0..G { for i in 0..G {
                if !in_mask(i, j) { continue }
                let u = ((i as f32 + 0.5) / G as f32 * 2.0 - 1.0) * rad;
                let v = ((j as f32 + 0.5) / G as f32 * 2.0 - 1.0) * rad;
                patch[j * G + i] = bilinear(&g, img.w, img.h, x0 + u, y0 + v);
            } }
            let Some(p) = normalise(&patch) else { continue };
            for (ti, t) in tpls.iter().enumerate() {
                // |dot|: the sign can be lighter or darker than the badge
                let s: f32 = p.iter().zip(&t.v).map(|(a, b)| a * b).sum::<f32>().abs();
                match per_glyph.iter_mut().find(|e| e.0 == t.glyph) { Some(e) => e.1 = e.1.max(s), None => per_glyph.push((t.glyph, s)) }
                if best.map_or(true, |b| s > b.0) { best = Some((s, ti, rad)); best_patch.clone_from(&patch); at = (x0, y0) }
            }
            for t in nulls() { null = null.max(p.iter().zip(t).map(|(a, b)| a * b).sum::<f32>().abs()) }
        }
        let Some((score, ti, rad)) = best else { continue };
        let glyph = tpls[ti].glyph;
        for &(gl, s) in &per_glyph { if gl != glyph && s > second_other { second_other = s } }
        if score < MIN_SCORE || score - second_other < MIN_MARGIN || score - null < MIN_NULL_MARGIN { continue }
        let (fx, fy) = at;
        // a real badge is a flat disc with a sign of clear contrast; a cluster of strokes is not
        {
            let t = &tpls[ti];
            let (mut fs, mut fq, mut fnn, mut isum, mut inn) = (0f32, 0f32, 0f32, 0f32, 0f32);
            for k in 0..G * G {
                if t.fill[k] { fs += best_patch[k]; fq += best_patch[k] * best_patch[k]; fnn += 1.0 }
                else if t.ink[k] { isum += best_patch[k]; inn += 1.0 }
            }
            let fm = fs / fnn; let sd = (fq / fnn - fm * fm).max(0.0).sqrt();
            let contrast = (isum / inn - fm).abs();
            if contrast < 35.0 || sd > MAX_FILL_NOISE * contrast { continue }
            let (explained, found_ink) = overlap(&best_patch, t, fm, isum / inn);
            if explained < MIN_EXPLAINED || found_ink < MIN_FOUND { continue }
            // the rim just inside the edge is badge colour nearly all round, and outside it differs mostly (letters of text do not)
            let (mut ok_in, mut ok_out) = (0, 0);
            for k in 0..32 {
                let a = k as f32 / 32.0 * std::f32::consts::TAU;
                let (c, s) = (a.cos(), a.sin());
                let ri = 0.76 * rad.min(fr); // inside an outline, if the badge has one
                let inn = bilinear(&g, img.w, img.h, fx + ri * c, fy + ri * s);
                if (inn - fm).abs() < 0.3 * contrast + 8.0 { ok_in += 1 }
                // in colour: a green badge on a scene of the same brightness still stands out
                let px = |r: f32| { let (x, y) = (((fx + r * c).round().max(0.0) as usize).min(img.w - 1), ((fy + r * s).round().max(0.0) as usize).min(img.h - 1)); &img.px[(y * img.w + x) * 3..][..3] };
                if px(ri).iter().zip(px(1.2 * rad)).any(|(&a, &b)| a.abs_diff(b) >= 22) { ok_out += 1 }
            }
            if ok_in < 29 || ok_out < 18 { continue }
        }
        let tint = tint_of(img, fx, fy, rad, &tpls[ti].ink);
        // a triangle is the most common shape there is: it counts only as the yellow C button of an N64 pad
        if matches!(glyph, Glyph::CUp | Glyph::CDown | Glyph::CLeft | Glyph::CRight) && tint != Tint::Yellow { continue }
        // the ring counts a little: a clean round edge is more trustworthy
        let conf = (score * 0.8 + ring * 0.2).min(1.0);
        found.push(Det { cx: fx, cy: fy, r: fr, glyph, tint, conf });
    }
    // overlapping matches: the better one stays
    found.sort_by(|a, b| b.conf.partial_cmp(&a.conf).unwrap());
    let mut keep: Vec<Det> = Vec::new();
    for d in found {
        if keep.iter().all(|k| ((k.cx - d.cx).powi(2) + (k.cy - d.cy).powi(2)).sqrt() > 0.6 * k.r.max(d.r)) { keep.push(d) }
    }
    keep
}

// ---------- tracking over frames ----------

#[derive(Clone, Debug)]
pub struct Track { pub id: u32, pub det: Det, pub seen: u32, pub missed: u32 }

/// Shows a match only after it has been at the same place with the same glyph for `need` looks in a
/// row, and drops it as soon as it is not there (`hold` further looks, 0 in the overlay).
pub struct Tracker { tracks: Vec<Track>, next: u32, pub need: u32, pub hold: u32 }

impl Tracker {
    pub fn new(need: u32, hold: u32) -> Tracker { Tracker { tracks: Vec::new(), next: 1, need, hold } }
    /// One more picture. Returns the prompts that are shown now.
    pub fn update(&mut self, dets: &[Det]) -> Vec<Track> {
        let mut used = vec![false; dets.len()];
        for t in self.tracks.iter_mut() {
            let dist = |d: &Det| ((d.cx - t.det.cx).powi(2) + (d.cy - t.det.cy).powi(2)).sqrt();
            // the same glyph, the same place, the same size
            let m = dets.iter().enumerate().filter(|(i, d)| !used[*i] && d.glyph == t.det.glyph && dist(d) < 0.3 * t.det.r.max(d.r) && (d.r - t.det.r).abs() < 0.25 * t.det.r).min_by(|a, b| dist(a.1).total_cmp(&dist(b.1)));
            match m {
                Some((i, d)) => { used[i] = true; t.det = d.clone(); t.seen += 1; t.missed = 0 }
                None => t.missed += 1,
            }
        }
        for (i, d) in dets.iter().enumerate() {
            if !used[i] { let id = self.next; self.next += 1; self.tracks.push(Track { id, det: d.clone(), seen: 1, missed: 0 }) }
        }
        // a track that never became stable is dropped at once
        let (need, hold) = (self.need, self.hold);
        self.tracks.retain(|t| if t.seen >= need { t.missed <= hold } else { t.missed == 0 });
        self.tracks.iter().filter(|t| t.seen >= need).cloned().collect()
    }
    pub fn clear(&mut self) { self.tracks.clear() }
}

/// Prompts of one screen are drawn in one size: a size far from the others is not one of them.
const SIZE_SPREAD: f32 = 1.35;
/// Looks in a row a lone coloured badge needs before it counts as proof that the game shows prompts.
const LONE_PROOF: u32 = 20;

/// Decides whether a game has shown that it draws button prompts. Until then nothing is drawn.
/// Proof is two different glyphs of one size at the same time, or one confident badge in its own
/// colour (green A, red B, blue X, yellow Y) that stays.
#[derive(Default)]
pub struct Evidence { proven: bool }

impl Evidence {
    /// The stable prompts in; the ones to draw out.
    pub fn filter(&mut self, mut tracks: Vec<Track>) -> Vec<Track> {
        // the largest group of one size stays
        let alike = |a: &Track, b: &Track| a.det.r.max(b.det.r) <= SIZE_SPREAD * a.det.r.min(b.det.r);
        if let Some(best) = tracks.iter().max_by_key(|a| (tracks.iter().filter(|b| alike(a, b)).count(), a.seen)).cloned() {
            tracks.retain(|t| alike(&best, t));
        }
        if !self.proven {
            let two = tracks.iter().any(|a| tracks.iter().any(|b| a.det.glyph != b.det.glyph));
            let lone = tracks.iter().any(|t| t.seen >= LONE_PROOF && t.det.conf >= 0.85 && matches!((t.det.glyph, t.det.tint), (Glyph::A, Tint::Green) | (Glyph::B, Tint::Red) | (Glyph::X, Tint::Blue) | (Glyph::Y, Tint::Yellow)));
            self.proven = two || lone;
        }
        if self.proven { tracks } else { Vec::new() }
    }
    /// Another game: it has to show its prompts again.
    pub fn reset(&mut self) { self.proven = false }
}

// ---------- which button, which symbol ----------

/// By label: the game's letter is what the prompt says on that game's own pad. By position: the game
/// maps by place, so a letter means the Xbox place whatever pad it is drawn for.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Mode { Label, Position }

impl Mode { pub fn parse(s: &str) -> Mode { if s.trim().eq_ignore_ascii_case("position") { Mode::Position } else { Mode::Label } } }

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Role { South, East, West, North, Menu, View, StickUp, StickDown, StickLeft, StickRight }

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Target { Xbox, PlayStation, Nintendo }

impl Target {
    pub fn parse(s: &str) -> Option<Target> {
        match s.trim().to_lowercase().as_str() { "xbox" => Some(Target::Xbox), "playstation" => Some(Target::PlayStation), "nintendo" => Some(Target::Nintendo), _ => None }
    }
}

/// The family a badge belongs to. `fallback` is used when the colour does not say (grey or white
/// badges): the game's setting, Xbox when it is not set.
pub fn family_of(glyph: Glyph, tint: Tint, fallback: Option<Family>) -> Family {
    match glyph {
        Glyph::Plus | Glyph::Minus => Family::Nintendo,
        Glyph::CUp | Glyph::CDown | Glyph::CLeft | Glyph::CRight => Family::N64,
        Glyph::Menu | Glyph::View => Family::Xbox,
        _ => match (glyph, tint) {
            (Glyph::A, Tint::Green) | (Glyph::B, Tint::Red) | (Glyph::X, Tint::Blue) | (Glyph::Y, Tint::Yellow) => Family::Xbox,
            (Glyph::A, Tint::Blue) | (Glyph::B, Tint::Green) => Family::N64,
            // the coloured Super Nintendo set
            (Glyph::A, Tint::Red) | (Glyph::B, Tint::Yellow) | (Glyph::Y, Tint::Green) => Family::Nintendo,
            _ => fallback.unwrap_or(Family::Xbox),
        },
    }
}

pub fn role_of(glyph: Glyph, family: Family, mode: Mode) -> Role {
    match glyph {
        Glyph::A | Glyph::B | Glyph::X | Glyph::Y => match (family, mode) {
            // Nintendo's A is the right button, B the bottom one
            (Family::Nintendo, Mode::Label) => match glyph { Glyph::A => Role::East, Glyph::B => Role::South, Glyph::X => Role::North, _ => Role::West },
            // the usual N64 port layout: A on the bottom button, B on the left one (not checked against every port)
            (Family::N64, Mode::Label) => match glyph { Glyph::A => Role::South, Glyph::B => Role::West, Glyph::X => Role::North, _ => Role::East },
            _ => match glyph { Glyph::A => Role::South, Glyph::B => Role::East, Glyph::X => Role::West, _ => Role::North },
        },
        Glyph::Plus | Glyph::Menu => Role::Menu,
        Glyph::Minus | Glyph::View => Role::View,
        Glyph::CUp => Role::StickUp,
        Glyph::CDown => Role::StickDown,
        Glyph::CLeft => Role::StickLeft,
        Glyph::CRight => Role::StickRight,
    }
}

/// The name of the drawn symbol the overlay shows for a role on the held controller.
pub fn symbol(role: Role, target: Target) -> &'static str {
    use Role::*; use Target::*;
    match (target, role) {
        (_, StickUp) => "stick-up", (_, StickDown) => "stick-down", (_, StickLeft) => "stick-left", (_, StickRight) => "stick-right",
        (Xbox, South) => "xbox-a", (Xbox, East) => "xbox-b", (Xbox, West) => "xbox-x", (Xbox, North) => "xbox-y", (Xbox, Menu) => "xbox-menu", (Xbox, View) => "xbox-view",
        (PlayStation, South) => "ps-cross", (PlayStation, East) => "ps-circle", (PlayStation, West) => "ps-square", (PlayStation, North) => "ps-triangle", (PlayStation, Menu) => "ps-options", (PlayStation, View) => "ps-create",
        (Nintendo, South) => "nin-b", (Nintendo, East) => "nin-a", (Nintendo, West) => "nin-y", (Nintendo, North) => "nin-x", (Nintendo, Menu) => "nin-plus", (Nintendo, View) => "nin-minus",
    }
}

pub fn glyph_name(g: Glyph) -> &'static str {
    match g { Glyph::A => "A", Glyph::B => "B", Glyph::X => "X", Glyph::Y => "Y", Glyph::Plus => "+", Glyph::Minus => "-", Glyph::Menu => "Menu", Glyph::View => "View", Glyph::CUp => "C up", Glyph::CDown => "C down", Glyph::CLeft => "C left", Glyph::CRight => "C right" }
}

#[cfg(test)]
mod tests {
    use super::*;

    // a 5x7 bitmap font, drawn here only for the tests, so the test picture is not made with the templates' own strokes
    fn bitmap(c: char) -> [&'static str; 7] {
        match c {
            'A' => [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
            'B' => ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
            'X' => ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
            'Y' => ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
            _ => ["....."; 7],
        }
    }

    struct Rng(u64);
    impl Rng { fn next(&mut self) -> u32 { self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (self.0 >> 33) as u32 } fn f(&mut self) -> f32 { self.next() as f32 / 2147483648.0 } }

    /// A scene: smooth noisy background with stripes of texture.
    pub fn scene(w: usize, h: usize, seed: u64) -> Rgb {
        let mut r = Rng(seed);
        let mut px = vec![0u8; w * h * 3];
        let (p1, p2) = (r.f() * 6.0, r.f() * 6.0);
        for y in 0..h { for x in 0..w {
            let base = 70.0 + 35.0 * ((x as f32 / 47.0 + p1).sin() + (y as f32 / 31.0 + p2).cos());
            for c in 0..3 { px[(y * w + x) * 3 + c] = (base + 10.0 * (c as f32) + (r.f() - 0.5) * 14.0).clamp(0.0, 255.0) as u8 }
        } }
        Rgb { w, h, px }
    }

    pub fn put(img: &mut Rgb, x: usize, y: usize, c: [u8; 3]) { if x < img.w && y < img.h { let o = (y * img.w + x) * 3; img.px[o..o + 3].copy_from_slice(&c) } }

    /// The letters of the test pictures: a bold sans style with its own coordinates (not the templates'), with round bowls.
    fn test_strokes(ch: char) -> Vec<[f32; 4]> {
        let arc = |cx: f32, cy: f32, rx: f32, ry: f32, a0: f32, a1: f32| -> Vec<(f32, f32)> { (0..=8).map(|i| { let a = (a0 + (a1 - a0) * i as f32 / 8.0).to_radians(); (cx + rx * a.cos(), cy + ry * a.sin()) }).collect() };
        let pl = |p: &[(f32, f32)]| -> Vec<[f32; 4]> { p.windows(2).map(|w| [w[0].0, w[0].1, w[1].0, w[1].1]).collect() };
        match ch {
            'A' => { let mut v = pl(&[(-0.40, 0.55), (0.0, -0.55), (0.40, 0.55)]); v.extend(pl(&[(-0.22, 0.22), (0.22, 0.22)])); v }
            'B' => { let mut p = vec![(-0.30, 0.55), (-0.30, -0.55)]; p.extend(arc(-0.02, -0.28, 0.30, 0.27, -90.0, 90.0)); p.push((-0.30, -0.01)); let mut v = pl(&p);
                     let mut q = vec![(-0.30, -0.01)]; q.extend(arc(0.0, 0.28, 0.33, 0.27, -90.0, 90.0)); q.push((-0.30, 0.55)); v.extend(pl(&q)); v }
            'X' => { let mut v = pl(&[(-0.38, -0.55), (0.38, 0.55)]); v.extend(pl(&[(0.38, -0.55), (-0.38, 0.55)])); v }
            'Y' => { let mut v = pl(&[(-0.40, -0.55), (0.0, 0.05), (0.40, -0.55)]); v.extend(pl(&[(0.0, 0.05), (0.0, 0.55)])); v }
            _ => Vec::new(),
        }
    }

    /// A round badge with a letter, anti-aliased by supersampling.
    pub fn badge(img: &mut Rgb, cx: f32, cy: f32, r: f32, ch: char, fill: [u8; 3], ink: [u8; 3]) {
        let segs = test_strokes(ch);
        let half = 0.085; // stroke half width, in badge radii
        for y in (cy - r - 2.0) as i64..=(cy + r + 2.0) as i64 { for x in (cx - r - 2.0) as i64..=(cx + r + 2.0) as i64 {
            if x < 0 || y < 0 { continue }
            let mut cov = 0f32; let mut sign = 0f32;
            for sy in 0..4 { for sx in 0..4 {
                let (px, py) = (x as f32 + (sx as f32 + 0.5) / 4.0 - cx, y as f32 + (sy as f32 + 0.5) / 4.0 - cy);
                if px * px + py * py <= r * r {
                    cov += 1.0;
                    let (u, v) = (px / r, py / r);
                    if segs.iter().any(|s| seg_dist(u, v, s) < half) { sign += 1.0 }
                }
            } }
            if cov > 0.0 {
                let a = cov / 16.0; let s = sign / 16.0;
                let o = (y as usize * img.w + x as usize) * 3;
                for c in 0..3 {
                    let inside = fill[c] as f32 * (1.0 - s) + ink[c] as f32 * s;
                    img.px[o + c] = (img.px[o + c] as f32 * (1.0 - a) + inside * a) as u8;
                }
            }
        } }
    }

    /// A line of ordinary text made of the same font, large letters, no badge.
    pub fn text_line(img: &mut Rgb, x0: f32, y0: f32, cell: f32, s: &str) {
        let mut x = x0;
        for ch in s.chars() {
            let bm = bitmap(ch);
            for (ry, row) in bm.iter().enumerate() { for (rx, b) in row.bytes().enumerate() {
                if b == b'#' { for yy in 0..cell as usize { for xx in 0..cell as usize { put(img, (x + rx as f32 * cell) as usize + xx, (y0 + ry as f32 * cell) as usize + yy, [245, 245, 245]) } } }
            } }
            x += cell * 6.5;
        }
    }

    const GREEN: [u8; 3] = [60, 170, 70];
    const WHITE: [u8; 3] = [245, 245, 245];

    #[test]
    fn a_drawn_badge_on_noise_is_found_once_with_the_right_letter() {
        for (ch, fill, ink, r) in [('A', GREEN, WHITE, 24.0), ('B', [200, 60, 60], WHITE, 20.0), ('X', [60, 100, 210], WHITE, 28.0), ('Y', [225, 180, 40], [30, 30, 30], 22.0), ('A', [30, 30, 34], WHITE, 26.0)] {
            let mut img = scene(960, 540, 7 + ch as u64);
            badge(&mut img, 400.0, 300.0, r, ch, fill, ink);
            let d = detect(&img);
            assert_eq!(d.len(), 1, "{ch} r{r}: {d:?}");
            assert_eq!(glyph_name(d[0].glyph), ch.to_string());
            assert!((d[0].cx - 400.0).abs() < 3.0 && (d[0].cy - 300.0).abs() < 3.0, "{:?}", d[0]);
            assert!((d[0].r - r).abs() < 4.0, "{:?}", d[0]);
        }
    }

    #[test]
    fn colour_tells_the_family() {
        let mut img = scene(960, 540, 3);
        badge(&mut img, 300.0, 200.0, 24.0, 'A', GREEN, WHITE);
        badge(&mut img, 600.0, 200.0, 24.0, 'A', [60, 100, 210], WHITE);
        let d = detect(&img);
        assert_eq!(d.len(), 2);
        for x in d { let f = family_of(x.glyph, x.tint, None); assert_eq!(f, if x.cx < 450.0 { Family::Xbox } else { Family::N64 }, "{x:?}") }
    }

    #[test]
    fn a_plain_letter_in_a_line_of_text_is_not_a_prompt() {
        for seed in 1..5 {
            let mut img = scene(960, 540, seed);
            text_line(&mut img, 120.0, 100.0, 3.0, "AXBYAYBXA");
            text_line(&mut img, 120.0, 220.0, 9.0, "AY");
            text_line(&mut img, 500.0, 220.0, 7.0, "XYA");
            text_line(&mut img, 120.0, 400.0, 2.0, "ABXYAABBXXYY");
            assert!(detect(&img).is_empty(), "{:?}", detect(&img));
        }
    }

    #[test]
    fn a_round_shape_without_a_sign_is_not_a_prompt() {
        let mut img = scene(960, 540, 11);
        badge(&mut img, 300.0, 300.0, 24.0, '?', GREEN, WHITE); // blank disc
        // a hollow ring, like the letter O
        for y in 0..540usize { for x in 0..960usize {
            let d = (((x as f32 - 600.0).powi(2) + (y as f32 - 300.0).powi(2))).sqrt();
            if (d - 22.0).abs() < 4.0 { put(&mut img, x, y, WHITE) }
        } }
        assert!(detect(&img).is_empty(), "{:?}", detect(&img));
    }

    #[test]
    fn plain_noise_gives_nothing() {
        assert!(detect(&scene(1280, 720, 99)).is_empty());
    }

    #[test]
    fn the_tracker_waits_and_drops_at_once() {
        let d = Det { cx: 100.0, cy: 100.0, r: 20.0, glyph: Glyph::A, tint: Tint::Mono, conf: 0.9 };
        let mut t = Tracker::new(4, 0);
        for _ in 0..3 { assert!(t.update(&[d.clone()]).is_empty()) }
        assert_eq!(t.update(&[d.clone()]).len(), 1);
        assert!(t.update(&[]).is_empty());
        // something that moves never becomes stable
        let mut t = Tracker::new(4, 0);
        for k in 0..10 { assert!(t.update(&[Det { cx: 100.0 + 9.0 * k as f32, ..d.clone() }]).is_empty()) }
    }

    #[test]
    fn nothing_is_drawn_before_a_game_has_shown_prompts() {
        let tr = |glyph, tint, r, seen| Track { id: 1, det: Det { cx: 0.0, cy: 0.0, r, glyph, tint, conf: 0.9 }, seen, missed: 0 };
        let mut e = Evidence::default();
        // one grey badge, however long, and the same glyph twice (two eyes) prove nothing
        assert!(e.filter(vec![tr(Glyph::A, Tint::Mono, 20.0, 500)]).is_empty());
        assert!(e.filter(vec![tr(Glyph::X, Tint::Mono, 20.0, 50), tr(Glyph::X, Tint::Mono, 20.0, 50)]).is_empty());
        // two glyphs of very different size do not either
        assert!(e.filter(vec![tr(Glyph::A, Tint::Mono, 12.0, 9), tr(Glyph::B, Tint::Mono, 30.0, 9)]).is_empty());
        assert_eq!(e.filter(vec![tr(Glyph::A, Tint::Mono, 20.0, 9), tr(Glyph::B, Tint::Mono, 21.0, 9)]).len(), 2);
        // once proven, a lone prompt is drawn
        assert_eq!(e.filter(vec![tr(Glyph::X, Tint::Mono, 20.0, 9)]).len(), 1);
        e.reset();
        assert!(e.filter(vec![tr(Glyph::A, Tint::Green, 20.0, 9)]).is_empty());
        assert_eq!(e.filter(vec![tr(Glyph::A, Tint::Green, 20.0, 30)]).len(), 1);
    }

    #[test]
    fn the_old_tracker_still_holds_when_asked() {
        let d = Det { cx: 100.0, cy: 100.0, r: 20.0, glyph: Glyph::A, tint: Tint::Mono, conf: 0.9 };
        let mut t = Tracker::new(2, 3);
        assert!(t.update(&[d.clone()]).is_empty());
        assert_eq!(t.update(&[d.clone()]).len(), 1);
        // gone for three frames: still held, then dropped
        for _ in 0..3 { assert_eq!(t.update(&[]).len(), 1) }
        assert!(t.update(&[]).is_empty());
        // one lone frame never shows
        let mut t = Tracker::new(2, 3);
        assert!(t.update(&[d.clone()]).is_empty());
        assert!(t.update(&[]).is_empty());
        assert!(t.update(&[d]).is_empty());
    }

    #[test]
    fn the_mapping_table() {
        use Target::*;
        let s = |g, tint, fb, mode, t| symbol(role_of(g, family_of(g, tint, fb), mode), t);
        // Xbox letters keep their place
        assert_eq!(s(Glyph::A, Tint::Green, None, Mode::Label, PlayStation), "ps-cross");
        assert_eq!(s(Glyph::B, Tint::Red, None, Mode::Label, PlayStation), "ps-circle");
        assert_eq!(s(Glyph::X, Tint::Blue, None, Mode::Label, PlayStation), "ps-square");
        assert_eq!(s(Glyph::Y, Tint::Yellow, None, Mode::Label, PlayStation), "ps-triangle");
        // Nintendo by label: A right, B bottom, X top, Y left
        let nin = Some(Family::Nintendo);
        assert_eq!(s(Glyph::A, Tint::Mono, nin, Mode::Label, PlayStation), "ps-circle");
        assert_eq!(s(Glyph::B, Tint::Mono, nin, Mode::Label, PlayStation), "ps-cross");
        assert_eq!(s(Glyph::X, Tint::Mono, nin, Mode::Label, PlayStation), "ps-triangle");
        assert_eq!(s(Glyph::Y, Tint::Mono, nin, Mode::Label, PlayStation), "ps-square");
        // the same badges by position behave like the Xbox ones
        assert_eq!(s(Glyph::A, Tint::Mono, nin, Mode::Position, PlayStation), "ps-cross");
        assert_eq!(s(Glyph::B, Tint::Mono, nin, Mode::Position, PlayStation), "ps-circle");
        // onto a Nintendo pad and an Xbox pad
        assert_eq!(s(Glyph::A, Tint::Green, None, Mode::Label, Nintendo), "nin-b");
        assert_eq!(s(Glyph::A, Tint::Mono, nin, Mode::Label, Xbox), "xbox-b");
        // signs
        assert_eq!(s(Glyph::Plus, Tint::Mono, None, Mode::Label, PlayStation), "ps-options");
        assert_eq!(s(Glyph::Minus, Tint::Mono, None, Mode::Label, PlayStation), "ps-create");
        assert_eq!(s(Glyph::Menu, Tint::Mono, None, Mode::Label, Nintendo), "nin-plus");
        // N64: blue A, green B
        assert_eq!(family_of(Glyph::A, Tint::Blue, None), Family::N64);
        assert_eq!(s(Glyph::A, Tint::Blue, None, Mode::Label, PlayStation), "ps-cross");
        assert_eq!(s(Glyph::CUp, Tint::Yellow, None, Mode::Label, PlayStation), "stick-up");
    }

    /// Writes a picture with the boxes drawn on it, for looking at. Set OBSYDYN_PROMPT_DEBUG to a folder.
    #[test]
    fn debug_picture_and_timing() {
        let mut img = scene(1920, 1080, 5);
        badge(&mut img, 300.0, 900.0, 26.0, 'A', GREEN, WHITE);
        badge(&mut img, 380.0, 900.0, 26.0, 'B', [200, 60, 60], WHITE);
        badge(&mut img, 460.0, 900.0, 26.0, 'X', [60, 100, 210], WHITE);
        badge(&mut img, 540.0, 900.0, 26.0, 'Y', [225, 180, 40], [30, 30, 30]);
        badge(&mut img, 1400.0, 300.0, 20.0, 'A', [235, 235, 235], [20, 20, 20]);
        text_line(&mut img, 600.0, 892.0, 4.0, "AXBY");
        let t = std::time::Instant::now();
        let n = 10;
        let mut d = Vec::new();
        for _ in 0..n { d = detect(&img) }
        let ms = t.elapsed().as_secs_f64() * 1000.0 / n as f64;
        eprintln!("detect 1920x1080: {ms:.1} ms per frame, {} found", d.len());
        assert_eq!(d.len(), 5, "{d:?}");
        if let Ok(dir) = std::env::var("OBSYDYN_PROMPT_DEBUG") {
            let mut out = Rgb { w: img.w, h: img.h, px: img.px.clone() };
            for x in &d {
                let c = [255, 0, 255];
                for a in 0..360 { let t = (a as f32).to_radians(); put(&mut out, (x.cx + (x.r + 3.0) * t.cos()) as usize, (x.cy + (x.r + 3.0) * t.sin()) as usize, c); put(&mut out, (x.cx + (x.r + 4.0) * t.cos()) as usize, (x.cy + (x.r + 4.0) * t.sin()) as usize, c) }
                eprintln!("  {} {:?} conf {:.2} at {:.0},{:.0} r {:.1}", glyph_name(x.glyph), x.tint, x.conf, x.cx, x.cy, x.r);
            }
            std::fs::create_dir_all(&dir).unwrap();
            let f = std::fs::File::create(std::path::Path::new(&dir).join("detect.png")).unwrap();
            let mut e = png::Encoder::new(std::io::BufWriter::new(f), out.w as u32, out.h as u32);
            e.set_color(png::ColorType::Rgb); e.set_depth(png::BitDepth::Eight);
            e.write_header().unwrap().write_image_data(&out.px).unwrap();
        }
    }
}

#[cfg(test)]
#[path = "prompteval.rs"]
mod eval;
