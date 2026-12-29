// Luz horneada del interior: junta la escena en vivo, reparte el cálculo entre varios trabajadores con el motor
// en Rust y deja el resultado en texturas. Llega por vueltas: una imagen limpia en un par de segundos y luego se afina.
import * as THREE from 'three'
import { log } from './diag'
import { LU } from './gi'
import type { LiveEnv } from './live'
import type { BakeJob, BakeReply, BakeScene } from './bake.worker'
import type { Room } from '../types'

export type Spot = { p: number[]; c: number[]; k: number }
export type Lamp = { p: number[]; c: number[]; r: number }
export type Portal = { c: number[]; u: number[]; v: number[] }
export type BakeInput = {
  solids: Solid[]
  scene: THREE.Scene
  env: LiveEnv
  rooms: Room[]
  bounds: { x0: number; x1: number; z0: number; z1: number }
  H: number
  sun: { dir: number[]; e: number[] }
  /** irradiancia del cielo sobre el suelo, afuera */
  skyE: number
  spots: Spot[]
  lamps: Lamp[]
  portals: Portal[]
}

const V = (a: Float32Array | number[], i: number) => new THREE.Vector3(a[i], a[i + 1], a[i + 2])
const lum = (r: number, g: number, b: number) => r * 0.2126 + g * 0.7152 + b * 0.0722

// ---------- color medio de cada material ----------

const means = new WeakMap<object, [number, number, number]>()
let probe: CanvasRenderingContext2D | null = null
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
function meanOf(t: THREE.Texture | null): [number, number, number] {
  const img = t?.image as (CanvasImageSource & { width?: number; data?: unknown }) | undefined
  if (!img || !img.width || img.data) return [1, 1, 1]
  let m = means.get(img)
  if (!m) {
    if (!probe) {
      const c = document.createElement('canvas')
      c.width = c.height = 16
      probe = c.getContext('2d', { willReadFrequently: true })!
    }
    try {
      probe.clearRect(0, 0, 16, 16)
      probe.drawImage(img, 0, 0, 16, 16)
      const d = probe.getImageData(0, 0, 16, 16).data
      m = [0, 0, 0]
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) m[k] += lin(d[i + k] / 255) / 256
    } catch {
      m = [1, 1, 1]
    }
    means.set(img, m)
  }
  return m
}

// ---------- cielo en una cuadrícula ----------

const SKY_W = 64,
  SKY_H = 32
/** radiancia del cielo por dirección, escalada para que el suelo reciba `target` */
export function skyGrid(env: LiveEnv, target: number, sunE: number[] = [0, 0, 0]): { data: Float32Array; e: number[] } {
  const out = new Float32Array(SKY_W * SKY_H * 3)
  const hdr = env.real?.hdr.image as { data: Uint16Array; width: number; height: number } | undefined
  const cols = env.spec.cols.map((c) => new THREE.Color(c))
  const c = new THREE.Color()
  const half = THREE.DataUtils.fromHalfFloat
  let e = [0, 0, 0]
  for (let j = 0; j < SKY_H; j++) {
    const el = ((j + 0.5) / SKY_H - 0.5) * Math.PI
    for (let i = 0; i < SKY_W; i++) {
      const o = (j * SKY_W + i) * 3
      if (el <= 0) continue
      if (hdr) {
        const u = ((((i + 0.5) / SKY_W - 0.5 + env.turn / (Math.PI * 2)) % 1) + 1) % 1
        const x0 = Math.floor(u * hdr.width),
          y0 = Math.floor((1 - (el / Math.PI + 0.5)) * hdr.height)
        const nx = Math.ceil(hdr.width / SKY_W),
          ny = Math.ceil(hdr.height / SKY_H)
        let n = 0
        for (let y = -(ny >> 1); y < ny >> 1; y += 2)
          for (let x = -(nx >> 1); x < nx >> 1; x += 2) {
            const q = (Math.min(hdr.height - 1, Math.max(0, y0 + y)) * hdr.width + ((x0 + x + hdr.width) % hdr.width)) * 4
            for (let k = 0; k < 3; k++) out[o + k] += half(hdr.data[q + k])
            n++
          }
        for (let k = 0; k < 3; k++) out[o + k] /= n
      } else {
        const h = Math.sin(el)
        if (h >= 0.28) c.copy(cols[1]).lerp(cols[0], Math.min(1, (h - 0.28) / 0.6))
        else c.copy(cols[2]).lerp(cols[1], Math.pow(h / 0.28, 0.8))
        out.set([c.r, c.g, c.b], o)
      }
      const w = Math.sin(el) * Math.cos(el) * (Math.PI / SKY_H) * ((Math.PI * 2) / SKY_W)
      for (let k = 0; k < 3; k++) e[k] += out[o + k] * w
    }
  }
  const k = target / Math.max(1e-6, lum(e[0], e[1], e[2]))
  e = e.map((v) => v * k)
  for (let i = 0; i < out.length; i++) out[i] *= k
  // bajo el horizonte, lo que devuelve el terreno
  const g = [0.13, 0.15, 0.08]
  for (let o = 0; o < (SKY_H / 2) * SKY_W * 3; o++) out[o] = ((e[o % 3] + sunE[o % 3]) * g[o % 3]) / Math.PI
  return { data: out, e }
}

