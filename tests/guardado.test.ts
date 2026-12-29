import { beforeEach, describe, expect, test } from 'bun:test'
import { demoProject, newProject } from '../src/lib/builders'
import { loadProjects } from '../src/lib/db'
import { useStore } from '../src/store'
import type { Plan, Project } from '../src/types'
import { disk } from './setup'

const S = () => useStore.getState()
const house = demoProject()!
const empty: Plan = { walls: [], openings: [], items: [], labels: [] }

beforeEach(async () => {
  disk.rows.clear()
  disk.full = false
  localStorage.clear()
  useStore.setState({ projects: await loadProjects(), project: null, saved: 'ok', toast: null })
})

describe('guardar y abrir proyectos', () => {
  test('un proyecto vuelve idéntico al recargar la página', async () => {
    const p = structuredClone(house)
    S().openProject(p)
    await S().saveNow()
    expect(await loadProjects()).toEqual([p])
  })

  test('el último cambio queda escrito', async () => {
    S().openProject(structuredClone(house))
    const it = S().project!.plan.items[0]
    S().updateItem(it.id, { x: it.x + 0.5 })
    expect(S().saved).toBe('pending')
    expect(await S().saveNow()).toBe(true)
    expect(S().saved).toBe('ok')
    const [back] = await loadProjects()
    expect(back.plan.items.find((i) => i.id === it.id)!.x).toBe(it.x + 0.5)
  })

  test('los proyectos salen del más reciente al más viejo', async () => {
    for (const [name, updatedAt] of [
      ['viejo', 1],
      ['nuevo', 3],
      ['medio', 2],
    ] as const) {
      const p = newProject('blank', name, empty, { updatedAt })
      disk.rows.set(p.id, p)
    }
    expect((await loadProjects()).map((p) => p.name)).toEqual(['nuevo', 'medio', 'viejo'])
  })

  test('sin espacio avisa, conserva lo anterior y lo reintenta después', async () => {
    const p = newProject('blank', 'uno', empty)
    S().openProject(p)
    await S().saveNow()
    disk.full = true
    S().patchProject({ name: 'dos' })
    expect(await S().saveNow()).toBe(false)
    expect(S().saved).toBe('error')
    expect(S().toast).toMatchObject({ bad: true })
    expect((disk.rows.get(p.id) as Project).name).toBe('uno')
    // se libera espacio y se guarda otro proyecto: el que falló también debe quedar escrito
    disk.full = false
    S().openProject(newProject('blank', 'otro', empty))
    expect(await S().saveNow()).toBe(true)
    expect((disk.rows.get(p.id) as Project).name).toBe('dos')
  })

  test('un proyecto borrado no revive con un guardado atrasado', async () => {
    const p = newProject('blank', 'borrar', empty)
    S().openProject(p)
    await S().saveNow()
    S().deleteProject(p.id)
    await S().saveNow()
    expect(await loadProjects()).toEqual([])
  })

  test('los proyectos de la versión anterior se pasan a la base nueva', async () => {
    localStorage.clear()
    const p = newProject('blank', 'de antes', empty)
    localStorage.setItem('habita.projects.v1', JSON.stringify([p]))
    expect(await loadProjects()).toEqual([p])
    expect(disk.rows.has(p.id)).toBe(true)
  })
})
