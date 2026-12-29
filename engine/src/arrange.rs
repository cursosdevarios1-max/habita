use crate::evaluate::{exempt, openings_info, window_facing, Op};
use crate::geom::*;
use crate::grid::*;
use crate::model::*;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArrangeReq {
    pub plan: Plan,
    pub room: Vec<P>,
    pub place: Vec<Item>,
    #[serde(default)]
    pub seed: u32,
    #[serde(default)]
    pub avoid_edges: Vec<usize>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArrangeRes {
    pub items: Vec<Item>,
    pub unplaced: Vec<String>,
    pub primary_edge: i32,
}

struct Edge {
    p0: P,
    u: P,
    n: P,
    len: f64,
    inset: f64,
    wins: Vec<(f64, f64)>,
}

struct Ctx<'a> {
    plan: &'a Plan,
    room: &'a [P],
    edges: Vec<Edge>,
    ops: Vec<Op>,
    door_zones: Vec<[P; 4]>,
    win_zones: Vec<([P; 4], f64)>,
    wall_quads: Vec<[P; 4]>,
    placed: Vec<Item>,
    zones: Vec<(usize, [P; 4])>,
    views: Vec<[P; 4]>,
    centroid: P,
    long_rot: f64,
    max_inset: f64,
    base: Grid,
    seeds: Vec<usize>,
    /// instalaciones que declaró el usuario
    outlets: Vec<P>,
    ceilings: Vec<P>,
    west: Vec<P>,
}

struct Cand {
    x: f64,
    y: f64,
    rot: f64,
    score: f64,
    edge: i32,
}

fn rank(group: &str) -> u32 {
    match group {
        "bed" | "car" => 0,
        "shower" | "tub" | "wardrobe" | "fridge" => 1,
        "sofa" | "counter" | "toilet" => 2,
        "table" | "island" | "stove" | "sink" | "basin" => 3,
        "desk" => 4,
        "tv" | "washer" | "dresser" => 5,
        "shelf" | "cardio" | "night" => 6,
        "rack" | "bench" | "armchair" => 7,
        "ochair" | "chair" | "coffee" => 8,
        "mat" => 9,
        "rug" => 10,
        "plant" | "lamp" => 11,
        _ => 12,
    }
}

fn zone_exempt(owner: &str, intruder: &str) -> bool {
    match owner {
        "desk" => intruder == "ochair" || intruder == "chair",
        "sofa" | "armchair" => intruder == "coffee",
        "bed" => intruder == "night",
        _ => false,
    }
}

fn with_pose(it: &Item, x: f64, y: f64, rot: f64) -> Item {
    let mut c = it.clone();
    c.x = x;
    c.y = y;
    c.rot = norm_deg(rot);
    c
}

impl<'a> Ctx<'a> {
    fn inside(&self, q: &[P; 4], margin_check: bool) -> bool {
        for c in q.iter() {
            if !point_in_poly(*c, self.room) {
                return false;
            }
            if margin_check {
                for e in &self.edges {
                    let (_, d) = project(*c, e.p0, add(e.p0, mul(e.u, e.len)));
                    if d < e.inset - 0.012 {
                        return false;
                    }
                }
            }
        }
        true
    }