// ---------- la casa por dentro ----------

const STEP = 0.1
type Mask = { x0: number; z0: number; nx: number; nz: number; data: Uint8Array }
function roomMask(rooms: Room[], b: BakeInput['bounds']): Mask {
  const nx = Math.ceil((b.x1 - b.x0) / STEP) + 1,
    nz = Math.ceil((b.z1 - b.z0) / STEP) + 1
  const data = new Uint8Array(nx * nz)
  rooms.forEach((r, ri) => {
    const p = r.poly
    for (let j = 0; j < nz; j++) {
      const z = b.z0 + (j + 0.5) * STEP
      const xs: number[] = []
      for (let i = 0; i < p.length; i++) {
        const a = p[i],
          c = p[(i + 1) % p.length]
        if (a.y > z !== c.y > z) xs.push(a.x + ((z - a.y) / (c.y - a.y)) * (c.x - a.x))
      }
      xs.sort((a, c) => a - c)
      for (let k = 0; k + 1 < xs.length; k += 2)
        for (let i = Math.max(0, Math.ceil((xs[k] - b.x0) / STEP - 0.5)); i < nx && b.x0 + (i + 0.5) * STEP <= xs[k + 1]; i++)
          data[j * nx + i] = 1 + (ri % 250)
    }
  })
  return { x0: b.x0, z0: b.z0, nx, nz, data }
}
const roomAt = (m: Mask, x: number, z: number) => {
  const i = Math.floor((x - m.x0) / STEP),
    j = Math.floor((z - m.z0) / STEP)
  return i < 0 || j < 0 || i >= m.nx || j >= m.nz ? 0 : m.data[j * m.nx + i]
}

// ---------- triángulos ----------

/** lo que estorba o rebota luz, en coordenadas del mundo, con el color medio de su material */
function collect(scene: THREE.Scene) {
  const meshes: THREE.Mesh[] = []
  const lit: THREE.Mesh[] = []
  /** primer triángulo de cada superficie con textura de luz */
  const start: number[] = []
  let n = 0
  scene.updateMatrixWorld()
  const visit = (o: THREE.Object3D) => {
    if (!o.visible || o.userData.noBake) return
    const m = o as THREE.Mesh
    const mat = m.material as THREE.MeshStandardMaterial
    if (
      m.isMesh &&
      !(m as THREE.InstancedMesh).isInstancedMesh &&
      !Array.isArray(mat) &&
      mat.isMeshStandardMaterial &&
      m.geometry.attributes.position
    ) {
      if (m.userData.lm) lit.push(m)
      const glow = mat.emissiveIntensity * Math.max(mat.emissive.r, mat.emissive.g, mat.emissive.b)
      if (!(mat.transparent && mat.opacity < 0.9) && glow < 0.3) {
        meshes.push(m)
        n += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3
      }
    }
    for (const c of o.children) visit(c)
  }
  visit(scene)
  const tris = new Float32Array(n * 9),
    albedo = new Float32Array(n * 3),
    flags = new Uint8Array(n)
  let t = 0
  for (const m of meshes) {
    if (m.userData.lm) start[lit.indexOf(m)] = t
    const mat = m.material as THREE.MeshStandardMaterial
    const pos = m.geometry.attributes.position,
      idx = m.geometry.index
    const e = m.matrixWorld.elements
    const mean = meanOf(mat.map)
    // un metal casi no devuelve luz difusa, pero sí la refleja: cuenta como un gris de su color
    const rho = [mat.color.r, mat.color.g, mat.color.b].map((c, k) => Math.min(0.82, Math.max(0.02, c * mean[k])))
    const flip = m.matrixWorld.determinant() < 0
    const two = mat.side === THREE.DoubleSide ? 1 : 0
    const cnt = (idx ? idx.count : pos.count) / 3
    for (let i = 0; i < cnt; i++, t++) {
      for (let k = 0; k < 3; k++) {
        const q = i * 3 + (flip && k ? 3 - k : k)
        const v = idx ? idx.getX(q) : q
        const x = pos.getX(v),
          y = pos.getY(v),
          z = pos.getZ(v)
        const o = t * 9 + k * 3
        tris[o] = e[0] * x + e[4] * y + e[8] * z + e[12]
        tris[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]
        tris[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14]
      }
      albedo.set(rho, t * 3)
      flags[t] = two
    }
  }
  return { tris, albedo, flags, lit, start }
}

// ---------- reparto de la textura ----------

type Comp = { mesh: number; verts: number[]; tris: number[]; ids: number[]; u0: number; v0: number; u1: number; v1: number }
type Chart = {
  n: THREE.Vector3
  ua: THREE.Vector3
  va: THREE.Vector3
  off: number
  u0: number
  v0: number
  u1: number
  v1: number
  comps: Comp[]
  nu: number
  nv: number
  x: number
  y: number
}
type Atlas = {
  w: number
  h: number
  pts: Float32Array
  at: Uint32Array
  room: Uint32Array
  attrs: Float32Array[]
  /** recorte de cada triángulo y cómo se llega a él desde el mundo */ chart: Uint32Array
  map: Float32Array
}

