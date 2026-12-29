// Catálogo de muebles: medidas por defecto y geometría procedural (cajas y cilindros).

export type Category = 'Dormitorio' | 'Sala' | 'Trabajo' | 'Comedor' | 'Cocina' | 'Baño' | 'Ejercicio' | 'Otros'

export type CatalogEntry = {
  kind: string
  name: string
  cat: Category
  w: number
  d: number
  h: number
  /** color principal por defecto (clave de paleta o hex) */
  tint?: string
}

export const CATALOG: CatalogEntry[] = [
  { kind: 'bed_single', name: 'Cama individual', cat: 'Dormitorio', w: 0.95, d: 1.95, h: 0.55 },
  { kind: 'bed_double', name: 'Cama matrimonial', cat: 'Dormitorio', w: 1.4, d: 1.95, h: 0.55 },
  { kind: 'bed_queen', name: 'Cama queen', cat: 'Dormitorio', w: 1.6, d: 2.05, h: 0.55 },
  { kind: 'bed_king', name: 'Cama king', cat: 'Dormitorio', w: 2.0, d: 2.05, h: 0.55 },
  { kind: 'nightstand', name: 'Buró', cat: 'Dormitorio', w: 0.45, d: 0.4, h: 0.5 },
  { kind: 'wardrobe', name: 'Clóset', cat: 'Dormitorio', w: 1.6, d: 0.6, h: 2.1 },
  { kind: 'dresser', name: 'Cómoda', cat: 'Dormitorio', w: 1.0, d: 0.45, h: 0.85 },
  { kind: 'sofa3', name: 'Sofá 3 plazas', cat: 'Sala', w: 2.2, d: 0.95, h: 0.8 },
  { kind: 'sofa2', name: 'Sofá 2 plazas', cat: 'Sala', w: 1.6, d: 0.9, h: 0.8 },
  { kind: 'armchair', name: 'Sillón', cat: 'Sala', w: 0.85, d: 0.85, h: 0.8 },
  { kind: 'coffee_table', name: 'Mesa de centro', cat: 'Sala', w: 1.0, d: 0.55, h: 0.4 },
  { kind: 'tv_stand', name: 'Tele con mueble', cat: 'Sala', w: 1.6, d: 0.4, h: 0.5 },
  { kind: 'bookshelf', name: 'Librero', cat: 'Sala', w: 0.9, d: 0.32, h: 1.9 },
  { kind: 'rug', name: 'Tapete', cat: 'Sala', w: 2.2, d: 1.5, h: 0.02 },
  { kind: 'plant', name: 'Planta', cat: 'Sala', w: 0.45, d: 0.45, h: 1.3 },
  { kind: 'floor_lamp', name: 'Lámpara de pie', cat: 'Sala', w: 0.35, d: 0.35, h: 1.6 },
  { kind: 'desk', name: 'Escritorio', cat: 'Trabajo', w: 1.4, d: 0.7, h: 0.75 },
  { kind: 'gaming_desk', name: 'Escritorio gamer', cat: 'Trabajo', w: 1.6, d: 0.75, h: 0.75 },
  { kind: 'office_chair', name: 'Silla de oficina', cat: 'Trabajo', w: 0.6, d: 0.6, h: 1.1 },
  { kind: 'dining_table4', name: 'Mesa 4 personas', cat: 'Comedor', w: 1.2, d: 0.8, h: 0.75 },
  { kind: 'dining_table6', name: 'Mesa 6 personas', cat: 'Comedor', w: 1.8, d: 0.9, h: 0.75 },
  { kind: 'chair', name: 'Silla', cat: 'Comedor', w: 0.45, d: 0.45, h: 0.9 },
  { kind: 'counter', name: 'Barra de cocina', cat: 'Cocina', w: 1.8, d: 0.6, h: 0.9 },
  { kind: 'sink', name: 'Tarja', cat: 'Cocina', w: 0.8, d: 0.6, h: 0.9 },
  { kind: 'stove', name: 'Estufa', cat: 'Cocina', w: 0.6, d: 0.6, h: 0.9 },
  { kind: 'fridge', name: 'Refrigerador', cat: 'Cocina', w: 0.7, d: 0.7, h: 1.8 },
  { kind: 'island', name: 'Isla', cat: 'Cocina', w: 1.6, d: 0.8, h: 0.9 },
  { kind: 'toilet', name: 'Inodoro', cat: 'Baño', w: 0.4, d: 0.65, h: 0.75 },
  { kind: 'washbasin', name: 'Lavabo', cat: 'Baño', w: 0.6, d: 0.45, h: 0.85 },
  { kind: 'shower', name: 'Regadera', cat: 'Baño', w: 0.9, d: 0.9, h: 2.0 },
  { kind: 'bathtub', name: 'Tina', cat: 'Baño', w: 1.7, d: 0.75, h: 0.55 },
  { kind: 'yoga_mat', name: 'Tapete de ejercicio', cat: 'Ejercicio', w: 0.65, d: 1.8, h: 0.015 },
  { kind: 'treadmill', name: 'Caminadora', cat: 'Ejercicio', w: 0.8, d: 1.7, h: 1.3 },
  { kind: 'exercise_bike', name: 'Bici fija', cat: 'Ejercicio', w: 0.55, d: 1.1, h: 1.3 },
  { kind: 'weight_bench', name: 'Banco de pesas', cat: 'Ejercicio', w: 0.6, d: 1.3, h: 0.5 },
  { kind: 'weight_rack', name: 'Rack de mancuernas', cat: 'Ejercicio', w: 1.0, d: 0.45, h: 0.9 },
  { kind: 'washer', name: 'Lavadora', cat: 'Otros', w: 0.6, d: 0.6, h: 0.85 },
  { kind: 'car', name: 'Auto', cat: 'Otros', w: 1.8, d: 4.4, h: 1.45 },
  // instalaciones: no ocupan piso, pero cuentan para la luz y la corriente
  { kind: 'ceiling_light', name: 'Foco de techo', cat: 'Otros', w: 0.4, d: 0.4, h: 2.55 },
  { kind: 'outlet', name: 'Contacto', cat: 'Otros', w: 0.16, d: 0.05, h: 0.45 },
]

export const CATEGORIES: Category[] = ['Dormitorio', 'Sala', 'Trabajo', 'Comedor', 'Cocina', 'Baño', 'Ejercicio', 'Otros']

const BY_KIND = new Map(CATALOG.map((c) => [c.kind, c]))
export const entry = (kind: string) => BY_KIND.get(kind)

/** grupo de comportamiento (igual que en el motor) */
export function groupOf(kind: string): string {
  if (kind.startsWith('bed_')) return 'bed'
  if (kind.startsWith('sofa')) return 'sofa'
  if (kind.startsWith('dining_table')) return 'table'
  const m: Record<string, string> = {
    nightstand: 'night',
    coffee_table: 'coffee',
    tv_stand: 'tv',
    bookshelf: 'shelf',
    floor_lamp: 'lamp',
    gaming_desk: 'desk',
    office_chair: 'ochair',
    washbasin: 'basin',
    bathtub: 'tub',
    yoga_mat: 'mat',
    treadmill: 'cardio',
    exercise_bike: 'cardio',
    weight_bench: 'bench',
    weight_rack: 'rack',
    ceiling_light: 'ceiling',
  }
  return m[kind] ?? kind
}

// ---------- estilos ----------

export type Palette = {
  wood: string
  woodDark: string
  fabric: string
  accent: string
  cabinet: string
  stone: string
  rug: string
  metal: string
}

export type StylePreset = {
  id: string
  name: string
  desc: string
  floor: string
  wall: string
  palette: Palette
}

export const STYLES: StylePreset[] = [
  {
    id: 'moderno',
    name: 'Moderno',
    desc: 'Líneas limpias, grises cálidos y madera clara.',
    floor: 'oak',
    wall: '#eeece8',
    palette: {
      wood: '#c9a27a',
      woodDark: '#5b4636',
      fabric: '#8b8f98',
      accent: '#d97a4a',
      cabinet: '#f0efec',
      stone: '#d9d6d0',
      rug: '#d8d2c8',
      metal: '#b8bcc4',
    },
  },
  {
    id: 'minimal',
    name: 'Minimalista',
    desc: 'Blanco, negro y muy pocos elementos.',
    floor: 'concrete',
    wall: '#f6f6f4',
    palette: {
      wood: '#ddd3c4',
      woodDark: '#2a2a2c',
      fabric: '#e4e2dd',
      accent: '#1f1f22',
      cabinet: '#fafafa',
      stone: '#ececea',
      rug: '#e9e7e2',
      metal: '#c9ccd1',
    },
  },
  {
    id: 'escandinavo',
    name: 'Escandinavo',
    desc: 'Madera clara, textiles suaves y verde.',
    floor: 'birch',
    wall: '#f4f1ea',
    palette: {
      wood: '#e1c9a1',
      woodDark: '#8a6f52',
      fabric: '#b9c4b4',
      accent: '#7fa38a',
      cabinet: '#f5f2ec',
      stone: '#e6e1d8',
      rug: '#e7dfd0',
      metal: '#c4c7cb',
    },
  },
  {
    id: 'industrial',
    name: 'Industrial',
    desc: 'Concreto, metal oscuro y cuero.',
    floor: 'concrete_dark',
    wall: '#d9d6d1',
    palette: {
      wood: '#8a5f3c',
      woodDark: '#2c2622',
      fabric: '#6b4a34',
      accent: '#c7772f',
      cabinet: '#3a3a3d',
      stone: '#6f6f72',
      rug: '#5e5a55',
      metal: '#4a4d52',
    },
  },
  {
    id: 'japandi',
    name: 'Japandi',
    desc: 'Tonos tierra, madera cálida y calma.',
    floor: 'walnut',
    wall: '#efe7da',
    palette: {
      wood: '#b98d5f',
      woodDark: '#4a372a',
      fabric: '#c8b79c',
      accent: '#8c6a4a',
      cabinet: '#e8dfd0',
      stone: '#d6cab8',
      rug: '#d9c9ae',
      metal: '#a9a59c',
    },
  },
  {
    id: 'clasico',
    name: 'Clásico',
    desc: 'Maderas oscuras, mármol y azul profundo.',
    floor: 'marble',
    wall: '#f1ebe0',
    palette: {
      wood: '#7a4f33',
      woodDark: '#3b2619',
      fabric: '#34507a',
      accent: '#a8842c',
      cabinet: '#efe9dc',
      stone: '#f2f0ec',
      rug: '#8c2f39',
      metal: '#bfa76a',
    },
  },
]

export const styleOf = (id: string) => STYLES.find((s) => s.id === id) ?? STYLES[0]

