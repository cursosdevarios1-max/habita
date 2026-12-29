use crate::model::{Item, Wall, P};

pub const EPS: f64 = 1e-9;

pub fn p(x: f64, y: f64) -> P {
    P { x, y }
}
pub fn add(a: P, b: P) -> P {
    p(a.x + b.x, a.y + b.y)
}
pub fn sub(a: P, b: P) -> P {
    p(a.x - b.x, a.y - b.y)
}
pub fn mul(a: P, s: f64) -> P {
    p(a.x * s, a.y * s)
}
pub fn dot(a: P, b: P) -> f64 {
    a.x * b.x + a.y * b.y
}
pub fn cross(a: P, b: P) -> f64 {
    a.x * b.y - a.y * b.x
}
pub fn len(a: P) -> f64 {
    (a.x * a.x + a.y * a.y).sqrt()
}
pub fn dist(a: P, b: P) -> f64 {
    len(sub(a, b))
}
pub fn norm(a: P) -> P {
    let l = len(a);
    if l < EPS {
        p(1.0, 0.0)
    } else {
        p(a.x / l, a.y / l)
    }
}
pub fn perp(a: P) -> P {
    p(-a.y, a.x)
}

/// Área con signo (fórmula del cordón).
pub fn signed_area(poly: &[P]) -> f64 {
    let n = poly.len();
    let mut s = 0.0;
    for i in 0..n {
        let a = poly[i];
        let b = poly[(i + 1) % n];
        s += a.x * b.y - b.x * a.y;
    }
    s / 2.0
}

pub fn centroid(poly: &[P]) -> P {
    let n = poly.len();
    let a6 = signed_area(poly) * 6.0;
    if a6.abs() < EPS {
        let mut c = p(0.0, 0.0);
        for q in poly {
            c = add(c, *q);
        }
        return mul(c, 1.0 / (n.max(1) as f64));
    }
    let mut cx = 0.0;
    let mut cy = 0.0;
    for i in 0..n {
        let a = poly[i];
        let b = poly[(i + 1) % n];
        let f = a.x * b.y - b.x * a.y;
        cx += (a.x + b.x) * f;
        cy += (a.y + b.y) * f;
    }
    p(cx / a6, cy / a6)
}

