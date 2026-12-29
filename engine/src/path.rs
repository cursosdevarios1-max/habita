use crate::geom::*;
use crate::grid::*;
use crate::model::*;
use crate::rooms::detect_rooms;
use serde::Serialize;
use std::cmp::Ordering;
use std::collections::BinaryHeap;

#[derive(Serialize)]
pub struct Stop {
    pub room: String,
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub idx: usize,
}

#[derive(Serialize)]
pub struct Tour {
    pub points: Vec<P>,
    pub stops: Vec<Stop>,
}

/// ¿la recta a–b conserva al menos `min` metros libres a cada lado?
fn line_free(g: &Grid, clear: &[f32], min: f32, a: P, b: P) -> bool {
    let l = dist(a, b);
    let steps = (l / (g.cell * 0.5)).ceil().max(1.0) as usize;
    for i in 0..=steps {
        let q = add(a, mul(sub(b, a), i as f64 / steps as f64));
        match g.idx(q) {
            Some(k) if clear[k] >= min => {}
            _ => return false,
        }
    }
    true
}

#[derive(PartialEq)]
struct Node(f32, usize);
impl Eq for Node {}
impl PartialOrd for Node {
    fn partial_cmp(&self, o: &Node) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for Node {
    fn cmp(&self, o: &Node) -> Ordering {
        // al revés: el montículo entrega primero lo más cercano
        o.0.partial_cmp(&self.0).unwrap_or(Ordering::Equal).then(o.1.cmp(&self.1))
    }
}

/// holgura cómoda para caminar; más cerca de un muro o mueble, cada paso «cuesta» más
const COMFORT: f32 = 0.6;

/// Recorrido que visita todos los cuartos alcanzables, pasando por las puertas.
pub fn tour(plan: &Plan) -> Tour {
    let rooms = detect_rooms(plan);
    let mut out = Tour { points: vec![], stops: vec![] };
    if rooms.is_empty() {
        return out;
    }
    let mut g = Grid::for_plan(plan, 0.8, 0.12);
    g.add_walls(plan);
    for it in &plan.items {
        if blocks_passage(it) {
            g.add_item(it);
        }
    }
    let clear = g.clearance();
    let thr = 0.2f32;
    let walk: Vec<u8> = clear.iter().map(|c| if *c >= thr { 1 } else { 0 }).collect();
    // objetivo por cuarto: la celda más despejada
    let mut target: Vec<Option<usize>> = vec![None; rooms.len()];
    let mut best = vec![0f32; rooms.len()];
    for i in 0..g.nx * g.ny {
        if walk[i] == 0 {
            continue;
        }
        let c = g.center(i);
        for (ri, r) in rooms.iter().enumerate() {
            if c.x < r.cx - 30.0 {
                continue;
            }
            if point_in_poly(c, &r.poly) {
                // prefiere despejado y cercano al centro
                let s = clear[i].min(1.2) - (dist(c, p(r.cx, r.cy)) as f32) * 0.15;
                if target[ri].is_none() || s > best[ri] {
                    best[ri] = s;
                    target[ri] = Some(i);
                }
                break;
            }
        }
    }
    // arranque: cuarto con puerta a la calle, o el más grande
    let mut start = 0;
    let mut sa = 0.0;
    for (ri, r) in rooms.iter().enumerate() {
        if target[ri].is_some() && r.area > sa {
            sa = r.area;
            start = ri;
        }
    }
    'outer: for o in &plan.openings {
        if o.kind != "door" {
            continue;
        }
        if let Some(w) = plan.walls.iter().find(|w| w.id == o.wall) {
            let (u, n, _) = wall_dir(w);
            let c = add(w.a, mul(u, o.pos));
            let a = add(c, mul(n, w.t / 2.0 + 0.4));
            let b = add(c, mul(n, -(w.t / 2.0 + 0.4)));
            let ra = rooms.iter().position(|r| point_in_poly(a, &r.poly));
            let rb = rooms.iter().position(|r| point_in_poly(b, &r.poly));
            match (ra, rb) {
                (Some(r), None) | (None, Some(r)) if target[r].is_some() => {
                    start = r;
                    break 'outer;
                }
                _ => {}
            }
        }
    }
    if target[start].is_none() {
        return out;
    }
    let mut visited = vec![false; rooms.len()];
    let mut cur = target[start].unwrap();
    visited[start] = true;
    out.points.push(g.center(cur));
    out.stops.push(Stop { room: rooms[start].id.clone(), name: rooms[start].name.clone(), x: g.center(cur).x, y: g.center(cur).y, idx: 0 });
    let (nx, ny) = (g.nx as i64, g.ny as i64);
    loop {
        // camino más corto que además se aleja de muros y muebles: por en medio de los cuartos y las puertas
        let mut prev: Vec<i32> = vec![-2; g.nx * g.ny];
        let mut cost: Vec<f32> = vec![f32::INFINITY; g.nx * g.ny];
        let mut open = BinaryHeap::new();
        prev[cur] = -1;
        cost[cur] = 0.0;
        open.push(Node(0.0, cur));
        let mut found: Option<(usize, usize)> = None;
        while let Some(Node(c, i)) = open.pop() {
            if c > cost[i] {
                continue;
            }
            if let Some(ri) = (0..rooms.len()).find(|r| !visited[*r] && target[*r] == Some(i)) {
                found = Some((ri, i));
                break;
            }
            let (x, y) = ((i % g.nx) as i64, (i / g.nx) as i64);
            for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)] {
                let (xx, yy) = (x + dx, y + dy);
                if xx < 0 || yy < 0 || xx >= nx || yy >= ny {
                    continue;
                }
                let j = (yy * nx + xx) as usize;
                if walk[j] == 0 {
                    continue;
                }
                let diag = dx != 0 && dy != 0;
                if diag && (walk[(y * nx + xx) as usize] == 0 || walk[(yy * nx + x) as usize] == 0) {
                    continue;
                }
                let step = if diag { std::f32::consts::SQRT_2 } else { 1.0 };
                let nc = c + step * (1.0 + 3.0 * (COMFORT - clear[j]).max(0.0) / COMFORT);
                if nc < cost[j] {
                    cost[j] = nc;
                    prev[j] = i as i32;
                    open.push(Node(nc, j));
                }
            }
        }
        let (ri, goal) = match found {
            Some(f) => f,
            None => break,
        };
        let mut cells: Vec<usize> = vec![goal];
        let mut k = goal;
        while prev[k] >= 0 {
            k = prev[k] as usize;
            cells.push(k);
        }
        cells.reverse();
        // simplifica por línea de visión, sin arrimarse a los muros más de lo que ya iba el camino
        let pts: Vec<P> = cells.iter().map(|c| g.center(*c)).collect();
        let mut i = 0;
        while i + 1 < pts.len() {
            let mut j = pts.len() - 1;
            while j > i + 1 {
                let tight = cells[i..=j].iter().map(|c| clear[*c]).fold(COMFORT * 0.75, f32::min);
                if line_free(&g, &clear, (tight - 0.04).max(thr), pts[i], pts[j]) {
                    break;
                }
                j -= 1;
            }
            out.points.push(pts[j]);
            i = j;
        }
        visited[ri] = true;
        cur = goal;
        let c = g.center(goal);
        out.stops.push(Stop { room: rooms[ri].id.clone(), name: rooms[ri].name.clone(), x: c.x, y: c.y, idx: out.points.len() - 1 });
    }
    out
}
