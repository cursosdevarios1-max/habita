//! Geometría fusionada para la escena 3D.
//!
//! La escena dibujaba cada muro, marco, celosía y pieza de mueble como una malla aparte: cientos de
//! llamadas de dibujo por cuadro, multiplicadas por cada lámpara que proyecta sombra. Aquí el motor
//! arma todo ya fusionado por material, en coordenadas de mundo, con UV en metros.
use crate::geom::wall_dir;
use crate::model::{Opening, Wall};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Default)]
pub struct Group {
    pub key: u32,
    pub pos: Vec<f32>,
    pub nor: Vec<f32>,
    pub uv: Vec<f32>,
    pub idx: Vec<u32>,
    /// muebles: (dueño, primer triángulo, triángulos), para saber cuál se tocó al hacer clic.
    /// obra: (índice del muro, primer vértice, vértices), para bajar cada muro por su cuenta en la GPU
    pub owners: Vec<u32>,
}

#[derive(Default)]
pub struct MeshSet {
    pub groups: Vec<Group>,
    pub extras: String,
}

impl MeshSet {
    fn group(&mut self, key: u32) -> &mut Group {
        if let Some(i) = self.groups.iter().position(|g| g.key == key) {
            return &mut self.groups[i];
        }
        self.groups.push(Group { key, ..Default::default() });
        self.groups.last_mut().unwrap()
    }
}

pub type V3 = [f64; 3];

/// Transformación rígida: rotación (por filas) y traslación.
#[derive(Clone, Copy)]
pub struct Xf {
    m: [f64; 9],
    t: V3,
}

impl Xf {
    pub fn identity() -> Xf {
        Xf { m: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0], t: [0.0; 3] }
    }
    pub fn translate(t: V3) -> Xf {
        Xf { t, ..Xf::identity() }
    }
    /// rotación sobre Y con la misma convención que three.js
    pub fn rot_y(a: f64) -> Xf {
        let (s, c) = a.sin_cos();
        Xf { m: [c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c], t: [0.0; 3] }
    }
    /// ángulos de Euler en orden XYZ, como three.js
    pub fn euler(r: V3) -> Xf {
        let (b, a) = r[0].sin_cos();
        let (d, c) = r[1].sin_cos();
        let (f, e) = r[2].sin_cos();
        Xf {
            m: [c * e, -c * f, d, a * f + b * e * d, a * e - b * f * d, -b * c, b * f - a * e * d, b * e + a * f * d, a * c],
            t: [0.0; 3],
        }
    }
    pub fn dir(&self, v: V3) -> V3 {
        let m = &self.m;
        [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]
    }
    pub fn point(&self, v: V3) -> V3 {
        let d = self.dir(v);
        [d[0] + self.t[0], d[1] + self.t[1], d[2] + self.t[2]]
    }
    /// self ∘ child: primero el hijo, luego esta
    pub fn then(&self, child: &Xf) -> Xf {
        let (a, b) = (&self.m, &child.m);
        let mut m = [0.0; 9];
        for r in 0..3 {
            for c in 0..3 {
                m[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
            }
        }
        Xf { m, t: self.point(child.t) }
    }
    pub fn at(&self, t: V3) -> Xf {
        self.then(&Xf::translate(t))
    }
}

/// Cómo se reparte la textura sobre la pieza: tamaño de una repetición en metros y si lleva veta.
#[derive(Clone, Copy)]
pub struct Tex {
    pub tile: f64,
    pub grain: bool,
}

pub const PLAIN: Tex = Tex { tile: 1.0, grain: false };

fn sign(x: f64) -> f64 {
    if x > 0.0 {
        1.0
    } else if x < 0.0 {
        -1.0
    } else {
        0.0
    }
}

fn norm(v: V3) -> V3 {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if l < 1e-12 {
        [0.0, 1.0, 0.0]
    } else {
        [v[0] / l, v[1] / l, v[2] / l]
    }
}

struct Sink<'a> {
    g: &'a mut Group,
    xf: Xf,
    tex: Tex,
    off: [f64; 2],
}