/** metros por punto de luz: el piso lleva las sombras de los muebles y pide más detalle que el techo */
const DENS = { floor: 0.045, wall: 0.06, ceil: 0.09 }

/** ¿el punto cae dentro del macizo de un muro? (en los vanos, no) */
export type Solid = {
  x: number
  z: number
  ux: number
  uz: number
  l: number
  t: number
  h: number
  ops: { a: number; b: number; y0: number; y1: number }[]
}
function buried(solids: Solid[], x: number, y: number, z: number): boolean {
  for (const w of solids) {
    if (y > w.h) continue
    const dx = x - w.x,
      dz = z - w.z
    if (Math.abs(dz * w.ux - dx * w.uz) > w.t / 2 + 0.008) continue
    const at = dx * w.ux + dz * w.uz
    if (at < -w.t / 2 || at > w.l + w.t / 2) continue
    if (!w.ops.some((o) => at > o.a && at < o.b && y > o.y0 && y < o.y1)) return true
  }
  return false
}

function layout(lit: THREE.Mesh[], start: number[], count: number, mask: Mask, H: number, solids: Solid[]): Atlas {
  const groups = new Map<string, Chart[]>()
  const attrs: Float32Array[] = []
  const data = lit.map((m, mi) => {
    const pos = m.geometry.attributes.position,
      nor = m.geometry.attributes.normal,
      idx = m.geometry.index!
    const P = new Float32Array(pos.count * 3)
    const v = new THREE.Vector3(),
      nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld)
    for (let i = 0; i < pos.count; i++)
      v.fromBufferAttribute(pos, i)
        .applyMatrix4(m.matrixWorld)
        .toArray(P, i * 3)
    attrs.push(new Float32Array(pos.count * 2))
    // piezas sueltas: vértices unidos por triángulos
    const root = new Int32Array(pos.count).map((_, i) => i)
    const find = (i: number) => {
      while (root[i] !== i) i = root[i] = root[root[i]]
      return i
    }
    for (let t = 0; t < idx.count; t += 3) {
      const a = find(idx.getX(t))
      root[find(idx.getX(t + 1))] = a
      root[find(idx.getX(t + 2))] = a
    }
    const comps = new Map<number, { verts: number[]; tris: number[]; ids: number[] }>()
    for (let i = 0; i < pos.count; i++) {
      const r = find(i)
      let c = comps.get(r)
      if (!c) comps.set(r, (c = { verts: [], tris: [], ids: [] }))
      c.verts.push(i)
    }
    for (let t = 0; t < idx.count; t += 3) {
      const c = comps.get(find(idx.getX(t)))!
      c.tris.push(idx.getX(t), idx.getX(t + 1), idx.getX(t + 2))
      c.ids.push((start[mi] ?? 0) + t / 3)
    }
    for (const { verts, tris, ids } of comps.values()) {
      if (!tris.length) continue
      const n = new THREE.Vector3()
      for (const i of verts) n.add(v.fromBufferAttribute(nor, i))
      n.applyMatrix3(nm).normalize()
      if (!(n.lengthSq() > 0.5)) continue
      const off = n.dot(V(P, verts[0] * 3))
      if (verts.some((i) => Math.abs(n.dot(v.fromArray(P, i * 3)) - off) > 0.02)) continue
      const flat = Math.abs(n.y) > 0.7
      const ua = flat ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(n.z, 0, -n.x).normalize()
      const va = flat ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)
      const c: Comp = { mesh: mi, verts, tris, ids, u0: Infinity, v0: Infinity, u1: -Infinity, v1: -Infinity }
      for (const i of verts) {
        v.fromArray(P, i * 3)
        const a = ua.dot(v),
          b = va.dot(v)
        c.u0 = Math.min(c.u0, a)
        c.u1 = Math.max(c.u1, a)
        c.v0 = Math.min(c.v0, b)
        c.v1 = Math.max(c.v1, b)
      }
      if (c.u1 - c.u0 < 0.004 || c.v1 - c.v0 < 0.004) continue
      // solo lo que da hacia adentro
      let inner = false
      for (let i = 0; i < 35 && !inner; i++) {
        const fu = ((i % 7) + 0.5) / 7,
          fv = (Math.floor(i / 7) + 0.5) / 5
        v.copy(n)
          .multiplyScalar(off + 0.08)
          .addScaledVector(ua, c.u0 + (c.u1 - c.u0) * fu)
          .addScaledVector(va, c.v0 + (c.v1 - c.v0) * fv)
        inner = v.y > -0.02 && v.y < H + 0.02 && roomAt(mask, v.x, v.z) > 0
      }
      if (!inner) continue
      const key = `${mi}|${n.x.toFixed(2)}|${n.y.toFixed(2)}|${n.z.toFixed(2)}|${Math.round(off * 400)}`
      let g = groups.get(key)
      if (!g) groups.set(key, (g = []))
      g.push({ n, ua, va, off, u0: c.u0, v0: c.v0, u1: c.u1, v1: c.v1, comps: [c], nu: 0, nv: 0, x: 0, y: 0 })
    }
    return P
  })
  // las piezas que se tocan en un mismo plano comparten recorte: un muro con ventana no lleva costuras
  const charts: Chart[] = []
  for (const g of groups.values()) {
    for (let again = true; again;) {
      again = false
      for (let i = 0; i < g.length; i++)
        for (let j = g.length - 1; j > i; j--) {
          const a = g[i],
            b = g[j]
          if (a.u0 > b.u1 + 0.02 || b.u0 > a.u1 + 0.02 || a.v0 > b.v1 + 0.02 || b.v0 > a.v1 + 0.02) continue
          a.u0 = Math.min(a.u0, b.u0)
          a.v0 = Math.min(a.v0, b.v0)
          a.u1 = Math.max(a.u1, b.u1)
          a.v1 = Math.max(a.v1, b.v1)
          a.comps.push(...b.comps)
          g.splice(j, 1)
          again = true
        }
    }
    charts.push(...g)
  }
  let area = 0
  for (const c of charts) {
    const d = c.n.y > 0.7 ? DENS.floor : c.n.y < -0.7 ? DENS.ceil : DENS.wall
    c.nu = Math.min(1020, Math.max(2, Math.ceil((c.u1 - c.u0) / d) + 1))
    c.nv = Math.min(1020, Math.max(2, Math.ceil((c.v1 - c.v0) / d) + 1))
    area += (c.nu + 1) * (c.nv + 1)
  }
  charts.sort((a, b) => b.nv - a.nv)
  const w = area > 700_000 ? 2048 : 1024
  let x = 0,
    y = 0,
    row = 0
  for (const c of charts) {
    if (x + c.nu + 1 > w) {
      x = 0
      y += row
      row = 0
    }
    c.x = x
    c.y = y
    x += c.nu + 1
    row = Math.max(row, c.nv + 1)
  }
  const h = Math.max(1, y + row)
  const id = new Uint32Array(w * h)
  const pts: number[] = [],
    at: number[] = [],
    room: number[] = []
  const p = new THREE.Vector3()
  const chart = new Uint32Array(count),
    map = new Float32Array(charts.length * 8)
  charts.forEach((c, ci) => {
    const du = (c.u1 - c.u0) / (c.nu - 1),
      dv = (c.v1 - c.v0) / (c.nv - 1)
    map.set(
      [c.ua.x / du, c.ua.y / du, c.ua.z / du, c.x + 0.5 - c.u0 / du, c.va.x / dv, c.va.y / dv, c.va.z / dv, c.y + 0.5 - c.v0 / dv],
      ci * 8,
    )
    for (const k of c.comps) {
      for (const t of k.ids) chart[t] = ci + 1
      const P = data[k.mesh],
        A = attrs[k.mesh]
      const uv = (i: number): [number, number] => {
        p.fromArray(P, i * 3)
        return [(c.ua.dot(p) - c.u0) / du, (c.va.dot(p) - c.v0) / dv]
      }
      // +1: sin luz propia el atributo vale 0 y el material usa las sondas
      for (const i of k.verts) {
        const [a, b] = uv(i)
        A[i * 2] = 1 + (c.x + 0.5 + a) / w
        A[i * 2 + 1] = 1 + (c.y + 0.5 + b) / h
      }
      const iu = Math.min(0.005, (k.u1 - k.u0) * 0.3),
        iv = Math.min(0.005, (k.v1 - k.v0) * 0.3)
      for (let t = 0; t < k.tris.length; t += 3) {
        const [ax, ay] = uv(k.tris[t]),
          [bx, by] = uv(k.tris[t + 1]),
          [cx, cy] = uv(k.tris[t + 2])
        const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
        if (Math.abs(det) < 1e-9) continue
        // margen de medio punto: las orillas también quedan cubiertas
        const E = 0.5
        const la = E / Math.max(1e-6, Math.abs(det) / Math.hypot(cx - bx, cy - by)),
          lb = E / Math.max(1e-6, Math.abs(det) / Math.hypot(cx - ax, cy - ay)),
          lc = E / Math.max(1e-6, Math.abs(det) / Math.hypot(bx - ax, by - ay))
        const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - E)),
          x1 = Math.min(c.nu - 1, Math.floor(Math.max(ax, bx, cx) + E))
        const y0 = Math.max(0, Math.ceil(Math.min(ay, by, cy) - E)),
          y1 = Math.min(c.nv - 1, Math.floor(Math.max(ay, by, cy) + E))
        for (let j = y0; j <= y1; j++)
          for (let i = x0; i <= x1; i++) {
            const o = (c.y + j) * w + c.x + i
            if (id[o]) continue
            const s = ((i - ax) * (cy - ay) - (cx - ax) * (j - ay)) / det
            const r = ((bx - ax) * (j - ay) - (i - ax) * (by - ay)) / det
            if (s < -lb || r < -lc || 1 - s - r < -la) continue
            const u = Math.min(k.u1 - iu, Math.max(k.u0 + iu, c.u0 + i * du)),
              vv = Math.min(k.v1 - iv, Math.max(k.v0 + iv, c.v0 + j * dv))
            p.copy(c.n).multiplyScalar(c.off).addScaledVector(c.ua, u).addScaledVector(c.va, vv)
            // metido en el muro de al lado guardaría un cero que oscurece la esquina: se rellena con lo de junto
            if (buried(solids, p.x + c.n.x * 0.012, p.y + c.n.y * 0.004, p.z + c.n.z * 0.012)) continue
            const rm = roomAt(mask, p.x + c.n.x * 0.08, p.z + c.n.z * 0.08)
            id[o] = (ci + 1) * 256 + rm
            pts.push(p.x, p.y, p.z, c.n.x, c.n.y, c.n.z)
            at.push(o)
            room.push(id[o])
          }
      }
    }
  })
  return { w, h, pts: new Float32Array(pts), at: new Uint32Array(at), room: new Uint32Array(room), attrs, chart, map }
}