export const FLOORS: { id: string; name: string; base: string }[] = [
  { id: 'oak', name: 'Roble', base: '#c8a57c' },
  { id: 'birch', name: 'Abedul', base: '#e2cda8' },
  { id: 'walnut', name: 'Nogal', base: '#8a5e3d' },
  { id: 'concrete', name: 'Concreto', base: '#c9c8c4' },
  { id: 'concrete_dark', name: 'Concreto oscuro', base: '#77777a' },
  { id: 'marble', name: 'Mármol', base: '#ecebe7' },
  { id: 'tile', name: 'Loseta', base: '#dcdad4' },
]

export const WALL_COLORS = ['#f6f6f4', '#eeece8', '#efe7da', '#d9d6d1', '#cfd8d3', '#d6dbe6', '#e9d6cf', '#3a3d45']

// ---------- usos ----------

export const USES: { id: string; name: string; icon: string }[] = [
  { id: 'sleep', name: 'Dormir', icon: 'bed' },
  { id: 'work', name: 'Trabajar', icon: 'briefcase' },
  { id: 'study', name: 'Estudiar', icon: 'book' },
  { id: 'gaming', name: 'Videojuegos', icon: 'gamepad' },
  { id: 'exercise', name: 'Ejercicio', icon: 'dumbbell' },
  { id: 'tv', name: 'Ver tele', icon: 'tv' },
  { id: 'read', name: 'Leer', icon: 'glasses' },
  { id: 'storage', name: 'Guardar ropa', icon: 'shirt' },
  { id: 'guests', name: 'Recibir visitas', icon: 'users' },
  { id: 'dining', name: 'Comer', icon: 'utensils' },
  { id: 'cook', name: 'Cocinar', icon: 'chef' },
]

export const ROOM_TYPES: { id: string; name: string; color: string }[] = [
  { id: 'room', name: 'Espacio', color: '#b9b4a8' },
  { id: 'bedroom', name: 'Recámara', color: '#9db7a0' },
  { id: 'bedroom_master', name: 'Recámara principal', color: '#8fb0a3' },
  { id: 'living', name: 'Sala comedor', color: '#e2b98a' },
  { id: 'living_kitchen', name: 'Estar y cocina', color: '#e2b98a' },
  { id: 'kitchen', name: 'Cocina', color: '#e6cf8f' },
  { id: 'bath', name: 'Baño', color: '#9cc3d9' },
  { id: 'bath_ensuite', name: 'Baño principal', color: '#9cc3d9' },
  { id: 'office', name: 'Estudio', color: '#b3a6cf' },
  { id: 'hall', name: 'Pasillo', color: '#c9c5bd' },
  { id: 'laundry', name: 'Lavandería', color: '#a9c7c9' },
  { id: 'garage', name: 'Cochera', color: '#a7a9ad' },
  { id: 'storage', name: 'Bodega', color: '#b5ad9f' },
]

export const roomColor = (type: string) => ROOM_TYPES.find((r) => r.id === type)?.color ?? '#b9b4a8'

// ---------- geometría 3D procedural ----------

export type Part = {
  s: 'box' | 'cyl' | 'sphere' | 'pillow' | 'loft' | 'cushion' | 'throw' | 'drape' | 'cloth'
  /** ajustes de las piezas blandas (ver engine/src/soft.rs) */
  k?: number[]
  /** objeto suelto encima del mueble: se conserva aunque el mueble use un modelo escaneado */
  deco?: boolean
  /** pieza torneada: anillos [altura, medio ancho, medio fondo, corrimiento en z, exponente (2 = óvalo, más = rectángulo redondeado)] */
  prof?: [number, number, number, number, number][]
  /** caja: [x,y,z]; cilindro: [radio, alto, radio]; esfera: [r,r,r] */
  size: [number, number, number]
  pos: [number, number, number]
  /** material: clave de paleta o 'main' */
  m: string
  rot?: [number, number, number]
  emissive?: boolean
}

const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, m: string): Part => ({
  s: 'box',
  size: [sx, sy, sz],
  pos: [x, y, z],
  m,
})
const cyl = (r: number, hh: number, x: number, y: number, z: number, m: string, rot?: [number, number, number]): Part => ({
  s: 'cyl',
  size: [r, hh, r],
  pos: [x, y, z],
  m,
  rot,
})
const sph = (r: number, x: number, y: number, z: number, m: string): Part => ({ s: 'sphere', size: [r, r, r], pos: [x, y, z], m })

const loft = (prof: Part['prof'], x: number, y: number, z: number, m: string): Part => ({
  s: 'loft',
  size: [1, 1, 1],
  pos: [x, y, z],
  m,
  prof,
})

/** tubo doblado en el plano que va hacia el frente: tramos rectos cortos con una bolita en cada codo */
function tube(r: number, pts: [number, number][], x: number, m: string): Part[] {
  const out: Part[] = []
  for (let i = 0; i + 1 < pts.length; i++) {
    const [y0, z0] = pts[i],
      [y1, z1] = pts[i + 1]
    out.push(cyl(r, Math.hypot(y1 - y0, z1 - z0), x, (y0 + y1) / 2, (z0 + z1) / 2, m, [Math.atan2(z1 - z0, y1 - y0), 0, 0]))
    if (i) out.push(sph(r, x, y0, z0, m))
  }
  return out
}
/** llave de cuello de ganso; `z` es donde nace y el caño cae hacia el frente */
function faucet(x: number, y: number, z: number, hh: number, reach: number): Part[] {
  const R = reach / 2
  const arc = Array.from({ length: 9 }, (_, i): [number, number] => [
    y + hh - R + R * Math.sin((Math.PI * i) / 8),
    z + R - R * Math.cos((Math.PI * i) / 8),
  ])
  return [
    cyl(0.024, 0.012, x, y + 0.006, z, 'chrome'),
    ...tube(0.011, [[y, z], ...arc, [y + hh - R - 0.045, z + reach]], x, 'chrome'),
    cyl(0.0125, 0.02, x, y + hh - R - 0.05, z + reach, 'chrome'),
    cyl(0.006, 0.075, x + 0.045, y + 0.075, z, 'chrome', [0, 0, -1.2]),
    cyl(0.012, 0.03, x + 0.014, y + 0.066, z, 'chrome', [0, 0, Math.PI / 2]),
  ]
}

/** mueble bajo de cocina: caja oscura atrás y frentes separados por una entrecalle, como los de verdad */
function baseCabinet(w: number, d: number, h: number, hollow = false): Part[] {
  const top = h - 0.04,
    y0 = 0.1,
    hh = top - y0
  const out: Part[] = [box(w - 0.02, 0.1, d - 0.09, 0, 0.05, -0.045, 'dark')]
  if (hollow) {
    out.push(
      box(w - 0.004, hh, 0.018, 0, y0 + hh / 2, -d / 2 + 0.01, 'cabinet'),
      box(w - 0.01, 0.018, d - 0.05, 0, y0 + 0.01, -0.02, 'cabinet'),
      box(w - 0.04, hh - 0.01, 0.01, 0, y0 + hh / 2, d / 2 - 0.042, 'dark'),
    )
    for (const s of [-1, 1]) out.push(box(0.018, hh, d - 0.03, s * (w / 2 - 0.009), y0 + hh / 2, -0.015, 'cabinet'))
  } else
    out.push(
      box(w - 0.004, hh, d - 0.04, 0, y0 + hh / 2, -0.02, 'cabinet'),
      box(w - 0.02, hh - 0.012, 0.006, 0, y0 + hh / 2, d / 2 - 0.038, 'dark'),
    )
  const n = Math.max(1, Math.round(w / 0.55)),
    pw = w / n
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + pw * (i + 0.5)
    // cada tercer módulo son cajones
    if (n > 2 && i % 3 === 1) {
      const k = hh / 3
      for (let j = 0; j < 3; j++)
        out.push(
          box(pw - 0.006, k - 0.005, 0.019, x, y0 + k * (j + 0.5), d / 2 - 0.0255, 'cabinet'),
          box(pw * 0.42, 0.009, 0.012, x, y0 + k * (j + 1) - 0.05, d / 2 - 0.004, 'metalDark'),
        )
    } else
      out.push(
        box(pw - 0.006, hh - 0.005, 0.019, x, y0 + hh / 2, d / 2 - 0.0255, 'cabinet'),
        box(0.009, 0.15, 0.012, x + (i % 2 ? -1 : 1) * (pw / 2 - 0.045), top - 0.14, d / 2 - 0.004, 'metalDark'),
      )
  }
  return out
}

// ---------- piezas blandas ----------

/** cojín de caja con costura; la panza mira hacia arriba (con `UP` hacia el frente) */
const cush = (
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
  m: string,
  k: { crown?: number; r?: number; wr?: number; seed?: number; cord?: number } = {},
  rot?: Part['rot'],
): Part => ({
  s: 'cushion',
  size: [sx, sy, sz],
  pos: [x, y, z],
  m,
  rot,
  k: [k.crown ?? 0.012, k.r ?? 0.045, k.wr ?? 0.003, k.seed ?? 1, k.cord ?? 0],
})
/** almohada o cojín decorativo: ancho, alto y grueso */
const thr = (
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
  m: string,
  seed: number,
  rot?: Part['rot'],
  chop = 0,
  cord = 0,
): Part => ({ s: 'throw', size: [sx, sy, sz], pos: [x, y, z], m, rot, k: [seed, chop, cord] })
/** tela echada: `path` va en el plano xy y `wide` es su ancho en z */
const cloth = (
  path: [number, number][],
  wide: number,
  thick: number,
  x: number,
  y: number,
  z: number,
  m: string,
  seed: number,
  wave = 0.006,
  rot?: Part['rot'],
): Part => ({
  s: 'cloth',
  size: [0, thick, wide],
  pos: [x, y, z],
  m,
  rot,
  prof: path.map(([a, b]) => [a, b, 0, 0, 0]),
  k: [seed, wave],
})
const UP = Math.PI / 2

// ---------- objetos de uso diario ----------

const deco = (ps: Part[]): Part[] => ps.map((p) => ({ ...p, deco: true }))

