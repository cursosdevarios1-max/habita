//! Formas blandas: cojines con costura, almohadas, edredones que caen y mantas echadas sobre un mueble.
//!
//! Una caja redondeada delata al instante que un sofá es de mentira. Aquí cada pieza lleva panza, arrugas que
//! nacen en las costuras y orillas con ribete. La forma se calcula una vez por medida y se guarda: al arrastrar
//! un mueble solo cambia su posición.
use crate::mesh::V3;
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

#[derive(Default)]
pub struct Patch {
    pub pos: Vec<V3>,
    pub nor: Vec<V3>,
    /// metros sobre la tela
    pub uv: Vec<[f64; 2]>,
    pub idx: Vec<u32>,
}

fn add(a: V3, b: V3, k: f64) -> V3 {
    [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn unit(v: V3) -> V3 {
    let l = dot(v, v).sqrt();
    if l < 1e-12 {
        [0.0, 1.0, 0.0]
    } else {
        [v[0] / l, v[1] / l, v[2] / l]
    }
}
fn smooth(a: f64, b: f64, x: f64) -> f64 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

// ---------- ruido ----------

fn hash(i: i64, j: i64, k: i64, seed: i64) -> f64 {
    let mut h = (i.wrapping_mul(374_761_393) ^ j.wrapping_mul(668_265_263) ^ k.wrapping_mul(2_147_483_647) ^ seed.wrapping_mul(1_274_126_177)) as u64;
    h = (h ^ (h >> 13)).wrapping_mul(0x5bd1_e995_9d1b_54a5);
    h ^= h >> 31;
    (h & 0xff_ffff) as f64 / 0x7f_ffff as f64 - 1.0
}

/// ruido suave de -1 a 1
fn noise(p: V3, seed: i64) -> f64 {
    let f = [p[0].floor(), p[1].floor(), p[2].floor()];
    let w = |k: usize| {
        let t = p[k] - f[k];
        t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
    };
    let (u, v, q) = (w(0), w(1), w(2));
    let (i, j, k) = (f[0] as i64, f[1] as i64, f[2] as i64);
    let mix = |a: f64, b: f64, t: f64| a + (b - a) * t;
    let row = |j: i64, k: i64| mix(hash(i, j, k, seed), hash(i + 1, j, k, seed), u);
    mix(mix(row(j, k), row(j + 1, k), v), mix(row(j, k + 1), row(j + 1, k + 1), v), q)
}

/// pliegue: una línea fina donde el ruido cruza por cero
fn crease(p: V3, seed: i64) -> f64 {
    let n = 1.0 - noise(p, seed).abs();
    n * n * n * n
}

impl Patch {
    fn v(&mut self, p: V3, uv: [f64; 2]) -> u32 {
        self.pos.push(p);
        self.uv.push(uv);
        (self.pos.len() - 1) as u32
    }
    fn quad(&mut self, a: u32, b: u32, c: u32, d: u32) {
        self.idx.extend_from_slice(&[a, b, c, a, c, d]);
    }
    /// normales suavizadas desde los triángulos `t0..`; los vértices que coinciden comparten la suya
    fn smooth_from(&mut self, v0: usize, t0: usize) {
        let mut ids: HashMap<[i64; 3], usize> = HashMap::new();
        let mut same = Vec::with_capacity(self.pos.len() - v0);
        for p in &self.pos[v0..] {
            let k = [(p[0] * 2e4).round() as i64, (p[1] * 2e4).round() as i64, (p[2] * 2e4).round() as i64];
            let n = ids.len();
            same.push(*ids.entry(k).or_insert(n));
        }
        let mut sum = vec![[0.0; 3]; ids.len()];
        for t in self.idx[t0..].chunks(3) {
            let (a, b, c) = (self.pos[t[0] as usize], self.pos[t[1] as usize], self.pos[t[2] as usize]);
            let n = cross(add(b, a, -1.0), add(c, a, -1.0));
            for i in t {
                let s = same[*i as usize - v0];
                sum[s] = add(sum[s], n, 1.0);
            }
        }
        self.nor.truncate(v0);
        for s in same {
            self.nor.push(unit(sum[s]));
        }
    }
    /// cordón cerrado: el ribete de una costura. `path` lleva el punto y hacia dónde queda «afuera»
    fn cord(&mut self, path: &[(V3, V3)], r: f64) {
        const S: usize = 6;
        let n = path.len();
        let b0 = self.pos.len() as u32;
        let mut run = 0.0;
        for i in 0..=n {
            let (p, out) = path[i % n];
            let t = unit(add(path[(i + 1) % n].0, path[(i + n - 1) % n].0, -1.0));
            let o = unit(add(out, t, -dot(out, t)));
            let b = cross(t, o);
            for k in 0..=S {
                let (s, c) = (k as f64 / S as f64 * std::f64::consts::TAU).sin_cos();
                let d = add([o[0] * c, o[1] * c, o[2] * c], b, s);
                self.v(add(p, d, r), [run, k as f64 * r]);
                self.nor.push(d);
            }
            let q = path[(i + 1) % n].0;
            run += dot(add(q, p, -1.0), add(q, p, -1.0)).sqrt();
        }
        let w = (S + 1) as u32;
        for i in 0..n as u32 {
            for k in 0..S as u32 {
                let a = b0 + i * w + k;
                self.quad(a, a + 1, a + 1 + w, a + w);
            }
        }
    }
}

/// Contorno de un rectángulo redondeado en el plano xz: punto, normal hacia afuera y metros recorridos.
/// Siempre da el mismo número de puntos para los mismos `nx`, `nz`, para poder unir un contorno con otro.
fn outline(hx: f64, hz: f64, r: f64, nx: usize, nz: usize) -> Vec<([f64; 2], [f64; 2])> {
    const C: usize = 5;
    let r = r.min(hx).min(hz).max(0.0);
    let (ix, iz) = (hx - r, hz - r);
    let mut out = Vec::new();
    // esquinas en sentido antihorario visto desde arriba (de +x hacia -z)
    let corners = [(ix, -iz, 0.0f64), (-ix, -iz, 90.0), (-ix, iz, 180.0), (ix, iz, 270.0)];
    for (q, (cx, cz, a0)) in corners.iter().enumerate() {
        for k in 0..=C {
            let a = (a0 + 90.0 * k as f64 / C as f64).to_radians();
            let n = [a.cos(), -a.sin()];
            out.push(([cx + n[0] * r, cz + n[1] * r], n));
        }
        let (tx, tz, _) = corners[(q + 1) % 4];
        let a = (a0 + 90.0).to_radians();
        let n = [a.cos(), -a.sin()];
        let m = if q % 2 == 0 { nx } else { nz };
        for k in 1..m {
            let t = k as f64 / m as f64;
            out.push(([cx + (tx - cx) * t + n[0] * r, cz + (tz - cz) * t + n[1] * r], n));
        }
    }
    out
}

const FACES: [(usize, f64, usize, usize); 6] = [(0, 1.0, 1, 2), (0, -1.0, 2, 1), (1, 1.0, 2, 0), (1, -1.0, 0, 2), (2, 1.0, 0, 1), (2, -1.0, 1, 0)];

/// Cojín de caja, como los de un sofá: canto redondo, panza arriba, arrugas junto a las costuras y ribete.
/// `k` = [panza, radio del canto, arrugas, semilla, ribete]
fn cushion(size: V3, k: &[f64]) -> Patch {
    let g = |i: usize, d: f64| k.get(i).copied().unwrap_or(d);
    let (crown, wr, seed, cord) = (g(0, 0.02), g(2, 0.003), g(3, 1.0) as i64, g(4, 0.0));
    let h = [size[0] / 2.0, size[1] / 2.0, size[2] / 2.0];
    let r = g(1, 0.05).min(h[0] * 0.95).min(h[1] * 0.95).min(h[2] * 0.95);
    let inner = [h[0] - r, h[1] - r, h[2] - r];
    let bulge = |p: V3| {
        let u = [(p[0] / h[0]).clamp(-1.0, 1.0), (p[1] / h[1]).clamp(-1.0, 1.0), (p[2] / h[2]).clamp(-1.0, 1.0)];
        let flat = (1.0 - u[0] * u[0]) * (1.0 - u[2] * u[2]);
        let edge = u[0].abs().max(u[2].abs());
        let lid = smooth(0.1, 1.0, u[1].abs());
        crown * (flat * lid + 0.45 * (1.0 - u[1] * u[1]) * (1.0 - lid)) + wr * (noise([p[0] * 5.0, p[1] * 5.0, p[2] * 5.0], seed) * 0.9 - crease([p[0] * 7.0, p[1] * 5.0, p[2] * 7.0], seed + 7) * (0.35 + edge * edge * 1.3))
    };
    let shape = |p: V3, n: V3| {
        const E: f64 = 0.002;
        let d = bulge(p);
        let mut gr = [0.0; 3];
        for a in 0..3 {
            let mut e = [0.0; 3];
            e[a] = E;
            gr[a] = (bulge(add(p, e, 1.0)) - bulge(add(p, e, -1.0))) / (2.0 * E);
        }
        let gn = dot(gr, n);
        (add(p, n, d), unit([n[0] - (gr[0] - gn * n[0]), n[1] - (gr[1] - gn * n[1]), n[2] - (gr[2] - gn * n[2])]))
    };
    // reparto a lo largo de un eje: canto, tramo plano y canto
    const K: usize = 3;
    let steps = |a: usize| -> Vec<(f64, f64)> {
        let m = ((inner[a] * 2.0 / 0.055).ceil() as usize).clamp(1, 20);
        let q = std::f64::consts::FRAC_PI_4;
        let mut v: Vec<(f64, f64)> = (0..K).map(|i| (-inner[a], -(q * (1.0 - i as f64 / K as f64)).tan())).collect();
        v.extend((0..=m).map(|i| (-inner[a] + inner[a] * 2.0 * i as f64 / m as f64, 0.0)));
        v.extend((1..=K).map(|i| (inner[a], (q * i as f64 / K as f64).tan())));
        v
    };
    let mut out = Patch::default();
    for (ax, sg, ua, va) in FACES {
        let (su, sv) = (steps(ua), steps(va));
        let b = out.pos.len() as u32;
        for (cv, tv) in &sv {
            for (cu, tu) in &su {
                let mut n = [0.0; 3];
                n[ax] = sg;
                n[ua] = *tu;
                n[va] = *tv;
                let n = unit(n);
                let mut p = [n[0] * r, n[1] * r, n[2] * r];
                p[ax] += sg * inner[ax];
                p[ua] += cu;
                p[va] += cv;
                let (q, m) = shape(p, n);
                let uv = match ax {
                    1 => [q[0], q[2]],
                    0 => [q[2], q[1]],
                    _ => [q[0], q[1]],
                };
                out.v(q, uv);
                out.nor.push(m);
            }
        }
        let w = su.len() as u32;
        for j in 0..sv.len() as u32 - 1 {
            for i in 0..w - 1 {
                let a = b + j * w + i;
                out.quad(a, a + 1, a + 1 + w, a + w);
            }
        }
    }
    if cord > 0.0 {
        let s = std::f64::consts::FRAC_1_SQRT_2;
        let nx = ((inner[0] * 2.0 / 0.055).ceil() as usize).clamp(1, 20);
        let nz = ((inner[2] * 2.0 / 0.055).ceil() as usize).clamp(1, 20);
        for side in [1.0, -1.0] {
            let path: Vec<(V3, V3)> = outline(h[0], h[2], r, nx, nz)
                .iter()
                .map(|(q, m)| {
                    let n = [m[0] * s, side * s, m[1] * s];
                    let p = [q[0] - m[0] * r * (1.0 - s), side * (inner[1] + r * s), q[1] - m[1] * r * (1.0 - s)];
                    (add(p, n, bulge(p) + cord * 0.3), n)
                })
                .collect();
            out.cord(&path, cord);
        }
    }
    out
}

/// Cojín decorativo o almohada: dos telas cosidas por la orilla, con las esquinas en punta. Grueso en z.
/// `k` = [semilla, hundido de arriba, ribete]
fn throw(size: V3, k: &[f64]) -> Patch {
    let g = |i: usize, d: f64| k.get(i).copied().unwrap_or(d);
    let (seed, chop, cord) = (g(0, 1.0) as i64, g(1, 0.0), g(2, 0.0));
    let h = [size[0] / 2.0, size[1] / 2.0, size[2] / 2.0];
    const N: usize = 20;
    let at = |a: f64, b: f64, side: f64| -> V3 {
        let (u, v) = ((a * std::f64::consts::FRAC_PI_2).sin(), (b * std::f64::consts::FRAC_PI_2).sin());
        let fat = ((1.0 - u.abs().powf(2.3)) * (1.0 - v.abs().powf(2.3))).max(0.0);
        let x = h[0] * u * (1.0 - 0.05 * (1.0 - v * v));
        let mut y = h[1] * v * (1.0 - 0.05 * (1.0 - u * u));
        // golpe en el centro de arriba
        let dent = chop * (-(u / 0.42) * (u / 0.42)).exp() * smooth(0.0, 1.0, v);
        y -= dent * h[1];
        // arrugas que salen de cada esquina
        let (dx, dy) = (h[0] - x.abs(), h[1] - y.abs());
        let far = (dx * dx + dy * dy).sqrt();
        let fan = (dy.atan2(dx) * 11.0 + noise([x * 9.0, y * 9.0, side * 3.0], seed) * 1.6).sin() * (-far / 0.1).exp() * 0.007;
        let w = noise([x * 6.5, y * 6.5, side * 5.0 + 0.5], seed) * 0.1 - crease([x * 6.0, y * 8.0, side * 5.0], seed + 3) * 0.09;
        let z = h[2] * fat.powf(0.5) * (1.0 + w - dent * 0.7) + fan * fat.powf(0.35);
        [x, y, side * z]
    };
    let mut out = Patch::default();
    for side in [1.0, -1.0] {
        let b = out.pos.len() as u32;
        for j in 0..=N {
            for i in 0..=N {
                let p = at(i as f64 / N as f64 * 2.0 - 1.0, j as f64 / N as f64 * 2.0 - 1.0, side);
                out.v(p, [p[0], p[1]]);
            }
        }
        let w = (N + 1) as u32;
        for j in 0..N as u32 {
            for i in 0..N as u32 {
                let a = b + j * w + i;
                if side > 0.0 {
                    out.quad(a, a + 1, a + 1 + w, a + w);
                } else {
                    out.quad(a, a + w, a + 1 + w, a + 1);
                }
            }
        }
    }
    out.smooth_from(0, 0);
    if cord > 0.0 {
        let e = |i: usize| i as f64 / N as f64 * 2.0 - 1.0;
        let mut path = Vec::new();
        for i in 0..N {
            path.push(at(e(i), -1.0, 1.0));
        }
        for i in 0..N {
            path.push(at(1.0, e(i), 1.0));
        }
        for i in (1..=N).rev() {
            path.push(at(e(i), 1.0, 1.0));
        }
        for i in (1..=N).rev() {
            path.push(at(-1.0, e(i), 1.0));
        }
        let path: Vec<(V3, V3)> = path.into_iter().map(|p| (p, unit([p[0], p[1], 0.0]))).collect();
        out.cord(&path, cord);
    }
    out
}

/// Edredón o colcha: cubre un rectángulo a la altura 0 y cae por las orillas con ondas.
/// `size` = [ancho que cubre, esponjado, largo que cubre]; `k` = [caída, semilla, radio del doblez]
fn drape(size: V3, k: &[f64]) -> Patch {
    let g = |i: usize, d: f64| k.get(i).copied().unwrap_or(d);
    let (drop, seed, bend) = (g(0, 0.25), g(1, 1.0) as i64, g(2, 0.045));
    let (hx, hz, puff) = (size[0] / 2.0, size[2] / 2.0, size[1]);
    let (nx, nz) = (((hx * 2.0 / 0.05) as usize).clamp(4, 40), ((hz * 2.0 / 0.05) as usize).clamp(4, 40));
    let rc = 0.07;
    let deep = hx.min(hz);
    // anillos: (hacia adentro desde la orilla, cuánto ha caído, cuánto sale, dobladillo)
    let mut rings: Vec<(f64, f64, f64, bool)> = Vec::new();
    let m = ((deep / 0.055) as usize).max(3);
    for i in 0..=m {
        rings.push((deep * (1.0 - i as f64 / m as f64), 0.0, 0.0, false));
    }
    for i in 1..=4 {
        let a = i as f64 / 4.0 * std::f64::consts::FRAC_PI_2;
        rings.push((0.0, bend * (1.0 - a.cos()), bend * a.sin(), false));
    }
    let f = ((drop - bend).max(0.05) / 0.045).ceil() as usize;
    for i in 1..=f {
        rings.push((0.0, bend + (drop - bend) * i as f64 / f as f64, bend, false));
    }
    rings.push((0.0, drop + 0.008, bend - 0.012, true));
    rings.push((0.0, drop - 0.05, bend - 0.024, true));
    let mut out = Patch::default();
    let n = outline(hx, hz, rc, nx, nz).len();
    for (d, fall, off, _) in &rings {
        let o = outline(hx - d, hz - d, rc - d, nx, nz);
        let mut run = 0.0;
        for i in 0..=n {
            let (q, m) = o[i % n];
            if i > 0 {
                let p = o[i - 1].0;
                run += ((q[0] - p[0]).powi(2) + (q[1] - p[1]).powi(2)).sqrt();
            }
            let _ = run;
            // el ruido depende del punto de la orilla, así cada onda baja derecha
            let wave = noise([q[0] * 8.5, 0.3, q[1] * 8.5], seed) + 0.5 * noise([q[0] * 17.0, fall * 3.0, q[1] * 17.0], seed + 5);
            let hang = (fall / drop).clamp(0.0, 1.0);
            let out_by = off + wave * 0.026 * hang * hang.sqrt() + 0.012 * hang;
            let low = fall * (1.0 + 0.07 * noise([q[0] * 2.2, 5.0, q[1] * 2.2], seed + 9) * hang);
            let full = 1.0 - (1.0 - (d / 0.28).min(1.0)).powi(2);
            let soft = noise([q[0] * 3.4, 1.0, q[1] * 3.4], seed + 1) * 0.22 + noise([q[0] * 8.0, 2.0, q[1] * 8.0], seed + 2) * 0.1;
            let fold = crease([q[0] * 3.1, 3.0, q[1] * 4.3], seed + 3) * 0.3 + crease([q[0] * 9.0, 7.0, q[1] * 6.0], seed + 4) * 0.12;
            let y = puff * (0.35 + 0.65 * full) * (1.0 + (soft - fold) * (1.0 - hang)) - low;
            out.v([q[0] + m[0] * out_by, y, q[1] + m[1] * out_by], [q[0] + m[0] * fall, q[1] + m[1] * fall]);
        }
    }
    let w = (n + 1) as u32;
    for j in 0..rings.len() as u32 - 1 {
        for i in 0..n as u32 {
            let a = j * w + i;
            out.quad(a, a + w, a + w + 1, a + 1);
        }
    }
    out.smooth_from(0, 0);
    out
}

/// Tela echada sobre algo: sigue un camino en el plano xy y mide `size[2]` a lo ancho (z).
/// `size[1]` es el grueso; `k` = [semilla, ondas]
fn cloth(size: V3, path: &[[f64; 5]], k: &[f64]) -> Patch {
    let g = |i: usize, d: f64| k.get(i).copied().unwrap_or(d);
    let (seed, amp) = (g(0, 1.0) as i64, g(1, 0.008));
    let mut out = Patch::default();
    if path.len() < 2 {
        return out;
    }
    // esquinas del camino suavizadas
    let mut p: Vec<[f64; 2]> = path.iter().map(|q| [q[0], q[1]]).collect();
    for _ in 0..3 {
        let mut q = vec![p[0]];
        for i in 0..p.len() - 1 {
            let (a, b) = (p[i], p[i + 1]);
            q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]);
            q.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
        }
        q.push(p[p.len() - 1]);
        p = q;
    }
    // y repartidas cada 3 cm
    let mut acc = vec![0.0];
    for i in 1..p.len() {
        acc.push(acc[i - 1] + ((p[i][0] - p[i - 1][0]).powi(2) + (p[i][1] - p[i - 1][1]).powi(2)).sqrt());
    }
    let total = acc[acc.len() - 1].max(1e-6);
    let ns = ((total / 0.03) as usize).clamp(6, 90);
    let nt = ((size[2] / 0.03) as usize).clamp(6, 60);
    let on = |s: f64| -> [f64; 2] {
        let s = s.clamp(0.0, total);
        let i = acc.partition_point(|a| *a < s).clamp(1, p.len() - 1);
        let t = ((s - acc[i - 1]) / (acc[i] - acc[i - 1]).max(1e-9)).clamp(0.0, 1.0);
        [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t]
    };
    let ease = |i: usize, n: usize| ((i as f64 / n as f64 * 2.0 - 1.0) * std::f64::consts::FRAC_PI_2).sin() * 0.35 + (i as f64 / n as f64 * 2.0 - 1.0) * 0.65;
    for side in [1.0, -1.0] {
        let b = out.pos.len() as u32;
        for i in 0..=ns {
            let u = ease(i, ns);
            let s = (u + 1.0) / 2.0 * total;
            let (a, c) = (on(s - 0.01), on(s + 0.01));
            // el camino va de izquierda a derecha: «afuera» es arriba
            let n = unit([-(c[1] - a[1]), c[0] - a[0], 0.0]);
            let q = on(s);
            for j in 0..=nt {
                let v = ease(j, nt);
                let z = size[2] / 2.0 * v * (1.0 + 0.04 * noise([s * 4.0, 0.0, 9.0], seed));
                let rim = ((1.0 - u.abs().powi(14)) * (1.0 - v.abs().powi(14))).max(0.0).sqrt();
                let lift = amp * (0.9 + noise([z * 11.0, s * 2.2, 1.0], seed) + 0.5 * noise([z * 23.0, s * 5.0, 4.0], seed + 1)).max(0.0);
                out.v(add([q[0], q[1], z], n, lift + size[1] / 2.0 + side * size[1] / 2.0 * rim), [z, s]);
            }
        }
        let w = (nt + 1) as u32;
        for i in 0..ns as u32 {
            for j in 0..nt as u32 {
                let a = b + i * w + j;
                if side > 0.0 {
                    out.quad(a, a + 1, a + 1 + w, a + w);
                } else {
                    out.quad(a, a + w, a + 1 + w, a + 1);
                }
            }
        }
    }
    out.smooth_from(0, 0);
    out
}

