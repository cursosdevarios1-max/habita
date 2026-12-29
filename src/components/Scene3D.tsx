import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import { OrbitControls, SoftShadows } from '@react-three/drei'
import { Bloom, EffectComposer, N8AO, ToneMapping, Vignette } from '@react-three/postprocessing'
import { ToneMappingMode, type EffectComposer as Composer } from 'postprocessing'
import { Copy, RotateCcw, RotateCw, Trash2 } from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'
import { furnitureMesh, SHELL, shellMesh, tour, type FurnItem, type MeshGroup } from '../engine'
import { defaultMain, groupOf, kitchenWall, materialOf, parts, styleOf, switchPlate, type Palette, type Part } from '../lib/catalog'
import { cutMaterial, cutShadow, LOW, tagWalls, WallCut } from '../lib/cut'
import { log } from '../lib/diag'
import { fitPoints, framed, freeArea, offsetTo } from '../lib/framing'
import { RoomLight, type Portal } from '../lib/bake'
import { gate, GateChip, useGate, ViewGate } from './ViewGate'
import { baked, LU } from '../lib/gi'
import { live, type EnvSpec } from '../lib/live'
import { fmtArea, planBounds, pointInPoly, rad, snapItemToWalls, snapTo, wallAngle, wallLen } from '../lib/geo'
import {
  BOX,
  cladMat,
  CYL,
  curtainFor,
  fillGeometry,
  flatGeometry,
  grow,
  floorMat,
  glassMat,
  rectGeometry,
  stdMat,
  surfMat,
  surfMatUv,
  texMat,
} from '../lib/kit3d'
import { modelFor, type ModelSpec } from '../lib/models'
import { getModel, onPh, setReal, usePhVersion, useSky, type HdriId, type Model, type Sky as RealSky } from '../lib/ph'
import { artTexture, detailTexture, solarTexture, type DetailKind } from '../lib/textures'
import { Tour, damp, type Seg } from '../lib/tour'
import { useStore } from '../store'
import { Perf, wake, currentDpr } from './Perf'
import { Warm } from './Warm'
import { Landscape, Shrub, Tree, siteFrame, siteLayout, Y_GROUND, Y_TIER } from './Landscape'
import type { Item, Opening, Plan, Room, Vec2, ViewMode, Wall } from '../types'

const TIME = {
  day: {
    sun: '#fff0dc',
    sunI: 2.9,
    el: 44,
    skyC: '#dfe8ff',
    groundC: '#cdbfa8',
    hemi: 0.2,
    lamps: 0.0,
    env: 0.38,
    bloom: 0.25,
    sky: ['#4f93e6', '#a9cdf3', '#e6eef5', '#cfd6cc'],
    fog: '#dfe8f0',
  },
  sunset: {
    sun: '#ffe4cc',
    sunI: 1.7,
    el: 21,
    skyC: '#8f9bc6',
    groundC: '#27242b',
    hemi: 0.1,
    lamps: 1.0,
    env: 0.42,
    bloom: 0.7,
    sky: ['#27305a', '#8d6182', '#f6b274', '#7b6260'],
    fog: '#e2a57c',
  },
  night: {
    sun: '#a9bcff',
    sunI: 0.5,
    el: 42,
    skyC: '#2c3757',
    groundC: '#0f1018',
    hemi: 0.08,
    lamps: 1.15,
    env: 0.22,
    bloom: 0.85,
    sky: ['#04060e', '#0f1630', '#26305a', '#141829'],
    fog: '#1c2444',
  },
} as const

/**
 * Luz del recorrido, en proporciones parecidas a las reales: de día manda el cielo y los focos apenas acompañan.
 * `out`: qué tan claro se ve lo de afuera a través de las ventanas; `key`: qué tan clara queda la imagen.
 */
const INSIDE = {
  day: { sun: '#fff1dc', sunE: 4.4, sky: 1.7, lamp: 0.16, out: 1.25, key: 1 },
  sunset: { sun: '#ffc08a', sunE: 1.9, sky: 0.75, lamp: 0.8, out: 1.15, key: 0.92 },
  night: { sun: '#a9bcff', sunE: 0.03, sky: 0.02, lamp: 0.9, out: 1.05, key: 0.8 },
} as const
/** brillo desde el que algo resplandece, fuera del recorrido */
const BLOOM_AT = 1.6
const useBaked = () => useStore((s) => s.view === 'walk' && s.scene.bounce !== false)

/** la vista dividida muestra la misma maqueta que «Vista 3D» */
const useView = (): Exclude<ViewMode, 'split'> => useStore((s) => (s.view === 'split' ? '3d' : s.view))
const isMaquette = () => {
  const v = useStore.getState().view
  return v === '3d' || v === 'split'
}

/** pinta una cúpula con el degradado [cenit, medio, horizonte, suelo] */
function domeColors(g: THREE.BufferGeometry, R: number, cols: readonly string[], k = 1) {
  const [top, mid, hor, low] = cols.map((c) => new THREE.Color(c))
  const pos = g.attributes.position
  const col = new Float32Array(pos.count * 3)
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const h = pos.getY(i) / R
    if (h >= 0.28) c.copy(mid).lerp(top, Math.min(1, (h - 0.28) / 0.6))
    else if (h >= 0) c.copy(hor).lerp(mid, Math.pow(h / 0.28, 0.8))
    else c.copy(hor).lerp(low, Math.min(1, -h * 6))
    col.set([c.r * k, c.g * k, c.b * k], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
}

/**
 * Entorno que ilumina y se refleja (vidrio, agua, pisos), generado en el momento, sin descargar nada.
 * Maqueta: un estudio con caja de luz cenital, contraluz cálido y relleno bajo. Con cielo: el mismo cielo y su sol.
 */
function envSpec(time: keyof typeof TIME, sky: boolean, dark: boolean, rotDeg: number): EnvSpec {
  const t = TIME[time]
  if (sky) {
    const az = rad(rotDeg),
      el = rad(t.el)
    return {
      cols: t.sky,
      k: time === 'day' ? 1.5 : 1,
      panels: [
        {
          color: t.sun,
          power: time === 'day' ? 42 : time === 'sunset' ? 30 : 5,
          pos: [50 * Math.cos(el) * Math.cos(az), 50 * Math.sin(el), 50 * Math.cos(el) * Math.sin(az)],
          w: 9,
          h: 9,
        },
      ],
    }
  }
  const p = time === 'day' ? 1.5 : time === 'sunset' ? 1 : 0.6
  return {
    cols: dark ? ['#191b20', '#111216', '#0c0d10', '#191817'] : ['#eef1fb', '#dfe5f6', '#d3d9ea', '#c9c6c0'],
    k: 1,
    panels: [
      { color: '#e6ecff', power: 7 * p, pos: [-16, 27, 14], w: 30, h: 20 },
      { color: '#cdd8f2', power: 3 * p, pos: [27, 9, -18], w: 12, h: 16 },
      { color: '#b9c4de', power: 1.5 * p, pos: [0, 5, 36], w: 44, h: 7 },
    ],
  }
}

function envScene(spec: EnvSpec): THREE.Scene {
  const s = new THREE.Scene()
  const R = 60
  const g = new THREE.SphereGeometry(R, 32, 16)
  domeColors(g, R, spec.cols, spec.k)
  s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })))
  for (const p of spec.panels) {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(p.w, p.h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(p.color).multiplyScalar(p.power), side: THREE.DoubleSide }),
    )
    m.position.set(...p.pos)
    m.lookAt(0, 0, 0)
    s.add(m)
  }
  return s
}

/** «Con cielo»: sol y ambiente de verdad. Al atardecer el sol manda y es naranja; el cielo rellena en frío */
const OUTDOOR = {
  day: { sun: '#fff1dd', sunI: 5.4, el: 44, env: 0.42, exp: 0.98, fog: '#b9c9d8' },
  sunset: { sun: '#ffb374', sunI: 5.2, el: 17, env: 0.4, exp: 1.0, fog: '#c9a48c' },
  night: { sun: '#a9bcff', sunI: 0.55, el: 42, env: 0.26, exp: 1.1, fog: '#1a2036' },
} as const

/** cielo fotografiado de cada hora, y cuánto pesa como luz ambiente y como fondo */
const HDRI: Record<keyof typeof TIME, { id: HdriId; env: number; bg: number; ground: number }> = {
  day: { id: 'kloofendal_48d_partly_cloudy_puresky', env: 1.6, bg: 1.15, ground: 0.5 },
  sunset: { id: 'belfast_sunset_puresky', env: 1.3, bg: 1.1, ground: 0.22 },
  night: { id: 'kloppenheim_02_puresky', env: 1, bg: 0.42, ground: 0.02 },
}

/** esfera vista por dentro, sin espejar la foto: la dirección de u es el ángulo u·2π en el plano XZ */
function domeGeometry(R: number): THREE.SphereGeometry {
  const g = new THREE.SphereGeometry(R, 64, 32)
  g.scale(-1, 1, 1)
  return g
}
/** giro que pone el sol de la foto donde está el sol de la escena */
const skyTurn = (sunU: number, rotDeg: number) => sunU * Math.PI * 2 - rad(rotDeg)

const fogColor = (hex: string, gain: number) => new THREE.Color(hex).multiplyScalar(gain)

function skyEnvScene(sky: RealSky, rotDeg: number, ground: number, tint = '#ffffff'): THREE.Scene {
  const s = new THREE.Scene()
  const m = new THREE.Mesh(domeGeometry(60), new THREE.MeshBasicMaterial({ map: sky.hdr, color: tint, toneMapped: false }))
  m.rotation.y = skyTurn(sky.sunU, rotDeg)
  s.add(m)
  // la mitad de abajo de estos cielos es un reflejo del cielo: se tapa con el color del terreno,
  // para que el rebote desde abajo sea de pasto y no de cielo
  const g = new THREE.Mesh(
    new THREE.CircleGeometry(59, 48),
    new THREE.MeshBasicMaterial({ color: new THREE.Color('#6f7d52').multiplyScalar(ground), toneMapped: false }),
  )
  g.rotation.x = -Math.PI / 2
  g.position.y = -1.2
  s.add(g)
  return s
}

function Env() {
  const { gl, scene } = useThree()
  const time = useStore((s) => s.scene.time)
  const intensity = useStore((s) => s.scene.intensity)
  const rotation = useStore((s) => s.scene.rotation)
  const backdrop = useStore((s) => s.scene.backdrop)
  const theme = useStore((s) => s.theme)
  const view = useView()
  const sky = view === 'walk' || (view === 'exterior' && backdrop === 'sky')
  const real = useSky(sky ? HDRI[time].id : null)
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const spec = envSpec(time, sky, theme === 'dark', rotation)
    const env = real
      ? skyEnvScene(real, rotation, HDRI[time].ground, time === 'sunset' && view === 'exterior' ? '#fff0d6' : undefined)
      : envScene(spec)
    live.env = {
      real,
      spec,
      turn: real ? skyTurn(real.sunU, rotation) : 0,
      intensity: scene.environmentIntensity,
      bgGain: HDRI[time].bg,
      sky,
      dark: theme === 'dark',
    }
    const tex = pmrem.fromScene(env, real ? 0.01 : 0.02).texture
    touchShadows()
    scene.environment = tex
    return () => {
      scene.environment = null
      tex.dispose()
      pmrem.dispose()
      env.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) {
          m.geometry.dispose()
          ;(m.material as THREE.Material).dispose()
        }
      })
    }
  }, [gl, scene, time, sky, theme, rotation, real])
  useEffect(() => {
    // el estudio claro lleva más relleno: las caras en sombra no deben verse grises
    scene.environmentIntensity =
      (sky && view === 'exterior' ? OUTDOOR[time].env : TIME[time].env) *
      (0.55 + intensity * 0.6) *
      (view === 'walk' ? 0.5 : 1) *
      (!sky && theme !== 'dark' ? 1.6 : 1) *
      (real ? HDRI[time].env : 1)
    if (live.env) live.env.intensity = scene.environmentIntensity
  }, [scene, time, intensity, view, sky, theme, real])
  return null
}

// Las sombras se recalculan solo cuando algo cambia: la maqueta es estática casi todo el tiempo
// y así alcanzan para que cada lámpara interior proyecte la suya.
const shadowDirty = { until: 0, frames: 0 }
/** la luz horneada vigente; se vuelve a calcular con lo mismo que mueve las sombras */
const bounce: { cur: { request(ms?: number): void } | null } = { cur: null }
const touchShadows = (ms = 700, rebake = true) => {
  shadowDirty.until = Math.max(shadowDirty.until, performance.now() + ms)
  // también por cuadros: si la pestaña estaba en segundo plano, el tiempo pasa sin que se dibuje nada
  shadowDirty.frames = 24
  wake(ms)
  if (rebake) bounce.cur?.request()
}

/** deja el estado de three a mano: lo usa el render final y, en desarrollo, la consola para medir cuadros */
function DevProbe() {
  const get = useThree((s) => s.get)
  useEffect(() => {
    live.get = get
    if (import.meta.env.DEV) (window as any).__habita3d = get
    return () => {
      if (live.get === get) live.get = null
    }
  }, [get])
  return null
}

function ShadowCache() {
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    gl.shadowMap.autoUpdate = false
    touchShadows(2500)
    const un = useStore.subscribe((s, p) => {
      if (s.project !== p.project || s.scene !== p.scene || s.view !== p.view || s.theme !== p.theme || s.rooms !== p.rooms) touchShadows()
      // al pasar de un cuarto a otro cambian las lámparas con sombra, no la luz: no hace falta hornear
      else if (s.walk.room !== p.walk.room) touchShadows(700, false)
    })
    return () => {
      un()
      gl.shadowMap.autoUpdate = true
    }
  }, [gl])
  useFrame(() => {
    if (shadowDirty.frames > 0 || performance.now() < shadowDirty.until || dragState.cur) {
      gl.shadowMap.needsUpdate = true
      if (shadowDirty.frames > 0) shadowDirty.frames--
      wake(60)
    }
  })
  return null
}

const lin = (hex: string, k: number) => new THREE.Color(hex).multiplyScalar(k).toArray()

/** huecos hacia afuera: por ahí entra el cielo */
function portalsOf(plan: Plan, outSide: Map<string, -1 | 0 | 1>): Portal[] {
  const out: Portal[] = []
  for (const o of plan.openings) {
    const w = plan.walls.find((q) => q.id === o.wall)
    const s = w && outSide.get(w.id)
    if (!w || !s) continue
    const L = wallLen(w),
      ux = (w.b.x - w.a.x) / L,
      uz = (w.b.y - w.a.y) / L
    const d = (w.t / 2) * s,
      h = Math.min(o.h, w.h - o.sill)
    out.push({
      c: [w.a.x + ux * o.pos - uz * d, o.sill + h / 2, w.a.y + uz * o.pos + ux * d],
      u: [(ux * o.w) / 2, 0, (uz * o.w) / 2],
      v: [0, h / 2, 0],
    })
  }
  return out
}

/**
 * Luz del recorrido: la calcula el motor en Rust (cielo por las ventanas, sol, focos, lámparas y sus rebotes) y
 * queda guardada en texturas. También toma la captura del cuarto para los reflejos y abre o cierra la cámara
 * según la luz que haya, como lo hace el ojo.
 */
