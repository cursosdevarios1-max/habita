import {
  CircleCheck,
  CircleX,
  Copy,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Lightbulb,
  RotateCcw,
  RotateCw,
  Ruler,
  Sparkles,
  Sun,
  Sunset,
  Moon,
  Trash2,
  TriangleAlert,
  Wand2,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { detectWalls } from '../engine'
import { furnish, furnitureForRoomType, orientDoors, rearrangeRoom } from '../lib/builders'
import { FLOORS, ROOM_TYPES, STYLES, USES, WALL_COLORS, styleOf } from '../lib/catalog'
import { inDatabase, storageUse } from '../lib/db'
import { diagText } from '../lib/diag'
import { fmtArea, pointInPoly, uid, wallDir, wallLen } from '../lib/geo'
import { loadImage } from '../lib/image'
import { useStore } from '../store'
import type { Issue, Opening, OpeningKind } from '../types'

function Num({
  label,
  value,
  onChange,
  step = 0.05,
  min = 0,
  max = 100,
  unit = 'm',
}: {
  label: string
  value: number
  onChange: (v: number) => void
  step?: number
  min?: number
  max?: number
  unit?: string
}) {
  const [txt, setTxt] = useState<string | null>(null)
  return (
    <label className="num">
      <span>{label}</span>
      <div>
        <input
          type="number"
          step={step}
          min={min}
          max={max}
          value={txt ?? String(Math.round(value * 100) / 100)}
          onChange={(e) => {
            setTxt(e.target.value)
            const v = parseFloat(e.target.value)
            if (!isNaN(v) && v >= min && v <= max) onChange(v)
          }}
          onBlur={() => setTxt(null)}
        />
        {unit && <em>{unit}</em>}
      </div>
    </label>
  )
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={`row-toggle ${on ? 'on' : ''}`} onClick={() => onChange(!on)} role="switch" aria-checked={on}>
      <span>{label}</span>
      <i className="switch" />
    </button>
  )
}

function Section({ title, icon, children, right }: { title: string; icon?: ReactNode; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="sec">
      <header>
        {icon}
        <h4>{title}</h4>
        {right}
      </header>
      {children}
    </section>
  )
}

const SEV_ICON: Record<string, ReactNode> = {
  bad: <CircleX size={16} />,
  warn: <TriangleAlert size={16} />,
  tip: <Lightbulb size={16} />,
  good: <CircleCheck size={16} />,
}

function IssueRow({ i }: { i: Issue }) {
  const { setHighlight, select } = useStore.getState()
  return (
    <li
      className={`issue ${i.sev}`}
      onMouseEnter={() => setHighlight(i.items)}
      onMouseLeave={() => setHighlight([])}
      onClick={() => i.items[0] && select({ type: 'item', id: i.items[0] })}
    >
      {SEV_ICON[i.sev]}
      <div>
        <b>{i.msg}</b>
        {i.tip && <p>{i.tip}</p>}
      </div>
    </li>
  )
}

