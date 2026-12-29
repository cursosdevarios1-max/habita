// Recorrido automático pensado para no marear: camina despacio, arranca y frena con suavidad, gira la mirada
// a una velocidad acotada y en cada cuarto solo pasea la vista un poco alrededor de lo que más vale la pena ver.
import type { TourData, Vec2 } from '../types'

export type Seg = { ax: number; ay: number; bx: number; by: number; r: number }
export type Pose = { x: number; y: number; yaw: number }

const DEG = Math.PI / 180
/** lo más rápido que gira la mirada, y lo que tarda en alcanzar su rumbo */
const TURN = 34 * DEG,
  LAG = 0.85
const WALK = 0.75,
  ACCEL = 0.45
/** hacia dónde se mira al caminar: un punto del camino más adelante, no la dirección del paso */
const AHEAD = 1.3
const STEP = 0.05

export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** resorte crítico con velocidad acotada (el SmoothDamp de siempre) */
export function damp(cur: number, goal: number, vel: number, lag: number, max: number, dt: number): [number, number] {
  const w = 2 / lag
  const x = w * dt
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x)
  const d = Math.max(-max * lag, Math.min(max * lag, cur - goal))
  const to = cur - d
  const t = (vel + w * d) * dt
  return [to + (d + t) * e, (vel - w * t) * e]
}

type Leg = { pts: Vec2[]; len: number }

/** tramo entre dos paradas, a paso fijo y con las esquinas redondeadas */
function smoothLeg(raw: Vec2[]): Leg {
  const pts: Vec2[] = []
  for (let i = 0; i + 1 < raw.length; i++) {
    const a = raw[i],
      b = raw[i + 1]
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / STEP))
    for (let k = 0; k < n; k++) pts.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })
  }
  if (raw.length) pts.push(raw[raw.length - 1])
  let cur = pts
  // promedio móvil de ±30 cm, dos pasadas; en las puntas la ventana se cierra para no mover las paradas
  for (let pass = 0; pass < 2; pass++) {
    cur = cur.map((_, i) => {
      const w = Math.min(6, i, cur.length - 1 - i)
      let x = 0,
        y = 0
      for (let k = -w; k <= w; k++) {
        x += cur[i + k].x
        y += cur[i + k].y
      }
      return { x: x / (2 * w + 1), y: y / (2 * w + 1) }
    })
  }
  return { pts: cur, len: Math.max(0, cur.length - 1) * STEP }
}

const at = (l: Leg, s: number): Vec2 => {
  const f = Math.max(0, Math.min(l.pts.length - 1, s / STEP))
  const i = Math.floor(f),
    k = f - i
  const a = l.pts[i],
    b = l.pts[Math.min(i + 1, l.pts.length - 1)]
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
}

/** distancia libre en una dirección, hasta 8 m */
function reach(p: Vec2, a: number, segs: Seg[]): number {
  const dx = Math.cos(a),
    dy = Math.sin(a)
  let best = 8
  for (const s of segs) {
    const ex = s.bx - s.ax,
      ey = s.by - s.ay
    const den = dx * ey - dy * ex
    if (Math.abs(den) < 1e-9) continue
    const t = ((s.ax - p.x) * ey - (s.ay - p.y) * ex) / den
    const u = ((s.ax - p.x) * dy - (s.ay - p.y) * dx) / den
    if (t > 0.05 && t < best && u >= 0 && u <= 1) best = t
  }
  return best
}

/** hacia dónde se ve más cuarto desde un punto, y cuánto conviene pasear la vista */
export function bestView(p: Vec2, segs: Seg[]): { yaw: number; sweep: number } {
  const N = 36
  const d = Array.from({ length: N }, (_, i) => reach(p, (i / N) * Math.PI * 2, segs))
  let yaw = 0,
    top = -1
  for (let i = 0; i < N; i++) {
    let s = 0
    for (let k = -4; k <= 4; k++) s += d[(i + k + N) % N] * (1 - Math.abs(k) / 6)
    if (s > top) {
      top = s
      yaw = (i / N) * Math.PI * 2
    }
  }
  // en un cuarto chico ya se ve casi todo de frente: basta con moverla un poco
  return { yaw, sweep: (top > 24 ? 26 : top > 16 ? 18 : 10) * DEG }
}