function BakedLight({
  plan,
  rooms,
  H,
  outSide,
  sunDir,
  bloom,
}: {
  plan: Plan
  rooms: Room[]
  H: number
  outSide: Map<string, -1 | 0 | 1>
  sunDir: number[]
  bloom: React.RefObject<any>
}) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const cfg = useStore((s) => s.scene)
  const input = useRef<() => Parameters<RoomLight['bake']>[0] | null>(() => null)
  input.current = () => {
    if (!live.env) return null
    const t = INSIDE[cfg.time],
      b = planBounds(plan),
      k = cfg.lights ? t.lamp : 0
    const k2 = 0.5 + cfg.intensity * 0.5
    return {
      scene,
      env: live.env,
      rooms,
      H,
      bounds: { x0: b.x0, x1: b.x1, z0: b.y0, z1: b.y1 },
      sun: { dir: sunDir, e: lin(t.sun, t.sunE * cfg.intensity) },
      skyE: t.sky * k2,
      spots:
        k > 0 ? rooms.flatMap((r) => spotGrid(r.poly)).map(([x, z]) => ({ p: [x, H - 0.03, z], c: lin('#ffe9d2', 1.35 * k), k: 5 })) : [],
      lamps: k > 0 ? warmSpots(plan.items).map((p) => ({ p: p.toArray(), c: lin('#ffcf9e', 0.4 * k), r: 0.09 })) : [],
      portals: portalsOf(plan, outSide),
      solids: plan.walls.map((w) => {
        const l = wallLen(w) || 1
        return {
          x: w.a.x,
          z: w.a.y,
          ux: (w.b.x - w.a.x) / l,
          uz: (w.b.y - w.a.y) / l,
          l,
          t: w.t,
          h: w.h,
          ops: plan.openings
            .filter((o) => o.wall === w.id)
            .map((o) => ({ a: o.pos - o.w / 2, b: o.pos + o.w / 2, y0: o.sill - 0.01, y1: o.sill + o.h + 0.01 })),
        }
      }),
    }
  }
  const st = useRef({ round: 0, shot: '', exp: 0, goal: 0, tick: 0, rooms: new Map<string, { rt: THREE.WebGLRenderTarget; e: number }>() })
  const light = useMemo(
    () =>
      new RoomLight((round) => {
        const s = st.current
        s.round = round
        s.rooms.forEach((r) => r.rt.dispose())
        s.rooms.clear()
        s.shot = ''
        s.tick = 0
        if (bounce.cur) (bounce.cur as { done?: boolean }).done = true
        wake(500)
      }),
    [],
  )
  const rig = useMemo(() => {
    const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: false })
    return { rt, cam: new THREE.CubeCamera(0.05, 400, rt), pmrem: new THREE.PMREMGenerator(gl) }
  }, [gl])
  useEffect(() => {
    let timer = 0
    const run = () => {
      const i = input.current()
      if (i) light.bake(i)
      else timer = window.setTimeout(run, 60)
    }
    const me = {
      request: (ms = 260) => {
        clearTimeout(timer)
        timer = window.setTimeout(run, ms)
      },
    }
    bounce.cur = me
    me.request(40)
    const off = onPh(() => me.request(500))
    if (import.meta.env.DEV) (window as any).__gi = light
    return () => {
      clearTimeout(timer)
      off()
      if (bounce.cur === me) bounce.cur = null
      light.dispose()
      LU.hRoomE.value = 0
      LU.hOut.value = 1
      LU.hGlow.value = 1
      // el umbral bajo del recorrido dejaba el exterior lechoso
      const glare = bloom.current?.luminanceMaterial
      if (glare) glare.threshold = BLOOM_AT
      st.current.rooms.forEach((r) => r.rt.dispose())
      st.current.rooms.clear()
      rig.rt.dispose()
      rig.pmrem.dispose()
    }
  }, [light, rig])

  /** retrato del cuarto desde su centro: de ahí salen los reflejos */
  const shoot = (r: Room) => {
    const s = st.current
    let hit = s.rooms.get(r.id)
    if (!hit) {
      const out = LU.hOut.value
      LU.hRoomE.value = 0
      LU.hOut.value = 1
      skyDim.k = 1
      skyDim.apply?.()
      rig.cam.position.set(r.cx, 1.35, r.cy)
      rig.cam.update(gl, scene)
      hit = {
        rt: rig.pmrem.fromCubemap(rig.rt.texture),
        e: Math.max(
          0.01,
          light.level(r.cx, r.cy, 1.5, (x, z) => pointInPoly({ x, y: z }, r.poly)),
        ),
      }
      LU.hOut.value = out
      s.rooms.set(r.id, hit)
    }
    const xs = r.poly.map((p) => p.x),
      zs = r.poly.map((p) => p.y)
    LU.hRoom.value = hit.rt.texture
    LU.hRoomE.value = hit.e
    LU.hRoom0.value.set(Math.min(...xs) + 0.07, 0, Math.min(...zs) + 0.07)
    LU.hRoom1.value.set(Math.max(...xs) - 0.07, H, Math.max(...zs) - 0.07)
    LU.hRoomAt.value.set(r.cx, 1.35, r.cy)
  }

  useFrame(({ camera }, dt) => {
    const s = st.current
    const t = INSIDE[cfg.time]
    if (light.light) {
      if (s.tick++ % 8 === 0) {
        const at = { x: camera.position.x, y: camera.position.z }
        const room = rooms.find((r) => pointInPoly(at, r.poly)) ?? rooms[0]
        if (light.stale) bounce.cur?.request(120)
        if (room) {
          // mitad lo que hay alrededor y mitad el cuarto entero: así no brinca al acercarse a una ventana
          const inRoom = (x: number, z: number) => pointInPoly({ x, y: z }, room.poly)
          const near = light.level(at.x, at.y, 1.2, inRoom),
            all = light.level(room.cx, room.cy, 3, inRoom)
          const e = Math.sqrt(Math.max(0.004, near || all) * Math.max(0.004, all || near))
          if (e > 0) s.goal = Math.min(26, t.key * 2.2 * Math.pow(e, -0.86))
          if (s.shot !== room.id) {
            s.shot = room.id
            shoot(room)
            wake(200)
          }
        }
      }
    }
    const goal = s.goal || 3
    if (!s.exp || gate.busy) s.exp = goal
    else if (Math.abs(Math.log(goal / s.exp)) > 0.004) {
      s.exp *= Math.pow(goal / s.exp, 1 - Math.exp(-Math.min(dt, 0.05) * 3.2))
      wake(60)
    }
    gl.toneMappingExposure = s.exp
    LU.hOut.value = Math.min(1, t.out / s.exp)
    LU.hGlow.value = Math.min(1, 1.5 / s.exp)
    skyDim.k = LU.hOut.value
    skyDim.apply?.()
    const mat = bloom.current?.luminanceMaterial
    if (mat) mat.threshold = 1.9 / s.exp
  })
  return null
}

/** la primera vuelta de luz de la escena actual ya está puesta */
const lightReady = () => !!(bounce.cur as { done?: boolean } | null)?.done

/** cuánto se atenúa el cielo visto desde adentro */
const skyDim: { k: number; apply: (() => void) | null } = { k: 1, apply: null }

/** cielo degradado dentro de la escena, para que también salga en las imágenes exportadas */
function Sky({ cx, cz }: { cx: number; cz: number }) {
  const time = useStore((s) => s.scene.time)
  const far = useStore((s) => s.view === 'exterior')
  const rotation = useStore((s) => s.scene.rotation)
  const real = useSky(HDRI[time].id)
  const geo = useMemo(() => {
    if (real) return domeGeometry(330)
    const g = new THREE.SphereGeometry(330, 32, 24)
    domeColors(g, 330, TIME[time].sky)
    return g
  }, [time, !!real])
  useEffect(() => () => geo.dispose(), [geo])
  const mat = useRef<THREE.MeshBasicMaterial>(null)
  const inside = useBaked()
  const base = real ? HDRI[time].bg : 1
  useEffect(() => {
    const apply = () => mat.current?.color.setScalar(base * (inside ? skyDim.k : 1))
    apply()
    if (!inside) return
    skyDim.apply = apply
    return () => {
      skyDim.apply = null
    }
  }, [base, inside, !!real])
  return (
    <>
      <mesh geometry={geo} position={[cx, 0, cz]} rotation={[0, real ? skyTurn(real.sunU, rotation) : 0, 0]} renderOrder={-10}>
        {real ? (
          <meshBasicMaterial ref={mat} key="foto" map={real.bg} fog={false} depthWrite={false} />
        ) : (
          <meshBasicMaterial ref={mat} key="degradado" vertexColors side={THREE.BackSide} fog={false} depthWrite={false} />
        )}
      </mesh>
      {/* desde afuera la cámara está lejos: la bruma empieza detrás de la casa para no lavarla.
          Con cielo real toma el color de su horizonte, así el pasto se pierde en él sin franja. */}
      <fog
        attach="fog"
        args={[far ? OUTDOOR[time].fog : real ? fogColor(real.horizon, HDRI[time].bg) : TIME[time].fog, far ? 50 : 45, far ? 300 : 210]}
      />
    </>
  )
}

/** las casas llevan segundo nivel salvo que se apague; un cuarto suelto, no */
export const levelsOf = (p: { levels?: 1 | 2; kind: string }): 1 | 2 => p.levels ?? (p.kind === 'house' ? 2 : 1)

/** qué tan encendidas están las luces artificiales (0 = apagadas) */
function lampLevel(scene: { lights: boolean; time: keyof typeof TIME }, view: string): number {
  return scene.lights ? Math.max(TIME[scene.time].lamps, view === 'walk' ? 0.55 : 0) : 0
}

// ---------- piezas de la escena ----------

function Lights({ plan, rooms, H }: { plan: Plan; rooms: Room[]; H: number }) {
  const scene = useStore((s) => s.scene)
  const view = useView()
  const t = TIME[scene.time]
  const b = useMemo(() => planBounds(plan), [plan.walls])
  const ref = useRef<THREE.DirectionalLight>(null)
  const R = 40
  const az = rad(scene.rotation)
  // en la maqueta de estudio la luz principal va alta: sombras cortas y suaves sobre el fondo
  const studio = view !== 'walk' && !(view === 'exterior' && scene.backdrop === 'sky')
  const out = view === 'exterior' && !studio ? OUTDOOR[scene.time] : null
  const el = rad(studio ? Math.max(t.el, 46) : (out ?? t).el)
  const pos: [number, number, number] = [b.cx + R * Math.cos(el) * Math.cos(az), R * Math.sin(el), b.cy + R * Math.cos(el) * Math.sin(az)]
  const ext = Math.max(b.w, b.h) / 2 + (view === '3d' ? 7 : view === 'walk' ? 9 : studio ? 13 : 20)
  useEffect(() => {
    const l = ref.current
    if (!l) return
    l.target.position.set(b.cx, 0, b.cy)
    l.target.updateMatrixWorld()
    const c = l.shadow.camera
    c.left = -ext
    c.right = ext
    c.top = ext
    c.bottom = -ext
    // el margen contra manchas se mide sobre este alcance: ceñido a la casa, la sombra nace pegada al muro
    const reach = view === 'walk' ? ext * 1.5 : 0
    c.near = reach ? Math.max(1, R - reach) : 1
    c.far = reach ? R + reach : R * 2 + 20
    c.updateProjectionMatrix()
  }, [b.cx, b.cy, ext, view])
  const inside = useBaked()
  const lampK = lampLevel(scene, view)
  // la maqueta abierta no tiene techo y adentro la cámara está pegada a las lámparas: ahí van más bajas
  // con luz rebotada cada lámpara rinde más (sus muros y el piso devuelven luz): adentro va a la mitad
  const gain = view === '3d' ? 0.22 : view === 'walk' ? (scene.bounce !== false ? 0.2 : 0.42) : 1.35
  const lit = useMemo(() => [...rooms].sort((a, c) => c.area - a.area).slice(0, 10), [rooms])
  // las lámparas de los cuartos más grandes proyectan sombra: la luz ya no atraviesa los muros,
  // sale por puertas y ventanales
  const shadowed = scene.quality ? 6 : 0
  return (
    <>
      <hemisphereLight args={[t.skyC, t.groundC, t.hemi * (0.45 + scene.intensity * 0.5) * (view === 'walk' ? 0.5 : 1)]} />
      <directionalLight
        ref={ref}
        position={pos}
        color={inside ? INSIDE[scene.time].sun : (out ?? t).sun}
        intensity={inside ? INSIDE[scene.time].sunE * scene.intensity : out ? out.sunI * scene.intensity : t.sunI * scene.intensity * 1.3}
        castShadow
        shadow-mapSize={scene.quality ? [4096, 4096] : [2048, 2048]}
        // adentro, cuatro centímetros de margen eran una raya de sol al pie del muro
        shadow-bias={view === 'walk' ? -0.00006 : -0.0004}
        shadow-normalBias={view === 'walk' ? 0.012 : 0.03}
        shadow-radius={scene.quality ? 1 : 3}
      />
      {/* sin intensidad: solo cambia la firma de luces, para que three elija los programas que leen la luz horneada */}
      {inside && <lightProbe intensity={0} />}
      {/* con la luz horneada las lámparas no se dibujan cada cuadro; quedan anotadas para el render final */}
      {inside &&
        lampK > 0 &&
        lit.map((r) => (
          <object3D
            key={r.id}
            position={[r.cx, H - 0.45, r.cy]}
            userData={{
              lamp: {
                color: '#ffdfbd',
                intensity: (8 + Math.min(r.area, 30) * 1.1) * lampK * gain,
                distance: Math.sqrt(r.area) * 2.6 + 3,
                decay: 1.5,
              },
            }}
          />
        ))}
      {!inside &&
        lampK > 0 &&
        lit.map((r, i) => (
          <pointLight
            key={r.id + (i < shadowed ? 's' : '') + (view === 'walk' && i < 3 ? 'h' : '')}
            position={[r.cx, H - 0.45, r.cy]}
            color={view === 'walk' ? '#ffdfbd' : '#ffcf96'}
            intensity={(8 + Math.min(r.area, 30) * 1.1) * lampK * gain}
            distance={Math.sqrt(r.area) * 2.6 + 3}
            decay={1.5}
            castShadow={i < shadowed}
            // adentro se ven de cerca: los tres cuartos más grandes llevan sombra más fina
            shadow-mapSize={view === 'walk' && i < 3 ? [1024, 1024] : [512, 512]}
            shadow-bias={-0.0025}
            shadow-normalBias={0.02}
            shadow-radius={2.5}
          />
        ))}
    </>
  )
}

const isWet = (r: Room) => r.type.startsWith('bath') || r.type === 'laundry'
/** superficies que llevan su luz en la textura horneada; lo demás la toma de las sondas */
const LIT = { lm: true }

const Floors = memo(function Floors({ rooms, floor }: { rooms: Room[]; floor: string }) {
  const { mat, size } = floorMat(floor)
  const bath = floorMat('tile')
  const select = useStore.getState().select
  const geos = useMemo(() => rooms.map((r) => flatGeometry(r.poly, 0.004, true, isWet(r) ? bath.size : size)), [rooms, size])
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos])
  return (
    <>
      {rooms.map((r, i) => {
        const wet = isWet(r)
        const garage = r.type === 'garage' || r.type === 'storage'
        return (
          <mesh
            key={r.id + r.poly.length + r.cx + r.cy + r.area}
            geometry={geos[i]}
            userData={LIT}
            material={garage ? stdMat('#a9a9ab', 0.9) : wet ? bath.mat : mat}
            receiveShadow
            onClick={(e) => {
              if (isMaquette() && e.delta < 4) {
                e.stopPropagation()
                select({ type: 'room', id: r.id })
              }
            }}
          />
        )
      })}
    </>
  )
})

/**
 * Azulejo de piso a techo en baños y lavandería: láminas a unos milímetros del muro, con los huecos de puertas y
 * ventanas. Solo en el recorrido, que es donde se ven de cerca y los muros están completos.
 */
const WetWalls = memo(function WetWalls({ plan, rooms }: { plan: Plan; rooms: Room[] }) {
  const mat = cladMat('wall_tile', 0.2)
  const geo = useMemo(() => {
    const wet = rooms.filter(isWet)
    const pos: number[] = [],
      nor: number[] = [],
      uv: number[] = [],
      idx: number[] = []
    if (wet.length)
      for (const w of plan.walls) {
        const L = wallLen(w)
        if (L < 0.1) continue
        const ux = (w.b.x - w.a.x) / L,
          uz = (w.b.y - w.a.y) / L
        const ops = plan.openings.filter((o) => o.wall === w.id)
        for (const s of [1, -1]) {
          const nx = -uz * s,
            nz = ux * s
          const at = (t: number) => {
            const p = { x: w.a.x + ux * t + nx * (w.t / 2 + 0.1), y: w.a.y + uz * t + nz * (w.t / 2 + 0.1) }
            return wet.some((r) => pointInPoly(p, r.poly))
          }
          const quad = (t0: number, t1: number, y0: number, y1: number) => {
            if (t1 - t0 < 0.01 || y1 - y0 < 0.01) return
            const i = pos.length / 3,
              d = w.t / 2 + 0.005
            for (const [t, y] of [
              [t0, y0],
              [t1, y0],
              [t1, y1],
              [t0, y1],
            ]) {
              pos.push(w.a.x + ux * t + nx * d, y, w.a.y + uz * t + nz * d)
              nor.push(nx, 0, nz)
              uv.push(t, y)
            }
            idx.push(...(s > 0 ? [i, i + 1, i + 2, i, i + 2, i + 3] : [i, i + 2, i + 1, i, i + 3, i + 2]))
          }
          let from = -1
          for (let k = 0, n = Math.round(L / 0.02); k <= n + 1; k++) {
            const t = (k / n) * L,
              on = k <= n && at(Math.min(L - 0.001, Math.max(0.001, t)))
            if (on && from < 0) from = t
            if (on || from < 0) continue
            const to = Math.min(L, t)
            let cur = from
            for (const o of [...ops].sort((a, b) => a.pos - b.pos)) {
              const a = Math.max(from, o.pos - o.w / 2),
                b = Math.min(to, o.pos + o.w / 2)
              if (b <= a) continue
              quad(cur, a, 0, w.h)
              quad(a, b, 0, o.sill)
              quad(a, b, o.sill + o.h, w.h)
              cur = b
            }
            quad(cur, to, 0, w.h)
            from = -1
          }
        }
      }
    if (!idx.length) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(idx)
    return g
  }, [plan.walls, plan.openings, rooms])
  useEffect(() => () => geo?.dispose(), [geo])
  return geo && <mesh geometry={geo} material={mat} userData={LIT} receiveShadow />
})