    fn valid(&self, it: &Item, strict: bool) -> bool {
        let info = kind_info(&it.kind);
        let q = item_quad(it, 0.0);
        if !point_in_poly(p(it.x, it.y), self.room) || !self.inside(&q, true) {
            return false;
        }
        let qs = item_quad(it, -0.01);
        if self.wall_quads.iter().any(|w| convex_overlap(&qs, w)) {
            return false;
        }
        if info.flat {
            return true;
        }
        let qg = item_quad(it, 0.012);
        for pl in &self.placed {
            let pi = kind_info(&pl.kind);
            if pi.flat {
                continue;
            }
            if exempt(info.group, pi.group) {
                continue;
            }
            if convex_overlap(&qg, &item_quad(pl, 0.0)) {
                return false;
            }
        }
        if self.door_zones.iter().any(|z| convex_overlap(&qg, z)) {
            return false;
        }
        for (z, sill) in &self.win_zones {
            if matches!(info.group, "plant" | "lamp" | "ochair" | "chair" | "shower" | "tub" | "toilet" | "basin" | "sink" | "counter" | "washer") {
                continue;
            }
            let tall = it.h > *sill + 0.1 || info.group == "tv";
            if tall && convex_overlap(&qg, z) {
                if strict || matches!(info.group, "wardrobe" | "shelf" | "fridge") {
                    return false;
                }
            }
        }
        if strict {
            if info.front > 0.0 {
                let z = front_zone(it, info.front, 0.06);
                if !point_in_poly(z[2], self.room) || !point_in_poly(z[3], self.room) {
                    return false;
                }
                if self.wall_quads.iter().any(|w| convex_overlap(&z, w)) {
                    return false;
                }
                for pl in &self.placed {
                    let pi = kind_info(&pl.kind);
                    if pi.flat || zone_exempt(info.group, pi.group) {
                        continue;
                    }
                    if convex_overlap(&z, &item_quad(pl, -0.01)) {
                        return false;
                    }
                }
            }
            if !matches!(info.group, "coffee" | "tv" | "armchair" | "plant" | "lamp" | "sofa") {
                let qv = item_quad(it, if matches!(info.group, "table" | "island") { 0.45 } else { 0.0 });
                if self.views.iter().any(|z| convex_overlap(&qv, z)) {
                    return false;
                }
            }
            for (owner, z) in &self.zones {
                let og = kind_info(&self.placed[*owner].kind).group;
                if zone_exempt(og, info.group) {
                    continue;
                }
                if convex_overlap(&item_quad(it, -0.06), z) {
                    return false;
                }
            }
        }
        true
    }

    fn circ_ok(&self, cand: &Item) -> bool {
        if self.seeds.is_empty() {
            return true;
        }
        let mut g = Grid {
            x0: self.base.x0,
            y0: self.base.y0,
            cell: self.base.cell,
            nx: self.base.nx,
            ny: self.base.ny,
            solid: self.base.solid.clone(),
        };
        for it in self.placed.iter().chain(std::iter::once(cand)) {
            if blocks_passage(it) {
                g.add_item(it);
            }
        }
        let clear = g.clearance();
        let reach = g.flood(&clear, 0.24, &self.seeds);
        for it in self.placed.iter().chain(std::iter::once(cand)) {
            if !point_in_poly(p(it.x, it.y), self.room) {
                continue;
            }
            let aps = access_points(it);
            if aps.is_empty() {
                continue;
            }
            if !aps.iter().any(|a| g.near_marked(&reach, *a, 0.12)) {
                return false;
            }
        }
        true
    }

    fn win_overlap(&self, e: &Edge, s0: f64, s1: f64) -> f64 {
        e.wins.iter().map(|(a, b)| (s1.min(*b) - s0.max(*a)).max(0.0)).sum()
    }

    fn window_dist(&self, c: P) -> f64 {
        self.ops.iter().filter(|o| !o.passage).map(|o| dist(o.c, c)).fold(9.0, f64::min)
    }

    fn door_dist(&self, c: P) -> f64 {
        self.ops.iter().filter(|o| o.passage).map(|o| dist(o.c, c)).fold(9.0, f64::min)
    }

    fn in_door_line(&self, q: &[P; 4]) -> bool {
        for o in self.ops.iter().filter(|o| o.passage) {
            for sgn in [-1.0, 1.0] {
                let mut s = 0.3;
                while s < 3.4 {
                    if point_in_convex(add(o.c, mul(o.n, sgn * s)), q) {
                        return true;
                    }
                    s += 0.2;
                }
            }
        }
        false
    }

    fn nearest(&self, c: P, groups: &[&str]) -> Option<&Item> {
        let mut best: Option<(&Item, f64)> = None;
        for pl in &self.placed {
            if groups.contains(&kind_info(&pl.kind).group) {
                let d = dist(c, p(pl.x, pl.y));
                if best.map_or(true, |b| d < b.1) {
                    best = Some((pl, d));
                }
            }
        }
        best.map(|b| b.0)
    }

