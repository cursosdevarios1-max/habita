use crate::geom::*;
use crate::model::*;
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectRes {
    pub walls: Vec<Wall>,
    pub openings: Vec<Opening>,
    /// metros por pixel usados
    pub scale: f64,
    /// origen en pixeles (esquina del plano detectado)
    pub ox: f64,
    pub oy: f64,
    pub found: usize,
}

#[derive(Clone, Copy)]
struct Seg {
    hz: bool,
    /// coordenada fija (y si es horizontal)
    f: f64,
    a: f64,
    b: f64,
    t: f64,
}

/// Detecta muros (trazos gruesos y oscuros, horizontales o verticales) en una imagen RGBA.
/// `scale` en m/px; si es <= 0 se calcula para que el ancho detectado mida `real_width` metros.
pub fn detect_walls(rgba: &[u8], w: usize, h: usize, thr: u8, scale_in: f64, real_width: f64, height: f64) -> DetectRes {
    let empty = DetectRes { walls: vec![], openings: vec![], scale: 0.0, ox: 0.0, oy: 0.0, found: 0 };
    if w < 8 || h < 8 || rgba.len() < w * h * 4 {
        return empty;
    }
    let mut dark = vec![false; w * h];
    for i in 0..w * h {
        let (r, g, b, a) = (rgba[i * 4] as f32, rgba[i * 4 + 1] as f32, rgba[i * 4 + 2] as f32, rgba[i * 4 + 3]);
        let lum = 0.299 * r + 0.587 * g + 0.114 * b;
        dark[i] = a > 40 && lum < thr as f32;
    }
    // longitudes de corrida
    let mut hrun = vec![0u32; w * h];
    let mut vrun = vec![0u32; w * h];
    for y in 0..h {
        let mut x = 0;
        while x < w {
            if dark[y * w + x] {
                let s = x;
                while x < w && dark[y * w + x] {
                    x += 1;
                }
                for k in s..x {
                    hrun[y * w + k] = (x - s) as u32;
                }
            } else {
                x += 1;
            }
        }
    }
    for x in 0..w {
        let mut y = 0;
        while y < h {
            if dark[y * w + x] {
                let s = y;
                while y < h && dark[y * w + x] {
                    y += 1;
                }
                for k in s..y {
                    vrun[k * w + x] = (y - s) as u32;
                }
            } else {
                y += 1;
            }
        }
    }
    let min_t = 3u32;
    let max_t = ((w.min(h) as f64) * 0.06).max(8.0) as u32;
    let min_len = 14u32;
    let mut segs: Vec<Seg> = Vec::new();
    for pass in 0..2 {
        let hz = pass == 0;
        let mut mask = vec![false; w * h];
        for i in 0..w * h {
            let (along, across) = if hz { (hrun[i], vrun[i]) } else { (vrun[i], hrun[i]) };
            mask[i] = across >= min_t && across <= max_t && along >= min_len && along as f64 >= across as f64 * 2.2;
        }
        let mut seen = vec![false; w * h];
        let mut stack: Vec<usize> = Vec::new();
        for s in 0..w * h {
            if !mask[s] || seen[s] {
                continue;
            }
            let (mut x0, mut y0, mut x1, mut y1, mut cnt) = (usize::MAX, usize::MAX, 0usize, 0usize, 0usize);
            seen[s] = true;
            stack.push(s);
            while let Some(i) = stack.pop() {
                let (x, y) = (i % w, i / w);
                x0 = x0.min(x);
                y0 = y0.min(y);
                x1 = x1.max(x);
                y1 = y1.max(y);
                cnt += 1;
                if x > 0 && mask[i - 1] && !seen[i - 1] {
                    seen[i - 1] = true;
                    stack.push(i - 1);
                }
                if x + 1 < w && mask[i + 1] && !seen[i + 1] {
                    seen[i + 1] = true;
                    stack.push(i + 1);
                }
                if y > 0 && mask[i - w] && !seen[i - w] {
                    seen[i - w] = true;
                    stack.push(i - w);
                }
                if y + 1 < h && mask[i + w] && !seen[i + w] {
                    seen[i + w] = true;
                    stack.push(i + w);
                }
            }
            let (bw, bh) = ((x1 - x0 + 1) as f64, (y1 - y0 + 1) as f64);
            let fill = cnt as f64 / (bw * bh);
            let (along, across) = if hz { (bw, bh) } else { (bh, bw) };
            if fill < 0.55 || along < across * 1.8 || along < min_len as f64 {
                continue;
            }
            if hz {
                segs.push(Seg { hz, f: (y0 + y1 + 1) as f64 / 2.0, a: x0 as f64, b: (x1 + 1) as f64, t: bh });
            } else {
                segs.push(Seg { hz, f: (x0 + x1 + 1) as f64 / 2.0, a: y0 as f64, b: (y1 + 1) as f64, t: bw });
            }
        }
    }
    if segs.is_empty() {
        return empty;
    }
    // alinea segmentos casi colineales a una misma coordenada
    for pass in [true, false] {
        let mut idx: Vec<usize> = (0..segs.len()).filter(|i| segs[*i].hz == pass).collect();
        idx.sort_by(|a, b| segs[*a].f.partial_cmp(&segs[*b].f).unwrap());
        let mut k = 0;
        while k < idx.len() {
            let mut j = k + 1;
            let mut sum = segs[idx[k]].f;
            while j < idx.len() && segs[idx[j]].f - segs[idx[j - 1]].f <= (segs[idx[k]].t * 0.6).max(2.0) {
                sum += segs[idx[j]].f;
                j += 1;
            }
            let avg = sum / (j - k) as f64;
            for m in k..j {
                segs[idx[m]].f = avg;
            }
            k = j;
        }
    }
    // extiende extremos hasta el eje de los muros perpendiculares (cierra esquinas)
    let snapshot = segs.clone();
    for s in segs.iter_mut() {
        for o in snapshot.iter().filter(|o| o.hz != s.hz) {
            let tol = (s.t.max(o.t)) * 1.6 + 2.0;
            if s.f < o.a - tol || s.f > o.b + tol {
                continue;
            }
            if (s.a - o.f).abs() <= tol {
                s.a = o.f;
            }
            if (s.b - o.f).abs() <= tol {
                s.b = o.f;
            }
        }
    }
    let (mut bx0, mut bx1, mut by0, mut by1) = (f64::MAX, f64::MIN, f64::MAX, f64::MIN);
    for s in &segs {
        if s.hz {
            bx0 = bx0.min(s.a);
            bx1 = bx1.max(s.b);
            by0 = by0.min(s.f);
            by1 = by1.max(s.f);
        } else {
            by0 = by0.min(s.a);
            by1 = by1.max(s.b);
            bx0 = bx0.min(s.f);
            bx1 = bx1.max(s.f);
        }
    }
    let scale = if scale_in > 0.0 {
        scale_in
    } else if real_width > 0.0 && bx1 > bx0 {
        real_width / (bx1 - bx0)
    } else {
        0.01
    };
    // une tramos colineales separados por un hueco de puerta o ventana
    struct Gap {
        hz: bool,
        f: f64,
        c: f64,
        w: f64,
        window: bool,
    }
    let mut gaps: Vec<Gap> = Vec::new();
    loop {
        let mut merged = false;
        'search: for i in 0..segs.len() {
            for j in 0..segs.len() {
                if i == j || segs[i].hz != segs[j].hz || (segs[i].f - segs[j].f).abs() > 0.5 {
                    continue;
                }
                let gap_px = segs[j].a - segs[i].b;
                if gap_px <= 0.0 {
                    if segs[j].a >= segs[i].a && segs[j].a <= segs[i].b {
                        // traslape: fusiona
                        segs[i].b = segs[i].b.max(segs[j].b);
                        segs.remove(j);
                        merged = true;
                        break 'search;
                    }
                    continue;
                }
                let gm = gap_px * scale;
                // ¿hay otro tramo en medio?
                let between = segs.iter().enumerate().any(|(k, s)| {
                    k != i && k != j && s.hz == segs[i].hz && (s.f - segs[i].f).abs() <= 0.5 && s.a >= segs[i].b && s.b <= segs[j].a
                });
                if between {
                    continue;
                }
                let on_edge = if segs[i].hz {
                    (segs[i].f - by0).abs() < 3.0 || (segs[i].f - by1).abs() < 3.0
                } else {
                    (segs[i].f - bx0).abs() < 3.0 || (segs[i].f - bx1).abs() < 3.0
                };
                let is_door = (0.55..=1.25).contains(&gm);
                let is_window = on_edge && gm > 1.25 && gm <= 3.2;
                if is_door || is_window {
                    gaps.push(Gap { hz: segs[i].hz, f: segs[i].f, c: (segs[i].b + segs[j].a) / 2.0, w: gm, window: is_window });
                    segs[i].b = segs[j].b;
                    segs[i].t = segs[i].t.max(segs[j].t);
                    segs.remove(j);
                    merged = true;
                    break 'search;
                }
            }
        }
        if !merged {
            break;
        }
    }
    let sn = |v: f64| (v / 0.05).round() * 0.05;
    let mut ts: Vec<f64> = segs.iter().map(|s| s.t).collect();
    ts.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let med_t = ts[ts.len() / 2];
    let mut walls: Vec<Wall> = Vec::new();
    let mut openings: Vec<Opening> = Vec::new();
    for s in &segs {
        let len_m = (s.b - s.a) * scale;
        if len_m < 0.3 {
            continue;
        }
        let f = sn((s.f - if s.hz { by0 } else { bx0 }) * scale);
        let a = sn((s.a - if s.hz { bx0 } else { by0 }) * scale);
        let b = sn((s.b - if s.hz { bx0 } else { by0 }) * scale);
        let t = if s.t >= med_t * 1.25 { 0.2 } else { sn((s.t * scale).clamp(0.1, 0.25)).max(0.1) };
        let id = format!("w{}", walls.len() + 1);
        let (pa, pb) = if s.hz { (p(a, f), p(b, f)) } else { (p(f, a), p(f, b)) };
        for g in gaps.iter().filter(|g| g.hz == s.hz && (g.f - s.f).abs() <= 0.5 && g.c > s.a && g.c < s.b) {
            let pos = sn((g.c - s.a) * scale);
            let wdt = sn(g.w).max(0.6);
            openings.push(Opening {
                id: format!("o{}", openings.len() + 1),
                wall: id.clone(),
                kind: if g.window { "window".into() } else { "door".into() },
                pos,
                w: if g.window { wdt } else { wdt.min(1.0) },
                h: if g.window { 1.2 } else { 2.1 },
                sill: if g.window { 0.9 } else { 0.0 },
                flip: false,
            });
        }
        walls.push(Wall { id, a: pa, b: pb, t, h: height });
    }
    let found = walls.len();
    DetectRes { walls, openings, scale, ox: bx0, oy: by0, found }
}