// ---------- trabajadores ----------

type Task = { job: BakeJob; move: Transferable[]; done: (out: Float32Array) => void }
class Pool {
  private free: Worker[] = []
  private all: Worker[] = []
  private queue: Task[] = []
  private busy = new Map<Worker, Task | null>()
  run = 0

  constructor() {
    // deja núcleos libres para la página y la tarjeta de video
    const n = Math.max(2, Math.min(7, (navigator.hardwareConcurrency || 4) - 3))
    for (let i = 0; i < n; i++) {
      const w = new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' })
      w.onmessage = (e: MessageEvent<BakeReply>) => {
        const t = this.busy.get(w)
        this.busy.delete(w)
        this.free.push(w)
        if (e.data.error) log('error', { msg: 'luz interior: ' + e.data.error })
        else if (t && e.data.run === this.run && e.data.out) t.done(e.data.out)
        this.pump()
      }
      this.all.push(w)
      this.free.push(w)
    }
  }
  get size() {
    return this.all.length
  }
  /** escena nueva: lo pendiente de la anterior se tira */
  start(scene: BakeScene) {
    this.run++
    this.queue.length = 0
    for (const w of this.all) {
      const i = this.free.indexOf(w)
      // si está ocupado, el mensaje espera en su cola y se atiende al terminar el tramo
      if (i >= 0) this.free.splice(i, 1)
      this.pendingScene.set(w, scene)
      if (i >= 0) this.sendScene(w)
    }
  }
  private pendingScene = new Map<Worker, BakeScene>()
  private sendScene(w: Worker) {
    const scene = this.pendingScene.get(w)!
    this.pendingScene.delete(w)
    this.busy.set(w, null)
    w.postMessage({ t: 'scene', run: this.run, scene } satisfies BakeJob)
  }
  /** a todos por igual; se atiende antes que los tramos que se manden después */
  tell(job: BakeJob) {
    for (const w of this.all) w.postMessage(job)
  }
  push(t: Task) {
    this.queue.push(t)
  }
  cancel() {
    this.run++
    this.queue.length = 0
    this.pendingScene.clear()
  }
  pump() {
    for (let i = this.free.length - 1; i >= 0; i--) {
      const w = this.free[i]
      if (this.pendingScene.has(w)) {
        this.free.splice(i, 1)
        this.sendScene(w)
        continue
      }
      const t = this.queue.shift()
      if (!t) continue
      this.free.splice(i, 1)
      this.busy.set(w, t)
      w.postMessage(t.job, t.move)
    }
  }
}
let pool: Pool | null = null