    /// Distancia libre mínima a otros muebles sólidos (centro a centro, aprox.)
    fn spread(&self, c: P) -> f64 {
        let mut m: f64 = 3.0;
        for pl in &self.placed {
            if kind_info(&pl.kind).flat {
                continue;
            }
            m = m.min((dist(c, p(pl.x, pl.y)) - (pl.w.min(pl.d)) / 2.0).max(0.0));
        }
        m
    }
}

fn tv_seat_score(tv_c: P, tv_v: P, seat_c: P, seat_v: P) -> f64 {
    let d = dist(tv_c, seat_c);
    let dir = norm(sub(tv_c, seat_c));
    let facing = dot(seat_v, dir);
    let tvf = dot(tv_v, mul(dir, -1.0));
    let lateral = cross(seat_v, sub(tv_c, seat_c)).abs();
    let mut sc = facing * 3.0 + tvf * 3.0 - lateral * 1.4;
    if (1.9..=3.8).contains(&d) {
        sc += 2.0;
    } else if d < 1.9 {
        sc -= (1.9 - d) * 3.0;
    } else {
        sc -= (d - 3.8) * 1.5;
    }
    sc
}

fn score(ctx: &Ctx, it: &Item, info: &KindInfo, edge: Option<(usize, f64, f64, bool)>) -> f64 {
    let c = p(it.x, it.y);
    let (_, v) = item_axes(it.rot);
    let g = info.group;
    let mut sc = 0.0;
    let wd = ctx.window_dist(c);
    let dd = ctx.door_dist(c);
    if let Some((ei, s, along, sideways)) = edge {
        let e = &ctx.edges[ei];
        let smin = along / 2.0 + ctx.max_inset + 0.005;
        let smax = e.len - smin;
        let corner = (s - smin).abs() < 0.06 || (s - smax).abs() < 0.06;
        let cb = if corner { 1.0 } else { 0.0 };
        let centered = 1.0 - ((s - e.len / 2.0).abs() / (e.len / 2.0)).min(1.0);
        let wov = if sideways { 0.0 } else { ctx.win_overlap(e, s - along / 2.0, s + along / 2.0) / along };
        match g {
            "bed" => {
                let double = it.w > 1.2;
                sc += centered * if double { 1.6 } else { 0.3 };
                if !double {
                    sc += cb * 1.5;
                }
                sc -= wov * 2.5;
                sc += e.len * 0.25;
                if sideways {
                    sc -= if double { 4.0 } else { 0.6 };
                }
                sc += dd.min(3.0) * 0.6;
                if ctx.in_door_line(&item_quad(it, 0.0)) {
                    sc -= 2.0;
                }
            }
            "wardrobe" => {
                sc += cb * 3.0 + (3.0 - dd.min(3.0)) * 0.25;
                if wd < 1.2 {
                    sc -= 1.0;
                }
            }
            "dresser" => sc += centered * 0.5,
            "sofa" => sc += centered * 1.5 + e.len * 0.25 - wov * 0.5,
            "tv" => sc += centered * 1.0 - wov * 3.0,
            "shelf" => sc += cb * 2.0,
            "desk" => {
                if it.kind == "gaming_desk" {
                    sc += cb * 1.5 - wov * 1.5 + dd.min(3.0) * 0.3;
                } else {
                    sc += wov * 2.0 + cb * 1.0 + (2.5 - wd.min(2.5)) * 0.8 + dd.min(3.0) * 0.2;
                }
            }
            "cardio" | "rack" | "bench" => sc += cb * 1.0 + (2.5 - wd.min(2.5)) * 0.5,
            "fridge" => sc += cb * 2.5,
            "sink" => sc += wov * 1.5,
            "toilet" => {
                sc += dd.min(3.0) * 0.5 + cb * 0.5;
                if ctx.in_door_line(&item_quad(it, 0.0)) {
                    sc -= 2.0;
                }
            }
            "basin" => sc += (3.0 - dd.min(3.0)) * 0.5,
            "shower" | "tub" => sc += cb * 3.0 + dd.min(4.0) * 0.6,
            "washer" => sc += cb * 2.0,
            "plant" => sc += cb * 2.0 + (2.5 - wd.min(2.5)) * 0.6,
            "lamp" => sc += cb * 1.5,
            "armchair" => sc += (2.5 - wd.min(2.5)) * 0.4,
            _ => {}
        }
    }
    // corriente, focos y sol de la tarde
    let near = |pts: &[P]| pts.iter().map(|q| dist(*q, c)).fold(f64::MAX, f64::min);
    if !ctx.outlets.is_empty() && matches!(g, "tv" | "desk" | "fridge" | "washer" | "lamp") {
        let od = (near(&ctx.outlets) - it.w.max(it.d) / 2.0).max(0.0);
        sc += (2.0 - od.min(2.0)) * if g == "lamp" { 0.5 } else { 1.1 };
    }
    if !ctx.ceilings.is_empty() {
        let ld = near(&ctx.ceilings);
        match g {
            "desk" | "armchair" => sc -= (ld.min(4.5) - 2.2).max(0.0) * 0.6,
            // la lámpara de pie rinde más donde no llega el foco
            "lamp" => sc += ld.min(3.0) * 0.4,
            _ => {}
        }
    }
    if !ctx.west.is_empty() {
        let wdist = near(&ctx.west);
        if g == "desk" && wdist < 2.0 {
            sc -= 1.8;
        } else if g == "bed" && wdist < 2.2 {
            sc -= 1.0;
        }
    }
    match g {
        "tv" => {
            if let Some(seat) = ctx.nearest(c, &["sofa"]).or_else(|| ctx.nearest(c, &["bed", "armchair"])) {
                let (_, sv) = item_axes(seat.rot);
                sc += tv_seat_score(c, v, p(seat.x, seat.y), sv);
            }
        }
        "sofa" | "armchair" => {
            if let Some(tv) = ctx.nearest(c, &["tv"]) {
                let (_, tv_v) = item_axes(tv.rot);
                sc += tv_seat_score(p(tv.x, tv.y), tv_v, c, v) * if g == "sofa" { 1.0 } else { 0.4 };
            }
            if g == "armchair" {
                if let Some(s) = ctx.nearest(c, &["sofa", "coffee"]) {
                    sc -= (dist(c, p(s.x, s.y)) - 1.8).abs() * 0.6;
                }
            }
        }
        "counter" | "stove" | "sink" | "fridge" => {
            if let Some(k) = ctx.nearest(c, &["counter", "stove", "sink", "fridge"]) {
                let gap = (dist(c, p(k.x, k.y)) - (it.w + k.w) / 2.0).max(0.0);
                sc -= gap.min(3.0) * 1.4;
                if (norm_deg(k.rot - it.rot)).abs() < 1.0 {
                    sc += 0.8;
                }
            }
        }
        "cardio" | "rack" | "bench" | "mat" => {
            if let Some(k) = ctx.nearest(c, &["cardio", "rack", "bench", "mat"]) {
                sc -= dist(c, p(k.x, k.y)).min(4.0) * 0.4;
            }
        }
        "lamp" => {
            if let Some(k) = ctx.nearest(c, &["sofa", "armchair", "bed"]) {
                sc -= dist(c, p(k.x, k.y)).min(4.0) * 0.7;
            }
        }
        _ => {}
    }
    sc
}

