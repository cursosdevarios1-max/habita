// Forma de cuatro lados del asistente (terreno o cuarto): campos de medidas y un dibujo que se ajusta
// con el mouse. Los números y el dibujo son dos vistas de lo mismo: las cuatro esquinas.
import { useRef, useState, type ReactNode } from 'react'
import { solveQuad } from '../engine'
import type { Side } from '../lib/builders'
import { polyPath, snapTo } from '../lib/geo'
import {
  centroidOf,
  cornerAngle,
  diagonal,
  inside,
  isRect,
  lerp,
  locate,
  nearestSide,
  polyArea,
  rectPts,
  sideLens,
  sideSeg,
  validQuad,
} from '../lib/shape'
import type { Plan, Vec2 } from '../types'
import { ItemShape, OpeningShape, WallShape } from './PlanArt'

export function NumIn({
  label,
  value,
  onChange,
  min,
  max,
  step = 0.1,
  unit = 'm',
  big = true,
}: {
  label: string
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  step?: number
  unit?: string
  big?: boolean
}) {
  const [txt, setTxt] = useState<string | null>(null)
  return (
    <label className={`num${big ? ' big' : ''}`}>
      <span>{label}</span>
      <div>
        <input
          type="number"
          value={txt ?? String(value)}
          min={min}
          max={max}
          step={step}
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

const r2 = (x: number) => Math.round(x * 100) / 100

/** Campos de medidas: ancho × largo, o los cuatro lados con el ángulo o la diagonal que fijan la forma. */
export function ShapeFields({
  pts,
  irregular,
  onChange,
  min,
  max,
  names,
  rectNames,
}: {
  pts: Vec2[]
  irregular: boolean
  onChange: (pts: Vec2[], irregular: boolean) => void
  min: number
  max: number
  names: [string, string, string, string]
  rectNames: [string, string]
}) {
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null)
  const lens = sideLens(pts)
  const solve = (sides: number[], fix: { angle?: number; diagonal?: number }) => {
    const res = solveQuad(sides, fix)
    if (!res.ok) {
      setMsg({ tone: 'bad', text: res.error })
      return
    }
    setMsg(
      res.adjusted
        ? {
            tone: 'ok',
            text: `Con esos lados la esquina no puede quedar así: la ajusté a ${res.angle.toFixed(1)}°, el valor más cercano que cierra.`,
          }
        : null,
    )
    onChange(res.pts, true)
  }
  const setSide = (k: number, v: number) =>
    solve(
      lens.map((l, i) => (i === k ? v : l)),
      { angle: cornerAngle(pts) },
    )
  return (
    <>
      <div className="seg full">
        <button
          className={!irregular ? 'on' : ''}
          onClick={() => {
            setMsg(null)
            onChange(rectPts(r2(lens[0]), r2(lens[3])), false)
          }}
        >
          Rectangular
        </button>
        <button className={irregular ? 'on' : ''} onClick={() => onChange(pts, true)}>
          Irregular (4 lados distintos)
        </button>
      </div>
      {!irregular ? (
        <div className="grid2">
          <NumIn label={rectNames[0]} value={r2(lens[0])} min={min} max={max} onChange={(v) => onChange(rectPts(v, r2(lens[3])), false)} />
          <NumIn label={rectNames[1]} value={r2(lens[3])} min={min} max={max} onChange={(v) => onChange(rectPts(r2(lens[0]), v), false)} />
        </div>
      ) : (
        <>
          <div className="grid2">
            {names.map((n, k) => (
              <NumIn key={k} label={n} value={r2(lens[k])} min={min * 0.5} max={max} onChange={(v) => setSide(k, v)} />
            ))}
          </div>
          <p className="muted small">
            Cuatro lados no bastan para fijar la forma: falta un ángulo o una diagonal. Si no los tienes, deja 90° y ajusta el dibujo.
          </p>
          <div className="grid2">
            <NumIn
              label="Ángulo de la esquina de abajo a la izquierda"
              value={Math.round(cornerAngle(pts) * 10) / 10}
              min={25}
              max={155}
              step={1}
              unit="°"
              onChange={(v) => solve(lens, { angle: v })}
            />
            <NumIn
              label="o diagonal: abajo‑derecha a arriba‑izquierda"
              value={r2(diagonal(pts))}
              min={0.5}
              max={max * 2}
              onChange={(v) => solve(lens, { diagonal: v })}
            />
          </div>
          {msg && <p className={`shape-msg ${msg.tone}`}>{msg.text}</p>}
        </>
      )}
    </>
  )
}

export type Mark = { id: string; side: Side; at: number; label: string }
export type Spot = { id: string; u: number; v: number; label: string }

type Drag = { type: 'corner' | 'side'; i: number; start: Vec2[]; grab: Vec2 } | { type: 'mark' | 'spot'; id: string }

/**
 * Dibujo editable: se arrastran esquinas y lados para cambiar las medidas, y las marcas (puerta, ventanas,
 * contactos) y focos para colocarlos. Con forma rectangular los lados se mantienen a escuadra.
 */
export function ShapeEditor({
  pts,
  irregular,
  min,
  max,
  onChange,
  plan,
  marks = [],
  onMark,
  spots = [],
  onSpot,
  north,
  children,
}: {
  pts: Vec2[]
  irregular: boolean
  min: number
  max: number
  onChange: (pts: Vec2[]) => void
  plan?: Plan
  marks?: Mark[]
  onMark?: (id: string, side: Side, at: number) => void
  spots?: Spot[]
  onSpot?: (id: string, u: number, v: number) => void
  north?: number | null
  children?: ReactNode
}) {
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<Drag | null>(null)
  // mientras se arrastra el encuadre no cambia: si no, el dibujo se movería bajo el cursor
  const [frozen, setFrozen] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const [active, setActive] = useState('')

  const xs = pts.map((q) => q.x),
    ys = pts.map((q) => q.y)
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  const pad = Math.max(0.9, span * 0.2)
  const fit = {
    x: Math.min(...xs) - pad,
    y: Math.min(...ys) - pad,
    w: Math.max(...xs) - Math.min(...xs) + pad * 2,
    h: Math.max(...ys) - Math.min(...ys) + pad * 2,
  }
  const box = frozen ?? fit
  const unit = Math.max(box.w, box.h)
  const fs = unit / 30
  const hr = unit / 75
  const c = centroidOf(pts)
  const lens = sideLens(pts)
  const walls = plan ? new Map(plan.walls.map((w) => [w.id, w])) : null

  const toPlan = (e: React.PointerEvent): Vec2 | null => {
    const m = svg.current?.getScreenCTM()
    if (!m) return null
    const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return { x: q.x, y: q.y }
  }
  const begin = (d: Drag, key: string) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    drag.current = d
    setFrozen(fit)
    setActive(key)
    svg.current?.setPointerCapture(e.pointerId)
  }
  const end = (e: React.PointerEvent) => {
    if (!drag.current) return
    drag.current = null
    setFrozen(null)
    setActive('')
    svg.current?.releasePointerCapture(e.pointerId)
  }
  const sn = (x: number) => snapTo(x, 0.05)
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    const q = d && toPlan(e)
    if (!d || !q) return
    if ('id' in d) {
      if (d.type === 'mark') {
        const hit = nearestSide(pts, q)
        onMark?.(d.id, hit.side, Math.max(0.04, Math.min(0.96, hit.at)))
      } else {
        const uv = locate(pts, q)
        onSpot?.(d.id, Math.max(0.06, Math.min(0.94, uv.u)), Math.max(0.06, Math.min(0.94, uv.v)))
      }
      return
    }
    const s = d.start
    const cl = (v: number) => Math.max(min, Math.min(max, v))
    let next: Vec2[] | null = null
    if (!irregular) {
      // a escuadra: solo cambian ancho y largo
      let x0 = s[3].x,
        x1 = s[1].x,
        y0 = s[3].y,
        y1 = s[1].y
      const left = () => (x0 = x1 - cl(x1 - sn(q.x)))
      const right = () => (x1 = x0 + cl(sn(q.x) - x0))
      const top = () => (y0 = y1 - cl(y1 - sn(q.y)))
      const bottom = () => (y1 = y0 + cl(sn(q.y) - y0))
      if (d.type === 'corner') {
        if (d.i === 0 || d.i === 3) left()
        else right()
        if (d.i === 0 || d.i === 1) bottom()
        else top()
      } else [bottom, right, top, left][d.i]()
      next = rectPts(x1 - x0, y1 - y0, x0, y0)
    } else if (d.type === 'corner') {
      // las dos esquinas del frente solo se deslizan: el frente se mantiene horizontal
      const p = d.i < 2 ? { x: sn(q.x), y: s[d.i].y } : { x: sn(q.x), y: sn(q.y) }
      next = s.map((o, k) => (k === d.i ? p : o))
    } else {
      const dx = sn(q.x - d.grab.x),
        dy = sn(q.y - d.grab.y)
      const a = d.i,
        b = (d.i + 1) % 4
      let off: Vec2
      if (d.i === 0) off = { x: 0, y: dy }
      else if (d.i === 2) {
        // el fondo se desplaza paralelo a sí mismo
        const l = Math.hypot(s[b].x - s[a].x, s[b].y - s[a].y) || 1
        const nx = -(s[b].y - s[a].y) / l,
          ny = (s[b].x - s[a].x) / l
        const k = sn((q.x - d.grab.x) * nx + (q.y - d.grab.y) * ny)
        off = { x: nx * k, y: ny * k }
      } else off = { x: dx, y: 0 }
      next = s.map((o, k) => (k === a || k === b ? { x: o.x + off.x, y: o.y + off.y } : o))
    }
    if (next && validQuad(next, irregular ? min * 0.5 : min, max)) onChange(next)
  }

  return (
    <svg
      ref={svg}
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      className={`plan-art shape-ed${frozen ? ' dragging' : ''}`}
      preserveAspectRatio="xMidYMid meet"
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <path d={polyPath(pts)} className="sh-fill" />
      {children}
      {plan && plan.items.map((it) => <ItemShape key={it.id} it={it} />)}
      {plan && plan.walls.map((w) => <WallShape key={w.id} wall={w} />)}
      {plan &&
        plan.openings.map((o) => {
          const w = walls!.get(o.wall)
          return w ? <OpeningShape key={o.id} o={o} wall={w} /> : null
        })}
      {!plan && <path d={polyPath(pts)} className="sh-line" />}

      {/* cotas: cada lado con su medida */}
      {pts.map((a, k) => {
        const b = pts[(k + 1) % 4]
        const m = lerp(a, b, 0.5)
        const l = Math.hypot(m.x - c.x, m.y - c.y) || 1
        const nx = (m.x - c.x) / l,
          ny = (m.y - c.y) / l
        const off = fs * 1.7
        // a los costados el texto crece hacia afuera para no tapar el muro
        const anchor = Math.abs(nx) > 0.6 ? (nx < 0 ? 'end' : 'start') : 'middle'
        return (
          <text
            key={k}
            x={m.x + nx * off * (anchor === 'middle' ? 1 : 0.75)}
            y={m.y + ny * off + fs * 0.35}
            fontSize={fs}
            textAnchor={anchor}
            className={`sh-dim${active === `s${k}` || active === `c${k}` || active === `c${(k + 1) % 4}` ? ' on' : ''}`}
          >
            {lens[k].toFixed(2)} m
          </text>
        )
      })}

      {north != null && (
        <g transform={`translate(${box.x + box.w - fs * 2.6} ${box.y + fs * 2.8})`} className="sh-north">
          <path
            transform={`rotate(${-north})`}
            d={`M 0 ${-fs * 1.3} L ${fs * 0.5} ${fs * 0.7} L 0 ${fs * 0.35} L ${-fs * 0.5} ${fs * 0.7} Z`}
          />
          <text
            x={-Math.sin((north * Math.PI) / 180) * fs * 2}
            y={-Math.cos((north * Math.PI) / 180) * fs * 2 + fs * 0.3}
            fontSize={fs * 0.8}
            textAnchor="middle"
          >
            N
          </text>
        </g>
      )}

      {/* lados y esquinas */}
      {pts.map((a, k) => {
        const b = pts[(k + 1) % 4]
        const m = lerp(a, b, 0.5)
        const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
        return (
          <g
            key={`s${k}`}
            transform={`translate(${m.x} ${m.y}) rotate(${ang})`}
            className={`sh-side${active === `s${k}` ? ' on' : ''}`}
            style={{ cursor: k % 2 === 0 ? 'ns-resize' : 'ew-resize' }}
            onPointerDown={begin({ type: 'side', i: k, start: pts, grab: m }, `s${k}`)}
          >
            <rect x={-hr * 3.2} y={-hr * 2.2} width={hr * 6.4} height={hr * 4.4} fill="transparent" />
            <rect x={-hr * 2} y={-hr * 0.7} width={hr * 4} height={hr * 1.4} rx={hr * 0.7} />
          </g>
        )
      })}
      {pts.map((q, k) => (
        <g
          key={`c${k}`}
          className={`sh-corner${active === `c${k}` ? ' on' : ''}`}
          style={{ cursor: irregular && k < 2 ? 'ew-resize' : k % 2 === 0 ? 'nesw-resize' : 'nwse-resize' }}
          onPointerDown={begin({ type: 'corner', i: k, start: pts, grab: q }, `c${k}`)}
        >
          <circle cx={q.x} cy={q.y} r={hr * 2.6} fill="transparent" />
          <circle cx={q.x} cy={q.y} r={hr * 1.15} />
        </g>
      ))}

      {/* puerta, ventanas y contactos: se deslizan por los muros */}
      {marks.map((mk) => {
        const [a, b] = sideSeg(pts, mk.side)
        const q = lerp(a, b, mk.at)
        return (
          <g key={mk.id} className={`sh-mark${active === mk.id ? ' on' : ''}`} onPointerDown={begin({ type: 'mark', id: mk.id }, mk.id)}>
            <title>{mk.label}: arrástrala por los muros</title>
            <circle cx={q.x} cy={q.y} r={hr * 2.4} />
          </g>
        )
      })}
      {spots.map((sp) => {
        const q = inside(pts, sp.u, sp.v)
        return (
          <g key={sp.id} className={`sh-mark${active === sp.id ? ' on' : ''}`} onPointerDown={begin({ type: 'spot', id: sp.id }, sp.id)}>
            <title>{sp.label}: arrástralo a su lugar</title>
            <circle cx={q.x} cy={q.y} r={hr * 2.4} />
          </g>
        )
      })}
    </svg>
  )
}

export const shapeSummary = (pts: Vec2[]) => {
  const l = sideLens(pts).map((x) => +x.toFixed(2))
  return isRect(pts) ? `${l[0]} × ${l[3]} m` : l.join(' × ') + ' m'
}

export { polyArea }