/** florero torneado, con pared y boca */
function vase(x: number, y: number, z: number, hh: number, r: number, m: string, tall = false): Part {
  const n = tall ? 0.34 : 0.5
  return loft(
    [
      [0, r * 0.55, r * 0.55, 0, 2],
      [0.006, r * 0.62, r * 0.62, 0, 2],
      [hh * 0.18, r * 0.88, r * 0.88, 0, 2],
      [hh * 0.38, r, r, 0, 2],
      [hh * 0.58, r * 0.86, r * 0.86, 0, 2],
      [hh * 0.76, r * n * 1.15, r * n * 1.15, 0, 2],
      [hh * 0.9, r * n, r * n, 0, 2],
      [hh, r * n * 1.25, r * n * 1.25, 0, 2],
      [hh, r * n * 1.12, r * n * 1.12, 0, 2],
      [hh * 0.86, r * n * 0.8, r * n * 0.8, 0, 2],
      [hh * 0.7, 0.001, 0.001, 0, 2],
    ],
    x,
    y,
    z,
    m,
  )
}
/** ramas de eucalipto: tallo en dos tramos y hojas redondas */
function sprigs(x: number, y: number, z: number, hh: number, n: number): Part[] {
  const out: Part[] = []
  for (let i = 0; i < n; i++) {
    const a = i * 2.4 + 0.5,
      lean = 0.16 + (i % 3) * 0.12,
      len = hh * (0.78 + ((i * 5) % 4) * 0.09)
    const dir = [Math.sin(lean) * Math.cos(a), Math.cos(lean), Math.sin(lean) * Math.sin(a)]
    // giro que lleva el eje y hasta la rama, en el orden XYZ del motor
    const rot: Part['rot'] = [Math.atan2(dir[2], dir[1]), 0, -Math.asin(Math.max(-1, Math.min(1, dir[0])))]
    out.push(cyl(0.0018, len, x + (dir[0] * len) / 2, y + (dir[1] * len) / 2, z + (dir[2] * len) / 2, 'stem', rot))
    const m = Math.round(len / 0.035)
    for (let j = 3; j < m; j++) {
      const t = (j / m) * len,
        b = j * 2.1 + i,
        q = 0.015 + (j % 3) * 0.002
      out.push({
        s: 'cyl',
        size: [q, 0.0012, q * 0.8],
        pos: [x + dir[0] * t + Math.cos(b) * q, y + dir[1] * t, z + dir[2] * t + Math.sin(b) * q],
        m: j % 2 ? 'leaf' : 'leafLight',
        rot: [0.5 * Math.sin(b) + 0.35, 0, -0.5 * Math.cos(b) + 0.3],
      })
    }
  }
  return out
}
/** libros apilados, con pasta y hojas */
function books(x: number, y: number, z: number, n: number, turn = 0): Part[] {
  const out: Part[] = []
  let at = y
  for (let i = 0; i < n; i++) {
    const w = 0.24 - i * 0.022,
      d = 0.17 - i * 0.012,
      t = 0.024 + ((i * 3) % 2) * 0.01,
      r = turn + (i % 2 ? 0.12 : -0.05)
    const c = ['cover1', 'cover2', 'cover3'][(i + n) % 3]
    out.push(
      { ...box(w, 0.0022, d, x, at + 0.0011, z, c), rot: [0, r, 0] },
      { ...box(w, 0.0022, d, x, at + t - 0.0011, z, c), rot: [0, r, 0] },
    )
    out.push({ ...box(w - 0.008, t - 0.0044, d - 0.01, x, at + t / 2, z, 'paper'), rot: [0, r, 0] })
    // lomo
    out.push({ ...box(w, t, 0.003, x - Math.sin(r) * (d / 2), at + t / 2, z - Math.cos(r) * (d / 2), c), rot: [0, r, 0] })
    at += t
  }
  return out
}
function bowl(x: number, y: number, z: number, r: number, m: string): Part {
  return loft(
    [
      [0, r * 0.4, r * 0.4, 0, 2],
      [0.004, r * 0.45, r * 0.45, 0, 2],
      [r * 0.25, r * 0.8, r * 0.8, 0, 2],
      [r * 0.5, r * 0.99, r * 0.99, 0, 2],
      [r * 0.52, r, r, 0, 2],
      [r * 0.52, r * 0.96, r * 0.96, 0, 2],
      [r * 0.28, r * 0.76, r * 0.76, 0, 2],
      [r * 0.1, r * 0.4, r * 0.4, 0, 2],
      [r * 0.09, 0.001, 0.001, 0, 2],
    ],
    x,
    y,
    z,
    m,
  )
}
function mug(x: number, y: number, z: number, m: string): Part[] {
  return [
    loft(
      [
        [0, 0.033, 0.033, 0, 2],
        [0.004, 0.036, 0.036, 0, 2],
        [0.09, 0.038, 0.038, 0, 2],
        [0.092, 0.036, 0.036, 0, 2],
        [0.08, 0.035, 0.035, 0, 2],
        [0.07, 0.001, 0.001, 0, 2],
      ],
      x,
      y,
      z,
      m,
    ),
    ...[
      [0.062, 0.05],
      [0.028, 0.05],
    ].map(([dy, dx]) => cyl(0.0045, 0.022, x + dx, y + dy, z, m, [0, 0, UP])),
    cyl(0.0045, 0.038, x + 0.061, y + 0.045, z, m),
  ]
}
/** lámpara de mesa: pie de cerámica y pantalla cónica */
function tableLamp(x: number, y: number, z: number): Part[] {
  return [
    loft(
      [
        [0, 0.05, 0.05, 0, 2],
        [0.008, 0.055, 0.055, 0, 2],
        [0.05, 0.072, 0.072, 0, 2],
        [0.1, 0.066, 0.066, 0, 2],
        [0.15, 0.03, 0.03, 0, 2],
        [0.165, 0.016, 0.016, 0, 2],
      ],
      x,
      y,
      z,
      'clay',
    ),
    cyl(0.006, 0.09, x, y + 0.2, z, 'metal'),
    {
      ...loft(
        [
          [0, 0.125, 0.125, 0, 2],
          [0.17, 0.088, 0.088, 0, 2],
          [0.17, 0.084, 0.084, 0, 2],
          [0.002, 0.121, 0.121, 0, 2],
        ],
        x,
        y + 0.215,
        z,
        'light',
      ),
      emissive: true,
    },
  ]
}
/** teclado con sus teclas, ratón y tapete */
function keyboard(x: number, y: number, z: number, dark: boolean): Part[] {
  const m = dark ? 'dark' : 'white',
    out: Part[] = [box(0.36, 0.012, 0.125, x, y + 0.008, z, dark ? 'metalDark' : 'metal')]
  for (let j = 0; j < 5; j++) {
    if (j === 4) {
      out.push(
        box(0.13, 0.005, 0.018, x - 0.01, y + 0.0165, z + 0.047, m),
        ...[-0.155, -0.125, -0.095, 0.075, 0.105, 0.135].map((q) => box(0.024, 0.005, 0.018, x + q, y + 0.0165, z + 0.047, m)),
      )
      continue
    }
    for (let i = 0; i < 14; i++) out.push(box(0.021, 0.005, 0.018, x - 0.161 + i * 0.0247, y + 0.0165, z - 0.047 + j * 0.0235, m))
  }
  out.push({ s: 'pillow', size: [0.06, 0.036, 0.105], pos: [x + 0.27, y + 0.016, z + 0.005], m: dark ? 'dark' : 'white' })
  return out
}

function legs(w: number, d: number, hh: number, m: string, inset = 0.05, t = 0.045): Part[] {
  const x = w / 2 - inset - t / 2
  const z = d / 2 - inset - t / 2
  return [
    box(t, hh, t, -x, hh / 2, -z, m),
    box(t, hh, t, x, hh / 2, -z, m),
    box(t, hh, t, -x, hh / 2, z, m),
    box(t, hh, t, x, hh / 2, z, m),
  ]
}

