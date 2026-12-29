// Mide el trazador con una escena real guardada desde la app: cargo run --release --example bake_bench -- escena.bin
use habita_engine::bake::Baker;
use std::time::Instant;

fn main() {
    let d = std::fs::read(std::env::args().nth(1).expect("archivo")).unwrap();
    let u = |i: usize| u32::from_le_bytes(d[i * 4..i * 4 + 4].try_into().unwrap()) as usize;
    let mut at = 32;
    let mut part = |i: usize| {
        let s = &d[at..at + u(i)];
        at += u(i);
        s.to_vec()
    };
    let f = |b: Vec<u8>| b.chunks(4).map(|c| f32::from_le_bytes(c.try_into().unwrap())).collect::<Vec<f32>>();
    let (tris, alb, flags, sky, inside, cfg, pts, probes) = (f(part(0)), f(part(1)), part(2), f(part(3)), part(4), part(5), f(part(6)), f(part(7)));
    let t = Instant::now();
    let mut b = Baker::new(&tris, &alb, &flags, &sky, &inside, std::str::from_utf8(&cfg).unwrap()).ok().unwrap();
    println!("triángulos {} · árbol {:?}", flags.len(), t.elapsed());
    // uno de cada 40 puntos basta para comparar
    let some: Vec<f32> = pts.chunks(6).step_by(40).flatten().copied().collect();
    for (spp, memo) in [(16, false), (16, true)] {
        if memo {
            let t = Instant::now();
            let nx = probes.chunks(3).take_while(|c| c[2] == probes[2] && c[1] == probes[1]).count();
            let ny = probes.chunks(3).take_while(|c| c[2] == probes[2]).count() / nx;
            let nz = probes.len() / 3 / nx / ny;
            let sh: Vec<f32> = b.probes(&probes, 24, 1).chunks(28).flat_map(|c| c[..12].to_vec()).collect();
            let l = probes.len() - 3;
            b.set_light(&sh, &[nx as u32, ny as u32, nz as u32], &probes[..3], &probes[l..], &[]);
            println!("sondas {nx}×{ny}×{nz} × 24: {:?}", t.elapsed());
        }
        let t = Instant::now();
        let out = b.texels(&some, spp, 1);
        let n = some.len() / 6;
        let el = t.elapsed();
        let mean: f32 = out.chunks(5).filter(|c| c[4] < 0.35).map(|c| c[1]).sum::<f32>() / n as f32;
        let var: f32 = out.chunks(5).filter(|c| c[4] < 0.35).map(|c| c[3]).sum::<f32>() / n as f32;
        println!("{n} puntos × {spp}: {el:?} · {:.1} µs por muestra · media {mean:.4} · varianza {var:.5}", el.as_secs_f64() * 1e6 / (n as f64 * spp as f64));
    }
    }
