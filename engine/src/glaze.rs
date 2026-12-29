//! Ventanales: convierte las ventanas de los espacios habitables en vanos de piso a techo
//! y las ensancha hasta donde el muro lo permite.
use crate::geom::*;
use crate::model::*;
use crate::rooms::detect_rooms;

/// Antepecho que cuenta para «tapar la ventana». Frente a un ventanal de piso a techo
/// caben muebles bajos (sofá, cama, mesa) sin quitar luz: solo estorban los altos.
pub fn block_sill(sill: f64, h: f64) -> f64 {
    if sill < 0.3 && h >= 1.9 {
        0.95
    } else {
        sill
    }
}

fn snap(x: f64) -> f64 {
    (x / 0.05).round() * 0.05
}

/// Ancho objetivo según el uso del espacio; 0 = se deja como está
/// (cocina, baños y servicios necesitan antepecho o privacidad).
fn target_width(kind: &str) -> f64 {
    match kind {
        "living" | "living_kitchen" => 3.6,
        "room" | "" => 2.4,
        "bedroom" | "bedroom_master" | "office" => 1.8,
        _ => 0.0,
    }
}

/// Devuelve el plano con ventanales y cuántas ventanas cambiaron.
pub fn glaze(plan: &Plan) -> (Plan, usize) {
    let rooms = detect_rooms(plan);
    let mut out = plan.clone();
    let mut changed = 0;
    for i in 0..out.openings.len() {
        let o = out.openings[i].clone();
        if o.kind != "window" {
            continue;
        }
        let Some(w) = plan.walls.iter().find(|w| w.id == o.wall) else { continue };
        let (u, n, l) = wall_dir(w);
        if l < 0.5 {
            continue;
        }
        let c = add(w.a, mul(u, o.pos));
        let off = w.t / 2.0 + 0.35;
        let side_a = rooms.iter().find(|r| point_in_poly(add(c, mul(n, off)), &r.poly));
        let side_b = rooms.iter().find(|r| point_in_poly(add(c, mul(n, -off)), &r.poly));
        // solo ventanas de fachada: un cuarto de un lado y exterior del otro
        let room = match (side_a, side_b) {
            (Some(r), None) | (None, Some(r)) => r,
            _ => continue,
        };
        let target = target_width(&room.kind);
        if target == 0.0 {
            continue;
        }
        // tramo libre del muro alrededor de la ventana
        let mut lo: f64 = 0.4;
        let mut hi: f64 = l - 0.4;
        for x in out.openings.iter().filter(|x| x.wall == o.wall && x.id != o.id) {
            if x.pos < o.pos {
                lo = lo.max(x.pos + x.w / 2.0 + 0.35);
            } else {
                hi = hi.min(x.pos - x.w / 2.0 - 0.35);
            }
        }
        // muros que llegan a este (divisiones entre cuartos): el ventanal no los cruza
        for w2 in plan.walls.iter().filter(|x| x.id != w.id) {
            for e in [w2.a, w2.b] {
                let (t, d) = project(e, w.a, w.b);
                if d < w.t / 2.0 + w2.t / 2.0 + 0.05 && t > 0.02 && t < 0.98 {
                    let s = t * l;
                    if s < o.pos {
                        lo = lo.max(s + w2.t / 2.0 + 0.3);
                    } else {
                        hi = hi.min(s - w2.t / 2.0 - 0.3);
                    }
                }
            }
        }
        let avail = hi - lo;
        let mut nw = o.w;
        let mut pos = o.pos;
        if avail >= o.w {
            nw = snap(o.w.max(target.min(avail)));
            if nw > avail {
                nw = o.w;
            }
            pos = snap(o.pos.clamp(lo + nw / 2.0, hi - nw / 2.0));
        }
        let nh = ((w.h - 0.3).max(o.h).max(1.9) * 100.0).round() / 100.0;
        let same = o.sill < 0.01 && (o.h - nh).abs() < 0.01 && (o.w - nw).abs() < 0.01;
        if same || nh > w.h - 0.05 {
            continue;
        }
        let t = &mut out.openings[i];
        t.sill = 0.0;
        t.h = nh;
        t.w = nw;
        t.pos = pos;
        changed += 1;
    }
    (out, changed)
}