/** Partes de un mueble en su marco local: x = ancho, y = alto, z = fondo (frente en +z). */
export function parts(kind: string, w: number, d: number, h: number): Part[] {
  const g = groupOf(kind)
  switch (g) {
    case 'bed': {
      const two = w > 1.2,
        top = 0.53,
        hb = -d / 2 + 0.075
      const z0 = -d / 2 + 0.66,
        z1 = d / 2 - 0.045,
        dl = z1 - z0
      const over = (out: number, fall: number): [number, number][] => [
        [-out, -fall],
        [-out, -fall / 2],
        [-out, 0],
        [out, 0],
        [out, -fall / 2],
        [out, -fall],
      ]
      const out: Part[] = [
        // base tapizada sobre patas escondidas y colchón
        cush(w + 0.05, 0.25, d - 0.08, 0, 0.215, 0.03, 'main', { crown: 0.002, r: 0.03, wr: 0.0012, cord: 0.004 }),
        ...legs(w - 0.1, d - 0.2, 0.09, 'woodDark', 0.04, 0.05),
        cush(w - 0.03, 0.22, d - 0.15, 0, 0.425, 0.035, 'white', { crown: 0.006, r: 0.055, wr: 0.002, seed: 4 }),
        // edredón que cae por tres lados, su vuelta de sábana y una manta a los pies
        { s: 'drape', size: [w - 0.05, 0.062, dl], pos: [0, top, (z0 + z1) / 2], m: 'linen', k: [0.29, 3, 0.05] },
        cloth(over(w / 2 + 0.045, 0.2), 0.3, 0.022, 0, top + 0.062, z0 + 0.1, 'white', 6, 0.012),
        cloth(over(w / 2 + 0.06, 0.3), Math.min(0.62, d * 0.3), 0.013, 0, top + 0.077, d * 0.24, 'accent', 9, 0.012, [0, 0.025, 0]),
      ]
      // cabecera acolchada en canales verticales
      const k = Math.max(3, Math.round((w + 0.1) / 0.24)),
        pw = (w + 0.1) / k
      for (let i = 0; i < k; i++)
        out.push(
          cush(
            pw + 0.004,
            0.1,
            0.86,
            -(w + 0.1) / 2 + pw * (i + 0.5),
            0.72,
            hb - 0.015,
            'main',
            { crown: 0.012, r: 0.035, wr: 0.0015, seed: i + 2 },
            [UP, 0, 0],
          ),
        )
      // almohadas en dos filas y un cojín al frente
      for (const q of two ? [-1, 1] : [0]) {
        const pw2 = Math.min(0.7, two ? w * 0.47 : w * 0.8),
          x = q * w * 0.245
        out.push(thr(pw2, 0.5, 0.2, x, top + 0.225, -d / 2 + 0.235, 'white', 11 + q, [-0.42, q * 0.03, q * 0.02], 0.06))
        out.push(thr(pw2 * 0.94, 0.42, 0.18, x * 0.97, top + 0.175, -d / 2 + 0.4, 'linen', 21 + q, [-0.62, q * -0.04, q * -0.03], 0.1))
      }
      out.push(thr(Math.min(0.56, w * 0.5), 0.3, 0.14, 0.02, top + 0.155, -d / 2 + 0.575, 'accent', 31, [-0.6, 0.05, 0.02], 0.05, 0.004))
      return out
    }
    case 'night':
      return [
        box(w, h - 0.12, d, 0, (h - 0.12) / 2 + 0.12, 0, 'wood'),
        ...legs(w, d, 0.12, 'woodDark', 0.03, 0.035),
        box(w - 0.06, 0.012, 0.012, 0, h * 0.62, d / 2 + 0.004, 'woodDark'),
        ...deco([...tableLamp(-w * 0.16, h, -d * 0.12), ...books(w * 0.2, h, d * 0.1, 2, UP + 0.2)]),
      ]
    case 'wardrobe': {
      // costados y repisa a la vista, puertas con entrecalle, jaladeras largas y zoclo remetido
      const t = 0.022,
        y0 = 0.07,
        hh = h - y0 - t,
        n = Math.max(2, Math.round(w / 0.5)),
        pw = (w - t * 2) / n
      const out: Part[] = [
        box(w - 0.04, y0, d - 0.08, 0, y0 / 2, -0.03, 'dark'),
        box(w - t * 2, hh - 0.01, d - 0.045, 0, y0 + hh / 2, -0.018, 'dark'),
        box(t, h, d, -w / 2 + t / 2, h / 2, 0, 'wood'),
        box(t, h, d, w / 2 - t / 2, h / 2, 0, 'wood'),
        box(w, t, d, 0, h - t / 2, 0, 'wood'),
      ]
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + t + pw * (i + 0.5),
          s = i % 2 ? -1 : 1
        out.push(box(pw - 0.004, hh - 0.006, 0.021, x, y0 + hh / 2, d / 2 - 0.0125, 'wood'))
        out.push(box(0.011, 0.62, 0.016, x + s * (pw / 2 - 0.035), y0 + hh * 0.48, d / 2 + 0.014, 'metalDark'))
      }
      if (h < 2.3)
        out.push(...deco([box(0.42, 0.2, 0.32, -w * 0.22, h + 0.1, 0, 'clay'), box(0.43, 0.05, 0.33, -w * 0.22, h + 0.19, 0, 'clay')]))
      return out
    }
    case 'dresser': {
      const out: Part[] = [box(w, h - 0.1, d, 0, (h - 0.1) / 2 + 0.1, 0, 'wood'), ...legs(w, d, 0.1, 'woodDark', 0.03, 0.04)]
      for (let i = 1; i < 3; i++) out.push(box(w - 0.06, 0.012, 0.012, 0, 0.1 + ((h - 0.1) * i) / 3, d / 2 + 0.004, 'woodDark'))
      out.push(
        ...deco([
          vase(-w * 0.32, h, 0, 0.26, 0.085, 'clay'),
          ...sprigs(-w * 0.32, h + 0.2, 0, 0.42, 5),
          ...books(w * 0.2, h, 0, 3, 0.1),
          bowl(w * 0.2, h + 0.082, 0, 0.06, 'ceramic'),
        ]),
      )
      return out
    }
    case 'sofa': {
      const seats = w > 1.9 ? 3 : 2
      const arm = 0.19,
        sw = (w - arm * 2) / seats,
        by = 0.11,
        zb = -d / 2
      const out: Part[] = [
        cush(w - 0.03, 0.19, d - 0.05, 0, by + 0.095, 0, 'main', { crown: 0.002, r: 0.025, wr: 0.001 }),
        cush(w - arm * 2 + 0.04, 0.6, 0.2, 0, by + 0.3, zb + 0.105, 'main', { crown: 0.006, r: 0.05, wr: 0.0025, seed: 2, cord: 0.0045 }),
        ...legs(w, d, by + 0.02, 'woodDark', 0.07, 0.035),
      ]
      for (const s of [-1, 1])
        out.push(
          cush(arm, 0.5, d - 0.02, s * (w / 2 - arm / 2), by + 0.25, 0, 'main', {
            crown: 0.012,
            r: 0.05,
            wr: 0.003,
            seed: 5 + s,
            cord: 0.0045,
          }),
        )
      for (let i = 0; i < seats; i++) {
        const x = -w / 2 + arm + sw * (i + 0.5)
        out.push(
          cush(sw - 0.004, 0.18, d - 0.17, x, 0.385, 0.095, 'mainLight', { crown: 0.03, r: 0.05, wr: 0.0055, seed: 11 + i, cord: 0.005 }),
        )
        out.push(
          cush(
            sw - 0.012,
            0.19,
            0.44,
            x,
            0.675,
            zb + 0.285,
            'mainLight',
            { crown: 0.045, r: 0.065, wr: 0.009, seed: 21 + i, cord: 0.004 },
            [UP - 0.2, 0, i % 2 ? 0.012 : -0.01],
          ),
        )
      }
      // cojines sueltos y una manta echada sobre un brazo
      out.push(thr(0.5, 0.5, 0.17, -w / 2 + arm + 0.25, 0.7, zb + 0.47, 'accent', 3, [-0.34, 0.28, 0.1], 0.14, 0.004))
      if (seats > 2) out.push(thr(0.44, 0.44, 0.16, -w / 2 + arm + 0.56, 0.665, zb + 0.53, 'linen', 5, [-0.4, 0.08, -0.14], 0.12))
      out.push(thr(0.5, 0.5, 0.17, w / 2 - arm - 0.25, 0.7, zb + 0.47, 'linen', 7, [-0.34, -0.26, -0.08], 0.15, 0.004))
      const q = arm / 2 + 0.014
      out.push(
        cloth(
          [
            [-q, -0.12],
            [-q, -0.04],
            [-q, 0.004],
            [q, 0.004],
            [q, -0.1],
            [q, -0.36],
          ],
          0.46,
          0.012,
          w / 2 - arm / 2,
          by + 0.505,
          d * 0.1,
          'accent',
          13,
          0.009,
          [0, 0.03, 0],
        ),
      )
      return out
    }
    case 'armchair':
      return [
        cush(w - 0.05, 0.16, d - 0.06, 0, 0.2, 0, 'main', { crown: 0.002, r: 0.025, wr: 0.001 }),
        cush(w - 0.3, 0.56, 0.17, 0, 0.42, -d / 2 + 0.09, 'main', { crown: 0.006, r: 0.05, cord: 0.004 }),
        ...[-1, 1].map((s) =>
          cush(0.15, 0.46, d - 0.03, s * (w / 2 - 0.075), 0.35, 0, 'main', { crown: 0.01, r: 0.045, seed: 4 + s, cord: 0.004 }),
        ),
        cush(w - 0.31, 0.17, d - 0.17, 0, 0.365, 0.08, 'mainLight', { crown: 0.03, r: 0.05, wr: 0.005, seed: 8, cord: 0.005 }),
        cush(w - 0.32, 0.17, 0.42, 0, 0.64, -d / 2 + 0.25, 'mainLight', { crown: 0.04, r: 0.06, wr: 0.008, seed: 9, cord: 0.004 }, [
          UP - 0.2,
          0,
          0,
        ]),
        ...legs(w, d, 0.13, 'woodDark', 0.06, 0.035),
      ]
    case 'coffee':
      return [
        box(w, 0.04, d, 0, h - 0.02, 0, 'wood'),
        box(w - 0.12, 0.02, d - 0.12, 0, 0.14, 0, 'wood'),
        ...legs(w, d, h - 0.04, 'woodDark'),
        ...deco([
          ...books(-w * 0.2, h, 0, 3, 0.2),
          bowl(-w * 0.2, h + 0.082, 0, 0.055, 'clay'),
          vase(w * 0.2, h, -d * 0.08, 0.17, 0.065, 'ceramic', true),
          ...sprigs(w * 0.2, h + 0.14, -d * 0.08, 0.24, 4),
          ...mug(w * 0.02, h, d * 0.2, 'ceramic'),
        ]),
      ]
    case 'tv': {
      const sw = Math.min(w * 0.85, 1.45),
        sh = sw * 0.565,
        y0 = 0.13,
        hh = h - y0,
        ty = h + 0.07
      const out: Part[] = [
        // consola volada sobre un marco delgado; frentes de listones y un nicho al centro
        box(w, 0.024, d, 0, h - 0.012, 0, 'wood'),
        box(w, 0.024, d, 0, y0 + 0.012, 0, 'wood'),
        box(0.024, hh, d, -w / 2 + 0.012, y0 + hh / 2, 0, 'wood'),
        box(0.024, hh, d, w / 2 - 0.012, y0 + hh / 2, 0, 'wood'),
        box(w - 0.04, hh - 0.04, 0.012, 0, y0 + hh / 2, -d / 2 + 0.02, 'dark'),
        box(w * 0.92, 0.02, 0.02, 0, y0 - 0.01, d / 2 - 0.06, 'metalDark'),
        box(w * 0.92, 0.02, 0.02, 0, y0 - 0.01, -d / 2 + 0.06, 'metalDark'),
        ...legs(w, d, y0, 'metalDark', 0.06, 0.02),
        // pantalla delgada con marco fino, dos pies y barra de sonido
        box(sw, sh, 0.012, 0, ty + sh / 2, -0.02, 'dark'),
        box(sw * 0.7, sh * 0.45, 0.03, 0, ty + sh * 0.3, -0.038, 'dark'),
        { ...box(sw - 0.012, sh - 0.02, 0.004, 0, ty + sh / 2 + 0.003, -0.0125, 'screen'), emissive: true },
        ...[-1, 1].flatMap((s) => [
          box(0.02, 0.008, 0.24, s * sw * 0.36, h + 0.004, -0.02, 'metalDark'),
          box(0.02, 0.075, 0.012, s * sw * 0.36, h + 0.035, -0.02, 'metalDark'),
        ]),
        cush(Math.min(0.85, sw * 0.62), 0.055, 0.085, 0, h + 0.029, 0.1, 'dark', { crown: 0, r: 0.02, wr: 0 }),
      ]
      const side = w * 0.33
      for (const s of [-1, 1]) {
        const cx = s * (w / 2 - 0.024 - side / 2),
          n = Math.round(side / 0.028)
        out.push(box(side, hh - 0.052, 0.014, cx, y0 + hh / 2, d / 2 - 0.03, 'dark'))
        for (let i = 0; i < n; i++)
          out.push(box(0.017, hh - 0.054, 0.014, cx - side / 2 + (side * (i + 0.5)) / n, y0 + hh / 2, d / 2 - 0.016, 'wood'))
      }
      out.push(box(0.3, 0.06, 0.2, 0, y0 + 0.056, -0.02, 'metalDark'))
      if (w / 2 - sw / 2 > 0.1)
        out.push(...deco([vase(w / 2 - 0.09, h, 0.03, 0.2, 0.055, 'clay', true), ...sprigs(w / 2 - 0.09, h + 0.16, 0.03, 0.3, 4)]))
      return out
    }
    case 'shelf': {
      const out: Part[] = [
        box(0.03, h, d, -w / 2 + 0.015, h / 2, 0, 'wood'),
        box(0.03, h, d, w / 2 - 0.015, h / 2, 0, 'wood'),
        box(w, h, 0.015, 0, h / 2, -d / 2 + 0.008, 'wood'),
      ]
      const n = Math.max(3, Math.round(h / 0.38))
      const cols = ['accent', 'white', 'woodDark', 'fabric', 'stone']
      for (let i = 0; i <= n; i++) {
        const y = 0.02 + ((h - 0.04) * i) / n
        out.push(box(w - 0.06, 0.025, d - 0.02, 0, y, 0.005, 'wood'))
        if (i < n) {
          const gap = (h - 0.04) / n
          let x = -w / 2 + 0.06
          let k = i * 3
          while (x < w / 2 - 0.12) {
            const bw = 0.03 + ((k * 7) % 4) * 0.012
            const bh = gap * (0.55 + ((k * 5) % 4) * 0.08)
            if ((k * 3) % 7 !== 0) out.push(box(bw, bh, d * 0.6, x + bw / 2, y + 0.013 + bh / 2, 0, cols[k % cols.length]))
            x += bw + 0.006
            k++
          }
        }
      }
      return out
    }
    case 'rug': {
      // pelo corto con la orilla viva y flecos en las dos puntas
      const n = Math.round(d / 0.022)
      return [
        { s: 'cushion', size: [w - 0.1, 0.016, d], pos: [0, 0.008, 0], m: 'rug', k: [0, 0.0075, 0.0016, 3, 0] },
        ...[-1, 1].flatMap((q) =>
          Array.from({ length: n }, (_, i): Part => ({
            ...box(0.052 + ((i * 7) % 5) * 0.003, 0.004, 0.007, q * (w / 2 - 0.026), 0.003, -d / 2 + (d * (i + 0.5)) / n, 'rugLight'),
            rot: [0, (((i * 13) % 7) - 3) * 0.06, 0],
          })),
        ),
      ]
    }
    case 'plant':
      return [
        cyl(0.16, 0.3, 0, 0.15, 0, 'pot'),
        cyl(0.02, 0.5, 0, 0.5, 0, 'woodDark'),
        sph(0.24, 0, 0.9, 0, 'plant'),
        sph(0.18, 0.12, 1.08, 0.06, 'plantLight'),
        sph(0.17, -0.11, 1.02, -0.08, 'plant'),
        sph(0.14, 0.02, 1.2, -0.04, 'plantLight'),
      ]
    case 'ceiling':
      // plafón pegado al techo: `h` es la altura de montaje
      return [cyl(0.19, 0.035, 0, h - 0.018, 0, 'white'), { ...cyl(0.15, 0.02, 0, h - 0.045, 0, 'light'), emissive: true }]
    case 'outlet':
      return [box(0.085, 0.125, 0.012, 0, 0.35, -d / 2 + 0.006, 'white'), box(0.04, 0.05, 0.004, 0, 0.35, -d / 2 + 0.014, 'dark')]
    case 'lamp':
      return [
        cyl(0.14, 0.025, 0, 0.012, 0, 'dark'),
        cyl(0.012, h - 0.3, 0, (h - 0.3) / 2, 0, 'dark'),
        { ...cyl(0.16, 0.28, 0, h - 0.14, 0, 'light'), emissive: true },
      ]
    case 'desk': {
      const gamer = kind === 'gaming_desk',
        top = gamer ? 'dark' : 'wood',
        back = -d / 2
      const out: Part[] = [box(w, 0.028, d, 0, h - 0.014, 0, top)]
      // marcos de acero a los lados y cajonera bajo la cubierta
      for (const s of [-1, 1]) {
        const x = s * (w / 2 - 0.05)
        out.push(box(0.045, 0.02, d - 0.06, x, 0.01, 0, 'metalDark'), box(0.045, 0.02, d - 0.1, x, h - 0.038, 0, 'metalDark'))
        for (const z of [-1, 1]) out.push(box(0.045, h - 0.05, 0.02, x, h / 2 - 0.01, z * (d / 2 - 0.06), 'metalDark'))
      }
      out.push(box(w - 0.14, 0.05, 0.016, 0, h - 0.055, back + 0.08, 'metalDark'))
      const mon = (x: number, ry: number, mw = 0.61) => {
        const mh = mw * 0.575,
          my = h + 0.13 + mh / 2,
          z = back + 0.2,
          sn = Math.sin(ry),
          cs = Math.cos(ry)
        out.push(
          { ...box(mw, mh, 0.011, x, my, z, 'dark'), rot: [0, ry, 0] },
          { ...box(mw * 0.5, mh * 0.5, 0.028, x - sn * 0.016, my, z - cs * 0.016, 'dark'), rot: [0, ry, 0] },
        )
        out.push({
          ...box(mw - 0.012, mh - 0.02, 0.003, x + sn * 0.0065, my + 0.004, z + cs * 0.0065, 'screen'),
          rot: [0, ry, 0],
          emissive: true,
        })
        out.push(
          { ...box(0.05, 0.26, 0.012, x - sn * 0.035, h + 0.14, z - cs * 0.035, 'metal'), rot: [0, ry, 0] },
          { ...box(0.24, 0.008, 0.18, x - sn * 0.01, h + 0.004, z - cs * 0.01, 'metal'), rot: [0, ry, 0] },
        )
      }
      if (gamer) {
        mon(-0.325, 0.2, 0.6)
        mon(0.325, -0.2, 0.6)
        // tapete, torre con costado de vidrio y ventiladores encendidos
        out.push(
          box(Math.min(0.9, w - 0.4), 0.003, 0.34, -0.06, h + 0.0015, d / 2 - 0.2, 'metalDark'),
          ...keyboard(-0.12, h + 0.003, d / 2 - 0.21, true),
        )
        const tx = w / 2 - 0.14
        out.push(
          box(0.2, 0.02, 0.42, tx, h + 0.24 + 0.2, 0, 'dark'),
          box(0.2, 0.02, 0.42, tx, h + 0.02, 0, 'dark'),
          box(0.012, 0.42, 0.42, tx + 0.094, h + 0.23, 0, 'dark'),
          box(0.2, 0.42, 0.012, tx, h + 0.23, -0.204, 'dark'),
          box(0.2, 0.42, 0.012, tx, h + 0.23, 0.204, 'dark'),
          box(0.02, 0.36, 0.36, tx + 0.07, h + 0.23, 0, 'metalDark'),
          box(0.09, 0.045, 0.27, tx, h + 0.2, -0.03, 'dark'),
        )
        for (let i = 0; i < 3; i++)
          out.push({ ...cyl(0.05, 0.012, tx - 0.02, h + 0.1 + i * 0.125, 0.188, 'rgb', [UP, 0, 0]), emissive: true })
        out.push(box(0.004, 0.4, 0.4, tx - 0.099, h + 0.23, 0, 'glass'))
      } else {
        const cw = 0.4,
          cx = w / 2 - 0.09 - cw / 2,
          ch = 0.36
        if (w > 1.1) {
          out.push(box(cw, ch, d - 0.16, cx, h - 0.05 - ch / 2, -0.02, top))
          for (let i = 0; i < 2; i++)
            out.push(
              box(cw - 0.012, ch / 2 - 0.008, 0.018, cx, h - 0.05 - ch * (0.25 + i * 0.5), d / 2 - 0.09, top),
              box(0.12, 0.01, 0.014, cx, h - 0.075 - ch * 0.5 * i, d / 2 - 0.075, 'metalDark'),
            )
        }
        mon(-0.08, 0)
        out.push(...keyboard(-0.1, h, d / 2 - 0.2, false))
        out.push(...books(w / 2 - 0.2, h, back + 0.17, 3, 0.15), ...mug(w / 2 - 0.2, h, d / 2 - 0.26, 'clay'))
        // lámpara articulada
        const lx = -w / 2 + 0.17,
          lz = back + 0.15
        out.push(
          cyl(0.07, 0.014, lx, h + 0.007, lz, 'metalDark'),
          cyl(0.007, 0.34, lx + 0.03, h + 0.175, lz, 'metalDark', [0, 0, -0.18]),
          cyl(0.007, 0.3, lx + 0.17, h + 0.43, lz + 0.03, 'metalDark', [0.2, 0, -0.95]),
          sph(0.013, lx + 0.06, h + 0.345, lz, 'metalDark'),
        )
        out.push(
          loft(
            [
              [0, 0.062, 0.062, 0, 2],
              [0.02, 0.06, 0.06, 0, 2],
              [0.075, 0.028, 0.028, 0, 2],
              [0.09, 0.012, 0.012, 0, 2],
            ],
            lx + 0.29,
            h + 0.44,
            lz + 0.06,
            'metalDark',
          ),
          { ...cyl(0.05, 0.006, lx + 0.29, h + 0.442, lz + 0.06, 'light'), emissive: true },
        )
      }
      return out
    }
    case 'ochair': {
      const out: Part[] = [
        cush(0.51, 0.085, 0.5, 0, 0.485, 0.02, 'main', { crown: 0.016, r: 0.038, wr: 0.003, cord: 0.003 }),
        box(0.36, 0.02, 0.34, 0, 0.432, 0, 'dark'),
        cush(0.46, 0.06, 0.56, 0, 0.86, -0.235, 'main', { crown: 0.018, r: 0.028, wr: 0.002, seed: 6, cord: 0.003 }, [UP - 0.14, 0, 0]),
        box(0.07, 0.34, 0.018, 0, 0.6, -0.262, 'dark'),
        box(0.07, 0.016, 0.24, 0, 0.435, -0.16, 'dark'),
        cyl(0.026, 0.2, 0, 0.33, 0, 'metal'),
        cyl(0.036, 0.16, 0, 0.18, 0, 'dark'),
        cyl(0.05, 0.05, 0, 0.1, 0, 'dark'),
      ]
      for (let i = 0; i < 5; i++) {
        const a = (i * Math.PI * 2) / 5 + 0.3,
          c = Math.cos(a),
          s = Math.sin(a)
        out.push({ ...box(0.27, 0.026, 0.042, c * 0.15, 0.088, s * 0.15, 'dark'), rot: [0, -a, 0] })
        out.push(
          { ...cyl(0.028, 0.036, c * 0.275, 0.029, s * 0.275, 'metalDark'), rot: [0, -a + 0.6, UP] },
          cyl(0.01, 0.04, c * 0.275, 0.066, s * 0.275, 'metalDark'),
        )
      }
      for (const s of [-1, 1])
        out.push(
          cush(0.075, 0.03, 0.26, s * 0.285, 0.695, 0, 'dark', { crown: 0.003, r: 0.013, wr: 0 }),
          box(0.03, 0.22, 0.045, s * 0.285, 0.58, -0.02, 'dark'),
          box(0.11, 0.018, 0.045, s * 0.24, 0.47, -0.02, 'dark'),
        )
      return out
    }
    case 'table':
      return [
        box(w, 0.045, d, 0, h - 0.022, 0, 'wood'),
        ...legs(w, d, h - 0.045, 'woodDark', 0.07, 0.06),
        // camino de mesa, florero y frutero
        ...deco([
          cloth(
            [
              [-w * 0.34, 0],
              [0, 0.001],
              [w * 0.34, 0],
            ],
            Math.min(0.34, d * 0.4),
            0.003,
            0,
            h,
            0,
            'linen',
            3,
            0.001,
          ),
          vase(-0.04, h + 0.004, 0, 0.24, 0.08, 'clay'),
          ...sprigs(-0.04, h + 0.2, 0, 0.4, 6),
          bowl(w * 0.2, h + 0.004, 0.01, 0.12, 'ceramic'),
          ...[
            [0, 0],
            [0.055, 0.03],
            [-0.045, 0.04],
            [0.01, -0.055],
          ].map(([a, b], i) => sph(0.036, w * 0.2 + a, h + 0.062 + (i ? 0 : 0.02), 0.01 + b, i % 2 ? 'fruit' : 'fruit2')),
        ]),
      ]
    case 'chair':
      return [
        box(w - 0.03, 0.04, d - 0.03, 0, 0.46, 0, 'main'),
        box(w - 0.03, 0.4, 0.035, 0, 0.7, -d / 2 + 0.03, 'wood'),
        ...legs(w, d, 0.44, 'woodDark', 0.02, 0.035),
      ]
    case 'counter':
    case 'island': {
      const out = baseCabinet(w, d, h)
      out.push(box(w + 0.02, 0.04, d + 0.02, 0, h - 0.02, 0, 'stone'))
      if (g === 'island')
        out.push(
          bowl(0, h, 0, 0.15, 'clay'),
          ...[
            [0, 0],
            [0.07, 0.03],
            [-0.06, 0.045],
            [0.02, -0.07],
            [-0.055, -0.05],
          ].map(([a, b], i) => sph(0.038, a, h + 0.075 + (i ? 0 : 0.022), b, i % 2 ? 'fruit' : 'fruit2')),
        )
      else if (w > 0.7) {
        // tabla recargada, frascos y un cuenco: lo que vive en cualquier barra
        const z = -d / 2 + 0.09
        out.push({ ...box(0.24, 0.36, 0.018, -w * 0.3, h + 0.178, z - 0.02, 'wood'), rot: [-0.13, 0, 0] })
        for (let i = 0; i < 3; i++) {
          const r = 0.05 - i * 0.006,
            hh = 0.19 - i * 0.035,
            x = w * 0.16 + i * 0.115
          out.push(
            loft(
              [
                [0, r * 0.95, r * 0.95, 0, 2],
                [0.004, r, r, 0, 2],
                [hh - 0.006, r, r, 0, 2],
                [hh, r * 0.95, r * 0.95, 0, 2],
              ],
              x,
              h,
              z + 0.02,
              i === 1 ? 'clay' : 'ceramic',
            ),
            cyl(r * 1.02, 0.016, x, h + hh + 0.008, z + 0.02, 'wood'),
            sph(0.009, x, h + hh + 0.022, z + 0.02, 'wood'),
          )
        }
      }
      return out
    }
    case 'sink': {
      // cubierta en cuatro piezas alrededor de una tarja que sí tiene fondo
      const hw = Math.min(0.3, w * 0.36),
        z0 = -d / 2 + 0.15,
        z1 = d / 2 - 0.075,
        cz = (z0 + z1) / 2,
        hd = (z1 - z0) / 2
      const W = w + 0.02,
        D = d + 0.02,
        y = h - 0.02
      return [
        ...baseCabinet(w, d, h, true),
        box(W, 0.04, z0 + D / 2, 0, y, (z0 - D / 2) / 2, 'stone'),
        box(W, 0.04, D / 2 - z1, 0, y, (z1 + D / 2) / 2, 'stone'),
        box(W / 2 - hw, 0.04, z1 - z0, -(W / 2 + hw) / 2, y, cz, 'stone'),
        box(W / 2 - hw, 0.04, z1 - z0, (W / 2 + hw) / 2, y, cz, 'stone'),
        loft(
          [
            [-0.04, hw + 0.012, hd + 0.012, 0, 9],
            [-0.041, hw - 0.004, hd - 0.004, 0, 9],
            [-0.17, hw - 0.012, hd - 0.012, 0, 8],
            [-0.2, hw - 0.03, hd - 0.03, 0, 6],
            [-0.206, hw * 0.4, hd * 0.4, 0, 3],
            [-0.208, 0.001, 0.001, 0, 2],
          ],
          0,
          h,
          cz,
          'steel',
        ),
        cyl(0.035, 0.006, 0, h - 0.204, cz, 'chrome'),
        ...faucet(0, h, -d / 2 + 0.085, 0.34, 0.2),
      ]
    }
    case 'stove': {
      // cubierta de vidrio, horno con ventana y jaladera, y perillas
      const out: Part[] = [
        box(w - 0.004, h - 0.07, d - 0.05, 0, 0.05 + (h - 0.07) / 2, -0.02, 'steel'),
        box(w - 0.02, 0.06, d - 0.1, 0, 0.03, -0.03, 'dark'),
        box(w, 0.012, d, 0, h - 0.006, 0, 'glassTop'),
        box(w - 0.008, h * 0.62, 0.022, 0, 0.17 + h * 0.31, d / 2 - 0.034, 'steel'),
        box(w - 0.12, h * 0.36, 0.006, 0, 0.17 + h * 0.28, d / 2 - 0.0215, 'glassTop'),
        box(w - 0.008, 0.1, 0.022, 0, 0.112, d / 2 - 0.034, 'steel'),
        cyl(0.009, w - 0.12, 0, 0.17 + h * 0.555, d / 2 + 0.012, 'chrome', [0, 0, UP]),
        ...[-1, 1].map((s) => cyl(0.007, 0.035, s * (w / 2 - 0.1), 0.17 + h * 0.555, d / 2 - 0.006, 'chrome', [UP, 0, 0])),
      ]
      for (let i = 0; i < 5; i++) out.push(cyl(0.019, 0.026, (i - 2) * w * 0.17, h - 0.06, d / 2 - 0.018, 'metalDark', [UP, 0, 0]))
      for (const [x, z, r] of [
        [-0.23, -0.2, 0.09],
        [0.23, -0.2, 0.075],
        [-0.23, 0.17, 0.075],
        [0.23, 0.17, 0.1],
      ])
        out.push(
          loft(
            [
              [0, r, r, 0, 2],
              [0.0022, r, r, 0, 2],
              [0.0022, r - 0.003, r - 0.003, 0, 2],
              [0.0016, r - 0.0035, r - 0.0035, 0, 2],
              [0.0016, 0.001, 0.001, 0, 2],
            ],
            x * w,
            h,
            z * d,
            'burner',
          ),
        )
      // olla con tapa
      const px = -0.23 * w,
        pz = -0.2 * d
      out.push(
        loft(
          [
            [0, 0.092, 0.092, 0, 2],
            [0.006, 0.098, 0.098, 0, 2],
            [0.115, 0.1, 0.1, 0, 2],
            [0.12, 0.103, 0.103, 0, 2],
            [0.126, 0.1, 0.1, 0, 2],
            [0.142, 0.06, 0.06, 0, 2],
            [0.147, 0.001, 0.001, 0, 2],
          ],
          px,
          h + 0.001,
          pz,
          'steel',
        ),
        cyl(0.016, 0.018, px, h + 0.158, pz, 'dark'),
        ...[-1, 1].map((s) => box(0.035, 0.01, 0.06, px + s * 0.115, h + 0.095, pz, 'dark')),
      )
      return out
    }
    case 'fridge': {
      const y1 = h * 0.36,
        f = d / 2
      return [
        box(w - 0.006, h - 0.03, d - 0.075, 0, 0.03 + (h - 0.03) / 2, -0.037, 'metalDark'),
        box(w - 0.04, 0.03, d - 0.1, 0, 0.015, -0.04, 'dark'),
        // dos puertas con su hueco oscuro y jaladeras de barra
        box(w, h - y1 - 0.008, 0.062, 0, y1 + 0.004 + (h - y1 - 0.008) / 2, f - 0.032, 'steel'),
        box(w, y1 - 0.045, 0.062, 0, 0.038 + (y1 - 0.045) / 2, f - 0.032, 'steel'),
        cyl(0.0105, 0.72, -w / 2 + 0.06, y1 + 0.48, f + 0.034, 'chrome'),
        cyl(0.0105, w - 0.16, 0, y1 - 0.075, f + 0.034, 'chrome', [0, 0, UP]),
        ...[0.16, 0.8].map((q) => cyl(0.008, 0.034, -w / 2 + 0.06, y1 + q, f + 0.016, 'chrome', [UP, 0, 0])),
        ...[-1, 1].map((s) => cyl(0.008, 0.034, s * (w / 2 - 0.12), y1 - 0.075, f + 0.016, 'chrome', [UP, 0, 0])),
      ]
    }
    case 'toilet': {
      // taza de una pieza con el faldón cerrado, asiento y tapa delgados, y tanque esbelto
      const W = Math.min(w, 0.42) / 2,
        R = Math.min(0.235, d * 0.36),
        cz = d / 2 - R,
        tz = -d / 2 + 0.09
      const back = (cz - R + d / 2) / 2
      return [
        loft(
          [
            [0, W * 0.6, R * 0.86, -0.045, 3],
            [0.012, W * 0.63, R * 0.89, -0.045, 3],
            [0.16, W * 0.66, R * 0.9, -0.04, 2.9],
            [0.27, W * 0.78, R * 0.94, -0.022, 2.6],
            [0.345, W * 0.93, R * 0.985, -0.004, 2.35],
            [0.385, W * 0.96, R, 0, 2.3],
            [0.396, W * 0.945, R * 0.985, 0, 2.3],
            [0.398, W * 0.8, R * 0.85, 0, 2.3],
          ],
          0,
          0,
          cz,
          'ceramic',
        ),
        // cuerpo que une la taza con el muro
        box(W * 1.36, 0.37, d - R * 1.6, 0, 0.185, -d / 2 + (d - R * 1.6) / 2, 'ceramic'),
        box(W * 1.7, 0.03, Math.max(0.1, back * 2 + 0.1), 0, 0.383, -d / 2 + back + 0.05, 'ceramic'),
        loft(
          [
            [0, W * 0.94, R * 0.98, 0, 2.3],
            [0.004, W * 0.97, R, 0, 2.3],
            [0.012, W * 0.97, R, 0, 2.3],
            [0.016, W * 0.95, R * 0.985, 0, 2.3],
          ],
          0,
          0.4,
          cz,
          'ceramic',
        ),
        loft(
          [
            [0, W * 0.95, R * 0.985, 0, 2.3],
            [0.003, W * 0.98, R * 1.004, 0, 2.3],
            [0.013, W * 0.98, R * 1.004, 0, 2.3],
            [0.019, W * 0.95, R * 0.975, 0, 2.3],
            [0.024, W * 0.7, R * 0.75, 0, 2.2],
            [0.0255, 0.001, 0.001, 0, 2],
          ],
          0,
          0.419,
          cz,
          'ceramic',
        ),
        cyl(0.011, W * 1.1, 0, 0.428, cz - R * 0.93, 'chrome', [0, 0, Math.PI / 2]),
        { ...box(W * 1.86, Math.max(0.3, h - 0.43), 0.165, 0, 0.4 + Math.max(0.3, h - 0.43) / 2, tz, 'ceramic') },
        box(W * 1.93, 0.026, 0.178, 0, 0.4 + Math.max(0.3, h - 0.43) + 0.014, tz, 'ceramic'),
        cyl(0.021, 0.006, 0, 0.4 + Math.max(0.3, h - 0.43) + 0.029, tz, 'chrome'),
      ]
    }
    case 'basin': {
      // mueble suspendido de madera, cubierta de piedra, lavabo oval con fondo y espejo con luz atrás
      const top = h - 0.02,
        ch = 0.4,
        bw = Math.min(0.24, w * 0.38),
        bd = Math.min(0.185, d * 0.38),
        bz = 0.03
      return [
        box(w, ch, d - 0.03, 0, top - 0.02 - ch / 2, -0.015, 'wood'),
        box(w - 0.012, 0.007, 0.004, 0, top - 0.02 - ch * 0.5, d / 2 - 0.0295, 'dark'),
        box(w - 0.012, 0.012, 0.006, 0, top - 0.028, d / 2 - 0.031, 'dark'),
        box(w + 0.01, 0.024, d, 0, top - 0.008, 0, 'stone'),
        loft(
          [
            [0, bw * 0.62, bd * 0.62, 0, 2],
            [0.006, bw * 0.68, bd * 0.68, 0, 2],
            [0.06, bw * 0.92, bd * 0.92, 0, 2.1],
            [0.112, bw, bd, 0, 2.2],
            [0.118, bw * 0.985, bd * 0.98, 0, 2.2],
            [0.117, bw * 0.955, bd * 0.945, 0, 2.2],
            [0.07, bw * 0.87, bd * 0.86, 0, 2.1],
            [0.03, bw * 0.62, bd * 0.6, 0, 2],
            [0.018, bw * 0.3, bd * 0.3, 0, 2],
            [0.016, 0.001, 0.001, 0, 2],
          ],
          0,
          top + 0.004,
          bz,
          'ceramic',
        ),
        cyl(0.02, 0.005, 0, top + 0.024, bz, 'chrome'),
        ...faucet(0, top + 0.004, Math.max(-d / 2 + 0.045, bz - bd - 0.035), 0.27, Math.min(0.15, bd + 0.02)),
        // dispensador y vaso
        ...(w > 0.55
          ? [
              cyl(0.026, 0.12, w / 2 - 0.05, top + 0.064, -d / 2 + 0.09, 'dark'),
              cyl(0.006, 0.035, w / 2 - 0.05, top + 0.14, -d / 2 + 0.09, 'chrome'),
              box(0.012, 0.008, 0.045, w / 2 - 0.05, top + 0.158, -d / 2 + 0.105, 'chrome'),
            ]
          : []),
        { ...box(w * 0.86, 0.84, 0.012, 0, 1.52, -d / 2 + 0.012, 'light'), emissive: true },
        box(w * 0.92, 0.9, 0.014, 0, 1.52, -d / 2 + 0.028, 'mirror'),
      ]
    }
    case 'shower': {
      const x = w / 2 - 0.012,
        z = d / 2 - 0.012,
        top = Math.min(h, 2.05),
        gy = 0.055 + (top - 0.055) / 2,
        gh = top - 0.055
      const px = -w / 2 + 0.05,
        pz = -d / 2 + 0.05
      return [
        // plato con borde y caída al centro
        loft(
          [
            [0, w / 2, d / 2, 0, 24],
            [0.045, w / 2, d / 2, 0, 24],
            [0.05, w / 2 - 0.006, d / 2 - 0.006, 0, 24],
            [0.049, w / 2 - 0.05, d / 2 - 0.05, 0, 20],
            [0.034, w / 2 - 0.065, d / 2 - 0.065, 0, 16],
            [0.028, 0.08, 0.08, 0, 4],
            [0.027, 0.001, 0.001, 0, 2],
          ],
          0,
          0,
          0,
          'ceramic',
        ),
        cyl(0.045, 0.005, 0, 0.031, 0, 'chrome'),
        box(0.009, gh, d - 0.02, x, gy, 0, 'glass'),
        box(w * 0.5 - 0.01, gh, 0.009, -w / 4, gy, z, 'glass'),
        box(w * 0.5 - 0.016, gh - 0.02, 0.009, w / 4, gy, z, 'glass'),
        // perfiles delgados
        box(0.018, 0.018, d, x, top, 0, 'metalDark'),
        box(w, 0.018, 0.018, 0, top, z, 'metalDark'),
        box(0.018, 0.014, d, x, 0.056, 0, 'metalDark'),
        box(w, 0.014, 0.018, 0, 0.056, z, 'metalDark'),
        box(0.018, top, 0.018, x, top / 2, z, 'metalDark'),
        cyl(0.008, 0.32, 0.05, 1.02, z + 0.03, 'metalDark'),
        // columna, brazo y regadera de lluvia
        cyl(0.0115, 1.18, px, 1.5, pz + w * 0.28, 'chrome'),
        cyl(0.0115, w * 0.42, px + w * 0.21, 2.085, pz + w * 0.28, 'chrome', [0, 0, Math.PI / 2]),
        cyl(0.0115, 0.05, px + w * 0.42, 2.06, pz + w * 0.28, 'chrome'),
        cyl(0.125, 0.01, px + w * 0.42, 2.03, pz + w * 0.28, 'chrome'),
        cyl(0.02, 0.26, px + 0.01, 1.02, pz + w * 0.28, 'chrome', [Math.PI / 2, 0, 0]),
        cyl(0.028, 0.03, px + 0.01, 1.02, pz + w * 0.28 + 0.14, 'chrome', [Math.PI / 2, 0, 0]),
        cyl(0.028, 0.03, px + 0.01, 1.02, pz + w * 0.28 - 0.14, 'chrome', [Math.PI / 2, 0, 0]),
      ]
    }
    case 'tub': {
      // tina con fondo de verdad: sube por fuera, da la vuelta en el borde y baja por dentro
      const W = w / 2,
        D = d / 2
      return [
        loft(
          [
            [0, W * 0.9, D * 0.84, 0, 5],
            [0.012, W * 0.915, D * 0.86, 0, 5],
            [h * 0.55, W * 0.955, D * 0.92, 0, 5],
            [h - 0.035, W * 0.985, D * 0.975, 0, 5],
            [h - 0.02, W, D, 0, 5],
            [h - 0.006, W, D, 0, 5],
            [h, W - 0.007, D - 0.007, 0, 5],
            [h, W - 0.05, D - 0.05, 0, 4.4],
            [h - 0.008, W - 0.06, D - 0.06, 0, 4.2],
            [h * 0.6, W * 0.86, D * 0.76, 0, 3.6],
            [h * 0.34, W * 0.79, D * 0.67, 0, 3.2],
            [h * 0.25, W * 0.7, D * 0.55, 0, 3],
            [h * 0.225, W * 0.4, D * 0.3, 0, 2.6],
            [h * 0.22, 0.001, 0.001, 0, 2],
          ],
          0,
          0,
          0,
          'ceramic',
        ),
        cyl(0.028, 0.006, -W * 0.6, h * 0.235, 0, 'chrome'),
        cyl(0.03, 0.01, -W * 0.865, h * 0.74, 0, 'chrome', [0, 0, Math.PI / 2 + 0.3]),
        // mezcladora sobre el borde, con caño hacia adentro
        ...[-0.09, 0, 0.09].flatMap((z) => [cyl(0.019, 0.05, -W + 0.03, h + 0.024, z, 'chrome')]),
        cyl(0.0125, 0.14, -W + 0.03, h + 0.1, 0, 'chrome'),
        cyl(0.0125, 0.17, -W + 0.108, h + 0.165, 0, 'chrome', [0, 0, Math.PI / 2]),
        cyl(0.0125, 0.03, -W + 0.19, h + 0.152, 0, 'chrome'),
        // toalla doblada sobre la orilla
        box(0.3, 0.018, 0.1, W * 0.42, h + 0.011, D - 0.045, 'linen'),
        box(0.3, 0.2, 0.016, W * 0.42, h - 0.08, D + 0.008, 'linen'),
      ]
    }
    case 'mat':
      return [box(w, 0.012, d, 0, 0.006, 0, 'accent')]
    case 'cardio':
      if (kind === 'treadmill')
        return [
          box(w * 0.85, 0.14, d, 0, 0.1, 0, 'dark'),
          box(w * 0.6, 0.012, d * 0.82, 0, 0.176, 0.04, 'metalDark'),
          box(0.05, 1.1, 0.05, -w * 0.38, 0.7, -d / 2 + 0.25, 'dark'),
          box(0.05, 1.1, 0.05, w * 0.38, 0.7, -d / 2 + 0.25, 'dark'),
          box(w * 0.84, 0.22, 0.08, 0, 1.2, -d / 2 + 0.25, 'dark'),
          { ...box(w * 0.4, 0.14, 0.01, 0, 1.2, -d / 2 + 0.295, 'screen'), emissive: true },
          box(0.04, 0.04, 0.5, -w * 0.38, 0.95, -d / 2 + 0.5, 'metal'),
          box(0.04, 0.04, 0.5, w * 0.38, 0.95, -d / 2 + 0.5, 'metal'),
        ]
      return [
        box(w * 0.9, 0.05, 0.08, 0, 0.025, -d / 2 + 0.1, 'dark'),
        box(w * 0.9, 0.05, 0.08, 0, 0.025, d / 2 - 0.1, 'dark'),
        box(0.07, 0.07, d * 0.8, 0, 0.3, 0, 'dark'),
        cyl(0.24, 0.06, 0, 0.36, -d / 2 + 0.32, 'metalDark', [0, 0, Math.PI / 2]),
        box(0.06, 0.6, 0.06, 0, 0.62, d * 0.18, 'dark'),
        box(0.24, 0.06, 0.28, 0, 0.94, d * 0.2, 'main'),
        box(0.06, 0.85, 0.06, 0, 0.75, -d / 2 + 0.3, 'dark'),
        box(0.46, 0.04, 0.04, 0, 1.2, -d / 2 + 0.3, 'metal'),
      ]
    case 'bench':
      return [
        box(w * 0.5, 0.08, d * 0.9, 0, h - 0.04, 0, 'main'),
        box(w * 0.8, 0.04, 0.06, 0, 0.02, -d * 0.36, 'dark'),
        box(w * 0.8, 0.04, 0.06, 0, 0.02, d * 0.36, 'dark'),
        box(0.06, h - 0.1, 0.06, 0, (h - 0.1) / 2, -d * 0.36, 'dark'),
        box(0.06, h - 0.1, 0.06, 0, (h - 0.1) / 2, d * 0.36, 'dark'),
      ]
    case 'rack': {
      const out: Part[] = [
        box(0.05, h, 0.05, -w / 2 + 0.03, h / 2, -d / 2 + 0.05, 'dark'),
        box(0.05, h, 0.05, w / 2 - 0.03, h / 2, -d / 2 + 0.05, 'dark'),
        box(0.05, 0.05, d, -w / 2 + 0.03, 0.025, 0, 'dark'),
        box(0.05, 0.05, d, w / 2 - 0.03, 0.025, 0, 'dark'),
      ]
      for (let r = 0; r < 2; r++) {
        const y = 0.32 + r * 0.38
        const z = d * 0.12 - r * d * 0.2
        out.push(box(w, 0.03, 0.2, 0, y, z, 'dark'))
        const n = Math.max(2, Math.floor(w / 0.26))
        for (let i = 0; i < n; i++) {
          const x = -w / 2 + (w * (i + 0.5)) / n
          out.push(cyl(0.05 + r * 0.012, 0.06, x - 0.06, y + 0.07, z, 'metalDark', [0, 0, Math.PI / 2]))
          out.push(cyl(0.05 + r * 0.012, 0.06, x + 0.06, y + 0.07, z, 'metalDark', [0, 0, Math.PI / 2]))
          out.push(cyl(0.015, 0.14, x, y + 0.07, z, 'metal', [0, 0, Math.PI / 2]))
        }
      }
      return out
    }
    case 'washer':
      return [
        box(w, h, d - 0.02, 0, h / 2, -0.01, 'white'),
        cyl(w * 0.3, 0.02, 0, h * 0.48, d / 2 - 0.01, 'dark', [Math.PI / 2, 0, 0]),
        cyl(w * 0.22, 0.025, 0, h * 0.48, d / 2 - 0.006, 'glass', [Math.PI / 2, 0, 0]),
        box(w - 0.1, 0.06, 0.01, 0, h - 0.08, d / 2 - 0.006, 'metal'),
      ]
    case 'car': {
      const wheel = (x: number, z: number): Part => cyl(0.33, 0.22, x, 0.33, z, 'dark', [0, 0, Math.PI / 2])
      return [
        box(w, 0.55, d, 0, 0.55, 0, 'main'),
        box(w - 0.16, 0.5, d * 0.5, 0, 1.06, d * 0.04, 'main'),
        box(w - 0.18, 0.36, d * 0.5 + 0.02, 0, 1.08, d * 0.04, 'glassDark'),
        box(w - 0.3, 0.5, d * 0.36, 0, 1.065, d * 0.04, 'main'),
        wheel(-w / 2 + 0.1, -d * 0.32),
        wheel(w / 2 - 0.1, -d * 0.32),
        wheel(-w / 2 + 0.1, d * 0.32),
        wheel(w / 2 - 0.1, d * 0.32),
        { ...box(0.3, 0.1, 0.02, -w * 0.32, 0.62, -d / 2 - 0.005, 'light'), emissive: true },
        { ...box(0.3, 0.1, 0.02, w * 0.32, 0.62, -d / 2 - 0.005, 'light'), emissive: true },
        { ...box(0.3, 0.08, 0.02, -w * 0.32, 0.66, d / 2 + 0.005, 'red'), emissive: true },
        { ...box(0.3, 0.08, 0.02, w * 0.32, 0.66, d / 2 + 0.005, 'red'), emissive: true },
      ]
    }
    default:
      return [box(w, h, d, 0, h / 2, 0, 'main')]
  }
}

