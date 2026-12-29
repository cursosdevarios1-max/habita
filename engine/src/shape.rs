//! Terrenos y cuartos irregulares: un cuadrilátero a partir de sus cuatro lados.
//!
//! Cuatro lados solos no fijan la forma (el cuadrilátero se puede «aplastar»), así que hace falta un dato
//! más: el ángulo de una esquina o una diagonal. Aquí se usa la esquina frente‑izquierda.
use crate::geom::{p, point_in_poly};
use crate::model::P;
use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
pub struct QuadReq {
    /// frente, derecha, fondo, izquierda (en el orden en que se recorre el contorno)
    pub sides: [f64; 4],
    /// ángulo interior de la esquina frente‑izquierda, en grados
    #[serde(default)]
    pub angle: Option<f64>,
    /// diagonal de la esquina frente‑derecha a la del fondo‑izquierda
    #[serde(default)]
    pub diagonal: Option<f64>,
}

#[derive(Serialize, Default)]
pub struct QuadRes {
    pub ok: bool,
    pub error: String,
    /// frente‑izquierda, frente‑derecha, fondo‑derecha, fondo‑izquierda; el frente queda abajo (y mayor)
    pub pts: Vec<P>,
    pub angle: f64,
    pub diagonal: f64,
    /// el ángulo pedido no cerraba y se usó el más cercano que sí
    pub adjusted: bool,
    pub area: f64,
}

const MIN_CORNER: f64 = 20.0;
const MAX_CORNER: f64 = 160.0;

fn corner_deg(prev: P, at: P, next: P) -> f64 {
    let (ax, ay) = (prev.x - at.x, prev.y - at.y);
    let (bx, by) = (next.x - at.x, next.y - at.y);
    let c = (ax * bx + ay * by) / ((ax * ax + ay * ay).sqrt() * (bx * bx + by * by).sqrt()).max(1e-12);
    c.clamp(-1.0, 1.0).acos().to_degrees()
}

pub fn corners(pts: &[P]) -> Vec<f64> {
    let n = pts.len();
    (0..n).map(|i| corner_deg(pts[(i + n - 1) % n], pts[i], pts[(i + 1) % n])).collect()
}

pub fn area(pts: &[P]) -> f64 {
    let n = pts.len();
    let mut a = 0.0;
    for i in 0..n {
        let (q, r) = (pts[i], pts[(i + 1) % n]);
        a += q.x * r.y - r.x * q.y;
    }
    a.abs() / 2.0
}

pub fn is_convex(pts: &[P]) -> bool {
    let n = pts.len();
    let mut sign = 0.0;
    for i in 0..n {
        let (a, b, c) = (pts[i], pts[(i + 1) % n], pts[(i + 2) % n]);
        let z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
        if z.abs() < 1e-9 {
            return false;
        }
        if sign == 0.0 {
            sign = z.signum();
        } else if z.signum() != sign {
            return false;
        }
    }
    true
}

/// Cuadrilátero con el frente horizontal y la esquina frente‑izquierda a `theta` grados (y hacia arriba).
fn build(s: &[f64; 4], theta: f64) -> Option<[P; 4]> {
    let (a, b, c, d) = (s[0], s[1], s[2], s[3]);
    let t = theta.to_radians();
    let pa = p(0.0, 0.0);
    let pb = p(a, 0.0);
    let pd = p(d * t.cos(), d * t.sin());
    let bd = ((pb.x - pd.x).powi(2) + (pb.y - pd.y).powi(2)).sqrt();
    if bd < 1e-9 || bd > b + c || bd < (b - c).abs() {
        return None;
    }
    // la cuarta esquina está a `b` del frente‑derecha y a `c` del fondo‑izquierda
    let along = (c * c - b * b + bd * bd) / (2.0 * bd);
    let h2 = c * c - along * along;
    if h2 < 0.0 {
        return None;
    }
    let h = h2.sqrt();
    let (ux, uy) = ((pb.x - pd.x) / bd, (pb.y - pd.y) / bd);
    let base = p(pd.x + ux * along, pd.y + uy * along);
    // de los dos puntos posibles, el que queda del otro lado de la diagonal respecto a la primera esquina
    let side = |q: P| (pb.x - pd.x) * (q.y - pd.y) - (pb.y - pd.y) * (q.x - pd.x);
    let c1 = p(base.x - uy * h, base.y + ux * h);
    let c2 = p(base.x + uy * h, base.y - ux * h);
    let pc = if side(c1) * side(pa) < 0.0 { c1 } else { c2 };
    let pts = [pa, pb, pc, pd];
    if !is_convex(&pts) {
        return None;
    }
    if corners(&pts).iter().any(|k| *k < MIN_CORNER || *k > MAX_CORNER) {
        return None;
    }
    Some(pts)
}