export class Tour {
  private legs: Leg[] = []
  private stops: { p: Vec2; yaw: number; sweep: number }[]
  private leg = 0
  private s = 0
  private v = 0
  private w = 0
  private look = 0
  private phase: 'look' | 'turn' | 'walk' = 'look'
  private side = 1
  private from = 0
  done = false

  constructor(
    data: TourData,
    segs: Seg[],
    public pose: Pose,
  ) {
    this.stops = data.stops.map((s) => ({ p: { x: s.x, y: s.y }, ...bestView({ x: s.x, y: s.y }, segs) }))
    for (let i = 0; i + 1 < data.stops.length; i++)
      this.legs.push(smoothLeg(data.points.slice(data.stops[i].idx, data.stops[i + 1].idx + 1)))
    this.pose.x = this.stops[0].p.x
    this.pose.y = this.stops[0].p.y
    this.enter(0)
  }

  /** la vista se pasea hacia el lado por el que luego hay que salir */
  private enter(i: number) {
    const next = this.legs[i]
    this.look = 0
    this.phase = 'look'
    // el paseo empieza por el lado desde el que ya venía mirando: gira lo menos posible
    const { yaw, sweep } = this.stops[i]
    this.from = Math.max(-sweep, Math.min(sweep, wrap(this.pose.yaw - yaw)))
    if (next) {
      const q = at(next, AHEAD)
      this.side = wrap(Math.atan2(q.y - this.stops[i].p.y, q.x - this.stops[i].p.x) - this.stops[i].yaw) >= 0 ? 1 : -1
    }
  }

  private turnTo(goal: number, dt: number, max = TURN): number {
    const err = wrap(goal - this.pose.yaw)
    const [y, w] = damp(this.pose.yaw, this.pose.yaw + err, this.w, LAG, max, dt)
    this.pose.yaw = y
    this.w = w
    return Math.abs(err)
  }

  /** posiciones de cada parada, para ir de cuarto en cuarto sin caminar */
  cuts(): Pose[] {
    return this.stops.map((s) => ({ ...s.p, yaw: s.yaw }))
  }

  step(dt: number): Pose {
    const stop = this.stops[this.leg]
    if (this.phase === 'look') {
      this.look += dt
      // llega, mira, pasea la vista despacio de un lado al otro
      const T = 5.5
      const k = Math.max(0, Math.min(1, (this.look - 1.2) / (T - 1.2)))
      const e = k * k * (3 - 2 * k)
      this.turnTo(stop.yaw + this.from + (this.side * stop.sweep - this.from) * e, dt, TURN)
      if (this.look > T + 0.6) {
        if (this.leg >= this.legs.length) this.done = true
        else {
          this.phase = 'turn'
          this.s = this.v = 0
        }
      }
      return this.pose
    }
    const leg = this.legs[this.leg]
    const q = at(leg, Math.min(leg.len, this.s + AHEAD))
    const last = leg.len - this.s
    const end = this.stops[this.leg + 1]
    // al ir llegando, la mirada ya empieza a irse hacia la vista del cuarto
    let goal = last < 0.05 ? end.yaw : Math.atan2(q.y - this.pose.y, q.x - this.pose.x)
    if (last < 1) goal += wrap(end.yaw - goal) * (1 - last) * 0.6
    const err = this.turnTo(goal, dt)
    if (this.phase === 'turn') {
      if (err < 40 * DEG) this.phase = 'walk'
      return this.pose
    }
    // de frente camina a su paso; mientras gira, más despacio
    const calm = 1 - 0.7 * Math.min(1, err / (55 * DEG))
    const want = Math.min(WALK * calm, Math.sqrt(2 * ACCEL * Math.max(0, last)) + 0.015)
    this.v += Math.max(-ACCEL * 2 * dt, Math.min(ACCEL * dt, want - this.v))
    this.s = Math.min(leg.len, this.s + this.v * dt)
    const p = at(leg, this.s)
    this.pose.x = p.x
    this.pose.y = p.y
    if (leg.len - this.s < 0.002) {
      this.leg++
      this.enter(this.leg)
    }
    return this.pose
  }
}