/**
 * Espejo de baño de verdad: dibuja lo que se ve reflejado. Es otra pasada de la escena, así que solo existe mientras
 * la persona está en ese cuarto y de frente; de lejos queda el reflejo aproximado del mueble.
 */
function Mirrors({ items, rooms }: { items: Item[]; rooms: Room[] }) {
  const all = useMemo(
    () =>
      items
        .filter((i) => groupOf(i.kind) === 'basin')
        .map((it) => {
          const a = rad(it.rot),
            z = -it.d / 2 + 0.037
          // el mueble gira −rot alrededor de y: su frente (+z) queda en (−sen, cos)
          const p = new THREE.Vector3(it.x - Math.sin(a) * z, 1.525, it.y + Math.cos(a) * z)
          return {
            it,
            p,
            n: new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)),
            room: rooms.find((r) => pointInPoly({ x: it.x, y: it.y }, r.poly)),
          }
        }),
    [items, rooms],
  )
  const [on, setOn] = useState<string | null>(null)
  const tick = useRef(0)
  useFrame(({ camera }) => {
    if (tick.current++ % 6) return
    const c = camera.position
    const hit = all.find(
      (m) => m.room && pointInPoly({ x: c.x, y: c.z }, m.room.poly) && m.n.x * (c.x - m.p.x) + m.n.z * (c.z - m.p.z) > 0.02,
    )
    const id = hit?.it.id ?? null
    if (id !== on) {
      setOn(id)
      wake(400)
    }
  })
  const m = all.find((x) => x.it.id === on)
  const refl = useMemo(() => {
    if (!m) return null
    const r = new Reflector(new THREE.PlaneGeometry(m.it.w * 0.92 - 0.004, 0.896), {
      textureWidth: 900,
      textureHeight: Math.round(900 / Math.max(0.5, m.it.w)),
      clipBias: 0.002,
      color: 0xf0f4f4,
      multisample: 4,
    })
    r.position.copy(m.p)
    r.rotation.y = -rad(m.it.rot)
    r.userData.noBake = true
    return r
  }, [m])
  useEffect(
    () => () => {
      refl?.geometry.dispose()
      refl?.dispose()
    },
    [refl],
  )
  return refl && <primitive object={refl} />
}

const NO_DATA = {}
const NO_OUT = new Map<string, -1 | 0 | 1>()

/** conserva una BufferGeometry por grupo de material y la reescribe cuando el motor entrega datos nuevos */
function useGroupGeometries(groups: MeshGroup[]) {
  const store = useRef(new Map<number, THREE.BufferGeometry>())
  const out = useMemo(() => {
    const m = store.current
    const seen = new Set<number>()
    for (const g of groups) {
      seen.add(g.key)
      m.set(g.key, fillGeometry(m.get(g.key), g))
    }
    for (const [k, geo] of m) {
      if (!seen.has(k)) {
        geo.dispose()
        m.delete(k)
      }
    }
    return groups.map((g) => ({ key: g.key, geo: m.get(g.key)!, owners: g.owners }))
  }, [groups])
  useEffect(() => {
    const m = store.current
    return () => m.forEach((g) => g.dispose())
  }, [])
  return out
}

/**
 * Toda la obra del plano —muros con sus vanos, zoclos, marcos, puertas, celosía y marquesinas— en unas
 * cuantas mallas que arma el motor en Rust, una por material. Antes eran cientos de mallas sueltas.
 */
function Shell({
  walls,
  openings,
  mode,
  color,
  center,
  palette,
  doorsOpen,
  outSide,
  glow,
  clad,
  canopy = true,
}: {
  canopy?: boolean
  walls: Wall[]
  openings: Opening[]
  mode: 'auto' | 'full' | 'low'
  color: string
  center: Vec2
  palette: Palette
  doorsOpen: boolean
  outSide: Map<string, -1 | 0 | 1>
  glow: number
  clad?: Record<string, 'stone' | 'board'>
}) {
  const theme = useStore((st) => st.theme)
  // en «auto» los muros que quedan entre la cámara y el interior bajan hasta dejarlo ver
  const sides = useMemo(
    () =>
      walls.map((w) => {
        const ang = wallAngle(w)
        const mid = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }
        let nx = -Math.sin(ang),
          ny = Math.cos(ang)
        const off = nx * (mid.x - center.x) + ny * (mid.y - center.y)
        if (off < 0) {
          nx = -nx
          ny = -ny
        }
        // un muro que pasa casi por el centro no tiene lado de afuera: ese no se baja
        return { mid, nx, ny, core: Math.abs(off) < 0.35 }
      }),
    [walls, center.x, center.y],
  )
  const cutting = mode !== 'full'
  const [cut, setCut] = useState<WallCut | null>(null)
  useEffect(() => {
    if (!cutting) return setCut(null)
    const c = new WallCut(walls.map((w) => w.h + 0.05))
    setCut(c)
    return () => c.dispose()
  }, [walls, cutting])
  const fresh = useRef<WallCut | null>(null)
  useFrame(({ camera }, dt) => {
    if (!cut || cut.goal.length !== sides.length) return
    let turned = 0
    for (let i = 0; i < sides.length; i++) {
      const s = sides[i],
        full = Math.fround(walls[i].h + 0.05)
      let goal = Math.min(Math.fround(1.05), full)
      if (mode === 'auto') {
        const dx = camera.position.x - s.mid.x,
          dz = camera.position.z - s.mid.y
        const l = Math.hypot(dx, dz) || 1
        const face = (s.nx * dx + s.ny * dz) / l,
          steep = camera.position.y / l
        // dos umbrales: el que baja un muro es más estricto que el que lo sube, para que no parpadee en el límite
        const low = cut.goal[i] < full
        goal = !s.core && (low ? face > 0.04 && steep < 3.6 : face > 0.2 && steep < 3) ? LOW : full
      }
      if (goal !== cut.goal[i]) {
        cut.goal[i] = goal
        turned++
      }
    }
    if (fresh.current !== cut) {
      // al abrir la vista ya aparecen en su sitio; solo se animan los cambios
      fresh.current = cut
      cut.snap()
      touchShadows(200, false)
    } else if (turned) log('muros', { cambian: turned, de: sides.length })
    // en «auto» los muros siguen dando su sombra completa: la luz de los cuartos no cambia al girar la casa
    if (cut.step(Math.min(dt, 0.05)) && mode === 'low') touchShadows(80, false)
    else if (turned) wake(600)
  })
  const built = useMemo(
    () =>
      shellMesh({
        walls,
        openings,
        heights: {},
        out: Object.fromEntries(outSide),
        doors_open: doorsOpen,
        caps: cutting,
        clad,
        stucco: detailTexture('stucco').size,
        wood: detailTexture('wood').size,
      }),
    [walls, openings, cutting, outSide, doorsOpen, clad],
  )
  useEffect(() => touchShadows(), [built])
  const geos = useGroupGeometries(built.groups)
  useMemo(() => geos.forEach((g) => tagWalls(g.geo, g.owners, g.key === SHELL.cap)), [geos])
  const loaded = usePhVersion()
  const cuts = useMemo(() => (cut ? { shadow: cutShadow(cut), mats: new Map<THREE.Material, THREE.Material>() } : null), [cut, loaded])
  useEffect(
    () => () => {
      if (!cuts) return
      cuts.shadow.depth.dispose()
      cuts.shadow.distance.dispose()
      cuts.mats.forEach((m) => m.dispose())
    },
    [cuts],
  )
  const cutOf = (m: THREE.Material, key: number) => {
    if (!cut || !cuts) return m
    let c = cuts.mats.get(m)
    if (!c) cuts.mats.set(m, (c = cutMaterial(m, cut, key === SHELL.cap)))
    return c
  }
  const look = (key: number): { mat: THREE.Material; cast: boolean; receive: boolean } => {
    switch (key) {
      case SHELL.wall:
        return { mat: surfMatUv(color, 0.9, 'stucco', 0, 0.22), cast: true, receive: true }
      case SHELL.cap:
        return { mat: stdMat(theme === 'dark' ? '#2a2b2f' : '#8a90a6', 0.9), cast: false, receive: false }
      case SHELL.skirt:
        return { mat: stdMat('#f6f3ee', 0.55), cast: false, receive: true }
      case SHELL.frame:
        return { mat: stdMat('#2c2e33', 0.38, 0.65), cast: true, receive: false }
      case SHELL.door:
        return { mat: surfMatUv(palette.woodDark, 0.5, 'wood'), cast: true, receive: true }
      case SHELL.slat:
        return { mat: surfMatUv('#a06a40', 0.48, 'wood'), cast: true, receive: true }
      case SHELL.canopy:
        return { mat: surfMatUv('#dedbd4', 0.8, 'stucco'), cast: true, receive: true }
      case SHELL.glass:
        return { mat: glassMat(), cast: false, receive: false }
      case SHELL.stone:
        return { mat: cladMat('stone', 0.86), cast: true, receive: true }
      case SHELL.board:
        return { mat: cladMat('board', 0.55), cast: true, receive: true }
      default:
        return { mat: stdMat('#8f949c', 0.5, 0.4), cast: true, receive: false }
    }
  }
  const downlight = stdMat('#fff6e0', 0.5, 0, undefined, '#ffd9a0', 0.25 + glow * 4)
  return (
    <group>
      {geos.map((g) => {
        const l = look(g.key)
        const cast = l.cast && g.key !== SHELL.cap
        return (
          <mesh
            key={g.key + (cuts ? 'c' : '') + mode}
            geometry={g.geo}
            material={cutOf(l.mat, g.key)}
            customDepthMaterial={cuts && cast && mode === 'low' ? cuts.shadow.depth : undefined}
            customDistanceMaterial={cuts && cast && mode === 'low' ? cuts.shadow.distance : undefined}
            castShadow={cast}
            receiveShadow={l.receive}
            userData={
              cut
                ? { cut: cut.cur, cap: g.key === SHELL.cap }
                : g.key === SHELL.wall || g.key === SHELL.skirt || g.key === SHELL.door
                  ? LIT
                  : NO_DATA
            }
          />
        )
      })}
      {built.lights.map((p, i) => (
        <group key={i} position={p}>
          <mesh geometry={CYL} material={downlight} scale={[0.07, 0.012, 0.07]} />
          {glow > 0 && canopy && <pointLight position={[0, -0.195, 0]} color="#ffcf96" intensity={3.2 * glow} distance={4.5} decay={1.6} />}
        </group>
      ))}
      {/* cortinas recogidas a los lados de los ventanales */}
      {built.curtains.map((c, i) => (
        <mesh
          key={i}
          geometry={curtainFor(c.w, c.h, 0.05)}
          material={curtainMat(glow)}
          position={[c.x, c.y, c.z]}
          rotation={[0, c.rot, 0]}
          receiveShadow
        />
      ))}
    </group>
  )
}

type PartsEntry = { palette: Palette; only: readonly string[] | undefined; top: number; item: FurnItem; mats: THREE.Material[] }
const partsCache = new WeakMap<Item, PartsEntry>()
const matIds = new Map<THREE.Material, number>()
const matById: THREE.Material[] = []

/** cada pieza con su material y la escala de su textura, como las pide el motor */
function toEngine(list: Part[], main: string, palette: Palette, grp: string, shadow: boolean, mats?: THREE.Material[]): FurnItem['parts'] {
  return list.map((p) => {
    const m = materialOf(p.m, main, palette)
    const f = furnMat(p.m, m, grp, !!p.emissive)
    let id = matIds.get(f.mat)
    if (id === undefined) {
      id = matById.length
      matIds.set(f.mat, id)
      matById.push(f.mat)
    }
    mats?.push(f.mat)
    // el bit bajo dice si la pieza proyecta sombra (los tapetes y los vidrios, no)
    const cast = shadow && m.opacity === undefined
    return {
      s: p.s,
      size: p.size,
      pos: p.pos,
      rot: p.rot,
      prof: p.prof,
      k: p.k,
      mat: id * 2 + (cast ? 1 : 0),
      soft: SOFT.has(p.m),
      tile: f.kind ? detailTexture(f.kind).size * f.zoom : 1,
      grain: f.kind === 'wood',
    }
  })
}

/** piezas de un mueble listas para el motor; se guardan por mueble porque al arrastrar solo cambia uno */
function furnParts(it: Item, palette: Palette, only?: readonly string[], top = it.h): FurnItem {
  const hit = partsCache.get(it)
  if (hit && hit.palette === palette && hit.only === only && hit.top === top) return hit.item
  const isPlant = it.kind === 'plant'
  const main = it.color ?? defaultMain(it.kind, palette)
  const grp = groupOf(it.kind)
  const flat = it.h < 0.05
  const mats: THREE.Material[] = []
  const list = parts(it.kind, it.w, it.d, it.h)
    // con modelo escaneado quedan los objetos de encima, puestos a la altura real de su cubierta
    .filter((p) => (only ? p.deco || only.includes(p.m) : !isPlant || !p.m.startsWith('plant')))
    .map((p) => (only ? { ...p, pos: [p.pos[0], p.pos[1] + top - it.h, p.pos[2]] as Part['pos'] } : p))
  const item: FurnItem = {
    x: it.x,
    y: it.y,
    rot: it.rot,
    lift: flat ? 0.006 : 0.005,
    parts: toEngine(list, main, palette, grp, !flat, mats),
  }
  partsCache.set(it, { palette, only, top, item, mats })
  return item
}

function beginDrag(it: Item, e: ThreeEvent<PointerEvent>) {
  if (e.button !== 0) return
  e.stopPropagation()
  const st = useStore.getState()
  st.select({ type: 'item', id: it.id })
  const hit = new THREE.Vector3()
  if (e.ray.intersectPlane(FLOOR_PLANE, hit)) {
    st.beginChange()
    dragState.cur = { id: it.id, ox: hit.x - it.x, oy: hit.z - it.y }
    if (dragState.controls?.current) dragState.controls.current.enabled = false
  }
}

const pk = {
  inv: new THREE.Matrix4(),
  ray: new THREE.Ray(),
  sph: new THREE.Sphere(),
  a: new THREE.Vector3(),
  b: new THREE.Vector3(),
  c: new THREE.Vector3(),
  hit: new THREE.Vector3(),
}

/**
 * Rayo contra una malla fusionada: primero descarta por mueble con una esfera y solo entonces prueba
 * los triángulos de ese mueble. Sin esto cada movimiento del puntero recorrería toda la malla.
 */
function pickRaycast(items: Item[], owners: Uint32Array) {
  return function (this: THREE.Mesh, raycaster: THREE.Raycaster, intersects: THREE.Intersection[]) {
    const pos = this.geometry.getAttribute('position') as THREE.BufferAttribute
    const idx = this.geometry.index
    if (!pos || !idx) return
    pk.inv.copy(this.matrixWorld).invert()
    pk.ray.copy(raycaster.ray).applyMatrix4(pk.inv)
    for (let o = 0; o < owners.length; o += 3) {
      const it = items[owners[o]]
      if (!it) continue
      const hgt = Math.max(it.h, 0.05) + 1
      pk.sph.center.set(it.x, hgt / 2, it.y)
      pk.sph.radius = Math.hypot(it.w, it.d, hgt) / 2 + 0.3
      if (!pk.ray.intersectsSphere(pk.sph)) continue
      for (let t = owners[o + 1], end = t + owners[o + 2]; t < end; t++) {
        pk.a.fromBufferAttribute(pos, idx.getX(t * 3))
        pk.b.fromBufferAttribute(pos, idx.getX(t * 3 + 1))
        pk.c.fromBufferAttribute(pos, idx.getX(t * 3 + 2))
        if (!pk.ray.intersectTriangle(pk.a, pk.b, pk.c, true, pk.hit)) continue
        const point = pk.hit.clone().applyMatrix4(this.matrixWorld)
        const distance = raycaster.ray.origin.distanceTo(point)
        if (distance < raycaster.near || distance > raycaster.far) continue
        intersects.push({ distance, point, object: this, faceIndex: t })
      }
    }
  }
}

