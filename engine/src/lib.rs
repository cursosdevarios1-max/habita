//! Motor de Habita: geometría de planos, evaluación de diseño y generación de propuestas.
pub mod arrange;
pub mod bake;
pub mod detect;
pub mod evaluate;
pub mod geom;
pub mod glaze;
pub mod grid;
pub mod house;
pub mod mesh;
pub mod model;
pub mod path;
pub mod rooms;
pub mod shape;
mod soft;

use wasm_bindgen::prelude::*;

fn err(e: impl std::fmt::Display) -> String {
    format!("{{\"error\":{}}}", serde_json::to_string(&e.to_string()).unwrap_or_else(|_| "\"error\"".into()))
}

/// Cuartos cerrados de un plano. Entrada y salida en JSON.
#[wasm_bindgen]
pub fn rooms_json(plan: &str) -> String {
    match serde_json::from_str::<model::Plan>(plan) {
        Ok(p) => serde_json::to_string(&rooms::detect_rooms(&p)).unwrap_or_else(err),
        Err(e) => err(e),
    }
}

#[derive(serde::Deserialize)]
struct EvalReq {
    plan: model::Plan,
    #[serde(default)]
    uses: Vec<String>,
}

#[wasm_bindgen]
pub fn evaluate_json(req: &str) -> String {
    match serde_json::from_str::<EvalReq>(req) {
        Ok(r) => serde_json::to_string(&evaluate::evaluate(&r.plan, &r.uses)).unwrap_or_else(err),
        Err(e) => err(e),
    }
}

#[wasm_bindgen]
pub fn arrange_json(req: &str) -> String {
    match serde_json::from_str::<arrange::ArrangeReq>(req) {
        Ok(r) => serde_json::to_string(&arrange::arrange(&r)).unwrap_or_else(err),
        Err(e) => err(e),
    }
}

#[wasm_bindgen]
pub fn house_json(req: &str) -> String {
    match serde_json::from_str::<house::HouseReq>(req) {
        Ok(r) => serde_json::to_string(&house::generate(&r)).unwrap_or_else(err),
        Err(e) => err(e),
    }
}

/// Cuadrilátero a partir de sus cuatro lados y un ángulo o una diagonal.
#[wasm_bindgen]
pub fn quad_json(req: &str) -> String {
    match serde_json::from_str::<shape::QuadReq>(req) {
        Ok(r) => serde_json::to_string(&shape::solve_quad(&r)).unwrap_or_else(err),
        Err(e) => err(e),
    }
}

#[derive(serde::Deserialize)]
struct InscribedReq {
    poly: Vec<model::P>,
    #[serde(default)]
    margin: f64,
}

/// El mayor rectángulo construible dentro de un terreno convexo.
#[wasm_bindgen]
pub fn inscribed_json(req: &str) -> String {
    match serde_json::from_str::<InscribedReq>(req) {
        Ok(r) => match shape::inscribed_rect(&r.poly, r.margin) {
            Some(rect) => serde_json::to_string(&rect).unwrap_or_else(err),
            None => err("no cabe un rectángulo"),
        },
        Err(e) => err(e),
    }
}

/// Geometría fusionada por material, lista para subir a la GPU. Cada grupo se lee por índice.
#[wasm_bindgen]
pub struct Meshes {
    set: mesh::MeshSet,
}

#[wasm_bindgen]
impl Meshes {
    pub fn len(&self) -> usize {
        self.set.groups.len()
    }
    pub fn key(&self, i: usize) -> u32 {
        self.set.groups[i].key
    }
    pub fn positions(&self, i: usize) -> Vec<f32> {
        self.set.groups[i].pos.clone()
    }
    pub fn normals(&self, i: usize) -> Vec<f32> {
        self.set.groups[i].nor.clone()
    }
    pub fn uvs(&self, i: usize) -> Vec<f32> {
        self.set.groups[i].uv.clone()
    }
    pub fn indices(&self, i: usize) -> Vec<u32> {
        self.set.groups[i].idx.clone()
    }
    /// tríos (dueño, primer triángulo, cuántos)
    pub fn owners(&self, i: usize) -> Vec<u32> {
        self.set.groups[i].owners.clone()
    }
    pub fn extras(&self) -> String {
        self.set.extras.clone()
    }
}