impl<'a> Sink<'a> {
    fn new(g: &'a mut Group, xf: Xf, tex: Tex) -> Sink<'a> {
        // desfase por pieza: dos tablones vecinos no repiten la misma veta
        let off = [xf.t[0] * 0.613 + xf.t[1] * 0.371, xf.t[2] * 0.613 + xf.t[1] * 0.371];
        Sink { g, xf, tex, off }
    }
    fn base(&self) -> u32 {
        (self.g.pos.len() / 3) as u32
    }
    /// vértice en coordenadas de la pieza; `face` es el eje dominante de la cara (0 x, 1 y, 2 z)
    fn vert(&mut self, p: V3, n: V3, face: usize, size: V3) {
        let w = self.xf.point(p);
        let wn = self.xf.dir(n);
        self.g.pos.extend_from_slice(&[w[0] as f32, w[1] as f32, w[2] as f32]);
        self.g.nor.extend_from_slice(&[wn[0] as f32, wn[1] as f32, wn[2] as f32]);
        let (mut u, mut v, du, dv) = match face {
            1 => (p[0], p[2], size[0], size[2]),
            0 => (p[2], p[1], size[2], size[1]),
            _ => (p[0], p[1], size[0], size[1]),
        };
        if self.tex.grain && dv > du * 1.5 {
            std::mem::swap(&mut u, &mut v);
        }
        self.g.uv.push((u / self.tex.tile + self.off[0]) as f32);
        self.g.uv.push((v / self.tex.tile + self.off[1]) as f32);
    }
    fn quad(&mut self, a: u32, b: u32, c: u32, d: u32) {
        self.g.idx.extend_from_slice(&[a, b, c, a, c, d]);
    }
}

/// las seis caras: (eje normal, signo, eje u, eje v) con u × v = normal
const FACES: [(usize, f64, usize, usize); 6] = [(0, 1.0, 1, 2), (0, -1.0, 2, 1), (1, 1.0, 2, 0), (1, -1.0, 0, 2), (2, 1.0, 0, 1), (2, -1.0, 1, 0)];

/// Caja centrada. `cells` > 1 la redondea con radio `radius` (misma construcción que RoundedBoxGeometry).
pub fn push_box(g: &mut Group, xf: Xf, size: V3, tex: Tex, cells: usize, radius: f64) {
    let mut s = Sink::new(g, xf, tex);
    let half = [size[0] / 2.0, size[1] / 2.0, size[2] / 2.0];
    let r = radius.min(half[0]).min(half[1]).min(half[2]);
    if cells <= 1 || r < 0.002 {
        for (ax, sg, ua, va) in FACES {
            let b = s.base();
            let mut n = [0.0; 3];
            n[ax] = sg;
            for (su, sv) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
                let mut p = [0.0; 3];
                p[ax] = sg * half[ax];
                p[ua] = su * half[ua];
                p[va] = sv * half[va];
                s.vert(p, n, ax, size);
            }
            s.quad(b, b + 1, b + 2, b + 3);
        }
        return;
    }
    let n = cells;
    let hs = 0.5 / n as f64;
    let inner = [half[0] - r, half[1] - r, half[2] - r];
    for (ax, sg, ua, va) in FACES {
        let b = s.base();
        for j in 0..=n {
            for i in 0..=n {
                // punto del cubo unitario; la celda central es la parte plana y las demás, el canto
                let mut q = [0.0; 3];
                q[ax] = sg * 0.5;
                q[ua] = -0.5 + i as f64 / n as f64;
                q[va] = -0.5 + j as f64 / n as f64;
                let nn = norm([q[0] - sign(q[0]) * hs, q[1] - sign(q[1]) * hs, q[2] - sign(q[2]) * hs]);
                let p = [inner[0] * sign(q[0]) + nn[0] * r, inner[1] * sign(q[1]) + nn[1] * r, inner[2] * sign(q[2]) + nn[2] * r];
                s.vert(p, nn, ax, size);
            }
        }
        let w = (n + 1) as u32;
        for j in 0..n as u32 {
            for i in 0..n as u32 {
                let a = b + j * w + i;
                s.quad(a, a + 1, a + 1 + w, a + w);
            }
        }
    }
}

