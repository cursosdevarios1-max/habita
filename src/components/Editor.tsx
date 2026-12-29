import {
  Box,
  Building2,
  ChevronDown,
  DoorOpen,
  Download,
  Eraser,
  Eye,
  EyeOff,
  Footprints,
  LayoutGrid,
  Minus,
  MousePointer2,
  PanelTop,
  Pencil,
  Play,
  Plus,
  Redo2,
  Ruler,
  Save,
  Scan,
  Search,
  Square,
  Trees,
  Undo2,
  Waves,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CATALOG, CATEGORIES, type Category } from '../lib/catalog'
import { keepStorage } from '../lib/db'
import { fmtArea, planBounds } from '../lib/geo'
import { useStore } from '../store'
import type { Tool, ViewMode } from '../types'
import { ItemSymbol, PlanArt } from './PlanArt'
import { PlanEditor } from './PlanEditor'
import { RightPanel } from './Panels'
import { glazePlan } from '../engine'
import { FinalRender } from './FinalRender'
import { levelsOf, Scene3D, upperFootprint } from './Scene3D'

const VIEWS: { id: ViewMode; name: string }[] = [
  { id: '3d', name: 'Vista 3D' },
  { id: 'plan', name: 'Plano' },
  { id: 'split', name: 'Plano + 3D' },
  { id: 'walk', name: 'Interior' },
  { id: 'exterior', name: 'Exterior' },
]

const TOOLS: { id: Tool; name: string; icon: typeof Box; key: string }[] = [
  { id: 'select', name: 'Mover', icon: MousePointer2, key: 'V' },
  { id: 'wall', name: 'Muro', icon: Pencil, key: 'M' },
  { id: 'room', name: 'Cuarto', icon: Square, key: 'C' },
  { id: 'door', name: 'Puerta', icon: DoorOpen, key: 'P' },
  { id: 'window', name: 'Ventana', icon: PanelTop, key: 'N' },
  { id: 'measure', name: 'Medir', icon: Ruler, key: 'D' },
  { id: 'erase', name: 'Borrar', icon: Eraser, key: 'B' },
]

function download(name: string, href: string) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
}

function exportPlanSvg(name: string) {
  const src = document.querySelector('.plan-svg') as SVGSVGElement | null
  if (!src) return
  const clone = src.cloneNode(true) as SVGSVGElement
  const a = Array.from(src.querySelectorAll('*'))
  const b = Array.from(clone.querySelectorAll('*'))
  const props = [
    'fill',
    'stroke',
    'stroke-width',
    'stroke-dasharray',
    'opacity',
    'fill-opacity',
    'stroke-opacity',
    'font-size',
    'font-family',
    'font-weight',
    'vector-effect',
    'stroke-linecap',
  ]
  a.forEach((el, i) => {
    const cs = getComputedStyle(el)
    const t = b[i] as SVGElement
    for (const p of props) t.style.setProperty(p, cs.getPropertyValue(p))
  })
  const r = src.getBoundingClientRect()
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(r.width))
  clone.setAttribute('height', String(r.height))
  clone.style.background = getComputedStyle(document.documentElement).getPropertyValue('--plan-bg') || '#fff'
  const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' })
  const url = URL.createObjectURL(blob)
  download(`${name}-plano.svg`, url)
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

const SAVE_HINT = {
  ok: 'Todo está guardado en este navegador',
  pending: 'Guardando…',
  error: 'Los últimos cambios no están guardados. Haz clic para reintentar.',
} as const

/** guardar a mano: avisa solo si de verdad quedó escrito */
async function saveLoud() {
  keepStorage()
  const st = useStore.getState()
  if (await st.saveNow()) st.notify('Proyecto guardado en este navegador.')
  else st.notify('Sigue sin caber o sin poder guardarse. Exporta el proyecto (JSON) para no perderlo.', true)
}