pub fn solve_quad(req: &QuadReq) -> QuadRes {
    let s = req.sides;
    if s.iter().any(|v| !v.is_finite() || *v <= 0.0) {
        return QuadRes { error: "Cada lado debe medir más de cero.".into(), ..Default::default() };
    }
    let total: f64 = s.iter().sum();
    if s.iter().any(|v| *v >= total - *v) {
        return QuadRes { error: "Con esas medidas los lados no cierran: un lado no puede medir más que los otros tres juntos.".into(), ..Default::default() };
    }
    let mut want = req.angle.unwrap_or(90.0);
    if let Some(dg) = req.diagonal {
        let cos = (s[0] * s[0] + s[3] * s[3] - dg * dg) / (2.0 * s[0] * s[3]);
        want = cos.clamp(-1.0, 1.0).acos().to_degrees();
    }
    let want = want.clamp(MIN_CORNER, MAX_CORNER);
    let mut best: Option<(f64, [P; 4])> = build(&s, want).map(|q| (want, q));
    if best.is_none() {
        // el ángulo válido más cercano al pedido
        let mut k = 1;
        while best.is_none() && k <= 560 {
            for th in [want - k as f64 * 0.25, want + k as f64 * 0.25] {
                if th >= MIN_CORNER && th <= MAX_CORNER {
                    if let Some(q) = build(&s, th) {
                        best = Some((th, q));
                        break;
                    }
                }
            }
            k += 1;
        }
    }
    let Some((theta, q)) = best else {
        return QuadRes { error: "Con esas medidas no sale una forma sin esquinas hundidas. Revisa los lados.".into(), ..Default::default() };
    };
    // al sistema del plano: y hacia abajo, con el frente abajo, pegado al origen
    let max_y = q.iter().map(|v| v.y).fold(f64::MIN, f64::max);
    let min_x = q.iter().map(|v| v.x).fold(f64::MAX, f64::min);
    let pts: Vec<P> = q.iter().map(|v| p(v.x - min_x, max_y - v.y)).collect();
    let diagonal = ((pts[1].x - pts[3].x).powi(2) + (pts[1].y - pts[3].y).powi(2)).sqrt();
    let asked = req.angle.is_some() || req.diagonal.is_some();
    QuadRes { ok: true, error: String::new(), area: area(&pts), angle: theta, diagonal, adjusted: asked && (theta - want).abs() > 0.05, pts }
}

#[derive(Serialize, Default, Clone, Copy, Debug)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub d: f64,
}

/// tramo vertical del polígono convexo en la abscisa `x`
fn chord(poly: &[P], x: f64) -> Option<(f64, f64)> {
    let n = poly.len();
    let (mut lo, mut hi) = (f64::MAX, f64::MIN);
    for i in 0..n {
        let (a, b) = (poly[i], poly[(i + 1) % n]);
        if (a.x - b.x).abs() < 1e-12 {
            if (a.x - x).abs() < 1e-9 {
                lo = lo.min(a.y.min(b.y));
                hi = hi.max(a.y.max(b.y));
            }
            continue;
        }
        let t = (x - a.x) / (b.x - a.x);
        if (-1e-9..=1.0 + 1e-9).contains(&t) {
            let y = a.y + (b.y - a.y) * t;
            lo = lo.min(y);
            hi = hi.max(y);
        }
    }
    if hi >= lo {
        Some((lo, hi))
    } else {
        None
    }
}

/// El rectángulo más grande, con lados horizontales y verticales, que cabe dentro de un polígono convexo
/// dejando `margin` metros libres hasta el lindero. Se redondea hacia adentro a múltiplos de 5 cm.
pub fn inscribed_rect(poly: &[P], margin: f64) -> Option<Rect> {
    if poly.len() < 3 {
        return None;
    }
    let x0 = poly.iter().map(|v| v.x).fold(f64::MAX, f64::min);
    let x1 = poly.iter().map(|v| v.x).fold(f64::MIN, f64::max);
    let n = 240usize;
    let step = (x1 - x0) / n as f64;
    if step <= 0.0 {
        return None;
    }
    let cols: Vec<Option<(f64, f64)>> = (0..=n).map(|i| chord(poly, x0 + step * i as f64)).collect();
    let mut best: Option<(f64, Rect)> = None;
    for i in 0..n {
        let Some((li, hi)) = cols[i] else { continue };
        for j in i + 1..=n {
            let Some((lj, hj)) = cols[j] else { continue };
            // por convexidad basta con que quepan las cuatro esquinas
            let (lo, top) = (li.max(lj), hi.min(hj));
            if top <= lo {
                continue;
            }
            let w = step * (j - i) as f64;
            let a = w * (top - lo);
            if best.map_or(true, |b| a > b.0) {
                best = Some((a, Rect { x: x0 + step * i as f64, y: lo, w, d: top - lo }));
            }
        }
    }
    let (_, r) = best?;
    let w = ((r.w - 2.0 * margin) / 0.05 + 1e-6).floor() * 0.05;
    let d = ((r.d - 2.0 * margin) / 0.05 + 1e-6).floor() * 0.05;
    if w <= 0.0 || d <= 0.0 {
        return None;
    }
    // centrado a lo ancho y pegado al frente (abajo)
    let out = Rect { x: r.x + (r.w - w) / 2.0, y: r.y + r.d - margin - d, w, d };
    let ok = [p(out.x, out.y), p(out.x + out.w, out.y), p(out.x + out.w, out.y + out.d), p(out.x, out.y + out.d)]
        .iter()
        .all(|c| point_in_poly(p(c.x + (out.x + out.w / 2.0 - c.x) * 1e-6, c.y + (out.y + out.d / 2.0 - c.y) * 1e-6), poly));
    if ok {
        Some(out)
    } else {
        None
    }
}