/// Cilindro vertical centrado: radios en x/z y alto en y.
pub fn push_cyl(g: &mut Group, xf: Xf, size: V3, tex: Tex) {
    const N: usize = 18;
    let mut s = Sink::new(g, xf, tex);
    let (rx, h, rz) = (size[0], size[1], size[2]);
    let b = s.base();
    for i in 0..=N {
        let a = i as f64 / N as f64 * std::f64::consts::TAU;
        let (sn, cs) = a.sin_cos();
        for y in [-0.5, 0.5] {
            let w = s.xf.point([sn * rx, y * h, cs * rz]);
            let wn = s.xf.dir(norm([sn / rx.max(1e-6), 0.0, cs / rz.max(1e-6)]));
            s.g.pos.extend_from_slice(&[w[0] as f32, w[1] as f32, w[2] as f32]);
            s.g.nor.extend_from_slice(&[wn[0] as f32, wn[1] as f32, wn[2] as f32]);
            s.g.uv.push((a * rx / s.tex.tile + s.off[0]) as f32);
            s.g.uv.push((y * h / s.tex.tile + s.off[1]) as f32);
        }
    }
    for i in 0..N as u32 {
        let a = b + i * 2;
        s.quad(a, a + 2, a + 3, a + 1);
    }
    for (y, up) in [(0.5, true), (-0.5, false)] {
        let c = s.base();
        let n = [0.0, if up { 1.0 } else { -1.0 }, 0.0];
        s.vert([0.0, y * h, 0.0], n, 1, size);
        for i in 0..=N {
            let a = i as f64 / N as f64 * std::f64::consts::TAU;
            s.vert([a.sin() * rx, y * h, a.cos() * rz], n, 1, size);
        }
        for i in 0..N as u32 {
            if up {
                s.g.idx.extend_from_slice(&[c, c + 1 + i, c + 2 + i]);
            } else {
                s.g.idx.extend_from_slice(&[c, c + 2 + i, c + 1 + i]);
            }
        }
    }
}

/// Elipsoide centrado con semiejes `size`.
pub fn push_sphere(g: &mut Group, xf: Xf, size: V3, tex: Tex) {
    const NU: usize = 16;
    const NV: usize = 10;
    let s = Sink::new(g, xf, tex);
    let b = s.base();
    for j in 0..=NV {
        let th = j as f64 / NV as f64 * std::f64::consts::PI;
        for i in 0..=NU {
            let ph = i as f64 / NU as f64 * std::f64::consts::TAU;
            let d = [th.sin() * ph.sin(), th.cos(), th.sin() * ph.cos()];
            let w = s.xf.point([d[0] * size[0], d[1] * size[1], d[2] * size[2]]);
            let wn = s.xf.dir(norm([d[0] / size[0].max(1e-6), d[1] / size[1].max(1e-6), d[2] / size[2].max(1e-6)]));
            s.g.pos.extend_from_slice(&[w[0] as f32, w[1] as f32, w[2] as f32]);
            s.g.nor.extend_from_slice(&[wn[0] as f32, wn[1] as f32, wn[2] as f32]);
            s.g.uv.push((ph * size[0] / s.tex.tile + s.off[0]) as f32);
            s.g.uv.push((-th * size[1] / s.tex.tile + s.off[1]) as f32);
        }
    }
    let w = (NU + 1) as u32;
    for j in 0..NV as u32 {
        for i in 0..NU as u32 {
            let a = b + j * w + i;
            s.g.idx.extend_from_slice(&[a, a + w, a + w + 1, a, a + w + 1, a + 1]);
        }
    }
}

/// Cojín: caja inflada (superelipsoide) centrada. `size` son las medidas completas; con el exponente 3.6 las caras
/// quedan abombadas y las orillas suaves, como un relleno de espuma con funda.
pub fn push_pillow(g: &mut Group, xf: Xf, size: V3, tex: Tex) {
    const N: usize = 9;
    const E: f64 = 3.6;
    let mut s = Sink::new(g, xf, tex);
    let half = [size[0] / 2.0, size[1] / 2.0, size[2] / 2.0];
    for (ax, sg, ua, va) in FACES {
        let b = s.base();
        for j in 0..=N {
            for i in 0..=N {
                let mut q = [0.0; 3];
                q[ax] = sg;
                // más puntos cerca de las orillas, que es donde curva
                let f = |k: usize| ((k as f64 / N as f64 - 0.5) * std::f64::consts::FRAC_PI_2).tan();
                q[ua] = f(i);
                q[va] = f(j);
                let l = (q[0].abs().powf(E) + q[1].abs().powf(E) + q[2].abs().powf(E)).powf(1.0 / E);
                let u = [q[0] / l, q[1] / l, q[2] / l];
                let p = [u[0] * half[0], u[1] * half[1], u[2] * half[2]];
                let gr = |k: usize| sign(u[k]) * u[k].abs().powf(E - 1.0) / half[k].max(1e-6);
                let n = norm([gr(0), gr(1), gr(2)]);
                s.vert(p, n, ax, size);
            }
        }
        let w = (N + 1) as u32;
        for j in 0..N as u32 {
            for i in 0..N as u32 {
                let a = b + j * w + i;
                s.quad(a, a + 1, a + 1 + w, a + w);
            }
        }
    }
}

