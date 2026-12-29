//! Luz horneada del interior. Traza rayos desde cada punto de muros, pisos y techos y guarda cuánta luz le
//! llega: cielo y jardín a través de los vanos, focos, lámparas y los rebotes entre superficies.
//! El sol directo sobre lo que se ve no se hornea (lo dibuja la escena, con su sombra nítida), pero sí su rebote.
//!
//! Se usa irradiancia E: la luz que devuelve una superficie es albedo/π·E, así que un rebote difuso suma albedo·E.
use serde::Deserialize;
use std::f32::consts::PI;
use wasm_bindgen::prelude::*;

type V = [f32; 3];
#[inline(always)]
fn sub(a: V, b: V) -> V { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
#[inline(always)]
fn add(a: V, b: V) -> V { [a[0] + b[0], a[1] + b[1], a[2] + b[2]] }
#[inline(always)]
fn mul(a: V, k: f32) -> V { [a[0] * k, a[1] * k, a[2] * k] }
#[inline(always)]
fn mad(a: V, b: V, k: f32) -> V { [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k] }
#[inline(always)]
fn had(a: V, b: V) -> V { [a[0] * b[0], a[1] * b[1], a[2] * b[2]] }
#[inline(always)]
fn dot(a: V, b: V) -> f32 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
#[inline(always)]
fn cross(a: V, b: V) -> V { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
#[inline(always)]
fn unit(a: V) -> V { mul(a, 1.0 / dot(a, a).sqrt().max(1e-12)) }
#[inline(always)]
fn lum(a: V) -> f32 { a[0] * 0.2126 + a[1] * 0.7152 + a[2] * 0.0722 }

struct Rng(u32);
impl Rng {
    fn new(a: u32, b: u32) -> Self {
        let mut h = a.wrapping_mul(0x9E37_79B1) ^ b.wrapping_mul(0x85EB_CA77);
        h ^= h >> 15;
        h = h.wrapping_mul(0xC2B2_AE3D);
        h ^= h >> 13;
        Rng(h | 1)
    }
    #[inline(always)]
    fn f(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        (self.0 >> 8) as f32 * (1.0 / 16_777_216.0)
    }
}

// ---------- árbol de cajas ----------

#[derive(Clone, Copy)]
struct Node {
    min: V,
    /// hoja: primer triángulo; rama: hijo izquierdo (el derecho es el siguiente)
    first: u32,
    max: V,
    count: u32,
}

#[derive(Clone, Copy)]
struct Tri {
    a: V,
    e1: V,
    e2: V,
    id: u32,
}

struct Hit {
    t: f32,
    id: u32,
    /// normal geométrica, sin voltear
    n: V,
}

/// cuatro cajas juntas: se prueban de un golpe con instrucciones SIMD
#[derive(Clone, Copy)]
struct Quad {
    min: [[f32; 4]; 3],
    max: [[f32; 4]; 3],
    /// hoja: primer triángulo; rama: nodo hijo
    child: [u32; 4],
    count: [u32; 4],
}

struct Bvh {
    nodes: Vec<Quad>,
    tris: Vec<Tri>,
}

const BINS: usize = 12;

impl Bvh {
    fn build(src: &[f32]) -> Bvh {
        let n = src.len() / 9;
        let mut boxes: Vec<(V, V, V)> = Vec::with_capacity(n);
        for i in 0..n {
            let p = |k: usize| [src[i * 9 + k * 3], src[i * 9 + k * 3 + 1], src[i * 9 + k * 3 + 2]];
            let (a, b, c) = (p(0), p(1), p(2));
            let mut lo = a;
            let mut hi = a;
            for q in [b, c] {
                for k in 0..3 {
                    lo[k] = lo[k].min(q[k]);
                    hi[k] = hi[k].max(q[k]);
                }
            }
            boxes.push((lo, hi, mul(add(lo, hi), 0.5)));
        }
        let mut order: Vec<u32> = (0..n as u32).collect();
        let mut nodes = Vec::with_capacity(n.max(1) * 2);
        nodes.push(Node { min: [0.0; 3], max: [0.0; 3], first: 0, count: n as u32 });
        let mut todo = vec![0usize];
        while let Some(at) = todo.pop() {
            let (first, count) = (nodes[at].first as usize, nodes[at].count as usize);
            let (mut lo, mut hi, mut clo, mut chi) = ([f32::MAX; 3], [f32::MIN; 3], [f32::MAX; 3], [f32::MIN; 3]);
            for &i in &order[first..first + count] {
                let b = &boxes[i as usize];
                for k in 0..3 {
                    lo[k] = lo[k].min(b.0[k]);
                    hi[k] = hi[k].max(b.1[k]);
                    clo[k] = clo[k].min(b.2[k]);
                    chi[k] = chi[k].max(b.2[k]);
                }
            }
            nodes[at].min = lo;
            nodes[at].max = hi;
            if count <= 3 {
                continue;
            }
            let area = |lo: &V, hi: &V| {
                let d = [(hi[0] - lo[0]).max(0.0), (hi[1] - lo[1]).max(0.0), (hi[2] - lo[2]).max(0.0)];
                d[0] * d[1] + d[1] * d[2] + d[2] * d[0]
            };
            let mut best = (f32::MAX, 0usize, 0usize);
            for ax in 0..3 {
                let ext = chi[ax] - clo[ax];
                if ext < 1e-6 {
                    continue;
                }
                let k = BINS as f32 / ext * 0.9999;
                let mut bin = [([f32::MAX; 3], [f32::MIN; 3], 0u32); BINS];
                for &i in &order[first..first + count] {
                    let b = &boxes[i as usize];
                    let s = &mut bin[((b.2[ax] - clo[ax]) * k) as usize];
                    for j in 0..3 {
                        s.0[j] = s.0[j].min(b.0[j]);
                        s.1[j] = s.1[j].max(b.1[j]);
                    }
                    s.2 += 1;
                }
                let mut right = [0f32; BINS];
                let (mut l, mut h, mut c) = ([f32::MAX; 3], [f32::MIN; 3], 0u32);
                for i in (1..BINS).rev() {
                    for j in 0..3 {
                        l[j] = l[j].min(bin[i].0[j]);
                        h[j] = h[j].max(bin[i].1[j]);
                    }
                    c += bin[i].2;
                    right[i] = if c > 0 { area(&l, &h) * c as f32 } else { f32::MAX };
                }
                let (mut l, mut h, mut c) = ([f32::MAX; 3], [f32::MIN; 3], 0u32);
                for i in 0..BINS - 1 {
                    for j in 0..3 {
                        l[j] = l[j].min(bin[i].0[j]);
                        h[j] = h[j].max(bin[i].1[j]);
                    }
                    c += bin[i].2;
                    if c == 0 || right[i + 1] == f32::MAX {
                        continue;
                    }
                    let cost = area(&l, &h) * c as f32 + right[i + 1];
                    if cost < best.0 {
                        best = (cost, ax, i + 1);
                    }
                }
            }
            if best.0 == f32::MAX || (count <= 8 && best.0 >= area(&lo, &hi) * count as f32) {
                continue;
            }
            let (ax, cut) = (best.1, best.2);
            let k = BINS as f32 / (chi[ax] - clo[ax]) * 0.9999;
            let part = &mut order[first..first + count];
            let (mut i, mut j) = (0usize, count);
            while i < j {
                if (((boxes[part[i] as usize].2[ax] - clo[ax]) * k) as usize) < cut {
                    i += 1;
                } else {
                    j -= 1;
                    part.swap(i, j);
                }
            }
            if i == 0 || i == count {
                continue;
            }
            let l = nodes.len();
            nodes.push(Node { min: [0.0; 3], max: [0.0; 3], first: first as u32, count: i as u32 });
            nodes.push(Node { min: [0.0; 3], max: [0.0; 3], first: (first + i) as u32, count: (count - i) as u32 });
            nodes[at].first = l as u32;
            nodes[at].count = 0;
            todo.push(l);
            todo.push(l + 1);
        }
        let tris = order
            .iter()
            .map(|&i| {
                let o = i as usize * 9;
                let a = [src[o], src[o + 1], src[o + 2]];
                Tri { a, e1: sub([src[o + 3], src[o + 4], src[o + 5]], a), e2: sub([src[o + 6], src[o + 7], src[o + 8]], a), id: i }
            })
            .collect();
        Bvh { nodes: Self::widen(&nodes), tris }
    }

    /// junta de a dos niveles el árbol binario
    fn widen(bin: &[Node]) -> Vec<Quad> {
        const NONE: Quad = Quad { min: [[f32::MAX; 4]; 3], max: [[f32::MIN; 4]; 3], child: [0; 4], count: [0; 4] };
        let mut out = vec![NONE];
        let mut todo = vec![(0usize, 0usize)];
        while let Some((src, dst)) = todo.pop() {
            let mut kids = vec![src];
            loop {
                // se abre la rama más grande hasta tener cuatro
                let size = |i: usize| {
                    let n = &bin[i];
                    let d = sub(n.max, n.min);
                    d[0] * d[1] + d[1] * d[2] + d[2] * d[0]
                };
                let Some(k) = (0..kids.len()).filter(|&k| bin[kids[k]].count == 0).max_by(|&a, &b| size(kids[a]).total_cmp(&size(kids[b]))) else { break };
                if kids.len() >= 4 {
                    break;
                }
                let l = bin[kids[k]].first as usize;
                kids[k] = l;
                kids.push(l + 1);
            }
            let mut q = NONE;
            for (k, &i) in kids.iter().enumerate() {
                let n = &bin[i];
                for a in 0..3 {
                    q.min[a][k] = n.min[a];
                    q.max[a][k] = n.max[a];
                }
                q.count[k] = n.count;
                if n.count > 0 {
                    q.child[k] = n.first;
                } else {
                    q.child[k] = out.len() as u32;
                    out.push(NONE);
                    todo.push((i, out.len() - 1));
                }
            }
            out[dst] = q;
        }
        out
    }

    /// el más cercano; con `any` basta el primero que estorbe
    fn cast(&self, o: V, d: V, mut tmax: f32, any: bool) -> Option<Hit> {
        if self.tris.is_empty() {
            return None;
        }
        let safe = |x: f32| if x.abs() < 1e-9 { 1e9f32.copysign(x) } else { 1.0 / x };
        let inv = [safe(d[0]), safe(d[1]), safe(d[2])];
        let mut best: Option<usize> = None;
        // (nodo o primer triángulo, cuántos triángulos, distancia)
        let mut stack = [(0u32, 0u32, 0f32); 96];
        let mut sp = 1usize;
        while sp > 0 {
            sp -= 1;
            let (at, count, near) = stack[sp];
            if near > tmax {
                continue;
            }
            if count > 0 {
                for i in at as usize..(at + count) as usize {
                    let t = &self.tris[i];
                    let p = cross(d, t.e2);
                    let det = dot(t.e1, p);
                    if det.abs() < 1e-12 {
                        continue;
                    }
                    let k = 1.0 / det;
                    let s = sub(o, t.a);
                    let u = dot(s, p) * k;
                    if !(0.0..=1.0).contains(&u) {
                        continue;
                    }
                    let q = cross(s, t.e1);
                    let v = dot(d, q) * k;
                    if v < 0.0 || u + v > 1.0 {
                        continue;
                    }
                    let h = dot(t.e2, q) * k;
                    if h > 1e-5 && h < tmax {
                        tmax = h;
                        best = Some(i);
                        if any {
                            return Some(Hit { t: h, id: t.id, n: [0.0; 3] });
                        }
                    }
                }
                continue;
            }
            let n = &self.nodes[at as usize];
            let mut lo = [0f32; 4];
            let mut hi = [tmax; 4];
            // por el signo de la dirección ya se sabe qué cara de la caja se cruza primero
            for a in 0..3 {
                let (near, far) = if inv[a] >= 0.0 { (&n.min[a], &n.max[a]) } else { (&n.max[a], &n.min[a]) };
                for k in 0..4 {
                    let x = (near[k] - o[a]) * inv[a];
                    let y = (far[k] - o[a]) * inv[a];
                    lo[k] = if x > lo[k] { x } else { lo[k] };
                    hi[k] = if y < hi[k] { y } else { hi[k] };
                }
            }
            let base = sp;
            for k in 0..4 {
                if lo[k] <= hi[k] && n.min[0][k] != f32::MAX {
                    // los más lejanos quedan abajo de la pila
                    let mut i = sp;
                    while i > base && stack[i - 1].2 < lo[k] {
                        stack[i] = stack[i - 1];
                        i -= 1;
                    }
                    stack[i] = (n.child[k], n.count[k], lo[k]);
                    sp += 1;
                }
            }
        }
        best.map(|i| {
            let t = &self.tris[i];
            Hit { t: tmax, id: t.id, n: unit(cross(t.e1, t.e2)) }
        })
    }

    #[inline(always)]
    fn blocked(&self, o: V, d: V, tmax: f32) -> bool {
        self.cast(o, d, tmax, true).is_some()
    }
}

// ---------- escena ----------

#[derive(Deserialize)]
struct Sun {
    dir: V,
    e: V,
}
/// foco empotrado que mira hacia abajo; intensidad c·cosᵏ
#[derive(Deserialize)]
struct Spot {
    p: V,
    c: V,
    k: f32,
}
#[derive(Deserialize)]
struct Lamp {
    p: V,
    c: V,
    r: f32,
}
/// vano hacia afuera: centro y medios lados
#[derive(Deserialize)]
struct Portal {
    c: V,
    u: V,
    v: V,
}
#[derive(Deserialize)]
struct Mask {
    x0: f32,
    z0: f32,
    step: f32,
    nx: usize,
    nz: usize,
    h: f32,
}
#[derive(Deserialize)]
struct Cfg {
    sun: Sun,
    spots: Vec<Spot>,
    lamps: Vec<Lamp>,
    portals: Vec<Portal>,
    mask: Mask,
    sky_w: usize,
    sky_h: usize,
    /// irradiancia del cielo sobre un plano horizontal afuera
    sky_e: V,
}

#[wasm_bindgen]
pub struct Baker {
    bvh: Bvh,
    albedo: Vec<f32>,
    flags: Vec<u8>,
    sky: Vec<f32>,
    inside: Vec<u8>,
    c: Cfg,
    pn: Vec<(V, f32)>,
    memo: Memo,
}

/// luz ya calculada en la vuelta anterior: un rebote la consulta en vez de seguir trazando
#[derive(Default)]
struct Memo {
    /// recorte de la textura al que pertenece cada triángulo (0 = ninguno)
    chart: Vec<u32>,
    /// por recorte: p → punto de la textura (dos filas de cuatro)
    map: Vec<f32>,
    w: usize,
    px: Vec<f32>,
    /// sondas: 12 valores por punto (constante y tres lineales, por color)
    sh: Vec<f32>,
    n: [usize; 3],
    min: V,
    max: V,
}

impl Memo {
    fn texel(&self, id: u32, p: V) -> Option<V> {
        let c = *self.chart.get(id as usize)? as usize;
        if c == 0 || self.px.is_empty() {
            return None;
        }
        let m = &self.map[(c - 1) * 8..c * 8];
        let x = (dot([m[0], m[1], m[2]], p) + m[3]).max(0.0) as usize;
        let y = (dot([m[4], m[5], m[6]], p) + m[7]).max(0.0) as usize;
        let i = (y * self.w + x) * 4;
        let q = self.px.get(i..i + 3)?;
        Some([q[0], q[1], q[2]])
    }

    fn probe(&self, p: V, n: V) -> V {
        let mut at = [0usize; 3];
        let mut f = [0f32; 3];
        for a in 0..3 {
            let g = ((p[a] - self.min[a]) / (self.max[a] - self.min[a])).clamp(0.0, 1.0) * (self.n[a] - 1) as f32;
            at[a] = (g as usize).min(self.n[a].saturating_sub(2));
            f[a] = g - at[a] as f32;
        }
        let mut s = [0f32; 12];
        for k in 0..8 {
            let b = [k & 1, (k >> 1) & 1, k >> 2];
            let mut w = 1.0;
            let mut i = [0usize; 3];
            for a in 0..3 {
                i[a] = (at[a] + b[a]).min(self.n[a] - 1);
                w *= if b[a] == 1 { f[a] } else { 1.0 - f[a] };
            }
            let o = ((i[2] * self.n[1] + i[1]) * self.n[0] + i[0]) * 12;
            for q in 0..12 {
                s[q] += self.sh[o + q] * w;
            }
        }
        // misma reconstrucción que usa el sombreado de la escena, en su forma lineal
        let mut e = [0f32; 3];
        for c in 0..3 {
            e[c] = (0.886_227 * s[c] + 1.023_328 * (s[9 + c] * n[0] + s[3 + c] * n[1] + s[6 + c] * n[2])).max(0.0);
        }
        e
    }
}

const OFF: f32 = 0.002;
/// un choque más cerca que esto (en metros) es una rendija
const CREVICE: f32 = 0.014;

fn basis(n: V) -> (V, V) {
    let s = 1f32.copysign(n[2]);
    let a = -1.0 / (s + n[2]);
    let b = n[0] * n[1] * a;
    ([1.0 + s * n[0] * n[0] * a, s * b, -s * n[0]], [b, s + n[1] * n[1] * a, -n[1]])
}

fn cos_dir(n: V, a: f32, b: f32) -> V {
    let r = a.sqrt();
    let t = 2.0 * PI * b;
    let (u, v) = basis(n);
    add(add(mul(u, r * t.cos()), mul(v, r * t.sin())), mul(n, (1.0 - a).max(0.0).sqrt()))
}

/// secuencia R2: reparte las muestras mejor que el azar
fn r2(i: u32) -> (f32, f32) {
    // en enteros: con decimales de 32 bits, un índice grande ya no tiene fracción
    let f = |k: u32| (i.wrapping_mul(k) >> 8) as f32 * (1.0 / 16_777_216.0);
    (f(3_242_174_889), f(2_447_445_414))
}

impl Baker {
    fn is_inside(&self, p: V) -> bool {
        let m = &self.c.mask;
        if p[1] < -0.05 || p[1] > m.h + 0.05 {
            return false;
        }
        let (i, j) = ((p[0] - m.x0) / m.step, (p[2] - m.z0) / m.step);
        if i < 0.0 || j < 0.0 {
            return false;
        }
        let (i, j) = (i as usize, j as usize);
        i < m.nx && j < m.nz && self.inside[j * m.nx + i] != 0
    }

    fn sky_at(&self, d: V) -> V {
        let (w, h) = (self.c.sky_w, self.c.sky_h);
        let u = d[2].atan2(d[0]) / (2.0 * PI) + 0.5;
        let v = d[1].clamp(-1.0, 1.0).asin() / PI + 0.5;
        let i = ((u * w as f32) as usize).min(w - 1);
        let j = ((v * h as f32) as usize).min(h - 1);
        let o = (j * w + i) * 3;
        [self.sky[o], self.sky[o + 1], self.sky[o + 2]]
    }

    /// luz que devuelve algo de afuera (jardín, fachada vecina) hacia el vano
    fn outdoor(&self, p: V, h: &Hit, d: V) -> V {
        let n = if dot(h.n, d) > 0.0 { mul(h.n, -1.0) } else { h.n };
        let mut e = mul(self.c.sky_e, 0.5 + 0.5 * n[1]);
        let cs = dot(n, self.c.sun.dir);
        if cs > 0.0 && !self.bvh.blocked(mad(p, n, OFF * 2.0), self.c.sun.dir, 200.0) {
            e = mad(e, self.c.sun.e, cs);
        }
        mul(had(e, self.rho(h.id)), 1.0 / PI)
    }

    #[inline(always)]
    fn rho(&self, id: u32) -> V {
        let i = id as usize * 3;
        [self.albedo[i], self.albedo[i + 1], self.albedo[i + 2]]
    }

    /// luz directa que llega a `p`: una muestra de vano, una de foco y una de lámpara. Entrega (dirección, radiancia·ángulo sólido)
    fn direct(&self, p: V, n: Option<V>, rng: &mut Rng, mut put: impl FnMut(V, V)) {
        let face = |d: V| n.map_or(1.0, |n| dot(n, d));
        // vanos
        let mut w = [0f32; 48];
        let mut sum = 0f32;
        let m = self.c.portals.len().min(48);
        for i in 0..m {
            let q = &self.c.portals[i];
            let (pn, area) = self.pn[i];
            let d = sub(q.c, p);
            let dd = dot(d, d);
            let side = dot(d, pn).abs() / dd.sqrt().max(0.05);
            let reach = (dot(q.u, q.u).sqrt() + dot(q.v, q.v).sqrt()) / dd.sqrt().max(0.05);
            let f = face(mul(d, 1.0 / dd.sqrt().max(1e-6)));
            if f + reach <= 0.0 {
                continue;
            }
            w[i] = area * (side + 0.1) * (f.max(0.0) + 0.15 * reach.min(1.0)) / (dd + area * 0.3);
            sum += w[i];
        }
        if sum > 0.0 {
            let mut r = rng.f() * sum;
            let mut i = 0;
            while i + 1 < m && r >= w[i] {
                r -= w[i];
                i += 1;
            }
            if w[i] > 0.0 {
                let q = &self.c.portals[i];
                let (pn, area) = self.pn[i];
                let x = add(add(q.c, mul(q.u, rng.f() * 2.0 - 1.0)), mul(q.v, rng.f() * 2.0 - 1.0));
                let d = sub(x, p);
                let dd = dot(d, d).max(1e-4);
                let l = dd.sqrt();
                let d = mul(d, 1.0 / l);
                if face(d) > 0.0 {
                    let rad = match self.bvh.cast(p, d, f32::MAX, false) {
                        None => Some(self.sky_at(d)),
                        Some(h) if h.t > l - 0.02 => {
                            let at = mad(p, d, h.t);
                            if self.is_inside(mad(at, d, -0.05)) { None } else { Some(self.outdoor(at, &h, d)) }
                        }
                        _ => None,
                    };
                    if let Some(rad) = rad {
                        // el vidrio deja pasar cerca del 88 %
                        put(d, mul(rad, 0.88 * dot(d, pn).abs() * area / dd.max(0.02) * sum / w[i]));
                    }
                }
            }
        }
        // focos
        let mut sum = 0f32;
        let mut pick = (0usize, 0f32);
        for (i, s) in self.c.spots.iter().enumerate() {
            let d = sub(s.p, p);
            let dd = dot(d, d);
            if dd > 90.0 || d[1] <= 0.0 {
                continue;
            }
            let l = dd.sqrt();
            let f = face(mul(d, 1.0 / l));
            if f <= 0.0 {
                continue;
            }
            let k = lum(s.c) * (d[1] / l).powf(s.k) * f / dd.max(0.05);
            if k <= 0.0 {
                continue;
            }
            sum += k;
            if rng.f() * sum < k {
                pick = (i, k);
            }
        }
        if sum > 0.0 {
            let s = &self.c.spots[pick.0];
            let (a, b) = (rng.f().sqrt() * 0.045, rng.f() * 2.0 * PI);
            let d = sub([s.p[0] + a * b.cos(), s.p[1], s.p[2] + a * b.sin()], p);
            let dd = dot(d, d);
            let l = dd.sqrt();
            let d = mul(d, 1.0 / l);
            if face(d) > 0.0 && d[1] > 0.0 && !self.bvh.blocked(p, d, l - 0.03) {
                put(d, mul(s.c, d[1].powf(s.k) / dd.max(0.05) * sum / pick.1));
            }
        }
        // lámparas de pie y de buró
        let mut sum = 0f32;
        let mut pick = (0usize, 0f32);
        for (i, s) in self.c.lamps.iter().enumerate() {
            let d = sub(s.p, p);
            let dd = dot(d, d);
            if dd > 80.0 {
                continue;
            }
            let k = lum(s.c) * (face(mul(d, 1.0 / dd.sqrt().max(1e-4))).max(0.0) + 0.05) / dd.max(0.05);
            sum += k;
            if rng.f() * sum < k {
                pick = (i, k);
            }
        }
        if sum > 0.0 {
            let s = &self.c.lamps[pick.0];
            let z = rng.f() * 2.0 - 1.0;
            let t = rng.f() * 2.0 * PI;
            let r = (1.0 - z * z).max(0.0).sqrt() * s.r;
            let d = sub([s.p[0] + r * t.cos(), s.p[1] + z * s.r, s.p[2] + r * t.sin()], p);
            let dd = dot(d, d);
            let l = dd.sqrt();
            let d = mul(d, 1.0 / l.max(1e-4));
            if face(d) > 0.0 && !self.bvh.blocked(p, d, l) {
                put(d, mul(s.c, 1.0 / dd.max(0.03) * sum / pick.1));
            }
        }
    }

    fn irradiance(&self, p: V, n: V, rng: &mut Rng) -> V {
        let mut e = [0.0; 3];
        self.direct(p, Some(n), rng, |d, l| e = mad(e, l, dot(n, d)));
        e
    }

    /// rebotes a partir de un rayo que sale de `p`; devuelve π·radiancia y si pegó por dentro de un sólido
    fn bounce(&self, mut p: V, mut d: V, rng: &mut Rng) -> (V, bool) {
        let mut e = [0.0; 3];
        let mut thr = [1.0f32; 3];
        for k in 0..6 {
            let Some(h) = self.bvh.cast(p, d, f32::MAX, false) else { break };
            let mut n = h.n;
            if dot(n, d) > 0.0 {
                if self.flags[h.id as usize] & 1 == 0 {
                    return (e, k == 0);
                }
                n = mul(n, -1.0);
            }
            // pegado a la esquina con otra pieza, medio hemisferio cae en una rendija: ese punto no representa a la superficie
            if k == 0 && h.t < CREVICE {
                return (e, true);
            }
            let at = mad(p, d, h.t);
            // lo de afuera ya lo cuenta la muestra del vano
            if !self.is_inside(mad(at, n, 0.05)) {
                break;
            }
            thr = had(thr, self.rho(h.id));
            let q = mad(at, n, OFF);
            let known = if self.memo.sh.is_empty() { None } else { Some(self.memo.texel(h.id, at).unwrap_or_else(|| self.memo.probe(mad(at, n, 0.2), n))) };
            let mut l = known.unwrap_or_else(|| self.irradiance(q, n, rng));
            let cs = dot(n, self.c.sun.dir);
            if cs > 0.0 && !self.bvh.blocked(q, self.c.sun.dir, 200.0) {
                l = mad(l, self.c.sun.e, cs * 0.88);
            }
            e = add(e, had(thr, l));
            if known.is_some() {
                break;
            }
            if k >= 1 {
                let s = thr[0].max(thr[1]).max(thr[2]).min(0.95);
                if rng.f() >= s {
                    break;
                }
                thr = mul(thr, 1.0 / s);
            }
            p = q;
            d = cos_dir(n, rng.f(), rng.f());
        }
        (e, false)
    }
}

#[wasm_bindgen]
impl Baker {
    /// `tris`: 9 por triángulo, en el mundo · `albedo`: 3 por triángulo · `flags`: 1 = se ve por las dos caras
    #[wasm_bindgen(constructor)]
    pub fn new(tris: &[f32], albedo: &[f32], flags: &[u8], sky: &[f32], inside: &[u8], cfg: &str) -> Result<Baker, JsError> {
        Self::make(tris, albedo, flags, sky, inside, cfg).map_err(|e| JsError::new(&e))
    }

    /// a qué recorte de la textura pertenece cada triángulo y cómo se llega a él desde el mundo
    pub fn set_charts(&mut self, chart: &[u32], map: &[f32], w: usize) {
        self.memo.chart = chart.to_vec();
        self.memo.map = map.to_vec();
        self.memo.w = w;
    }

    /// luz de la vuelta anterior: sondas (12 por punto) y, si ya la hay, la textura limpia
    pub fn set_light(&mut self, sh: &[f32], n: &[u32], min: &[f32], max: &[f32], px: &[f32]) {
        if n.len() != 3 || min.len() != 3 || max.len() != 3 || n.iter().any(|&k| k < 2) || sh.len() != (n[0] * n[1] * n[2]) as usize * 12 {
            return;
        }
        self.memo.sh = sh.to_vec();
        self.memo.n = [n[0] as usize, n[1] as usize, n[2] as usize];
        self.memo.min = [min[0], min[1], min[2]];
        self.memo.max = [max[0], max[1], max[2]];
        self.memo.px = px.to_vec();
    }

    /// `pts`: punto y normal (6 por muestra). Devuelve rojo, verde, azul, varianza y fracción inválida
    pub fn texels(&self, pts: &[f32], spp: u32, seed: u32) -> Vec<f32> {
        let n = pts.len() / 6;
        let mut out = Vec::with_capacity(n * 5);
        for i in 0..n {
            let o = i * 6;
            let nor = [pts[o + 3], pts[o + 4], pts[o + 5]];
            let p = mad([pts[o], pts[o + 1], pts[o + 2]], nor, OFF);
            let mut rng = Rng::new(i as u32, seed);
            let (ra, rb) = (rng.f(), rng.f());
            let (mut sum, mut s2, mut bad) = ([0f32; 3], 0f32, 0u32);
            for k in 0..spp {
                let (a, b) = r2(k.wrapping_add(seed.wrapping_mul(64)));
                let d = cos_dir(nor, (a + ra).fract(), (b + rb).fract());
                let (ind, inner) = self.bounce(p, d, &mut rng);
                bad += inner as u32;
                // un punto metido en otro muro no gasta más rayos
                if k >= 3 && bad == k + 1 {
                    break;
                }
                let mut e = add(self.irradiance(p, nor, &mut rng), ind);
                // chispas: ninguna muestra pesa más que un tope amplio
                let l = lum(e);
                if l > 40.0 {
                    e = mul(e, 40.0 / l);
                }
                sum = add(sum, e);
                s2 += lum(e) * lum(e);
            }
            let k = 1.0 / spp.max(1) as f32;
            let m = mul(sum, k);
            let var = ((s2 * k - lum(m) * lum(m)).max(0.0)) * k;
            out.extend_from_slice(&[m[0], m[1], m[2], var, bad as f32 / spp.max(1) as f32]);
        }
        out
    }

    /// sondas para los muebles: 9 armónicos esféricos por color y la fracción inválida (28 por punto)
    pub fn probes(&self, pts: &[f32], spp: u32, seed: u32) -> Vec<f32> {
        let n = pts.len() / 3;
        let mut out = Vec::with_capacity(n * 28);
        for i in 0..n {
            let p = [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]];
            let mut rng = Rng::new(i as u32 + 7_919, seed);
            let (ra, rb) = (rng.f(), rng.f());
            let mut c = [0f32; 27];
            let mut bad = 0u32;
            let k = 1.0 / spp.max(1) as f32;
            for s in 0..spp {
                let (a, b) = r2(s.wrapping_add(seed.wrapping_mul(64)));
                let z = 1.0 - 2.0 * (a + ra).fract();
                let t = 2.0 * PI * (b + rb).fract();
                let r = (1.0 - z * z).max(0.0).sqrt();
                let d = [r * t.cos(), z, r * t.sin()];
                let (e, inner) = self.bounce(p, d, &mut rng);
                bad += inner as u32;
                // e = π·radiancia; la esfera completa son 4π
                sh(&mut c, d, mul(e, 4.0 * k));
                self.direct(p, None, &mut rng, |d, l| sh(&mut c, d, mul(l, k)));
            }
            out.extend_from_slice(&c);
            out.push(bad as f32 * k);
        }
        out
    }
}

impl Baker {
    fn make(tris: &[f32], albedo: &[f32], flags: &[u8], sky: &[f32], inside: &[u8], cfg: &str) -> Result<Baker, String> {
        let mut c: Cfg = serde_json::from_str(cfg).map_err(|e| e.to_string())?;
        c.sun.dir = unit(c.sun.dir);
        let n = tris.len() / 9;
        if albedo.len() != n * 3 || flags.len() != n || sky.len() != c.sky_w * c.sky_h * 3 || inside.len() != c.mask.nx * c.mask.nz {
            return Err("tamaños que no cuadran".into());
        }
        let pn = c.portals.iter().map(|p| { let x = cross(p.u, p.v); (unit(x), dot(x, x).sqrt() * 4.0) }).collect();
        Ok(Baker { bvh: Bvh::build(tris), albedo: albedo.to_vec(), flags: flags.to_vec(), sky: sky.to_vec(), inside: inside.to_vec(), c, pn, memo: Memo::default() })
    }
}

/// suma una luz que llega desde `d` a los armónicos (mismo orden y base que las sondas de three.js)
fn sh(c: &mut [f32; 27], d: V, l: V) {
    let [x, y, z] = d;
    let b = [
        0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z,
        0.315392 * (3.0 * z * z - 1.0), 1.092548 * x * z, 0.546274 * (x * x - y * y),
    ];
    for (i, k) in b.iter().enumerate() {
        for j in 0..3 {
            c[i * 3 + j] += l[j] * k;
        }
    }
}

/// Limpia el grano sin borrar sombras. `px`: rojo, verde, azul y varianza por texel; `id`: a qué cara
/// pertenece cada texel (0 = vacío). Los vacíos junto a una cara se rellenan para que el filtrado no los mezcle.
#[wasm_bindgen]
pub fn clean_light(px: &[f32], id: &[u32], w: usize, passes: u32) -> Vec<f32> {
    let h = if w > 0 { id.len() / w } else { 0 };
    let mut cur = px.to_vec();
    if px.len() != id.len() * 4 {
        return cur;
    }
    const K: [f32; 3] = [0.375, 0.25, 0.0625];
    // la varianza de un solo texel es muy ruidosa: se usa la de su vecindad
    let mut var = vec![0f32; id.len()];
    for y in 0..h {
        for x in 0..w {
            let i = y * w + x;
            if id[i] == 0 {
                continue;
            }
            let (mut s, mut n) = (0f32, 0f32);
            for yy in y.saturating_sub(2)..(y + 3).min(h) {
                for xx in x.saturating_sub(2)..(x + 3).min(w) {
                    let j = yy * w + xx;
                    if id[j] == id[i] {
                        s += px[j * 4 + 3];
                        n += 1.0;
                    }
                }
            }
            var[i] = s / n;
        }
    }
    let mut next = cur.clone();
    for pass in 0..passes {
        let step = 1isize << pass;
        for y in 0..h {
            for x in 0..w {
                let i = y * w + x;
                if id[i] == 0 {
                    continue;
                }
                let c = [cur[i * 4], cur[i * 4 + 1], cur[i * 4 + 2]];
                let lc = lum(c);
                let sig = 1.0 / (3.2 * (var[i] / (1 << (2 * pass)) as f32).sqrt() + 0.02 * lc + 1e-4);
                let (mut s, mut ws) = ([0f32; 3], 0f32);
                for dy in -2isize..=2 {
                    for dx in -2isize..=2 {
                        let (xx, yy) = (x as isize + dx * step, y as isize + dy * step);
                        if xx < 0 || yy < 0 || xx >= w as isize || yy >= h as isize {
                            continue;
                        }
                        let j = yy as usize * w + xx as usize;
                        if id[j] != id[i] {
                            continue;
                        }
                        let q = [cur[j * 4], cur[j * 4 + 1], cur[j * 4 + 2]];
                        let k = K[dx.unsigned_abs()] * K[dy.unsigned_abs()] * (-(lum(q) - lc).abs() * sig).exp();
                        s = mad(s, q, k);
                        ws += k;
                    }
                }
                let v = mul(s, 1.0 / ws.max(1e-9));
                next[i * 4..i * 4 + 3].copy_from_slice(&v);
            }
        }
        std::mem::swap(&mut cur, &mut next);
    }
    fill_gaps(&mut cur, id, w, h);
    cur
}

fn fill_gaps(px: &mut [f32], id: &[u32], w: usize, h: usize) {
    let mut ok: Vec<bool> = id.iter().map(|&i| i != 0).collect();
    for _ in 0..12 {
        let prev = ok.clone();
        let mut left = false;
        for y in 0..h {
            for x in 0..w {
                let i = y * w + x;
                if prev[i] {
                    continue;
                }
                let (mut s, mut n) = ([0f32; 3], 0f32);
                for yy in y.saturating_sub(1)..(y + 2).min(h) {
                    for xx in x.saturating_sub(1)..(x + 2).min(w) {
                        let j = yy * w + xx;
                        if prev[j] {
                            s = add(s, [px[j * 4], px[j * 4 + 1], px[j * 4 + 2]]);
                            n += 1.0;
                        }
                    }
                }
                if n > 0.0 {
                    px[i * 4..i * 4 + 3].copy_from_slice(&mul(s, 1.0 / n));
                    ok[i] = true;
                } else {
                    left = true;
                }
            }
        }
        if !left {
            break;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn quad(t: &mut Vec<f32>, a: V, b: V, c: V, d: V) {
        for p in [a, b, c, a, c, d] {
            t.extend_from_slice(&p);
        }
    }

    /// caja de 4×4×2.6 vista por dentro, con un vano de 1.6×1.2 en el muro x = 4
    fn room(lamp: bool, portal: bool) -> Baker {
        let mut t = Vec::new();
        let (l, h) = (4.0, 2.6);
        quad(&mut t, [0.0, 0.0, 0.0], [0.0, 0.0, l], [l, 0.0, l], [l, 0.0, 0.0]);
        quad(&mut t, [0.0, h, 0.0], [l, h, 0.0], [l, h, l], [0.0, h, l]);
        quad(&mut t, [0.0, 0.0, 0.0], [0.0, h, 0.0], [0.0, h, l], [0.0, 0.0, l]);
        quad(&mut t, [0.0, 0.0, 0.0], [l, 0.0, 0.0], [l, h, 0.0], [0.0, h, 0.0]);
        quad(&mut t, [0.0, 0.0, l], [0.0, h, l], [l, h, l], [l, 0.0, l]);
        // muro del vano, en cuatro piezas
        for (y0, y1, z0, z1) in [(0.0, 0.9, 0.0, l), (2.1, h, 0.0, l), (0.9, 2.1, 0.0, 1.2), (0.9, 2.1, 2.8, l)] {
            quad(&mut t, [l, y0, z0], [l, y0, z1], [l, y1, z1], [l, y1, z0]);
        }
        let n = t.len() / 9;
        let cfg = format!(
            r#"{{"sun":{{"dir":[0,1,0],"e":[0,0,0]}},"spots":[],"lamps":[{}],"portals":[{}],"mask":{{"x0":0,"z0":0,"step":0.1,"nx":40,"nz":40,"h":2.6}},"sky_w":4,"sky_h":2,"sky_e":[3.14,3.14,3.14]}}"#,
            if lamp { r#"{"p":[2,1.3,2],"c":[1,1,1],"r":0.05}"# } else { "" },
            if portal { r#"{"c":[4,1.5,2],"u":[0,0,0.8],"v":[0,0.6,0]}"# } else { "" }
        );
        Baker::make(&t, &vec![0.5; n * 3], &vec![0; n], &[1.0; 24], &[1; 1600], &cfg).unwrap()
    }

    #[test]
    fn lamp_follows_inverse_square() {
        let b = room(true, false);
        let mut rng = Rng::new(1, 1);
        let mut e = 0.0;
        for _ in 0..200 {
            e += b.irradiance([2.0, 0.002, 2.0], [0.0, 1.0, 0.0], &mut rng)[1] / 200.0;
        }
        assert!((e - 1.0 / 1.69).abs() < 0.03, "{e}");
    }

    #[test]
    fn energy_is_conserved_in_a_closed_room() {
        // la luz absorbida por las paredes debe igualar a la que emite la lámpara (4π)
        let b = room(true, false);
        let mut pts = Vec::new();
        let k = 8;
        let mut areas = Vec::new();
        for i in 0..k {
            for j in 0..k {
                let (a, c) = ((i as f32 + 0.5) / k as f32, (j as f32 + 0.5) / k as f32);
                for (p, n, ar) in [
                    ([a * 4.0, 0.0, c * 4.0], [0.0, 1.0, 0.0], 16.0), ([a * 4.0, 2.6, c * 4.0], [0.0, -1.0, 0.0], 16.0),
                    ([0.0, a * 2.6, c * 4.0], [1.0, 0.0, 0.0], 10.4), ([a * 4.0, c * 2.6, 0.0], [0.0, 0.0, 1.0], 10.4),
                    ([a * 4.0, c * 2.6, 4.0], [0.0, 0.0, -1.0], 10.4), ([4.0, a * 2.6, c * 4.0], [-1.0, 0.0, 0.0], 10.4),
                ] {
                    pts.extend_from_slice(&p);
                    pts.extend_from_slice(&n);
                    areas.push(ar / (k * k) as f32);
                }
            }
        }
        let out = b.texels(&pts, 64, 1);
        // sin el vano (es un hueco por donde se escapa algo): se tolera esa pérdida
        let absorbed: f32 = areas.iter().enumerate().map(|(i, a)| out[i * 5 + 1] * a * 0.5).sum();
        let total = 4.0 * PI;
        assert!(absorbed > total * 0.88 && absorbed < total * 1.03, "{absorbed} de {total}");
    }

    #[test]
    fn window_lights_the_near_wall_more() {
        let b = room(false, true);
        let near = b.texels(&[3.2, 0.0, 2.0, 0.0, 1.0, 0.0], 256, 1);
        let far = b.texels(&[0.4, 0.0, 2.0, 0.0, 1.0, 0.0], 256, 1);
        assert!(near[1] > far[1] * 2.0 && far[1] > 0.01, "{} {}", near[1], far[1]);
        // una sonda en medio recibe más del lado de la ventana (+x)
        let p = b.probes(&[2.0, 1.4, 2.0], 512, 1);
        assert!(p[3 * 3 + 1] > 0.05 && p[27] < 0.01, "{:?}", &p[..12]);
    }

    #[test]
    fn remembered_light_matches_the_full_trace() {
        // con la memoria llena de la luz buena, un solo rebote debe dar lo mismo que seguir el camino entero
        let mut b = room(false, true);
        let p = [2.0, 0.0, 2.0, 0.0, 1.0, 0.0];
        let full = b.texels(&p, 4000, 1)[1];
        let n = [9u32, 5, 9];
        let mut at = Vec::new();
        for k in 0..9 { for j in 0..5 { for i in 0..9 { at.extend_from_slice(&[0.15 + i as f32 * 0.4625, 0.15 + j as f32 * 0.575, 0.15 + k as f32 * 0.4625]); } } }
        let sh: Vec<f32> = b.probes(&at, 512, 3).chunks(28).flat_map(|c| c[..12].to_vec()).collect();
        b.set_light(&sh, &n, &[0.15; 3], &[3.85, 2.45, 3.85], &[]);
        let quick = b.texels(&p, 4000, 1)[1];
        assert!((quick / full - 1.0).abs() < 0.12, "{quick} {full}");
    }

    #[test]
    fn far_seeds_are_as_good_as_near_ones() {
        let b = room(false, true);
        let p = [2.0, 0.0, 2.0, 0.0, 1.0, 0.0];
        let near = b.texels(&p, 2000, 1);
        let far = b.texels(&p, 2000, 1_300_001);
        assert!((near[1] / far[1] - 1.0).abs() < 0.08, "{} {}", near[1], far[1]);
        for i in 0..4 {
            let (a, c) = (r2(80_000_000 + i), r2(80_000_001 + i));
            assert!((a.0 - c.0).abs() > 0.1 && (a.1 - c.1).abs() > 0.1);
        }
    }

    #[test]
    fn clean_keeps_mean_and_fills_gaps() {
        let (w, h) = (16, 16);
        let mut px = vec![0f32; w * h * 4];
        let mut id = vec![0u32; w * h];
        for y in 2..14 {
            for x in 2..14 {
                let i = y * w + x;
                id[i] = 1;
                let v = 1.0 + if (x * 7 + y * 13) % 2 == 0 { 0.2 } else { -0.2 };
                px[i * 4..i * 4 + 4].copy_from_slice(&[v, v, v, 0.04]);
            }
        }
        let out = clean_light(&px, &id, w, 3);
        let c = out[(8 * w + 8) * 4];
        assert!((c - 1.0).abs() < 0.06, "{c}");
        assert!(out[(1 * w + 8) * 4] > 0.8);
    }
}