fn wall_cands(ctx: &Ctx, it: &Item, info: &KindInfo, out: &mut Vec<Cand>) {
    let allow_side = info.group == "bed";
    let mut orients: Vec<(f64, f64, f64, bool)> = vec![(0.0, it.w, it.d, false)];
    if allow_side {
        orients.push((90.0, it.d, it.w, true));
        orients.push((-90.0, it.d, it.w, true));
    }
    for (ei, e) in ctx.edges.iter().enumerate() {
        let r0 = (-e.n.x).atan2(e.n.y).to_degrees();
        for &(dr, along, depth, sideways) in &orients {
            let smin = along / 2.0 + ctx.max_inset + 0.005;
            let smax = e.len - smin;
            if smax < smin - 1e-6 {
                continue;
            }
            let mut ss: Vec<f64> = vec![smin, smax, (smin + smax) / 2.0];
            let mut s = smin + 0.1;
            while s < smax {
                ss.push(s);
                s += 0.1;
            }
            for s in ss {
                let c = add(add(e.p0, mul(e.u, s)), mul(e.n, e.inset + depth / 2.0 + 0.004));
                let cand_it = with_pose(it, c.x, c.y, r0 + dr);
                let sc = score(ctx, &cand_it, info, Some((ei, s, along, sideways)));
                out.push(Cand { x: c.x, y: c.y, rot: cand_it.rot, score: sc, edge: ei as i32 });
            }
        }
    }
}

