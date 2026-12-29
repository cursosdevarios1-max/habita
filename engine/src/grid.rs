use crate::geom::*;
use crate::model::{is_passage, kind_info, Item, Plan, Wall, P};

pub struct Grid {
    pub x0: f64,
    pub y0: f64,
    pub cell: f64,
    pub nx: usize,
    pub ny: usize,
    /// 1 = obstáculo
    pub solid: Vec<u8>,
}

impl Grid {
    pub fn new(x0: f64, y0: f64, x1: f64, y1: f64, cell: f64) -> Grid {
        let nx = (((x1 - x0) / cell).ceil() as usize).max(1);
        let ny = (((y1 - y0) / cell).ceil() as usize).max(1);
        Grid { x0, y0, cell, nx, ny, solid: vec![0; nx * ny] }
    }

    pub fn for_plan(plan: &Plan, margin: f64, cell: f64) -> Grid {
        let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        let mut any = false;
        for w in &plan.walls {
            for q in [w.a, w.b] {
                x0 = x0.min(q.x);
                y0 = y0.min(q.y);
                x1 = x1.max(q.x);
                y1 = y1.max(q.y);
                any = true;
            }
        }
        for it in &plan.items {
            let r = (it.w.max(it.d)) / 2.0;
            x0 = x0.min(it.x - r);
            y0 = y0.min(it.y - r);
            x1 = x1.max(it.x + r);
            y1 = y1.max(it.y + r);
            any = true;
        }
        if !any {
            return Grid::new(0.0, 0.0, 1.0, 1.0, cell);
        }
        let mut c = cell;
        let (w, h) = (x1 - x0 + 2.0 * margin, y1 - y0 + 2.0 * margin);
        while (w / c) * (h / c) > 400_000.0 {
            c *= 1.5;
        }
        Grid::new(x0 - margin, y0 - margin, x1 + margin, y1 + margin, c)
    }

    pub fn idx(&self, q: P) -> Option<usize> {
        let ix = ((q.x - self.x0) / self.cell).floor();
        let iy = ((q.y - self.y0) / self.cell).floor();
        if ix < 0.0 || iy < 0.0 || ix >= self.nx as f64 || iy >= self.ny as f64 {
            None
        } else {
            Some(iy as usize * self.nx + ix as usize)
        }
    }

    pub fn center(&self, i: usize) -> P {
        let ix = i % self.nx;
        let iy = i / self.nx;
        p(self.x0 + (ix as f64 + 0.5) * self.cell, self.y0 + (iy as f64 + 0.5) * self.cell)
    }

    pub fn fill_convex(&mut self, poly: &[P]) {
        fill_convex_into(self.x0, self.y0, self.cell, self.nx, self.ny, &mut self.solid, poly);
    }

    pub fn add_walls(&mut self, plan: &Plan) {
        for w in &plan.walls {
            for (s0, s1) in wall_solids(plan, w, false, 0.12) {
                let q = wall_quad(w, s0, s1, 0.0);
                self.fill_convex(&q);
            }
        }
    }

    pub fn add_item(&mut self, it: &Item) {
        let q = item_quad(it, 0.0);
        self.fill_convex(&q);
    }

    /// Distancia aproximada (m) de cada celda al obstáculo más cercano.
    pub fn clearance(&self) -> Vec<f32> {
        let (nx, ny) = (self.nx, self.ny);
        let big = 1e6f32;
        let mut d = vec![big; nx * ny];
        for i in 0..nx * ny {
            if self.solid[i] != 0 {
                d[i] = 0.0;
            }
        }
        let a = 1.0f32;
        let b = 1.4142f32;
        for y in 0..ny {
            for x in 0..nx {
                let i = y * nx + x;
                let mut v = d[i];
                if x > 0 {
                    v = v.min(d[i - 1] + a);
                }
                if y > 0 {
                    v = v.min(d[i - nx] + a);
                    if x > 0 {
                        v = v.min(d[i - nx - 1] + b);
                    }
                    if x + 1 < nx {
                        v = v.min(d[i - nx + 1] + b);
                    }
                }
                d[i] = v;
            }
        }
        for y in (0..ny).rev() {
            for x in (0..nx).rev() {
                let i = y * nx + x;
                let mut v = d[i];
                if x + 1 < nx {
                    v = v.min(d[i + 1] + a);
                }
                if y + 1 < ny {
                    v = v.min(d[i + nx] + a);
                    if x + 1 < nx {
                        v = v.min(d[i + nx + 1] + b);
                    }
                    if x > 0 {
                        v = v.min(d[i + nx - 1] + b);
                    }
                }
                d[i] = v;
            }
        }
        let c = self.cell as f32;
        for v in d.iter_mut() {
            // la celda libre contigua a un obstáculo tiene medio paso de holgura
            *v = (*v - 0.5).max(0.0) * c;
        }
        d
    }

    /// Relleno por inundación sobre celdas con holgura >= thr.
    pub fn flood(&self, clear: &[f32], thr: f32, seeds: &[usize]) -> Vec<u8> {
        let (nx, ny) = (self.nx, self.ny);
        let mut m = vec![0u8; nx * ny];
        let mut stack: Vec<usize> = Vec::new();
        for s in seeds {
            if clear[*s] >= thr && m[*s] == 0 {
                m[*s] = 1;
                stack.push(*s);
            }
        }
        while let Some(i) = stack.pop() {
            let x = i % nx;
            let y = i / nx;
            let push = |j: usize, m: &mut Vec<u8>, st: &mut Vec<usize>| {
                if m[j] == 0 && clear[j] >= thr {
                    m[j] = 1;
                    st.push(j);
                }
            };
            if x > 0 {
                push(i - 1, &mut m, &mut stack);
            }
            if x + 1 < nx {
                push(i + 1, &mut m, &mut stack);
            }
            if y > 0 {
                push(i - nx, &mut m, &mut stack);
            }
            if y + 1 < ny {
                push(i + nx, &mut m, &mut stack);
            }
        }
        m
    }