// ---------- horneado ----------

/**
 * Rayos por punto en cada vuelta. Primero las sondas, con el camino de luz entero: son pocas y sirven de memoria
 * para que cada punto de la textura siga un solo rebote. La primera textura sale en un segundo; las otras dos la afinan.
 */
const ROUNDS = [
  { spp: 5, probe: 0, clean: 5 },
  { spp: 16, probe: 128, clean: 4 },
  { spp: 56, probe: 256, clean: 3 },
]
const FIRST_PROBES = 40
/** un punto que ve muros por dentro está metido en uno: no cuenta y toma la luz de al lado */
const BAD = 0.12
const PROBE_STEP = 0.55,
  PROBE_Y = [0.12, 0.55, 1.05, 1.7, 2.35]
const CHUNK = 1500

type Light = {
  atlas: THREE.DataTexture
  sh: THREE.Data3DTexture
  n: THREE.Vector3
  min: THREE.Vector3
  max: THREE.Vector3
  box0: THREE.Vector3
  box1: THREE.Vector3
  e0: Float32Array
  ok: Uint8Array
  attrs: Float32Array[]
  round: number
}

const cache = new Map<string, Light>()
const KEEP = 4
function remember(key: string, l: Light) {
  cache.delete(key)
  cache.set(key, l)
  while (cache.size > KEEP) {
    const [k, old] = cache.entries().next().value!
    cache.delete(k)
    old.atlas.dispose()
    old.sh.dispose()
  }
}