fn free_cands(ctx: &Ctx, it: &Item, info: &KindInfo, clearance: f64, out: &mut Vec<Cand>) {
    let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    for q in ctx.room {
        x0 = x0.min(q.x);
        y0 = y0.min(q.y);
        x1 = x1.max(q.x);
        y1 = y1.max(q.y);
    }
    let step = 0.2;
    for (ri, rot) in [ctx.long_rot, ctx.long_rot + 90.0].iter().enumerate() {
        let mut y = y0 + step;
        while y < y1 {
            let mut x = x0 + step;
            while x < x1 {
                let cand_it = with_pose(it, x, y, *rot);
                let big = item_quad(&cand_it, clearance);
                let mut ok = ctx.inside(&big, false);
                if ok {
                    for pl in &ctx.placed {
                        if kind_info(&pl.kind).flat {
                            continue;
                        }
                        if convex_overlap(&big, &item_quad(pl, 0.0)) {
                            ok = false;
                            break;
                        }
                    }
                }
                if ok {
                    let c = p(x, y);
                    let mut sc = dist_to_poly_edges(c, ctx.room) * 1.0 + ctx.spread(c) * 0.5;
                    if ri == 0 {
                        sc += 0.5;
                    }
                    sc += score(ctx, &cand_it, info, None);
                    match info.group {
                        "table" => {
                            if let Some(k) = ctx.nearest(c, &["counter", "stove", "island"]) {
                                sc -= dist(c, p(k.x, k.y)).min(6.0) * 0.35;
                            }
                            if let Some(k) = ctx.nearest(c, &["sofa"]) {
                                sc += (dist(c, p(k.x, k.y)) - 1.0).clamp(0.0, 3.5) * 0.9;
                            }
                        }
                        "mat" => sc += (2.5 - ctx.window_dist(c).min(2.5)) * 0.3,
                        _ => {}
                    }
                    out.push(Cand { x, y, rot: norm_deg(*rot), score: sc, edge: -1 });
                }
                x += step;
            }
            y += step;
        }
    }
}

