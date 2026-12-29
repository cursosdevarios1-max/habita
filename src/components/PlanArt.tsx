// Piezas de dibujo del plano 2D (SVG en metros), compartidas por el editor y las vistas previas.
import { memo, type ReactNode } from 'react'
import { groupOf, isFixture, roomColor } from '../lib/catalog'
import { planBounds, polyPath, wallAngle, wallLen } from '../lib/geo'
import type { Item, Opening, Plan, Room, Vec2, Wall } from '../types'

export function WallShape({
  wall,
  selected,
  onPointerDown,
}: {
  wall: Wall
  selected?: boolean
  onPointerDown?: (e: React.PointerEvent) => void
}) {
  const L = wallLen(wall)
  const ang = (wallAngle(wall) * 180) / Math.PI
  const e = wall.t / 2
  return (
    <g
      transform={`translate(${wall.a.x} ${wall.a.y}) rotate(${ang})`}
      onPointerDown={onPointerDown}
      className={onPointerDown ? 'hit' : undefined}
    >
      <rect x={-e} y={-e} width={L + wall.t} height={wall.t} className={`pl-wall${selected ? ' sel' : ''}`} />
      {onPointerDown && <rect x={0} y={-0.18} width={L} height={0.36} fill="transparent" />}
    </g>
  )
}

export function OpeningShape({
  o,
  wall,
  selected,
  onPointerDown,
}: {
  o: Opening
  wall: Wall
  selected?: boolean
  onPointerDown?: (e: React.PointerEvent) => void
}) {
  const ang = (wallAngle(wall) * 180) / Math.PI
  const t = wall.t
  const x0 = o.pos - o.w / 2
  const sgn = o.flip ? -1 : 1
  let inner: ReactNode = null
  if (o.kind === 'window') {
    inner = (
      <>
        <rect x={x0} y={-t / 2} width={o.w} height={t} className="pl-cut" />
        <rect x={x0} y={-t / 2} width={o.w} height={t} className="pl-win" />
        <line x1={x0} y1={0} x2={x0 + o.w} y2={0} className="pl-win-line" />
      </>
    )
  } else if (o.kind === 'door') {
    const r = o.w
    inner = (
      <>
        <rect x={x0} y={-t / 2 - 0.01} width={o.w} height={t + 0.02} className="pl-cut" />
        <path d={`M ${x0} 0 L ${x0} ${sgn * r} A ${r} ${r} 0 0 ${sgn > 0 ? 0 : 1} ${x0 + r} 0`} className="pl-door-arc" />
        <line x1={x0} y1={0} x2={x0} y2={sgn * r} className="pl-door-leaf" />
      </>
    )
  } else {
    inner = (
      <>
        <rect x={x0} y={-t / 2 - 0.01} width={o.w} height={t + 0.02} className="pl-cut" />
        <line x1={x0} y1={0} x2={x0 + o.w} y2={0} className="pl-open-line" />
      </>
    )
  }
  return (
    <g
      transform={`translate(${wall.a.x} ${wall.a.y}) rotate(${ang})`}
      onPointerDown={onPointerDown}
      className={`${onPointerDown ? 'hit ' : ''}${selected ? 'sel-op' : ''}`}
    >
      {inner}
      {selected && <rect x={x0 - 0.04} y={-t / 2 - 0.06} width={o.w + 0.08} height={t + 0.12} className="pl-sel-box" rx={0.04} />}
      {onPointerDown && <rect x={x0} y={-0.22} width={o.w} height={0.44} fill="transparent" />}
    </g>
  )
}

