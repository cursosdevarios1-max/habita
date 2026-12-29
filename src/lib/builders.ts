// Construye planos y propuestas a partir de las respuestas del asistente.
import { arrange, detectRooms, evaluate, generateHouse, type HouseReq } from '../engine'
import type { Item, Note, Opening, Plan, Project, ProjectKind, Report, Room, Vec2, Wall } from '../types'
import { entry, groupOf, isFixture, styleOf } from './catalog'
import { clamp, pointInPoly, uid } from './geo'
import { centroidOf, inside, lerp, sideSeg } from './shape'

export function makeItem(kind: string, over: Partial<Item> = {}): Item {
  const e = entry(kind)
  return {
    id: uid('it'),
    kind,
    name: e?.name ?? kind,
    x: 0,
    y: 0,
    rot: 0,
    w: e?.w ?? 1,
    d: e?.d ?? 1,
    h: e?.h ?? 1,
    ...over,
  }
}

export type Side = 'N' | 'E' | 'S' | 'W'
export type WinSpec = { side: Side; at: number; w: number; h: number; sill: number }
export type RoomSpec = {
  /** esquinas: frente‑izquierda, frente‑derecha, fondo‑derecha, fondo‑izquierda (ver lib/shape) */
  pts: Vec2[]
  irregular: boolean
  h: number
  door: { side: Side; at: number } | null
  windows: WinSpec[]
  /** contactos eléctricos: muro y posición */
  outlets: { id: string; side: Side; at: number }[]
  /** focos de techo: u de izquierda a derecha, v del fondo al frente */
  lights: { id: string; u: number; v: number }[]
  /** rumbo hacia el que da el muro de arriba; null si no se sabe */
  north: number | null
}

/** Cuarto de cuatro muros, rectangular o irregular: N arriba, S abajo. */
export function shapeRoom(spec: RoomSpec): Plan {
  const { pts, h } = spec
  const t = 0.15
  const mk = (side: Side): Wall => {
    const [a, b] = sideSeg(pts, side)
    return { id: uid('w'), a: { ...a }, b: { ...b }, t, h }
  }
  const walls: Record<Side, Wall> = { N: mk('N'), E: mk('E'), S: mk('S'), W: mk('W') }
  const L = (s: Side) => Math.hypot(walls[s].b.x - walls[s].a.x, walls[s].b.y - walls[s].a.y)
  const openings: Opening[] = []
  if (spec.door) {
    const ow = 0.85
    const l = L(spec.door.side)
    openings.push({
      id: uid('o'),
      wall: walls[spec.door.side].id,
      kind: 'door',
      pos: clamp(spec.door.at * l, ow / 2 + 0.12, l - ow / 2 - 0.12),
      w: ow,
      h: Math.min(2.1, h - 0.1),
      sill: 0,
      flip: spec.door.side === 'S' || spec.door.side === 'W',
    })
  }
  for (const win of spec.windows) {
    const l = L(win.side)
    const ow = Math.min(win.w, l - 0.5)
    if (ow < 0.4) continue
    const sill = clamp(win.sill, 0, h - 0.5)
    const oh = clamp(win.h, 0.3, h - sill - 0.1)
    openings.push({
      id: uid('o'),
      wall: walls[win.side].id,
      kind: 'window',
      pos: clamp(win.at * l, ow / 2 + 0.15, l - ow / 2 - 0.15),
      w: ow,
      h: oh,
      sill,
      flip: false,
    })
  }
  const c = centroidOf(pts)
  const items: Item[] = []
  for (const o of spec.outlets) {
    const [a, b] = sideSeg(pts, o.side)
    const q = lerp(a, b, clamp(o.at, 0.04, 0.96))
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1
    // normal hacia adentro del cuarto
    let nx = -(b.y - a.y) / l,
      ny = (b.x - a.x) / l
    if (nx * (c.x - q.x) + ny * (c.y - q.y) < 0) {
      nx = -nx
      ny = -ny
    }
    const it = makeItem('outlet')
    items.push({ ...it, x: q.x + nx * (t / 2 + it.d / 2), y: q.y + ny * (t / 2 + it.d / 2), rot: (Math.atan2(-nx, ny) * 180) / Math.PI })
  }
  for (const f of spec.lights) {
    const q = inside(pts, f.u, f.v)
    items.push({ ...makeItem('ceiling_light'), x: q.x, y: q.y, h: Math.max(1.9, h - 0.03) })
  }
  const plan: Plan = { walls: Object.values(walls), openings, items, labels: [] }
  if (spec.north != null) plan.north = spec.north
  return plan
}

