import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  Building2,
  Check,
  FileImage,
  Image as ImageIcon,
  Minus,
  PencilRuler,
  Plus,
  Trash2,
  Wand2,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { detectWalls, inscribedRect } from '../engine'
import {
  makeItem,
  newProject,
  orientDoors,
  proposeHouses,
  proposeRoom,
  shapeRoom,
  type Proposal,
  type RoomSpec,
  type Side,
} from '../lib/builders'
import { CATALOG, STYLES, USES, styleOf } from '../lib/catalog'
import { fmtArea, uid } from '../lib/geo'
import { loadImage, type Loaded } from '../lib/image'
import { polyArea, rectPts, sideLens } from '../lib/shape'
import { onNavPop, syncNav } from '../lib/nav'
import { useStore } from '../store'
import type { Item, Plan, Underlay, Vec2 } from '../types'
import { PlanArt } from './PlanArt'
import { NumIn, ShapeEditor, ShapeFields, shapeSummary, type Mark } from './ShapeEditor'

export type Flow = 'room' | 'house' | 'plan' | 'blank'

// el inicio puede pedir que el asistente abra directo en un flujo
let pendingFlow: Flow | null = null
export const startWizard = (f: Flow | null) => {
  pendingFlow = f
}
const SIDES: { id: Side; name: string }[] = [
  { id: 'N', name: 'Arriba' },
  { id: 'E', name: 'Derecha' },
  { id: 'S', name: 'Abajo' },
  { id: 'W', name: 'Izquierda' },
]

const BEARINGS: [string, string][] = [
  ['', 'No sé'],
  ['0', 'Norte'],
  ['45', 'Noreste'],
  ['90', 'Oriente (este)'],
  ['135', 'Sureste'],
  ['180', 'Sur'],
  ['225', 'Suroeste'],
  ['270', 'Poniente (oeste)'],
  ['315', 'Noroeste'],
]

function Stepper({
  label,
  value,
  onChange,
  min,
  max,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  min: number
  max: number
}) {
  return (
    <div className="stepper">
      <span>{label}</span>
      <div>
        <button onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={`Menos ${label}`}>
          <Minus size={15} />
        </button>
        <b>{value}</b>
        <button onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`Más ${label}`}>
          <Plus size={15} />
        </button>
      </div>
    </div>
  )
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button className={`row-toggle ${on ? 'on' : ''}`} onClick={() => onChange(!on)} role="switch" aria-checked={on}>
      <span>{label}</span>
      <i className="switch" />
    </button>
  )
}