/// Muros, vanos, marcos, zoclos y fachada de un plano, fusionados por material.
#[wasm_bindgen]
pub fn shell_mesh(req: &str) -> Meshes {
    match serde_json::from_str::<mesh::ShellReq>(req) {
        Ok(r) => Meshes { set: mesh::shell(&r) },
        Err(e) => Meshes { set: mesh::MeshSet { groups: vec![], extras: err(e) } },
    }
}

/// Todos los muebles fusionados por material.
#[wasm_bindgen]
pub fn furniture_mesh(req: &str) -> Meshes {
    match serde_json::from_str::<mesh::FurnReq>(req) {
        Ok(r) => Meshes { set: mesh::furniture(&r) },
        Err(e) => Meshes { set: mesh::MeshSet { groups: vec![], extras: err(e) } },
    }
}

/// Mapa de normales (RGBA) a partir de la luminancia de una imagen RGBA.
#[wasm_bindgen]
pub fn normal_map(rgba: &[u8], w: usize, h: usize, strength: f32) -> Vec<u8> {
    mesh::normal_map(rgba, w, h, strength)
}

/// Convierte las ventanas de fachada en ventanales de piso a techo. Devuelve {plan, changed}.
#[wasm_bindgen]
pub fn glaze_json(plan: &str) -> String {
    match serde_json::from_str::<model::Plan>(plan) {
        Ok(p) => {
            let (plan, changed) = glaze::glaze(&p);
            serde_json::json!({ "plan": plan, "changed": changed }).to_string()
        }
        Err(e) => err(e),
    }
}

#[wasm_bindgen]
pub fn tour_json(plan: &str) -> String {
    match serde_json::from_str::<model::Plan>(plan) {
        Ok(p) => serde_json::to_string(&path::tour(&p)).unwrap_or_else(err),
        Err(e) => err(e),
    }
}