/**
 * Lo que cuelga del muro sobre un mueble de cocina, en el marco del mueble. `gap` es lo que lo separa del muro;
 * `sill`, el antepecho de la ventana que tenga detrás (null si el muro es ciego).
 */
export function kitchenWall(g: string, w: number, d: number, h: number, gap: number, H: number, sill: number | null): Part[] {
  const zw = -d / 2 - gap,
    y0 = 1.46,
    y1 = Math.min(H - 0.25, 2.2)
  const out: Part[] = []
  const splash = Math.min(y0, sill ?? y0) - h
  if (splash > 0.03) out.push(box(w, splash, 0.012, 0, h + splash / 2, zw + 0.007, 'splash'))
  if (sill !== null || y1 - y0 < 0.4) return out
  if (g === 'stove') {
    // campana de acero con su ducto
    out.push(
      box(w, 0.045, 0.48, 0, 1.6, zw + 0.24, 'steel'),
      box(w - 0.08, 0.008, 0.4, 0, 1.577, zw + 0.24, 'metalDark'),
      box(0.27, H - 1.62, 0.25, 0, 1.62 + (H - 1.62) / 2, zw + 0.125, 'steel'),
    )
    return out
  }
  const hh = y1 - y0,
    dd = 0.34,
    n = Math.max(1, Math.round(w / 0.48)),
    pw = w / n
  out.push(
    box(w - 0.004, hh, dd - 0.022, 0, y0 + hh / 2, zw + (dd - 0.022) / 2, 'cabinet'),
    box(w - 0.02, hh - 0.012, 0.004, 0, y0 + hh / 2, zw + dd - 0.021, 'dark'),
  )
  for (let i = 0; i < n; i++)
    out.push(
      box(pw - 0.006, hh - 0.004, 0.019, -w / 2 + pw * (i + 0.5), y0 + hh / 2, zw + dd - 0.0095, 'cabinet'),
      box(0.009, 0.13, 0.012, -w / 2 + pw * (i + 0.5) + (i % 2 ? -1 : 1) * (pw / 2 - 0.04), y0 + 0.12, zw + dd + 0.006, 'metalDark'),
    )
  // tira de luz por debajo
  out.push({ ...box(w - 0.06, 0.006, 0.014, 0, y0 - 0.003, zw + 0.05, 'light'), emissive: true })
  return out
}