pub fn point_in_poly(q: P, poly: &[P]) -> bool {
    let n = poly.len();
    let mut inside = false;
    let mut j = n.wrapping_sub(1);
    for i in 0..n {
        let a = poly[i];
        let b = poly[j];
        if (a.y > q.y) != (b.y > q.y) {
            let x = (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x;
            if q.x < x {
                inside = !inside;
            }
        }
        j = i;
    }
    inside
}

/// Proyección de q sobre el segmento ab: (t en 0..1, distancia)
pub fn project(q: P, a: P, b: P) -> (f64, f64) {
    let ab = sub(b, a);
    let l2 = dot(ab, ab);
    if l2 < EPS {
        return (0.0, dist(q, a));
    }
    let t = (dot(sub(q, a), ab) / l2).clamp(0.0, 1.0);
    let c = add(a, mul(ab, t));
    (t, dist(q, c))
}

pub fn dist_to_poly_edges(q: P, poly: &[P]) -> f64 {
    let n = poly.len();
    let mut m = f64::MAX;
    for i in 0..n {
        let (_, d) = project(q, poly[i], poly[(i + 1) % n]);
        if d < m {
            m = d;
        }
    }
    m
}

/// Intersección propia de segmentos: devuelve (t, u) si se cruzan.
pub fn seg_intersect(a: P, b: P, c: P, d: P) -> Option<(f64, f64)> {
    let r = sub(b, a);
    let s = sub(d, c);
    let den = cross(r, s);
    if den.abs() < EPS {
        return None;
    }
    let ac = sub(c, a);
    let t = cross(ac, s) / den;
    let u = cross(ac, r) / den;
    if (-1e-6..=1.0 + 1e-6).contains(&t) && (-1e-6..=1.0 + 1e-6).contains(&u) {
        Some((t, u))
    } else {
        None
    }
}

/// Vectores locales de un mueble: (u = ancho, v = frente)
pub fn item_axes(rot_deg: f64) -> (P, P) {
    let r = rot_deg.to_radians();
    let (s, c) = r.sin_cos();
    (p(c, s), p(-s, c))
}

/// Rectángulo orientado centrado en c.
pub fn quad(c: P, u: P, v: P, hw: f64, hd: f64) -> [P; 4] {
    [
        add(add(c, mul(u, -hw)), mul(v, -hd)),
        add(add(c, mul(u, hw)), mul(v, -hd)),
        add(add(c, mul(u, hw)), mul(v, hd)),
        add(add(c, mul(u, -hw)), mul(v, hd)),
    ]
}

pub fn item_quad(it: &Item, inflate: f64) -> [P; 4] {
    let (u, v) = item_axes(it.rot);
    quad(p(it.x, it.y), u, v, (it.w / 2.0 + inflate).max(0.01), (it.d / 2.0 + inflate).max(0.01))
}

/// Zona rectangular frente al mueble (profundidad `depth`).
pub fn front_zone(it: &Item, depth: f64, shrink: f64) -> [P; 4] {
    let (u, v) = item_axes(it.rot);
    let c = add(p(it.x, it.y), mul(v, it.d / 2.0 + depth / 2.0 + 0.01));
    quad(c, u, v, (it.w / 2.0 - shrink).max(0.05), depth / 2.0)
}

pub fn wall_dir(w: &Wall) -> (P, P, f64) {
    let d = sub(w.b, w.a);
    let l = len(d);
    let u = norm(d);
    (u, perp(u), l)
}

/// Cuadrilátero de un tramo de muro entre s0 y s1 (metros desde a).
pub fn wall_quad(w: &Wall, s0: f64, s1: f64, extra: f64) -> [P; 4] {
    let (u, n, _) = wall_dir(w);
    let c = add(w.a, mul(u, (s0 + s1) / 2.0));
    quad(c, u, n, (s1 - s0) / 2.0, w.t / 2.0 + extra)
}

/// Prueba de separación de ejes para polígonos convexos.
pub fn convex_overlap(a: &[P], b: &[P]) -> bool {
    for poly in [a, b] {
        let n = poly.len();
        for i in 0..n {
            let e = sub(poly[(i + 1) % n], poly[i]);
            let ax = perp(e);
            let (mut amin, mut amax) = (f64::MAX, f64::MIN);
            for q in a {
                let d = dot(*q, ax);
                amin = amin.min(d);
                amax = amax.max(d);
            }
            let (mut bmin, mut bmax) = (f64::MAX, f64::MIN);
            for q in b {
                let d = dot(*q, ax);
                bmin = bmin.min(d);
                bmax = bmax.max(d);
            }
            if amax <= bmin + 1e-7 || bmax <= amin + 1e-7 {
                return false;
            }
        }
    }
    true
}

pub fn point_in_convex(q: P, poly: &[P]) -> bool {
    let n = poly.len();
    let mut sign = 0.0;
    for i in 0..n {
        let c = cross(sub(poly[(i + 1) % n], poly[i]), sub(q, poly[i]));
        if c.abs() < 1e-12 {
            continue;
        }
        if sign == 0.0 {
            sign = c.signum();
        } else if c.signum() != sign {
            return false;
        }
    }
    true
}

pub fn norm_deg(a: f64) -> f64 {
    let mut r = a % 360.0;
    if r < 0.0 {
        r += 360.0;
    }
    // limpia valores como 359.99999
    let q = (r / 0.5).round() * 0.5;
    if (q - r).abs() < 1e-6 {
        q % 360.0
    } else {
        r
    }
}

/// Generador pseudoaleatorio determinista (xorshift).
pub struct Rng(pub u64);
impl Rng {
    pub fn new(seed: u32) -> Self {
        Rng((seed as u64).wrapping_mul(0x9E3779B97F4A7C15) ^ 0xD1B54A32D192ED03)
    }
    pub fn next(&mut self) -> f64 {
        let mut x = self.0;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.0 = x;
        ((x >> 11) as f64) / ((1u64 << 53) as f64)
    }
    /// uniforme en -1..1
    pub fn sym(&mut self) -> f64 {
        self.next() * 2.0 - 1.0
    }
}