function TopBar() {
  const saved = useStore((s) => s.saved)
  const project = useStore((s) => s.project)!
  const view = useStore((s) => s.view)
  const past = useStore((s) => s.past.length)
  const future = useStore((s) => s.future.length)
  const report = useStore((s) => s.report)
  const { setView, undo, redo, patchProject, notify, setRightTab } = useStore.getState()
  const [menu, setMenu] = useState(false)
  const [final, setFinal] = useState(false)
  const slug = project.name.trim().replace(/\s+/g, '-').toLowerCase() || 'proyecto'
  const tone = report.empty ? '' : report.score >= 75 ? 'ok' : report.score >= 50 ? 'mid' : 'low'
  return (
    <header className="topbar">
      <div className="tb-left">
        <input
          className="proj-name"
          value={project.name}
          onChange={(e) => patchProject({ name: e.target.value })}
          spellCheck={false}
          aria-label="Nombre del proyecto"
        />
        <div className="hist">
          <button className="icon-btn" disabled={!past} onClick={undo} title="Deshacer (⌘Z)">
            <Undo2 size={17} />
          </button>
          <button className="icon-btn" disabled={!future} onClick={redo} title="Rehacer (⇧⌘Z)">
            <Redo2 size={17} />
          </button>
        </div>
      </div>
      <nav className="seg tabs">
        {VIEWS.map((v) => (
          <button key={v.id} className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)}>
            {v.name}
          </button>
        ))}
      </nav>
      <div className="tb-right">
        <button className={`score-pill ${tone}`} onClick={() => setRightTab('design')} title="Calificación del diseño">
          <i />
          {report.empty ? 'Sin calificar' : `${Math.round(report.score)} · ${report.grade}`}
        </button>
        <div className="menu-wrap">
          <button className="btn ghost" onClick={() => setMenu((m) => !m)}>
            <Download size={16} />
            Exportar
            <ChevronDown size={14} />
          </button>
          {menu && (
            <div className="menu" onMouseLeave={() => setMenu(false)}>
              {(view === 'plan' || view === 'split') && (
                <button
                  onClick={() => {
                    setMenu(false)
                    exportPlanSvg(slug)
                  }}
                >
                  Plano (SVG)
                </button>
              )}
              {view !== 'plan' && (
                <button
                  onClick={() => {
                    setMenu(false)
                    const c = document.querySelector('.scene-wrap canvas') as HTMLCanvasElement | null
                    if (c) download(`${slug}-${view === 'split' ? '3d' : view}.png`, c.toDataURL('image/png'))
                  }}
                >
                  Imagen de la vista 3D (PNG)
                </button>
              )}
              {view !== 'plan' && (
                <button
                  onClick={() => {
                    setMenu(false)
                    if ('gpu' in navigator) setFinal(true)
                    else notify('El render final necesita WebGPU: usa Chrome, Edge o Safari recientes.')
                  }}
                >
                  Render final con trazado de rayos
                </button>
              )}
              <button
                onClick={() => {
                  setMenu(false)
                  const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' })
                  const url = URL.createObjectURL(blob)
                  download(`${slug}.habita.json`, url)
                  setTimeout(() => URL.revokeObjectURL(url), 2000)
                }}
              >
                Proyecto (JSON)
              </button>
            </div>
          )}
        </div>
        <button className={`btn primary save-${saved}`} title={SAVE_HINT[saved]} onClick={() => void saveLoud()}>
          <Save size={16} />
          {saved === 'error' ? 'Sin guardar' : 'Guardar'}
        </button>
      </div>
      {final && view !== 'plan' && <FinalRender name={slug} onClose={() => setFinal(false)} />}
    </header>
  )
}

