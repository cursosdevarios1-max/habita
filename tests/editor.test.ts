import { beforeEach, describe, expect, test } from 'bun:test'
import { demoProject } from '../src/lib/builders'
import { planBounds } from '../src/lib/geo'
import { useStore } from '../src/store'

const S = () => useStore.getState()
const plan = () => S().project!.plan
const sofa = () => plan().items.find((i) => i.kind === 'sofa3')!

// generar la casa es lo más lento: se hace una vez y cada prueba parte de una copia
const house = demoProject()!
beforeEach(() => S().openProject(structuredClone(house)))

describe('mover y deshacer', () => {
  test('un arrastre completo se deshace de una sola vez', () => {
    const before = plan()
    S().beginChange()
    for (let i = 1; i <= 30; i++) S().updateItem(sofa().id, { x: sofa().x + 0.02 }, false)
    const after = plan()
    expect(sofa().x).toBeCloseTo(before.items.find((i) => i.kind === 'sofa3')!.x + 0.6)
    S().undo()
    expect(plan()).toBe(before)
    S().redo()
    expect(plan()).toBe(after)
  })

  test('agregar, duplicar y borrar se deshacen en orden', () => {
    const n = plan().items.length
    S().addItem('chair')
    S().duplicateSelected()
    expect(plan().items).toHaveLength(n + 2)
    S().removeSelected()
    expect(plan().items).toHaveLength(n + 1)
    S().undo()
    S().undo()
    S().undo()
    expect(plan().items).toHaveLength(n)
    S().undo()
    expect(plan().items).toHaveLength(n)
  })

  test('un cambio nuevo descarta lo que se podía rehacer', () => {
    S().updateItem(sofa().id, { x: 5 })
    S().undo()
    expect(S().future).toHaveLength(1)
    S().updateItem(sofa().id, { x: 6 })
    expect(S().future).toHaveLength(0)
  })

  test('borrar un muro se lleva sus puertas y ventanas', () => {
    const { wall } = plan().openings[0]
    S().select({ type: 'wall', id: wall })
    S().removeSelected()
    expect(plan().walls.some((w) => w.id === wall)).toBe(false)
    expect(plan().openings.some((o) => o.wall === wall)).toBe(false)
  })

  test('cuatro giros de 90° dejan el mueble como estaba y dentro de la casa', () => {
    const { rot } = sofa()
    S().select({ type: 'item', id: sofa().id })
    for (let i = 0; i < 4; i++) S().rotateSelected(90)
    expect(sofa().rot).toBe(rot)
    const b = planBounds(plan())
    expect(sofa().x).toBeWithin(b.x0, b.x1)
    expect(sofa().y).toBeWithin(b.y0, b.y1)
  })
})

describe('lo que no debe recalcularse', () => {
  // la vista 3D compara por identidad: si muros o cuartos cambian de objeto, se rehace toda la casa en cada paso
  test('mover un mueble no toca muros, vanos, cuartos ni los demás muebles', () => {
    const { rooms } = S()
    const { walls, openings, labels, items } = plan()
    S().updateItem(sofa().id, { x: sofa().x + 0.1 }, false)
    expect(S().rooms).toBe(rooms)
    expect(plan().walls).toBe(walls)
    expect(plan().openings).toBe(openings)
    expect(plan().labels).toBe(labels)
    expect(plan().items.filter((it, i) => it !== items[i])).toHaveLength(1)
  })
})

describe('calificación', () => {
  test('encimar muebles baja la nota y señala cuáles son', () => {
    const { score } = S().report
    const table = plan().items.find((i) => i.kind.startsWith('dining_table'))!
    S().updateItem(sofa().id, { x: table.x, y: table.y })
    expect(S().report.score).toBeLessThan(score)
    expect(S().report.issues.some((i) => i.sev === 'bad' && i.items.includes(sofa().id))).toBe(true)
    S().undo()
    expect(S().report.score).toBe(score)
  })
})
