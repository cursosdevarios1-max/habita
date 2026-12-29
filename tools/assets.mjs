// Baja los assets CC0 de Poly Haven que usa Habita, los comprime y los deja en public/ph.
// Uso: bun run assets   (los originales quedan en tools/.cache y no se vuelven a bajar)
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = join(ROOT, 'tools/.cache')
const OUT = join(ROOT, 'public/ph')
const UA = 'asset-pipeline-script/1.0'

/** texturas: qué mapas se usan y a qué tamaño (px). `m` son los metros que cubre una repetición. */
const TEXTURES = {
  wood_floor: { maps: ['diff', 'nor', 'rough'], px: 1024, m: 2.4 },
  laminate_floor_02: { maps: ['diff', 'nor', 'rough'], px: 1024, m: 2.4 },
  marble_01: { maps: ['diff', 'nor', 'rough'], px: 1024, m: 2.0 },
  concrete_wall_008: { maps: ['diff', 'nor', 'rough'], px: 1024, m: 3.0 },
  painted_plaster_wall: { maps: ['nor'], px: 1024, m: 2.2 },
  leafy_grass: { maps: ['diff', 'nor'], px: 1024, m: 2.6 },
  oak_veneer_01: { maps: ['diff', 'nor'], px: 1024, m: 1.1 },
  rough_linen: { maps: ['diff', 'nor'], px: 512, m: 0.35 },
}
// cielos «puros»: sin árboles ni postes cercanos, que junto a la casa se verían gigantes
const HDRIS = ['kloofendal_48d_partly_cloudy_puresky', 'belfast_sunset_puresky', 'kloppenheim_02_puresky']
/** modelos: `tris` es el tope de triángulos tras simplificar */
const MODELS = {
  modern_arm_chair_01: { tris: 9000 },
  modern_coffee_table_01: { tris: 5000 },
  side_table_01: { tris: 3000 },
  wooden_table_02: { tris: 2000 },
  dining_chair_02: { tris: 6000 },
  wooden_display_shelves_01: { tris: 4000 },
  vintage_wooden_drawer_01: { tris: 6000 },
  potted_plant_01: { tris: 22000 },
  potted_plant_02: { tris: 22000 },
  modern_ceiling_lamp_01: { tris: 4000 },
}

const KEYS = { diff: ['Diffuse', 'diff', 'Color', 'col'], nor: ['nor_gl'], rough: ['Rough', 'rough'] }

async function get(url, file) {
  if (existsSync(file) && statSync(file).size > 0) return
  mkdirSync(dirname(file), { recursive: true })
  const r = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!r.ok) throw new Error(`${r.status} ${url}`)
  writeFileSync(file, Buffer.from(await r.arrayBuffer()))
  console.log('  bajado', url.split('/').pop(), (statSync(file).size / 1024).toFixed(0) + ' kB')
}

async function files(id) {
  const f = join(CACHE, 'api', id + '.json')
  await get(`https://api.polyhaven.com/files/${id}`, f)
  return JSON.parse(readFileSync(f, 'utf8'))
}

const srgbToLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

async function textures(manifest) {
  mkdirSync(join(OUT, 'tex'), { recursive: true })
  for (const [id, cfg] of Object.entries(TEXTURES)) {
    console.log('textura', id)
    const api = await files(id)
    const entry = { m: cfg.m, maps: cfg.maps }
    for (const map of cfg.maps) {
      const key = KEYS[map].find((k) => api[k]?.['1k']?.jpg)
      if (!key) throw new Error(`${id}: no hay mapa ${map} (claves: ${Object.keys(api).join(', ')})`)
      const raw = join(CACHE, 'tex', id, `${map}.jpg`)
      await get(api[key]['1k'].jpg.url, raw)
      const img = sharp(raw).resize(cfg.px, cfg.px)
      if (map === 'nor') {
        // las normales no toleran el submuestreo de color: jpg 4:4:4
        await img.jpeg({ quality: 88, chromaSubsampling: '4:4:4' }).toFile(join(OUT, 'tex', `${id}_nor.jpg`))
      } else if (map === 'rough') {
        await img
          .grayscale()
          .webp({ quality: 80 })
          .toFile(join(OUT, 'tex', `${id}_rough.webp`))
        const { channels } = await sharp(raw).resize(32, 32).grayscale().stats()
        entry.rough = +(channels[0].mean / 255).toFixed(3)
      } else {
        await img.webp({ quality: 84 }).toFile(join(OUT, 'tex', `${id}_diff.webp`))
        // color medio en lineal: con él se tiñe la textura hacia el color que pida el estilo
        const { data } = await sharp(raw).resize(64, 64).removeAlpha().raw().toBuffer({ resolveWithObject: true })
        const s = [0, 0, 0]
        for (let i = 0; i < data.length; i += 3) for (let c = 0; c < 3; c++) s[c] += srgbToLin(data[i + c] / 255)
        entry.mean = s.map((v) => +(v / (data.length / 3)).toFixed(4))
      }
    }
    manifest.tex[id] = entry
  }
}