fn companion_cands(ctx: &Ctx, it: &Item, info: &KindInfo, out: &mut Vec<Cand>) {
    let bonus = 20.0;
    for pl in &ctx.placed {
        let pg = kind_info(&pl.kind).group;
        let (u, v) = item_axes(pl.rot);
        let c = p(pl.x, pl.y);
        match (info.group, pg) {
            ("night", "bed") => {
                for sgn in [-1.0, 1.0] {
                    let q = add(
                        add(c, mul(u, sgn * (pl.w / 2.0 + it.w / 2.0 + 0.03))),
                        mul(v, -(pl.d / 2.0 - it.d / 2.0)),
                    );
                    out.push(Cand { x: q.x, y: q.y, rot: pl.rot, score: bonus, edge: -1 });
                }
            }
            ("ochair", "desk") => {
                let q = add(c, mul(v, pl.d / 2.0 + it.d / 2.0 - 0.18));
                out.push(Cand { x: q.x, y: q.y, rot: pl.rot + 180.0, score: bonus, edge: -1 });
            }
            ("chair", "table") => {
                let per = ((pl.w + 0.05) / 0.6).floor().max(1.0) as i32;
                let mut k = 0.0;
                for i in 0..per {
                    let off = (i as f64 + 0.5) / per as f64 * pl.w - pl.w / 2.0;
                    for sgn in [1.0, -1.0] {
                        let q = add(add(c, mul(u, off)), mul(v, sgn * (pl.d / 2.0 + it.d / 2.0 - 0.14)));
                        let rot = if sgn > 0.0 { pl.rot + 180.0 } else { pl.rot };
                        out.push(Cand { x: q.x, y: q.y, rot, score: bonus - k, edge: -1 });
                        k += 0.01;
                    }
                }
                if pl.w >= 1.5 {
                    for sgn in [1.0, -1.0] {
                        let q = add(c, mul(u, sgn * (pl.w / 2.0 + it.d / 2.0 - 0.14)));
                        let rot = if sgn > 0.0 { pl.rot + 90.0 } else { pl.rot - 90.0 };
                        out.push(Cand { x: q.x, y: q.y, rot, score: bonus - 1.0, edge: -1 });
                    }
                }
            }
            ("chair", "desk") => {
                let q = add(c, mul(v, pl.d / 2.0 + it.d / 2.0 - 0.15));
                out.push(Cand { x: q.x, y: q.y, rot: pl.rot + 180.0, score: bonus - 3.0, edge: -1 });
            }
            ("coffee", "sofa") => {
                let q = add(c, mul(v, pl.d / 2.0 + 0.42 + it.d / 2.0));
                out.push(Cand { x: q.x, y: q.y, rot: pl.rot, score: bonus, edge: -1 });
            }
            ("rug", "sofa") => {
                let q = add(c, mul(v, pl.d / 2.0 + it.d / 2.0 - 0.25));
                out.push(Cand { x: q.x, y: q.y, rot: pl.rot, score: bonus, edge: -1 });
            }
            ("rug", "bed") => {
                let q = add(c, mul(v, pl.d * 0.22));
                out.push(Cand { x: q.x, y: q.y, rot: pl.rot, score: bonus - 2.0, edge: -1 });
            }
            ("rug", "table") => {
                out.push(Cand { x: c.x, y: c.y, rot: pl.rot, score: bonus - 4.0, edge: -1 });
            }
            _ => {}
        }
    }
}