function Library() {
  const [cat, setCat] = useState<Category | 'Todo'>('Todo')
  const [q, setQ] = useState('')
  const addItem = useStore.getState().addItem
  const list = useMemo(() => {
    const s = q.trim().toLowerCase()
    return CATALOG.filter((c) => (cat === 'Todo' || c.cat === cat) && (!s || c.name.toLowerCase().includes(s)))
  }, [cat, q])
  return (
    <section className="panel library">
      <header className="panel-h">
        <LayoutGrid size={16} />
        <h3>Biblioteca</h3>
        <small>{list.length}</small>
      </header>
      <label className="search">
        <Search size={15} />
        <input placeholder="Buscar mueble…" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="chips scroll-x">
        {(['Todo', ...CATEGORIES] as const).map((c) => (
          <button key={c} className={`chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="lib-grid">
        {list.map((c) => {
          const m = Math.max(c.w, c.d)
          return (
            <button
              key={c.kind}
              className="lib-item"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('text/habita-kind', c.kind)
                e.dataTransfer.effectAllowed = 'copy'
              }}
              onClick={() => addItem(c.kind)}
              title={`Agregar ${c.name} (${c.w} × ${c.d} m)`}
            >
              <svg viewBox={`${-m / 2 - 0.08} ${-m / 2 - 0.08} ${m + 0.16} ${m + 0.16}`} className="pl-item lib-art">
                <ItemSymbol kind={c.kind} w={c.w} d={c.d} />
              </svg>
              <span>{c.name}</span>
              <small>
                {c.w} × {c.d}
              </small>
            </button>
          )
        })}
        {!list.length && <p className="muted pad">Nada con ese nombre.</p>}
      </div>
    </section>
  )
}

function ToolsPanel() {
  const tool = useStore((s) => s.tool)
  const setTool = useStore.getState().setTool
  return (
    <section className="panel tools">
      <header className="panel-h">
        <Pencil size={16} />
        <h3>Dibujo</h3>
      </header>
      <div className="tool-grid">
        {TOOLS.map((t) => (
          <button key={t.id} className={`tool ${tool === t.id ? 'on' : ''}`} onClick={() => setTool(t.id)} title={`${t.name} (${t.key})`}>
            <t.icon size={18} />
            <span>{t.name}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

function ViewModePanel() {
  const cam = useStore((s) => s.camCmd.preset)
  const view = useStore((s) => s.view)
  const camera = useStore.getState().camera
  const opts = [
    { id: 'iso', name: '3D', d: 'M4 9l8-4 8 4v8l-8 4-8-4z M4 9l8 4 8-4 M12 13v8' },
    { id: 'top', name: 'Planta', d: 'M5 5h14v14H5z M5 12h8 M13 5v14' },
    { id: 'front', name: 'Frente', d: 'M3 19h18 M5 19V9l7-4 7 4v10 M10 19v-5h4v5' },
    { id: 'side', name: 'Lado', d: 'M3 19h18 M6 19V8h9v11 M15 12h4v7' },
  ]
  return (
    <section className="panel viewmode">
      <header className="panel-h">
        <Box size={16} />
        <h3>{view === 'exterior' ? 'Vista exterior' : 'Modo de vista'}</h3>
      </header>
      <div className="vm-row">
        {opts.map((o) => (
          <button key={o.id} className={`vm ${cam === o.id ? 'on' : ''}`} onClick={() => camera(o.id)}>
            <svg viewBox="0 0 24 24" width="30" height="30">
              <path d={o.d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
            </svg>
            <span>{o.name}</span>
          </button>
        ))}
      </div>
    </section>
  )
}

function WalkHud() {
  const project = useStore((s) => s.project)!
  const rooms = useStore((s) => s.rooms)
  const walk = useStore((s) => s.walk)
  const tourMode = useStore((s) => s.tourMode)
  const { startTour, teleport } = useStore.getState()
  const b = planBounds(project.plan, 0.5)
  const svg = useRef<SVGSVGElement>(null)
  return (
    <>
      <section className="panel walk-map">
        <header className="panel-h">
          <Footprints size={16} />
          <h3>Recorrido</h3>
          <small>{walk.room}</small>
        </header>
        <div
          className="minimap"
          onClick={(e) => {
            const el = e.currentTarget.querySelector('svg')!
            const pt = (el as SVGSVGElement).createSVGPoint()
            pt.x = e.clientX
            pt.y = e.clientY
            const m = (el as SVGSVGElement).getScreenCTM()
            if (!m) return
            const p = pt.matrixTransform(m.inverse())
            teleport(p.x, p.y)
          }}
        >
          <PlanArt plan={project.plan} rooms={rooms} />
          <svg ref={svg} viewBox={`${b.x0} ${b.y0} ${b.w} ${b.h}`} className="minimap-pos" preserveAspectRatio="xMidYMid meet">
            <g transform={`translate(${walk.x} ${walk.y}) rotate(${(walk.yaw * 180) / Math.PI})`}>
              <path
                d={`M 0 0 L ${b.w * 0.16} ${-b.w * 0.09} A ${b.w * 0.2} ${b.w * 0.2} 0 0 1 ${b.w * 0.16} ${b.w * 0.09} Z`}
                className="cone"
              />
              <circle r={Math.max(b.w, b.h) * 0.022} className="dot" />
            </g>
          </svg>
        </div>
        <button className="btn primary wide" onClick={startTour}>
          {walk.touring ? (
            <>
              <Square size={14} />
              Detener recorrido
            </>
          ) : (
            <>
              <Play size={15} />
              Recorrido automático
            </>
          )}
        </button>
        <div className="seg full tour-mode">
          <button className={tourMode === 'walk' ? 'on' : ''} onClick={() => useStore.setState({ tourMode: 'walk' })}>
            Caminando
          </button>
          <button
            className={tourMode === 'cuts' ? 'on' : ''}
            title="Sin movimiento de cámara: cada cuarto aparece con un fundido"
            onClick={() => useStore.setState({ tourMode: 'cuts' })}
          >
            Cuarto por cuarto
          </button>
        </div>
        <p className="muted small">Clic en el mapa para saltar a un punto.</p>
      </section>
      <div className="walk-keys">
        <kbd>W</kbd>
        <kbd>A</kbd>
        <kbd>S</kbd>
        <kbd>D</kbd> caminar · arrastra para mirar · <kbd>Q</kbd>
        <kbd>E</kbd> girar · <kbd>⇧</kbd> correr
      </div>
    </>
  )
}

function SummaryCard() {
  const project = useStore((s) => s.project)!
  const rooms = useStore((s) => s.rooms)
  const setRightTab = useStore.getState().setRightTab
  const area = rooms.reduce((s, r) => s + r.area, 0)
  return (
    <button className="panel summary" onClick={() => setRightTab('project')}>
      <div className="thumb">
        <PlanArt plan={project.plan} rooms={rooms} pad={0.3} />
      </div>
      <div>
        <b>{project.name}</b>
        <span>
          {rooms.length ? `${fmtArea(area)} · ${rooms.length} ${rooms.length === 1 ? 'espacio' : 'espacios'}` : 'Dibuja muros para empezar'}
        </span>
      </div>
    </button>
  )
}

function ZoomPill() {
  const clean = useStore((s) => s.clean)
  const view = useStore((s) => s.view)
  const camera = useStore.getState().camera
  return (
    <div className="zoom-col">
      <button onClick={() => camera('zin')} title="Acercar">
        <Plus size={17} />
      </button>
      <button onClick={() => camera('zout')} title="Alejar">
        <Minus size={17} />
      </button>
      <button onClick={() => camera('iso')} title="Centrar">
        <Scan size={16} />
      </button>
      {view !== 'split' && (
        <button
          className={clean ? 'on' : ''}
          onClick={() => useStore.setState({ clean: !clean })}
          title={clean ? 'Mostrar paneles (H)' : 'Ocultar paneles y ver solo la casa (H)'}
        >
          {clean ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      )}
    </div>
  )
}

export function Editor() {
  const view = useStore((s) => s.view)
  const hasWalls = useStore((s) => s.project!.plan.walls.length > 0)
  const garden = useStore((s) => s.scene.garden)
  const pool = useStore((s) => s.scene.pool)
  const backdrop = useStore((s) => s.scene.backdrop)
  const split = view === 'split'
  const clean = useStore((s) => s.clean)
  const levels = useStore((s) => levelsOf(s.project!))
  const canUpper = useStore((s) => !!upperFootprint(s.project!.plan, s.rooms))
  const glaze = () => {
    const st = useStore.getState()
    const r = glazePlan(st.project!.plan)
    if (!r.changed) return st.notify('No hay ventanas de sala o recámara que convertir.')
    st.setPlan({ openings: r.plan.openings })
    st.notify(
      `${r.changed} ${r.changed === 1 ? 'ventana ahora es ventanal' : 'ventanas ahora son ventanales'} de piso a techo. ⌘Z lo deshace.`,
    )
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      const st = useStore.getState()
      const mod = e.metaKey || e.ctrlKey
      const k = e.key.toLowerCase()
      if (mod && k === 'z') {
        e.preventDefault()
        return e.shiftKey ? st.redo() : st.undo()
      }
      if (mod && k === 'y') {
        e.preventDefault()
        return st.redo()
      }
      if (mod && k === 'd') {
        e.preventDefault()
        return st.duplicateSelected()
      }
      if (mod && k === 's') {
        e.preventDefault()
        void saveLoud()
        return
      }
      if (mod) return
      if (st.view === 'walk') return
      if (k === 'h' && (st.view === '3d' || st.view === 'exterior')) return useStore.setState({ clean: !st.clean })
      if (k === 'delete' || k === 'backspace') return st.removeSelected()
      if (k === 'escape') {
        st.select(null)
        if (st.tool !== 'select') st.setTool('select')
        return
      }
      if (k === 'r') return st.rotateSelected(e.shiftKey ? 15 : 90)
      if (st.selection?.type === 'item' && k.startsWith('arrow')) {
        e.preventDefault()
        const it = st.project!.plan.items.find((i) => i.id === st.selection!.id)
        if (!it) return
        const step = e.shiftKey ? 0.25 : 0.05
        const dx = k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0
        const dy = k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0
        return st.updateItem(it.id, { x: it.x + dx, y: it.y + dy })
      }
      if (st.view === 'plan' || st.view === 'split') {
        const t = TOOLS.find((x) => x.key.toLowerCase() === k)
        if (t) st.setTool(t.id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <main className={`editor view-${view} ${clean && (view === '3d' || view === 'exterior') ? 'clean' : ''}`}>
      <div className={`stage ${split ? 'split' : ''}`}>
        {(view === 'plan' || split) && (
          <div className="pane" key="plan">
            <PlanEditor compact={split} />
          </div>
        )}
        {view !== 'plan' && (
          <div className="pane" key="scene">
            <Scene3D compact={split} />
            {split && <ZoomPill />}
          </div>
        )}
      </div>
      <TopBar />
      <aside className="col-left">
        {(view === 'plan' || split) && <ToolsPanel />}
        {(view === '3d' || view === 'exterior') && <ViewModePanel />}
        {(view === 'plan' || view === '3d' || split) && <Library />}
        {view === 'walk' && <WalkHud />}
        {view === 'exterior' && (
          <section className="panel ext-opts">
            <button className={`toggle-row ${garden ? 'on' : ''}`} onClick={() => useStore.getState().setScene({ garden: !garden })}>
              <Trees size={17} />
              <span>Jardín y terrazas</span>
              <i className="switch" />
            </button>
            <button
              className={`toggle-row ${pool && garden ? 'on' : ''}`}
              disabled={!garden}
              onClick={() => useStore.getState().setScene({ pool: !pool })}
            >
              <Waves size={17} />
              <span>Alberca</span>
              <i className="switch" />
            </button>
            <div className="seg full">
              <button className={backdrop === 'studio' ? 'on' : ''} onClick={() => useStore.getState().setScene({ backdrop: 'studio' })}>
                Maqueta
              </button>
              <button className={backdrop === 'sky' ? 'on' : ''} onClick={() => useStore.getState().setScene({ backdrop: 'sky' })}>
                Con cielo
              </button>
            </div>
          </section>
        )}
        {view === 'exterior' && (
          <section className="panel ext-opts">
            <header className="panel-h flush">
              <Building2 size={16} />
              <h3>Volumen</h3>
            </header>
            <div className="seg full">
              <button className={levels === 1 ? 'on' : ''} onClick={() => useStore.getState().patchProject({ levels: 1 })}>
                1 nivel
              </button>
              <button
                className={levels === 2 ? 'on' : ''}
                disabled={!canUpper}
                onClick={() => useStore.getState().patchProject({ levels: 2 })}
              >
                2 niveles
              </button>
            </div>
            <p className="muted small">
              {canUpper
                ? 'El segundo nivel es un volumen exterior: el plano y la calificación siguen siendo de una planta.'
                : 'Esta planta es muy chica o irregular para montarle un segundo nivel.'}
            </p>
            <button className="btn soft wide" onClick={glaze}>
              <PanelTop size={16} />
              Ventanales de piso a techo
            </button>
          </section>
        )}
      </aside>
      {(view === '3d' || view === 'exterior') && <ZoomPill />}
      <RightPanel />
      {view !== 'walk' && <SummaryCard />}
      {!hasWalls && view !== 'plan' && !split && (
        <div className="empty-3d">
          <h2>Aún no hay muros</h2>
          <p>
            Ve a <b>Plano</b> y dibuja un cuarto para verlo aquí en 3D.
          </p>
          <button
            className="btn primary"
            onClick={() => {
              useStore.getState().setView('plan')
              useStore.getState().setTool('room')
            }}
          >
            Dibujar un cuarto
          </button>
        </div>
      )}
    </main>
  )
}