function hash(...parts: (Float32Array | Uint8Array | string)[]): string {
  let a = 0x811c9dc5,
    b = 0x1b873593
  for (const p of parts) {
    const s = typeof p === 'string' ? new TextEncoder().encode(p) : p
    const u = s instanceof Float32Array ? new Uint32Array(s.buffer, s.byteOffset, s.length) : s
    for (let i = 0; i < u.length; i++) {
      a = Math.imul(a ^ u[i], 0x01000193)
      b = Math.imul(b + u[i], 0x85ebca6b) ^ (b >>> 13)
    }
  }
  return `${a >>> 0}.${b >>> 0}`
}

export class RoomLight {
  light: Light | null = null
  /** para medir: milisegundos hasta cada vuelta */
  stats = { ms: [] as number[], texels: 0, tris: 0, prep: 0 }
  /** solo en desarrollo: la escena que recibió el motor, para medirlo aparte */
  dump: unknown = null
  private key = ''
  private idle = true
  private lit: { mesh: THREE.Mesh; geo: THREE.BufferGeometry }[] = []

  constructor(private onRound: (round: number) => void) {}

  /** ¿alguna superficie se volvió a armar y perdió su lugar en la textura? */
  get stale() {
    return this.lit.some((l) => l.mesh.geometry !== l.geo || !l.geo.getAttribute('aLm'))
  }

  bake(inp: BakeInput) {
    const t0 = performance.now()
    const { tris, albedo, flags, lit, start } = collect(inp.scene)
    if (!lit.length) return
    const mask = roomMask(inp.rooms, inp.bounds)
    const sky = skyGrid(
      inp.env,
      inp.skyE,
      inp.sun.e.map((v) => v * Math.max(0, inp.sun.dir[1])),
    )
    const cfg = JSON.stringify({
      sun: inp.sun,
      spots: inp.spots,
      lamps: inp.lamps,
      portals: inp.portals,
      mask: { x0: mask.x0, z0: mask.z0, step: STEP, nx: mask.nx, nz: mask.nz, h: inp.H },
      sky_w: SKY_W,
      sky_h: SKY_H,
      sky_e: sky.e,
    })
    const key = hash(tris, albedo, mask.data, sky.data, cfg)
    this.lit = lit.map((mesh) => ({ mesh, geo: mesh.geometry }))
    const hit = cache.get(key)
    if (hit) {
      this.assign(hit.attrs)
      this.show(hit, key)
      const busy = key === this.key && !this.idle
      this.key = key
      // aunque se haya quedado a medias, lo que ya hay se muestra de una vez y se sigue afinando detrás
      this.onRound(hit.round)
      if (busy || hit.round >= ROUNDS.length) return
    }
    const best = hit?.round ?? 0
    this.key = key
    this.idle = false
    pool ??= new Pool()
    const at = layout(lit, start, flags.length, mask, inp.H, inp.solids)
    this.assign(at.attrs)
    const n = at.at.length
    const { x0, x1, z0, z1 } = inp.bounds
    const nx = Math.max(2, Math.round((x1 - x0) / PROBE_STEP) + 1),
      nz = Math.max(2, Math.round((z1 - z0) / PROBE_STEP) + 1),
      ny = PROBE_Y.length
    const pp = new Float32Array(nx * ny * nz * 3)
    const ys = PROBE_Y.map((y) => (y / 2.6) * inp.H)
    // las alturas van parejas en la textura: el shader las recorre linealmente entre la primera y la última
    const yAt = (j: number) => ys[0] + ((ys[ny - 1] - ys[0]) * j) / (ny - 1)
    for (let k = 0, o = 0; k < nz; k++)
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++, o += 3) pp.set([x0 + ((x1 - x0) * i) / (nx - 1), yAt(j), z0 + ((z1 - z0) * k) / (nz - 1)], o)
    const min = new THREE.Vector3(x0, ys[0], z0),
      max = new THREE.Vector3(x1, ys[ny - 1], z1)
    const inside = new Uint8Array(nx * ny * nz)
    for (let i = 0; i < inside.length; i++) inside[i] = roomAt(mask, pp[i * 3], pp[i * 3 + 2]) ? 1 : 0
    if (import.meta.env.DEV) this.dump = { tris, albedo, flags, sky: sky.data, inside: mask.data, cfg, pts: at.pts, probes: pp }
    pool.start({ tris, albedo, flags, sky: sky.data, inside: mask.data, cfg, chart: at.chart, map: at.map, w: at.w })
    this.stats = { ms: [], texels: n, tris: flags.length, prep: performance.now() - t0 }
    const mean = new Float32Array(n * 3),
      vari = new Float32Array(n),
      bad = new Float32Array(n)
    const psum = new Float32Array(inside.length * 13)
    let seen = 0,
      pseen = 0
    let total = 0,
      ptotal = 0
    const grid = [nx, ny, nz]
    let sh = new Float32Array(0)

