use crate::geom::*;
use crate::grid::*;
use crate::model::*;
use crate::rooms::detect_rooms;
use serde::Serialize;

#[derive(Serialize, Clone)]
pub struct Issue {
    pub sev: String,
    pub code: String,
    pub msg: String,
    pub tip: String,
    pub items: Vec<String>,
    pub room: String,
}

#[derive(Serialize)]
pub struct RoomScore {
    pub id: String,
    pub name: String,
    pub score: f64,
    pub free: f64,
    pub items: usize,
}

#[derive(Serialize)]
pub struct Report {
    pub score: f64,
    pub grade: String,
    pub empty: bool,
    pub free: f64,
    pub issues: Vec<Issue>,
    pub rooms: Vec<RoomScore>,
}

pub struct Op {
    pub c: P,
    pub u: P,
    pub n: P,
    pub w: f64,
    pub t: f64,
    pub sill: f64,
    pub passage: bool,
    pub kind: String,
}

pub fn openings_info(plan: &Plan) -> Vec<Op> {
    let mut out = Vec::new();
    for o in &plan.openings {
        if let Some(w) = plan.walls.iter().find(|w| w.id == o.wall) {
            let (u, n, _) = wall_dir(w);
            out.push(Op {
                c: add(w.a, mul(u, o.pos)),
                u,
                n,
                w: o.w,
                t: w.t,
                // frente a un ventanal solo cuentan los muebles altos
                sill: crate::glaze::block_sill(o.sill, o.h),
                passage: is_passage(&o.kind),
                kind: o.kind.clone(),
            });
        }
    }
    out
}

/// Hacia qué rumbo da cada ventana exterior: (centro, 'N' | 'E' | 'S' | 'W'). Vacío si el plano no trae norte.
pub fn window_facing(plan: &Plan, inside: &dyn Fn(P) -> bool) -> Vec<(P, char)> {
    let Some(north) = plan.north else { return Vec::new() };
    let mut out = Vec::new();
    for o in &plan.openings {
        if o.kind != "window" {
            continue;
        }
        let Some(w) = plan.walls.iter().find(|w| w.id == o.wall) else { continue };
        let (u, n, _) = wall_dir(w);
        let c = add(w.a, mul(u, o.pos));
        let (ia, ib) = (inside(add(c, mul(n, w.t / 2.0 + 0.3))), inside(add(c, mul(n, -(w.t / 2.0 + 0.3)))));
        if ia == ib {
            continue;
        }
        let dir = if ia { mul(n, -1.0) } else { n };
        // rumbo: 0 es la parte de arriba del plano, creciendo en el sentido del reloj
        let b = (north + dir.x.atan2(-dir.y).to_degrees()).rem_euclid(360.0);
        let side = if !(45.0..315.0).contains(&b) {
            'N'
        } else if b < 135.0 {
            'E'
        } else if b < 225.0 {
            'S'
        } else {
            'W'
        };
        out.push((c, side));
    }
    out
}

fn nm(it: &Item) -> String {
    if it.name.is_empty() {
        it.kind.clone()
    } else {
        it.name.clone()
    }
}

pub fn exempt(a: &str, b: &str) -> bool {
    let seat = |g: &str| g == "chair" || g == "ochair";
    let top = |g: &str| g == "table" || g == "desk" || g == "island" || g == "counter";
    (seat(a) && top(b)) || (seat(b) && top(a))
}

fn issue(sev: &str, code: &str, msg: String, tip: &str, items: Vec<String>, room: String) -> Issue {
    Issue { sev: sev.into(), code: code.into(), msg, tip: tip.into(), items, room }
}