type Scan = { spec: ModelSpec; model: Model }
/** el mueble escaneado que sustituye a este, si lo real está encendido y ya cargó */
function pickModel(it: Item, real: boolean): Scan | null {
  if (!real) return null
  const spec = modelFor(it.kind, it.id)
  const model = spec && getModel(spec.id)
  return spec && model ? { spec, model } : null
}

/**
 * Copia del modelo ajustada al mueble. La huella manda (es lo que califica el motor); la altura sigue a la
 * huella dentro de un margen para no aplastar ni estirar el modelo.
 */
function fitModel({ spec, model }: Scan, it: Item): { obj: THREE.Object3D; y0: number; h: number } {
  const turn = spec.turn ?? 0
  const odd = turn % 2 === 1
  const mw = odd ? model.size.z : model.size.x
  const md = odd ? model.size.x : model.size.z
  const mh = model.size.y
  const inner = model.scene.clone(true)
  inner.position.set(-(model.min.x + model.size.x / 2), -model.min.y, -(model.min.z + model.size.z / 2))
  const pivot = new THREE.Group()
  pivot.rotation.y = (turn * Math.PI) / 2
  pivot.add(inner)
  const obj = new THREE.Group()
  obj.add(pivot)
  let y0 = 0
  if (spec.fit === 'box') {
    const sx = it.w / mw,
      sz = it.d / md
    const s = Math.sqrt(sx * sz)
    obj.scale.set(sx, Math.min(Math.max(it.h / mh, s * 0.8), s * 1.25), sz)
  } else if (spec.fit === 'plant') {
    obj.scale.setScalar(Math.min(it.h / mh, (1.5 * Math.max(it.w, it.d)) / Math.max(mw, md)))
  } else {
    // cuelga del techo; si el cable es largo, el sobrante queda dentro de la losa y la esfera libra la cabeza
    const s = (it.w * 0.9) / mw
    obj.scale.setScalar(s)
    y0 = Math.max(it.h + 0.03 - mh * s, 2.02)
    obj.position.y = y0
  }
  return { obj, y0, h: mh * obj.scale.y }
}

const FurnModel = memo(function FurnModel({ it, pick, interactive }: { it: Item; pick: Scan; interactive: boolean }) {
  const fit = useMemo(() => fitModel(pick, it), [pick.model, pick.spec, it.w, it.d, it.h])
  return (
    <group
      position={[it.x, 0.005, it.y]}
      rotation={[0, -rad(it.rot), 0]}
      onPointerDown={interactive ? (e) => beginDrag(it, e) : undefined}
      onClick={interactive ? (e) => e.stopPropagation() : undefined}
    >
      <primitive object={fit.obj} />
      {/* caja invisible para el clic: el modelo no se prueba triángulo a triángulo */}
      {interactive && <mesh geometry={BOX} position={[0, fit.y0 + fit.h / 2, 0]} scale={[it.w, fit.h, it.d]} visible={false} />}
    </group>
  )
})

const NO_KEYS: readonly string[] = []
/** altura a la que queda la cubierta de un modelo ya ajustado al mueble */
function modelTop({ spec, model }: Scan, it: Item): number {
  if (spec.fit !== 'box') return it.h
  const s = Math.sqrt((it.w * it.d) / (model.size.x * model.size.z))
  return model.size.y * Math.min(Math.max(it.h / model.size.y, s * 0.8), s * 1.25)
}

type FurnProps = { items: Item[]; palette: Palette; interactive: boolean }
/**
 * El mueble que se está moviendo va en su propia malla y los demás se quedan quietos en la suya. Rearmar toda
 * la casa en cada paso del arrastre costaba más que dibujarla.
 */
const Furniture = memo(function Furniture(p: FurnProps) {
  const last = useRef({ items: p.items, moving: null as string | null, still: p.items })
  const L = last.current
  if (L.items !== p.items) {
    const diff = L.items.length === p.items.length ? p.items.filter((it, i) => it !== L.items[i]) : []
    const moving = diff.length === 1 ? diff[0].id : null
    const still = moving ? p.items.filter((i) => i.id !== moving) : p.items
    const same = still.length === L.still.length && still.every((it, i) => it === L.still[i])
    last.current = { items: p.items, moving, still: same ? L.still : still }
  }
  const { moving, still } = last.current
  const one = moving ? p.items.filter((i) => i.id === moving) : null
  return (
    <>
      <FurnitureSet {...p} items={still} />
      {one && <FurnitureSet key="moving" {...p} items={one} />}
    </>
  )
})

/** varios muebles en una malla por material, armada por el motor; el clic se resuelve por triángulo */
const FurnitureSet = memo(function FurnitureSet({
  items,
  palette,
  interactive,
}: {
  items: Item[]
  palette: Palette
  interactive: boolean
}) {
  const real = useStore((s) => s.scene.real !== false)
  const loaded = usePhVersion()
  // los que tienen modelo escaneado salen de la malla fusionada y se dibujan aparte
  const picks = useMemo(() => items.map((it) => pickModel(it, real)), [items, real, loaded])
  const groups = useMemo(
    () =>
      furnitureMesh(
        items.map((it, i) =>
          picks[i] ? furnParts(it, palette, picks[i]!.spec.keep ?? NO_KEYS, modelTop(picks[i]!, it)) : furnParts(it, palette),
        ),
      ),
    [items, palette, picks],
  )
  const geos = useGroupGeometries(groups)
  const nReal = picks.reduce((n, p) => n + (p ? 1 : 0), 0)
  useEffect(() => touchShadows(), [nReal])
  const onDown = (owners: Uint32Array) => (e: ThreeEvent<PointerEvent>) => {
    const face = e.faceIndex
    if (face == null) return
    for (let i = 0; i < owners.length; i += 3) {
      if (face >= owners[i + 1] && face < owners[i + 1] + owners[i + 2]) {
        const it = items[owners[i]]
        if (it) beginDrag(it, e)
        return
      }
    }
  }
  return (
    <group>
      {geos.map((g) => (
        <mesh
          key={g.key}
          geometry={g.geo}
          material={matById[g.key >> 1]}
          castShadow={(g.key & 1) === 1}
          receiveShadow
          raycast={interactive ? pickRaycast(items, g.owners) : undefined}
          onPointerDown={interactive ? onDown(g.owners) : undefined}
          onClick={interactive ? (e) => e.stopPropagation() : undefined}
        />
      ))}
      {items.map((it, i) => picks[i] && <FurnModel key={it.id} it={it} pick={picks[i]!} interactive={interactive} />)}
    </group>
  )
})

/** lo que sí va por mueble: el follaje de las plantas y los contornos de selección o aviso */
const FurnMark = memo(function FurnMark({
  it,
  selected,
  flag,
  hl,
  interactive,
}: {
  it: Item
  selected: boolean
  flag: '' | 'bad' | 'warn'
  hl: boolean
  interactive: boolean
}) {
  const real = useStore((s) => s.scene.real !== false)
  usePhVersion()
  // la planta escaneada trae su follaje; la generada lo lleva aparte
  const isPlant = it.kind === 'plant' && !pickModel(it, real)
  const flat = it.h < 0.05
  const hgt = Math.max(it.h, groupOf(it.kind) === 'tv' ? it.h + 0.95 : it.h, 0.05)
  return (
    <group
      position={[it.x, flat ? 0.006 : 0.005, it.y]}
      rotation={[0, -rad(it.rot), 0]}
      onPointerDown={interactive ? (e) => beginDrag(it, e) : undefined}
      onClick={interactive ? (e) => e.stopPropagation() : undefined}
    >
      {isPlant && <Shrub x={0} y={0.52} z={0} s={Math.max(it.w, it.d) * 0.95} variant={it.id.charCodeAt(it.id.length - 1) % 3} />}
      {(selected || hl || flag) && (
        <lineSegments position={[0, hgt / 2, 0]} scale={[it.w + 0.06, hgt + 0.04, it.d + 0.06]} geometry={EDGES}>
          <lineBasicMaterial
            color={flag === 'bad' ? '#ff5a4f' : hl ? '#ffb020' : selected ? '#6f8cff' : '#ffb020'}
            transparent
            opacity={selected || hl || flag === 'bad' ? 1 : 0.55}
          />
        </lineSegments>
      )}
      {flag === 'bad' && (
        <mesh position={[0, hgt / 2, 0]} scale={[it.w + 0.02, hgt, it.d + 0.02]} geometry={BOX}>
          <meshBasicMaterial color="#ff4d42" transparent opacity={0.16} depthWrite={false} />
        </mesh>
      )}
    </group>
  )
})

const FABRIC_GROUPS = new Set(['bed', 'sofa', 'armchair', 'chair', 'ochair'])
const PLAIN_GROUPS = new Set(['mat', 'bench', 'cardio', 'car'])
/** tela con tejido, madera con veta; lo demás (metal, piedra pulida, laca) queda liso */
function furnMat(
  key: string,
  m: ReturnType<typeof materialOf>,
  group: string,
  emissive: boolean,
): { mat: THREE.Material; kind: DetailKind | null; zoom: number } {
  if (key === 'glass') return { mat: glassMat(), kind: null, zoom: 1 }
  if (key === 'splash') return { mat: cladMat('wall_tile', 0.16), kind: null, zoom: 1 }
  if (m.opacity !== undefined || (emissive && m.emissive))
    return { mat: stdMat(m.color, m.rough, m.metal, m.opacity, emissive ? m.emissive : undefined), kind: null, zoom: 1 }
  let kind: DetailKind | null = null
  if (key === 'wood' || key === 'woodDark') kind = 'wood'
  else if (key === 'fabric' || key === 'rug' || key === 'rugLight' || key === 'linen') kind = 'fabric'
  else if ((key === 'white' || key === 'accent') && FABRIC_GROUPS.has(group) && group !== 'ochair') kind = 'fabric'
  else if (key === 'main' || key === 'mainLight') kind = FABRIC_GROUPS.has(group) ? 'fabric' : PLAIN_GROUPS.has(group) ? null : 'wood'
  // cada tela con su hilo: el tapete y la manta son gruesos, el tapiz del sofá medio y la sábana fina
  const zoom =
    kind === 'wood' ? 0.7 : key.startsWith('rug') ? 3.4 : key === 'accent' ? 2.8 : key === 'main' || key === 'mainLight' ? 2 : 1.4
  const bump = kind !== 'fabric' ? 1 : key.startsWith('rug') ? 2.6 : key === 'accent' ? 2.2 : key === 'white' ? 0.7 : 1.5
  return {
    mat: kind
      ? surfMatUv(m.color, kind === 'wood' ? Math.min(m.rough, 0.52) : m.rough, kind, m.metal, bump)
      : stdMat(m.color, m.rough, m.metal),
    kind,
    zoom,
  }
}

const curtains = new Map<number, THREE.MeshStandardMaterial>()
/** tela ligera: de noche deja pasar algo de la luz del cuarto */
function curtainMat(glow: number): THREE.MeshStandardMaterial {
  const k = Math.round(glow * 10)
  let m = curtains.get(k)
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: '#ece6da',
      roughness: 0.96,
      side: THREE.DoubleSide,
      emissive: new THREE.Color('#ffcf9a'),
      emissiveIntensity: 0.22 * glow,
    })
    curtains.set(k, m)
  }
  return m
}

const EDGES = new THREE.EdgesGeometry(BOX)
/** materiales blandos: llevan las aristas más redondeadas */
const SOFT = new Set(['ceramic', 'main', 'mainLight', 'fabric', 'linen', 'accent', 'white', 'rug', 'rugLight'])
const FLOOR_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
const dragState: { cur: { id: string; ox: number; oy: number } | null; controls: React.RefObject<any> | null } = {
  cur: null,
  controls: null,
}

let floorAt: ((clientX: number, clientY: number) => { x: number; y: number } | null) | null = null

/** arrastre de muebles sobre el piso */
function DragController({ controls }: { controls: React.RefObject<any> }) {
  const { gl, camera } = useThree()
  useEffect(() => {
    const el = gl.domElement
    const ray = new THREE.Raycaster()
    const hit = new THREE.Vector3()
    const move = (e: PointerEvent) => {
      const d = dragState.cur
      if (!d) return
      wake()
      if (controls.current) controls.current.enabled = false
      const r = el.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera)
      if (!ray.ray.intersectPlane(FLOOR_PLANE, hit)) return
      const st = useStore.getState()
      const plan = st.project!.plan
      const it = plan.items.find((i) => i.id === d.id)
      if (!it) return
      let next = { ...it, x: e.altKey ? hit.x - d.ox : snapTo(hit.x - d.ox, 0.05), y: e.altKey ? hit.z - d.oy : snapTo(hit.z - d.oy, 0.05) }
      if (!e.altKey && groupOf(it.kind) !== 'rug') next = snapItemToWalls(next, plan)
      st.updateItem(it.id, { x: next.x, y: next.y }, false)
    }
    const up = () => {
      dragState.cur = null
      if (controls.current) controls.current.enabled = true
    }
    // en window: OrbitControls captura el puntero y el canvas deja de recibir los movimientos
    dragState.controls = controls
    // punto del piso bajo el cursor, para soltar muebles desde la biblioteca
    floorAt = (cx, cy) => {
      const r = el.getBoundingClientRect()
      ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera)
      const q = new THREE.Vector3()
      return ray.ray.intersectPlane(FLOOR_PLANE, q) ? { x: q.x, y: q.z } : null
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      floorAt = null
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [gl, camera, controls])
  return null
}

let solarMat: THREE.MeshStandardMaterial | null = null
/** paneles solares inclinados sobre la azotea más alta */
function Solar({ x, y, z }: { x: number; y: number; z: number }) {
  if (!solarMat) solarMat = new THREE.MeshStandardMaterial({ map: solarTexture(), roughness: 0.16, metalness: 0.35, envMapIntensity: 1.5 })
  const frame = stdMat('#8d9198', 0.4, 0.7)
  const tilt = 0.24
  return (
    <group position={[x, y, z]}>
      {[-1, 0, 1].map((i) => (
        <group key={i} position={[i * 1.06, 0, 0]}>
          {[0, 1].map((j) => (
            <group key={j} position={[0, 0.3, (j - 0.5) * 1.9]} rotation={[tilt, 0, 0]}>
              <mesh geometry={BOX} material={frame} scale={[1.02, 0.035, 1.67]} castShadow />
              <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.019, 0]} material={solarMat!}>
                <planeGeometry args={[1, 1.65]} />
              </mesh>
              <mesh geometry={BOX} material={frame} position={[0, -0.16, -0.7]} scale={[0.04, 0.34, 0.04]} castShadow />
              <mesh geometry={BOX} material={frame} position={[0, -0.06, 0.7]} scale={[0.04, 0.14, 0.04]} />
            </group>
          ))}
        </group>
      ))}
    </group>
  )
}

/** altura de la azotea sobre los muros, y del pretil */
const ROOF_Y = 0.3
const FASCIA = '#eceae5'