async function hdris(manifest) {
  mkdirSync(join(OUT, 'hdri'), { recursive: true })
  for (const id of HDRIS) {
    console.log('hdri', id)
    const api = await files(id)
    const hdr = join(CACHE, 'hdri', `${id}_1k.hdr`)
    const jpg = join(CACHE, 'hdri', `${id}.jpg`)
    await get(api.hdri['1k'].hdr.url, hdr)
    await get(api.tonemapped.url, jpg)
    copyFileSync(hdr, join(OUT, 'hdri', `${id}_1k.hdr`))
    await sharp(jpg, { limitInputPixels: false })
      .resize(4096, 2048)
      .jpeg({ quality: 84 })
      .toFile(join(OUT, 'hdri', `${id}_bg.jpg`))
    // dónde está el sol (o la luna): centro de lo más brillante de la mitad de arriba
    const W = 512,
      H = 256
    const { data } = await sharp(jpg, { limitInputPixels: false }).resize(W, H).removeAlpha().raw().toBuffer({ resolveWithObject: true })
    const lum = new Float32Array(W * H)
    let max = 0
    for (let i = 0; i < W * H; i++) {
      lum[i] = data[i * 3] * 0.2126 + data[i * 3 + 1] * 0.7152 + data[i * 3 + 2] * 0.0722
      if (i < W * (H / 2) && lum[i] > max) max = lum[i]
    }
    let sy = 0,
      sw = 0,
      cx = 0,
      cy = 0
    for (let y = 0; y < H / 2; y++) {
      for (let x = 0; x < W; x++) {
        const l = lum[y * W + x]
        if (l < max - 3) continue
        // el ángulo se promedia como vector para que no se rompa en la costura de la imagen
        const a = (x / W) * Math.PI * 2
        cx += Math.cos(a)
        cy += Math.sin(a)
        sy += y
        sw++
      }
    }
    const u = (Math.atan2(cy, cx) / (Math.PI * 2) + 1) % 1
    // color de la franja sobre el horizonte: la bruma del terreno se funde con él
    const hz = [0, 0, 0]
    let n = 0
    for (let y = Math.round(H * 0.47); y < Math.round(H * 0.495); y++) {
      for (let x = 0; x < W; x++) {
        for (let c = 0; c < 3; c++) hz[c] += data[(y * W + x) * 3 + c]
        n++
      }
    }
    const horizon =
      '#' +
      hz
        .map((v) =>
          Math.round(v / n)
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
    manifest.hdri[id] = { sunU: +u.toFixed(4), sunEl: +(90 - (sy / sw / H) * 180).toFixed(1), horizon }
  }
}

async function models(manifest) {
  mkdirSync(join(OUT, 'models'), { recursive: true })
  const bin = join(ROOT, 'node_modules/.bin/gltf-transform')
  for (const [id, cfg] of Object.entries(MODELS)) {
    console.log('modelo', id)
    const api = await files(id)
    const g = api.gltf['1k'].gltf
    const dir = join(CACHE, 'models', id)
    const src = join(dir, `${id}.gltf`)
    await get(g.url, src)
    for (const [rel, inc] of Object.entries(g.include ?? {})) {
      if (rel.includes('..')) throw new Error(`ruta rara en ${id}: ${rel}`)
      await get(inc.url, join(dir, rel))
    }
    const out = join(OUT, 'models', `${id}.glb`)
    const total = JSON.parse(readFileSync(src, 'utf8'))
    let tris = 0
    for (const m of total.meshes ?? []) for (const p of m.primitives) tris += (total.accessors[p.indices]?.count ?? 0) / 3
    const ratio = Math.min(1, cfg.tris / Math.max(tris, 1))
    execFileSync(
      bin,
      [
        'optimize',
        src,
        out,
        '--compress',
        'meshopt',
        '--texture-compress',
        'webp',
        '--texture-size',
        '1024',
        '--simplify',
        ratio < 0.98 ? 'true' : 'false',
        '--simplify-ratio',
        ratio.toFixed(3),
        '--simplify-error',
        '0.004',
        '--instance',
        'false',
        '--palette',
        'false',
      ],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    )
    manifest.models[id] = { kB: Math.round(statSync(out).size / 1024), srcTris: Math.round(tris) }
    console.log('  →', manifest.models[id].kB, 'kB,', Math.round(tris), 'triángulos de origen')
  }
}

const manifest = { tex: {}, hdri: {}, models: {} }
await textures(manifest)
await hdris(manifest)
await models(manifest)
writeFileSync(join(ROOT, 'src/lib/ph.gen.json'), JSON.stringify(manifest, null, 2) + '\n')
writeFileSync(
  join(OUT, 'LICENCIA.txt'),
  'Los archivos de esta carpeta vienen de Poly Haven (https://polyhaven.com) y se publican bajo CC0 1.0:\n' +
    'se pueden usar, modificar y redistribuir sin atribución. Aquí están recomprimidos (webp, jpg, meshopt).\n\n' +
    [...Object.keys(TEXTURES), ...HDRIS, ...Object.keys(MODELS)].map((id) => `- ${id}: https://polyhaven.com/a/${id}`).join('\n') +
    '\n',
)
console.log('listo → public/ph y src/lib/ph.gen.json')