pub fn evaluate(plan: &Plan, uses: &[String]) -> Report {
    let rooms = detect_rooms(plan);
    let items = &plan.items;
    let n = items.len();
    let infos: Vec<KindInfo> = items.iter().map(|i| kind_info(&i.kind)).collect();
    let room_of: Vec<Option<usize>> = items
        .iter()
        .map(|it| rooms.iter().position(|r| point_in_poly(p(it.x, it.y), &r.poly)))
        .collect();
    let rid = |i: usize| -> String { room_of[i].map(|r| rooms[r].id.clone()).unwrap_or_default() };
    let mut issues: Vec<Issue> = Vec::new();
    let ops = openings_info(plan);

    let mut wall_full: Vec<[P; 4]> = Vec::new();
    let mut wall_open: Vec<[P; 4]> = Vec::new();
    for w in &plan.walls {
        let l = dist(w.a, w.b);
        if l < 0.02 {
            continue;
        }
        wall_full.push(wall_quad(w, 0.0, l, 0.0));
        for (s0, s1) in wall_solids(plan, w, false, 0.0) {
            wall_open.push(wall_quad(w, s0, s1, 0.0));
        }
    }
    let wall_face_dist = |q: P| -> f64 {
        let mut m = f64::MAX;
        for w in &plan.walls {
            let (_, d) = project(q, w.a, w.b);
            m = m.min(d - w.t / 2.0);
        }
        m
    };

    // 1. fuera del espacio / atraviesa muros
    for i in 0..n {
        if infos[i].flat {
            continue;
        }
        let q = item_quad(&items[i], -0.04);
        if wall_open.iter().any(|wq| convex_overlap(&q, wq)) {
            issues.push(issue(
                "bad",
                "wall",
                format!("{} atraviesa un muro", nm(&items[i])),
                "Sepáralo del muro hasta que quede completo dentro del espacio.",
                vec![items[i].id.clone()],
                rid(i),
            ));
        } else if !rooms.is_empty() && room_of[i].is_none() && !matches!(infos[i].group, "plant" | "car") {
            issues.push(issue(
                "tip",
                "outside",
                format!("{} está fuera de los espacios cerrados", nm(&items[i])),
                "Si es mobiliario interior, muévelo dentro de un cuarto.",
                vec![items[i].id.clone()],
                String::new(),
            ));
        }
    }

    // 2. muebles encimados
    for i in 0..n {
        if infos[i].flat {
            continue;
        }
        let qi = item_quad(&items[i], -0.02);
        for j in (i + 1)..n {
            if infos[j].flat || exempt(infos[i].group, infos[j].group) {
                continue;
            }
            if dist(p(items[i].x, items[i].y), p(items[j].x, items[j].y))
                > (items[i].w + items[i].d + items[j].w + items[j].d) / 2.0
            {
                continue;
            }
            let qj = item_quad(&items[j], -0.02);
            if convex_overlap(&qi, &qj) {
                issues.push(issue(
                    "bad",
                    "overlap",
                    format!("{} y {} se enciman", nm(&items[i]), nm(&items[j])),
                    "Dos muebles no pueden ocupar el mismo lugar: separa uno de ellos.",
                    vec![items[i].id.clone(), items[j].id.clone()],
                    rid(i),
                ));
            }
        }
    }

    // 3. puertas bloqueadas y ventanas tapadas
    for o in &ops {
        if o.kind == "garage" {
            continue;
        }
        if o.passage {
            let z = quad(o.c, o.u, o.n, (o.w / 2.0 - 0.03).max(0.1), o.t / 2.0 + 0.7);
            for i in 0..n {
                if infos[i].flat {
                    continue;
                }
                if convex_overlap(&item_quad(&items[i], -0.02), &z) {
                    issues.push(issue(
                        "bad",
                        "door",
                        format!("{} bloquea una puerta", nm(&items[i])),
                        "Deja al menos 70 cm libres frente a cada puerta para que abra y se pueda pasar.",
                        vec![items[i].id.clone()],
                        rid(i),
                    ));
                }
            }
        } else {
            let z = quad(o.c, o.u, o.n, (o.w / 2.0 - 0.05).max(0.1), o.t / 2.0 + 0.3);
            for i in 0..n {
                if infos[i].flat || items[i].h <= o.sill + 0.12 {
                    continue;
                }
                // plantas, lámparas, sillas y muebles de baño conviven bien con una ventana
                if matches!(infos[i].group, "plant" | "lamp" | "ochair" | "chair" | "shower" | "tub" | "toilet" | "basin" | "sink" | "counter" | "washer") {
                    continue;
                }
                if convex_overlap(&item_quad(&items[i], -0.02), &z) {
                    issues.push(issue(
                        "warn",
                        "window",
                        format!("{} tapa una ventana", nm(&items[i])),
                        "Los muebles altos frente a una ventana quitan luz y ventilación; usa ahí algo más bajo que el antepecho.",
                        vec![items[i].id.clone()],
                        rid(i),
                    ));
                }
            }
        }
    }

    // 4. circulación
    let mut grid = Grid::for_plan(plan, 0.6, 0.1);
    grid.add_walls(plan);
    let wall_mask = grid.solid.clone();
    let mut item_mask = vec![0u8; grid.nx * grid.ny];
    for (i, it) in items.iter().enumerate() {
        if infos[i].flat {
            continue;
        }
        let q = item_quad(it, 0.0);
        fill_convex_into(grid.x0, grid.y0, grid.cell, grid.nx, grid.ny, &mut item_mask, &q);
        if blocks_passage(it) {
            grid.fill_convex(&q);
        }
    }
    let clear = grid.clearance();
    // celda -> cuarto
    let mut cell_room: Vec<i32> = vec![-1; grid.nx * grid.ny];
    for (ri, r) in rooms.iter().enumerate() {
        let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        for q in &r.poly {
            x0 = x0.min(q.x);
            y0 = y0.min(q.y);
            x1 = x1.max(q.x);
            y1 = y1.max(q.y);
        }
        let ix0 = (((x0 - grid.x0) / grid.cell).floor().max(0.0)) as usize;
        let iy0 = (((y0 - grid.y0) / grid.cell).floor().max(0.0)) as usize;
        let ix1 = (((x1 - grid.x0) / grid.cell).ceil() as usize).min(grid.nx);
        let iy1 = (((y1 - grid.y0) / grid.cell).ceil() as usize).min(grid.ny);
        for iy in iy0..iy1 {
            for ix in ix0..ix1 {
                let i = iy * grid.nx + ix;
                if point_in_poly(grid.center(i), &r.poly) {
                    cell_room[i] = ri as i32;
                }
            }
        }
    }
    let mut seeds: Vec<usize> = door_seeds(plan).iter().filter_map(|q| grid.idx(*q)).collect();
    if seeds.is_empty() {
        // sin puertas: parte de la celda más despejada de cada cuarto
        let mut best: Vec<(f32, usize)> = vec![(-1.0, 0); rooms.len()];
        for i in 0..cell_room.len() {
            if cell_room[i] >= 0 {
                let r = cell_room[i] as usize;
                if clear[i] > best[r].0 {
                    best[r] = (clear[i], i);
                }
            }
        }
        for b in best {
            if b.0 > 0.0 {
                seeds.push(b.1);
            }
        }
    }
    if !seeds.is_empty() {
        let narrow = grid.flood(&clear, 0.24, &seeds);
        let comfy = grid.flood(&clear, 0.33, &seeds);
        for i in 0..n {
            if room_of[i].is_none() || is_fixture(&items[i].kind) {
                continue;
            }
            let aps = access_points(&items[i]);
            if aps.is_empty() {
                continue;
            }
            let ok_n = aps.iter().any(|a| grid.near_marked(&narrow, *a, 0.12));
            let ok_c = aps.iter().any(|a| grid.near_marked(&comfy, *a, 0.12));
            if !ok_n {
                issues.push(issue(
                    "bad",
                    "reach",
                    format!("No hay paso para llegar a {}", nm(&items[i])),
                    "Abre un camino de al menos 60 cm desde la puerta hasta el frente del mueble.",
                    vec![items[i].id.clone()],
                    rid(i),
                ));
            } else if !ok_c && !matches!(infos[i].group, "shower" | "tub" | "toilet" | "basin") {
                // en baños un paso de 60 cm es normal
                issues.push(issue(
                    "warn",
                    "narrow",
                    format!("El paso hacia {} es estrecho", nm(&items[i])),
                    "Los pasillos cómodos miden 70–90 cm; aquí hay menos.",
                    vec![items[i].id.clone()],
                    rid(i),
                ));
            }
        }
    }

    // piso libre por cuarto
    let mut tot = vec![0usize; rooms.len()];
    let mut occ = vec![0usize; rooms.len()];
    let mut maxclear = vec![0f32; rooms.len()];
    for i in 0..cell_room.len() {
        if cell_room[i] < 0 || wall_mask[i] != 0 {
            continue;
        }
        let r = cell_room[i] as usize;
        tot[r] += 1;
        if item_mask[i] != 0 {
            occ[r] += 1;
        }
        if clear[i] > maxclear[r] {
            maxclear[r] = clear[i];
        }
    }
    let mut count_in = vec![0usize; rooms.len()];
    for i in 0..n {
        if is_fixture(&items[i].kind) {
            continue;
        }
        if let Some(r) = room_of[i] {
            count_in[r] += 1;
        }
    }
    let free_of = |r: usize| -> f64 {
        if tot[r] == 0 {
            1.0
        } else {
            1.0 - occ[r] as f64 / tot[r] as f64
        }
    };
    for (r, room) in rooms.iter().enumerate() {
        if count_in[r] == 0 {
            continue;
        }
        let f = free_of(r);
        if f < 0.34 {
            issues.push(issue(
                "warn",
                "crowded",
                format!("{} está saturado: solo {:.0}% del piso queda libre", room.name, f * 100.0),
                "Quita o reduce muebles; lo cómodo es conservar 45% o más del piso libre.",
                vec![],
                room.id.clone(),
            ));
        } else if f >= 0.45 && count_in[r] >= 2 {
            issues.push(issue(
                "good",
                "free",
                format!("{} conserva {:.0}% del piso libre", room.name, f * 100.0),
                "",
                vec![],
                room.id.clone(),
            ));
        }
    }

    // 5. reglas por tipo de mueble
    let solid_block = |z: &[P; 4], skip: usize, allow: &[&str]| -> bool {
        if wall_full.iter().any(|wq| convex_overlap(z, wq)) {
            return true;
        }
        for j in 0..n {
            if j == skip || infos[j].flat || allow.contains(&infos[j].group) {
                continue;
            }
            if convex_overlap(z, &item_quad(&items[j], -0.02)) {
                return true;
            }
        }
        false
    };

    for i in 0..n {
        let it = &items[i];
        let g = infos[i].group;
        let (u, v) = item_axes(it.rot);
        let c = p(it.x, it.y);
        if room_of[i].is_none() && !rooms.is_empty() {
            continue;
        }
        match g {
            "bed" => {
                let back = add(c, mul(v, -it.d / 2.0));
                if wall_face_dist(back) > 0.18 {
                    issues.push(issue(
                        "warn",
                        "bed_head",
                        format!("La cabecera de {} no se apoya en un muro", nm(it)),
                        "Una cama con la cabecera contra un muro se siente más estable y aprovecha mejor el espacio.",
                        vec![it.id.clone()],
                        rid(i),
                    ));
                }
                let side = |sgn: f64| -> bool {
                    let zc = add(c, mul(u, sgn * (it.w / 2.0 + 0.3)));
                    let z = quad(zc, u, v, 0.27, it.d * 0.3);
                    !solid_block(&z, i, &["night", "lamp", "rug"])
                };
                let (l, r) = (side(-1.0), side(1.0));
                let double = it.w > 1.2;
                if !l && !r {
                    issues.push(issue(
                        "warn",
                        "bed_side",
                        format!("{} no tiene un costado libre para subirse", nm(it)),
                        "Deja unos 60 cm a un lado de la cama.",
                        vec![it.id.clone()],
                        rid(i),
                    ));
                } else if double && !(l && r) {
                    issues.push(issue(
                        "tip",
                        "bed_side",
                        format!("{} solo tiene acceso por un costado", nm(it)),
                        "En camas para dos personas conviene dejar 60 cm en ambos lados.",
                        vec![it.id.clone()],
                        rid(i),
                    ));
                } else if double {
                    issues.push(issue(
                        "good",
                        "bed_side",
                        format!("{} tiene acceso por ambos lados", nm(it)),
                        "",
                        vec![it.id.clone()],
                        rid(i),
                    ));
                }
                let bq = item_quad(it, 0.0);
                let mut in_line = false;
                for o in ops.iter().filter(|o| o.passage) {
                    for sgn in [-1.0, 1.0] {
                        let mut s = 0.4;
                        while s < 3.2 {
                            let q = add(o.c, mul(o.n, sgn * s));
                            if !wall_open.iter().all(|wq| !point_in_convex(q, wq)) {
                                break;
                            }
                            if point_in_convex(q, &bq) {
                                in_line = true;
                            }
                            s += 0.2;
                        }
                    }
                }
                if in_line {
                    issues.push(issue(
                        "tip",
                        "bed_door",
                        format!("{} queda directamente frente a la puerta", nm(it)),
                        "Da más privacidad desplazar la cama fuera de la línea de la puerta.",
                        vec![it.id.clone()],
                        rid(i),
                    ));
                }
                let head = quad(add(c, mul(v, -(it.d / 2.0 - 0.1))), u, v, it.w / 2.0, 0.2);
                for o in ops.iter().filter(|o| !o.passage) {
                    let z = quad(o.c, o.u, o.n, o.w / 2.0, o.t / 2.0 + 0.3);
                    if convex_overlap(&head, &z) {
                        issues.push(issue(
                            "tip",
                            "bed_window",
                            format!("La cabecera de {} queda bajo una ventana", nm(it)),
                            "Puede haber corrientes de aire y luz directa al dormir; un muro ciego suele ser mejor.",
                            vec![it.id.clone()],
                            rid(i),
                        ));
                        break;
                    }
                }
            }
            "tv" => {
                let mut best: Option<(f64, usize)> = None;
                for j in 0..n {
                    if j == i || room_of[j] != room_of[i] {
                        continue;
                    }
                    if matches!(infos[j].group, "sofa" | "armchair" | "bed") {
                        let d = dist(c, p(items[j].x, items[j].y));
                        // prioriza sofá sobre cama
                        let dd = if infos[j].group == "bed" { d + 1.0 } else { d };
                        if best.map_or(true, |b| dd < b.0) {
                            best = Some((dd, j));
                        }
                    }
                }
                if let Some((_, j)) = best {
                    let s = &items[j];
                    let sc = p(s.x, s.y);
                    let (_, sv) = item_axes(s.rot);
                    let d = dist(c, sc);
                    let dir = norm(sub(c, sc));
                    let facing = dot(sv, dir);
                    let tvf = dot(v, mul(dir, -1.0));
                    if facing < 0.6 || tvf < 0.6 {
                        issues.push(issue(
                            "warn",
                            "tv_angle",
                            format!("{} no queda de frente a {}", nm(it), nm(s)),
                            "Alinea la pantalla con el asiento principal para no girar el cuello.",
                            vec![it.id.clone(), s.id.clone()],
                            rid(i),
                        ));
                    } else if d < 1.5 {
                        issues.push(issue(
                            "warn",
                            "tv_near",
                            format!("{} está muy cerca de {} ({:.1} m)", nm(it), nm(s), d),
                            "La distancia cómoda para ver tele es de 2 a 3.5 m.",
                            vec![it.id.clone(), s.id.clone()],
                            rid(i),
                        ));
                    } else if d > 4.6 {
                        issues.push(issue(
                            "warn",
                            "tv_far",
                            format!("{} está lejos de {} ({:.1} m)", nm(it), nm(s), d),
                            "La distancia cómoda para ver tele es de 2 a 3.5 m.",
                            vec![it.id.clone(), s.id.clone()],
                            rid(i),
                        ));
                    } else {
                        issues.push(issue(
                            "good",
                            "tv",
                            format!("{} está bien alineada con {} ({:.1} m)", nm(it), nm(s), d),
                            "",
                            vec![it.id.clone()],
                            rid(i),
                        ));
                    }
                }
            }
            "desk" => {
                let mut wd = f64::MAX;
                for o in ops.iter().filter(|o| !o.passage) {
                    wd = wd.min(dist(o.c, c));
                }
                if wd < 2.0 {
                    issues.push(issue(
                        "good",
                        "desk_light",
                        format!("{} recibe luz natural", nm(it)),
                        "",
                        vec![it.id.clone()],
                        rid(i),
                    ));
                } else if wd < f64::MAX && wd > 3.2 {
                    issues.push(issue(
                        "tip",
                        "desk_light",
                        format!("{} está lejos de la ventana", nm(it)),
                        "Trabajar con luz natural lateral cansa menos la vista.",
                        vec![it.id.clone()],
                        rid(i),
                    ));
                }
            }
            _ => {}
        }
        // espacio al frente
        let front = infos[i].front;
        if front > 0.0 {
            let allow: &[&str] = match g {
                "desk" => &["ochair", "chair", "rug"],
                "sofa" | "armchair" => &["coffee", "rug"],
                _ => &["rug"],
            };
            let z = front_zone(it, front, 0.06);
            if solid_block(&z, i, allow) {
                issues.push(issue(
                    "warn",
                    "front",
                    format!("Falta espacio frente a {}", nm(it)),
                    &format!("Necesita unos {:.0} cm libres al frente para usarse con comodidad.", front * 100.0),
                    vec![it.id.clone()],
                    rid(i),
                ));
            }
        }
    }

    // 5b. corriente, luz artificial y sol: solo con lo que el usuario declaró
    let near_room = |q: P| -> Option<usize> {
        rooms.iter().position(|r| point_in_poly(q, &r.poly)).or_else(|| {
            let mut best: Option<(usize, f64)> = None;
            for (k, r) in rooms.iter().enumerate() {
                let d = dist_to_poly_edges(q, &r.poly);
                if d < 0.35 && best.map_or(true, |b| d < b.1) {
                    best = Some((k, d));
                }
            }
            best.map(|b| b.0)
        })
    };
    let outlets: Vec<(P, Option<usize>)> = items.iter().filter(|it| it.kind == "outlet").map(|it| (p(it.x, it.y), near_room(p(it.x, it.y)))).collect();
    let ceilings: Vec<(P, Option<usize>)> = items.iter().filter(|it| it.kind == "ceiling_light").map(|it| (p(it.x, it.y), near_room(p(it.x, it.y)))).collect();
    let facing = window_facing(plan, &|q| rooms.iter().any(|r| point_in_poly(q, &r.poly)));
    for i in 0..n {
        let it = &items[i];
        let g = infos[i].group;
        let c = p(it.x, it.y);
        let Some(r) = room_of[i] else { continue };
        if matches!(g, "tv" | "desk" | "fridge" | "washer" | "lamp") && outlets.iter().any(|o| o.1 == Some(r)) {
            let d = outlets.iter().filter(|o| o.1 == Some(r)).map(|o| (dist(o.0, c) - it.w.max(it.d) / 2.0).max(0.0)).fold(f64::MAX, f64::min);
            if d > 2.0 {
                issues.push(issue(
                    "tip",
                    "outlet_far",
                    format!("{} queda a {:.1} m del contacto más cercano", nm(it), d),
                    "Acércalo a un contacto o considera instalar uno ahí: una extensión cruzando el paso estorba y es un riesgo.",
                    vec![it.id.clone()],
                    rid(i),
                ));
            } else if d <= 1.2 && matches!(g, "tv" | "desk") {
                issues.push(issue("good", "outlet", format!("{} tiene un contacto a la mano", nm(it)), "", vec![it.id.clone()], rid(i)));
            }
        }
        if matches!(g, "desk" | "armchair") && ceilings.iter().any(|o| o.1 == Some(r)) {
            let mut d = ceilings.iter().filter(|o| o.1 == Some(r)).map(|o| dist(o.0, c)).fold(f64::MAX, f64::min);
            for j in 0..n {
                if infos[j].group == "lamp" && room_of[j] == Some(r) {
                    d = d.min(dist(p(items[j].x, items[j].y), c) + 0.6);
                }
            }
            if d > 2.4 {
                issues.push(issue(
                    "tip",
                    "dim",
                    format!("{} queda en la zona menos iluminada de noche", nm(it)),
                    "El foco más cercano está a más de 2.4 m: una lámpara de pie o de escritorio resuelve la luz para leer o trabajar.",
                    vec![it.id.clone()],
                    rid(i),
                ));
            }
        }
        if !facing.is_empty() {
            let west = facing.iter().filter(|f| f.1 == 'W').map(|f| dist(f.0, c)).fold(f64::MAX, f64::min);
            let east = facing.iter().filter(|f| f.1 == 'E').map(|f| dist(f.0, c)).fold(f64::MAX, f64::min);
            if g == "desk" && west < 2.0 {
                issues.push(issue(
                    "tip",
                    "desk_west",
                    format!("{} recibe sol directo por la tarde (ventana al poniente)", nm(it)),
                    "De 3 a 6 pm deslumbra y calienta: pon cortina o persiana, o coloca el escritorio de lado a esa ventana.",
                    vec![it.id.clone()],
                    rid(i),
                ));
            }
            if g == "bed" && west < 2.2 {
                issues.push(issue(
                    "tip",
                    "bed_west",
                    format!("{} está junto a una ventana al poniente", nm(it)),
                    "Esa zona se calienta por la tarde: ayuda una cortina gruesa o blackout, o alejar la cama de esa ventana.",
                    vec![it.id.clone()],
                    rid(i),
                ));
            } else if g == "bed" && east < 3.0 {
                issues.push(issue("good", "bed_east", format!("{} recibe el sol de la mañana (ventana al oriente)", nm(it)), "", vec![it.id.clone()], rid(i)));
            }
        }
    }

    // 6. usos declarados
    let has = |gs: &[&str]| -> bool { infos.iter().any(|k| gs.contains(&k.group)) };
    let has_kind = |k: &str| -> bool { items.iter().any(|i| i.kind == k) };
    let mut covered: Vec<&str> = Vec::new();
    let missing = |issues: &mut Vec<Issue>, label: &str, what: &str| {
        issues.push(issue(
            "tip",
            "use",
            format!("Para {} falta {}", label, what),
            "Lo indicaste como uso del espacio; agrégalo desde la biblioteca.",
            vec![],
            String::new(),
        ));
    };
    if n > 0 {
        for u in uses {
            match u.as_str() {
                "sleep" => {
                    if has(&["bed"]) {
                        covered.push("dormir")
                    } else {
                        missing(&mut issues, "dormir", "una cama")
                    }
                }
                "work" | "study" => {
                    let label = if u == "work" { "trabajar" } else { "estudiar" };
                    if has(&["desk"]) && has(&["ochair", "chair"]) {
                        covered.push(label)
                    } else if has(&["desk"]) {
                        missing(&mut issues, label, "una silla para el escritorio")
                    } else {
                        missing(&mut issues, label, "un escritorio con silla")
                    }
                }
                "gaming" => {
                    // un escritorio con silla también sirve para jugar en PC
                    if has_kind("gaming_desk") || has(&["tv"]) || (has(&["desk"]) && has(&["ochair", "chair"])) {
                        covered.push("videojuegos")
                    } else {
                        missing(&mut issues, "videojuegos", "un escritorio gamer o una tele")
                    }
                }
                "tv" => {
                    if has(&["tv"]) {
                        covered.push("ver tele")
                    } else {
                        missing(&mut issues, "ver tele", "una tele")
                    }
                }
                "storage" => {
                    if has(&["wardrobe", "dresser", "shelf"]) {
                        covered.push("guardado")
                    } else {
                        missing(&mut issues, "guardar cosas", "un clóset, cómoda o librero")
                    }
                }
                "guests" => {
                    let seats: usize = items
                        .iter()
                        .map(|i| match i.kind.as_str() {
                            "sofa3" | "sofa_l" => 3,
                            "sofa2" => 2,
                            "armchair" | "chair" => 1,
                            _ => 0,
                        })
                        .sum();
                    if seats >= 3 {
                        covered.push("recibir visitas")
                    } else {
                        missing(&mut issues, "recibir visitas", "asientos para al menos 3 personas")
                    }
                }
                "dining" => {
                    if has(&["table"]) {
                        covered.push("comer")
                    } else {
                        missing(&mut issues, "comer", "una mesa")
                    }
                }
                "cook" => {
                    if has(&["stove"]) && has(&["sink"]) {
                        covered.push("cocinar")
                    } else {
                        missing(&mut issues, "cocinar", "estufa y tarja")
                    }
                }
                "read" => {
                    if has(&["armchair", "sofa"]) {
                        covered.push("leer")
                    } else {
                        missing(&mut issues, "leer", "un sillón cómodo")
                    }
                }
                "exercise" => {
                    let ok = maxclear.iter().any(|m| *m >= 0.72);
                    if ok {
                        covered.push("ejercicio");
                    } else if !rooms.is_empty() {
                        issues.push(issue(
                            "warn",
                            "use",
                            "No queda un área libre de 1.5 × 1.5 m para hacer ejercicio".into(),
                            "Agrupa los muebles contra los muros para despejar una zona al centro.",
                            vec![],
                            String::new(),
                        ));
                    }
                }
                _ => {}
            }
        }
    }
    if !covered.is_empty() {
        issues.push(issue(
            "good",
            "use_ok",
            format!("Usos cubiertos: {}", covered.join(", ")),
            "",
            vec![],
            String::new(),
        ));
    }

    // 7. puntaje
    let pen = |s: &str| -> f64 {
        match s {
            "bad" => 14.0,
            "warn" => 5.0,
            "tip" => 1.5,
            _ => 0.0,
        }
    };
    let total: f64 = issues.iter().map(|i| pen(&i.sev)).sum();
    let score = (100.0 - total).clamp(0.0, 100.0);
    let room_scores: Vec<RoomScore> = rooms
        .iter()
        .enumerate()
        .map(|(r, room)| {
            let t: f64 = issues.iter().filter(|i| i.room == room.id).map(|i| pen(&i.sev)).sum();
            RoomScore {
                id: room.id.clone(),
                name: room.name.clone(),
                score: (100.0 - t * 1.5).clamp(0.0, 100.0),
                free: free_of(r),
                items: count_in[r],
            }
        })
        .collect();
    let (t_all, o_all): (usize, usize) = (tot.iter().sum(), occ.iter().sum());
    let free = if t_all == 0 { 1.0 } else { 1.0 - o_all as f64 / t_all as f64 };
    let n_furn = items.iter().filter(|i| !is_fixture(&i.kind)).count();
    let grade = if n_furn == 0 {
        "Sin muebles"
    } else if score >= 90.0 {
        "Excelente"
    } else if score >= 75.0 {
        "Muy bien"
    } else if score >= 60.0 {
        "Aceptable"
    } else if score >= 40.0 {
        "Mejorable"
    } else {
        "Con problemas"
    };
    let order = |s: &str| match s {
        "bad" => 0,
        "warn" => 1,
        "tip" => 2,
        _ => 3,
    };
    issues.sort_by_key(|i| order(&i.sev));
    Report { score, grade: grade.into(), empty: n_furn == 0, free, issues, rooms: room_scores }
}