const has = (items: Item[], ...groups: string[]) => items.some((i) => groups.includes(groupOf(i.kind)))

/** Muebles sugeridos para un cuarto según sus usos, sin duplicar lo que ya tiene el usuario. */
export function furnitureForUses(uses: string[], people: number, area: number, existing: Item[]): Item[] {
  const out: Item[] = existing.map((e) => ({ ...e }))
  const want = (kind: string, over: Partial<Item> = {}) => {
    if (!has(out, groupOf(kind))) out.push(makeItem(kind, over))
  }
  const u = new Set(uses)
  const small = area < 10
  if (u.has('sleep')) {
    want(people >= 2 ? (area >= 13 ? 'bed_queen' : 'bed_double') : small ? 'bed_single' : 'bed_double')
    if (!has(out, 'night')) {
      out.push(makeItem('nightstand'))
      if (people >= 2 && area >= 11) out.push(makeItem('nightstand'))
    }
  }
  if (u.has('storage')) want('wardrobe', { w: small ? 1.2 : area >= 14 ? 2.0 : 1.6 })
  if (u.has('gaming')) {
    want('gaming_desk', { w: small ? 1.4 : 1.6 })
    want('office_chair')
  } else if (u.has('work') || u.has('study')) {
    want('desk', { w: small ? 1.2 : 1.4 })
    want('office_chair')
  }
  if (u.has('guests')) want(area >= 16 ? 'sofa3' : 'sofa2')
  if (u.has('tv')) {
    want('tv_stand', { w: small ? 1.2 : 1.6 })
    if (!has(out, 'sofa', 'bed', 'armchair')) want('sofa2')
  }
  if (u.has('read')) {
    if (!has(out, 'sofa', 'armchair')) want('armchair')
    want('floor_lamp')
    if (area >= 12) want('bookshelf')
  }
  if (u.has('dining')) {
    const six = people > 4 && area >= 16
    want(six ? 'dining_table6' : 'dining_table4')
    const n = six ? 6 : Math.max(2, Math.min(4, people + 1))
    const have = out.filter((i) => i.kind === 'chair').length
    for (let i = have; i < n; i++) out.push(makeItem('chair'))
  }
  if (u.has('cook')) {
    want('fridge')
    want('counter', { w: small ? 1.2 : 1.8 })
    want('stove')
    want('sink')
  }
  if (u.has('exercise')) {
    want('yoga_mat')
    if (area >= 13) want('weight_rack')
    if (area >= 18) want('exercise_bike')
  }
  if (has(out, 'sofa') && area >= 12) want('coffee_table')
  if (area >= 11 && (has(out, 'sofa') || has(out, 'bed'))) want('rug', area < 14 ? { w: 1.8, d: 1.2 } : {})
  if (area >= 9) want('plant')
  return out
}

/** Muebles típicos por tipo de cuarto (para casas generadas). */
export function furnitureForRoomType(type: string, area: number, minSide: number): Item[] {
  const m = makeItem
  switch (type) {
    case 'bedroom_master': {
      const out = [m(area >= 15 ? 'bed_king' : 'bed_queen'), m('nightstand'), m('nightstand'), m('wardrobe', { w: area >= 14 ? 2.0 : 1.6 })]
      if (area >= 13) out.push(m('dresser'))
      if (area >= 15) out.push(m('tv_stand', { w: 1.2 }))
      out.push(m('rug', { w: 2.0, d: 1.4 }), m('plant'))
      return out
    }
    case 'bedroom': {
      const out = [m(area < 9.5 || minSide < 2.75 ? 'bed_single' : 'bed_double'), m('nightstand'), m('wardrobe', { w: 1.2 })]
      if (area >= 9) out.push(m('desk', { w: 1.2 }), m('office_chair'))
      return out
    }
    case 'bath':
    case 'bath_ensuite':
      return [m(area >= 5.5 && minSide >= 1.8 ? 'bathtub' : 'shower'), m('toilet'), m('washbasin')]
    case 'kitchen': {
      const out = [m('fridge'), m('counter', { w: area >= 9 ? 1.8 : 1.2 }), m('stove'), m('sink')]
      if (area >= 13 && minSide >= 3.2) out.push(m('island', { w: 1.4 }))
      return out
    }
    case 'living': {
      const big = area >= 20
      const out = [m(big ? 'sofa3' : 'sofa2'), m('coffee_table'), m('tv_stand'), m('rug')]
      if (big) out.push(m('armchair'))
      if (area >= 16) {
        const six = area >= 26
        out.push(m(six ? 'dining_table6' : 'dining_table4'))
        for (let i = 0; i < (six ? 6 : 4); i++) out.push(m('chair'))
      }
      out.push(m('plant'), m('floor_lamp'))
      return out
    }
    case 'living_kitchen': {
      const out = [
        m('fridge'),
        m('counter', { w: 1.2 }),
        m('stove'),
        m('sink'),
        m(area >= 26 ? 'sofa3' : 'sofa2'),
        m('coffee_table'),
        m('tv_stand', { w: 1.4 }),
      ]
      out.push(m('dining_table4'))
      for (let i = 0; i < 4; i++) out.push(m('chair'))
      out.push(m('plant'))
      return out
    }
    case 'office':
      return [m('desk'), m('office_chair'), m('bookshelf'), ...(area >= 9 ? [m('armchair')] : []), m('plant')]
    case 'laundry':
      return [m('washer'), m('counter', { w: 1.0 })]
    case 'garage':
      return [m('car')]
    case 'storage':
      return [m('bookshelf', { w: 1.2 })]
    default:
      return []
  }
}