    /** reparte las sondas y avisa al terminar */
    const probes = (spp: number, then: () => void) => {
      if (!spp) return then()
      const prev = ptotal,
        next = (ptotal += spp)
      let left = 0
      for (let a = 0; a < inside.length; a += 100) {
        const pts = pp.slice(a * 3, Math.min(inside.length, a + 100) * 3)
        left++
        pool!.push({
          job: { t: 'probes', run: pool!.run, id: a, pts, spp, seed: pseen + a * 7 + 1 },
          move: [pts.buffer],
          done: (out) => {
            const wa = prev / next,
              wb = spp / next
            for (let i = 0, o = a * 13; i < out.length; i += 28, o += 13) {
              for (let k = 0; k < 12; k++) psum[o + k] = psum[o + k] * wa + out[i + k] * wb
              psum[o + 12] = psum[o + 12] * wa + out[i + 27] * wb
            }
            if (--left === 0) {
              sh = this.settle(psum, inside, grid)
              then()
            }
          },
        })
      }
      pseen += spp
      pool!.pump()
    }
    const texels = (spp: number, then: () => void) => {
      const prev = total,
        next = (total += spp)
      let left = 0
      for (let a = 0; a < n; a += CHUNK) {
        const pts = at.pts.slice(a * 6, Math.min(n, a + CHUNK) * 6)
        left++
        pool!.push({
          job: { t: 'texels', run: pool!.run, id: a, pts, spp, seed: seen + a * 7 + 1 },
          move: [pts.buffer],
          done: (out) => {
            const wa = prev / next,
              wb = spp / next
            for (let i = 0, o = a; i < out.length; i += 5, o++) {
              for (let k = 0; k < 3; k++) mean[o * 3 + k] = mean[o * 3 + k] * wa + out[i + k] * wb
              vari[o] = vari[o] * wa * wa + out[i + 3] * wb * wb
              bad[o] = bad[o] * wa + out[i + 4] * wb
            }
            if (--left === 0) then()
          },
        })
      }
      seen += spp
      pool!.pump()
    }
    const clean = (passes: number, then: (out: Float32Array) => void) => {
      const px = new Float32Array(at.w * at.h * 4),
        id = new Uint32Array(at.w * at.h)
      for (let i = 0; i < n; i++) {
        const o = at.at[i]
        if (bad[i] > BAD) continue
        id[o] = at.room[i]
        px[o * 4] = mean[i * 3]
        px[o * 4 + 1] = mean[i * 3 + 1]
        px[o * 4 + 2] = mean[i * 3 + 2]
        px[o * 4 + 3] = vari[i]
      }
      pool!.push({ job: { t: 'clean', run: pool!.run, id: 0, px, mask: id, w: at.w, passes }, move: [px.buffer, id.buffer], done: then })
      pool!.pump()
    }
    const NO_PX = new Float32Array(0)
    const tell = (px: Float32Array) =>
      pool!.tell({
        t: 'light',
        sh,
        n: new Uint32Array(grid),
        min: new Float32Array(min.toArray()),
        max: new Float32Array(max.toArray()),
        px,
      })
    const round = (r: number) => {
      const { spp, probe, clean: passes } = ROUNDS[r]
      probes(probe, () =>
        texels(spp, () =>
          clean(passes, (out) => {
            if (r + 1 >= best) {
              this.show(this.build(at, out, sh, inside, psum, grid, min, max, inp, r + 1), key)
              this.onRound(r + 1)
            }
            this.stats.ms.push(Math.round(performance.now() - t0))
            if (r + 1 < ROUNDS.length) {
              tell(out)
              // la segunda vuelta parte de cero: ya conoce los rebotes que a la primera le faltaban
              if (r === 0) total = ptotal = 0
              round(r + 1)
            } else {
              this.idle = true
              log('luz interior', { ms: this.stats.ms, puntos: n, triangulos: flags.length, preparar: Math.round(this.stats.prep) })
            }
          }),
        ),
      )
    }
    probes(FIRST_PROBES, () => {
      tell(NO_PX)
      round(0)
    })
  }

  private assign(attrs: Float32Array[]) {
    this.lit.forEach(({ geo }, i) => {
      if (attrs[i]?.length === geo.attributes.position.count * 2) geo.setAttribute('aLm', new THREE.BufferAttribute(attrs[i], 2))
    })
  }

  /** sondas dentro de un muro o de un mueble: toman lo de sus vecinas */
  private settle(psum: Float32Array, inside: Uint8Array, [nx, ny, nz]: number[]): Float32Array<ArrayBuffer> {
    const N = inside.length
    const c = new Float32Array(N * 12)
    const ok = new Uint8Array(N)
    for (let i = 0; i < N; i++) {
      if (!inside[i] || psum[i * 13 + 12] >= 0.2) continue
      ok[i] = 1
      for (let q = 0; q < 12; q++) c[i * 12 + q] = psum[i * 13 + q]
    }
    const steps = [1, -1, nx, -nx, nx * ny, -nx * ny]
    const s = new Float32Array(12)
    for (let pass = 0; pass < 24; pass++) {
      const was = ok.slice()
      let left = false
      for (let i = 0; i < N; i++) {
        if (was[i]) continue
        const x = i % nx,
          y = Math.floor(i / nx) % ny,
          z = Math.floor(i / (nx * ny))
        const can = [x < nx - 1, x > 0, y < ny - 1, y > 0, z < nz - 1, z > 0]
        let m = 0
        s.fill(0)
        steps.forEach((d, k) => {
          if (!can[k] || !was[i + d]) return
          m++
          for (let q = 0; q < 12; q++) s[q] += c[(i + d) * 12 + q]
        })
        if (!m) left = true
        else {
          for (let q = 0; q < 12; q++) c[i * 12 + q] = s[q] / m
          ok[i] = 1
        }
      }
      if (!left) break
    }
    return c
  }

  private build(
    at: Atlas,
    px: Float32Array,
    c: Float32Array,
    inside: Uint8Array,
    psum: Float32Array,
    [nx, ny, nz]: number[],
    min: THREE.Vector3,
    max: THREE.Vector3,
    inp: BakeInput,
    round: number,
  ): Light {
    const half = THREE.DataUtils.toHalfFloat
    const img = new Uint16Array(at.w * at.h * 4)
    // el cuarto canal dice si ahí hay luz; una pieza escondida por completo usa las sondas
    for (let i = 0; i < img.length; i += 4) {
      for (let k = 0; k < 3; k++) img[i + k] = half(Math.min(60000, Math.max(0, px[i + k])))
      img[i + 3] = px[i] + px[i + 1] + px[i + 2] > 0 ? 0x3c00 : 0
    }
    const atlas = new THREE.DataTexture(img, at.w, at.h, THREE.RGBAFormat, THREE.HalfFloatType)
    atlas.minFilter = atlas.magFilter = THREE.LinearFilter
    atlas.needsUpdate = true
    const N = inside.length
    const valid = new Uint8Array(N)
    for (let i = 0; i < N; i++) valid[i] = inside[i] && psum[i * 13 + 12] < 0.2 ? 1 : 0
    const sh = new Uint16Array(nx * 3 * ny * nz * 4)
    const e0 = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      const x = i % nx,
        y = Math.floor(i / nx) % ny,
        z = Math.floor(i / (nx * ny))
      for (let k = 0; k < 3; k++) {
        const o = (z * ny * nx * 3 + y * nx * 3 + x + k * nx) * 4
        for (let q = 0; q < 4; q++) sh[o + q] = half(Math.max(-60000, Math.min(60000, c[i * 12 + k * 4 + q])))
      }
      e0[i] = 0.886227 * lum(c[i * 12], c[i * 12 + 1], c[i * 12 + 2])
    }
    const tex = new THREE.Data3DTexture(sh, nx * 3, ny, nz)
    tex.format = THREE.RGBAFormat
    tex.type = THREE.HalfFloatType
    tex.minFilter = tex.magFilter = THREE.LinearFilter
    tex.needsUpdate = true
    const b = inp.bounds
    return {
      atlas,
      sh: tex,
      n: new THREE.Vector3(nx, ny, nz),
      min,
      max,
      box0: new THREE.Vector3(b.x0 - 0.06, -0.05, b.z0 - 0.06),
      box1: new THREE.Vector3(b.x1 + 0.06, inp.H + 0.02, b.z1 + 0.06),
      e0,
      ok: valid,
      attrs: at.attrs,
      round,
    }
  }

  private show(l: Light, key: string) {
    const old = cache.get(key)
    if (old && old !== l) {
      old.atlas.dispose()
      old.sh.dispose()
    }
    remember(key, l)
    this.light = l
    LU.hAtlas.value = l.atlas
    LU.hSH.value = l.sh
    LU.hSHn.value.copy(l.n)
    LU.hSH0.value.copy(l.min)
    LU.hSH1.value.copy(l.max)
    LU.hBox0.value.copy(l.box0)
    LU.hBox1.value.copy(l.box1)
  }

  /** luz media en una zona, sin contar las sondas que caen dentro de muros o muebles */
  level(x: number, z: number, r: number, poly?: (x: number, z: number) => boolean): number {
    const l = this.light
    if (!l) return 0
    let s = 0,
      w = 0
    const nx = l.n.x,
      ny = l.n.y
    for (let i = 0; i < l.e0.length; i++) {
      if (!l.ok[i]) continue
      const px = l.min.x + ((l.max.x - l.min.x) * (i % nx)) / (nx - 1)
      const pz = l.min.z + ((l.max.z - l.min.z) * Math.floor(i / (nx * ny))) / (l.n.z - 1)
      const d = (px - x) ** 2 + (pz - z) ** 2
      if (d > r * r * 9 || (poly && !poly(px, pz))) continue
      const k = Math.exp(-d / (r * r))
      s += Math.log(Math.max(1e-4, l.e0[i])) * k
      w += k
    }
    return w > 0 ? Math.exp(s / w) : 0
  }

  dispose() {
    pool?.cancel()
    this.lit = []
  }
}