export function Wizard() {
  const { openProject, go, notify } = useStore.getState()
  const [flow, setFlow] = useState<Flow | null>(() => pendingFlow)
  useEffect(() => {
    pendingFlow = null
  }, [])
  const [step, setStep] = useState(0)
  useEffect(() => {
    syncNav({ screen: 'wizard', flow, step })
  }, [flow, step])
  useEffect(
    () =>
      onNavPop((n) => {
        if (n.screen !== 'wizard') return
        setFlow((n.flow ?? null) as Flow | null)
        setStep(n.step ?? 0)
      }),
    [],
  )
  const [name, setName] = useState('')
  // cuarto
  const [spec, setSpec] = useState<RoomSpec>({
    pts: rectPts(4, 3.5),
    irregular: false,
    h: 2.6,
    door: { side: 'S', at: 0.2 },
    windows: [{ side: 'N', at: 0.5, w: 1.4, h: 1.2, sill: 0.9 }],
    outlets: [],
    lights: [],
    north: null,
  })
  const [uses, setUses] = useState<string[]>(['sleep', 'storage'])
  const [people, setPeople] = useState(1)
  const [existing, setExisting] = useState<Item[]>([])
  const [addKind, setAddKind] = useState('desk')
  const [photos, setPhotos] = useState<string[]>([])
  // casa
  const [lot, setLot] = useState<{ pts: Vec2[]; irregular: boolean }>({ pts: rectPts(12, 10), irregular: false })
  const [house, setHouse] = useState({
    width: 12,
    depth: 10,
    bedrooms: 3,
    bathrooms: 2,
    office: false,
    laundry: false,
    garage: false,
    height: 2.7,
  })
  const [cost, setCost] = useState(0)
  const [style, setStyle] = useState('moderno')
  // propuestas
  const [props, setProps] = useState<Proposal[]>([])
  const [error, setError] = useState('')
  // plano
  const [img, setImg] = useState<Loaded | null>(null)
  const [realW, setRealW] = useState(8)
  const [thr, setThr] = useState(120)
  const [found, setFound] = useState<{ plan: Plan; underlay: Underlay } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const photoIn = useRef<HTMLInputElement>(null)

  const roomPlan = useMemo(() => shapeRoom(spec), [spec])
  // en un terreno irregular la casa va en el rectángulo más grande que cabe dentro
  const build = useMemo(() => (lot.irregular ? inscribedRect(lot.pts) : null), [lot])
  const marks: Mark[] = [
    ...(spec.door ? [{ id: 'door', side: spec.door.side, at: spec.door.at, label: 'Puerta' }] : []),
    ...spec.windows.map((w, i) => ({ id: `win${i}`, side: w.side, at: w.at, label: `Ventana ${i + 1}` })),
    ...spec.outlets.map((o, i) => ({ id: o.id, side: o.side, at: o.at, label: `Contacto ${i + 1}` })),
  ]
  const onMark = (id: string, side: Side, at: number) =>
    setSpec((s) =>
      id === 'door'
        ? { ...s, door: { side, at } }
        : id.startsWith('win')
          ? { ...s, windows: s.windows.map((w, k) => (`win${k}` === id ? { ...w, side, at } : w)) }
          : { ...s, outlets: s.outlets.map((o) => (o.id === id ? { ...o, side, at } : o)) },
    )

  const steps: Record<Flow, string[]> = {
    room: ['Medidas', 'Usos', 'Tus muebles', 'Estilo', 'Propuestas'],
    house: ['Programa', 'Estilo', 'Propuestas'],
    plan: ['Plano'],
    blank: [],
  }

  const finish = (p: Proposal | null, plan?: Plan, extra: Partial<Parameters<typeof newProject>[3]> = {}) => {
    const st = styleOf(style)
    const kind = flow ?? 'blank'
    const defName = kind === 'room' ? 'Mi cuarto' : kind === 'house' ? 'Mi casa' : kind === 'plan' ? 'Plano importado' : 'Proyecto nuevo'
    const proj = newProject(kind, name.trim() || defName, p?.plan ?? plan ?? { walls: [], openings: [], items: [], labels: [] }, {
      style: st.id,
      floor: st.floor,
      wallColor: st.wall,
      uses: kind === 'room' ? uses : [],
      people,
      photos,
      ...(p?.lot ? { lot: p.lot } : {}),
      notes: p?.notes ?? [],
      costPerM2: cost,
      ...extra,
    })
    openProject(proj)
    if (kind === 'blank' || (kind === 'plan' && !(p?.plan ?? plan)?.walls.length)) {
      useStore.getState().setView('plan')
      useStore.getState().setTool(kind === 'blank' ? 'room' : 'wall')
    }
    if (kind === 'house') useStore.getState().setRightTab('project')
  }

  const generate = () => {
    setError('')
    if (flow === 'room') {
      const out = proposeRoom(roomPlan, uses, people, existing, name.trim() || 'Mi cuarto')
      if (!out.length) setError('No pude armar una propuesta con esas medidas.')
      setProps(out)
    } else if (flow === 'house') {
      const l = sideLens(lot.pts)
      if (lot.irregular && !build) {
        setError('En ese terreno no cabe un rectángulo construible. Revisa las medidas.')
        setProps([])
        return
      }
      const out = proposeHouses({ ...house, width: build ? build.w : l[0], depth: build ? build.d : l[3] })
      setError(out.error)
      // el lindero viaja con la propuesta, en las coordenadas del plano de la casa
      setProps(
        build ? out.proposals.map((p) => ({ ...p, lot: lot.pts.map((q) => ({ x: q.x - build.x, y: q.y - build.y })) })) : out.proposals,
      )
    }
  }

  const next = () => {
    if (!flow) return
    const last = steps[flow].length - 1
    if (step + 1 === last) generate()
    setStep((s) => Math.min(last, s + 1))
  }
  const back = () => {
    if (step === 0) {
      setFlow(null)
      setProps([])
    } else setStep((s) => s - 1)
  }

  const runDetect = (image: Loaded, t = thr, rw = realW) => {
    const small = image
    const res = detectWalls(small.data, t, 0, rw, 2.6)
    const underlay: Underlay = {
      src: image.src,
      x: -res.ox * res.scale,
      y: -res.oy * res.scale,
      scale: res.scale || rw / image.w,
      w: image.w,
      h: image.h,
      opacity: 0.5,
      visible: true,
    }
    setFound({ plan: orientDoors({ walls: res.walls, openings: res.openings, items: [], labels: [] }), underlay })
  }

  // ---------- selección de flujo ----------
  if (!flow) {
    const opts: { id: Flow; icon: React.ReactNode; t: string; d: string }[] = [
      {
        id: 'room',
        icon: <BedDouble size={26} />,
        t: 'Diseñar o rediseñar un cuarto',
        d: 'Te pregunto medidas, para qué lo usas y qué muebles tienes. Recibes 3 acomodos calificados.',
      },
      {
        id: 'house',
        icon: <Building2 size={26} />,
        t: 'Una casa desde cero',
        d: 'Con el área construible y el número de recámaras genero distribuciones y recomendaciones de obra.',
      },
      {
        id: 'plan',
        icon: <FileImage size={26} />,
        t: 'Tengo un plano o un dibujo',
        d: 'Sube la imagen. Detecto los muros gruesos o lo usas de fondo para calcarlo.',
      },
      {
        id: 'blank',
        icon: <PencilRuler size={26} />,
        t: 'Dibujar desde cero',
        d: 'Lienzo en blanco con herramientas de muros, puertas y ventanas.',
      },
    ]
    return (
      <main className="wizard">
        <div className="wz-head">
          <p className="eyebrow">Nuevo proyecto</p>
          <h1>¿Con qué empezamos?</h1>
        </div>
        <div className="flow-grid">
          {opts.map((o) => (
            <button
              key={o.id}
              className="flow-card panel"
              onClick={() => {
                setFlow(o.id)
                setStep(0)
                if (o.id === 'blank') {
                  setFlow('blank')
                  setTimeout(() => finishBlank(), 0)
                }
              }}
            >
              <i>{o.icon}</i>
              <b>{o.t}</b>
              <span>{o.d}</span>
            </button>
          ))}
        </div>
        <button className="btn ghost" onClick={() => go('home')}>
          <ArrowLeft size={16} />
          Volver al inicio
        </button>
      </main>
    )
  }

  function finishBlank() {
    const st = styleOf(style)
    const proj = newProject(
      'blank',
      'Proyecto nuevo',
      { walls: [], openings: [], items: [], labels: [] },
      { style: st.id, floor: st.floor, wallColor: st.wall },
    )
    openProject(proj)
    useStore.getState().setView('plan')
    useStore.getState().setTool('room')
  }
  if (flow === 'blank') return <main className="wizard" />

  const names = steps[flow]
  const title = names[step]
  const isLast = step === names.length - 1

  return (
    <main className="wizard">
      <div className="wz-head">
        <p className="eyebrow">{flow === 'room' ? 'Un cuarto' : flow === 'house' ? 'Casa desde cero' : 'Desde un plano'}</p>
        <ol className="wz-steps">
          {names.map((n, i) => (
            <li key={n} className={i === step ? 'on' : i < step ? 'done' : ''}>
              {i < step ? <Check size={13} /> : i + 1}
              <span>{n}</span>
            </li>
          ))}
        </ol>
      </div>

      <div className="wz-body">
        {/* ---------- CUARTO: medidas ---------- */}
        {flow === 'room' && title === 'Medidas' && (
          <div className="wz-split">
            <div className="wz-form panel">
              <h2>¿Cuánto mide el espacio?</h2>
              <label className="field">
                <span>Nombre</span>
                <input placeholder="Mi cuarto" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <ShapeFields
                pts={spec.pts}
                irregular={spec.irregular}
                min={1.5}
                max={20}
                names={['Abajo', 'Derecha', 'Arriba', 'Izquierda']}
                rectNames={['Ancho', 'Largo']}
                onChange={(pts, irregular) => setSpec({ ...spec, pts, irregular })}
              />
              <NumIn label="Altura" value={spec.h} min={2} max={5} onChange={(v) => setSpec({ ...spec, h: v })} />
              <h3>Puerta</h3>
              <div className="seg full">
                {SIDES.map((s) => (
                  <button
                    key={s.id}
                    className={spec.door?.side === s.id ? 'on' : ''}
                    onClick={() => setSpec({ ...spec, door: { side: s.id, at: spec.door?.at ?? 0.2 } })}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
              {spec.door && (
                <label className="slider">
                  <span>Posición sobre el muro</span>
                  <b>{Math.round(spec.door.at * 100)}%</b>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={spec.door.at}
                    onChange={(e) => setSpec({ ...spec, door: { ...spec.door!, at: +e.target.value } })}
                  />
                </label>
              )}
              <h3>Ventanas</h3>
              {spec.windows.map((w, i) => {
                const setW = (patch: Partial<RoomSpec['windows'][number]>) =>
                  setSpec({ ...spec, windows: spec.windows.map((x, k) => (k === i ? { ...x, ...patch } : x)) })
                return (
                  <div className="win-card" key={i}>
                    <div className="win-row">
                      <select
                        value={w.side}
                        onChange={(e) => setW({ side: e.target.value as Side })}
                        aria-label={`Muro de la ventana ${i + 1}`}
                      >
                        {SIDES.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={w.at}
                        onChange={(e) => setW({ at: +e.target.value })}
                        aria-label="Posición sobre el muro"
                      />
                      <button
                        className="icon-btn"
                        onClick={() => setSpec({ ...spec, windows: spec.windows.filter((_, k) => k !== i) })}
                        aria-label="Quitar ventana"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                    <div className="grid3">
                      <NumIn big={false} label="Ancho" value={w.w} min={0.4} max={8} onChange={(v) => setW({ w: v })} />
                      <NumIn big={false} label="Alto" value={w.h} min={0.3} max={4} onChange={(v) => setW({ h: v })} />
                      <NumIn big={false} label="Desde el piso" value={w.sill} min={0} max={2.5} onChange={(v) => setW({ sill: v })} />
                    </div>
                  </div>
                )
              })}
              <button
                className="btn soft"
                onClick={() => setSpec({ ...spec, windows: [...spec.windows, { side: 'E', at: 0.5, w: 1.2, h: 1.2, sill: 0.9 }] })}
              >
                <Plus size={15} />
                Agregar ventana
              </button>
              <h3>
                Luz y contactos <small>opcional</small>
              </h3>
              <p className="muted small">
                Con esto el acomodo acerca tele y escritorio a los contactos, cuida el sol de la tarde y avisa si un rincón queda oscuro.
              </p>
              <label className="field">
                <span>¿Hacia dónde da el muro de arriba?</span>
                <select
                  value={spec.north == null ? '' : String(spec.north)}
                  onChange={(e) => setSpec({ ...spec, north: e.target.value === '' ? null : +e.target.value })}
                >
                  {BEARINGS.map(([v, n]) => (
                    <option key={v} value={v}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <div className="chips">
                {spec.lights.map((l, i) => (
                  <span key={l.id} className="chip">
                    Foco {i + 1}
                    <button
                      onClick={() => setSpec({ ...spec, lights: spec.lights.filter((x) => x.id !== l.id) })}
                      aria-label={`Quitar foco ${i + 1}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </span>
                ))}
                {spec.outlets.map((o, i) => (
                  <span key={o.id} className="chip">
                    Contacto {i + 1}
                    <button
                      onClick={() => setSpec({ ...spec, outlets: spec.outlets.filter((x) => x.id !== o.id) })}
                      aria-label={`Quitar contacto ${i + 1}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  </span>
                ))}
              </div>
              <div className="actions">
                <button
                  className="btn soft"
                  onClick={() =>
                    setSpec({
                      ...spec,
                      lights: [...spec.lights, { id: uid('f'), u: spec.lights.length ? 0.3 : 0.5, v: spec.lights.length ? 0.3 : 0.5 }],
                    })
                  }
                >
                  <Plus size={15} />
                  Foco de techo
                </button>
                <button
                  className="btn soft"
                  onClick={() =>
                    setSpec({
                      ...spec,
                      outlets: [
                        ...spec.outlets,
                        {
                          id: uid('c'),
                          side: (['W', 'E', 'N', 'S'] as Side[]).filter((x) => x !== spec.door?.side)[spec.outlets.length % 3],
                          at: 0.25,
                        },
                      ],
                    })
                  }
                >
                  <Plus size={15} />
                  Contacto
                </button>
              </div>
              {(spec.lights.length > 0 || spec.outlets.length > 0) && (
                <p className="muted small">Arrástralos en el dibujo hasta donde están en realidad.</p>
              )}
              <h3>
                Fotos del espacio actual <small>opcional</small>
              </h3>
              <input
                ref={photoIn}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={async (e) => {
                  const fs = Array.from(e.target.files ?? []).slice(0, 6)
                  e.target.value = ''
                  const imgs = await Promise.all(fs.map((f) => loadImage(f, 900)))
                  setPhotos((p) => [...p, ...imgs.map((i) => i.src)].slice(0, 8))
                }}
              />
              <div className="photos">
                {photos.map((p, i) => (
                  <figure key={i}>
                    <img src={p} alt={`Foto ${i + 1}`} />
                    <button onClick={() => setPhotos(photos.filter((_, k) => k !== i))} aria-label="Quitar foto">
                      <Trash2 size={13} />
                    </button>
                  </figure>
                ))}
                <button className="add-photo" onClick={() => photoIn.current?.click()}>
                  <ImageIcon size={18} />
                  Agregar
                </button>
              </div>
              <p className="muted small">
                Quedan en el proyecto como referencia. Leer muebles y medidas desde fotos necesita IA, que aún no está activa: por ahora las
                medidas las das tú.
              </p>
            </div>
            <div className="wz-preview panel">
              <ShapeEditor
                pts={spec.pts}
                irregular={spec.irregular}
                min={1.5}
                max={20}
                onChange={(pts) => setSpec((s) => ({ ...s, pts }))}
                plan={roomPlan}
                north={spec.north}
                marks={marks}
                onMark={onMark}
                spots={spec.lights.map((l, i) => ({ ...l, label: `Foco ${i + 1}` }))}
                onSpot={(id, u, v) => setSpec((s) => ({ ...s, lights: s.lights.map((l) => (l.id === id ? { ...l, u, v } : l)) }))}
              />
              <p>
                {shapeSummary(spec.pts)} · {fmtArea(polyArea(spec.pts))}
              </p>
              <p className="hint">
                Arrastra las esquinas y los lados para ajustar las medidas. La puerta, las ventanas, los contactos y los focos también se
                mueven con el mouse.
              </p>
            </div>
          </div>
        )}

        {/* ---------- CUARTO: usos ---------- */}
        {flow === 'room' && title === 'Usos' && (
          <div className="wz-form panel narrow">
            <h2>¿Para qué usas este espacio?</h2>
            <p className="muted">Elige todo lo que aplique. Un cuarto puede ser recámara, oficina y gimnasio a la vez.</p>
            <div className="use-grid">
              {USES.map((u) => {
                const on = uses.includes(u.id)
                return (
                  <button
                    key={u.id}
                    className={`use ${on ? 'on' : ''}`}
                    onClick={() => setUses(on ? uses.filter((x) => x !== u.id) : [...uses, u.id])}
                  >
                    {on && <Check size={14} />}
                    {u.name}
                  </button>
                )
              })}
            </div>
            <Stepper label="¿Cuántas personas lo usan?" value={people} min={1} max={6} onChange={setPeople} />
          </div>
        )}

        {/* ---------- CUARTO: muebles ---------- */}
        {flow === 'room' && title === 'Tus muebles' && (
          <div className="wz-form panel narrow">
            <h2>¿Qué muebles ya tienes?</h2>
            <p className="muted">Agrega los que quieras conservar con sus medidas reales. Lo que falte para tus usos lo propongo yo.</p>
            <div className="add-row">
              <select value={addKind} onChange={(e) => setAddKind(e.target.value)}>
                {CATALOG.map((c) => (
                  <option key={c.kind} value={c.kind}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button className="btn soft" onClick={() => setExisting([...existing, makeItem(addKind)])}>
                <Plus size={15} />
                Agregar
              </button>
            </div>
            {existing.length === 0 && <p className="empty-line">Sin muebles propios: propondré todo el mobiliario.</p>}
            <ul className="own-list">
              {existing.map((it) => (
                <li key={it.id}>
                  <b>{it.name}</b>
                  {(['w', 'd', 'h'] as const).map((k) => (
                    <label key={k}>
                      <span>{k === 'w' ? 'ancho' : k === 'd' ? 'fondo' : 'alto'}</span>
                      <input
                        type="number"
                        step={0.05}
                        min={0.05}
                        max={6}
                        value={it[k]}
                        onChange={(e) => setExisting(existing.map((x) => (x.id === it.id ? { ...x, [k]: +e.target.value || x[k] } : x)))}
                      />
                    </label>
                  ))}
                  <button
                    className="icon-btn"
                    onClick={() => setExisting(existing.filter((x) => x.id !== it.id))}
                    aria-label={`Quitar ${it.name}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* ---------- CASA: programa ---------- */}
        {flow === 'house' && title === 'Programa' && (
          <div className="wz-split">
            <div className="wz-form panel">
              <h2>¿Qué casa necesitas?</h2>
              <label className="field">
                <span>Nombre</span>
                <input placeholder="Mi casa" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <p className="muted">Área construible: el terreno ya sin restricciones ni jardín. El frente es el lado de la calle.</p>
              <ShapeFields
                pts={lot.pts}
                irregular={lot.irregular}
                min={5}
                max={40}
                names={['Frente (calle)', 'Lado derecho', 'Fondo', 'Lado izquierdo']}
                rectNames={['Frente', 'Fondo']}
                onChange={(pts, irregular) => setLot({ pts, irregular })}
              />
              <NumIn label="Altura libre" value={house.height} min={2.3} max={4} onChange={(v) => setHouse({ ...house, height: v })} />
              <Stepper label="Recámaras" value={house.bedrooms} min={1} max={5} onChange={(v) => setHouse({ ...house, bedrooms: v })} />
              <Stepper label="Baños" value={house.bathrooms} min={1} max={4} onChange={(v) => setHouse({ ...house, bathrooms: v })} />
              <Stepper label="Personas que vivirán ahí" value={people} min={1} max={10} onChange={setPeople} />
              <Switch label="Estudio u oficina" on={house.office} onChange={(v) => setHouse({ ...house, office: v })} />
              <Switch label="Cuarto de lavado" on={house.laundry} onChange={(v) => setHouse({ ...house, laundry: v })} />
              <Switch label="Cochera techada" on={house.garage} onChange={(v) => setHouse({ ...house, garage: v })} />
              <label className="field inline">
                <span>
                  Costo de obra por m² <small>opcional</small>
                </span>
                <input
                  type="number"
                  min={0}
                  step={100}
                  value={cost || ''}
                  placeholder="en tu moneda"
                  onChange={(e) => setCost(+e.target.value || 0)}
                />
              </label>
              <p className="muted small">Por ahora genero casas de una planta.</p>
            </div>
            <div className="wz-preview panel">
              <ShapeEditor pts={lot.pts} irregular={lot.irregular} min={5} max={40} onChange={(pts) => setLot((l) => ({ ...l, pts }))}>
                {build && (
                  <>
                    <rect x={build.x} y={build.y} width={build.w} height={build.d} className="sh-build" />
                    <text
                      x={build.x + build.w / 2}
                      y={build.y + build.d / 2}
                      fontSize={Math.max(build.w, build.d) / 16}
                      textAnchor="middle"
                      className="sh-build-label"
                    >
                      Casa {build.w.toFixed(2)} × {build.d.toFixed(2)} m
                    </text>
                  </>
                )}
              </ShapeEditor>
              <p>
                {shapeSummary(lot.pts)} · {fmtArea(polyArea(lot.pts))}
              </p>
              {lot.irregular && build && (
                <p className="hint">
                  La casa se genera en el rectángulo más grande que cabe en el terreno: {build.w.toFixed(2)} × {build.d.toFixed(2)} m (
                  {fmtArea(build.w * build.d)}). El resto queda como jardín o patio.
                </p>
              )}
              {lot.irregular && !build && <p className="hint">En ese terreno no cabe un rectángulo construible.</p>}
              {!lot.irregular && <p className="hint">Arrastra las esquinas y los lados para ajustar las medidas del terreno.</p>}
            </div>
          </div>
        )}

        {/* ---------- estilo ---------- */}
        {title === 'Estilo' && (
          <div className="wz-form panel">
            <h2>¿Qué estilo te gusta?</h2>
            <p className="muted">Define pisos, muros y colores de los muebles. Lo puedes cambiar después.</p>
            <div className="style-grid">
              {STYLES.map((s) => (
                <button key={s.id} className={`style-card ${style === s.id ? 'on' : ''}`} onClick={() => setStyle(s.id)}>
                  <div className="pal">
                    <i style={{ background: s.wall }} />
                    <i style={{ background: s.palette.wood }} />
                    <i style={{ background: s.palette.fabric }} />
                    <i style={{ background: s.palette.accent }} />
                    <i style={{ background: s.palette.woodDark }} />
                  </div>
                  <b>{s.name}</b>
                  <span>{s.desc}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ---------- propuestas ---------- */}
        {title === 'Propuestas' && (
          <div className="wz-props">
            <h2>{props.length ? 'Elige una propuesta' : 'Sin propuestas'}</h2>
            {error && <p className="error panel">{error}</p>}
            {props.length > 0 && (
              <p className="muted">Todo queda editable: mueve, cambia medidas y la calificación se actualiza al instante.</p>
            )}
            <div className="prop-grid">
              {props.map((p, i) => {
                const bad = p.report.issues.filter((x) => x.sev === 'bad' || x.sev === 'warn')
                const good = p.report.issues.filter((x) => x.sev === 'good')
                const tone = p.report.score >= 75 ? 'ok' : p.report.score >= 50 ? 'mid' : 'low'
                return (
                  <article key={i} className="prop-card panel" onClick={() => finish(p)}>
                    <div className="art">
                      <PlanArt plan={p.plan} rooms={p.rooms} labels={flow === 'house'} lot={p.lot} />
                    </div>
                    <header>
                      <div>
                        <b>{p.title}</b>
                        <span>{p.subtitle}</span>
                      </div>
                      <em className={`badge ${tone}`}>{Math.round(p.report.score)}</em>
                    </header>
                    <ul>
                      {bad.slice(0, 2).map((x, k) => (
                        <li key={k} className="warn">
                          {x.msg}
                        </li>
                      ))}
                      {good.slice(0, bad.length ? 1 : 3).map((x, k) => (
                        <li key={`g${k}`} className="good">
                          {x.msg}
                        </li>
                      ))}
                      {p.unplaced.length > 0 && <li className="warn">No cupo: {p.unplaced.map((u) => u.name).join(', ')}</li>}
                      {flow === 'house' &&
                        p.notes
                          .filter((n) => n.sev === 'warn')
                          .slice(0, 2)
                          .map((n, k) => (
                            <li key={`n${k}`} className="warn">
                              {n.title}: {n.text.split('. ')[0].replace(/\.$/, '')}.
                            </li>
                          ))}
                    </ul>
                    <button className="btn primary wide">
                      Usar esta
                      <ArrowRight size={16} />
                    </button>
                  </article>
                )
              })}
            </div>
          </div>
        )}

        {/* ---------- plano ---------- */}
        {flow === 'plan' && (
          <div className="wz-split">
            <div className="wz-form panel">
              <h2>Sube tu plano o dibujo</h2>
              <p className="muted">Sirve una foto, un escaneo o una captura. Mientras más limpio y de frente, mejor.</p>
              <input
                ref={file}
                type="file"
                accept="image/*"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (!f) return
                  try {
                    const im = await loadImage(f, 1200)
                    setImg(im)
                    runDetect(im)
                  } catch {
                    notify('No pude leer esa imagen.')
                  }
                }}
              />
              <button className="btn soft wide" onClick={() => file.current?.click()}>
                <ImageIcon size={16} />
                {img ? 'Cambiar imagen' : 'Elegir imagen'}
              </button>
              {img && (
                <>
                  <label className="field">
                    <span>Nombre</span>
                    <input placeholder="Plano importado" value={name} onChange={(e) => setName(e.target.value)} />
                  </label>
                  <NumIn
                    label="Ancho real del plano, de muro a muro"
                    value={realW}
                    min={1}
                    max={100}
                    onChange={(v) => {
                      setRealW(v)
                      runDetect(img, thr, v)
                    }}
                  />
                  <label className="slider">
                    <span>Umbral de oscuridad</span>
                    <b>{thr}</b>
                    <input
                      type="range"
                      min={40}
                      max={220}
                      value={thr}
                      onChange={(e) => {
                        setThr(+e.target.value)
                        runDetect(img, +e.target.value, realW)
                      }}
                    />
                  </label>
                  <p className={`detect-result ${found?.plan.walls.length ? 'ok' : ''}`}>
                    <Wand2 size={15} />
                    {found?.plan.walls.length
                      ? `Detecté ${found.plan.walls.length} muros y ${found.plan.openings.length} vanos. Podrás corregirlos en el editor.`
                      : 'No detecté muros. Mueve el umbral, o entra a calcarlo a mano.'}
                  </p>
                  <div className="actions col">
                    <button
                      className="btn primary wide"
                      disabled={!found?.plan.walls.length}
                      onClick={() => finish(null, found!.plan, { underlay: { ...found!.underlay, opacity: 0.35 } })}
                    >
                      Usar muros detectados
                      <ArrowRight size={16} />
                    </button>
                    <button
                      className="btn ghost wide"
                      onClick={() =>
                        finish(
                          null,
                          { walls: [], openings: [], items: [], labels: [] },
                          { underlay: { src: img.src, x: 0, y: 0, scale: realW / img.w, w: img.w, h: img.h, opacity: 0.6, visible: true } },
                        )
                      }
                    >
                      Calcar a mano sobre la imagen
                    </button>
                  </div>
                  <p className="muted small">
                    La detección es geométrica (sin IA): reconoce trazos gruesos, oscuros, horizontales y verticales. Muros curvos o en
                    diagonal hay que calcarlos.
                  </p>
                </>
              )}
            </div>
            <div className="wz-preview panel">
              {img ? (
                <div className="detect-view">
                  <img src={img.src} alt="Plano subido" />
                  {found && found.plan.walls.length > 0 && (
                    <svg
                      viewBox={`${found.underlay.x} ${found.underlay.y} ${img.w * found.underlay.scale} ${img.h * found.underlay.scale}`}
                      preserveAspectRatio="xMidYMid meet"
                    >
                      {found.plan.walls.map((w) => (
                        <line
                          key={w.id}
                          x1={w.a.x}
                          y1={w.a.y}
                          x2={w.b.x}
                          y2={w.b.y}
                          strokeWidth={Math.max(w.t, (img.w * found.underlay.scale) / 160)}
                        />
                      ))}
                    </svg>
                  )}
                </div>
              ) : (
                <div className="drop-hint">
                  <FileImage size={36} />
                  <p>Aquí verás tu plano con los muros detectados encima.</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <footer className="wz-foot">
        <button className="btn ghost" onClick={back}>
          <ArrowLeft size={16} />
          Atrás
        </button>
        {flow !== 'plan' && !isLast && (
          <button className="btn primary" onClick={next}>
            {step + 2 === names.length ? 'Generar propuestas' : 'Continuar'}
            <ArrowRight size={16} />
          </button>
        )}
        {flow !== 'plan' && isLast && (
          <button className="btn ghost" onClick={generate}>
            <Wand2 size={16} />
            Generar de nuevo
          </button>
        )}
      </footer>
    </main>
  )
}