function DesignTab() {
  const report = useStore((s) => s.report)
  const rooms = useStore((s) => s.rooms)
  const selection = useStore((s) => s.selection)
  const plan = useStore((s) => s.project!.plan)
  const seed = useRef(0)
  const { setPlan, notify } = useStore.getState()
  const score = Math.round(report.score)
  const C = 2 * Math.PI * 34
  const tone = report.empty ? 'none' : score >= 75 ? 'ok' : score >= 50 ? 'mid' : 'low'
  const problems = report.issues.filter((i) => i.sev === 'bad' || i.sev === 'warn')
  const tips = report.issues.filter((i) => i.sev === 'tip')
  // el piso libre ya se ve en «Por espacio»: aquí van primero los aciertos concretos
  const goods = report.issues
    .filter((i) => i.sev === 'good')
    .sort((a, b) => Number(a.msg.includes('piso libre')) - Number(b.msg.includes('piso libre')))
  const [allGoods, setAllGoods] = useState(false)
  const target =
    (selection?.type === 'room' && rooms.find((r) => r.id === selection.id)) ||
    rooms.find((r) => problems.some((p) => p.room === r.id)) ||
    [...rooms].sort((a, b) => b.area - a.area).find((r) => plan.items.some((i) => pointInPoly({ x: i.x, y: i.y }, r.poly)))
  return (
    <div className="tab-body">
      <div className={`score-card ${tone}`}>
        <svg viewBox="0 0 80 80" width="84" height="84">
          <circle cx="40" cy="40" r="34" className="ring-bg" />
          <circle
            cx="40"
            cy="40"
            r="34"
            className="ring"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - (report.empty ? 0 : score / 100))}
            transform="rotate(-90 40 40)"
          />
          <text x="40" y="46" textAnchor="middle">
            {report.empty ? '—' : score}
          </text>
        </svg>
        <div>
          <b>{report.grade}</b>
          <p>
            {report.empty
              ? 'Agrega muebles y te digo qué tan bien funciona la distribución.'
              : `${problems.length} ${problems.length === 1 ? 'problema' : 'problemas'} · ${Math.round(report.free * 100)}% de piso libre`}
          </p>
        </div>
      </div>
      {target && (
        <button
          className="btn soft wide"
          onClick={() => {
            seed.current = (seed.current + 1) % 6
            const next = rearrangeRoom(plan, target, seed.current)
            setPlan({ items: next.items })
            notify(`Reacomodé ${target.name}. Usa ⌘Z si preferías el anterior.`)
          }}
        >
          <Wand2 size={16} />
          Reacomodar {target.name}
        </button>
      )}
      {report.rooms.filter((r) => r.items > 0).length > 1 && (
        <Section title="Por espacio">
          <ul className="room-scores">
            {report.rooms
              .filter((r) => r.items > 0)
              .map((r) => (
                <li key={r.id} onClick={() => useStore.getState().select({ type: 'room', id: r.id })}>
                  <span>{r.name}</span>
                  <div className="bar">
                    <i style={{ width: `${r.score}%` }} className={r.score >= 75 ? 'ok' : r.score >= 50 ? 'mid' : 'low'} />
                  </div>
                  <b>{Math.round(r.score)}</b>
                </li>
              ))}
          </ul>
        </Section>
      )}
      {problems.length > 0 && (
        <Section title="Por corregir" right={<small>{problems.length}</small>}>
          <ul className="issues">
            {problems.map((i, k) => (
              <IssueRow key={k} i={i} />
            ))}
          </ul>
        </Section>
      )}
      {tips.length > 0 && (
        <Section title="Sugerencias" right={<small>{tips.length}</small>}>
          <ul className="issues">
            {tips.map((i, k) => (
              <IssueRow key={k} i={i} />
            ))}
          </ul>
        </Section>
      )}
      {goods.length > 0 && (
        <Section title="Lo que funciona" right={<small>{goods.length}</small>}>
          <ul className="issues">
            {(allGoods ? goods : goods.slice(0, 3)).map((i, k) => (
              <IssueRow key={k} i={i} />
            ))}
          </ul>
          {goods.length > 3 && (
            <button className="btn ghost wide small" onClick={() => setAllGoods((v) => !v)}>
              {allGoods ? 'Ver menos' : `Ver los ${goods.length}`}
            </button>
          )}
        </Section>
      )}
    </div>
  )
}