thread_local! {
    static MADE: RefCell<HashMap<Vec<i64>, Rc<Patch>>> = RefCell::new(HashMap::new());
}

/// la forma pedida, hecha ahora o guardada de antes; None si el nombre no es de una pieza blanda
pub fn shape(kind: &str, size: V3, prof: &[[f64; 5]], k: &[f64]) -> Option<Rc<Patch>> {
    let id = match kind {
        "cushion" => 1,
        "throw" => 2,
        "drape" => 3,
        "cloth" => 4,
        _ => return None,
    };
    let mut key = vec![id];
    let q = |v: f64| (v * 1e4).round() as i64;
    key.extend(size.iter().chain(k.iter()).chain(prof.iter().flatten()).map(|v| q(*v)));
    let hit = MADE.with(|m| m.borrow().get(&key).cloned());
    if hit.is_some() {
        return hit;
    }
    let made = Rc::new(match id {
        1 => cushion(size, k),
        2 => throw(size, k),
        3 => drape(size, k),
        _ => cloth(size, prof, k),
    });
    MADE.with(|m| {
        let mut m = m.borrow_mut();
        // al estirar un mueble con el mouse salen muchas medidas de paso
        if m.len() > 400 {
            m.clear();
        }
        m.insert(key, made.clone());
    });
    Some(made)
}