/// Una pasada voraz. `pick` elige la k-ésima posición distinta para el mueble principal.
fn run(req: &ArrangeReq, pick: usize) -> (ArrangeRes, usize, bool) {
    let room = &req.room;
    let plan = &req.plan;
    let n = room.len();
    let mut res = ArrangeRes { items: vec![], unplaced: vec![], primary_edge: -1 };
    if n < 3 {
        res.unplaced = req.place.iter().map(|i| i.id.clone()).collect();
        return (res, 0, false);
    }
    // bordes del cuarto
    let mut edges: Vec<Edge> = Vec::new();
    let mut long_rot = 0.0;
    let mut long_len = 0.0;
    for i in 0..n {
        let p0 = room[i];
        let p1 = room[(i + 1) % n];
        let l = dist(p0, p1);
        if l < 0.05 {
            continue;
        }
        let u = norm(sub(p1, p0));
        let mut nn = perp(u);
        let mid = mul(add(p0, p1), 0.5);
        if !point_in_poly(add(mid, mul(nn, 0.06)), room) {
            nn = mul(nn, -1.0);
        }
        let mut t = 0.12;
        let mut bd = 0.08;
        for w in &plan.walls {
            let (_, d) = project(mid, w.a, w.b);
            if d < bd {
                bd = d;
                t = w.t;
            }
        }
        if l > long_len {
            long_len = l;
            long_rot = u.y.atan2(u.x).to_degrees();
        }
        edges.push(Edge { p0, u, n: nn, len: l, inset: t / 2.0 + 0.01, wins: vec![] });
    }
    let all_ops = openings_info(plan);
    let ops: Vec<Op> = all_ops.into_iter().filter(|o| dist_to_poly_edges(o.c, room) < 0.3).collect();
    for e in edges.iter_mut() {
        let p1 = add(e.p0, mul(e.u, e.len));
        for o in ops.iter().filter(|o| !o.passage) {
            let (_, d) = project(o.c, e.p0, p1);
            if d < 0.3 {
                let s = dot(sub(o.c, e.p0), e.u);
                e.wins.push((s - o.w / 2.0, s + o.w / 2.0));
            }
        }
    }
    let door_zones: Vec<[P; 4]> = ops
        .iter()
        .filter(|o| o.passage)
        .map(|o| quad(o.c, o.u, o.n, o.w / 2.0 + 0.05, o.t / 2.0 + 0.85))
        .collect();
    let win_zones: Vec<([P; 4], f64)> = ops
        .iter()
        .filter(|o| !o.passage)
        .map(|o| (quad(o.c, o.u, o.n, (o.w / 2.0 - 0.05).max(0.1), o.t / 2.0 + 0.3), o.sill))
        .collect();
    let mut wall_quads = Vec::new();
    for w in &plan.walls {
        let l = dist(w.a, w.b);
        if l > 0.02 {
            wall_quads.push(wall_quad(w, 0.0, l, 0.0));
        }
    }
    // rejilla base del cuarto
    let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    for q in room.iter() {
        x0 = x0.min(q.x);
        y0 = y0.min(q.y);
        x1 = x1.max(q.x);
        y1 = y1.max(q.y);
    }
    let mut base = Grid::new(x0 - 0.7, y0 - 0.7, x1 + 0.7, y1 + 0.7, 0.1);
    base.add_walls(plan);
    // lo que ya existe en el plano
    let mut placed: Vec<Item> = Vec::new();
    for it in &plan.items {
        if it.x > x0 - 2.0 && it.x < x1 + 2.0 && it.y > y0 - 2.0 && it.y < y1 + 2.0 {
            placed.push(it.clone());
        }
    }
    let fixed = placed.len();
    let mut seeds: Vec<usize> = Vec::new();
    for o in ops.iter().filter(|o| o.passage) {
        for q in [o.c, add(o.c, mul(o.n, o.t / 2.0 + 0.35)), add(o.c, mul(o.n, -(o.t / 2.0 + 0.35)))] {
            if let Some(i) = base.idx(q) {
                seeds.push(i);
            }
        }
    }
    let max_inset = edges.iter().map(|e| e.inset).fold(0.07, f64::max);
    let mut ctx = Ctx {
        plan,
        room,
        edges,
        ops,
        door_zones,
        win_zones,
        wall_quads,
        placed,
        zones: vec![],
        views: vec![],
        centroid: centroid(room),
        long_rot,
        max_inset,
        base,
        seeds,
        outlets: plan.items.iter().filter(|i| i.kind == "outlet").map(|i| p(i.x, i.y)).filter(|q| point_in_poly(*q, room) || dist_to_poly_edges(*q, room) < 0.35).collect(),
        ceilings: plan.items.iter().filter(|i| i.kind == "ceiling_light").map(|i| p(i.x, i.y)).filter(|q| point_in_poly(*q, room)).collect(),
        west: window_facing(plan, &|q| point_in_poly(q, room)).into_iter().filter(|f| f.1 == 'W' && dist_to_poly_edges(f.0, room) < 0.3).map(|f| f.0).collect(),
    };
    let _ = (&ctx.plan, &ctx.centroid);
    for i in 0..fixed {
        let info = kind_info(&ctx.placed[i].kind);
        if !point_in_poly(p(ctx.placed[i].x, ctx.placed[i].y), room) {
            continue;
        }
        if info.group == "sofa" {
            ctx.views.push(front_zone(&ctx.placed[i], 2.3, -0.1));
        }
        if info.front > 0.0 {
            let z = front_zone(&ctx.placed[i], info.front, 0.06);
            ctx.zones.push((i, z));
        }
    }

    let mut order: Vec<&Item> = req.place.iter().collect();
    order.sort_by(|a, b| {
        let (ra, rb) = (rank(kind_info(&a.kind).group), rank(kind_info(&b.kind).group));
        ra.cmp(&rb).then((b.w * b.d).partial_cmp(&(a.w * a.d)).unwrap())
    });
    let mut primary_done = false;
    let mut relaxed = 0usize;
    let mut had_pick = true;

    for it in order {
        let info = kind_info(&it.kind);
        let g = info.group;
        let mut cands: Vec<Cand> = Vec::new();
        companion_cands(&ctx, it, &info, &mut cands);
        match g {
            "table" | "island" => free_cands(&ctx, it, &info, 0.6, &mut cands),
            "mat" | "coffee" | "bench" => free_cands(&ctx, it, &info, 0.2, &mut cands),
            "rug" => free_cands(&ctx, it, &info, 0.0, &mut cands),
            "car" => free_cands(&ctx, it, &info, 0.3, &mut cands),
            _ => {}
        }
        if !matches!(g, "table" | "island" | "mat" | "rug" | "coffee" | "car") {
            wall_cands(&ctx, it, &info, &mut cands);
        }
        let is_primary = !primary_done;
        cands.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap());
        let mut chosen: Option<(Item, i32)> = None;
        let mut tried = 0;
        let mut distinct: Vec<(f64, f64, f64)> = Vec::new();
        for c in &cands {
            let ci = with_pose(it, c.x, c.y, c.rot);
            if !ctx.valid(&ci, true) {
                continue;
            }
            tried += 1;
            if info.flat || ctx.circ_ok(&ci) {
                if is_primary {
                    // junta posiciones claramente distintas
                    let far = distinct.iter().all(|d| {
                        dist(p(d.0, d.1), p(c.x, c.y)) > 0.9 || (norm_deg(d.2 - c.rot) - 0.0).abs() > 40.0
                    });
                    if !far {
                        continue;
                    }
                    distinct.push((c.x, c.y, c.rot));
                    chosen = Some((ci, c.edge));
                    if distinct.len() > pick {
                        break;
                    }
                } else {
                    chosen = Some((ci, c.edge));
                    break;
                }
            }
            if tried >= if is_primary { 400 } else { 40 } {
                break;
            }
        }
        if is_primary && distinct.len() <= pick {
            had_pick = false;
        }
        if chosen.is_none() {
            for c in &cands {
                let ci = with_pose(it, c.x, c.y, c.rot);
                if ctx.valid(&ci, false) {
                    chosen = Some((ci, c.edge));
                    relaxed += 1;
                    break;
                }
            }
        }
        match chosen {
            Some((ci, e)) => {
                if is_primary {
                    primary_done = true;
                    res.primary_edge = e;
                }
                let idx = ctx.placed.len();
                let zone_depth = if g == "bed" { 0.5 } else { info.front };
                if zone_depth > 0.0 {
                    ctx.zones.push((idx, front_zone(&ci, zone_depth, 0.06)));
                }
                if g == "sofa" {
                    ctx.views.push(front_zone(&ci, 2.3, -0.1));
                }
                ctx.placed.push(ci.clone());
                res.items.push(ci);
            }
            None => res.unplaced.push(it.id.clone()),
        }
    }
    (res, relaxed, had_pick)
}

/// Prueba varias posiciones del mueble principal, completa cada una y las ordena
/// con el evaluador. `seed` elige la n-ésima mejor propuesta.
pub fn arrange(req: &ArrangeReq) -> ArrangeRes {
    let mut results: Vec<(f64, ArrangeRes)> = Vec::new();
    for k in 0..8 {
        let (r, relaxed, had) = run(req, k);
        if !had && k > 0 {
            break;
        }
        let mut plan = req.plan.clone();
        plan.items.extend(r.items.iter().cloned());
        let rep = crate::evaluate::evaluate(&plan, &[]);
        let q = rep.score - 15.0 * r.unplaced.len() as f64 - 3.0 * relaxed as f64;
        results.push((q, r));
    }
    results.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap());
    if results.is_empty() {
        return ArrangeRes { items: vec![], unplaced: req.place.iter().map(|i| i.id.clone()).collect(), primary_edge: -1 };
    }
    let i = (req.seed as usize).min(results.len() - 1);
    results.swap_remove(i).1
}
