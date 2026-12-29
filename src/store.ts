import { create } from 'zustand'
import { detectRooms, evaluate, EMPTY_REPORT } from './engine'
import { removeProject, saveError, saveProject } from './lib/db'
import { log } from './lib/diag'
import { makeItem } from './lib/builders'
import { defaultMain, styleOf } from './lib/catalog'
import { planBounds, snapItemToWalls, uid } from './lib/geo'
import type { Item, Plan, Project, Report, Room, Selection, Tool, ViewMode } from './types'

export type Theme = 'dark' | 'light'
export type SceneSettings = {
  time: 'day' | 'sunset' | 'night'
  intensity: number
  rotation: number
  furniture: boolean
  labels: boolean
  dims: boolean
  garden: boolean
  lights: boolean
  walls: 'auto' | 'full' | 'low'
  /** sombreado de contacto y reflejos; se puede apagar en equipos lentos */
  quality: boolean
  /** fondo de la vista exterior */
  backdrop: 'studio' | 'sky'
  pool: boolean
  /** texturas, cielo y muebles reales (Poly Haven); apagado queda todo generado */
  real: boolean
  /** luz rebotada en interiores (rejilla de sondas); cuesta un horneado corto al cambiar la escena */
  bounce: boolean
  /** cuadros sobre los muros */
  decor: boolean
}

type Screen = 'home' | 'wizard' | 'editor'

type State = {
  theme: Theme
  screen: Screen
  projects: Project[]
  project: Project | null
  rooms: Room[]
  report: Report
  view: ViewMode
  tool: Tool
  selection: Selection
  past: Plan[]
  future: Plan[]
  scene: SceneSettings
  highlight: string[]
  camCmd: { preset: string; n: number }
  walk: { x: number; y: number; yaw: number; room: string; touring: boolean }
  tourCmd: number
  /** caminando, o de cuarto en cuarto con un fundido */
  tourMode: 'walk' | 'cuts'
  /** paneles ocultos: solo la casa */
  clean: boolean
  tp: { x: number; y: number; n: number }
  rightTab: 'design' | 'props' | 'scene' | 'project'
  toast: { msg: string; n: number; bad?: boolean } | null
  /** en qué va el guardado del proyecto abierto */
  saved: 'ok' | 'pending' | 'error'

  setTheme: (t: Theme) => void
  go: (s: Screen) => void
  openProject: (p: Project) => void
  closeProject: () => void
  deleteProject: (id: string) => void
  patchProject: (p: Partial<Project>) => void
  setPlan: (patch: Partial<Plan>, commit?: boolean) => void
  beginChange: () => void
  undo: () => void
  redo: () => void
  select: (s: Selection) => void
  setTool: (t: Tool) => void
  setView: (v: ViewMode) => void
  setScene: (p: Partial<SceneSettings>) => void
  addItem: (kind: string, at?: { x: number; y: number }, over?: Partial<Item>) => void
  updateItem: (id: string, patch: Partial<Item>, commit?: boolean) => void
  removeSelected: () => void
  duplicateSelected: () => void
  rotateSelected: (deg: number) => void
  setHighlight: (ids: string[]) => void
  camera: (preset: string) => void
  setWalk: (w: Partial<State['walk']>) => void
  startTour: () => void
  teleport: (x: number, y: number) => void
  setRightTab: (t: State['rightTab']) => void
  notify: (msg: string, bad?: boolean) => void
  /** escribe el proyecto; resuelve si quedó guardado */
  saveNow: () => Promise<boolean>
}

const LS_THEME = 'habita.theme'

const initialTheme = ((): Theme => {
  const t = localStorage.getItem(LS_THEME)
  return t === 'light' || t === 'dark' ? t : 'dark'
})()

const sceneFor = (theme: Theme): SceneSettings => ({
  time: theme === 'dark' ? 'sunset' : 'day',
  intensity: 0.75,
  rotation: 140,
  furniture: true,
  labels: true,
  dims: true,
  garden: true,
  lights: true,
  walls: 'auto',
  quality: true,
  backdrop: theme === 'dark' ? 'studio' : 'sky',
  pool: true,
  real: true,
  bounce: true,
  decor: true,
})

function derive(plan: Plan, uses: string[], prevRooms?: Room[], prevPlan?: Plan) {
  const rooms = prevPlan && prevRooms && prevPlan.walls === plan.walls && prevPlan.labels === plan.labels ? prevRooms : detectRooms(plan)
  const report = plan.items.length || plan.walls.length ? evaluate(plan, uses) : EMPTY_REPORT
  return { rooms, report }
}

let saveTimer: number | undefined
/** proyectos que no se pudieron escribir: se reintentan con cada guardado, aunque ya no estén abiertos */
const failed = new Set<string>()

