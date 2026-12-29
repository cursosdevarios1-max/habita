use crate::geom::*;
use crate::model::*;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

fn def_height() -> f64 {
    2.6
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HouseReq {
    pub width: f64,
    pub depth: f64,
    pub bedrooms: u32,
    pub bathrooms: u32,
    #[serde(default)]
    pub office: bool,
    #[serde(default)]
    pub laundry: bool,
    #[serde(default)]
    pub garage: bool,
    #[serde(default)]
    pub variant: u32,
    #[serde(default = "def_height")]
    pub height: f64,
}

#[derive(Serialize, Clone, Debug)]
pub struct RoomRect {
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(Serialize)]
pub struct Note {
    pub sev: String,
    pub title: String,
    pub text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HouseRes {
    pub ok: bool,
    pub error: String,
    pub plan: Plan,
    pub rects: Vec<RoomRect>,
    pub notes: Vec<Note>,
    pub layout: String,
    pub variants: u32,
    pub area: f64,
}

#[derive(Clone)]
struct PR {
    name: String,
    kind: &'static str,
    weight: f64,
    minw: f64,
    maxw: f64,
}

/// rectángulo abstracto (u a lo largo de la banda, v a lo ancho)
#[derive(Clone)]
struct AR {
    name: String,
    kind: String,
    u0: f64,
    v0: f64,
    u1: f64,
    v1: f64,
}

struct DoorSpec {
    a: usize,
    b: usize,
    kind: &'static str,
    w: f64,
}

fn snap(x: f64) -> f64 {
    (x / 0.05).round() * 0.05
}

fn private_rooms(req: &HouseReq) -> (Vec<PR>, bool) {
    let mut v = Vec::new();
    let ensuite = req.bathrooms >= 2;
    if req.laundry {
        v.push(PR { name: "Lavandería".into(), kind: "laundry", weight: 0.45, minw: 1.5, maxw: 2.0 });
    }
    if req.office {
        v.push(PR { name: "Estudio".into(), kind: "office", weight: 0.85, minw: 2.4, maxw: 9.0 });
    }
    for i in (2..=req.bedrooms).rev() {
        v.push(PR { name: format!("Recámara {}", i), kind: "bedroom", weight: 1.0, minw: 2.7, maxw: 9.0 });
    }
    let shared = if ensuite { req.bathrooms - 1 } else { req.bathrooms };
    for i in 0..shared {
        let name = if i == 0 { "Baño".to_string() } else { format!("Baño {}", i + 1) };
        v.push(PR { name, kind: "bath", weight: 0.5, minw: 1.5, maxw: 2.4 });
    }
    v.push(PR { name: "Recámara principal".into(), kind: "bedroom_master", weight: 1.3, minw: 3.0, maxw: 9.0 });
    if ensuite {
        v.push(PR { name: "Baño principal".into(), kind: "bath_ensuite", weight: 0.5, minw: 1.5, maxw: 2.4 });
    }
    (v, ensuite)
}

/// reparte `total` entre cuartos según peso respetando mínimos y máximos
fn distribute(rooms: &[PR], total: f64) -> Option<Vec<f64>> {
    let n = rooms.len();
    let min_sum: f64 = rooms.iter().map(|r| r.minw).sum();
    if min_sum > total + 1e-6 || n == 0 {
        return None;
    }
    let mut w = vec![0.0; n];
    let mut fixed = vec![false; n];
    for _ in 0..n + 1 {
        let rem: f64 = total - (0..n).filter(|i| fixed[*i]).map(|i| w[i]).sum::<f64>();
        let ws: f64 = (0..n).filter(|i| !fixed[*i]).map(|i| rooms[i].weight).sum();
        if ws <= 0.0 {
            break;
        }
        let mut changed = false;
        for i in 0..n {
            if fixed[i] {
                continue;
            }
            let x = rem * rooms[i].weight / ws;
            if x < rooms[i].minw {
                w[i] = rooms[i].minw;
                fixed[i] = true;
                changed = true;
            } else if x > rooms[i].maxw {
                w[i] = rooms[i].maxw;
                fixed[i] = true;
                changed = true;
            } else {
                w[i] = x;
            }
        }
        if !changed {
            break;
        }
    }
    let s: f64 = w.iter().sum();
    if (s - total).abs() > 0.01 {
        // todos topados: reparte la diferencia entre los que admiten más
        let flex: Vec<usize> = (0..n).filter(|i| rooms[*i].maxw > 8.0).collect();
        if flex.is_empty() {
            let k = total / s;
            for x in w.iter_mut() {
                *x *= k;
            }
        } else {
            let extra = (total - s) / flex.len() as f64;
            for i in flex {
                w[i] += extra;
            }
        }
    }
    Some(w)
}

fn row(rooms: &[PR], u_from: f64, u_to: f64, v0: f64, v1: f64, out: &mut Vec<AR>) -> bool {
    match distribute(rooms, u_to - u_from) {
        None => false,
        Some(ws) => {
            let mut u = u_from;
            let mut acc = u_from;
            for (i, r) in rooms.iter().enumerate() {
                acc += ws[i];
                let u1 = if i + 1 == rooms.len() { u_to } else { snap(acc) };
                out.push(AR { name: r.name.clone(), kind: r.kind.into(), u0: u, v0, u1, v1 });
                u = u1;
            }
            true
        }
    }
}

fn find(rs: &[AR], kind: &str) -> Option<usize> {
    rs.iter().position(|r| r.kind == kind)
}

fn private_doors(rs: &[AR], hub: usize, doors: &mut Vec<DoorSpec>) {
    let master = find(rs, "bedroom_master");
    for (i, r) in rs.iter().enumerate() {
        match r.kind.as_str() {
            "bedroom" | "bedroom_master" | "office" => doors.push(DoorSpec { a: i, b: hub, kind: "door", w: 0.8 }),
            "bath" | "laundry" => doors.push(DoorSpec { a: i, b: hub, kind: "door", w: 0.7 }),
            "bath_ensuite" => {
                if let Some(m) = master {
                    doors.push(DoorSpec { a: i, b: m, kind: "door", w: 0.7 })
                }
            }
            _ => {}
        }
    }
}

/// Compacta: banda privada al fondo y un solo espacio social al frente.
fn t0(req: &HouseReq, lu: f64, lv: f64) -> Option<(Vec<AR>, Vec<DoorSpec>)> {
    let (rooms, _) = private_rooms(req);
    if lv < 5.6 {
        return None;
    }
    let pd = snap((lv * 0.45).clamp(2.7, 3.8)).min(lv - 2.9);
    let mut rs = Vec::new();
    if !row(&rooms, 0.0, lu, 0.0, pd, &mut rs) {
        return None;
    }
    rs.push(AR { name: "Estar, comedor y cocina".into(), kind: "living_kitchen".into(), u0: 0.0, v0: pd, u1: lu, v1: lv });
    let hub = rs.len() - 1;
    let mut doors = Vec::new();
    private_doors(&rs, hub, &mut doors);
    Some((rs, doors))
}

/// Bandas: privada al fondo, pasillo, social al frente.
fn t1(req: &HouseReq, lu: f64, lv: f64) -> Option<(Vec<AR>, Vec<DoorSpec>)> {
    let (rooms, _) = private_rooms(req);
    let corr = 1.1;
    if lv < 2.9 + corr + 3.0 || lu < 6.0 {
        return None;
    }
    let pd = snap((lv * 0.40).clamp(2.9, 4.2)).min(lv - corr - 3.0);
    let mut rs = Vec::new();
    if !row(&rooms, 0.0, lu, 0.0, pd, &mut rs) {
        return None;
    }
    rs.push(AR { name: "Pasillo".into(), kind: "hall".into(), u0: 0.0, v0: pd, u1: lu, v1: pd + corr });
    let hub = rs.len() - 1;
    let ku = snap((lu * 0.38).clamp(2.6, 4.5));
    if lu - ku < 3.2 {
        return None;
    }
    rs.push(AR { name: "Cocina".into(), kind: "kitchen".into(), u0: 0.0, v0: pd + corr, u1: ku, v1: lv });
    rs.push(AR { name: "Sala comedor".into(), kind: "living".into(), u0: ku, v0: pd + corr, u1: lu, v1: lv });
    let (k, l) = (rs.len() - 2, rs.len() - 1);
    let mut doors = Vec::new();
    private_doors(&rs, hub, &mut doors);
    doors.push(DoorSpec { a: hub, b: l, kind: "opening", w: 1.2 });
    doors.push(DoorSpec { a: k, b: l, kind: "opening", w: 1.8 });
    Some((rs, doors))
}

/// Ala: bloque social en un extremo y cuartos a ambos lados de un pasillo.
fn t2(req: &HouseReq, lu: f64, lv: f64) -> Option<(Vec<AR>, Vec<DoorSpec>)> {
    let (rooms, _) = private_rooms(req);
    let corr = 1.1;
    if lv < 2.6 * 2.0 + corr || lu < 7.0 {
        return None;
    }
    let c0 = snap((lv - corr) / 2.0);
    // reparte en dos filas equilibrando anchos mínimos
    let mut back: Vec<PR> = Vec::new();
    let mut front: Vec<PR> = Vec::new();
    let mut rest: Vec<PR> = Vec::new();
    for r in rooms {
        if r.kind == "bedroom_master" || r.kind == "bath_ensuite" {
            back.push(r);
        } else {
            rest.push(r);
        }
    }
    rest.sort_by(|a, b| b.minw.partial_cmp(&a.minw).unwrap());
    for r in rest {
        let sb: f64 = back.iter().map(|x| x.minw).sum();
        let sf: f64 = front.iter().map(|x| x.minw).sum();
        if sf <= sb {
            front.push(r);
        } else {
            back.push(r);
        }
    }
    if front.is_empty() || back.is_empty() {
        return None;
    }
    let need = back.iter().map(|x| x.minw).sum::<f64>().max(front.iter().map(|x| x.minw).sum::<f64>());
    let mut su = snap((lu * 0.42).clamp(3.6, 6.0));
    if lu - su < need {
        su = 3.6;
    }
    if lu - su < need {
        return None;
    }
    let pl = lu - su;
    let mut rs = Vec::new();
    if !row(&back, 0.0, pl, 0.0, c0, &mut rs) || !row(&front, 0.0, pl, c0 + corr, lv, &mut rs) {
        return None;
    }
    rs.push(AR { name: "Pasillo".into(), kind: "hall".into(), u0: 0.0, v0: c0, u1: pl, v1: c0 + corr });
    let hub = rs.len() - 1;
    // la sala debe tocar el final del pasillo: cocina al fondo, sala al frente
    let kv = snap((lv * 0.36).clamp(2.4, c0.max(2.4)));
    if kv > c0 + 0.01 || lv - kv < 3.0 {
        return None;
    }
    rs.push(AR { name: "Cocina".into(), kind: "kitchen".into(), u0: pl, v0: 0.0, u1: lu, v1: kv });
    rs.push(AR { name: "Sala comedor".into(), kind: "living".into(), u0: pl, v0: kv, u1: lu, v1: lv });
    let (k, l) = (rs.len() - 2, rs.len() - 1);
    let mut doors = Vec::new();
    private_doors(&rs, hub, &mut doors);
    doors.push(DoorSpec { a: hub, b: l, kind: "opening", w: 0.9 });
    doors.push(DoorSpec { a: k, b: l, kind: "opening", w: 1.8 });
    Some((rs, doors))
}

fn to_real(a: &AR, lu: f64, lv: f64, transposed: bool, flip_u: bool, flip_v: bool, ox: f64, oy: f64) -> RoomRect {
    let (mut u0, mut u1, mut v0, mut v1) = (a.u0, a.u1, a.v0, a.v1);
    if flip_u {
        let (a0, a1) = (lu - u1, lu - u0);
        u0 = a0;
        u1 = a1;
    }
    if flip_v {
        let (a0, a1) = (lv - v1, lv - v0);
        v0 = a0;
        v1 = a1;
    }
    let (x, y, w, h) = if transposed { (v0, u0, v1 - v0, u1 - u0) } else { (u0, v0, u1 - u0, v1 - v0) };
    RoomRect { name: a.name.clone(), kind: a.kind.clone(), x: snap(x + ox), y: snap(y + oy), w: snap(w), h: snap(h) }
}

/// tramo de frontera compartida entre dos rectángulos
fn shared(a: &RoomRect, b: &RoomRect) -> Option<(P, P)> {
    let e = 0.02;
    for (x, ok) in [(a.x + a.w, (a.x + a.w - b.x).abs() < e), (a.x, (b.x + b.w - a.x).abs() < e)] {
        if ok {
            let (y0, y1) = (a.y.max(b.y), (a.y + a.h).min(b.y + b.h));
            if y1 - y0 > 0.3 {
                return Some((p(x, y0), p(x, y1)));
            }
        }
    }
    for (y, ok) in [(a.y + a.h, (a.y + a.h - b.y).abs() < e), (a.y, (b.y + b.h - a.y).abs() < e)] {
        if ok {
            let (x0, x1) = (a.x.max(b.x), (a.x + a.w).min(b.x + b.w));
            if x1 - x0 > 0.3 {
                return Some((p(x0, y), p(x1, y)));
            }
        }
    }
    None
}

/// tramos exteriores de cada lado: (punto inicial, punto final)
fn exterior(rects: &[RoomRect], i: usize) -> Vec<(P, P)> {
    let r = &rects[i];
    let sides = [
        (p(r.x, r.y), p(r.x + r.w, r.y)),
        (p(r.x + r.w, r.y), p(r.x + r.w, r.y + r.h)),
        (p(r.x, r.y + r.h), p(r.x + r.w, r.y + r.h)),
        (p(r.x, r.y), p(r.x, r.y + r.h)),
    ];
    let mut out = Vec::new();
    for (a, b) in sides {
        let l = dist(a, b);
        let u = norm(sub(b, a));
        let mut cuts: Vec<(f64, f64)> = Vec::new();
        for (j, o) in rects.iter().enumerate() {
            if j == i {
                continue;
            }
            if let Some((s0, s1)) = shared(r, o) {
                let (_, d0) = project(s0, a, b);
                let (_, d1) = project(s1, a, b);
                if d0 < 0.03 && d1 < 0.03 {
                    let (t0, t1) = (dot(sub(s0, a), u), dot(sub(s1, a), u));
                    cuts.push((t0.min(t1), t0.max(t1)));
                }
            }
        }
        cuts.sort_by(|x, y| x.0.partial_cmp(&y.0).unwrap());
        let mut cur = 0.0;
        for (c0, c1) in cuts {
            if c0 > cur + 0.05 {
                out.push((add(a, mul(u, cur)), add(a, mul(u, c0))));
            }
            cur = cur.max(c1);
        }
        if l > cur + 0.05 {
            out.push((add(a, mul(u, cur)), b));
        }
    }
    out
}

struct OpSpec {
    at: P,
    kind: &'static str,
    w: f64,
    h: f64,
    sill: f64,
}

fn build_walls(rects: &[RoomRect], height: f64) -> Vec<Wall> {
    let key = |v: f64| (v * 1000.0).round() as i64;
    let mut xs: Vec<f64> = Vec::new();
    let mut ys: Vec<f64> = Vec::new();
    for r in rects {
        xs.extend([r.x, r.x + r.w]);
        ys.extend([r.y, r.y + r.h]);
    }
    xs.sort_by(|a, b| a.partial_cmp(b).unwrap());
    xs.dedup_by(|a, b| (*a - *b).abs() < 0.005);
    ys.sort_by(|a, b| a.partial_cmp(b).unwrap());
    ys.dedup_by(|a, b| (*a - *b).abs() < 0.005);
    // segmentos atómicos: (horizontal?, fijo, desde, hasta) -> veces usado
    let mut atoms: HashMap<(bool, i64, i64, i64), u32> = HashMap::new();
    for r in rects {
        for y in [r.y, r.y + r.h] {
            let cuts: Vec<f64> = xs.iter().cloned().filter(|x| *x > r.x - 0.005 && *x < r.x + r.w + 0.005).collect();
            for k in 0..cuts.len().saturating_sub(1) {
                *atoms.entry((true, key(y), key(cuts[k]), key(cuts[k + 1]))).or_insert(0) += 1;
            }
        }
        for x in [r.x, r.x + r.w] {
            let cuts: Vec<f64> = ys.iter().cloned().filter(|y| *y > r.y - 0.005 && *y < r.y + r.h + 0.005).collect();
            for k in 0..cuts.len().saturating_sub(1) {
                *atoms.entry((false, key(x), key(cuts[k]), key(cuts[k + 1]))).or_insert(0) += 1;
            }
        }
    }
    let mut list: Vec<((bool, i64, i64, i64), u32)> = atoms.into_iter().collect();
    list.sort();
    let mut walls: Vec<Wall> = Vec::new();
    let mut i = 0;
    while i < list.len() {
        let ((hz, fx, s0, mut s1), cnt) = list[i];
        let ext = cnt == 1;
        let mut j = i + 1;
        while j < list.len() {
            let ((h2, f2, a2, b2), c2) = list[j];
            if h2 == hz && f2 == fx && a2 == s1 && (c2 == 1) == ext {
                s1 = b2;
                j += 1;
            } else {
                break;
            }
        }
        let (f, a, b) = (fx as f64 / 1000.0, s0 as f64 / 1000.0, s1 as f64 / 1000.0);
        let (pa, pb) = if hz { (p(a, f), p(b, f)) } else { (p(f, a), p(f, b)) };
        walls.push(Wall { id: format!("w{}", walls.len() + 1), a: pa, b: pb, t: if ext { 0.2 } else { 0.12 }, h: height });
        i = j;
    }
    walls
}

fn place_opening(walls: &[Wall], spec: &OpSpec, idx: usize) -> Option<Opening> {
    for w in walls {
        let (t, d) = project(spec.at, w.a, w.b);
        if d < 0.02 {
            let l = dist(w.a, w.b);
            let half = spec.w / 2.0 + 0.08;
            if l < spec.w + 0.16 {
                continue;
            }
            let pos = (t * l).clamp(half, l - half);
            return Some(Opening {
                id: format!("o{}", idx),
                wall: w.id.clone(),
                kind: spec.kind.into(),
                pos: snap(pos),
                w: spec.w,
                h: spec.h,
                sill: spec.sill,
                flip: false,
            });
        }
    }
    None
}

fn fail(msg: &str) -> HouseRes {
    HouseRes {
        ok: false,
        error: msg.into(),
        plan: Plan::default(),
        rects: vec![],
        notes: vec![],
        layout: String::new(),
        variants: 0,
        area: 0.0,
    }
}

pub fn generate(req: &HouseReq) -> HouseRes {
    if req.width < 4.0 || req.depth < 4.0 {
        return fail("El área construible debe medir al menos 4 × 4 m.");
    }
    if req.bedrooms < 1 || req.bathrooms < 1 {
        return fail("Se necesita al menos una recámara y un baño.");
    }
    let (gw, gd) = (3.2, 5.8f64.min(req.depth));
    let mut garage = req.garage && req.width - gw >= 5.5;
    let hd = req.depth;

    // candidatos: (plantilla, transpuesta, espejo)
    type Build = (Vec<AR>, Vec<DoorSpec>);
    let collect = |hw: f64| {
        let mut cands: Vec<(&'static str, bool, bool, Build, f64, f64)> = Vec::new();
        for mirror in [false, true] {
            for transposed in [false, true] {
                let (lu, lv) = if transposed { (hd, hw) } else { (hw, hd) };
                if let Some(b) = t1(req, lu, lv) {
                    cands.push(("Bandas con pasillo", transposed, mirror, b, lu, lv));
                }
                if let Some(b) = t2(req, lu, lv) {
                    cands.push(("Ala de recámaras", transposed, mirror, b, lu, lv));
                }
                if let Some(b) = t0(req, lu, lv) {
                    cands.push(("Compacta sin pasillo", transposed, mirror, b, lu, lv));
                }
            }
        }
        cands
    };
    let mut hw = if garage { req.width - gw } else { req.width };
    let mut cands = collect(hw);
    if cands.is_empty() && garage {
        garage = false;
        hw = req.width;
        cands = collect(hw);
    }
    if cands.is_empty() {
        let (rooms, _) = private_rooms(req);
        let need: f64 = rooms.iter().map(|r| r.minw).sum();
        return fail(&format!(
            "El espacio de {:.1} × {:.1} m no alcanza para ese programa. Con todo en una planta necesitas un lado de al menos {:.1} m, o reduce recámaras o baños.",
            req.width, req.depth, need
        ));
    }
    // prioriza variedad: primero sin espejo y sin transponer con plantillas con pasillo
    let total = cands.len() as u32;
    let pick = (req.variant % total) as usize;
    let (layout, transposed, mirror, (ars, doors), lu, lv) = cands.swap_remove(pick);

    let garage_left = !mirror;
    let ox = if garage && garage_left { gw } else { 0.0 };
    // sin transponer: lo social va al frente (v grande = y grande) y el espejo invierte u.
    // transpuesta: la sala va al frente (u grande = y grande) y el espejo invierte v.
    let (flip_u, flip_v) = if transposed { (false, mirror) } else { (mirror, false) };
    let mut rects: Vec<RoomRect> =
        ars.iter().map(|a| to_real(a, lu, lv, transposed, flip_u, flip_v, ox, 0.0)).collect();
    let n_house = rects.len();
    if garage {
        let gx = if garage_left { 0.0 } else { hw };
        rects.push(RoomRect { name: "Cochera".into(), kind: "garage".into(), x: gx, y: snap(hd - gd), w: gw, h: snap(gd) });
        if hd - gd >= 1.8 {
            rects.push(RoomRect { name: "Bodega".into(), kind: "storage".into(), x: gx, y: 0.0, w: gw, h: snap(hd - gd) });
        }
    }

    let walls = build_walls(&rects, req.height);
    let mut specs: Vec<OpSpec> = Vec::new();

    // puertas interiores
    for d in &doors {
        if let Some((s0, s1)) = shared(&rects[d.a], &rects[d.b]) {
            let l = dist(s0, s1);
            let w = d.w.min(l - 0.3).max(0.6);
            let u = norm(sub(s1, s0));
            let s = if d.kind == "opening" { l / 2.0 } else { (w / 2.0 + 0.25).min(l / 2.0) };
            specs.push(OpSpec { at: add(s0, mul(u, s)), kind: d.kind, w: snap(w), h: if d.kind == "door" { 2.1 } else { 2.2 }, sill: 0.0 });
        }
    }
    if garage {
        let gi = n_house;
        let g = rects[gi].clone();
        specs.push(OpSpec { at: p(g.x + g.w / 2.0, g.y + g.h), kind: "garage", w: 2.6, h: 2.2, sill: 0.0 });
        if rects.len() > gi + 1 {
            if let Some((s0, s1)) = shared(&rects[gi], &rects[gi + 1]) {
                specs.push(OpSpec { at: mul(add(s0, s1), 0.5), kind: "door", w: 0.8, h: 2.1, sill: 0.0 });
            }
        }
    }

    // puerta principal y ventanas
    let front_y = hd;
    let mut windowless: Vec<String> = Vec::new();
    for i in 0..rects.len() {
        let kind = rects[i].kind.clone();
        let mut ext = exterior(&rects, i);
        ext.sort_by(|a, b| dist(b.0, b.1).partial_cmp(&dist(a.0, a.1)).unwrap());
        let is_front = |s: &(P, P)| (s.0.y - front_y).abs() < 0.03 && (s.1.y - front_y).abs() < 0.03;
        if kind == "living" || kind == "living_kitchen" {
            // puerta principal: de preferencia al frente
            let di = ext.iter().position(|s| is_front(s) && dist(s.0, s.1) >= 1.4).or(if ext.is_empty() { None } else { Some(0) });
            for (k, s) in ext.iter().enumerate() {
                let l = dist(s.0, s.1);
                let u = norm(sub(s.1, s.0));
                let mut from = 0.0;
                if Some(k) == di {
                    specs.push(OpSpec { at: add(s.0, mul(u, 0.75_f64.min(l / 2.0))), kind: "door", w: 0.95, h: 2.1, sill: 0.0 });
                    from = 1.5;
                }
                let avail = l - from;
                if avail >= 1.8 {
                    let w = snap((avail - 0.8).min(2.4));
                    specs.push(OpSpec { at: add(s.0, mul(u, from + avail / 2.0)), kind: "window", w, h: 1.6, sill: 0.5 });
                }
            }
            continue;
        }
        let (w, h, sill) = match kind.as_str() {
            "bedroom" | "bedroom_master" => (1.5, 1.2, 0.9),
            "office" => (1.2, 1.2, 0.9),
            "kitchen" => (1.2, 1.0, 1.05),
            "bath" | "bath_ensuite" => (0.6, 0.5, 1.5),
            "laundry" => (0.6, 0.6, 1.3),
            _ => (0.0, 0.0, 0.0),
        };
        if w == 0.0 {
            continue;
        }
        match ext.first() {
            Some(s) if dist(s.0, s.1) >= w + 0.5 => {
                specs.push(OpSpec { at: mul(add(s.0, s.1), 0.5), kind: "window", w, h, sill });
            }
            _ => windowless.push(rects[i].name.clone()),
        }
    }

    let mut openings: Vec<Opening> = Vec::new();
    for s in &specs {
        if let Some(o) = place_opening(&walls, s, openings.len() + 1) {
            // evita vanos encimados en el mismo muro
            let clash = openings.iter().any(|x| x.wall == o.wall && (x.pos - o.pos).abs() < (x.w + o.w) / 2.0 + 0.1);
            if !clash {
                openings.push(o);
            }
        }
    }
    let labels: Vec<Label> = rects
        .iter()
        .enumerate()
        .map(|(i, r)| Label { id: format!("l{}", i + 1), x: r.x + r.w / 2.0, y: r.y + r.h / 2.0, name: r.name.clone(), kind: r.kind.clone() })
        .collect();

    // --- recomendaciones ---
    let mut notes: Vec<Note> = Vec::new();
    let note = |sev: &str, title: &str, text: String| Note { sev: sev.into(), title: title.into(), text };
    let area: f64 = rects.iter().map(|r| r.w * r.h).sum();
    notes.push(note(
        "info",
        "Programa",
        format!(
            "{:.0} m² construidos en una planta: {} recámara(s), {} baño(s){}{}{}. Distribución «{}».",
            area,
            req.bedrooms,
            req.bathrooms,
            if req.office { ", estudio" } else { "" },
            if req.laundry { ", lavandería" } else { "" },
            if garage { ", cochera" } else { "" },
            layout
        ),
    ));
    if req.garage && !garage {
        notes.push(note("warn", "Cochera", "El ancho no alcanza para una cochera lateral de 3.2 m sin comprometer la casa; se omitió.".into()));
    }
    for r in &rects {
        let a = r.w * r.h;
        let (min, what) = match r.kind.as_str() {
            "bedroom" => (9.0, "una recámara"),
            "bedroom_master" => (12.0, "la recámara principal"),
            "bath" | "bath_ensuite" => (3.0, "un baño completo"),
            "kitchen" => (6.0, "una cocina"),
            "living" => (16.0, "sala y comedor"),
            "living_kitchen" => (22.0, "sala, comedor y cocina"),
            _ => (0.0, ""),
        };
        if min > 0.0 && a < min - 0.05 {
            notes.push(note(
                "warn",
                &r.name,
                format!("Mide {:.1} m²; lo recomendable para {} es {:.0} m² o más. Considera ampliar el terreno útil o reducir el programa.", a, what, min),
            ));
        }
        let span = r.w.min(r.h);
        if span > 4.5 {
            notes.push(note(
                "tip",
                &format!("Claro en {}", r.name),
                format!("El claro libre es de {:.1} m. Arriba de 4.5 m conviene prever una trabe intermedia o losa aligerada; que lo calcule un ingeniero estructural.", span),
            ));
        }
    }
    let wet: Vec<usize> = (0..rects.len())
        .filter(|i| matches!(rects[*i].kind.as_str(), "bath" | "bath_ensuite" | "kitchen" | "laundry" | "living_kitchen"))
        .collect();
    let mut grouped = 0;
    for a in 0..wet.len() {
        for b in (a + 1)..wet.len() {
            if shared(&rects[wet[a]], &rects[wet[b]]).is_some() {
                grouped += 1;
            }
        }
    }
    if grouped > 0 {
        notes.push(note("good", "Instalaciones", "Hay zonas húmedas que comparten muro: aprovecha ese muro para bajantes y alimentación y ahorrar tubería.".into()));
    } else if wet.len() > 1 {
        notes.push(note("tip", "Instalaciones", "Baños y cocina quedan separados; agruparlos sobre un mismo muro húmedo abarata la instalación hidráulica y sanitaria.".into()));
    }
    let hall: f64 = rects.iter().filter(|r| r.kind == "hall").map(|r| r.w * r.h).sum();
    if hall > 0.0 {
        let pct = hall / area * 100.0;
        notes.push(note(
            if pct <= 12.0 { "good" } else { "tip" },
            "Circulación",
            format!("El pasillo ocupa {:.0}% de la casa{}. No tiene ventana propia: un domo o tragaluz le da luz natural.", pct, if pct <= 12.0 { ", una proporción eficiente" } else { "; arriba de 12% se considera mucho" }),
        ));
    }
    if !windowless.is_empty() {
        notes.push(note("warn", "Ventilación", format!("Sin muro exterior suficiente para ventana: {}. Prevé extracción mecánica o un ducto de ventilación.", windowless.join(", "))));
    }
    notes.push(note(
        "tip",
        "Orientación",
        "Procura que las recámaras reciban sol de mañana (oriente) y que la sala no tenga el sol de la tarde de frente; gira o espeja la propuesta según la orientación real de tu terreno.".into(),
    ));
    notes.push(note(
        "info",
        "Estructura",
        "Se proponen muros exteriores de 20 cm y divisorios de 12 cm, con muros alineados para que las cargas bajen directo a la cimentación. Es un anteproyecto: dimensiones, cimentación y refuerzo deben validarlos un arquitecto e ingeniero con el reglamento local.".into(),
    ));

    // ventanales de piso a techo en sala y recámaras
    let (plan, _) = crate::glaze::glaze(&Plan { walls, openings, items: vec![], labels, north: None });
    HouseRes {
        ok: true,
        error: String::new(),
        plan,
        rects,
        notes,
        layout: layout.into(),
        variants: total,
        area,
    }
}
