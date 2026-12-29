import { describe, expect, test } from 'bun:test'
import { furnitureMesh } from '../src/engine'
import { CATALOG, defaultMain, kitchenWall, materialOf, parts, STYLES, switchPlate, type Part } from '../src/lib/catalog'

/** caja que ocupa lo que de verdad arma el motor, en metros */
function measure(list: Part[]) {
  const groups = furnitureMesh([
    {
      x: 0,
      y: 0,
      rot: 0,
      lift: 0,
      parts: list.map((p) => ({ ...p, mat: 0, soft: false, tile: 1, grain: false })),
    },
  ])
  const lo = [Infinity, Infinity, Infinity]
  const hi = [-Infinity, -Infinity, -Infinity]
  let finite = true
  let triangles = 0
  let worstNormal = 0
  for (const g of groups) {
    triangles += g.idx.length / 3
    for (let i = 0; i < g.pos.length; i++) {
      finite &&= Number.isFinite(g.pos[i])
      lo[i % 3] = Math.min(lo[i % 3], g.pos[i])
      hi[i % 3] = Math.max(hi[i % 3], g.pos[i])
    }
    for (let i = 0; i < g.nor.length; i += 3)
      worstNormal = Math.max(worstNormal, Math.abs(Math.hypot(g.nor[i], g.nor[i + 1], g.nor[i + 2]) - 1))
  }
  return { lo, hi, finite, triangles, worstNormal }
}

describe.each(CATALOG.map((c) => [c.name, c] as const))('%s', (_, c) => {
  // la medida de catálogo y dos que alguien podría escribir a mano
  test.each([1, 0.8, 1.3])('a escala %p cabe en su medida y se apoya en el piso', (k) => {
    const w = c.w * k
    const d = c.d * k
    const m = measure(parts(c.kind, w, d, c.h))
    expect(m.finite).toBe(true)
    expect(m.triangles).toBeGreaterThan(0)
    expect(m.worstNormal).toBeLessThan(0.02)
    // el plano y la calificación usan w × d: solo telas, hojas y jaladeras pueden asomarse un poco
    expect(Math.max(-m.lo[0], m.hi[0]) - w / 2).toBeLessThan(0.13)
    expect(Math.max(-m.lo[2], m.hi[2]) - d / 2).toBeLessThan(0.08)
    expect(m.lo[1]).toBeGreaterThan(-0.005)
  })

  test('todos sus materiales existen', () => {
    // una clave mal escrita cae en el material por defecto y la pieza sale del color del mueble
    const unknown = materialOf('no-existe', '#123456', STYLES[0].palette)
    for (const p of parts(c.kind, c.w, c.d, c.h))
      if (p.m !== 'glass') expect({ m: p.m, ...materialOf(p.m, '#123456', STYLES[0].palette) }).not.toEqual({ m: p.m, ...unknown })
  })

  test('tiene un color en cada estilo', () => {
    for (const s of STYLES) expect(defaultMain(c.kind, s.palette)).toMatch(/^#[0-9a-f]{6}$/i)
  })
})

describe('lo que cuelga del muro de la cocina', () => {
  const H = 2.7
  const gap = 0.04
  const back = -0.3 - gap

  test('las alacenas tocan el muro sin atravesarlo ni pasar del techo', () => {
    const m = measure(kitchenWall('counter', 1.8, 0.6, 0.9, gap, H, null))
    expect(m.lo[2]).toBeGreaterThanOrEqual(back - 1e-3)
    expect(m.lo[2]).toBeLessThan(back + 0.01)
    expect(m.hi[1]).toBeLessThan(H)
  })

  test('nada tapa la ventana', () => {
    const sill = 1.1
    expect(measure(kitchenWall('sink', 0.9, 0.6, 0.9, gap, H, sill)).hi[1]).toBeLessThanOrEqual(sill + 1e-3)
  })

  test('la campana queda sobre la estufa, a una altura usable', () => {
    const hood = kitchenWall('stove', 0.6, 0.6, 0.9, gap, H, null).filter((p) => p.m !== 'splash')
    expect(measure(hood).lo[1]).toBeWithin(1.5, 1.75)
    expect(measure(hood).hi[1]).toBeCloseTo(H, 2)
  })

  test('el apagador sale del muro, no se mete', () => {
    expect(measure(switchPlate()).lo[2]).toBeGreaterThanOrEqual(-1e-6)
  })
})