function Roof({
  plan,
  rooms,
  H,
  terrace = false,
  solar = false,
}: {
  plan: Pick<Plan, 'walls'>
  rooms: Pick<Room, 'id' | 'poly'>[]
  H: number
  terrace?: boolean
  solar?: boolean
}) {
  const bb = useMemo(() => {
    const xs = plan.walls.flatMap((w) => [w.a.x, w.b.x]),
      zs = plan.walls.flatMap((w) => [w.a.y, w.b.y])
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }
  }, [plan.walls])
  const solarAt = { x: (bb.x0 + bb.x1) / 2, z: bb.z0 + (bb.z1 - bb.z0) * 0.42 }
  const fits = solar && bb.x1 - bb.x0 > 4.6 && bb.z1 - bb.z0 > 5.4 && rooms.some((r) => pointInPoly({ x: solarAt.x, y: solarAt.z }, r.poly))
  const top = useMemo(() => texMat(terrace ? 'paver' : 'gravel', terrace ? 0.65 : 0.95), [terrace])
  const parapet = surfMat(FASCIA, 0.8, 'stucco')
  const gap = stdMat('#26272b', 0.6, 0.3)
  const inner = stdMat('#5a5b5f', 0.95)
  return (
    <group>
      {fits && <Solar x={solarAt.x} y={H + ROOF_Y} z={solarAt.z} />}
      {rooms.map((r) => (
        <mesh key={r.id} geometry={flatGeometry(r.poly, H + ROOF_Y, true, top.size)} material={top.mat} castShadow receiveShadow />
      ))}
      {plan.walls.map((w) => {
        const L = wallLen(w)
        if (L < 0.02) return null
        // solo los muros del perímetro llevan volado y pretil
        const mx = (w.a.x + w.b.x) / 2,
          my = (w.a.y + w.b.y) / 2
        const nx = -(w.b.y - w.a.y) / L,
          ny = (w.b.x - w.a.x) / L
        const d = w.t / 2 + 0.25
        const inA = rooms.some((r) => pointInPoly({ x: mx + nx * d, y: my + ny * d }, r.poly))
        const inB = rooms.some((r) => pointInPoly({ x: mx - nx * d, y: my - ny * d }, r.poly))
        const outer = !(inA && inB)
        return (
          <group key={w.id} position={[w.a.x, 0, w.a.y]} rotation={[0, -wallAngle(w), 0]}>
            {outer ? (
              <>
                {/* entrecalle oscura: la losa parece flotar sobre los muros */}
                <mesh geometry={BOX} material={gap} position={[L / 2, H + 0.035, 0]} scale={[L + w.t + 0.03, 0.07, w.t + 0.03]} />
                <mesh
                  geometry={BOX}
                  material={parapet}
                  position={[L / 2, H + 0.23, 0]}
                  scale={[L + w.t + 0.44, 0.32, w.t + 0.44]}
                  castShadow
                  receiveShadow
                />
              </>
            ) : (
              <mesh
                geometry={BOX}
                material={inner}
                position={[L / 2, H + 0.145, 0]}
                scale={[L + w.t, 0.29, w.t + 0.02]}
                castShadow
                receiveShadow
              />
            )}
          </group>
        )
      })}
    </group>
  )
}

/** focos empotrados: retícula pareja, separada de los muros */
function spotGrid(poly: Vec2[]): [number, number][] {
  const xs = poly.map((p) => p.x),
    ys = poly.map((p) => p.y)
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys)
  const n = (l: number) => Math.max(1, Math.min(4, Math.round(l / 1.9)))
  const nx = n(x1 - x0),
    ny = n(y1 - y0)
  const out: [number, number][] = []
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const x = x0 + ((x1 - x0) * (i + 0.5)) / nx,
        y = y0 + ((y1 - y0) * (j + 0.5)) / ny
      if (pointInPoly({ x, y }, poly)) out.push([x, y])
    }
  return out
}

/** no se dibuja: solo cuenta para el mapa de sombras */
const SHADOW_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
const SHADE = { noBake: true, shadowOnly: true }

const Ceilings = memo(function Ceilings({
  rooms,
  H,
  glow,
  sunEl,
}: {
  /** altura del sol en el recorrido; afuera no hace falta */ sunEl?: number
  rooms: Pick<Room, 'id' | 'poly' | 'cx' | 'cy'>[]
  H: number
  glow: number
}) {
  const mat = surfMat('#fbfaf7', 0.95, 'stucco', 0, 0.4)
  const lamp = stdMat('#fff6e0', 0.5, 0, undefined, '#ffd9a0', 0.25 + glow * 6)
  const trim = stdMat('#f4f2ee', 0.6)
  const lights = useStore((s) => s.scene.lights)
  const spots = useMemo(() => rooms.flatMap((r) => spotGrid(r.poly)), [rooms])
  const geos = useMemo(() => rooms.map((r) => flatGeometry(grow(r.poly, 0.03), H - 0.002, false)), [rooms, H])
  const shades = useMemo(
    () => (sunEl ? rooms.map((r) => flatGeometry(grow(r.poly, 0.25 / Math.tan(rad(sunEl))), H + 0.25, false)) : []),
    [rooms, H, sunEl],
  )
  useEffect(() => () => geos.forEach((g) => g.dispose()), [geos])
  useEffect(() => () => shades.forEach((g) => g.dispose()), [shades])
  return (
    <group>
      {/* da sombra: three dibuja en el mapa de sombras las caras que miran al lado contrario del sol. La azotea es una
          lámina que solo mira hacia arriba y no contaba, así que el sol entraba a los cuartos a través del techo */}
      {rooms.map((r, i) => (
        <mesh key={r.id} geometry={geos[i]} material={mat} userData={LIT} castShadow />
      ))}
      {/* al ras del techo, el margen del mapa de sombras dejaba una raya de sol en lo alto del muro. Otra lámina, más
          arriba y con el alero justo para esta altura del sol, la tapa sin robarle nada a las ventanas */}
      {shades.map((g, i) => (
        <mesh key={'s' + i} geometry={g} material={SHADOW_ONLY} userData={SHADE} castShadow />
      ))}
      {lights &&
        spots.map(([x, z], i) => (
          <group key={i} position={[x, H, z]}>
            <mesh geometry={CYL} material={trim} position={[0, -0.006, 0]} scale={[0.062, 0.012, 0.062]} />
            <mesh geometry={CYL} material={lamp} position={[0, -0.0085, 0]} scale={[0.046, 0.012, 0.046]} />
          </group>
        ))}
    </group>
  )
})

/** cada luz le cuesta a todos los píxeles: solo alumbran de verdad las lámparas más cercanas a la persona */
const WARM = [0, 1, 2]

const warmSpots = (items: Item[]) =>
  items
    .filter((i) => ['lamp', 'night'].includes(groupOf(i.kind)))
    .map((i) => new THREE.Vector3(i.x, groupOf(i.kind) === 'lamp' ? i.h - 0.1 : i.h + 0.3, i.y))

/** luz cálida y baja de lámparas de pie y de buró; pasa de una a otra con un fundido, sin que se note */
function WarmLamps({ items, glow }: { items: Item[]; glow: number }) {
  const spots = useMemo(() => warmSpots(items), [items])
  const refs = useRef<(THREE.PointLight | null)[]>([])
  const at = useRef<number[]>([])
  useEffect(() => {
    at.current = []
  }, [spots])
  useFrame(({ camera }, dt) => {
    const near = spots
      .map((p, i) => ({ i, d: p.distanceToSquared(camera.position) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, WARM.length)
      .map((q) => q.i)
    const k = 1 - Math.exp(-Math.min(dt, 0.05) * 6)
    WARM.forEach((n) => {
      const l = refs.current[n]
      if (!l) return
      const cur = at.current[n]
      const keep = cur !== undefined && near.includes(cur)
      const goal = keep ? 2.1 * glow : 0
      if (Math.abs(l.intensity - goal) > 0.01) {
        l.intensity += (goal - l.intensity) * k
        wake(60)
      } else if (!keep) {
        const next = near.find((i) => !at.current.includes(i))
        if (next === undefined) return
        at.current[n] = next
        l.position.copy(spots[next])
        wake(60)
      }
    })
  })
  if (glow <= 0 || !spots.length) return null
  return (
    <>
      {WARM.map((n) => (
        <pointLight
          key={n}
          ref={(l) => {
            refs.current[n] = l
          }}
          color="#ffb872"
          intensity={0}
          distance={4.2}
          decay={1.7}
        />
      ))}
    </>
  )
}

/** pegado al muro: si entrara al cálculo de luz, el muro guardaría su sombra y asomaría como un halo */
const FLUSH = { noBake: true }

/** lo fijo que cuelga de los muros por dentro: alacenas, salpicadero, campana y apagadores */
const Fittings = memo(function Fittings({ plan, palette, kitchen }: { plan: Plan; palette: Palette; kitchen: boolean }) {
  const [solid, thin] = useMemo(() => {
    const out: FurnItem[] = [],
      flat: FurnItem[] = []
    if (kitchen)
      for (const it of plan.items) {
        const g = groupOf(it.kind)
        if (g !== 'counter' && g !== 'stove' && g !== 'sink') continue
        const a = rad(it.rot)
        const bx = Math.sin(a),
          by = -Math.cos(a)
        const back = { x: it.x + (bx * it.d) / 2, y: it.y + (by * it.d) / 2 }
        for (const wall of plan.walls) {
          const L = wallLen(wall)
          const ux = (wall.b.x - wall.a.x) / L,
            uy = (wall.b.y - wall.a.y) / L
          if (Math.abs(ux * bx + uy * by) > 0.05) continue
          const t = (back.x - wall.a.x) * ux + (back.y - wall.a.y) * uy
          const gap = Math.abs((back.x - wall.a.x) * -uy + (back.y - wall.a.y) * ux) - wall.t / 2
          if (gap < -0.05 || gap > 0.2 || t < 0 || t > L) continue
          const over = plan.openings.filter((o) => o.wall === wall.id && Math.abs(o.pos - t) < o.w / 2 + it.w / 2 - 0.02)
          const list = kitchenWall(g, it.w, it.d, it.h, Math.max(0, gap), wall.h, over.length ? Math.min(...over.map((o) => o.sill)) : null)
          for (const [to, some] of [
            [flat, list.filter((p) => g === 'stove' || p.m === 'splash')],
            [out, list.filter((p) => g !== 'stove' && p.m !== 'splash')],
          ] as const)
            if (some.length)
              to.push({ x: it.x, y: it.y, rot: it.rot, lift: 0, parts: toEngine(some, palette.cabinet, palette, 'counter', true) })
          break
        }
      }
    for (const o of plan.openings) {
      if (o.kind !== 'door') continue
      const wall = plan.walls.find((w) => w.id === o.wall)
      if (!wall) continue
      const L = wallLen(wall),
        ux = (wall.b.x - wall.a.x) / L,
        uy = (wall.b.y - wall.a.y) / L
      // del lado de la manija; si ahí topa con otro muro o vano, del otro
      const t = [o.pos + o.w / 2 + 0.17, o.pos - o.w / 2 - 0.17].find(
        (q) =>
          q > 0.14 &&
          q < L - 0.14 &&
          !plan.openings.some((p) => p.id !== o.id && p.wall === o.wall && Math.abs(p.pos - q) < p.w / 2 + 0.1) &&
          !plan.walls.some(
            (w) =>
              w !== wall &&
              [w.a, w.b].some(
                (e) =>
                  Math.abs((e.x - wall.a.x) * -uy + (e.y - wall.a.y) * ux) < 0.12 &&
                  Math.abs((e.x - wall.a.x) * ux + (e.y - wall.a.y) * uy - q) < w.t / 2 + 0.08,
              ),
          ),
      )
      if (t === undefined) continue
      for (const s of [1, -1])
        flat.push({
          x: wall.a.x + ux * t - uy * s * (wall.t / 2),
          y: wall.a.y + uy * t + ux * s * (wall.t / 2),
          rot: (Math.atan2(uy, ux) * 180) / Math.PI + (s > 0 ? 0 : 180),
          lift: 0,
          parts: toEngine(switchPlate(), '#ffffff', palette, 'outlet', false),
        })
    }
    return [furnitureMesh(out), furnitureMesh(flat)]
  }, [plan.items, plan.walls, plan.openings, palette, kitchen])
  const a = useGroupGeometries(solid),
    b = useGroupGeometries(thin)
  return (
    <>
      {a.map((g) => (
        <mesh key={g.key} geometry={g.geo} material={matById[g.key >> 1]} castShadow={(g.key & 1) === 1} receiveShadow />
      ))}
      {b.map((g) => (
        <mesh key={g.key} geometry={g.geo} material={matById[g.key >> 1]} receiveShadow userData={FLUSH} />
      ))}
    </>
  )
})

/** cuadros sobre el muro que queda detrás de sofás, camas y comedores; nunca encima de una ventana */
function WallArt({ plan, palette, H }: { plan: Plan; palette: Palette; H: number }) {
  const list = useMemo(() => {
    const out: { x: number; z: number; rot: number; w: number; h: number; seed: number }[] = []
    for (const it of plan.items) {
      const g = groupOf(it.kind)
      if (g !== 'sofa' && g !== 'bed' && g !== 'desk' && g !== 'dresser') continue
      const a = rad(it.rot)
      // dirección hacia la espalda del mueble
      const bx = Math.sin(a),
        by = -Math.cos(a)
      const back = { x: it.x + (bx * it.d) / 2, y: it.y + (by * it.d) / 2 }
      const n = g === 'sofa' ? 3 : g === 'bed' ? 2 : 1
      const w = g === 'sofa' ? 0.5 : 0.48,
        gap = 0.16,
        span = n * w + (n - 1) * gap
      let best: { w: Wall; t: number; d: number; s: number } | null = null
      for (const wall of plan.walls) {
        const L = wallLen(wall)
        if (L < span + 0.3) continue
        const ux = (wall.b.x - wall.a.x) / L,
          uy = (wall.b.y - wall.a.y) / L
        if (Math.abs(ux * bx + uy * by) > 0.2) continue
        const t = (back.x - wall.a.x) * ux + (back.y - wall.a.y) * uy
        const s = (it.x - wall.a.x) * -uy + (it.y - wall.a.y) * ux
        const d = Math.abs((back.x - wall.a.x) * -uy + (back.y - wall.a.y) * ux)
        if (d > 0.45 || t < span / 2 + 0.1 || t > L - span / 2 - 0.1) continue
        if (plan.openings.some((o) => o.wall === wall.id && Math.abs(o.pos - t) < o.w / 2 + span / 2 + 0.08)) continue
        if (
          plan.walls.some(
            (q) =>
              q !== wall &&
              [q.a, q.b].some((p) => {
                const pt = (p.x - wall.a.x) * ux + (p.y - wall.a.y) * uy,
                  pd = Math.abs((p.x - wall.a.x) * -uy + (p.y - wall.a.y) * ux)
                return pd < 0.12 && Math.abs(pt - t) < span / 2 + 0.1
              }),
          )
        )
          continue
        if (!best || d < best.d) best = { w: wall, t, d, s: Math.sign(s) || 1 }
      }
      if (!best) continue
      const W = best.w,
        L = wallLen(W)
      const ux = (W.b.x - W.a.x) / L,
        uy = (W.b.y - W.a.y) / L
      const off = best.s * (W.t / 2 + 0.018)
      let seed = 0
      for (const ch of it.id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0
      for (let i = 0; i < n; i++) {
        const t = best.t + (i - (n - 1) / 2) * (w + gap)
        out.push({
          x: W.a.x + ux * t - uy * off,
          z: W.a.y + uy * t + ux * off,
          rot: Math.atan2(-uy * best.s, ux * best.s),
          w,
          h: w * 1.35,
          seed: (seed % 97) + i,
        })
      }
    }
    return out
  }, [plan.items, plan.walls, plan.openings])
  const mats = useMemo(() => new Map<number, THREE.MeshStandardMaterial>(), [palette])
  const frame = stdMat('#2b2724', 0.45)
  const mount = stdMat('#f6f3ec', 0.9)
  const cols = [palette.accent, palette.woodDark, palette.wood, '#3f4a4d', '#c9a78a']
  return (
    <>
      {list.map((a, i) => {
        let m = mats.get(a.seed)
        if (!m) mats.set(a.seed, (m = new THREE.MeshStandardMaterial({ map: artTexture(cols, a.seed), roughness: 0.55 })))
        return (
          <group key={i} position={[a.x, Math.min(1.62, H - 0.6), a.z]} rotation={[0, a.rot, 0]} userData={FLUSH}>
            <mesh geometry={BOX} material={frame} scale={[a.w, a.h, 0.03]} castShadow />
            <mesh geometry={BOX} material={mount} position={[0, 0, 0.012]} scale={[a.w - 0.035, a.h - 0.035, 0.012]} />
            <mesh position={[0, 0, 0.0195]} material={m}>
              <planeGeometry args={[a.w - 0.15, a.h - 0.17]} />
            </mesh>
          </group>
        )
      })}
    </>
  )
}

/** huella del segundo nivel: ~58 % de la casa, del lado de la entrada y con volado al frente */
export function upperFootprint(plan: Plan, rooms: Room[]): { x0: number; x1: number; z0: number; z1: number; right: boolean } | null {
  if (!rooms.length) return null
  const b = planBounds(plan)
  if (b.w < 5.5 || b.h < 4.5) return null
  const cover = (x0: number, x1: number) => {
    let hit = 0
    for (let i = 0; i < 7; i++)
      for (let j = 0; j < 7; j++) {
        const q = { x: x0 + ((x1 - x0) * (i + 0.5)) / 7, y: b.y0 + (b.h * (j + 0.5)) / 7 }
        if (rooms.some((r) => pointInPoly(q, r.poly))) hit++
      }
    return hit / 49
  }
  const site = siteLayout(plan, false)
  const preferRight = (site.door ?? b.cx) >= b.cx
  const k = Math.max(3.6, Math.min(b.w * 0.58, 9))
  const opts = [
    { x0: b.x1 - k, x1: b.x1, right: true },
    { x0: b.x0, x1: b.x0 + k, right: false },
  ].sort((a, c) => Number(c.right === preferRight) - Number(a.right === preferRight))
  const pick = opts.find((o) => cover(o.x0, o.x1) >= 0.88)
  if (!pick) return null
  // sobresale medio metro del lado libre y 0.9 m al frente
  return { x0: pick.right ? pick.x0 : pick.x0 - 0.5, x1: pick.right ? pick.x1 + 0.5 : pick.x1, z0: b.y0, z1: b.y1 + 0.9, right: pick.right }
}

const SLAB = 0.42

/** vuelo del balcón del segundo nivel */
const BALCONY = 1.05
const UPPER_CLAD = { uo: 'board' } as const

/** barandal de vidrio con pasamanos delgado, a lo largo de x */
function Railing({ x0, x1, z, y, cut }: { x0: number; x1: number; z: number; y: number; cut?: [number, number] }) {
  // «cut» quita el tramo que ya ocupa el volumen de arriba
  let a = x0,
    b = x1
  if (cut) {
    if (cut[1] > b) b = Math.min(b, cut[0])
    else a = Math.max(a, cut[1])
  }
  if (b - a < 0.4) return null
  const metal = stdMat('#2c2e33', 0.38, 0.65)
  const n = Math.max(1, Math.round((b - a) / 1.3)),
    w = (b - a) / n
  return (
    <group>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} geometry={BOX} material={glassMat()} position={[a + w * (i + 0.5), y + 0.5, z]} scale={[w - 0.02, 0.94, 0.014]} />
      ))}
      <mesh geometry={BOX} material={metal} position={[(a + b) / 2, y + 0.985, z]} scale={[b - a, 0.03, 0.045]} castShadow />
      <mesh geometry={BOX} material={metal} position={[(a + b) / 2, y + 0.03, z]} scale={[b - a, 0.06, 0.05]} castShadow />
    </group>
  )
}