#[wasm_bindgen]
pub fn detect_walls_json(rgba: &[u8], w: u32, h: u32, thr: u8, scale: f64, real_width: f64, height: f64) -> String {
    serde_json::to_string(&detect::detect_walls(rgba, w as usize, h as usize, thr, scale, real_width, height)).unwrap_or_else(err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use model::*;

    fn wall(id: &str, ax: f64, ay: f64, bx: f64, by: f64) -> Wall {
        Wall { id: id.into(), a: P { x: ax, y: ay }, b: P { x: bx, y: by }, t: 0.12, h: 2.6 }
    }
    fn item(id: &str, kind: &str, w: f64, d: f64, h: f64) -> Item {
        Item { id: id.into(), kind: kind.into(), name: kind.into(), x: 0.0, y: 0.0, rot: 0.0, w, d, h }
    }

    fn room_plan() -> Plan {
        Plan {
            walls: vec![wall("a", 0.0, 0.0, 4.0, 0.0), wall("b", 4.0, 0.0, 4.0, 3.5), wall("c", 4.0, 3.5, 0.0, 3.5), wall("d", 0.0, 3.5, 0.0, 0.0)],
            openings: vec![
                Opening { id: "o1".into(), wall: "c".into(), kind: "door".into(), pos: 0.7, w: 0.8, h: 2.1, sill: 0.0, flip: false },
                Opening { id: "o2".into(), wall: "a".into(), kind: "window".into(), pos: 2.0, w: 1.4, h: 1.2, sill: 0.9, flip: false },
            ],
            items: vec![],
            labels: vec![],
            north: None,
        }
    }

    #[test]
    fn irregular_shapes() {
        use geom::dist;
        // el terreno del ejemplo: frente 10, derecha 12, fondo 8, izquierda 11
        for (sides, angle) in [([10.0, 12.0, 8.0, 11.0], 90.0), ([3.0, 2.0, 4.0, 2.3], 90.0), ([4.0, 3.5, 4.0, 3.5], 90.0), ([6.0, 5.0, 7.0, 4.0], 75.0)] {
            let r = shape::solve_quad(&shape::QuadReq { sides, angle: Some(angle), diagonal: None });
            assert!(r.ok, "{:?}: {}", sides, r.error);
            assert!(!r.adjusted, "{:?} cierra a {angle}°", sides);
            for k in 0..4 {
                let l = dist(r.pts[k], r.pts[(k + 1) % 4]);
                assert!((l - sides[k]).abs() < 1e-6, "lado {k} de {:?}: {l}", sides);
            }
            assert!(shape::is_convex(&r.pts));
            assert!((shape::corners(&r.pts)[0] - angle).abs() < 1e-6);
            // el frente queda abajo y horizontal
            assert!((r.pts[0].y - r.pts[1].y).abs() < 1e-9 && r.pts[0].y > r.pts[3].y);
            assert!(r.pts.iter().all(|q| q.x > -1e-9 && q.y > -1e-9));
        }
        // un rectángulo exacto
        let r = shape::solve_quad(&shape::QuadReq { sides: [4.0, 3.5, 4.0, 3.5], angle: Some(90.0), diagonal: None });
        assert!((r.area - 14.0).abs() < 1e-6);
        // con diagonal en vez de ángulo: 3‑4‑5 da 90°
        let r = shape::solve_quad(&shape::QuadReq { sides: [3.0, 4.0, 3.0, 4.0], angle: None, diagonal: Some(5.0) });
        assert!(r.ok && (r.angle - 90.0).abs() < 1e-6 && (r.area - 12.0).abs() < 1e-6);
        // un ángulo que no cierra se corrige al más cercano posible, y se avisa
        let r = shape::solve_quad(&shape::QuadReq { sides: [8.0, 3.0, 4.0, 5.0], angle: Some(90.0), diagonal: None });
        assert!(r.ok && r.adjusted && r.angle < 60.0, "{} {}", r.angle, r.error);
        assert!((dist(r.pts[1], r.pts[2]) - 3.0).abs() < 1e-6 && (dist(r.pts[2], r.pts[3]) - 4.0).abs() < 1e-6);
        // lados imposibles
        let r = shape::solve_quad(&shape::QuadReq { sides: [20.0, 3.0, 4.0, 5.0], angle: None, diagonal: None });
        assert!(!r.ok && !r.error.is_empty());

        // rectángulo construible: en un rectángulo es él mismo; en el terreno irregular cabe dentro
        let sq = [geom::p(0.0, 0.0), geom::p(8.0, 0.0), geom::p(8.0, 6.0), geom::p(0.0, 6.0)];
        let b = shape::inscribed_rect(&sq, 0.0).unwrap();
        assert!((b.w - 8.0).abs() < 0.051 && (b.d - 6.0).abs() < 0.051, "{:?}", b);
        let lot = shape::solve_quad(&shape::QuadReq { sides: [10.0, 12.0, 8.0, 11.0], angle: Some(90.0), diagonal: None });
        let b = shape::inscribed_rect(&lot.pts, 0.0).unwrap();
        assert!(b.w * b.d > 0.75 * lot.area && b.w * b.d < lot.area, "{:?} de {}", b, lot.area);
        for (x, y) in [(b.x, b.y), (b.x + b.w, b.y), (b.x + b.w, b.y + b.d), (b.x, b.y + b.d)] {
            let c = geom::p(x + (b.x + b.w / 2.0 - x) * 1e-4, y + (b.y + b.d / 2.0 - y) * 1e-4);
            assert!(geom::point_in_poly(c, &lot.pts));
        }
        // y ahí sí se puede generar una casa
        let res = house::generate(&house::HouseReq { width: b.w, depth: b.d, bedrooms: 2, bathrooms: 1, office: false, laundry: false, garage: false, height: 2.7, variant: 0 });
        assert!(res.ok, "{}", res.error);
    }

    #[test]
    fn light_power_and_sun() {
        let item = |id: &str, kind: &str, x: f64, y: f64, w: f64, d: f64| Item { id: id.into(), kind: kind.into(), name: kind.into(), x, y, rot: 0.0, w, d, h: 0.75 };
        // cuarto de 4 × 3.5 con ventana arriba (muro «a») y contacto en la esquina de abajo a la derecha
        let mut plan = room_plan();
        plan.items = vec![item("d", "desk", 0.8, 0.5, 1.2, 0.6), item("o", "outlet", 3.85, 3.0, 0.15, 0.06), item("l", "ceiling_light", 3.2, 2.8, 0.4, 0.4)];
        let rep = evaluate::evaluate(&plan, &[]);
        assert!(rep.issues.iter().any(|i| i.code == "outlet_far"), "el escritorio queda lejos del contacto");
        assert!(rep.issues.iter().any(|i| i.code == "dim"), "y lejos del foco");
        assert!(!rep.empty);
        // contactos y focos no estorban ni cuentan como muebles
        assert!(!rep.issues.iter().any(|i| i.sev == "bad"), "{:?}", rep.issues.iter().map(|i| &i.msg).collect::<Vec<_>>());
        let only = Plan { items: plan.items[1..].to_vec(), ..plan.clone() };
        assert!(evaluate::evaluate(&only, &[]).empty);
        // junto al contacto ya no hay aviso
        plan.items[0].x = 3.2;
        plan.items[0].y = 3.1;
        let rep = evaluate::evaluate(&plan, &[]);
        assert!(!rep.issues.iter().any(|i| i.code == "outlet_far" || i.code == "dim"));
        assert!(rep.issues.iter().any(|i| i.code == "outlet"));

        // la ventana está en el muro de arriba: si arriba es el poniente, el escritorio pegado a ella lo resiente
        plan.items[0].x = 2.0;
        plan.items[0].y = 0.5;
        plan.north = Some(270.0);
        assert!(evaluate::evaluate(&plan, &[]).issues.iter().any(|i| i.code == "desk_west"));
        plan.north = Some(0.0);
        assert!(!evaluate::evaluate(&plan, &[]).issues.iter().any(|i| i.code == "desk_west"));

        // el acomodo automático acerca el escritorio al contacto declarado
        let room = vec![geom::p(0.0, 0.0), geom::p(4.0, 0.0), geom::p(4.0, 3.5), geom::p(0.0, 3.5)];
        let place = vec![item("d", "desk", 0.0, 0.0, 1.2, 0.6)];
        let mut base = room_plan();
        base.openings.retain(|o| o.kind == "door");
        let far = |outlet: Option<(f64, f64)>| {
            let mut pl = base.clone();
            if let Some((x, y)) = outlet {
                pl.items.push(item("o", "outlet", x, y, 0.15, 0.06));
            }
            let res = arrange::arrange(&arrange::ArrangeReq { plan: pl, room: room.clone(), place: place.clone(), seed: 0, avoid_edges: vec![] });
            let d = res.items.iter().find(|i| i.id == "d").expect("se coloca");
            (d.x, d.y)
        };
        let a = far(Some((0.1, 1.2)));
        let b = far(Some((3.9, 1.2)));
        assert!(a.0 < 2.0 && b.0 > 2.0, "el escritorio sigue al contacto: {:?} {:?}", a, b);
    }

    #[test]
    fn glaze_makes_floor_to_ceiling() {
        let mut plan = room_plan();
        // una división a 2.9 m: el ventanal no debe cruzarla
        plan.walls.push(wall("e", 2.9, 0.0, 2.9, 3.5));
        plan.openings[1].pos = 1.4;
        let (g, n) = glaze::glaze(&plan);
        assert_eq!(n, 1);
        let w = g.openings.iter().find(|o| o.id == "o2").unwrap();
        assert!(w.sill < 0.01 && (w.h - 2.3).abs() < 0.01, "{:?}", w);
        assert!(w.w >= 1.4 && w.pos + w.w / 2.0 <= 2.9 - 0.3, "{:?}", w);
        // la puerta no se toca y repetirlo no cambia nada
        assert_eq!(g.openings[0].h, 2.1);
        assert_eq!(glaze::glaze(&g).1, 0);
    }

    #[test]
    fn shell_and_furniture_meshes() {
        let plan = room_plan();
        let req = mesh::ShellReq {
            walls: plan.walls.clone(),
            openings: plan.openings.clone(),
            heights: Default::default(),
            out: [("a".to_string(), -1), ("c".to_string(), 1)].into_iter().collect(),
            doors_open: false,
            caps: false,
            clad: Default::default(),
            stucco: 0.9,
            wood: 0.7,
        };
        let m = mesh::shell(&req);
        let get = |k: u32| m.groups.iter().find(|g| g.key == k).expect("grupo");
        // 4 muros: dos enteros y dos partidos por su vano
        let wall = get(mesh::K_WALL);
        assert_eq!(wall.pos.len() / 3, wall.nor.len() / 3);
        assert_eq!(wall.pos.len() / 3, wall.uv.len() / 2);
        assert!(wall.idx.iter().all(|i| (*i as usize) < wall.pos.len() / 3));
        // el muro «a» (2.6 de alto, ventana 1.4 con antepecho 0.9 y alto 1.2): izquierda, derecha, antepecho y dintel
        assert_eq!(wall.idx.len() / 36, 2 + 4 + 3);
        assert_eq!(get(mesh::K_GLASS).idx.len() / 36, 1);
        assert!(m.groups.iter().any(|g| g.key == mesh::K_SLAT), "la fachada lleva celosía");
        assert!(m.extras.contains("lights"));
        // todo queda dentro de la huella del cuarto (más voladizos) y con normales unitarias
        for g in &m.groups {
            for v in g.pos.chunks(3) {
                assert!(v[0] > -2.0 && v[0] < 6.0 && v[2] > -2.0 && v[2] < 5.5 && v[1] > -0.01 && v[1] < 2.7, "{:?}", v);
            }
            for n in g.nor.chunks(3) {
                let l = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt();
                assert!((l - 1.0).abs() < 1e-3);
            }
        }
        // muro recortado: solo el murete y su tapa
        let mut low = req;
        low.heights.insert("a".into(), 0.12);
        let m2 = mesh::shell(&low);
        assert!(m2.groups.iter().any(|g| g.key == mesh::K_CAP));
        assert_eq!(m2.groups.iter().find(|g| g.key == mesh::K_GLASS).map(|g| g.idx.len()).unwrap_or(0), 0);

        let part = |s: &str, mat: u32, soft: bool| mesh::FPart { s: s.into(), size: [0.6, 0.4, 0.5], pos: [0.0, 0.2, 0.0], rot: None, k: vec![], prof: vec![], mat, soft, tile: 0.2, grain: false };
        let item = |x: f64| mesh::FItem { x, y: 1.0, rot: 90.0, lift: 0.005, parts: vec![part("box", 1, true), part("cyl", 2, false), part("box", 1, false)] };
        let f = mesh::furniture(&mesh::FurnReq { items: vec![item(1.0), item(3.0)] });
        assert_eq!(f.groups.len(), 2);
        let g1 = f.groups.iter().find(|g| g.key == 1).unwrap();
        // dos muebles, cada uno con un tramo propio de triángulos, sin huecos
        assert_eq!(g1.owners.len(), 6);
        assert_eq!(g1.owners[1] + g1.owners[2], g1.owners[4]);
        assert_eq!((g1.owners[4] + g1.owners[5]) as usize, g1.idx.len() / 3);
        // el segundo mueble está 2 m más allá en x
        let (a, b): (Vec<f32>, Vec<f32>) = (g1.pos.chunks(3).take(10).map(|v| v[0]).collect(), g1.pos.chunks(3).skip(g1.pos.len() / 6).take(10).map(|v| v[0]).collect());
        for (p, q) in a.iter().zip(b.iter()) {
            assert!((q - p - 2.0).abs() < 1e-4);
        }

        // relieve: una imagen lisa da la normal recta; un escalón, una normal inclinada
        let flat = vec![128u8; 8 * 8 * 4];
        let n = mesh::normal_map(&flat, 8, 8, 2.0);
        assert_eq!(&n[0..4], &[128, 128, 255, 255]);
        let mut step = flat.clone();
        for y in 0..8 {
            for x in 4..8 {
                step[(y * 8 + x) * 4] = 255;
                step[(y * 8 + x) * 4 + 1] = 255;
                step[(y * 8 + x) * 4 + 2] = 255;
            }
        }
        let n = mesh::normal_map(&step, 8, 8, 2.0);
        assert!(n[(3 * 8 + 4) * 4] < 100, "sube hacia +x: la normal mira a -x");
    }

    #[test]
    fn two_rooms() {
        let mut plan = room_plan();
        plan.walls.push(wall("e", 2.0, 0.0, 2.0, 3.5));
        let r = rooms::detect_rooms(&plan);
        assert_eq!(r.len(), 2, "{:?}", r);
        assert!((r[0].area - 7.0).abs() < 0.01);
    }

    #[test]
    fn arrange_and_evaluate() {
        let plan = room_plan();
        let rooms = rooms::detect_rooms(&plan);
        assert_eq!(rooms.len(), 1);
        let place = vec![
            item("bed", "bed_double", 1.4, 1.9, 0.5),
            item("n1", "nightstand", 0.45, 0.4, 0.5),
            item("ward", "wardrobe", 1.5, 0.6, 2.1),
            item("desk", "desk", 1.2, 0.6, 0.75),
            item("ch", "office_chair", 0.6, 0.6, 1.1),
            item("tv", "tv_stand", 1.2, 0.4, 0.5),
        ];
        for seed in 0..3 {
            let req = arrange::ArrangeReq { plan: plan.clone(), room: rooms[0].poly.clone(), place: place.clone(), seed, avoid_edges: vec![] };
            let res = arrange::arrange(&req);
            println!("seed {} unplaced {:?} edge {}", seed, res.unplaced, res.primary_edge);
            for i in &res.items {
                println!("  {:12} x={:.2} y={:.2} rot={:.0}", i.kind, i.x, i.y, i.rot);
            }
            assert!(res.items.len() >= 5, "pocos muebles colocados");
            let mut p2 = plan.clone();
            p2.items = res.items;
            let rep = evaluate::evaluate(&p2, &["sleep".into(), "work".into()]);
            println!("  score {} {}", rep.score, rep.grade);
            for i in &rep.issues {
                println!("   [{}] {}", i.sev, i.msg);
            }
            assert!(rep.score >= 70.0);
        }
    }

    #[test]
    fn houses() {
        for (w, d, b, ba) in [(10.0, 9.0, 2, 1), (12.0, 10.0, 3, 2), (7.0, 6.0, 1, 1), (8.0, 15.0, 3, 2), (15.0, 8.0, 4, 3)] {
            for variant in 0..4 {
                let req = house::HouseReq { width: w, depth: d, bedrooms: b, bathrooms: ba, office: variant == 1, laundry: false, garage: variant == 2, variant, height: 2.6 };
                let res = house::generate(&req);
                assert!(res.ok, "{}x{} {}r: {}", w, d, b, res.error);
                let rooms = rooms::detect_rooms(&res.plan);
                println!("{}x{} b{} v{} «{}»: {} rects, {} cuartos, {} muros, {} vanos", w, d, b, variant, res.layout, res.rects.len(), rooms.len(), res.plan.walls.len(), res.plan.openings.len());
                assert_eq!(rooms.len(), res.rects.len(), "cuartos detectados != rectángulos");
                let t = path::tour(&res.plan);
                assert_eq!(t.stops.len(), rooms.len(), "el recorrido no alcanza todos los cuartos");
            }
        }
    }

    #[test]
    fn detect() {
        // plano sintético: rectángulo de 400x300 px con muro de 8 px y una puerta
        let (w, h) = (500usize, 400usize);
        let mut img = vec![255u8; w * h * 4];
        let mut rect = |x0: usize, y0: usize, x1: usize, y1: usize| {
            for y in y0..y1 {
                for x in x0..x1 {
                    let i = (y * w + x) * 4;
                    img[i] = 20;
                    img[i + 1] = 20;
                    img[i + 2] = 20;
                }
            }
        };
        rect(50, 50, 450, 58);
        rect(50, 342, 200, 350);
        rect(280, 342, 450, 350); // hueco de 80 px = 0.8 m
        rect(50, 50, 58, 350);
        rect(442, 50, 450, 350);
        rect(250, 50, 256, 350);
        let res = detect::detect_walls(&img, w, h, 128, 0.01, 0.0, 2.6);
        println!("{} muros, {} vanos", res.walls.len(), res.openings.len());
        for wl in &res.walls {
            println!("  ({:.2},{:.2})-({:.2},{:.2}) t={:.2}", wl.a.x, wl.a.y, wl.b.x, wl.b.y, wl.t);
        }
        let plan = Plan { walls: res.walls, openings: res.openings, items: vec![], labels: vec![], north: None };
        assert_eq!(rooms::detect_rooms(&plan).len(), 2);
        assert_eq!(plan.openings.len(), 1);
    }

    #[test]
    fn walls_are_tagged_and_clad() {
        let plan = room_plan();
        let req = mesh::ShellReq {
            walls: plan.walls.clone(),
            openings: plan.openings.clone(),
            heights: Default::default(),
            out: [("a".to_string(), -1)].into_iter().collect(),
            doors_open: false,
            caps: true,
            clad: [("a".to_string(), "stone".to_string())].into_iter().collect(),
            stucco: 0.9,
            wood: 0.7,
        };
        let m = mesh::shell(&req);
        for g in &m.groups {
            // los tramos cubren todos los vértices, en orden y sin huecos
            let mut at = 0;
            for o in g.owners.chunks(3) {
                assert_eq!(o[1], at, "grupo {}", g.key);
                assert!((o[0] as usize) < plan.walls.len());
                at += o[2];
            }
            assert_eq!(at as usize, g.pos.len() / 3, "grupo {}", g.key);
        }
        let get = |k: u32| m.groups.iter().find(|g| g.key == k).expect("grupo");
        assert_eq!(get(mesh::K_CAP).idx.len() / 36, 4);
        // la piedra va por fuera del muro «a» (hacia -y del plano) y no tapa la ventana de 1.3 a 2.7
        let st = get(mesh::K_STONE);
        assert_eq!(st.idx.len() / 36, 4);
        for v in st.pos.chunks(3) {
            assert!(v[2] < -0.059 && v[2] > -0.12, "z {}", v[2]);
            if v[1] > 1.0 && v[1] < 2.0 {
                assert!(v[0] < 1.301 || v[0] > 2.699, "x {}", v[0]);
            }
        }
    }

    #[test]
    fn pillow_is_closed_and_faces_out() {
        let req = mesh::FurnReq {
            items: vec![mesh::FItem {
                x: 0.0, y: 0.0, rot: 0.0, lift: 0.0,
                parts: vec![mesh::FPart { s: "pillow".into(), size: [0.6, 0.2, 0.5], pos: [0.0, 0.0, 0.0], rot: None, prof: vec![], k: vec![], mat: 0, soft: true, tile: 1.0, grain: false }],
            }],
        };
        let m = mesh::furniture(&req);
        let g = &m.groups[0];
        for (v, n) in g.pos.chunks(3).zip(g.nor.chunks(3)) {
            assert!(v[0].abs() < 0.3001 && v[1].abs() < 0.1001 && v[2].abs() < 0.2501);
            assert!(v[0] * n[0] + v[1] * n[1] + v[2] * n[2] > 0.0);
        }
        // y los triángulos miran hacia el mismo lado que sus normales
        for t in g.idx.chunks(3) {
            let p = |i: u32| [g.pos[i as usize * 3], g.pos[i as usize * 3 + 1], g.pos[i as usize * 3 + 2]];
            let (a, b, c) = (p(t[0]), p(t[1]), p(t[2]));
            let (u, w) = ([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
            let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
            assert!(n[0] * a[0] + n[1] * a[1] + n[2] * a[2] > 0.0);
        }
    }

    #[test]
    fn soft_shapes_face_out_and_keep_their_size() {
        let path = [[-0.5, -0.3, 0.0, 0.0, 0.0], [-0.5, 0.0, 0.0, 0.0, 0.0], [0.5, 0.0, 0.0, 0.0, 0.0], [0.5, -0.3, 0.0, 0.0, 0.0]];
        for (kind, size, k, closed, lim) in [
            ("cushion", [0.7, 0.2, 0.8], vec![0.03, 0.05, 0.004, 3.0, 0.005], true, [0.39, 0.15, 0.44]),
            ("throw", [0.5, 0.5, 0.18], vec![2.0, 0.2, 0.004], true, [0.26, 0.26, 0.12]),
            ("cloth", [0.0, 0.012, 0.5], vec![4.0, 0.01], true, [0.55, 0.36, 0.29]),
            ("drape", [1.6, 0.08, 1.5], vec![0.3, 5.0, 0.045], false, [0.93, 0.4, 0.88]),
        ] {
            let m = soft::shape(kind, size, &path, &k).unwrap();
            let (mut vol, mut bad) = (0.0, 0);
            for p in &m.pos {
                assert!((0..3).all(|a| p[a].is_finite() && p[a].abs() < lim[a]), "{kind} se sale: {p:?}");
            }
            assert!(m.nor.iter().all(|n| ((n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt() - 1.0).abs() < 1e-6));
            assert_eq!((m.pos.len(), m.pos.len()), (m.nor.len(), m.uv.len()));
            for t in m.idx.chunks(3) {
                let (a, b, c) = (m.pos[t[0] as usize], m.pos[t[1] as usize], m.pos[t[2] as usize]);
                let (u, w) = ([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
                let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
                vol += (n[0] * a[0] + n[1] * a[1] + n[2] * a[2]) / 6.0;
                let q = m.nor[t[0] as usize];
                bad += (n[0] * q[0] + n[1] * q[1] + n[2] * q[2] < -1e-9) as usize;
            }
            assert!(bad * 50 < m.idx.len() / 3, "{kind}: {bad} caras al revés de {}", m.idx.len() / 3);
            if closed {
                assert!(vol > 0.0, "{kind}: volumen {vol}");
            }
            println!("{kind}: {} triángulos, volumen {vol:.4}", m.idx.len() / 3);
        }
    }

    #[test]
    fn loft_faces_out_and_encloses_its_volume() {
        // un cilindro de radio 0.2 y alto 0.5
        let mut g = mesh::Group::default();
        mesh::push_loft(&mut g, mesh::Xf::translate([0.0; 3]), &[[0.0, 0.2, 0.2, 0.0, 2.0], [0.5, 0.2, 0.2, 0.0, 2.0]], mesh::Tex { tile: 1.0, grain: false });
        let mut vol = 0.0f64;
        for t in g.idx.chunks(3) {
            let p = |i: u32| [g.pos[i as usize * 3] as f64, g.pos[i as usize * 3 + 1] as f64, g.pos[i as usize * 3 + 2] as f64];
            let (a, b, c) = (p(t[0]), p(t[1]), p(t[2]));
            vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6.0;
        }
        let want = std::f64::consts::PI * 0.04 * 0.5;
        assert!((vol / want - 1.0).abs() < 0.02, "{vol} {want}");
    }

    #[test]
    fn tour_keeps_away_from_walls() {
        use geom::*;
        // dos cuartos con una puerta en medio
        let plan = Plan {
            walls: vec![wall("a", 0.0, 0.0, 8.0, 0.0), wall("b", 8.0, 0.0, 8.0, 4.0), wall("c", 8.0, 4.0, 0.0, 4.0), wall("d", 0.0, 4.0, 0.0, 0.0), wall("m", 4.0, 0.0, 4.0, 4.0)],
            openings: vec![Opening { id: "p".into(), wall: "m".into(), kind: "door".into(), pos: 0.8, w: 0.9, h: 2.1, sill: 0.0, flip: false }],
            items: vec![],
            labels: vec![],
            north: None,
        };
        let t = path::tour(&plan);
        assert_eq!(t.stops.len(), 2);
        for s in t.points.windows(2) {
            for k in 0..=40 {
                let q = add(s[0], mul(sub(s[1], s[0]), k as f64 / 40.0));
                for w in &plan.walls {
                    let (_, d) = project(q, w.a, w.b);
                    // al cruzar el muro de en medio, que sea por la puerta y lejos de sus marcos
                    if w.id == "m" && d < 0.3 {
                        assert!((q.y - 0.8).abs() < 0.2, "cruza en y = {}", q.y);
                    } else {
                        assert!(d > 0.3, "a {d} m del muro {}", w.id);
                    }
                }
            }
        }
    }
}