/** Coloca `place` dentro de `room` con el motor y devuelve el plano resultante. */
export function furnish(plan: Plan, room: Vec2[], place: Item[], seed = 0): { plan: Plan; unplaced: Item[] } {
  if (!place.length) return { plan, unplaced: [] }
  const res = arrange(plan, room, place, seed)
  const byId = new Map(place.map((p) => [p.id, p]))
  const placed = res.items.map((r) => ({ ...byId.get(r.id)!, x: r.x, y: r.y, rot: r.rot }))
  return { plan: { ...plan, items: [...plan.items, ...placed] }, unplaced: res.unplaced.map((id) => byId.get(id)!).filter(Boolean) }
}

/** Hace que cada puerta abra hacia adentro del cuarto (y no hacia el pasillo o la calle). */
export function orientDoors(plan: Plan): Plan {
  const rooms = detectRooms(plan)
  const walls = new Map(plan.walls.map((w) => [w.id, w]))
  const rank = (r?: Room) => (!r ? -1 : r.type === 'hall' ? 0 : r.type.startsWith('living') ? 1 : 2)
  const openings = plan.openings.map((o) => {
    const w = walls.get(o.wall)
    if (!w || o.kind !== 'door') return o
    const L = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1
    const ux = (w.b.x - w.a.x) / L,
      uy = (w.b.y - w.a.y) / L
    const c = { x: w.a.x + ux * o.pos, y: w.a.y + uy * o.pos }
    const d = w.t / 2 + 0.35
    const plus = rooms.find((r) => pointInPoly({ x: c.x - uy * d, y: c.y + ux * d }, r.poly))
    const minus = rooms.find((r) => pointInPoly({ x: c.x + uy * d, y: c.y - ux * d }, r.poly))
    const rp = rank(plus),
      rm = rank(minus)
    if (rp === rm) return plus && minus ? { ...o, flip: minus.area < plus.area } : o
    return { ...o, flip: rm > rp }
  })
  return { ...plan, openings }
}

export type Proposal = {
  title: string
  subtitle: string
  plan: Plan
  rooms: Room[]
  report: Report
  notes: Note[]
  unplaced: Item[]
  /** lindero del terreno, si la casa se generó dentro de uno irregular */
  lot?: Vec2[]
}

/** Tres acomodos distintos para un cuarto. */
export function proposeRoom(base: Plan, uses: string[], people: number, existing: Item[], label = 'Mi cuarto'): Proposal[] {
  const rooms0 = detectRooms(base)
  if (!rooms0.length) return []
  const room = rooms0[0]
  // contactos y focos se quedan donde el usuario dijo que están
  const plan0: Plan = {
    ...base,
    items: base.items.filter((i) => isFixture(i.kind)),
    labels: [{ id: uid('l'), x: room.cx, y: room.cy, name: label, type: 'room' }],
  }
  const out: Proposal[] = []
  const seen = new Set<string>()
  const names = ['Recomendada', 'Alternativa', 'Otra opción', 'Variante']
  for (let seed = 0; seed < 5 && out.length < 3; seed++) {
    const place = furnitureForUses(uses, people, room.area, existing).map((i) => ({ ...i, id: uid('it') }))
    const { plan, unplaced } = furnish(plan0, room.poly, place, seed)
    const key = plan.items
      .filter((i) => i.w * i.d > 0.5 && !isFixture(i.kind))
      .map((i) => `${i.kind}:${i.x.toFixed(1)},${i.y.toFixed(1)}`)
      .join('|')
    if (seen.has(key)) continue
    seen.add(key)
    const report = evaluate(plan, uses)
    out.push({
      title: names[out.length],
      subtitle: `${plan.items.filter((i) => !isFixture(i.kind)).length} muebles · ${Math.round(report.free * 100)}% de piso libre`,
      plan,
      rooms: detectRooms(plan),
      report,
      notes: [],
      unplaced,
    })
  }
  out.sort((a, b) => b.report.score - a.report.score)
  out.forEach((p, i) => (p.title = names[i]))
  return out
}