/** sala exterior de la terraza */
function Lounge({ x0, x1, z0, z1, palette }: { x0: number; x1: number; z0: number; z1: number; palette: Palette }) {
  const items = useMemo(() => {
    const cx = (x0 + x1) / 2,
      cz = (z0 + z1) / 2
    const it = (id: string, kind: string, y: number, rot: number, w: number, d: number, h: number): Item => ({
      id,
      kind,
      name: kind,
      x: cx,
      y,
      rot,
      w,
      d,
      h,
    })
    return [
      it('ut1', 'sofa2', z0 + 0.75, 0, Math.min(x1 - x0 - 0.4, 1.7), 0.85, 0.72),
      it('ut2', 'coffee_table', cz - 0.1, 0, 1, 0.55, 0.36),
      it('ut3', 'armchair', z1 - 0.95, 180, 0.8, 0.8, 0.74),
    ]
  }, [x0, x1, z0, z1])
  return <Furniture items={items} palette={palette} interactive={false} />
}

/** Segundo nivel como volumen exterior: losa en volado, ventanales, cortinas y azotea ajardinada. */
function Upper({
  plan,
  rooms,
  H,
  color,
  floor,
  palette,
  glow,
}: {
  plan: Plan
  rooms: Room[]
  H: number
  color: string
  floor: string
  palette: Palette
  glow: number
}) {
  const U = useMemo(() => upperFootprint(plan, rooms), [plan.walls, plan.openings, rooms])
  const b = useMemo(() => planBounds(plan), [plan.walls])
  const floorM = floorMat(floor)
  const model = useMemo(() => {
    if (!U) return null
    const hh = 2.6
    const W = U.x1 - U.x0,
      D = U.z1 - U.z0
    const mk = (id: string, ax: number, ay: number, bx: number, by: number): Wall => ({
      id,
      a: { x: ax, y: ay },
      b: { x: bx, y: by },
      t: 0.2,
      h: hh,
    })
    // «inner» da a la azotea; «outer», al costado libre de la casa
    const xi = U.right ? U.x0 : U.x1,
      xo = U.right ? U.x1 : U.x0
    const walls = [
      mk('uf', U.x0, U.z1, U.x1, U.z1),
      mk('ub', U.x1, U.z0, U.x0, U.z0),
      mk('ui', xi, U.z0, xi, U.z1),
      mk('uo', xo, U.z1, xo, U.z0),
    ]
    const win = (id: string, wall: string, pos: number, w: number, h = 2.3, sill = 0): Opening => ({
      id,
      wall,
      kind: 'window',
      pos,
      w: snapTo(w, 0.05),
      h,
      sill,
      flip: false,
    })
    const fw = Math.min(W - 1.5, 4.4)
    const iw = Math.min(2.6, D - 2.4)
    const ops: Opening[] = [
      win('u1', 'uf', W / 2, fw),
      win('u2', 'ui', D - 1.0 - iw / 2, iw),
      win('u3', 'uo', D * 0.3, 1.1),
      win('u4', 'uo', D * 0.7, 1.1),
      win('u5', 'ub', W / 2, 1.2, 0.6, 1.5),
    ]
    const cx = (U.x0 + U.x1) / 2,
      cz = (U.z0 + U.z1) / 2
    const poly = [
      { x: U.x0, y: U.z0 },
      { x: U.x1, y: U.z0 },
      { x: U.x1, y: U.z1 },
      { x: U.x0, y: U.z1 },
    ]
    const room = { id: 'upper', poly, cx, cy: cz }
    const it = (id: string, kind: string, x: number, y: number, rot: number, w: number, d: number, h: number): Item => ({
      id,
      kind,
      name: kind,
      x,
      y,
      rot,
      w,
      d,
      h,
    })
    const items = [
      it('ub1', 'bed_queen', cx, U.z0 + 1.25, 0, 1.6, 2.05, 0.55),
      it('ub2', 'nightstand', cx - 1.15, U.z0 + 0.4, 0, 0.45, 0.4, 0.5),
      it('ub3', 'nightstand', cx + 1.15, U.z0 + 0.4, 0, 0.45, 0.4, 0.5),
      it('ub4', 'armchair', cx + (U.right ? -1 : 1) * (W / 2 - 1.1), U.z1 - 1.6, U.right ? 135 : 225, 0.85, 0.85, 0.8),
      it('ub5', 'floor_lamp', cx + (U.right ? -1 : 1) * (W / 2 - 0.5), U.z1 - 0.7, 0, 0.35, 0.35, 1.6),
      it('ub6', 'rug', cx, U.z0 + 2.4, 0, 2.4, 1.6, 0.02),
    ]
    const out = new Map<string, -1 | 0 | 1>()
    for (const w of walls) {
      const L = wallLen(w)
      const nx = -(w.b.y - w.a.y) / L,
        ny = (w.b.x - w.a.x) / L
      out.set(w.id, nx * ((w.a.x + w.b.x) / 2 - cx) + ny * ((w.a.y + w.b.y) / 2 - cz) > 0 ? 1 : -1)
    }
    return { walls, ops, room, poly, items, out, hh, cx, cz, W, D, xi }
  }, [U])
  const quality = useStore((s) => s.scene.quality)
  if (!U || !model) return null
  const slab = surfMat(FASCIA, 0.8, 'stucco')
  const soffit = cladMat('soffit', 0.5, 0)
  const deckMat = cladMat('deck', 0.7, 0)
  const metal = stdMat('#2c2e33', 0.38, 0.65)
  const led = stdMat('#fff0d2', 0.4, 0, undefined, '#ffbf73', 0.15 + glow * 3.6)
  const lamp = stdMat('#fff6e0', 0.5, 0, undefined, '#ffd9a0', 0.25 + glow * 4)
  const rim = surfMat('#dcd8d0', 0.72, 'concrete')
  const soil = stdMat('#3a2f26', 1)
  const y0 = H + SLAB
  const roofY = H + ROOF_Y
  // jardinera sobre la azotea
  // (en el borde libre de la azotea, donde se ve desde el frente)
  const px0 = U.right ? b.x0 + 0.42 : Math.max(U.x1 + 0.6, b.x1 - 1.6)
  const px1 = U.right ? Math.min(U.x0 - 0.6, b.x0 + 1.6) : b.x1 - 0.42
  const pz0 = b.y0 + 0.5,
    pz1 = b.y1 - 0.9
  const planter = px1 - px0 > 0.8 && pz1 - pz0 > 1.2
  // terraza de madera con sala exterior en la azotea baja
  const tx0 = U.right ? (planter ? px1 + 0.25 : b.x0 + 0.4) : U.x1 + 0.25
  const tx1 = U.right ? U.x0 - 0.25 : planter ? px0 - 0.25 : b.x1 - 0.4
  const tz1 = b.y1 - 0.25,
    tz0 = Math.max(b.y0 + 0.6, tz1 - 4.2)
  const terrace = tx1 - tx0 > 2 && tz1 - tz0 > 2.4 && rooms.some((r) => pointInPoly({ x: (tx0 + tx1) / 2, y: (tz0 + tz1) / 2 }, r.poly))
  const center = { x: model.cx, y: model.cz }
  const area = model.W * model.D
  return (
    <group>
      {/* losa de entrepiso en volado */}
      <mesh
        geometry={BOX}
        material={slab}
        position={[model.cx, H + SLAB / 2 + 0.035, model.cz + BALCONY / 2]}
        scale={[model.W + 0.5, SLAB - 0.07, model.D + 0.5 + BALCONY]}
        castShadow
        receiveShadow
      />
      <mesh geometry={BOX} material={metal} position={[model.cx, H + 0.035, model.cz]} scale={[model.W + 0.1, 0.07, model.D]} />
      {/* plafón de madera bajo el volado y bajo el techo del balcón */}
      <mesh
        geometry={BOX}
        material={soffit}
        position={[model.cx, H + 0.058, (b.y1 + U.z1 + BALCONY) / 2 + 0.16]}
        scale={[model.W + 0.3, 0.03, U.z1 + BALCONY - b.y1 - 0.12]}
        receiveShadow
      />
      <mesh
        geometry={BOX}
        material={soffit}
        position={[model.cx, y0 + model.hh - 0.02, U.z1 + BALCONY / 2 + 0.05]}
        scale={[model.W + 0.05, 0.04, BALCONY - 0.1]}
        receiveShadow
      />
      <mesh geometry={BOX} material={led} position={[model.cx, y0 + model.hh - 0.045, U.z1 + 0.16]} scale={[model.W - 0.5, 0.014, 0.03]} />
      {/* marco: costados y losa de techo que envuelven el ventanal */}
      {[U.x0 - 0.12, U.x1 + 0.12].map((x) => (
        <mesh
          key={x}
          geometry={BOX}
          material={slab}
          position={[x, y0 + model.hh / 2, U.z1 + BALCONY / 2]}
          scale={[0.26, model.hh + 0.04, BALCONY + 0.5]}
          castShadow
          receiveShadow
        />
      ))}
      <mesh
        geometry={BOX}
        material={slab}
        position={[model.cx, y0 + model.hh + 0.195, U.z1 + BALCONY / 2 + 0.1]}
        scale={[model.W + 0.5, 0.39, BALCONY + 0.3]}
        castShadow
        receiveShadow
      />
      {/* balcón */}
      <mesh
        geometry={BOX}
        material={deckMat}
        position={[model.cx, y0 + 0.012, U.z1 + BALCONY / 2 + 0.12]}
        scale={[model.W, 0.03, BALCONY]}
        receiveShadow
      />
      <Railing x0={U.x0 + 0.02} x1={U.x1 - 0.02} z={U.z1 + BALCONY + 0.16} y={y0} />
      {/* muro de piedra que carga el volado en la esquina libre */}
      <mesh
        geometry={BOX}
        material={cladMat('stone', 0.86, 0)}
        position={[U.right ? U.x1 - 0.22 : U.x0 + 0.22, (H + 0.04) / 2, U.z1 - 0.1]}
        scale={[0.36, H + 0.04, 1.5]}
        castShadow
        receiveShadow
      />
      {[0.25, 0.75].map((f) => (
        <group key={f} position={[U.x0 + model.W * f, H + 0.036, U.z1 - 0.2]}>
          <mesh geometry={CYL} material={lamp} scale={[0.06, 0.012, 0.06]} />
          {glow > 0 && <pointLight position={[0, -0.3, 0]} color="#ffcf96" intensity={3 * glow} distance={5} decay={1.6} />}
        </group>
      ))}
      <group position={[0, y0, 0]}>
        <mesh geometry={flatGeometry(model.poly, 0.004, true, floorM.size)} material={floorM.mat} receiveShadow />
        <Shell
          walls={model.walls}
          openings={model.ops}
          mode="full"
          color={color}
          center={center}
          palette={palette}
          doorsOpen={false}
          outSide={model.out}
          glow={glow}
          clad={UPPER_CLAD}
        />
        <Furniture items={model.items} palette={palette} interactive={false} />
        <Ceilings rooms={[model.room]} H={model.hh} glow={glow} />
        <Roof plan={{ walls: model.walls }} rooms={[model.room]} H={model.hh} solar />
        {glow > 0 && (
          <pointLight
            position={[model.cx, model.hh - 0.45, model.cz]}
            color="#ffcf96"
            intensity={(8 + Math.min(area, 30) * 1.1) * glow}
            distance={Math.sqrt(area) * 2.6 + 3}
            decay={1.5}
            key={quality ? 's' : 'n'}
            castShadow={quality}
            shadow-mapSize={[512, 512]}
            shadow-bias={-0.0025}
            shadow-normalBias={0.02}
            shadow-radius={2.5}
          />
        )}
      </group>
      {terrace && (
        <group>
          <mesh
            geometry={BOX}
            material={deckMat}
            position={[(tx0 + tx1) / 2, roofY + 0.03, (tz0 + tz1) / 2]}
            scale={[tx1 - tx0, 0.05, tz1 - tz0]}
            receiveShadow
            castShadow
          />
          <Railing
            x0={b.x0 - 0.12}
            x1={b.x1 + 0.12}
            cut={U.right ? [U.x0 - 0.1, 1e9] : [-1e9, U.x1 + 0.1]}
            z={b.y1 + 0.2}
            y={roofY + 0.09}
          />
          <group position={[0, roofY + 0.055, 0]}>
            <Lounge x0={tx0} x1={tx1} z0={tz0} z1={tz1} palette={palette} />
          </group>
        </group>
      )}
      {planter && (
        <group>
          <mesh
            geometry={BOX}
            material={rim}
            position={[(px0 + px1) / 2, roofY + 0.2, (pz0 + pz1) / 2]}
            scale={[px1 - px0, 0.4, pz1 - pz0]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={BOX}
            material={soil}
            position={[(px0 + px1) / 2, roofY + 0.402, (pz0 + pz1) / 2]}
            scale={[px1 - px0 - 0.16, 0.01, pz1 - pz0 - 0.16]}
          />
          {Array.from({ length: Math.max(3, Math.round((pz1 - pz0) * 1.6)) }, (_, i) => {
            const f = (i + 0.5) / Math.max(3, Math.round((pz1 - pz0) * 1.6))
            return (
              <Shrub
                key={i}
                x={(px0 + px1) / 2 + ((i % 2) - 0.5) * 0.3}
                y={roofY + 0.36}
                z={pz0 + (pz1 - pz0) * f}
                s={0.34 + (i % 3) * 0.07}
                variant={i % 3}
                rot={i * 1.7}
              />
            )
          })}
          <Tree x={(px0 + px1) / 2} y={roofY + 0.36} z={pz0 + (pz1 - pz0) * 0.3} s={0.5} variant={1} />
          {pz1 - pz0 > 3.5 && <Tree x={(px0 + px1) / 2} y={roofY + 0.36} z={pz0 + (pz1 - pz0) * 0.78} s={0.42} variant={2} rot={2} />}
        </group>
      )}
    </group>
  )
}

let halo: THREE.CanvasTexture | null = null
function haloTexture(): THREE.CanvasTexture {
  if (halo) return halo
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128)
  g.addColorStop(0, 'rgba(120,116,112,0.34)')
  g.addColorStop(0.45, 'rgba(96,94,96,0.16)')
  g.addColorStop(1, 'rgba(80,80,84,0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 256)
  halo = new THREE.CanvasTexture(c)
  halo.colorSpace = THREE.SRGBColorSpace
  return halo
}

let contact: THREE.CanvasTexture | null = null
/** sombra de contacto difusa bajo la maqueta (el rectángulo central ocupa la mitad de la textura) */
function contactTexture(): THREE.CanvasTexture {
  if (contact) return contact
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')!
  ctx.shadowColor = 'rgba(0,0,0,1)'
  ctx.shadowBlur = 30
  ctx.shadowOffsetX = 600
  ctx.fillStyle = '#000'
  ctx.fillRect(-600 + 64, 64, 128, 128)
  ctx.shadowBlur = 12
  ctx.globalAlpha = 0.6
  ctx.fillRect(-600 + 66, 66, 124, 124)
  contact = new THREE.CanvasTexture(c)
  return contact
}

function Ground({ plan, view, theme, glow }: { plan: Plan; view: Exclude<ViewMode, 'split'>; theme: string; glow: number }) {
  const b = useMemo(() => planBounds(plan), [plan.walls])
  const scene = useStore((s) => s.scene)
  const paver = useMemo(() => texMat('paver', 0.62), [])
  const sky = view === 'walk' || scene.backdrop === 'sky'
  const shadowY = view === '3d' ? -0.182 : (scene.garden ? Y_GROUND : Y_TIER) - 0.003
  const m = 0.7
  const foot = useMemo(() => {
    if (view === '3d') return { cx: b.cx, cz: b.cy, w: b.w + m * 2, d: b.h + m * 2 }
    const f = siteFrame(plan, scene.garden)
    return { cx: f.cx, cz: f.cz, w: f.w, d: f.d }
  }, [view, b, plan.walls, plan.openings, scene.garden])
  return (
    <group>
      {view === '3d' ? (
        <>
          <mesh
            geometry={BOX}
            material={stdMat(theme === 'dark' ? '#8f8b84' : '#d9d5cd', 0.8)}
            position={[b.cx, -0.092, b.cy]}
            scale={[b.w + m * 2, 0.176, b.h + m * 2]}
            receiveShadow
            castShadow
          />
          <mesh geometry={rectGeometry(b.x0 - m, b.y0 - m, b.x1 + m, b.y1 + m, -0.003, paver.size)} material={paver.mat} receiveShadow />
        </>
      ) : (
        <Landscape plan={plan} garden={scene.garden} pool={scene.pool} glow={glow} sky={sky} lights={view === 'exterior'} />
      )}
      {/* en el estudio la maqueta se asienta con una sombra de contacto difusa, no con sombras duras sobre el fondo */}
      {!sky && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[foot.cx + 0.5, shadowY, foot.cz - 0.5]} renderOrder={-4}>
          <planeGeometry args={[foot.w * 2, foot.d * 2]} />
          <meshBasicMaterial
            map={contactTexture()}
            transparent
            opacity={theme === 'dark' ? 0.8 : 0.3}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      )}
      {/* halo tenue en el piso del estudio: asienta la maqueta sobre el fondo oscuro */}
      {!sky && theme === 'dark' && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[b.cx, shadowY - 0.004, b.cy + (view === '3d' ? 0 : 2.4)]} renderOrder={-5}>
          <circleGeometry args={[Math.max(b.w, b.h) * (view === '3d' ? 1.5 : 2.6), 64]} />
          <meshBasicMaterial map={haloTexture()} transparent depthWrite={false} toneMapped={false} />
        </mesh>
      )}
    </group>
  )
}