/** apagador, con el muro en z = 0 */
export const switchPlate = (): Part[] => [
  box(0.078, 0.118, 0.007, 0, 1.12, 0.0035, 'white'),
  box(0.034, 0.066, 0.006, 0, 1.12, 0.009, 'white'),
]

/** color principal por defecto de un tipo */
export function defaultMain(kind: string, p: Palette): string {
  const g = groupOf(kind)
  switch (g) {
    case 'bed':
      return p.fabric
    case 'sofa':
    case 'armchair':
      return p.fabric
    case 'ochair':
      return '#2f3136'
    case 'chair':
      return p.fabric
    case 'mat':
      return p.accent
    case 'bench':
      return '#2f3136'
    case 'cardio':
      return '#2f3136'
    case 'car':
      return '#8d98a8'
    default:
      return p.wood
  }
}

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16)
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(k >= 0 ? c + (255 - c) * k : c * (1 + k))))
  const r = f((n >> 16) & 255),
    g = f((n >> 8) & 255),
    b = f(n & 255)
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)
}

/** resuelve una clave de material a color y propiedades */
export function materialOf(
  key: string,
  main: string,
  p: Palette,
): { color: string; rough: number; metal: number; opacity?: number; emissive?: string } {
  switch (key) {
    case 'main':
      return { color: main, rough: 0.85, metal: 0 }
    case 'mainLight':
      return { color: shade(main, 0.14), rough: 0.9, metal: 0 }
    case 'wood':
      return { color: p.wood, rough: 0.6, metal: 0 }
    case 'woodDark':
      return { color: p.woodDark, rough: 0.6, metal: 0 }
    case 'fabric':
      return { color: p.fabric, rough: 0.9, metal: 0 }
    case 'linen':
      return { color: '#ddd5c8', rough: 0.95, metal: 0 }
    case 'accent':
      return { color: p.accent, rough: 0.7, metal: 0 }
    case 'cabinet':
      return { color: p.cabinet, rough: 0.5, metal: 0 }
    case 'stone':
      return { color: p.stone, rough: 0.3, metal: 0 }
    case 'rug':
      return { color: p.rug, rough: 1, metal: 0 }
    case 'rugLight':
      return { color: shade(p.rug, 0.18), rough: 1, metal: 0 }
    case 'metal':
      return { color: p.metal, rough: 0.3, metal: 0.7 }
    case 'metalDark':
      return { color: '#3a3c41', rough: 0.4, metal: 0.6 }
    case 'white':
      return { color: '#f3f1ec', rough: 0.7, metal: 0 }
    // cerámica esmaltada, cromo y acero cepillado: lo que hace creíble un baño son sus reflejos
    case 'ceramic':
      return { color: '#f6f5f2', rough: 0.12, metal: 0 }
    case 'chrome':
      return { color: '#dcdee1', rough: 0.13, metal: 1 }
    case 'steel':
      return { color: '#c6c8ca', rough: 0.34, metal: 0.55 }
    case 'dark':
      return { color: '#232326', rough: 0.5, metal: 0.1 }
    case 'pot':
      return { color: '#e7e2d8', rough: 0.8, metal: 0 }
    case 'plant':
      return { color: '#4c8a4e', rough: 0.9, metal: 0 }
    case 'plantLight':
      return { color: '#6aa862', rough: 0.9, metal: 0 }
    case 'glass':
      return { color: '#cfe6ee', rough: 0.05, metal: 0, opacity: 0.25 }
    case 'clay':
      return { color: '#b8a48e', rough: 0.88, metal: 0 }
    case 'paper':
      return { color: '#ece5d6', rough: 0.95, metal: 0 }
    case 'cover1':
      return { color: '#7d5a45', rough: 0.7, metal: 0 }
    case 'cover2':
      return { color: '#d9d2c4', rough: 0.75, metal: 0 }
    case 'cover3':
      return { color: '#4a5556', rough: 0.7, metal: 0 }
    case 'stem':
      return { color: '#6d6248', rough: 0.9, metal: 0 }
    case 'leaf':
      return { color: '#6f8470', rough: 0.8, metal: 0 }
    case 'leafLight':
      return { color: '#8fa08a', rough: 0.8, metal: 0 }
    case 'fruit':
      return { color: '#c9743a', rough: 0.5, metal: 0 }
    case 'fruit2':
      return { color: '#b7a53c', rough: 0.45, metal: 0 }
    case 'burner':
      return { color: '#2a2b2e', rough: 0.25, metal: 0 }
    case 'glassTop':
      return { color: '#0d0e10', rough: 0.07, metal: 0 }
    case 'glassDark':
      return { color: '#1d2a33', rough: 0.05, metal: 0.3, opacity: 0.85 }
    case 'mirror':
      return { color: '#eef3f4', rough: 0.02, metal: 1 }
    case 'water':
      return { color: '#bfe3ee', rough: 0.1, metal: 0 }
    case 'screen':
      return { color: '#06070a', rough: 0.14, metal: 0, emissive: '#0c1016' }
    case 'light':
      return { color: '#fff3d6', rough: 0.6, metal: 0, emissive: '#ffd89a' }
    case 'rgb':
      return { color: '#7a4dff', rough: 0.4, metal: 0, emissive: '#8a5bff' }
    case 'red':
      return { color: '#c0392b', rough: 0.4, metal: 0, emissive: '#c0392b' }
    default:
      return { color: main, rough: 0.8, metal: 0 }
  }
}

/** contactos y focos: instalaciones fijas, no muebles */
export const isFixture = (kind: string) => kind === 'outlet' || kind === 'ceiling_light'
