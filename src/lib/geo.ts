import type { Item, Opening, Plan, Vec2, Wall } from '../types'

export const v = (x: number, y: number): Vec2 => ({ x, y })
export const add = (a: Vec2, b: Vec2) => v(a.x + b.x, a.y + b.y)
export const sub = (a: Vec2, b: Vec2) => v(a.x - b.x, a.y - b.y)
export const mul = (a: Vec2, s: number) => v(a.x * s, a.y * s)
export const dot = (a: Vec2, b: Vec2) => a.x * b.x + a.y * b.y
export const len = (a: Vec2) => Math.hypot(a.x, a.y)
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y)
export const norm = (a: Vec2) => {
  const l = len(a)
  return l < 1e-9 ? v(1, 0) : v(a.x / l, a.y / l)
}
export const perp = (a: Vec2) => v(-a.y, a.x)
export const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
export const snapTo = (x: number, step: number) => Math.round(x / step) * step
export const rad = (deg: number) => (deg * Math.PI) / 180

let counter = 0
export const uid = (p = 'id') =>
  `${p}_${Date.now().toString(36)}${(counter++).toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`

export const wallLen = (w: Wall) => dist(w.a, w.b)
export const wallDir = (w: Wall) => norm(sub(w.b, w.a))
export const wallAngle = (w: Wall) => Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x)

export function openingCenter(o: Opening, w: Wall): Vec2 {
  return add(w.a, mul(wallDir(w), o.pos))
}

/** proyección de q sobre el segmento ab */
export function project(q: Vec2, a: Vec2, b: Vec2): { t: number; d: number; p: Vec2 } {
  const ab = sub(b, a)
  const l2 = dot(ab, ab)
  if (l2 < 1e-12) return { t: 0, d: dist(q, a), p: a }
  const t = clamp(dot(sub(q, a), ab) / l2, 0, 1)
  const p = add(a, mul(ab, t))
  return { t, d: dist(q, p), p }
}

export function nearestWall(plan: Plan, q: Vec2, maxD: number): { wall: Wall; t: number; d: number; p: Vec2 } | null {
  let best: { wall: Wall; t: number; d: number; p: Vec2 } | null = null
  for (const w of plan.walls) {
    const r = project(q, w.a, w.b)
    if (r.d <= maxD && (!best || r.d < best.d)) best = { wall: w, ...r }
  }
  return best
}

export function itemAxes(rot: number): { u: Vec2; f: Vec2 } {
  const r = rad(rot)
  return { u: v(Math.cos(r), Math.sin(r)), f: v(-Math.sin(r), Math.cos(r)) }
}

export function itemCorners(it: Item, inflate = 0): Vec2[] {
  const { u, f } = itemAxes(it.rot)
  const c = v(it.x, it.y)
  const hw = it.w / 2 + inflate
  const hd = it.d / 2 + inflate
  return [
    add(add(c, mul(u, -hw)), mul(f, -hd)),
    add(add(c, mul(u, hw)), mul(f, -hd)),
    add(add(c, mul(u, hw)), mul(f, hd)),
    add(add(c, mul(u, -hw)), mul(f, hd)),
  ]
}

export function pointInPoly(q: Vec2, poly: Vec2[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i],
      b = poly[j]
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function pointInItem(q: Vec2, it: Item, pad = 0): boolean {
  const { u, f } = itemAxes(it.rot)
  const dq = sub(q, v(it.x, it.y))
  return Math.abs(dot(dq, u)) <= it.w / 2 + pad && Math.abs(dot(dq, f)) <= it.d / 2 + pad
}

export function planBounds(
  plan: Plan,
  pad = 0,
): { x0: number; y0: number; x1: number; y1: number; w: number; h: number; cx: number; cy: number } {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity
  for (const w of plan.walls)
    for (const q of [w.a, w.b]) {
      x0 = Math.min(x0, q.x)
      y0 = Math.min(y0, q.y)
      x1 = Math.max(x1, q.x)
      y1 = Math.max(y1, q.y)
    }
  if (!isFinite(x0)) {
    for (const it of plan.items) {
      x0 = Math.min(x0, it.x - it.w)
      y0 = Math.min(y0, it.y - it.d)
      x1 = Math.max(x1, it.x + it.w)
      y1 = Math.max(y1, it.y + it.d)
    }
  }
  if (!isFinite(x0)) {
    x0 = 0
    y0 = 0
    x1 = 6
    y1 = 5
  }
  x0 -= pad
  y0 -= pad
  x1 += pad
  y1 += pad
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }
}

/** Ajusta un mueble a los muros cercanos: lo pega y lo alinea. */
export function snapItemToWalls(it: Item, plan: Plan, tol = 0.14): Item {
  let out = it
  for (let pass = 0; pass < 2; pass++) {
    let best: { d: number; shift: Vec2 } | null = null
    const { u, f } = itemAxes(out.rot)
    const c = v(out.x, out.y)
    for (const w of plan.walls) {
      const r = project(c, w.a, w.b)
      if (r.t <= 0.001 || r.t >= 0.999) continue
      const n = norm(sub(c, r.p))
      if (r.d < 1e-6) continue
      // media extensión del mueble sobre la normal del muro
      const ext = Math.abs(dot(u, n)) * (out.w / 2) + Math.abs(dot(f, n)) * (out.d / 2)
      const gap = r.d - ext - w.t / 2
      if (Math.abs(gap) < tol && (!best || Math.abs(gap) < Math.abs(best.d))) {
        best = { d: gap, shift: mul(n, -(gap - 0.005)) }
      }
    }
    if (!best) break
    out = { ...out, x: out.x + best.shift.x, y: out.y + best.shift.y }
  }
  return out
}

export const fmtM = (m: number) => `${(Math.round(m * 100) / 100).toFixed(2).replace(/\.?0+$/, '')} m`
export const fmtArea = (a: number) => `${a.toFixed(1)} m²`

export function polyPath(poly: Vec2[]): string {
  return poly.map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(3)} ${q.y.toFixed(3)}`).join(' ') + ' Z'
}

/** muros cuyo extremo coincide con el punto dado */
export function endpointsAt(plan: Plan, q: Vec2, tol = 0.03): { id: string; end: 'a' | 'b' }[] {
  const out: { id: string; end: 'a' | 'b' }[] = []
  for (const w of plan.walls) {
    if (dist(w.a, q) < tol) out.push({ id: w.id, end: 'a' })
    if (dist(w.b, q) < tol) out.push({ id: w.id, end: 'b' })
  }
  return out
}