// ---------- etiquetas HTML ancladas a puntos 3D ----------
// Viven fuera del <Canvas> (DOM normal) y un componente dentro del canvas las proyecta cada cuadro.

let overlayRoot: HTMLDivElement | null = null

/** `w`/`h`: tamaño de la etiqueta completa, aunque ahora esté encogida; `at`: corrimiento que se ve, camino a `nudge` */
type Pin = { w: number; h: number; nudge: number; at: number; tiny: boolean; shown: boolean }
type Placed = { el: HTMLElement; pin: Pin; x: number; y: number; w: number; h: number; area: number }
const pinState = new WeakMap<HTMLElement, Pin>()
/** corrimientos que prueba una etiqueta para no encimarse, en alturas propias */
const NUDGE = [0, -1.15, 1.15, -2.3, 2.3]

function Projector() {
  const v = useMemo(() => new THREE.Vector3(), [])
  const seen = useRef({ at: new THREE.Vector3(), quiet: 0 })
  useFrame(({ camera, size }, dt) => {
    const root = overlayRoot
    if (!root) return
    const cam = seen.current
    cam.quiet = cam.at.distanceToSquared(camera.position) > 1e-5 ? 0 : cam.quiet + dt
    cam.at.copy(camera.position)
    if (cam.quiet < 0.25) wake(300)
    const pins: Placed[] = []
    for (let i = 0; i < root.children.length; i++) {
      const el = root.children[i] as HTMLElement
      v.set(+el.dataset.x!, +el.dataset.y!, +el.dataset.z!).project(camera)
      const vis = v.z > -1 && v.z < 1
      el.style.display = vis ? '' : 'none'
      if (!vis) {
        const old = pinState.get(el)
        if (old) old.shown = false
        continue
      }
      const x = ((v.x + 1) / 2) * size.width,
        y = ((1 - v.y) / 2) * size.height
      const area = +(el.dataset.area ?? 0)
      if (area) {
        let pin = pinState.get(el)
        if (!pin) pinState.set(el, (pin = { w: 0, h: 0, nudge: 0, at: 0, tiny: false, shown: false }))
        // solo se mide desplegada: medir el punto hacía creer que ya cabía, y cambiaba de forma en cada cuadro
        if (!pin.tiny) {
          pin.w = el.offsetWidth + 6
          pin.h = el.offsetHeight + 4
        }
        pins.push({ el, pin, x, y, w: pin.w, h: pin.h, area })
      } else el.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
    }
    // los cuartos grandes eligen lugar primero; si uno chico ya no cabe, queda como un punto con su nombre al pasar
    pins.sort((a, b) => b.area - a.area)
    const done: Placed[] = []
    for (const p of pins) {
      const { pin } = p
      const free = (dy: number, air = 0) =>
        done.every((q) => Math.abs(p.x - q.x) > (p.w + q.w) / 2 + air || Math.abs(p.y + dy - q.y) > (p.h + q.h) / 2 + air)
      // se queda donde está mientras quepa; para mudarse exige aire de sobra, y ya encogida
      // no se despliega hasta que la cámara se detiene
      const n =
        !pin.tiny && free(pin.nudge * p.h)
          ? pin.nudge
          : pin.tiny && cam.quiet < 0.2
            ? undefined
            : NUDGE.find((k) => free(k * p.h, pin.shown ? 10 : 0))
      const tiny = n === undefined
      if (tiny !== pin.tiny) p.el.classList.toggle('tiny', tiny)
      pin.tiny = tiny
      pin.nudge = n ?? 0
      // se desliza a su lugar nuevo en vez de brincar
      if (!pin.shown) pin.at = pin.nudge
      else if (Math.abs(pin.at - pin.nudge) > 0.01) {
        pin.at += (pin.nudge - pin.at) * (1 - Math.exp(-Math.min(dt, 0.05) * 9))
        wake(120)
      } else pin.at = pin.nudge
      pin.shown = true
      if (!tiny) done.push({ ...p, y: p.y + pin.nudge * p.h })
      p.el.style.transform = `translate(-50%, -50%) translate(${p.x.toFixed(1)}px, ${(p.y + pin.at * p.h).toFixed(1)}px)`
    }
  })
  return null
}

function Overlay({ compact }: { compact: boolean }) {
  const view = useView()
  const rooms = useStore((s) => s.rooms)
  const labels = useStore((s) => s.scene.labels)
  const selection = useStore((s) => s.selection)
  const plan = useStore((s) => s.project!.plan)
  const it = view === '3d' && selection?.type === 'item' ? plan.items.find((i) => i.id === selection.id) : undefined
  const y = 1.3
  return (
    <div
      className="scene-overlay"
      ref={(el) => {
        overlayRoot = el
      }}
    >
      {labels &&
        !compact &&
        view === '3d' &&
        rooms
          .filter((r) => r.type !== 'hall')
          .map((r) => (
            <div key={r.id} className="pin" data-x={r.cx} data-y={y} data-z={r.cy} data-area={r.area} style={{ display: 'none' }}>
              <div className="room-pill" title={`${r.name} · ${fmtArea(r.area)}`}>
                <b>{r.name}</b>
                <span>{fmtArea(r.area)}</span>
              </div>
            </div>
          ))}
      {it && (
        <div
          key="bar"
          className="pin act"
          data-x={it.x}
          data-y={Math.max(it.h, groupOf(it.kind) === 'tv' ? it.h + 0.95 : it.h) + 0.5}
          data-z={it.y}
          style={{ display: 'none' }}
        >
          <div className="item-bar">
            <span>{it.name}</span>
            <button title="Girar -45°" onClick={() => useStore.getState().rotateSelected(-45)}>
              <RotateCcw size={14} />
            </button>
            <button title="Girar 45°" onClick={() => useStore.getState().rotateSelected(45)}>
              <RotateCw size={14} />
            </button>
            <button title="Duplicar" onClick={() => useStore.getState().duplicateSelected()}>
              <Copy size={14} />
            </button>
            <button title="Eliminar" onClick={() => useStore.getState().removeSelected()}>
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------- cámaras ----------

function OrbitRig({ controls, compact }: { controls: React.RefObject<any>; compact: boolean }) {
  const { camera, size, gl } = useThree()
  const camCmd = useStore((s) => s.camCmd)
  const clean = useStore((s) => s.clean)
  const backdrop = useStore((s) => s.scene.backdrop)
  const view = useView()
  const goal = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; t: number; from: THREE.Vector3; look: THREE.Vector3 } | null>(null)
  const sizeRef = useRef(size)
  sizeRef.current = size
  const lastCmd = useRef(-1)
  const go = (pos: THREE.Vector3, target: THREE.Vector3) => {
    goal.current = { pos, target, t: 0, from: camera.position.clone(), look: controls.current?.target.clone() ?? target.clone() }
    wake()
  }
  const frame = (zoomOnly: boolean) => {
    const size = sizeRef.current
    const cam = camera as THREE.PerspectiveCamera
    const st = useStore.getState()
    const plan = st.project!.plan
    const cur = controls.current
    const area = freeArea(gl.domElement, compact)
    if (zoomOnly) {
      const tgt = cur ? cur.target.clone() : new THREE.Vector3()
      const v = camera.position
        .clone()
        .sub(tgt)
        .multiplyScalar(camCmd.preset === 'zin' ? 0.78 : 1.28)
      return go(tgt.clone().add(v), tgt)
    }
    const presets: Record<string, [number, number, number]> = {
      // con cielo la cámara baja: se ven la calle y el horizonte, como en una foto
      iso: view === 'exterior' ? (st.scene.backdrop === 'sky' ? [0.62, 0.25, 1] : [0.66, 0.4, 1]) : [0.56, 0.86, 0.84],
      top: [0.001, 1, 0.02],
      front: [0, 0.17, 1],
      side: [1, 0.17, 0],
      back: [0, 0.25, -1],
    }
    // lo que debe verse: las esquinas de la casa y, afuera, su plataforma
    const b = planBounds(plan)
    const H = plan.walls.reduce((m, w) => Math.max(m, w.h), 0) || 2.6
    const pts: THREE.Vector3[] = []
    const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) => {
      for (const x of [x0, x1]) for (const z of [z0, z1]) for (const y of [y0, y1]) pts.push(new THREE.Vector3(x, y, z))
    }
    if (view === 'exterior') {
      box(b.x0, b.x1, b.y0, b.y1, 0, levelsOf(st.project!) === 2 ? H * 2 + 0.8 : H + 0.5)
      const f = siteFrame(plan, st.scene.garden)
      // las puntas de la plataforma pueden pasar un poco por debajo de los paneles: la que manda es la casa
      box(f.cx - f.w * 0.43, f.cx + f.w * 0.43, f.cz - f.d * 0.4, f.cz + f.d * 0.45, Y_GROUND, Y_GROUND)
    } else box(b.x0 - 0.7, b.x1 + 0.7, b.y0 - 0.7, b.y1 + 0.7, -0.18, H)
    cam.fov = 36
    const { pos, target } = fitPoints(pts, new THREE.Vector3(...(presets[camCmd.preset] ?? presets.iso)), cam.fov, size.height, area)
    framed.pts = pts
    framed.area = area
    offsetTo(cam, size.width, size.height, area)
    go(pos, target)
  }
  useEffect(() => {
    const zoom = (camCmd.preset === 'zin' || camCmd.preset === 'zout') && lastCmd.current !== camCmd.n
    lastCmd.current = camCmd.n
    frame(zoom)
  }, [camCmd.n, view, compact, clean, backdrop])
  useEffect(
    () => () => {
      const cam = camera as THREE.PerspectiveCamera
      cam.near = 0.1
      cam.clearViewOffset()
    },
    [camera],
  )
  // al cambiar el tamaño del lienzo (p. ej. al entrar o salir de la vista dividida) se vuelve a encuadrar
  const w0 = useRef({ w: size.width, h: size.height })
  useEffect(() => {
    const d = Math.abs(size.width - w0.current.w) + Math.abs(size.height - w0.current.h)
    w0.current = { w: size.width, h: size.height }
    if (d > 80) frame(false)
    else if (d > 0) {
      const a = freeArea(gl.domElement, compact)
      framed.area = a
      offsetTo(camera as THREE.PerspectiveCamera, size.width, size.height, a)
    }
  }, [size.width, size.height])
  useFrame((_, dt) => {
    const g = goal.current
    const cur = controls.current
    // plano cercano según la distancia: fijo en 10 cm, a 20 m ya no había precisión para saber qué superficie
    // va delante, y pisos, tapas de muro y tapetes parpadeaban al girar
    const cam = camera as THREE.PerspectiveCamera
    const d = cur ? cam.position.distanceTo(cur.target) : 10
    const near = Math.max(0.1, Math.min(d * 0.12, 6))
    if (Math.abs(near - cam.near) > cam.near * 0.08) {
      cam.near = near
      cam.updateProjectionMatrix()
    }
    if (!g || !cur) return
    g.t = Math.min(1, g.t + Math.min(dt, 0.2) * 1.6)
    const k = 1 - Math.pow(1 - g.t, 3)
    camera.position.lerpVectors(g.from, g.pos, k)
    cur.target.lerpVectors(g.look, g.target, k)
    cur.update()
    wake(100)
    if (g.t >= 1) goal.current = null
  })
  return (
    <OrbitControls
      ref={controls}
      makeDefault
      onChange={() => wake(200)}
      onStart={() => {
        goal.current = null
      }}
      enableDamping
      dampingFactor={0.12}
      maxPolarAngle={Math.PI / 2 - 0.04}
      minDistance={1.5}
      maxDistance={190}
      mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
    />
  )
}

function solidSegments(plan: Plan): Seg[] {
  const out: Seg[] = []
  for (const w of plan.walls) {
    const L = wallLen(w)
    if (L < 0.02) continue
    const ux = (w.b.x - w.a.x) / L,
      uy = (w.b.y - w.a.y) / L
    const gaps = plan.openings
      .filter((o) => o.wall === w.id && o.kind !== 'window')
      .map((o) => [o.pos - o.w / 2 + 0.04, o.pos + o.w / 2 - 0.04] as [number, number])
      .sort((a, b) => a[0] - b[0])
    let cur = 0
    const push = (s0: number, s1: number) => {
      if (s1 - s0 > 0.01) out.push({ ax: w.a.x + ux * s0, ay: w.a.y + uy * s0, bx: w.a.x + ux * s1, by: w.a.y + uy * s1, r: w.t / 2 })
    }
    for (const [g0, g1] of gaps) {
      push(cur, g0)
      cur = Math.max(cur, g1)
    }
    push(cur, L)
  }
  return out
}

/** segundos que dura cada cuarto en el recorrido por cortes */
const CUT_TIME = 5

function WalkRig({ plan, rooms }: { plan: Plan; rooms: Room[] }) {
  const { camera, gl } = useThree()
  const tourCmd = useStore((s) => s.tourCmd)
  const tp = useStore((s) => s.tp)
  const segs = useMemo(() => solidSegments(plan), [plan.walls, plan.openings])
  const st = useRef({ x: 0, y: 0, yaw: 0, pitch: -0.05, keys: new Set<string>(), last: 0, fwd: 0, side: 0, turn: 0, vp: 0 })
  const tourRef = useRef<null | { t: Tour; cuts: { i: number; left: number; poses: { x: number; y: number; yaw: number }[] } | null }>(null)

  const endTour = () => {
    tourRef.current = null
    gl.domElement.style.opacity = ''
    useStore.getState().setWalk({ touring: false })
  }

  const blocked = (x: number, y: number) => {
    for (const s of segs) {
      const dx = s.bx - s.ax,
        dy = s.by - s.ay
      const l2 = dx * dx + dy * dy
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / l2))
      const px = s.ax + dx * t,
        py = s.ay + dy * t
      if (Math.hypot(x - px, y - py) < s.r + 0.2) return true
    }
    return false
  }

  // posición inicial
  useEffect(() => {
    const s = st.current
    const data = tour(useStore.getState().project!.plan)
    if (data.stops.length) {
      s.x = data.stops[0].x
      s.y = data.stops[0].y
      if (data.points.length > 1) s.yaw = Math.atan2(data.points[1].y - s.y, data.points[1].x - s.x)
    } else {
      const b = planBounds(useStore.getState().project!.plan)
      s.x = b.cx
      s.y = b.cy
    }
    const cam = camera as THREE.PerspectiveCamera
    // más abierto deforma las orillas al girar, y eso es buena parte del mareo
    cam.fov = 60
    cam.near = 0.05
    cam.updateProjectionMatrix()
    return () => {
      cam.fov = 36
      cam.near = 0.1
      cam.updateProjectionMatrix()
      gl.domElement.style.opacity = ''
      useStore.getState().setWalk({ touring: false })
    }
  }, [])

  useEffect(() => {
    if (tp.n === 0) return
    st.current.x = tp.x
    st.current.y = tp.y
    endTour()
  }, [tp.n])

  // recorrido automático
  useEffect(() => {
    if (tourCmd === 0) return
    if (tourRef.current) return endTour()
    const data = tour(useStore.getState().project!.plan)
    if (data.points.length < 2) {
      useStore.getState().notify('No hay cuartos conectados por puertas para recorrer.')
      return
    }
    const s = st.current
    const t = new Tour(data, segs, { x: s.x, y: s.y, yaw: s.yaw })
    // de cuarto en cuarto con un fundido: lo elige la persona, o el sistema si pide menos movimiento
    const mode = useStore.getState().tourMode
    tourRef.current = { t, cuts: mode === 'cuts' ? { i: -1, left: 0, poses: t.cuts() } : null }
    log('recorrido', { modo: mode, paradas: data.stops.length })
    useStore.getState().setWalk({ touring: true })
  }, [tourCmd])

  useEffect(() => {
    const el = gl.domElement
    const s = st.current
    let dragging = false
    let lx = 0,
      ly = 0
    const stopTour = () => {
      if (tourRef.current) endTour()
    }
    const kd = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      const k = e.key.toLowerCase()
      if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) {
        s.keys.add(k)
        wake()
        if (k !== 'shift') stopTour()
        if (k.startsWith('arrow')) e.preventDefault()
      }
    }
    const ku = (e: KeyboardEvent) => s.keys.delete(e.key.toLowerCase())
    const pd = (e: PointerEvent) => {
      dragging = true
      lx = e.clientX
      ly = e.clientY
      el.setPointerCapture(e.pointerId)
    }
    const pm = (e: PointerEvent) => {
      if (!dragging) return
      const dx = e.clientX - lx,
        dy = e.clientY - ly
      if (Math.abs(dx) + Math.abs(dy) > 2) stopTour()
      wake()
      s.yaw += dx * 0.0035
      s.pitch = Math.max(-1.1, Math.min(1.1, s.pitch - dy * 0.0028))
      lx = e.clientX
      ly = e.clientY
    }
    const pu = () => (dragging = false)
    const blur = () => s.keys.clear()
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)
    window.addEventListener('blur', blur)
    el.addEventListener('pointerdown', pd)
    el.addEventListener('pointermove', pm)
    el.addEventListener('pointerup', pu)
    return () => {
      window.removeEventListener('keydown', kd)
      window.removeEventListener('keyup', ku)
      window.removeEventListener('blur', blur)
      el.removeEventListener('pointerdown', pd)
      el.removeEventListener('pointermove', pm)
      el.removeEventListener('pointerup', pu)
    }
  }, [gl])

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05)
    const s = st.current
    const T = tourRef.current
    const el = state.gl.domElement
    if (T?.cuts) {
      const c = T.cuts
      // aquí la cámara no camina: se cuenta el tiempo real, para que en un equipo lento no se alargue
      c.left -= Math.min(dtRaw, 0.3)
      // medio segundo de fundido a cada lado del cambio
      el.style.opacity = String(Math.max(0, Math.min(1, c.i < 0 ? 0 : Math.min((c.left - 0) / 0.5, (CUT_TIME - c.left) / 0.5))))
      if (c.left <= 0) {
        c.i++
        c.left = CUT_TIME
        const p = c.poses[c.i]
        if (p) Object.assign(s, { x: p.x, y: p.y, yaw: p.yaw, pitch: -0.05 })
        else endTour()
      }
      wake(100)
    } else if (T) {
      const p = T.t.step(dt)
      s.x = p.x
      s.y = p.y
      s.yaw = p.yaw
      ;[s.pitch, s.vp] = damp(s.pitch, -0.05, s.vp, 1.2, 0.4, dt)
      if (T.t.done) endTour()
      wake(100)
    } else {
      const k = s.keys
      // arranca y frena en un cuarto de segundo, no de golpe
      const ease = 1 - Math.exp(-dt * 8)
      s.turn += ((k.has('e') || k.has('arrowright') ? 1 : 0) - (k.has('q') || k.has('arrowleft') ? 1 : 0) - s.turn) * ease
      s.fwd += ((k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0) - s.fwd) * ease
      s.side += ((k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0) - s.side) * ease
      if (Math.abs(s.turn) > 0.004) s.yaw += s.turn * dt * 1.3
      if (Math.hypot(s.fwd, s.side) > 0.004) {
        const sp = (k.has('shift') ? 2.8 : 1.5) * dt
        const cx = Math.cos(s.yaw),
          cy = Math.sin(s.yaw)
        const mx = (cx * s.fwd - cy * s.side) * sp
        const my = (cy * s.fwd + cx * s.side) * sp
        if (!blocked(s.x + mx, s.y + my)) {
          s.x += mx
          s.y += my
        } else if (!blocked(s.x + mx, s.y)) s.x += mx
        else if (!blocked(s.x, s.y + my)) s.y += my
      }
      if (k.size || Math.abs(s.turn) + Math.abs(s.fwd) + Math.abs(s.side) > 0.004) wake(100)
    }
    if ((camera as THREE.PerspectiveCamera).view?.enabled) (camera as THREE.PerspectiveCamera).clearViewOffset()
    camera.position.set(s.x, 1.58, s.y)
    const cp = Math.cos(s.pitch)
    camera.lookAt(s.x + Math.cos(s.yaw) * cp, 1.58 + Math.sin(s.pitch), s.y + Math.sin(s.yaw) * cp)
    if (state.clock.elapsedTime - s.last > 0.1) {
      s.last = state.clock.elapsedTime
      const room = rooms.find((r) => pointInPoly({ x: s.x, y: s.y }, r.poly))
      const w = useStore.getState().walk
      if (Math.abs(w.x - s.x) > 0.02 || Math.abs(w.y - s.y) > 0.02 || Math.abs(w.yaw - s.yaw) > 0.02) {
        useStore.getState().setWalk({ x: s.x, y: s.y, yaw: s.yaw, room: room?.name ?? 'Exterior' })
      }
    }
  })
  return null
}