export const useStore = create<State>((set, get) => {
  const scheduleSave = () => {
    window.clearTimeout(saveTimer)
    if (get().saved === 'ok') set({ saved: 'pending' })
    saveTimer = window.setTimeout(() => void get().saveNow(), 700)
  }
  const applyPlan = (plan: Plan, extra: Partial<State> = {}) => {
    const st = get()
    if (!st.project) return
    const d = derive(plan, st.project.uses, st.rooms, st.project.plan)
    set({ project: { ...st.project, plan, updatedAt: Date.now() }, ...d, ...extra })
    scheduleSave()
  }
  return {
    theme: initialTheme,
    screen: 'home',
    projects: [],
    project: null,
    rooms: [],
    report: EMPTY_REPORT,
    view: '3d',
    tool: 'select',
    selection: null,
    past: [],
    future: [],
    scene: sceneFor(initialTheme),
    highlight: [],
    camCmd: { preset: 'iso', n: 0 },
    walk: { x: 0, y: 0, yaw: 0, room: '', touring: false },
    tourCmd: 0,
    clean: false,
    tourMode: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'cuts' : 'walk',
    tp: { x: 0, y: 0, n: 0 },
    rightTab: 'design',
    toast: null,
    saved: 'ok',

    setTheme: (theme) => {
      localStorage.setItem(LS_THEME, theme)
      set((s) => ({
        theme,
        scene: { ...s.scene, time: theme === 'dark' ? 'sunset' : 'day', backdrop: theme === 'dark' ? 'studio' : 'sky' },
      }))
    },
    go: (screen) => set({ screen }),
    openProject: (p) => {
      const d = derive(p.plan, p.uses)
      const exists = get().projects.some((x) => x.id === p.id)
      const projects = exists ? get().projects : [p, ...get().projects]
      set({
        tp: { x: 0, y: 0, n: 0 }, // el salto del minimapa pertenece al plano anterior
        project: p,
        ...d,
        projects,
        screen: 'editor',
        selection: null,
        past: [],
        future: [],
        tool: 'select',
        view: p.plan.walls.length ? '3d' : 'plan',
        camCmd: { preset: 'iso', n: get().camCmd.n + 1 },
        rightTab: 'design',
        saved: failed.size ? 'error' : 'ok',
      })
      if (!exists) void get().saveNow()
    },
    closeProject: () => {
      void get().saveNow()
      set({ project: null, screen: 'home', selection: null })
    },
    deleteProject: (id) => {
      const projects = get().projects.filter((p) => p.id !== id)
      set({ projects })
      removeProject(id).catch((e) => {
        log('guardado: error al borrar', { msg: String(e) })
        get().notify('No se pudo borrar del navegador; puede reaparecer al recargar.', true)
      })
    },
    patchProject: (patch) => {
      const st = get()
      if (!st.project) return
      const project = { ...st.project, ...patch, updatedAt: Date.now() }
      const d = patch.uses || patch.plan ? derive(project.plan, project.uses) : {}
      set({ project, ...d })
      scheduleSave()
    },
    setPlan: (patch, commit = true) => {
      const st = get()
      if (!st.project) return
      const plan = { ...st.project.plan, ...patch }
      applyPlan(plan, commit ? { past: [...st.past.slice(-60), st.project.plan], future: [] } : {})
    },
    beginChange: () => {
      const st = get()
      if (st.project) set({ past: [...st.past.slice(-60), st.project.plan], future: [] })
    },
    undo: () => {
      const st = get()
      if (!st.project || !st.past.length) return
      const prev = st.past[st.past.length - 1]
      applyPlan(prev, { past: st.past.slice(0, -1), future: [st.project.plan, ...st.future], selection: null })
    },
    redo: () => {
      const st = get()
      if (!st.project || !st.future.length) return
      const next = st.future[0]
      applyPlan(next, { past: [...st.past, st.project.plan], future: st.future.slice(1), selection: null })
    },
    select: (selection) => set((s) => ({ selection, rightTab: selection ? 'props' : s.rightTab === 'props' ? 'design' : s.rightTab })),
    setTool: (tool) => set({ tool, selection: null }),
    setView: (view) => set({ view, tool: 'select' }),
    setScene: (p) => set((s) => ({ scene: { ...s.scene, ...p } })),
    addItem: (kind, at, over) => {
      const st = get()
      if (!st.project) return
      const plan = st.project.plan
      let pos = at
      if (!pos) {
        const sel = st.selection?.type === 'room' ? st.rooms.find((r) => r.id === st.selection!.id) : null
        const room = sel ?? [...st.rooms].sort((a, b) => b.area - a.area)[0]
        const b = planBounds(plan)
        pos = room ? { x: room.cx, y: room.cy } : { x: b.cx, y: b.cy }
        // evita apilar muebles nuevos exactamente encima
        const n = plan.items.filter((i) => Math.abs(i.x - pos!.x) < 0.05 && Math.abs(i.y - pos!.y) < 0.05).length
        pos = { x: pos.x + n * 0.25, y: pos.y + n * 0.25 }
      }
      const st2 = styleOf(st.project.style)
      const it = makeItem(kind, { x: pos.x, y: pos.y, ...over })
      void defaultMain(kind, st2.palette)
      get().setPlan({ items: [...plan.items, it] })
      // vuelve a Mover: con Borrar activo, el siguiente clic eliminaría el mueble recién puesto
      set({ selection: { type: 'item', id: it.id }, rightTab: 'props', tool: 'select' })
    },
    updateItem: (id, patch, commit = true) => {
      const st = get()
      if (!st.project) return
      get().setPlan({ items: st.project.plan.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }, commit)
    },
    removeSelected: () => {
      const st = get()
      const sel = st.selection
      if (!st.project || !sel) return
      const plan = st.project.plan
      if (sel.type === 'item') get().setPlan({ items: plan.items.filter((i) => i.id !== sel.id) })
      else if (sel.type === 'opening') get().setPlan({ openings: plan.openings.filter((o) => o.id !== sel.id) })
      else if (sel.type === 'wall')
        get().setPlan({ walls: plan.walls.filter((w) => w.id !== sel.id), openings: plan.openings.filter((o) => o.wall !== sel.id) })
      else return
      set({ selection: null, rightTab: 'design' })
    },
    duplicateSelected: () => {
      const st = get()
      const sel = st.selection
      if (!st.project || sel?.type !== 'item') return
      const src = st.project.plan.items.find((i) => i.id === sel.id)
      if (!src) return
      const copy = { ...src, id: uid('it'), x: src.x + 0.4, y: src.y + 0.4 }
      get().setPlan({ items: [...st.project.plan.items, copy] })
      set({ selection: { type: 'item', id: copy.id } })
    },
    rotateSelected: (deg) => {
      const st = get()
      const sel = st.selection
      if (!st.project || sel?.type !== 'item') return
      const src = st.project.plan.items.find((i) => i.id === sel.id)
      if (!src) return
      const rot = (((src.rot + deg) % 360) + 360) % 360
      const next = snapItemToWalls({ ...src, rot }, st.project.plan)
      get().updateItem(src.id, { rot, x: next.x, y: next.y })
    },
    setHighlight: (highlight) => set({ highlight }),
    camera: (preset) => set((s) => ({ camCmd: { preset, n: s.camCmd.n + 1 } })),
    setWalk: (w) => set((s) => ({ walk: { ...s.walk, ...w } })),
    startTour: () => set((s) => ({ tourCmd: s.tourCmd + 1 })),
    teleport: (x, y) => set((s) => ({ tp: { x, y, n: s.tp.n + 1 } })),
    setRightTab: (rightTab) => set({ rightTab }),
    notify: (msg, bad) => set((s) => ({ toast: { msg, bad, n: (s.toast?.n ?? 0) + 1 } })),
    saveNow: async () => {
      window.clearTimeout(saveTimer)
      const st = get()
      const p = st.project
      if (!p) return true
      if (st.projects[0] !== p) set({ projects: [p, ...st.projects.filter((x) => x.id !== p.id)] })
      try {
        await saveProject(p)
        failed.delete(p.id)
        for (const id of [...failed]) {
          const q = get().projects.find((x) => x.id === id)
          if (q) await saveProject(q)
          failed.delete(id)
        }
        // si mientras tanto hubo otro cambio, ese ya tiene su propio guardado en camino
        if (get().project === p || !get().project) set({ saved: 'ok' })
        return true
      } catch (e) {
        log('guardado: error', { msg: String(e) })
        failed.add(p.id)
        if (get().saved !== 'error') get().notify(saveError(e), true)
        set({ saved: 'error' })
        return false
      }
    },
  }
})

export const useProject = () => useStore((s) => s.project)!
export const usePlan = () => useStore((s) => s.project!.plan)

// al cerrar u ocultar la pestaña no se espera al guardado diferido
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && useStore.getState().saved !== 'ok') void useStore.getState().saveNow()
})
window.addEventListener('beforeunload', (e) => {
  if (useStore.getState().saved === 'error') e.preventDefault()
})

// acceso desde la consola del navegador durante el desarrollo
if (import.meta.env.DEV) (window as unknown as { __habita: typeof useStore }).__habita = useStore
