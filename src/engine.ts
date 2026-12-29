// Puente con el motor en Rust (WebAssembly).
import init, {
  rooms_json,
  evaluate_json,
  arrange_json,
  house_json,
  tour_json,
  detect_walls_json,
  glaze_json,
  shell_mesh,
  furniture_mesh,
  normal_map,
  quad_json,
  inscribed_json,
  type Meshes,
} from './engine/pkg/habita_engine.js'
import type { Item, Note, Opening, Plan, Report, Room, TourData, Vec2, Wall } from './types'

let ready = false
export async function loadEngine() {
  if (!ready) {
    await init()
    ready = true
  }
}

function call<T>(fn: (s: string) => string, payload: unknown, fallback: T): T {
  try {
    const out = JSON.parse(fn(JSON.stringify(payload)))
    if (out && typeof out === 'object' && 'error' in out && Object.keys(out).length === 1) {
      console.warn('motor:', out.error)
      return fallback
    }
    return out as T
  } catch (e) {
    console.warn('motor:', e)
    return fallback
  }
}

export const EMPTY_REPORT: Report = { score: 0, grade: 'Sin muebles', empty: true, free: 1, issues: [], rooms: [] }

export function detectRooms(plan: Plan): Room[] {
  return call<Room[]>(rooms_json, { walls: plan.walls, labels: plan.labels }, [])
}

export function evaluate(plan: Plan, uses: string[]): Report {
  return call<Report>(evaluate_json, { plan, uses }, EMPTY_REPORT)
}

export type ArrangeResult = { items: Item[]; unplaced: string[]; primaryEdge: number }

export function arrange(plan: Plan, room: Vec2[], place: Item[], seed = 0): ArrangeResult {
  return call<ArrangeResult>(arrange_json, { plan, room, place, seed }, { items: [], unplaced: place.map((p) => p.id), primaryEdge: -1 })
}

export type HouseReq = {
  width: number
  depth: number
  bedrooms: number
  bathrooms: number
  office: boolean
  laundry: boolean
  garage: boolean
  variant: number
  height: number
}

export type HouseResult = {
  ok: boolean
  error: string
  plan: Plan
  rects: { name: string; type: string; x: number; y: number; w: number; h: number }[]
  notes: Note[]
  layout: string
  variants: number
  area: number
}

export function generateHouse(req: HouseReq): HouseResult {
  return call<HouseResult>(house_json, req, {
    ok: false,
    error: 'No se pudo generar la casa.',
    plan: { walls: [], openings: [], items: [], labels: [] },
    rects: [],
    notes: [],
    layout: '',
    variants: 0,
    area: 0,
  })
}

/** ventanas de fachada → ventanales de piso a techo (sala, recámaras, estudio) */
export function glazePlan(plan: Plan): { plan: Plan; changed: number } {
  return call<{ plan: Plan; changed: number }>(glaze_json, plan, { plan, changed: 0 })
}

export function tour(plan: Plan): TourData {
  return call<TourData>(tour_json, plan, { points: [], stops: [] })
}

export type DetectResult = { walls: Wall[]; openings: Opening[]; scale: number; ox: number; oy: number; found: number }

export function detectWalls(img: ImageData, threshold: number, scale: number, realWidth: number, height: number): DetectResult {
  try {
    const bytes = new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength)
    return JSON.parse(detect_walls_json(bytes, img.width, img.height, threshold, scale, realWidth, height))
  } catch (e) {
    console.warn('motor:', e)
    return { walls: [], openings: [], scale: 0, ox: 0, oy: 0, found: 0 }
  }
}

// ---------- geometría fusionada ----------

export type MeshGroup = { key: number; pos: Float32Array; nor: Float32Array; uv: Float32Array; idx: Uint32Array; owners: Uint32Array }

function readMeshes(m: Meshes): { groups: MeshGroup[]; extras: string } {
  try {
    const groups: MeshGroup[] = []
    for (let i = 0; i < m.len(); i++) {
      groups.push({ key: m.key(i), pos: m.positions(i), nor: m.normals(i), uv: m.uvs(i), idx: m.indices(i), owners: m.owners(i) })
    }
    return { groups, extras: m.extras() }
  } finally {
    m.free()
  }
}

/** claves de material de `shellMesh` (las mismas constantes K_* del motor) */
export const SHELL = { wall: 0, cap: 1, skirt: 2, frame: 3, door: 4, slat: 5, canopy: 6, glass: 7, garage: 8, stone: 9, board: 10 } as const

export type ShellReq = {
  walls: Wall[]
  openings: Opening[]
  heights: Record<string, number>
  out: Record<string, number>
  doors_open: boolean
  caps?: boolean
  clad?: Record<string, 'stone' | 'board'>
  stucco: number
  wood: number
}
export type ShellMesh = {
  groups: MeshGroup[]
  lights: [number, number, number][]
  curtains: { x: number; y: number; z: number; rot: number; w: number; h: number }[]
}

/** muros, vanos, marcos, zoclos y fachada de un plano, ya fusionados por material */
export function shellMesh(req: ShellReq): ShellMesh {
  try {
    const r = readMeshes(shell_mesh(JSON.stringify(req)))
    const ex = JSON.parse(r.extras || '{}')
    if (ex.error) console.warn('motor:', ex.error)
    return { groups: r.groups, lights: ex.lights ?? [], curtains: ex.curtains ?? [] }
  } catch (e) {
    console.warn('motor:', e)
    return { groups: [], lights: [], curtains: [] }
  }
}

export type FurnPart = {
  s: string
  size: number[]
  pos: number[]
  rot?: number[]
  prof?: number[][]
  k?: number[]
  mat: number
  soft: boolean
  tile: number
  grain: boolean
}
export type FurnItem = { x: number; y: number; rot: number; lift: number; parts: FurnPart[] }

/** todos los muebles en unas cuantas mallas, una por material */
export function furnitureMesh(items: FurnItem[]): MeshGroup[] {
  try {
    return readMeshes(furniture_mesh(JSON.stringify({ items }))).groups
  } catch (e) {
    console.warn('motor:', e)
    return []
  }
}

/** mapa de normales RGBA desde la luminancia; null si el motor aún no cargó */
export function normalMap(rgba: Uint8Array, w: number, h: number, strength: number): Uint8Array | null {
  if (!ready) return null
  try {
    const out = normal_map(rgba, w, h, strength)
    return out.length === w * h * 4 ? out : null
  } catch {
    return null
  }
}

// ---------- formas irregulares ----------

export type QuadResult = { ok: boolean; error: string; pts: Vec2[]; angle: number; diagonal: number; adjusted: boolean; area: number }

/** cuadrilátero desde sus lados (frente, derecha, fondo, izquierda) y el ángulo frente‑izquierda o una diagonal */
export function solveQuad(sides: number[], fix: { angle?: number; diagonal?: number } = {}): QuadResult {
  return call<QuadResult>(
    quad_json,
    { sides, ...fix },
    { ok: false, error: 'No se pudo calcular la forma.', pts: [], angle: 90, diagonal: 0, adjusted: false, area: 0 },
  )
}

/** el mayor rectángulo construible dentro de un terreno convexo; null si no cabe */
export function inscribedRect(poly: Vec2[], margin = 0): { x: number; y: number; w: number; d: number } | null {
  const r = call<{ x: number; y: number; w: number; d: number } | null>(inscribed_json, { poly, margin }, null)
  return r && r.w > 0 ? r : null
}