function PropsTab() {
  const selection = useStore((s) => s.selection)
  const project = useStore((s) => s.project)!
  const rooms = useStore((s) => s.rooms)
  const plan = project.plan
  const { updateItem, setPlan, removeSelected, duplicateSelected, rotateSelected, notify } = useStore.getState()
  const pal = styleOf(project.style).palette
  if (!selection) {
    return (
      <div className="tab-body">
        <div className="empty-hint">
          <Sparkles size={20} />
          <p>Selecciona un mueble, muro, puerta o cuarto para editar sus medidas.</p>
          <p className="muted small">
            Arrastra para mover · <kbd>R</kbd> gira 90° · <kbd>⌫</kbd> elimina · <kbd>Alt</kbd> mueve sin ajuste
          </p>
        </div>
      </div>
    )
  }
  if (selection.type === 'item') {
    const it = plan.items.find((i) => i.id === selection.id)
    if (!it) return null
    const swatches = [pal.fabric, pal.wood, pal.woodDark, pal.accent, '#f1efe9', '#2f3136', '#7d8fa3', '#9db7a0', '#c9736b', '#d9b45a']
    return (
      <div className="tab-body">
        <Section title="Mueble">
          <label className="field">
            <span>Nombre</span>
            <input value={it.name} onChange={(e) => updateItem(it.id, { name: e.target.value })} />
          </label>
          <div className="grid3">
            <Num label="Ancho" value={it.w} min={0.2} max={8} onChange={(v) => updateItem(it.id, { w: v })} />
            <Num label="Fondo" value={it.d} min={0.2} max={8} onChange={(v) => updateItem(it.id, { d: v })} />
            <Num label="Alto" value={it.h} min={0.01} max={3} onChange={(v) => updateItem(it.id, { h: v })} />
          </div>
          <div className="grid3">
            <Num label="X" value={it.x} min={-200} max={200} onChange={(v) => updateItem(it.id, { x: v })} />
            <Num label="Y" value={it.y} min={-200} max={200} onChange={(v) => updateItem(it.id, { y: v })} />
            <Num label="Giro" value={it.rot} min={0} max={359} step={15} unit="°" onChange={(v) => updateItem(it.id, { rot: v })} />
          </div>
        </Section>
        <Section title="Color">
          <div className="swatches">
            <button
              className={`sw auto ${!it.color ? 'on' : ''}`}
              onClick={() => updateItem(it.id, { color: undefined })}
              title="Según el estilo"
            >
              A
            </button>
            {swatches.map((c) => (
              <button
                key={c}
                className={`sw ${it.color === c ? 'on' : ''}`}
                style={{ background: c }}
                onClick={() => updateItem(it.id, { color: c })}
                aria-label={c}
              />
            ))}
            <label className="sw pick" title="Otro color">
              <input type="color" value={it.color ?? pal.fabric} onChange={(e) => updateItem(it.id, { color: e.target.value })} />
            </label>
          </div>
        </Section>
        <div className="actions">
          <button className="btn ghost" onClick={() => rotateSelected(-90)}>
            <RotateCcw size={15} />
            -90°
          </button>
          <button className="btn ghost" onClick={() => rotateSelected(90)}>
            <RotateCw size={15} />
            90°
          </button>
          <button className="btn ghost" onClick={duplicateSelected}>
            <Copy size={15} />
            Duplicar
          </button>
          <button className="btn danger" onClick={removeSelected}>
            <Trash2 size={15} />
            Eliminar
          </button>
        </div>
      </div>
    )
  }
  if (selection.type === 'wall') {
    const w = plan.walls.find((x) => x.id === selection.id)
    if (!w) return null
    const L = wallLen(w)
    const upd = (patch: Partial<typeof w>) => setPlan({ walls: plan.walls.map((x) => (x.id === w.id ? { ...x, ...patch } : x)) })
    return (
      <div className="tab-body">
        <Section title="Muro">
          <div className="grid3">
            <Num
              label="Largo"
              value={L}
              min={0.2}
              max={60}
              onChange={(v) => {
                const d = wallDir(w)
                upd({ b: { x: w.a.x + d.x * v, y: w.a.y + d.y * v } })
              }}
            />
            <Num label="Grosor" value={w.t} min={0.05} max={0.5} step={0.01} onChange={(v) => upd({ t: v })} />
            <Num label="Alto" value={w.h} min={1} max={6} onChange={(v) => upd({ h: v })} />
          </div>
          <button
            className="btn soft wide"
            onClick={() => {
              setPlan({ walls: plan.walls.map((x) => ({ ...x, h: w.h })) })
              notify(`Todos los muros a ${w.h} m de alto.`)
            }}
          >
            <Ruler size={15} />
            Aplicar esta altura a todos
          </button>
        </Section>
        <div className="actions">
          <button className="btn danger" onClick={removeSelected}>
            <Trash2 size={15} />
            Eliminar muro
          </button>
        </div>
      </div>
    )
  }
  if (selection.type === 'opening') {
    const o = plan.openings.find((x) => x.id === selection.id)
    if (!o) return null
    const upd = (patch: Partial<Opening>) => setPlan({ openings: plan.openings.map((x) => (x.id === o.id ? { ...x, ...patch } : x)) })
    const kinds: { id: OpeningKind; name: string }[] = [
      { id: 'door', name: 'Puerta' },
      { id: 'window', name: 'Ventana' },
      { id: 'opening', name: 'Vano' },
    ]
    return (
      <div className="tab-body">
        <Section title="Abertura">
          <div className="seg full">
            {kinds.map((k) => (
              <button
                key={k.id}
                className={o.kind === k.id ? 'on' : ''}
                onClick={() => upd(k.id === 'window' ? { kind: k.id, sill: 0.9, h: 1.2 } : { kind: k.id, sill: 0, h: 2.1 })}
              >
                {k.name}
              </button>
            ))}
          </div>
          <div className="grid3">
            <Num label="Ancho" value={o.w} min={0.4} max={6} onChange={(v) => upd({ w: v })} />
            <Num label="Alto" value={o.h} min={0.3} max={3} onChange={(v) => upd({ h: v })} />
            <Num label="Antepecho" value={o.sill} min={0} max={2.2} onChange={(v) => upd({ sill: v })} />
          </div>
          {o.kind === 'door' && <Toggle label="Abrir hacia el otro lado" on={o.flip} onChange={(v) => upd({ flip: v })} />}
        </Section>
        <div className="actions">
          <button className="btn danger" onClick={removeSelected}>
            <Trash2 size={15} />
            Eliminar
          </button>
        </div>
      </div>
    )
  }
  const room = rooms.find((r) => r.id === selection.id)
  if (!room) return null
  const inside = plan.items.filter((i) => pointInPoly({ x: i.x, y: i.y }, room.poly))
  const setLabel = (patch: { name?: string; type?: string }) => {
    const cur = plan.labels.find((l) => pointInPoly({ x: l.x, y: l.y }, room.poly))
    if (cur) setPlan({ labels: plan.labels.map((l) => (l.id === cur.id ? { ...l, ...patch } : l)) })
    else
      setPlan({
        labels: [...plan.labels, { id: uid('l'), x: room.cx, y: room.cy, name: patch.name ?? room.name, type: patch.type ?? room.type }],
      })
  }
  const xs = room.poly.map((p) => p.x),
    ys = room.poly.map((p) => p.y)
  const bw = Math.max(...xs) - Math.min(...xs),
    bh = Math.max(...ys) - Math.min(...ys)
  return (
    <div className="tab-body">
      <Section title="Espacio" right={<small>{fmtArea(room.area)}</small>}>
        <label className="field">
          <span>Nombre</span>
          <input value={room.name} onChange={(e) => setLabel({ name: e.target.value })} />
        </label>
        <label className="field">
          <span>Tipo</span>
          <select
            value={room.type}
            onChange={(e) => {
              const t = ROOM_TYPES.find((r) => r.id === e.target.value)!
              setLabel({ type: t.id, name: /^Espacio \d+$/.test(room.name) ? t.name : room.name })
            }}
          >
            {ROOM_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">
          {bw.toFixed(2)} × {bh.toFixed(2)} m · {inside.length} {inside.length === 1 ? 'mueble' : 'muebles'}
        </p>
      </Section>
      <button
        className="btn soft wide"
        onClick={() => {
          const place = furnitureForRoomType(room.type, room.area, Math.min(bw, bh))
          if (!place.length) return notify('Elige primero un tipo de espacio (recámara, sala, baño…).')
          const rest = plan.items.filter((i) => !inside.includes(i))
          const res = furnish({ ...plan, items: rest }, room.poly, place, 0)
          setPlan({ items: res.plan.items })
          notify(
            res.unplaced.length
              ? `No cupieron ${res.unplaced.length} muebles.`
              : `Amueblé ${room.name} como ${ROOM_TYPES.find((t) => t.id === room.type)?.name.toLowerCase()}.`,
          )
        }}
      >
        <Sparkles size={15} />
        {inside.length ? 'Volver a amueblar según el tipo' : 'Amueblar según el tipo'}
      </button>
    </div>
  )
}

function SceneTab() {
  const project = useStore((s) => s.project)!
  const scene = useStore((s) => s.scene)
  const view = useStore((s) => s.view)
  const { setScene, patchProject } = useStore.getState()
  const times = [
    { id: 'day' as const, name: 'Día', icon: <Sun size={15} /> },
    { id: 'sunset' as const, name: 'Atardecer', icon: <Sunset size={15} /> },
    { id: 'night' as const, name: 'Noche', icon: <Moon size={15} /> },
  ]
  return (
    <div className="tab-body">
      <Section title="Estilo">
        <div className="style-row">
          {STYLES.map((s) => (
            <button
              key={s.id}
              className={`style-chip ${project.style === s.id ? 'on' : ''}`}
              onClick={() => patchProject({ style: s.id, floor: s.floor, wallColor: s.wall })}
              title={s.desc}
            >
              <i style={{ background: `linear-gradient(135deg, ${s.palette.wood} 0 50%, ${s.palette.fabric} 50% 100%)` }} />
              {s.name}
            </button>
          ))}
        </div>
      </Section>
      <Section title="Materiales">
        <p className="lbl">Piso</p>
        <div className="swatches big">
          {FLOORS.map((f) => (
            <button
              key={f.id}
              className={`sw ${project.floor === f.id ? 'on' : ''}`}
              style={{ background: f.base }}
              onClick={() => patchProject({ floor: f.id })}
              title={f.name}
            />
          ))}
        </div>
        <p className="lbl">Muros</p>
        <div className="swatches big">
          {WALL_COLORS.map((c) => (
            <button
              key={c}
              className={`sw ${project.wallColor === c ? 'on' : ''}`}
              style={{ background: c }}
              onClick={() => patchProject({ wallColor: c })}
              aria-label={c}
            />
          ))}
          <label className="sw pick" title="Otro color">
            <input type="color" value={project.wallColor} onChange={(e) => patchProject({ wallColor: e.target.value })} />
          </label>
        </div>
      </Section>
      <Section title="Iluminación">
        <div className={`sky sky-${scene.time}`} />
        <div className="seg full">
          {times.map((t) => (
            <button key={t.id} className={scene.time === t.id ? 'on' : ''} onClick={() => setScene({ time: t.id })}>
              {t.icon}
              {t.name}
            </button>
          ))}
        </div>
        <label className="slider">
          <span>Intensidad</span>
          <b>{Math.round(scene.intensity * 100)}%</b>
          <input
            type="range"
            min={0.2}
            max={1.4}
            step={0.01}
            value={scene.intensity}
            onChange={(e) => setScene({ intensity: +e.target.value })}
          />
        </label>
        <label className="slider">
          <span>Rotación del sol</span>
          <b>{Math.round(scene.rotation)}°</b>
          <input type="range" min={0} max={360} step={1} value={scene.rotation} onChange={(e) => setScene({ rotation: +e.target.value })} />
        </label>
      </Section>
      <Section title="Elementos">
        <Toggle label="Muebles" on={scene.furniture} onChange={(v) => setScene({ furniture: v })} />
        <Toggle label="Etiquetas de espacios" on={scene.labels} onChange={(v) => setScene({ labels: v })} />
        <Toggle label="Cotas en el plano" on={scene.dims} onChange={(v) => setScene({ dims: v })} />
        <Toggle label="Luces interiores" on={scene.lights} onChange={(v) => setScene({ lights: v })} />
        <Toggle label="Jardín" on={scene.garden} onChange={(v) => setScene({ garden: v })} />
        <Toggle label="Render de alta calidad" on={scene.quality} onChange={(v) => setScene({ quality: v })} />
        <Toggle label="Texturas, cielo y muebles reales" on={scene.real} onChange={(v) => setScene({ real: v })} />
        <Toggle label="Cuadros en los muros" on={scene.decor !== false} onChange={(v) => setScene({ decor: v })} />
        <Toggle label="Luz rebotada en interiores" on={scene.bounce !== false} onChange={(v) => setScene({ bounce: v })} />
      </Section>
      {view === '3d' && (
        <Section title="Muros en 3D">
          <div className="seg full">
            {(
              [
                ['auto', 'Corte automático'],
                ['full', 'Completos'],
                ['low', 'Bajos'],
              ] as const
            ).map(([id, name]) => (
              <button key={id} className={scene.walls === id ? 'on' : ''} onClick={() => setScene({ walls: id })}>
                {name}
              </button>
            ))}
          </div>
        </Section>
      )}
    </div>
  )
}

function ProjectTab() {
  const project = useStore((s) => s.project)!
  const rooms = useStore((s) => s.rooms)
  const { patchProject, setPlan, setTool, setView, notify } = useStore.getState()
  const file = useRef<HTMLInputElement>(null)
  const photo = useRef<HTMLInputElement>(null)
  const [thr, setThr] = useState(120)
  const [realW, setRealW] = useState(8)
  const area = rooms.reduce((s, r) => s + r.area, 0)
  const cost = project.costPerM2 * area
  const u = project.underlay
  const H = project.plan.walls[0]?.h ?? 2.6

  const detect = async () => {
    if (!u) return
    const img = await loadImage(u.src, 1100)
    const res = detectWalls(img.data, thr, 0, realW, H)
    if (!res.found) return notify('No encontré muros gruesos y oscuros. Prueba otro umbral o cálcalo con la herramienta Muro.')
    const fixed = orientDoors({ walls: res.walls, openings: res.openings, items: [], labels: [] })
    setPlan({ walls: fixed.walls, openings: fixed.openings })
    const k = img.w / u.w
    patchProject({ underlay: { ...u, scale: res.scale * k, x: -res.ox * res.scale, y: -res.oy * res.scale } })
    notify(`Detecté ${res.found} muros. Revisa y corrige lo que haga falta.`)
  }

  return (
    <div className="tab-body">
      <Section title="Resumen">
        <div className="stats">
          <div>
            <span>Área</span>
            <b>{fmtArea(area)}</b>
          </div>
          <div>
            <span>Espacios</span>
            <b>{rooms.length}</b>
          </div>
          <div>
            <span>Muebles</span>
            <b>{project.plan.items.length}</b>
          </div>
          <div>
            <span>Altura</span>
            <b>{H.toFixed(2)} m</b>
          </div>
        </div>
        <label className="field inline">
          <span>Costo de obra por m²</span>
          <input
            type="number"
            min={0}
            step={100}
            value={project.costPerM2 || ''}
            placeholder="opcional"
            onChange={(e) => patchProject({ costPerM2: +e.target.value || 0 })}
          />
        </label>
        {cost > 0 && (
          <p className="cost">
            Estimado: <b>{cost.toLocaleString('es-MX', { maximumFractionDigits: 0 })}</b>{' '}
            <span className="muted">({fmtArea(area)} × tu costo por m²)</span>
          </p>
        )}
      </Section>
      <Section title="¿Para qué usas el espacio?">
        <div className="chips wrap">
          {USES.map((x) => {
            const on = project.uses.includes(x.id)
            return (
              <button
                key={x.id}
                className={`chip ${on ? 'on' : ''}`}
                onClick={() => patchProject({ uses: on ? project.uses.filter((y) => y !== x.id) : [...project.uses, x.id] })}
              >
                {x.name}
              </button>
            )
          })}
        </div>
        <p className="muted small">La calificación revisa que cada uso tenga lo que necesita.</p>
      </Section>
      {rooms.length > 0 && (
        <Section title="Espacios">
          <ul className="room-list">
            {rooms.map((r) => (
              <li key={r.id} onClick={() => useStore.getState().select({ type: 'room', id: r.id })}>
                <span>{r.name}</span>
                <b>{fmtArea(r.area)}</b>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {project.notes.length > 0 && (
        <Section title="Cómo construirla">
          <ul className="notes">
            {project.notes.map((n, i) => (
              <li key={i} className={n.sev}>
                <b>{n.title}</b>
                <p>{n.text}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Section title="Plano de referencia" icon={<ImageIcon size={15} />}>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            const img = await loadImage(f, 1500)
            patchProject({ underlay: { src: img.src, x: 0, y: 0, scale: realW / img.w, w: img.w, h: img.h, opacity: 0.55, visible: true } })
            setView('plan')
            notify('Plano cargado. Calibra la escala y cálcalo, o usa la detección automática.')
          }}
        />
        {!u && (
          <button className="btn soft wide" onClick={() => file.current?.click()}>
            <ImageIcon size={15} />
            Subir plano o dibujo
          </button>
        )}
        {u && (
          <>
            <div className="underlay-row">
              <img src={u.src} alt="Plano de referencia" />
              <div>
                <button
                  className="icon-btn"
                  onClick={() => patchProject({ underlay: { ...u, visible: !u.visible } })}
                  title={u.visible ? 'Ocultar' : 'Mostrar'}
                >
                  {u.visible ? <Eye size={16} /> : <EyeOff size={16} />}
                </button>
                <button className="icon-btn" onClick={() => patchProject({ underlay: undefined })} title="Quitar">
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
            <label className="slider">
              <span>Opacidad</span>
              <b>{Math.round(u.opacity * 100)}%</b>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.01}
                value={u.opacity}
                onChange={(e) => patchProject({ underlay: { ...u, opacity: +e.target.value } })}
              />
            </label>
            <button
              className="btn soft wide"
              onClick={() => {
                setView('plan')
                setTimeout(() => setTool('calibrate'), 0)
              }}
            >
              <Ruler size={15} />
              Calibrar escala con 2 puntos
            </button>
            <div className="detect">
              <p className="lbl">
                Detección automática de muros <em>beta</em>
              </p>
              <Num label="Ancho real del plano" value={realW} min={1} max={100} step={0.1} onChange={setRealW} />
              <label className="slider">
                <span>Umbral de oscuridad</span>
                <b>{thr}</b>
                <input type="range" min={40} max={220} step={1} value={thr} onChange={(e) => setThr(+e.target.value)} />
              </label>
              <button className="btn primary wide" onClick={detect}>
                <Wand2 size={15} />
                Detectar muros
              </button>
              <p className="muted small">
                Funciona con planos de muros gruesos, oscuros y ortogonales. Reemplaza los muros actuales (⌘Z deshace).
              </p>
            </div>
          </>
        )}
      </Section>
      <Section title="Fotos del espacio">
        <input
          ref={photo}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={async (e) => {
            const fs = Array.from(e.target.files ?? [])
            e.target.value = ''
            const imgs = await Promise.all(fs.slice(0, 6).map((f) => loadImage(f, 900)))
            patchProject({ photos: [...project.photos, ...imgs.map((i) => i.src)].slice(0, 8) })
          }}
        />
        <div className="photos">
          {project.photos.map((p, i) => (
            <figure key={i}>
              <img src={p} alt={`Foto ${i + 1}`} />
              <button onClick={() => patchProject({ photos: project.photos.filter((_, k) => k !== i) })} aria-label="Quitar foto">
                <Trash2 size={13} />
              </button>
            </figure>
          ))}
          <button className="add-photo" onClick={() => photo.current?.click()}>
            <ImageIcon size={18} />
            Agregar
          </button>
        </div>
        <p className="muted small">
          Se guardan como referencia visual mientras diseñas. Reconocer muebles en fotos requiere IA y aún no está activo.
        </p>
      </Section>
      <StorageSection />
    </div>
  )
}

const mb = (b: number) => (b / 1048576).toLocaleString('es-MX', { maximumFractionDigits: b < 10485760 ? 1 : 0 })

function StorageSection() {
  const saved = useStore((s) => s.saved)
  const [use, setUse] = useState<{ used: number; quota: number } | null>(null)
  useEffect(() => {
    if (saved === 'ok') void storageUse().then(setUse)
  }, [saved])
  return (
    <Section title="Guardado y diagnóstico">
      <p className="muted small">
        {saved === 'error' ? 'Hay cambios sin guardar.' : saved === 'pending' ? 'Guardando…' : 'Todo está guardado en este navegador.'}
        {use && ` Usas ${mb(use.used)} MB de ${mb(use.quota)} MB disponibles.`}
        {!inDatabase() && ' Este navegador no permite la base de datos local: el espacio es de unos 5 MB.'}
      </p>
      <button
        className="btn soft wide"
        onClick={() => {
          const url = URL.createObjectURL(new Blob([diagText()], { type: 'text/plain' }))
          const a = document.createElement('a')
          a.href = url
          a.download = 'habita-diagnostico.log'
          a.click()
          setTimeout(() => URL.revokeObjectURL(url), 2000)
        }}
      >
        Descargar diagnóstico
      </button>
      <p className="muted small">Son tiempos de dibujo y errores. No incluye tu plano ni tus fotos.</p>
    </Section>
  )
}

export function RightPanel() {
  const tab = useStore((s) => s.rightTab)
  const setRightTab = useStore.getState().setRightTab
  const problems = useStore((s) => s.report.issues.filter((i) => i.sev === 'bad' || i.sev === 'warn').length)
  const tabs = [
    { id: 'design' as const, name: 'Diseño' },
    { id: 'props' as const, name: 'Medidas' },
    { id: 'scene' as const, name: 'Escena' },
    { id: 'project' as const, name: 'Proyecto' },
  ]
  return (
    <aside className="col-right panel">
      <nav className="rtabs">
        {tabs.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setRightTab(t.id)}>
            {t.name}
            {t.id === 'design' && problems > 0 && <i>{problems}</i>}
          </button>
        ))}
      </nav>
      <div className="rscroll">
        {tab === 'design' && <DesignTab />}
        {tab === 'props' && <PropsTab />}
        {tab === 'scene' && <SceneTab />}
        {tab === 'project' && <ProjectTab />}
      </div>
    </aside>
  )
}