/// Pieza torneada: anillos apilados que se unen con una piel suave. Cada anillo es
/// [altura, medio ancho, medio fondo, corrimiento en z, exponente]; con exponente 2 es una elipse y con más se
/// acerca a un rectángulo de esquinas redondas. Si el perfil sube por fuera y baja por dentro, queda hueca.
pub fn push_loft(g: &mut Group, xf: Xf, prof: &[[f64; 5]], tex: Tex) {
    const N: usize = 44;
    if prof.len() < 2 {
        return;
    }
    let at = |r: &[f64; 5], k: usize| -> V3 {
        let t = k as f64 / N as f64 * std::f64::consts::TAU;
        let e = 2.0 / r[4].max(0.5);
        let (c, s) = (t.cos(), t.sin());
        [r[1] * sign(c) * c.abs().powf(e), r[0], r[3] + r[2] * sign(s) * s.abs().powf(e)]
    };
    let d = |a: V3, b: V3| [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let mut s = Sink::new(g, xf, tex);
    let size = [1.0, 1.0, 1.0];
    let b = s.base();
    let m = prof.len();
    for i in 0..m {
        for k in 0..=N {
            let k = k % N;
            let p = at(&prof[i], k);
            let u = d(at(&prof[i], (k + N - 1) % N), at(&prof[i], (k + 1) % N));
            let v = d(at(&prof[i.saturating_sub(1)], k), at(&prof[(i + 1).min(m - 1)], k));
            let n = [v[1] * u[2] - v[2] * u[1], v[2] * u[0] - v[0] * u[2], v[0] * u[1] - v[1] * u[0]];
            let l = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
            let n = if l > 1e-9 { [n[0] / l, n[1] / l, n[2] / l] } else { [0.0, 1.0, 0.0] };
            let ax = if n[1].abs() > 0.7 { 1 } else if n[0].abs() > n[2].abs() { 0 } else { 2 };
            s.vert(p, n, ax, size);
        }
    }
    let w = (N + 1) as u32;
    for i in 0..(m - 1) as u32 {
        for k in 0..N as u32 {
            let a = b + i * w + k;
            s.quad(a, a + w, a + w + 1, a + 1);
        }
    }
    // tapas en los extremos
    for (i, up) in [(0usize, -1.0), (m - 1, 1.0)] {
        if prof[i][1] < 1e-4 {
            continue;
        }
        let c = s.base();
        s.vert([0.0, prof[i][0], prof[i][3]], [0.0, up, 0.0], 1, size);
        for k in 0..=N {
            s.vert(at(&prof[i], k % N), [0.0, up, 0.0], 1, size);
        }
        for k in 1..=N as u32 {
            let t = if up > 0.0 { [c, c + k + 1, c + k] } else { [c, c + k, c + k + 1] };
            s.g.idx.extend_from_slice(&t);
        }
    }
}

/// Pieza blanda ya calculada: solo se coloca.
fn push_patch(g: &mut Group, xf: Xf, p: &crate::soft::Patch, tex: Tex) {
    let s = Sink::new(g, xf, tex);
    let b = s.base();
    for ((q, n), uv) in p.pos.iter().zip(&p.nor).zip(&p.uv) {
        let w = s.xf.point(*q);
        let wn = s.xf.dir(*n);
        s.g.pos.extend_from_slice(&[w[0] as f32, w[1] as f32, w[2] as f32]);
        s.g.nor.extend_from_slice(&[wn[0] as f32, wn[1] as f32, wn[2] as f32]);
        s.g.uv.extend_from_slice(&[(uv[0] / tex.tile + s.off[0]) as f32, (uv[1] / tex.tile + s.off[1]) as f32]);
    }
    s.g.idx.extend(p.idx.iter().map(|i| i + b));
}

// ---------- muebles ----------

#[derive(Deserialize)]
pub struct FPart {
    /// box | cyl | sphere | pillow | loft, o una pieza de `soft`
    pub s: String,
    pub size: V3,
    pub pos: V3,
    #[serde(default)]
    pub rot: Option<V3>,
    /// anillos de una pieza torneada
    #[serde(default)]
    pub prof: Vec<[f64; 5]>,
    /// ajustes de una pieza blanda
    #[serde(default)]
    pub k: Vec<f64>,
    /// grupo de material que decide la interfaz
    pub mat: u32,
    #[serde(default)]
    pub soft: bool,
    #[serde(default)]
    pub tile: f64,
    #[serde(default)]
    pub grain: bool,
}

#[derive(Deserialize)]
pub struct FItem {
    pub x: f64,
    pub y: f64,
    /// grados, como en el plano
    pub rot: f64,
    #[serde(default)]
    pub lift: f64,
    pub parts: Vec<FPart>,
}

#[derive(Deserialize)]
pub struct FurnReq {
    pub items: Vec<FItem>,
}

pub fn furniture(req: &FurnReq) -> MeshSet {
    let mut out = MeshSet::default();
    for (ii, it) in req.items.iter().enumerate() {
        let base = Xf::translate([it.x, it.lift, it.y]).then(&Xf::rot_y(-it.rot.to_radians()));
        for p in &it.parts {
            let mut xf = base.at(p.pos);
            if let Some(r) = p.rot {
                xf = xf.then(&Xf::euler(r));
            }
            let tex = Tex { tile: if p.tile > 0.0 { p.tile } else { 1.0 }, grain: p.grain };
            let g = out.group(p.mat);
            let t0 = (g.idx.len() / 3) as u32;
            match p.s.as_str() {
                "cyl" => push_cyl(g, xf, p.size, tex),
                "sphere" => push_sphere(g, xf, p.size, tex),
                "pillow" => push_pillow(g, xf, p.size, tex),
                "loft" => push_loft(g, xf, &p.prof, tex),
                _ => if let Some(made) = crate::soft::shape(&p.s, p.size, &p.prof, &p.k) {
                    push_patch(g, xf, &made, tex);
                } else {
                    let min = p.size[0].min(p.size[1]).min(p.size[2]);
                    if p.soft {
                        push_box(g, xf, p.size, tex, 5, (min * 0.42).min(0.055));
                    } else {
                        push_box(g, xf, p.size, tex, 3, (min * 0.3).min(0.009));
                    }
                }
            }
            let t1 = (g.idx.len() / 3) as u32;
            // tramos contiguos del mismo mueble se juntan
            let n = g.owners.len();
            if n >= 3 && g.owners[n - 3] == ii as u32 && g.owners[n - 2] + g.owners[n - 1] == t0 {
                g.owners[n - 1] += t1 - t0;
            } else {
                g.owners.extend_from_slice(&[ii as u32, t0, t1 - t0]);
            }
        }
    }
    out
}

// ---------- muros, vanos y fachada ----------

pub const K_WALL: u32 = 0;
pub const K_CAP: u32 = 1;
pub const K_SKIRT: u32 = 2;
pub const K_FRAME: u32 = 3;
pub const K_DOOR: u32 = 4;
pub const K_SLAT: u32 = 5;
pub const K_CANOPY: u32 = 6;
pub const K_GLASS: u32 = 7;
pub const K_GARAGE: u32 = 8;
/// revestimientos de fachada
pub const K_STONE: u32 = 9;
pub const K_BOARD: u32 = 10;

#[derive(Deserialize)]
pub struct ShellReq {
    pub walls: Vec<Wall>,
    pub openings: Vec<Opening>,
    /// altura con la que se dibuja cada muro (completo, a media altura o recortado)
    #[serde(default)]
    pub heights: HashMap<String, f64>,
    /// de qué lado queda el exterior: -1, 0 (sin fachada) o 1
    #[serde(default)]
    pub out: HashMap<String, i32>,
    #[serde(default)]
    pub doors_open: bool,
    /// tapas de corte en todos los muros: la escena los baja en la GPU y la tapa cubre el corte
    #[serde(default)]
    pub caps: bool,
    /// revestimiento exterior por muro: «stone» o «board»
    #[serde(default)]
    pub clad: HashMap<String, String>,
    #[serde(default)]
    pub stucco: f64,
    #[serde(default)]
    pub wood: f64,
}

#[derive(Serialize, Default)]
struct Extras {
    /// plafones bajo las marquesinas: [x, y, z]
    lights: Vec<[f64; 3]>,
    curtains: Vec<Curtain>,
}

#[derive(Serialize)]
struct Curtain {
    x: f64,
    y: f64,
    z: f64,
    rot: f64,
    w: f64,
    h: f64,
}

struct Piece {
    x0: f64,
    x1: f64,
    y0: f64,
    y1: f64,
}

fn wall_pieces(l: f64, t: f64, ops: &[&Opening], h: f64) -> Vec<Piece> {
    let e = t / 2.0;
    let mut out = Vec::new();
    let mut sorted: Vec<&&Opening> = ops.iter().collect();
    sorted.sort_by(|a, b| a.pos.partial_cmp(&b.pos).unwrap_or(std::cmp::Ordering::Equal));
    let mut cur = -e;
    for o in sorted {
        let a = (o.pos - o.w / 2.0).max(0.0);
        let b = (o.pos + o.w / 2.0).min(l);
        if a > cur {
            out.push(Piece { x0: cur, x1: a, y0: 0.0, y1: h });
        }
        if o.sill > 0.01 {
            out.push(Piece { x0: a, x1: b, y0: 0.0, y1: o.sill.min(h) });
        }
        let top = o.sill + o.h;
        if top < h - 0.01 {
            out.push(Piece { x0: a, x1: b, y0: top, y1: h });
        }
        cur = cur.max(b);
    }
    if l + e > cur {
        out.push(Piece { x0: cur, x1: l + e, y0: 0.0, y1: h });
    }
    out.retain(|p| p.x1 - p.x0 > 0.001 && p.y1 - p.y0 > 0.001);
    out
}

/// anota en cada grupo los vértices nuevos como del muro `next - 1`; `done` lleva (clave, vértices ya anotados)
fn tag_walls(out: &mut MeshSet, next: u32, done: &mut Vec<(u32, u32)>) {
    for g in &mut out.groups {
        let n = (g.pos.len() / 3) as u32;
        let i = done.iter().position(|d| d.0 == g.key).unwrap_or_else(|| {
            done.push((g.key, 0));
            done.len() - 1
        });
        let from = done[i].1;
        if n > from && next > 0 {
            g.owners.extend_from_slice(&[next - 1, from, n - from]);
            done[i].1 = n;
        }
    }
}

pub fn shell(req: &ShellReq) -> MeshSet {
    let mut out = MeshSet::default();
    let mut ex = Extras::default();
    let stucco = Tex { tile: if req.stucco > 0.0 { req.stucco } else { 1.0 }, grain: false };
    let wood = Tex { tile: if req.wood > 0.0 { req.wood } else { 1.0 }, grain: true };
    let mut done: Vec<(u32, u32)> = Vec::new();
    for (wi, wall) in req.walls.iter().enumerate() {
        // lo que agregó el muro anterior queda a su nombre
        tag_walls(&mut out, wi as u32, &mut done);
        let (_, _, l) = wall_dir(wall);
        if l < 1e-6 {
            continue;
        }
        let ang = (wall.b.y - wall.a.y).atan2(wall.b.x - wall.a.x);
        let base = Xf::translate([wall.a.x, 0.0, wall.a.y]).then(&Xf::rot_y(-ang));
        let ops: Vec<&Opening> = req.openings.iter().filter(|o| o.wall == wall.id).collect();
        let h = req.heights.get(&wall.id).copied().unwrap_or(wall.h);
        let cut = h < wall.h - 0.01;
        let side = req.out.get(&wall.id).copied().unwrap_or(0) as f64;
        let t = wall.t;
        let none: Vec<&Opening> = Vec::new();
        let pieces = wall_pieces(l, t, if h > 0.5 { &ops } else { &none }, h);
        for p in &pieces {
            push_box(out.group(K_WALL), base.at([(p.x0 + p.x1) / 2.0, (p.y0 + p.y1) / 2.0, 0.0]), [p.x1 - p.x0, p.y1 - p.y0, t], stucco, 1, 0.0);
        }
        if cut || req.caps {
            push_box(out.group(K_CAP), base.at([l / 2.0, h + 0.004, 0.0]), [l + t, 0.008, t + if req.caps { 0.034 } else { 0.002 }], PLAIN, 1, 0.0);
        }
        // piedra o tablón por fuera, con los mismos vanos que el muro
        let clad = match req.clad.get(&wall.id).map(|s| s.as_str()) {
            Some("stone") => Some((K_STONE, Tex { tile: 1.0, grain: false }, 0.05)),
            Some("board") => Some((K_BOARD, Tex { tile: 1.0, grain: false }, 0.035)),
            _ => None,
        };
        if let (Some((key, tex, d)), true) = (clad, side != 0.0 && !cut) {
            for p in &pieces {
                // y solo en las puntas del muro se alarga, para que las esquinas cierren
                let x0 = if p.x0 < -t / 2.0 + 0.001 { p.x0 - d } else { p.x0 };
                let x1 = if p.x1 > l + t / 2.0 - 0.001 { p.x1 + d } else { p.x1 };
                let c = base.at([(x0 + x1) / 2.0, (p.y0 + p.y1) / 2.0, side * (t / 2.0 + d / 2.0)]);
                let g = out.group(key);
                let v0 = g.uv.len();
                push_box(g, c, [x1 - x0, p.y1 - p.y0, d], tex, 1, 0.0);
                // UV continuas a lo largo del muro: las hiladas no se cortan entre una pieza y la de al lado
                let off = [c.t[0] * 0.613 + c.t[1] * 0.371, c.t[2] * 0.613 + c.t[1] * 0.371];
                for k in (v0..g.uv.len()).step_by(2) {
                    g.uv[k] += ((x0 + x1) / 2.0 - off[0]) as f32;
                    g.uv[k + 1] += ((p.y0 + p.y1) / 2.0 - off[1]) as f32;
                }
            }
        }
        if h <= 0.5 {
            continue;
        }
        // zoclo a ambos lados, interrumpido en las puertas
        for p in pieces.iter().filter(|p| p.y0 == 0.0 && p.y1 > 0.3) {
            push_box(out.group(K_SKIRT), base.at([(p.x0 + p.x1) / 2.0, 0.045, 0.0]), [p.x1 - p.x0, 0.09, t + 0.024], PLAIN, 1, 0.0);
        }
        let skin = clad.map_or(0.0, |c| c.2);
        // fachada: celosía de madera junto a los vanos y marquesina sobre la entrada
        if side != 0.0 && !cut {
            let taken: Vec<(f64, f64)> = ops.iter().map(|o| (o.pos - o.w / 2.0 - 0.02, o.pos + o.w / 2.0 + 0.02)).collect();
            let free = |x: f64| x > 0.12 && x < l - 0.12 && !taken.iter().any(|(a, b)| x > *a && x < *b);
            let mut slats: Vec<f64> = Vec::new();
            for o in &ops {
                let door = o.kind == "door";
                if !(door || (o.kind == "window" && o.w >= 1.0)) {
                    continue;
                }
                let band = if door { 0.5 } else { (o.w * 0.4).min(0.8) };
                for sgn in [-1.0, 1.0] {
                    let mut d = 0.07;
                    while d < band {
                        let x = o.pos + sgn * (o.w / 2.0 + d);
                        if free(x) && !slats.iter().any(|q| (q - x).abs() < 0.06) {
                            slats.push(x);
                        }
                        d += 0.085;
                    }
                }
                if door {
                    let c = base.at([o.pos, (o.sill + o.h + 0.22).min(wall.h - 0.08), side * (t / 2.0 + 0.7)]);
                    push_box(out.group(K_CANOPY), c, [o.w + 1.5, 0.1, 1.4], stucco, 1, 0.0);
                    ex.lights.push(c.point([0.0, -0.055, 0.1 * side]));
                }
            }
            for x in slats {
                push_box(out.group(K_SLAT), base.at([x, h / 2.0, side * (t / 2.0 + skin + 0.022)]), [0.045, h - 0.02, 0.04], wood, 1, 0.0);
            }
        }
        for o in &ops {
            let top = (o.sill + o.h).min(h);
            let hh = top - o.sill;
            if hh < 0.15 {
                continue;
            }
            let cy = o.sill + hh / 2.0;
            match o.kind.as_str() {
                "window" => {
                    let w = base.at([o.pos, cy, 0.0]);
                    push_box(out.group(K_GLASS), w, [o.w, hh, 0.02], PLAIN, 1, 0.0);
                    let f = out.group(K_FRAME);
                    push_box(f, w.at([0.0, -hh / 2.0 + 0.025, 0.0]), [o.w, 0.05, t + 0.03], PLAIN, 1, 0.0);
                    if !cut {
                        push_box(f, w.at([0.0, hh / 2.0 - 0.025, 0.0]), [o.w, 0.05, 0.06], PLAIN, 1, 0.0);
                    }
                    push_box(f, w.at([-o.w / 2.0 + 0.025, 0.0, 0.0]), [0.05, hh, 0.06], PLAIN, 1, 0.0);
                    push_box(f, w.at([o.w / 2.0 - 0.025, 0.0, 0.0]), [0.05, hh, 0.06], PLAIN, 1, 0.0);
                    // un manguete cada ~1.2 m
                    let n = ((o.w / 1.2).round() as i32).max(1);
                    for k in 1..n {
                        push_box(f, w.at([-o.w / 2.0 + o.w * k as f64 / n as f64, 0.0, 0.0]), [0.04, hh, 0.05], PLAIN, 1, 0.0);
                    }
                    // cortinas recogidas a los lados de los ventanales, del lado de adentro
                    if side != 0.0 && !cut && o.sill < 0.05 && o.w >= 1.6 {
                        let cw = (o.w * 0.2).min(0.7);
                        for sgn in [-1.0, 1.0] {
                            let p = w.point([sgn * (o.w / 2.0 - cw / 2.0 - 0.04), 0.0, -side * (t / 2.0 + 0.1)]);
                            ex.curtains.push(Curtain { x: p[0], y: p[1], z: p[2], rot: -ang, w: cw, h: hh - 0.07 });
                        }
                    }
                }
                "door" => {
                    let d = base.at([o.pos - o.w / 2.0, 0.0, 0.0]);
                    let g = out.group(K_DOOR);
                    push_box(g, d.at([0.0175, hh / 2.0, 0.0]), [0.035, hh, t + 0.03], wood, 1, 0.0);
                    push_box(g, d.at([o.w - 0.0175, hh / 2.0, 0.0]), [0.035, hh, t + 0.03], wood, 1, 0.0);
                    if !cut {
                        push_box(g, d.at([o.w / 2.0, hh - 0.0175, 0.0]), [o.w, 0.035, t + 0.03], wood, 1, 0.0);
                    }
                    let sgn = if o.flip { -1.0 } else { 1.0 };
                    let leaf = d.at([0.04, 0.0, 0.0]).then(&Xf::rot_y(if req.doors_open { -sgn * 1.35 } else { 0.0 }));
                    push_box(g, leaf.at([(o.w - 0.08) / 2.0, (hh - 0.04) / 2.0, 0.0]), [o.w - 0.085, hh - 0.045, 0.042], wood, 1, 0.0);
                    // manija pasante
                    let handle = leaf.at([o.w - 0.19, 1.0, 0.0]).then(&Xf::euler([std::f64::consts::FRAC_PI_2, 0.0, 0.0]));
                    push_cyl(out.group(K_FRAME), handle, [0.018, 0.12, 0.018], PLAIN);
                }
                "garage" if !req.doors_open => {
                    push_box(out.group(K_GARAGE), base.at([o.pos, hh / 2.0, 0.0]), [o.w, hh, 0.05], PLAIN, 1, 0.0);
                }
                _ => {}
            }
        }
    }
    tag_walls(&mut out, req.walls.len() as u32, &mut done);
    out.extras = serde_json::to_string(&ex).unwrap_or_else(|_| "{}".into());
    out
}

// ---------- mapas de relieve ----------

/// Mapa de normales a partir de la luminancia de una imagen RGBA que se repite: lo oscuro queda hundido.
pub fn normal_map(rgba: &[u8], w: usize, h: usize, strength: f32) -> Vec<u8> {
    let n = w * h;
    if rgba.len() < n * 4 || n == 0 {
        return Vec::new();
    }
    let mut lum = vec![0f32; n];
    for i in 0..n {
        lum[i] = (rgba[i * 4] as f32 * 0.299 + rgba[i * 4 + 1] as f32 * 0.587 + rgba[i * 4 + 2] as f32 * 0.114) / 255.0;
    }
    let mut out = vec![255u8; n * 4];
    for y in 0..h {
        let (ym, yp) = (((y + h - 1) % h) * w, ((y + 1) % h) * w);
        let yc = y * w;
        for x in 0..w {
            let (xm, xp) = ((x + w - 1) % w, (x + 1) % w);
            // Sobel; la imagen tiene la y hacia abajo y la textura la v hacia arriba
            let dx = (lum[yc + xp] - lum[yc + xm]) * 2.0 + lum[ym + xp] - lum[ym + xm] + lum[yp + xp] - lum[yp + xm];
            let dy = (lum[yp + x] - lum[ym + x]) * 2.0 + lum[yp + xm] - lum[ym + xm] + lum[yp + xp] - lum[ym + xp];
            let (nx, ny) = (-dx * strength, dy * strength);
            let l = (nx * nx + ny * ny + 1.0).sqrt();
            let i = (yc + x) * 4;
            out[i] = ((nx / l * 0.5 + 0.5) * 255.0).round() as u8;
            out[i + 1] = ((ny / l * 0.5 + 0.5) * 255.0).round() as u8;
            out[i + 2] = (1.0 / l * 127.5 + 127.5).round() as u8;
        }
    }
    out
}
