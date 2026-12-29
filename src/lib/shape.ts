// Formas de cuatro lados para el asistente: terreno o cuarto, rectangular o irregular.
// Las esquinas van siempre en este orden: frente‑izquierda, frente‑derecha, fondo‑derecha, fondo‑izquierda,
// con el frente abajo (y mayor) y horizontal.
import type { Side } from './builders'
import type { Vec2 } from '../types'

export const rectPts = (w: number, d: number, x = 0, y = 0): Vec2[] => [
  { x, y: y + d },
  { x: x + w, y: y + d },
  { x: x + w, y },
  { x, y },
]

const D = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y)

/** frente, derecha, fondo, izquierda */
export const sideLens = (p: Vec2[]): number[] => [D(p[0], p[1]), D(p[1], p[2]), D(p[2], p[3]), D(p[3], p[0])]

/** ángulo interior de la esquina k, en grados */
export function cornerAngle(p: Vec2[], k = 0): number {
  const a = p[(k + 3) % 4],
    o = p[k],
    b = p[(k + 1) % 4]
  const c = ((a.x - o.x) * (b.x - o.x) + (a.y - o.y) * (b.y - o.y)) / (D(a, o) * D(b, o) || 1)
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI
}

/** diagonal de la esquina frente‑derecha a la del fondo‑izquierda */
export const diagonal = (p: Vec2[]) => D(p[1], p[3])

export function polyArea(p: Vec2[]): number {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[i],
      r = p[(i + 1) % p.length]
    a += q.x * r.y - r.x * q.y
  }
  return Math.abs(a) / 2
}

export function isRect(p: Vec2[]): boolean {
  return (
    Math.abs(p[0].y - p[1].y) < 1e-6 &&
    Math.abs(p[2].y - p[3].y) < 1e-6 &&
    Math.abs(p[0].x - p[3].x) < 1e-6 &&
    Math.abs(p[1].x - p[2].x) < 1e-6
  )
}

/** convexo, sin lados ni esquinas extremos */
export function validQuad(p: Vec2[], min: number, max: number): boolean {
  let sign = 0
  for (let i = 0; i < 4; i++) {
    const a = p[i],
      b = p[(i + 1) % 4],
      c = p[(i + 2) % 4]
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (Math.abs(z) < 1e-6) return false
    if (sign === 0) sign = Math.sign(z)
    else if (Math.sign(z) !== sign) return false
  }
  if (sideLens(p).some((l) => l < min - 1e-6 || l > max + 1e-6)) return false
  for (let k = 0; k < 4; k++) {
    const a = cornerAngle(p, k)
    if (a < 25 || a > 155) return false
  }
  return true
}

/** los lados como los muros del cuarto: N y S van de izquierda a derecha; E y W, de arriba hacia abajo */
export function sideSeg(p: Vec2[], side: Side): [Vec2, Vec2] {
  switch (side) {
    case 'S':
      return [p[0], p[1]]
    case 'E':
      return [p[2], p[1]]
    case 'N':
      return [p[3], p[2]]
    default:
      return [p[3], p[0]]
  }
}

export const SIDE_ORDER: Side[] = ['S', 'E', 'N', 'W']

export const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })

export function nearestSide(p: Vec2[], q: Vec2): { side: Side; at: number } {
  let best = { side: 'S' as Side, at: 0.5 }
  let bd = Infinity
  for (const side of SIDE_ORDER) {
    const [a, b] = sideSeg(p, side)
    const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1
    const t = Math.max(0, Math.min(1, ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y)) / l2))
    const d = D(q, lerp(a, b, t))
    if (d < bd) {
      bd = d
      best = { side, at: t }
    }
  }
  return best
}

/** punto interior: u de izquierda a derecha, v del fondo (0) al frente (1) */
export const inside = (p: Vec2[], u: number, v: number): Vec2 => lerp(lerp(p[3], p[2], u), lerp(p[0], p[1], u), v)

/** inversa de `inside`, por Newton */
export function locate(p: Vec2[], q: Vec2): { u: number; v: number } {
  let u = 0.5,
    v = 0.5
  for (let i = 0; i < 12; i++) {
    const f = inside(p, u, v)
    const ex = q.x - f.x,
      ey = q.y - f.y
    if (Math.abs(ex) + Math.abs(ey) < 1e-7) break
    const du = { x: inside(p, 1, v).x - inside(p, 0, v).x, y: inside(p, 1, v).y - inside(p, 0, v).y }
    const dv = { x: inside(p, u, 1).x - inside(p, u, 0).x, y: inside(p, u, 1).y - inside(p, u, 0).y }
    const det = du.x * dv.y - du.y * dv.x
    if (Math.abs(det) < 1e-9) break
    u += (ex * dv.y - ey * dv.x) / det
    v += (du.x * ey - du.y * ex) / det
  }
  return { u, v }
}

export const centroidOf = (p: Vec2[]): Vec2 => ({
  x: p.reduce((s, q) => s + q.x, 0) / p.length,
  y: p.reduce((s, q) => s + q.y, 0) / p.length,
})