/** Símbolo en planta de un mueble, en su marco local (frente hacia +y). */
export const ItemSymbol = memo(function ItemSymbol({ kind, w, d }: { kind: string; w: number; d: number }) {
  const g = groupOf(kind)
  const x = -w / 2
  const y = -d / 2
  const r = Math.min(0.06, w / 6, d / 6)
  const base = <rect x={x} y={y} width={w} height={d} rx={r} className="it-body" />
  switch (g) {
    case 'bed': {
      const n = w > 1.2 ? 2 : 1
      const pw = n === 2 ? w * 0.4 : w * 0.6
      return (
        <>
          {base}
          <rect x={x} y={y} width={w} height={0.08} className="it-solid" />
          {Array.from({ length: n }).map((_, i) => (
            <rect
              key={i}
              x={n === 2 ? (i ? 0.04 : -pw - 0.04) : -pw / 2}
              y={y + 0.16}
              width={pw}
              height={0.34}
              rx={0.07}
              className="it-detail"
            />
          ))}
          <path d={`M ${x} ${y + d * 0.38} H ${-x} V ${-y} H ${x} Z`} className="it-soft" />
          <line x1={x} y1={y + d * 0.38} x2={-x} y2={y + d * 0.38} className="it-line" />
        </>
      )
    }
    case 'sofa':
    case 'armchair':
      return (
        <>
          {base}
          <rect x={x} y={y} width={w} height={0.22} rx={r} className="it-solid" />
          <rect x={x} y={y} width={0.17} height={d} rx={r} className="it-solid" />
          <rect x={-x - 0.17} y={y} width={0.17} height={d} rx={r} className="it-solid" />
          {g === 'sofa' &&
            Array.from({ length: (w > 1.9 ? 3 : 2) - 1 }).map((_, i, a) => {
              const sx = x + 0.17 + ((w - 0.34) * (i + 1)) / (a.length + 1)
              return <line key={i} x1={sx} y1={y + 0.22} x2={sx} y2={-y} className="it-line" />
            })}
        </>
      )
    case 'chair':
    case 'ochair':
      return (
        <>
          <rect x={x + 0.03} y={y + 0.03} width={w - 0.06} height={d - 0.06} rx={g === 'ochair' ? w / 3 : 0.08} className="it-body" />
          <rect x={x + 0.05} y={y} width={w - 0.1} height={0.09} rx={0.04} className="it-solid" />
        </>
      )
    case 'desk':
      return (
        <>
          {base}
          <rect x={-0.28} y={y + 0.14} width={0.56} height={0.05} className="it-solid" />
          <rect x={-0.2} y={-y - 0.3} width={0.4} height={0.14} rx={0.02} className="it-detail" />
        </>
      )
    case 'tv':
      return (
        <>
          {base}
          <rect x={-Math.min(w * 0.42, 0.72)} y={-0.03} width={Math.min(w * 0.84, 1.44)} height={0.06} className="it-solid" />
        </>
      )
    case 'wardrobe':
      return (
        <>
          {base}
          <path d={`M ${x} ${y} L ${-x} ${-y} M ${-x} ${y} L ${x} ${-y}`} className="it-line" />
        </>
      )
    case 'shelf':
    case 'dresser':
      return (
        <>
          {base}
          <line x1={x} y1={0} x2={-x} y2={0} className="it-line" />
        </>
      )
    case 'rug':
      return <rect x={x} y={y} width={w} height={d} rx={0.08} className="it-rug" />
    case 'mat':
      return <rect x={x} y={y} width={w} height={d} rx={0.1} className="it-mat" />
    case 'plant':
      return (
        <>
          <circle r={w / 2} className="it-plant" />
          <circle r={w / 4} className="it-plant2" />
        </>
      )
    case 'ceiling':
      return (
        <>
          <circle r={0.2} className="it-fix" />
          <path
            d="M -0.3 0 H -0.2 M 0.2 0 H 0.3 M 0 -0.3 V -0.2 M 0 0.2 V 0.3 M -0.21 -0.21 L -0.14 -0.14 M 0.14 0.14 L 0.21 0.21 M -0.21 0.21 L -0.14 0.14 M 0.14 -0.14 L 0.21 -0.21"
            className="it-line"
          />
        </>
      )
    case 'outlet':
      return (
        <>
          <circle r={0.1} cy={0.06} className="it-fix on" />
          <path d="M -0.035 0.02 V 0.1 M 0.035 0.02 V 0.1" className="it-line" />
        </>
      )
    case 'lamp':
      return (
        <>
          <circle r={w / 2} className="it-body" />
          <path d={`M ${-w / 4} 0 H ${w / 4} M 0 ${-w / 4} V ${w / 4}`} className="it-line" />
        </>
      )
    case 'toilet':
      return (
        <>
          <rect x={x} y={y} width={w} height={0.2} rx={0.03} className="it-body" />
          <ellipse cx={0} cy={y + 0.2 + (d - 0.2) / 2} rx={w / 2 - 0.02} ry={(d - 0.2) / 2} className="it-body" />
        </>
      )
    case 'basin':
      return (
        <>
          {base}
          <ellipse cx={0} cy={0.03} rx={w * 0.3} ry={d * 0.26} className="it-detail" />
        </>
      )
    case 'shower':
      return (
        <>
          {base}
          <path d={`M ${x} ${y} L ${-x} ${-y} M ${-x} ${y} L ${x} ${-y}`} className="it-line" />
          <circle r={0.05} className="it-solid" />
        </>
      )
    case 'tub':
      return (
        <>
          {base}
          <rect x={x + 0.08} y={y + 0.08} width={w - 0.16} height={d - 0.16} rx={Math.min(d / 2 - 0.08, 0.3)} className="it-detail" />
        </>
      )
    case 'stove':
      return (
        <>
          {base}
          {[-1, 1].map((sx) =>
            [-1, 1].map((sy) => <circle key={`${sx}${sy}`} cx={(sx * w) / 4.4} cy={(sy * d) / 4.4} r={0.08} className="it-detail" />),
          )}
        </>
      )
    case 'sink':
      return (
        <>
          {base}
          <rect x={-w * 0.3} y={-d * 0.25} width={w * 0.6} height={d * 0.55} rx={0.05} className="it-detail" />
        </>
      )
    case 'fridge':
    case 'counter':
    case 'island':
      return (
        <>
          {base}
          <line x1={x} y1={-y - 0.06} x2={-x} y2={-y - 0.06} className="it-line" />
        </>
      )
    case 'washer':
      return (
        <>
          {base}
          <circle r={w * 0.3} className="it-detail" />
        </>
      )
    case 'table':
    case 'coffee':
      return <rect x={x} y={y} width={w} height={d} rx={0.05} className="it-body it-wood" />
    case 'car':
      return (
        <>
          <rect x={x} y={y} width={w} height={d} rx={0.35} className="it-body" />
          <rect x={x + 0.14} y={y + d * 0.24} width={w - 0.28} height={d * 0.5} rx={0.2} className="it-detail" />
        </>
      )
    case 'cardio':
      return (
        <>
          {base}
          <rect x={x + 0.1} y={y + 0.3} width={w - 0.2} height={d - 0.4} rx={0.04} className="it-detail" />
        </>
      )
    default:
      return base
  }
})