/** Amuebla todos los cuartos de un plano según su tipo. */
export function furnishByType(plan: Plan): Plan {
  let cur: Plan = { ...plan, items: [...plan.items] }
  const rooms = detectRooms(cur)
  // primero los cuartos más chicos: son los más difíciles
  for (const r of [...rooms].sort((a, b) => a.area - b.area)) {
    if (cur.items.some((i) => pointInPoly({ x: i.x, y: i.y }, r.poly))) continue
    const xs = r.poly.map((p) => p.x),
      ys = r.poly.map((p) => p.y)
    const minSide = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
    const place = furnitureForRoomType(r.type, r.area, minSide)
    cur = furnish(cur, r.poly, place, 0).plan
  }
  return cur
}

export function proposeHouses(req: Omit<HouseReq, 'variant'>): { proposals: Proposal[]; error: string } {
  const out: Proposal[] = []
  const first = generateHouse({ ...req, variant: 0 })
  if (!first.ok) return { proposals: [], error: first.error }
  const total = Math.max(1, first.variants)
  const seen = new Set<string>()
  for (let v = 0; v < total && out.length < 3; v++) {
    const res = v === 0 ? first : generateHouse({ ...req, variant: v })
    if (!res.ok) continue
    const key = res.rects.map((r) => `${r.type}${r.x.toFixed(1)}${r.y.toFixed(1)}`).join('|')
    if (seen.has(key)) continue
    seen.add(key)
    const furnished = furnishByType(orientDoors({ ...res.plan, items: [] }))
    out.push({
      title: res.layout,
      subtitle: `${res.area.toFixed(0)} m² · ${res.rects.length} espacios`,
      plan: furnished,
      rooms: detectRooms(furnished),
      report: evaluate(furnished, []),
      notes: res.notes,
      unplaced: [],
    })
  }
  out.sort((a, b) => b.report.score - a.report.score)
  const count = new Map<string, number>()
  for (const p of out) {
    const n = (count.get(p.title) ?? 0) + 1
    count.set(p.title, n)
    if (n > 1) p.title = `${p.title} (espejo)`
  }
  return { proposals: out, error: out.length ? '' : 'No se pudo generar una distribución.' }
}

/** Reacomoda los muebles de un cuarto. */
export function rearrangeRoom(plan: Plan, room: Room, seed: number): Plan {
  const inside = plan.items.filter((i) => pointInPoly({ x: i.x, y: i.y }, room.poly))
  if (!inside.length) return plan
  const rest = plan.items.filter((i) => !inside.includes(i))
  const res = furnish({ ...plan, items: rest }, room.poly, inside, seed)
  // lo que no cupo se queda donde estaba
  return { ...res.plan, items: [...res.plan.items, ...res.unplaced] }
}

export function newProject(kind: ProjectKind, name: string, plan: Plan, over: Partial<Project> = {}): Project {
  const st = styleOf(over.style ?? 'moderno')
  const now = Date.now()
  return {
    id: uid('p'),
    name,
    kind,
    createdAt: now,
    updatedAt: now,
    plan,
    uses: [],
    people: 1,
    style: st.id,
    floor: st.floor,
    wallColor: st.wall,
    photos: [],
    notes: [],
    costPerM2: 0,
    ...over,
  }
}

/** Proyecto de muestra para la pantalla de inicio. */
export function demoProject(): Project | null {
  const { proposals } = proposeHouses({
    width: 12,
    depth: 9.5,
    bedrooms: 2,
    bathrooms: 2,
    office: false,
    laundry: false,
    garage: false,
    height: 2.7,
  })
  if (!proposals.length) return null
  const p = proposals[0]
  return newProject('house', 'Casa de muestra', p.plan, { notes: p.notes, people: 3, style: 'moderno' })
}