    /// Busca la celda marcada más cercana a q dentro de un radio.
    pub fn near_marked(&self, mask: &[u8], q: P, radius: f64) -> bool {
        let r = (radius / self.cell).ceil() as i64;
        let ix = ((q.x - self.x0) / self.cell).floor() as i64;
        let iy = ((q.y - self.y0) / self.cell).floor() as i64;
        for dy in -r..=r {
            for dx in -r..=r {
                let (x, y) = (ix + dx, iy + dy);
                if x < 0 || y < 0 || x >= self.nx as i64 || y >= self.ny as i64 {
                    continue;
                }
                if mask[y as usize * self.nx + x as usize] != 0 {
                    return true;
                }
            }
        }
        false
    }
}

pub fn fill_convex_into(x0: f64, y0: f64, cell: f64, nx: usize, ny: usize, data: &mut [u8], poly: &[P]) {
    let (mut bx0, mut by0, mut bx1, mut by1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    for q in poly {
        bx0 = bx0.min(q.x);
        by0 = by0.min(q.y);
        bx1 = bx1.max(q.x);
        by1 = by1.max(q.y);
    }
    let ix0 = (((bx0 - x0) / cell).floor().max(0.0)) as usize;
    let iy0 = (((by0 - y0) / cell).floor().max(0.0)) as usize;
    let ix1 = ((((bx1 - x0) / cell).ceil()).max(0.0) as usize).min(nx);
    let iy1 = ((((by1 - y0) / cell).ceil()).max(0.0) as usize).min(ny);
    for iy in iy0..iy1 {
        for ix in ix0..ix1 {
            let c = p(x0 + (ix as f64 + 0.5) * cell, y0 + (iy as f64 + 0.5) * cell);
            if point_in_convex(c, poly) {
                data[iy * nx + ix] = 1;
            }
        }
    }
}

/// Tramos macizos de un muro (metros desde a). Los pasos (puertas, vanos) se
/// descuentan siempre; las ventanas solo si `open_windows`.
pub fn wall_solids(plan: &Plan, w: &Wall, open_windows: bool, widen: f64) -> Vec<(f64, f64)> {
    let l = dist(w.a, w.b);
    let mut gaps: Vec<(f64, f64)> = Vec::new();
    for o in &plan.openings {
        if o.wall != w.id {
            continue;
        }
        if is_passage(&o.kind) {
            gaps.push(((o.pos - o.w / 2.0 - widen).max(0.0), (o.pos + o.w / 2.0 + widen).min(l)));
        } else if open_windows {
            gaps.push(((o.pos - o.w / 2.0).max(0.0), (o.pos + o.w / 2.0).min(l)));
        }
    }
    gaps.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
    let mut out = Vec::new();
    let mut cur = 0.0;
    for (g0, g1) in gaps {
        if g0 > cur + 1e-6 {
            out.push((cur, g0));
        }
        cur = cur.max(g1);
    }
    if l > cur + 1e-6 {
        out.push((cur, l));
    }
    out
}

/// ¿Estorba el paso? (las sillas se mueven; los tapetes se pisan)
pub fn blocks_passage(it: &Item) -> bool {
    let k = kind_info(&it.kind);
    !(k.flat || k.group == "chair" || k.group == "ochair")
}

/// Puntos desde los que se usa el mueble.
pub fn access_points(it: &Item) -> Vec<P> {
    let k = kind_info(&it.kind);
    let (u, v) = item_axes(it.rot);
    let c = p(it.x, it.y);
    let off = 0.38;
    match k.group {
        "bed" => vec![
            add(c, mul(u, it.w / 2.0 + off)),
            add(c, mul(u, -(it.w / 2.0 + off))),
            add(c, mul(v, it.d / 2.0 + off)),
        ],
        "table" | "coffee" | "island" | "bench" | "tub" | "car" => vec![
            add(c, mul(u, it.w / 2.0 + off)),
            add(c, mul(u, -(it.w / 2.0 + off))),
            add(c, mul(v, it.d / 2.0 + off)),
            add(c, mul(v, -(it.d / 2.0 + off))),
        ],
        // a un sofá con mesa de centro se entra por los extremos
        "sofa" => vec![
            add(c, mul(v, it.d / 2.0 + off)),
            add(add(c, mul(v, it.d / 2.0 + off)), mul(u, it.w / 2.0 - 0.25)),
            add(add(c, mul(v, it.d / 2.0 + off)), mul(u, -(it.w / 2.0 - 0.25))),
        ],
        "night" | "plant" | "lamp" | "chair" | "ochair" | "rug" | "mat" | "other" => vec![],
        _ => vec![add(c, mul(v, it.d / 2.0 + off))],
    }
}

/// Centros de los pasos (puertas y vanos) desplazados a ambos lados del muro.
pub fn door_seeds(plan: &Plan) -> Vec<P> {
    let mut out = Vec::new();
    for o in &plan.openings {
        if !is_passage(&o.kind) {
            continue;
        }
        if let Some(w) = plan.walls.iter().find(|w| w.id == o.wall) {
            let (u, n, _) = wall_dir(w);
            let c = add(w.a, mul(u, o.pos));
            out.push(c);
            out.push(add(c, mul(n, w.t / 2.0 + 0.35)));
            out.push(add(c, mul(n, -(w.t / 2.0 + 0.35))));
        }
    }
    out
}
