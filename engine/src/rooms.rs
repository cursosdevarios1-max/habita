use crate::geom::*;
use crate::model::{Plan, Room, P};

const SNAP: f64 = 0.03;

fn node_id(nodes: &mut Vec<P>, q: P) -> usize {
    for (i, n) in nodes.iter().enumerate() {
        if dist(*n, q) < SNAP {
            return i;
        }
    }
    nodes.push(q);
    nodes.len() - 1
}

/// Detecta los espacios cerrados (caras del grafo plano que forman los muros).
pub fn detect_rooms(plan: &Plan) -> Vec<Room> {
    let walls = &plan.walls;
    let mut nodes: Vec<P> = Vec::new();
    let mut adj: Vec<Vec<usize>> = Vec::new();

    for (i, w) in walls.iter().enumerate() {
        let wl = dist(w.a, w.b);
        if wl < 0.02 {
            continue;
        }
        let mut ts: Vec<f64> = vec![0.0, 1.0];
        for (j, o) in walls.iter().enumerate() {
            if i == j {
                continue;
            }
            if let Some((t, _)) = seg_intersect(w.a, w.b, o.a, o.b) {
                ts.push(t.clamp(0.0, 1.0));
            }
            for q in [o.a, o.b] {
                let (t, d) = project(q, w.a, w.b);
                if d < SNAP {
                    ts.push(t);
                }
            }
        }
        ts.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let mut prev: Option<usize> = None;
        for t in ts {
            let q = add(w.a, mul(sub(w.b, w.a), t));
            let id = node_id(&mut nodes, q);
            while adj.len() < nodes.len() {
                adj.push(Vec::new());
            }
            if let Some(pv) = prev {
                if pv != id {
                    if !adj[pv].contains(&id) {
                        adj[pv].push(id);
                    }
                    if !adj[id].contains(&pv) {
                        adj[id].push(pv);
                    }
                }
            }
            prev = Some(id);
        }
    }

    // elimina ramas sueltas (nodos de grado 1)
    loop {
        let mut changed = false;
        for i in 0..adj.len() {
            if adj[i].len() == 1 {
                let o = adj[i][0];
                adj[i].clear();
                adj[o].retain(|x| *x != i);
                changed = true;
            }
        }
        if !changed {
            break;
        }
    }

    // ordena vecinos por ángulo
    for i in 0..adj.len() {
        let c = nodes[i];
        let ns = nodes.clone();
        adj[i].sort_by(|a, b| {
            let aa = (ns[*a].y - c.y).atan2(ns[*a].x - c.x);
            let bb = (ns[*b].y - c.y).atan2(ns[*b].x - c.x);
            aa.partial_cmp(&bb).unwrap()
        });
    }

    let mut visited: std::collections::HashSet<(usize, usize)> = std::collections::HashSet::new();
    let mut rooms: Vec<Room> = Vec::new();
    for u0 in 0..adj.len() {
        for k in 0..adj[u0].len() {
            let v0 = adj[u0][k];
            if visited.contains(&(u0, v0)) {
                continue;
            }
            let mut poly: Vec<P> = Vec::new();
            let (mut u, mut v) = (u0, v0);
            let mut guard = 0;
            loop {
                visited.insert((u, v));
                poly.push(nodes[u]);
                let idx = adj[v].iter().position(|x| *x == u).unwrap_or(0);
                let nx = adj[v][(idx + 1) % adj[v].len()];
                u = v;
                v = nx;
                guard += 1;
                if (u == u0 && v == v0) || guard > 5000 {
                    break;
                }
            }
            let a = signed_area(&poly);
            if a < -0.3 {
                let poly = simplify(&poly);
                let c = interior_point(&poly);
                rooms.push(Room {
                    id: String::new(),
                    area: a.abs(),
                    cx: c.x,
                    cy: c.y,
                    poly,
                    name: String::new(),
                    kind: String::new(),
                });
            }
        }
    }

    rooms.sort_by(|a, b| {
        (a.cy, a.cx).partial_cmp(&(b.cy, b.cx)).unwrap_or(std::cmp::Ordering::Equal)
    });
    let mut used = vec![false; plan.labels.len()];
    let mut anon = 0;
    for (i, r) in rooms.iter_mut().enumerate() {
        r.id = format!("r{}", i);
        let mut found = false;
        for (li, l) in plan.labels.iter().enumerate() {
            if !used[li] && point_in_poly(p(l.x, l.y), &r.poly) {
                r.name = l.name.clone();
                r.kind = l.kind.clone();
                used[li] = true;
                found = true;
                break;
            }
        }
        if !found {
            anon += 1;
            r.name = format!("Espacio {}", anon);
            r.kind = "room".into();
        }
    }
    rooms
}

/// Quita vértices colineales.
fn simplify(poly: &[P]) -> Vec<P> {
    let n = poly.len();
    let mut out = Vec::with_capacity(n);
    for i in 0..n {
        let a = poly[(i + n - 1) % n];
        let b = poly[i];
        let c = poly[(i + 1) % n];
        let cr = cross(sub(b, a), sub(c, b));
        if cr.abs() > 1e-4 || dot(sub(b, a), sub(c, b)) < 0.0 {
            out.push(b);
        }
    }
    if out.len() < 3 {
        poly.to_vec()
    } else {
        out
    }
}

/// Punto garantizado dentro del polígono (centroide si cae dentro).
pub fn interior_point(poly: &[P]) -> P {
    let c = centroid(poly);
    if point_in_poly(c, poly) {
        return c;
    }
    let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    for q in poly {
        x0 = x0.min(q.x);
        y0 = y0.min(q.y);
        x1 = x1.max(q.x);
        y1 = y1.max(q.y);
    }
    let mut best = c;
    let mut bd = -1.0;
    for i in 1..16 {
        for j in 1..16 {
            let q = p(x0 + (x1 - x0) * i as f64 / 16.0, y0 + (y1 - y0) * j as f64 / 16.0);
            if point_in_poly(q, poly) {
                let d = dist_to_poly_edges(q, poly);
                if d > bd {
                    bd = d;
                    best = q;
                }
            }
        }
    }
    best
}