export function ItemShape({ it, cls = '', onPointerDown }: { it: Item; cls?: string; onPointerDown?: (e: React.PointerEvent) => void }) {
  return (
    <g transform={`translate(${it.x} ${it.y}) rotate(${it.rot})`} className={`pl-item ${cls}`} onPointerDown={onPointerDown}>
      <ItemSymbol kind={it.kind} w={it.w} d={it.d} />
    </g>
  )
}

/** Vista previa estática de un plano. */
export function PlanArt({
  plan,
  rooms,
  pad = 0.5,
  labels = false,
  className = '',
  lot,
}: {
  plan: Plan
  rooms: Room[]
  pad?: number
  labels?: boolean
  className?: string
  lot?: Vec2[]
}) {
  let b = planBounds(plan, pad)
  if (lot?.length) {
    const x0 = Math.min(b.x0, ...lot.map((q) => q.x - pad)),
      y0 = Math.min(b.y0, ...lot.map((q) => q.y - pad))
    const x1 = Math.max(b.x1, ...lot.map((q) => q.x + pad)),
      y1 = Math.max(b.y1, ...lot.map((q) => q.y + pad))
    b = { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 }
  }
  const walls = new Map(plan.walls.map((w) => [w.id, w]))
  const fs = Math.max(b.w, b.h) / 26
  return (
    <svg viewBox={`${b.x0} ${b.y0} ${b.w} ${b.h}`} className={`plan-art ${className}`} preserveAspectRatio="xMidYMid meet">
      {lot && lot.length > 2 && <path d={polyPath(lot)} className="pl-lot" />}
      {rooms.map((r) => (
        <path key={r.id} d={polyPath(r.poly)} fill={roomColor(r.type)} className="pl-room" />
      ))}
      {plan.items
        .filter((i) => groupOf(i.kind) === 'rug')
        .map((it) => (
          <ItemShape key={it.id} it={it} />
        ))}
      {plan.items
        .filter((i) => groupOf(i.kind) !== 'rug' && !isFixture(i.kind))
        .map((it) => (
          <ItemShape key={it.id} it={it} />
        ))}
      {plan.items
        .filter((i) => isFixture(i.kind))
        .map((it) => (
          <ItemShape key={it.id} it={it} />
        ))}
      {plan.walls.map((w) => (
        <WallShape key={w.id} wall={w} />
      ))}
      {plan.openings.map((o) => {
        const w = walls.get(o.wall)
        return w ? <OpeningShape key={o.id} o={o} wall={w} /> : null
      })}
      {labels &&
        rooms.map((r) => {
          // la etiqueta se encoge para caber en el cuarto y se omite si no cabe
          const xs = r.poly.map((q) => q.x)
          const rw = Math.max(...xs) - Math.min(...xs) - 0.3
          const f = Math.min(fs, rw / (r.name.length * 0.58))
          if (f < fs * 0.45) return null
          return (
            <text key={r.id} x={r.cx} y={r.cy + f * 0.35} fontSize={f} className="pl-label" textAnchor="middle">
              {r.name}
            </text>
          )
        })}
    </svg>
  )
}