// ---------- escena ----------

function SceneContent({ compact }: { compact: boolean }) {
  const project = useStore((s) => s.project)!
  const plan = project.plan
  const rooms = useStore((s) => s.rooms)
  const view = useView()
  const scene = useStore((s) => s.scene)
  const theme = useStore((s) => s.theme)
  const selection = useStore((s) => s.selection)
  const report = useStore((s) => s.report)
  const highlight = useStore((s) => s.highlight)
  const controls = useRef<any>(null)
  const composer = useRef<Composer>(null)
  const palette = styleOf(project.style).palette
  const H = useMemo(() => plan.walls.reduce((m, w) => Math.max(m, w.h), 0) || 2.6, [plan.walls])
  const center = useMemo(() => {
    const b = planBounds(plan)
    return { x: b.cx, y: b.cy }
  }, [plan.walls])
  const outSide = useMemo(() => {
    const m = new Map<string, -1 | 0 | 1>()
    for (const w of plan.walls) {
      const L = wallLen(w)
      if (L < 0.02) continue
      const mx = (w.a.x + w.b.x) / 2,
        my = (w.a.y + w.b.y) / 2
      const nx = -(w.b.y - w.a.y) / L,
        ny = (w.b.x - w.a.x) / L
      const d = w.t / 2 + 0.25
      const inA = rooms.some((r) => pointInPoly({ x: mx + nx * d, y: my + ny * d }, r.poly))
      const inB = rooms.some((r) => pointInPoly({ x: mx - nx * d, y: my - ny * d }, r.poly))
      m.set(w.id, inA === inB ? 0 : inA ? -1 : 1)
    }
    return m
  }, [plan.walls, rooms])
  // piedra en los costados y madera en el paño de la entrada; el resto conserva el color elegido
  const clad = useMemo(() => {
    const out: Record<string, 'stone' | 'board'> = {}
    const doors = new Set(plan.openings.filter((o) => o.kind === 'door').map((o) => o.wall))
    for (const w of plan.walls) {
      const s = outSide.get(w.id)
      if (!s) continue
      const L = wallLen(w)
      const nx = (-(w.b.y - w.a.y) / L) * s,
        ny = ((w.b.x - w.a.x) / L) * s
      if (Math.abs(nx) > 0.8) out[w.id] = 'stone'
      else if (ny > 0.8 && doors.has(w.id) && L < 6) out[w.id] = 'board'
    }
    return out
  }, [plan.walls, plan.openings, outSide])
  const bad = useMemo(() => new Set(report.issues.filter((i) => i.sev === 'bad').flatMap((i) => i.items)), [report])
  const wallMode = view === '3d' ? scene.walls : 'full'
  const glow = lampLevel(scene, view)
  const twoLevels = view === 'exterior' && levelsOf(project) === 2 && !!upperFootprint(plan, rooms)
  const sky = view === 'walk' || (view === 'exterior' && scene.backdrop === 'sky')
  useEffect(() => setReal(scene.real !== false), [scene.real])
  // adentro la cámara abre más, como un ojo que ya se acostumbró
  const gl = useThree((s) => s.gl)
  const inside = useBaked()
  // antes de que se dibuje nada de la vista nueva: de esto depende qué programa usa cada material
  baked.on = inside
  const bloom = useRef<any>(null)
  const sunDir = useMemo(() => {
    const el = rad(TIME[scene.time].el),
      az = rad(scene.rotation)
    return [Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)]
  }, [scene.time, scene.rotation])
  useEffect(() => {
    if (inside) return
    gl.toneMappingExposure = view === 'walk' ? (scene.time === 'day' ? 1.55 : 1.25) : 1.05
    wake()
  }, [gl, view, scene.time, inside])
  return (
    <>
      <Env />
      <Perf composer={composer} />
      <ShadowCache />
      <Warm sky={HDRI[scene.time].id} />
      <DevProbe />
      {scene.quality && <SoftShadows size={11} samples={14} focus={0.7} />}
      {(view === 'walk' || (view === 'exterior' && scene.backdrop === 'sky')) && <Sky cx={center.x} cz={center.y} />}
      <Lights plan={plan} rooms={rooms} H={H} />
      {inside && <BakedLight plan={plan} rooms={rooms} H={H} outSide={outSide} sunDir={sunDir} bloom={bloom} />}
      <Ground plan={plan} view={view} theme={theme} glow={glow} />
      <Floors rooms={rooms} floor={project.floor} />
      {view === 'walk' && <WetWalls plan={plan} rooms={rooms} />}
      {inside && scene.furniture && <Mirrors items={plan.items} rooms={rooms} />}
      <Shell
        walls={plan.walls}
        openings={plan.openings}
        mode={wallMode}
        color={project.wallColor}
        center={center}
        palette={palette}
        doorsOpen={view !== 'exterior'}
        outSide={view === '3d' ? NO_OUT : outSide}
        glow={glow}
        clad={view === '3d' ? undefined : clad}
        canopy={view === 'exterior'}
      />
      {scene.furniture && <Furniture items={plan.items} palette={palette} interactive={view === '3d'} />}
      {scene.furniture &&
        plan.items.map((it) => {
          const selected = selection?.type === 'item' && selection.id === it.id
          const flag = view !== 'walk' && bad.has(it.id) ? 'bad' : ''
          const hl = highlight.includes(it.id)
          return it.kind === 'plant' || selected || flag || hl ? (
            <FurnMark key={it.id} it={it} selected={selected} flag={flag} hl={hl} interactive={view === '3d'} />
          ) : null
        })}
      {scene.furniture && scene.decor !== false && view !== '3d' && <WallArt plan={plan} palette={palette} H={H} />}
      {view === 'walk' && <Fittings plan={plan} palette={palette} kitchen={scene.furniture} />}
      {scene.furniture && view === 'walk' && !inside && <WarmLamps items={plan.items} glow={glow} />}
      {view !== '3d' && <Ceilings rooms={rooms} H={H} glow={glow} sunEl={view === 'walk' ? TIME[scene.time].el : undefined} />}
      {view !== '3d' && <Roof plan={plan} rooms={rooms} H={H} terrace={twoLevels} solar={view === 'exterior' && !twoLevels} />}
      {twoLevels && <Upper plan={plan} rooms={rooms} H={H} color={project.wallColor} floor={project.floor} palette={palette} glow={glow} />}
      <Projector />
      {view === 'walk' ? (
        <WalkRig plan={plan} rooms={rooms} />
      ) : (
        <>
          <OrbitRig controls={controls} compact={compact} />
          <DragController controls={controls} />
        </>
      )}
      {scene.quality && (
        <EffectComposer ref={composer} multisampling={4} enableNormalPass={false}>
          <N8AO
            aoRadius={inside ? 0.26 : 0.55}
            distanceFalloff={inside ? 0.5 : 0.8}
            intensity={inside ? 1.5 : view === 'walk' ? 2.4 : 3}
            quality="medium"
            halfRes
            color="#1d1712"
          />
          <Bloom
            ref={bloom}
            mipmapBlur
            intensity={TIME[scene.time].bloom * (view === 'exterior' ? 1 : 0.45)}
            luminanceThreshold={BLOOM_AT}
            luminanceSmoothing={0.3}
            radius={0.72}
          />
          <Vignette eskil={false} offset={0.2} darkness={sky ? 0.42 : 0} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
      {/* al final: necesita que el compositor ya exista */}
      <ViewGate composer={composer} id={`${view}|${sky}|${inside}|${glow > 0}|${theme}`} ready={inside ? lightReady : undefined} />
    </>
  )
}

export function Scene3D({ compact = false }: { compact?: boolean }) {
  const view = useView()
  const time = useStore((s) => s.scene.time)
  const quality = useStore((s) => s.scene.quality)
  const select = useStore.getState().select
  const { busy, shown } = useGate(`${view}|${time}`)
  const [seenView, seenTime] = shown.split('|')
  const onDrop = (e: React.DragEvent) => {
    const kind = e.dataTransfer.getData('text/habita-kind')
    if (!kind) return
    e.preventDefault()
    const q = floorAt?.(e.clientX, e.clientY)
    useStore.getState().addItem(kind, q ? { x: snapTo(q.x, 0.05), y: snapTo(q.y, 0.05) } : undefined)
  }
  return (
    <div
      className={`scene-wrap view-${seenView} time-${seenTime}${busy ? ' is-busy' : ''}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      <Canvas
        shadows
        key={quality ? 'calidad' : 'ligero'}
        frameloop="demand"
        // la resolución la lleva Perf: con un valor fijo aquí, cada actualización del editor la regresaba y borraba el lienzo
        dpr={currentDpr()}
        // con efectos, el suavizado lo hace el compositor; pedirlo también aquí se paga dos veces
        gl={{ antialias: !quality, alpha: true, preserveDrawingBuffer: true }}
        camera={{ fov: 36, near: 0.1, far: 600, position: [14, 14, 16] }}
        onPointerMissed={() => view === '3d' && select(null)}
        onCreated={({ gl }) => {
          gl.shadowMap.type = THREE.PCFShadowMap
          gl.toneMappingExposure = 1.05
          gl.domElement.addEventListener('webglcontextlost', () => log('error', { msg: 'se perdió el contexto WebGL' }))
        }}
      >
        <SceneContent compact={compact} />
      </Canvas>
      <Overlay compact={compact} />
      <GateChip view={view} />
    </div>
  )
}
