import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Maximize, Minus, Plus } from 'lucide-react'
import { groupOf, roomColor } from '../lib/catalog'
import {
  add,
  clamp,
  dist,
  dot,
  endpointsAt,
  fmtArea,
  fmtM,
  itemAxes,
  mul,
  nearestWall,
  norm,
  perp,
  planBounds,
  polyPath,
  project,
  snapItemToWalls,
  snapTo,
  sub,
  uid,
  wallDir,
  wallLen,
  pointInPoly,
} from '../lib/geo'
import { useStore } from '../store'
import type { Opening, Plan, Vec2, Wall } from '../types'
import { ItemShape, OpeningShape, WallShape } from './PlanArt'

type Vp = { k: number; tx: number; ty: number }

type Drag =
  | { mode: 'pan'; sx: number; sy: number; tx: number; ty: number; moved: boolean }
  | { mode: 'item'; id: string; off: Vec2 }
  | { mode: 'rotate'; id: string }
  | { mode: 'wall'; id: string; start: Vec2; orig: Plan }
  | { mode: 'endpoint'; at: Vec2; orig: Plan }
  | { mode: 'opening'; id: string }
  | { mode: 'rect'; start: Vec2 }
  | null

const GRID = 0.05

export function PlanEditor({ compact = false }: { compact?: boolean }) {
  const project = useStore((s) => s.project)!
  const plan = project.plan
  const rooms = useStore((s) => s.rooms)
  const tool = useStore((s) => s.tool)
  const selection = useStore((s) => s.selection)
  const report = useStore((s) => s.report)
  const highlight = useStore((s) => s.highlight)
  const showDims = useStore((s) => s.scene.dims)
  const showFurniture = useStore((s) => s.scene.furniture)
  const { setPlan, beginChange, select, updateItem, setTool, addItem, patchProject, notify } = useStore.getState()

  const wrapRef = useRef<HTMLDivElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const [vp, setVp] = useState<Vp>({ k: 60, tx: 300, ty: 200 })
  const vpRef = useRef(vp)
  vpRef.current = vp
  const drag = useRef<Drag>(null)
  const [cursor, setCursor] = useState<Vec2 | null>(null)
  const [draft, setDraft] = useState<Vec2 | null>(null) // inicio del muro en curso
  const [chainStart, setChainStart] = useState<Vec2 | null>(null)
  const [rect, setRect] = useState<{ a: Vec2; b: Vec2 } | null>(null)
  const [measure, setMeasure] = useState<Vec2[]>([])
  const [calib, setCalib] = useState<Vec2[]>([])
  const [calibReal, setCalibReal] = useState('')

  const walls = useMemo(() => new Map(plan.walls.map((w) => [w.id, w])), [plan.walls])
  const badItems = useMemo(() => new Set(report.issues.filter((i) => i.sev === 'bad').flatMap((i) => i.items)), [report])
  const warnItems = useMemo(() => new Set(report.issues.filter((i) => i.sev === 'warn').flatMap((i) => i.items)), [report])

  const fit = useCallback(() => {
    const el = wrapRef.current
    if (!el) return
    const b = planBounds(useStore.getState().project!.plan, 1.2)
    const W = el.clientWidth,
      H = el.clientHeight
    // en la vista dividida el plano tiene su propio recuadro, sin paneles encima
    const padL = compact ? 16 : 330,
      padR = compact ? 16 : 350
    const availW = Math.max(200, W - padL - padR)
    const k = clamp(Math.min(availW / b.w, (H - (compact ? 90 : 150)) / b.h), 12, 220)
    setVp({ k, tx: padL + availW / 2 - b.cx * k, ty: H / 2 + (compact ? -8 : 10) - b.cy * k })
  }, [compact])

  useLayoutEffect(() => {
    fit()
  }, [project.id, fit])

  // si el recuadro cambia de tamaño (vista dividida, ventana), se vuelve a encuadrar
  useEffect(() => {
    const el = wrapRef.current
    if (!el || !compact) return
    let w = el.clientWidth,
      h = el.clientHeight
    const ro = new ResizeObserver(() => {
      if (Math.abs(el.clientWidth - w) + Math.abs(el.clientHeight - h) > 40) {
        w = el.clientWidth
        h = el.clientHeight
        fit()
      }
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [compact, fit])

  useEffect(() => {
    setDraft(null)
    setChainStart(null)
    setRect(null)
    setMeasure([])
    setCalib([])
  }, [tool])

  const toWorld = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = svgRef.current!.getBoundingClientRect()
    const { k, tx, ty } = vpRef.current
    return { x: (e.clientX - r.left - tx) / k, y: (e.clientY - r.top - ty) / k }
  }

  /** ajusta un punto a extremos de muros, muros, ejes y cuadrícula */
  const snapPoint = (q: Vec2, from: Vec2 | null, free: boolean): Vec2 => {
    if (free) return q
    const tol = 12 / vpRef.current.k
    let best: Vec2 | null = null
    let bd = tol
    const cur = useStore.getState().project!.plan
    for (const w of cur.walls)
      for (const p of [w.a, w.b]) {
        const d = dist(p, q)
        if (d < bd) {
          bd = d
          best = p
        }
      }
    if (best) return best
    let out = { x: snapTo(q.x, GRID), y: snapTo(q.y, GRID) }
    if (from) {
      const dx = Math.abs(out.x - from.x),
        dy = Math.abs(out.y - from.y)
      if (dy < dx * 0.12) out = { x: out.x, y: from.y }
      else if (dx < dy * 0.12) out = { x: from.x, y: out.y }
    }
    const nw = nearestWall(cur, out, 8 / vpRef.current.k)
    if (nw) {
      // conserva el eje bloqueado si lo hay
      const p = nw.p
      if (from && Math.abs(out.y - from.y) < 1e-9 && Math.abs(nw.wall.a.x - nw.wall.b.x) < 1e-6) return { x: nw.wall.a.x, y: from.y }
      if (from && Math.abs(out.x - from.x) < 1e-9 && Math.abs(nw.wall.a.y - nw.wall.b.y) < 1e-6) return { x: from.x, y: nw.wall.a.y }
      return p
    }
    return out
  }

  // ---------- rueda: zoom ----------
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      const mx = e.clientX - r.left,
        my = e.clientY - r.top
      setVp((v) => {
        const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.012 : 0.0016))
        const k = clamp(v.k * f, 8, 400)
        return { k, tx: mx - ((mx - v.tx) / v.k) * k, ty: my - ((my - v.ty) / v.k) * k }
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  const zoomBy = (f: number) => {
    const el = wrapRef.current!
    const mx = el.clientWidth / 2,
      my = el.clientHeight / 2
    setVp((v) => {
      const k = clamp(v.k * f, 8, 400)
      return { k, tx: mx - ((mx - v.tx) / v.k) * k, ty: my - ((my - v.ty) / v.k) * k }
    })
  }

  // ---------- acciones de herramienta ----------
  const addWall = (a: Vec2, b: Vec2) => {
    if (dist(a, b) < 0.1) return
    const cur = useStore.getState().project!.plan
    const h = cur.walls[0]?.h ?? 2.6
    setPlan({ walls: [...cur.walls, { id: uid('w'), a, b, t: 0.12, h }] })
  }

  const placeOpening = (q: Vec2, kind: 'door' | 'window') => {
    const cur = useStore.getState().project!.plan
    const nw = nearestWall(cur, q, 0.5)
    if (!nw) return notify('Haz clic sobre un muro para colocarla.')
    const L = wallLen(nw.wall)
    const w = Math.min(kind === 'door' ? 0.85 : 1.2, L - 0.2)
    if (w < 0.5) return notify('El muro es muy corto.')
    const pos = clamp(snapTo(nw.t * L, GRID), w / 2 + 0.05, L - w / 2 - 0.05)
    const o: Opening = {
      id: uid('o'),
      wall: nw.wall.id,
      kind,
      pos,
      w,
      h: kind === 'door' ? 2.1 : 1.2,
      sill: kind === 'door' ? 0 : 0.9,
      flip: false,
    }
    setPlan({ openings: [...cur.openings, o] })
    select({ type: 'opening', id: o.id })
  }

  const erase = (type: 'item' | 'wall' | 'opening', id: string) => {
    const cur = useStore.getState().project!.plan
    if (type === 'item') setPlan({ items: cur.items.filter((i) => i.id !== id) })
    if (type === 'opening') setPlan({ openings: cur.openings.filter((o) => o.id !== id) })
    if (type === 'wall') setPlan({ walls: cur.walls.filter((w) => w.id !== id), openings: cur.openings.filter((o) => o.wall !== id) })
  }

  // ---------- puntero ----------
  const capture = (e: React.PointerEvent) => {
    try {
      svgRef.current?.setPointerCapture(e.pointerId)
    } catch {
      /* noop */
    }
  }

  const onBgDown = (e: React.PointerEvent) => {
    const q = toWorld(e)
    if (e.button === 1 || e.button === 2 || (tool === 'select' && e.button === 0)) {
      drag.current = { mode: 'pan', sx: e.clientX, sy: e.clientY, tx: vp.tx, ty: vp.ty, moved: false }
      capture(e)
      return
    }
    if (e.button !== 0) return
    if (tool === 'wall') {
      const p = snapPoint(q, draft, e.altKey)
      if (!draft) {
        setDraft(p)
        setChainStart(p)
      } else {
        addWall(draft, p)
        const closes = chainStart && dist(p, chainStart) < 0.03
        const joins = endpointsAt(plan, p).length > 0 || !!nearestWall(plan, p, 0.02)
        if (closes || joins) {
          setDraft(null)
          setChainStart(null)
        } else setDraft(p)
      }
    } else if (tool === 'room') {
      const p = snapPoint(q, null, e.altKey)
      drag.current = { mode: 'rect', start: p }
      setRect({ a: p, b: p })
      capture(e)
    } else if (tool === 'door' || tool === 'window') {
      placeOpening(q, tool)
    } else if (tool === 'measure') {
      const p = snapPoint(q, null, e.altKey)
      setMeasure((m) => (m.length >= 2 ? [p] : [...m, p]))
    } else if (tool === 'calibrate') {
      const next = calib.length >= 2 ? [q] : [...calib, q]
      setCalib(next)
      // con dos puntos aparece la tarjeta que pide la distancia real
      if (next.length === 2) setCalibReal(dist(next[0], next[1]).toFixed(2))
    }
  }

  const applyCalib = () => {
    const u = project.underlay
    const real = parseFloat(calibReal.replace(',', '.'))
    const measured = calib.length === 2 ? dist(calib[0], calib[1]) : 0
    if (u && real > 0 && measured > 0.01) {
      const f = real / measured
      // escala alrededor del primer punto
      patchProject({
        underlay: { ...u, scale: u.scale * f, x: calib[0].x - (calib[0].x - u.x) * f, y: calib[0].y - (calib[0].y - u.y) * f },
      })
      notify(`Escala ajustada: ${(1 / (u.scale * f)).toFixed(0)} px por metro.`)
    } else if (u) {
      return notify('Escribe una distancia mayor que cero.')
    }
    setCalib([])
    setTool('select')
  }
  const cancelCalib = () => {
    setCalib([])
    setTool('select')
  }

  const onMove = (e: React.PointerEvent) => {
    const q = toWorld(e)
    const d = drag.current
    if (!d) {
      if (tool !== 'select') setCursor(tool === 'wall' ? snapPoint(q, draft, e.altKey) : q)
      return
    }
    const cur = useStore.getState().project!.plan
    if (d.mode === 'pan') {
      const dx = e.clientX - d.sx,
        dy = e.clientY - d.sy
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true
      setVp((v) => ({ ...v, tx: d.tx + dx, ty: d.ty + dy }))
    } else if (d.mode === 'item') {
      const it = cur.items.find((i) => i.id === d.id)
      if (!it) return
      let nx = q.x - d.off.x,
        ny = q.y - d.off.y
      if (!e.altKey) {
        nx = snapTo(nx, GRID)
        ny = snapTo(ny, GRID)
      }
      let next = { ...it, x: nx, y: ny }
      if (!e.altKey && groupOf(it.kind) !== 'rug') next = snapItemToWalls(next, cur)
      updateItem(it.id, { x: next.x, y: next.y }, false)
    } else if (d.mode === 'rotate') {
      const it = cur.items.find((i) => i.id === d.id)
      if (!it) return
      let rot = (Math.atan2(q.y - it.y, q.x - it.x) * 180) / Math.PI - 90
      if (!e.altKey) rot = snapTo(rot, 15)
      updateItem(it.id, { rot: ((rot % 360) + 360) % 360 }, false)
    } else if (d.mode === 'wall') {
      const w0 = d.orig.walls.find((w) => w.id === d.id)
      if (!w0) return
      const n = perp(wallDir(w0))
      const amt = snapTo(dot(sub(q, d.start), n), GRID)
      const delta = mul(n, amt)
      const moved = new Map<string, { a?: Vec2; b?: Vec2 }>()
      for (const end of ['a', 'b'] as const) {
        for (const ep of endpointsAt(d.orig, w0[end])) {
          const m = moved.get(ep.id) ?? {}
          m[ep.end] = add(w0[end], delta)
          moved.set(ep.id, m)
        }
      }
      setPlan({ walls: d.orig.walls.map((w) => (moved.has(w.id) ? { ...w, ...moved.get(w.id) } : w)) }, false)
    } else if (d.mode === 'endpoint') {
      const p = snapPoint(q, null, e.altKey)
      const eps = endpointsAt(d.orig, d.at)
      const ids = new Map(eps.map((x) => [x.id + x.end, true]))
      // al mover un extremo conserva ortogonalidad si queda casi alineado con el otro extremo
      setPlan(
        {
          walls: d.orig.walls.map((w) => {
            let nw = w
            if (ids.has(w.id + 'a')) nw = { ...nw, a: p }
            if (ids.has(w.id + 'b')) nw = { ...nw, b: p }
            return nw
          }),
        },
        false,
      )
    } else if (d.mode === 'opening') {
      const o = cur.openings.find((x) => x.id === d.id)
      const w = o && cur.walls.find((x) => x.id === o.wall)
      if (!o || !w) return
      // permite pasar a otro muro cercano
      const nw = nearestWall(cur, q, 0.6)
      const target = nw && nw.wall.id !== w.id && project_(q, w).d > 0.5 ? nw.wall : w
      const L = wallLen(target)
      if (L < o.w + 0.1) return
      const t = project_(q, target).t
      const pos = clamp(e.altKey ? t * L : snapTo(t * L, GRID), o.w / 2 + 0.05, L - o.w / 2 - 0.05)
      setPlan({ openings: cur.openings.map((x) => (x.id === o.id ? { ...x, pos, wall: target.id } : x)) }, false)
    } else if (d.mode === 'rect') {
      setRect({ a: d.start, b: snapPoint(q, null, e.altKey) })
    }
  }

  const onUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    try {
      svgRef.current?.releasePointerCapture(e.pointerId)
    } catch {
      /* noop */
    }
    if (!d) return
    if (d.mode === 'pan' && !d.moved && tool === 'select') select(null)
    if (d.mode === 'rect' && rect) {
      const x0 = Math.min(rect.a.x, rect.b.x),
        x1 = Math.max(rect.a.x, rect.b.x)
      const y0 = Math.min(rect.a.y, rect.b.y),
        y1 = Math.max(rect.a.y, rect.b.y)
      if (x1 - x0 >= 0.6 && y1 - y0 >= 0.6) {
        const cur = useStore.getState().project!.plan
        const h = cur.walls[0]?.h ?? 2.6
        const mk = (a: Vec2, b: Vec2): Wall => ({ id: uid('w'), a, b, t: 0.12, h })
        setPlan({
          walls: [
            ...cur.walls,
            mk({ x: x0, y: y0 }, { x: x1, y: y0 }),
            mk({ x: x1, y: y0 }, { x: x1, y: y1 }),
            mk({ x: x1, y: y1 }, { x: x0, y: y1 }),
            mk({ x: x0, y: y1 }, { x: x0, y: y0 }),
          ],
        })
      }
      setRect(null)
    }
  }

  const startItem = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0) return
    if (tool === 'erase') {
      e.stopPropagation()
      return erase('item', id)
    }
    if (tool !== 'select') return
    e.stopPropagation()
    const it = plan.items.find((i) => i.id === id)!
    const q = toWorld(e)
    select({ type: 'item', id })
    beginChange()
    drag.current = { mode: 'item', id, off: { x: q.x - it.x, y: q.y - it.y } }
    capture(e)
  }

  const startWall = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0) return
    if (tool === 'erase') {
      e.stopPropagation()
      return erase('wall', id)
    }
    if (tool !== 'select') return
    e.stopPropagation()
    select({ type: 'wall', id })
    beginChange()
    drag.current = { mode: 'wall', id, start: toWorld(e), orig: plan }
    capture(e)
  }

  const startOpening = (e: React.PointerEvent, id: string) => {
    if (e.button !== 0) return
    if (tool === 'erase') {
      e.stopPropagation()
      return erase('opening', id)
    }
    if (tool !== 'select') return
    e.stopPropagation()
    select({ type: 'opening', id })
    beginChange()
    drag.current = { mode: 'opening', id }
    capture(e)
  }

  const startEndpoint = (e: React.PointerEvent, at: Vec2) => {
    e.stopPropagation()
    beginChange()
    drag.current = { mode: 'endpoint', at, orig: plan }
    capture(e)
  }

  const startRotate = (e: React.PointerEvent, id: string) => {
    e.stopPropagation()
    beginChange()
    drag.current = { mode: 'rotate', id }
    capture(e)
  }

  // ---------- teclado local ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDraft(null)
        setChainStart(null)
        setMeasure([])
      }
      if (e.key === 'Enter') {
        setDraft(null)
        setChainStart(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const onDrop = (e: React.DragEvent) => {
    const kind = e.dataTransfer.getData('text/habita-kind')
    if (!kind) return
    e.preventDefault()
    const q = toWorld(e)
    addItem(kind, { x: snapTo(q.x, GRID), y: snapTo(q.y, GRID) })
  }

  const { k, tx, ty } = vp
  const px = 1 / k
  const selItem = selection?.type === 'item' ? plan.items.find((i) => i.id === selection.id) : null
  const selWall = selection?.type === 'wall' ? walls.get(selection.id) : null
  const b = planBounds(plan)
  const center = { x: b.cx, y: b.cy }
  const u = project.underlay
  const hoverWall = (tool === 'door' || tool === 'window') && cursor ? nearestWall(plan, cursor, 0.5) : null

  const sorted = useMemo(() => {
    const rugs = plan.items.filter((i) => groupOf(i.kind) === 'rug' || groupOf(i.kind) === 'mat')
    const rest = plan.items.filter((i) => !rugs.includes(i))
    return [...rugs, ...rest]
  }, [plan.items])

  const barM = [0.5, 1, 2, 5, 10].find((m) => m * k >= 70) ?? 10

  return (
    <div
      className={`plan-wrap tool-${tool} ${compact ? 'compact' : ''}`}
      ref={wrapRef}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <svg
        ref={svgRef}
        className="plan-svg"
        onPointerDown={onBgDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={() => setCursor(null)}
        onDoubleClick={() => {
          setDraft(null)
          setChainStart(null)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          setDraft(null)
          setChainStart(null)
        }}
      >
        <defs>
          <pattern id="grid-minor" width={0.5 * k} height={0.5 * k} patternUnits="userSpaceOnUse" x={tx} y={ty}>
            <path d={`M ${0.5 * k} 0 H 0 V ${0.5 * k}`} className="grid-minor" />
          </pattern>
          <pattern id="grid-major" width={k} height={k} patternUnits="userSpaceOnUse" x={tx} y={ty}>
            <path d={`M ${k} 0 H 0 V ${k}`} className="grid-major" />
          </pattern>
        </defs>
        {k > 34 && <rect width="100%" height="100%" fill="url(#grid-minor)" />}
        <rect width="100%" height="100%" fill="url(#grid-major)" />
        <g transform={`translate(${tx} ${ty}) scale(${k})`}>
          {u && u.visible && (
            <image
              href={u.src}
              x={u.x}
              y={u.y}
              width={u.w * u.scale}
              height={u.h * u.scale}
              opacity={u.opacity}
              preserveAspectRatio="none"
              style={{ pointerEvents: 'none' }}
            />
          )}
          {project.lot && project.lot.length > 2 && <path d={polyPath(project.lot)} className="pl-lot" />}
          {rooms.map((r) => (
            <path
              key={r.id}
              d={polyPath(r.poly)}
              fill={roomColor(r.type)}
              className={`pl-room${selection?.type === 'room' && selection.id === r.id ? ' sel' : ''}`}
              onPointerDown={(e) => {
                if (tool !== 'select' || e.button !== 0) return
                // deja pasar el arrastre para desplazar, pero selecciona el cuarto al soltar sin mover
                const sx = e.clientX,
                  sy = e.clientY
                const up = (ev: PointerEvent) => {
                  window.removeEventListener('pointerup', up)
                  if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 4) setTimeout(() => select({ type: 'room', id: r.id }), 0)
                }
                window.addEventListener('pointerup', up)
              }}
            />
          ))}
          {showFurniture &&
            sorted.map((it) => (
              <ItemShape
                key={it.id}
                it={it}
                cls={`${selItem?.id === it.id ? 'sel ' : ''}${badItems.has(it.id) ? 'bad ' : warnItems.has(it.id) ? 'warn ' : ''}${highlight.includes(it.id) ? 'hl' : ''}`}
                onPointerDown={(e) => startItem(e, it.id)}
              />
            ))}
          {plan.walls.map((w) => (
            <WallShape key={w.id} wall={w} selected={selWall?.id === w.id} onPointerDown={(e) => startWall(e, w.id)} />
          ))}
          {plan.openings.map((o) => {
            const w = walls.get(o.wall)
            return w ? (
              <OpeningShape
                key={o.id}
                o={o}
                wall={w}
                selected={selection?.type === 'opening' && selection.id === o.id}
                onPointerDown={(e) => startOpening(e, o.id)}
              />
            ) : null
          })}

          {/* etiquetas de cuartos */}
          {rooms.map((r) => {
            const xs = r.poly.map((q) => q.x)
            const wpx = (Math.max(...xs) - Math.min(...xs)) * k - 14
            const fs = Math.max(7.5, Math.min(13, wpx / (r.name.length * 0.6)))
            if (wpx < 34) return null
            return (
              <g key={r.id} className="pl-room-label" transform={`translate(${r.cx} ${r.cy})`}>
                <text fontSize={fs * px} textAnchor="middle" y={-3 * px} className="name">
                  {r.name}
                </text>
                <text fontSize={Math.min(11, fs) * px} textAnchor="middle" y={fs * 0.85 * px} className="area">
                  {fmtArea(r.area)}
                </text>
              </g>
            )
          })}

          {/* cotas de muros */}
          {showDims &&
            plan.walls.map((w) => {
              const L = wallLen(w)
              if (L * k < 46) return null
              const m = mul(add(w.a, w.b), 0.5)
              let n = perp(wallDir(w))
              if (dot(n, sub(m, center)) < 0) n = mul(n, -1)
              // los muros interiores solo se acotan al seleccionarlos
              const probe = add(m, mul(n, w.t / 2 + 0.25))
              if (selWall?.id !== w.id && rooms.some((r) => pointInPoly(probe, r.poly))) return null
              const off = w.t / 2 + 16 * px
              const p = add(m, mul(n, off))
              const a = add(w.a, mul(n, off)),
                bq = add(w.b, mul(n, off))
              let ang = (Math.atan2(w.b.y - w.a.y, w.b.x - w.a.x) * 180) / Math.PI
              if (ang > 90 || ang <= -90) ang += 180
              return (
                <g key={w.id} className="pl-dim">
                  <line x1={a.x} y1={a.y} x2={bq.x} y2={bq.y} />
                  <line x1={a.x - n.x * 4 * px} y1={a.y - n.y * 4 * px} x2={a.x + n.x * 4 * px} y2={a.y + n.y * 4 * px} />
                  <line x1={bq.x - n.x * 4 * px} y1={bq.y - n.y * 4 * px} x2={bq.x + n.x * 4 * px} y2={bq.y + n.y * 4 * px} />
                  <g transform={`translate(${p.x} ${p.y}) rotate(${ang})`}>
                    <rect x={-22 * px} y={-8 * px} width={44 * px} height={16 * px} rx={8 * px} className="dim-bg" />
                    <text fontSize={10.5 * px} textAnchor="middle" y={3.6 * px}>
                      {fmtM(L)}
                    </text>
                  </g>
                </g>
              )
            })}

          {/* selección de mueble */}
          {selItem &&
            (() => {
              const { f } = itemAxes(selItem.rot)
              const hp = add({ x: selItem.x, y: selItem.y }, mul(f, selItem.d / 2 + 22 * px))
              const ep = add({ x: selItem.x, y: selItem.y }, mul(f, selItem.d / 2))
              return (
                <g className="pl-handles">
                  <g transform={`translate(${selItem.x} ${selItem.y}) rotate(${selItem.rot})`}>
                    <rect
                      x={-selItem.w / 2 - 3 * px}
                      y={-selItem.d / 2 - 3 * px}
                      width={selItem.w + 6 * px}
                      height={selItem.d + 6 * px}
                      rx={4 * px}
                      className="pl-sel-box"
                    />
                    <path
                      d={`M ${-6 * px} ${selItem.d / 2 - 9 * px} L 0 ${selItem.d / 2 - 2 * px} L ${6 * px} ${selItem.d / 2 - 9 * px}`}
                      className="pl-front"
                    />
                  </g>
                  <line x1={ep.x} y1={ep.y} x2={hp.x} y2={hp.y} className="pl-rot-line" />
                  <circle cx={hp.x} cy={hp.y} r={6.5 * px} className="pl-rot" onPointerDown={(e) => startRotate(e, selItem.id)} />
                  <text
                    x={selItem.x}
                    y={selItem.y - Math.max(selItem.w, selItem.d) / 2 - 12 * px}
                    fontSize={11 * px}
                    textAnchor="middle"
                    className="pl-tag"
                  >
                    {selItem.name} · {fmtM(selItem.w)} × {fmtM(selItem.d)}
                  </text>
                </g>
              )
            })()}

          {/* extremos del muro seleccionado */}
          {selWall &&
            [selWall.a, selWall.b].map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r={6 * px} className="pl-end" onPointerDown={(e) => startEndpoint(e, p)} />
            ))}

          {/* vistas previas de herramientas */}
          {tool === 'wall' && draft && cursor && (
            <g className="pl-draft">
              <line x1={draft.x} y1={draft.y} x2={cursor.x} y2={cursor.y} strokeWidth={0.12} />
              <text x={(draft.x + cursor.x) / 2} y={(draft.y + cursor.y) / 2 - 10 * px} fontSize={12 * px} textAnchor="middle">
                {fmtM(dist(draft, cursor))}
              </text>
            </g>
          )}
          {tool === 'wall' && cursor && <circle cx={cursor.x} cy={cursor.y} r={4 * px} className="pl-cursor" />}
          {rect && (
            <g className="pl-draft">
              <rect
                x={Math.min(rect.a.x, rect.b.x)}
                y={Math.min(rect.a.y, rect.b.y)}
                width={Math.abs(rect.b.x - rect.a.x)}
                height={Math.abs(rect.b.y - rect.a.y)}
              />
              <text x={(rect.a.x + rect.b.x) / 2} y={Math.min(rect.a.y, rect.b.y) - 8 * px} fontSize={12 * px} textAnchor="middle">
                {fmtM(Math.abs(rect.b.x - rect.a.x))} × {fmtM(Math.abs(rect.b.y - rect.a.y))}
              </text>
            </g>
          )}
          {hoverWall &&
            (() => {
              const w = hoverWall.wall
              const d = wallDir(w)
              const half = (tool === 'door' ? 0.85 : 1.2) / 2
              const c = hoverWall.p
              const a = add(c, mul(d, -half)),
                bq = add(c, mul(d, half))
              return <line x1={a.x} y1={a.y} x2={bq.x} y2={bq.y} className="pl-op-preview" strokeWidth={w.t + 0.06} />
            })()}
          {measure.length > 0 &&
            (() => {
              const a = measure[0]
              const bq = measure[1] ?? cursor ?? a
              return (
                <g className="pl-measure">
                  <line x1={a.x} y1={a.y} x2={bq.x} y2={bq.y} />
                  <circle cx={a.x} cy={a.y} r={3.5 * px} />
                  <circle cx={bq.x} cy={bq.y} r={3.5 * px} />
                  <text x={(a.x + bq.x) / 2} y={(a.y + bq.y) / 2 - 9 * px} fontSize={13 * px} textAnchor="middle">
                    {fmtM(dist(a, bq))}
                  </text>
                </g>
              )
            })()}
          {calib.length >= 1 &&
            (calib[1] ?? cursor) &&
            (() => {
              const e = calib[1] ?? cursor!
              return (
                <g className="pl-measure">
                  <line x1={calib[0].x} y1={calib[0].y} x2={e.x} y2={e.y} />
                  <circle cx={calib[0].x} cy={calib[0].y} r={3.5 * px} />
                  <circle cx={e.x} cy={e.y} r={3.5 * px} />
                </g>
              )
            })()}
        </g>
      </svg>

      <div className="plan-hud">
        <div className="scale-bar">
          <span style={{ width: barM * k }} />
          {barM} m
        </div>
        <div className="zoom-pill">
          <button onClick={() => zoomBy(1 / 1.25)} title="Alejar">
            <Minus size={15} />
          </button>
          <span>{Math.round((k / 60) * 100)}%</span>
          <button onClick={() => zoomBy(1.25)} title="Acercar">
            <Plus size={15} />
          </button>
          <button onClick={fit} title="Ajustar a la vista">
            <Maximize size={14} />
          </button>
        </div>
      </div>
      {tool === 'calibrate' && calib.length === 2 && (
        <form
          className="calib-card"
          onSubmit={(e) => {
            e.preventDefault()
            applyCalib()
          }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <label htmlFor="calib-real">¿Cuánto mide esa distancia en la realidad?</label>
          <div className="calib-row">
            <div className="num-field">
              <input
                id="calib-real"
                autoFocus
                inputMode="decimal"
                value={calibReal}
                onChange={(e) => setCalibReal(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Escape') cancelCalib()
                }}
              />
              <span>m</span>
            </div>
            <button type="submit" className="btn primary">
              Aplicar
            </button>
            <button type="button" className="btn ghost" onClick={cancelCalib}>
              Cancelar
            </button>
          </div>
        </form>
      )}
      {tool !== 'select' && !(tool === 'calibrate' && calib.length === 2) && (
        <div className="tool-hint">
          {tool === 'wall' &&
            (draft
              ? 'Clic para fijar el muro · doble clic o Esc para terminar'
              : 'Clic para empezar un muro · se ajusta a la cuadrícula de 5 cm')}
          {tool === 'room' && 'Arrastra para dibujar un cuarto rectangular'}
          {tool === 'door' && 'Clic sobre un muro para colocar una puerta'}
          {tool === 'window' && 'Clic sobre un muro para colocar una ventana'}
          {tool === 'measure' && 'Clic en dos puntos para medir'}
          {tool === 'erase' && 'Clic sobre un muro, vano o mueble para borrarlo'}
          {tool === 'calibrate' && 'Clic en dos puntos del plano cuya distancia real conozcas'}
        </div>
      )}
    </div>
  )
}

function project_(q: Vec2, w: Wall) {
  return project(q, w.a, w.b)
}

// evita advertencia de importación sin uso en compilaciones estrictas
void norm
