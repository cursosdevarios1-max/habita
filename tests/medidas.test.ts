import { describe, expect, test } from 'bun:test'
import { makeItem } from '../src/lib/builders'
import { fmtM, itemCorners, pointInItem, snapItemToWalls } from '../src/lib/geo'
import { inside, locate, polyArea, rectPts } from '../src/lib/shape'
import { wrap } from '../src/lib/tour'
import type { Plan } from '../src/types'

describe('medidas', () => {
  test.each([
    [3, '3 m'],
    [10, '10 m'],
    [100, '100 m'],
    [2.5, '2.5 m'],
    [2.345, '2.35 m'],
    [0, '0 m'],
  ])('%p se escribe %p', (n, s) => expect(fmtM(n)).toBe(s))

  test('ubicar un punto en un cuarto irregular es la inversa de colocarlo', () => {
    const p = [
      { x: 0, y: 4 },
      { x: 5, y: 4.4 },
      { x: 4.2, y: 0 },
      { x: 0.3, y: 0.2 },
    ]
    const q = locate(p, inside(p, 0.3, 0.7))
    expect(q.u).toBeCloseTo(0.3, 5)
    expect(q.v).toBeCloseTo(0.7, 5)
  })

  test('el giro del recorrido siempre toma el camino corto', () => {
    for (const a of [0, 3, 4, -4, 10, -20]) expect(Math.abs(wrap(a))).toBeLessThanOrEqual(Math.PI)
  })
})

describe('pegar al muro', () => {
  const plan: Plan = { walls: [{ id: 'n', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, t: 0.2, h: 2.6 }], openings: [], items: [], labels: [] }

  test('un sofá cercano queda contra el muro, sin atravesarlo', () => {
    const it = snapItemToWalls(makeItem('sofa3', { x: 3, y: 0.68 }), plan)
    expect(it.y - it.d / 2).toBeWithin(0.1, 0.115)
    expect(it.x).toBe(3)
  })

  test('uno lejano no se mueve', () => {
    const it = makeItem('sofa3', { x: 3, y: 2 })
    expect(snapItemToWalls(it, plan)).toBe(it)
  })

  test('la huella girada conserva su área y contiene su centro', () => {
    const it = makeItem('sofa3', { x: 1, y: 1, rot: 37 })
    expect(polyArea(itemCorners(it))).toBeCloseTo(it.w * it.d, 6)
    expect(pointInItem({ x: 1, y: 1 }, it)).toBe(true)
    expect(polyArea(rectPts(3, 2))).toBeCloseTo(6)
  })
})
