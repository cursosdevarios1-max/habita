import { describe, expect, test } from 'bun:test'
import { detectRooms, detectWalls, inscribedRect, solveQuad } from '../src/engine'
import { demoProject, proposeHouses, proposeRoom, rearrangeRoom, shapeRoom } from '../src/lib/builders'
import { isFixture } from '../src/lib/catalog'
import { itemCorners, pointInPoly } from '../src/lib/geo'
import { polyArea, rectPts, sideLens, validQuad } from '../src/lib/shape'
import type { Item, Vec2 } from '../src/types'

const roomSpec = (pts: Vec2[], irregular = false) => ({
  pts,
  irregular,
  h: 2.6,
  door: { side: 'S' as const, at: 0.8 },
  windows: [{ side: 'N' as const, at: 0.5, w: 1.2, h: 1.2, sill: 0.9 }],
  outlets: [],
  lights: [],
  north: null,
})
const outside = (items: Item[], poly: Vec2[]) =>
  items.filter((i) => !isFixture(i.kind) && itemCorners(i, -0.03).some((c) => !pointInPoly(c, poly))).map((i) => i.kind)

describe('terrenos y cuartos irregulares', () => {
  // las medidas que dio el usuario como ejemplo
  test.each([
    ['terreno', [10, 12, 8, 11]],
    ['cuarto', [3, 2, 4, 2.3]],
  ])('%s de %p conserva sus cuatro lados', (_, sides) => {
    const q = solveQuad(sides)
    expect(q.ok).toBe(true)
    sideLens(q.pts).forEach((l, i) => expect(l).toBeCloseTo(sides[i], 2))
    expect(polyArea(q.pts)).toBeCloseTo(q.area, 1)
    expect(validQuad(q.pts, 0.5, 60)).toBe(true)
  })

  test('avisa cuando los lados no pueden cerrar', () => {
    const q = solveQuad([10, 1, 2, 1])
    expect(q.ok).toBe(false)
    expect(q.error).not.toBe('')
  })

  test('lo construible cabe dentro del terreno', () => {
    const { pts } = solveQuad([10, 12, 8, 11])
    const r = inscribedRect(pts, 0.5)!
    for (const c of rectPts(r.w, r.d, r.x, r.y)) expect(pointInPoly(c, pts)).toBe(true)
  })
})

describe('propuestas', () => {
  test('un cuarto para dormir y trabajar recibe acomodos distintos, con todo adentro', () => {
    const out = proposeRoom(shapeRoom(roomSpec(rectPts(4.5, 4))), ['sleep', 'work'], 1, [])
    expect(out.length).toBeGreaterThan(1)
    for (const p of out) {
      expect(p.plan.items.length).toBeGreaterThan(2)
      expect(outside(p.plan.items, p.rooms[0].poly)).toEqual([])
    }
    // de mejor a peor
    expect(out.map((p) => p.report.score)).toEqual(out.map((p) => p.report.score).sort((a, b) => b - a))
  })

  test('un cuarto irregular también se amuebla sin salirse', () => {
    const { pts } = solveQuad([4.2, 3.6, 3.8, 4])
    const [best] = proposeRoom(shapeRoom(roomSpec(pts, true)), ['sleep'], 1, [])
    expect(best.plan.items.length).toBeGreaterThan(0)
    expect(outside(best.plan.items, best.rooms[0].poly)).toEqual([])
  })

  test('una casa trae los cuartos que se pidieron', () => {
    const { proposals, error } = proposeHouses({
      width: 12,
      depth: 10,
      bedrooms: 3,
      bathrooms: 2,
      office: false,
      laundry: false,
      garage: false,
      height: 2.7,
    })
    expect(error).toBe('')
    for (const p of proposals) {
      expect(p.rooms.filter((r) => r.type.startsWith('bed'))).toHaveLength(3)
      expect(p.rooms.filter((r) => r.type.startsWith('bath'))).toHaveLength(2)
    }
  })

  test('un terreno imposible explica por qué', () => {
    const { proposals, error } = proposeHouses({
      width: 4,
      depth: 4,
      bedrooms: 4,
      bathrooms: 3,
      office: true,
      laundry: true,
      garage: true,
      height: 2.7,
    })
    expect(proposals).toEqual([])
    expect(error).not.toBe('')
  })

  test('reacomodar un cuarto no pierde muebles ni toca los otros', () => {
    const { plan } = demoProject()!
    const room = detectRooms(plan).find((r) => r.type.startsWith('bed'))!
    const next = rearrangeRoom(plan, room, 1)
    expect(next.items.map((i) => i.kind).sort()).toEqual(plan.items.map((i) => i.kind).sort())
    const far = (p: typeof plan) => p.items.filter((i) => !pointInPoly({ x: i.x, y: i.y }, room.poly))
    expect(far(next)).toEqual(far(plan))
  })
})

describe('plano desde una imagen', () => {
  test('encuentra los muros de un cuarto dibujado', () => {
    const [w, h] = [400, 300]
    const data = new Uint8ClampedArray(w * h * 4).fill(255)
    const bar = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3)
    }
    bar(50, 50, 350, 60)
    bar(50, 240, 350, 250)
    bar(50, 50, 60, 250)
    bar(340, 50, 350, 250)
    const r = detectWalls({ data, width: w, height: h } as ImageData, 128, 0, 6, 2.6)
    const [room] = detectRooms({ walls: r.walls, openings: r.openings, items: [], labels: [] })
    expect(r.walls.length).toBeGreaterThanOrEqual(4)
    expect(room.area).toBeWithin(18, 26)
  })
})
