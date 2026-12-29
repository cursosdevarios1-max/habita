// Entorno de la maqueta exterior: plataforma en dos niveles, jardineras, árboles, luces y alberca.
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { foliageMaterial, shrubGeometry, treeModel } from '../lib/foliage'
import { planBounds, wallLen } from '../lib/geo'
import { farMat } from '../lib/gi'
import { phMat } from '../lib/ph'
import { BOX, cladMat, CYL, rectGeometry, stdMat, surfMat, texMat } from '../lib/kit3d'
import { cladTexture } from '../lib/textures'
import type { Plan } from '../types'

export type Rect = { x0: number; z0: number; x1: number; z1: number }
export type Site = {
  deck: Rect
  tier: Rect
  pool: Rect | null
  planters: Rect[]
  stepX: number
  /** x de la puerta de entrada, si da al frente */
  door: number | null
}

export const Y_TIER = -0.2
export const Y_GROUND = -0.4
const PLANTER_H = 0.42

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** reparte el terreno alrededor de la casa; todo se deduce de sus límites */
export function siteLayout(plan: Plan, withPool: boolean): Site {
  const b = planBounds(plan)
  const deck: Rect = { x0: b.x0 - 1.6, x1: b.x1 + 1.6, z0: b.y0 - 1.2, z1: b.y1 + 3.6 }
  const tier: Rect = { x0: b.x0 - 3.7, x1: b.x1 + 3.7, z0: b.y0 - 3.2, z1: b.y1 + 7.9 }
  const d = plan.openings.find((o) => {
    if (o.kind !== 'door') return false
    const w = plan.walls.find((x) => x.id === o.wall)
    return !!w && Math.abs(w.a.y - b.y1) < 0.05 && Math.abs(w.b.y - b.y1) < 0.05
  })
  let door: number | null = null
  if (d) {
    const w = plan.walls.find((x) => x.id === d.wall)!
    door = Math.min(w.a.x, w.b.x) + (w.a.x <= w.b.x ? d.pos : wallLen(w) - d.pos)
  }
  const stepX = Math.max(deck.x0 + 1.6, Math.min(deck.x1 - 1.6, door ?? b.cx))
  const left = stepX >= b.cx
  let pool: Rect | null = null
  if (withPool) {
    const len = Math.max(4, Math.min(7, b.w * 0.5))
    const z0 = deck.z1 + 1.0
    const p = left
      ? { x0: deck.x0 + 0.2, x1: Math.min(deck.x0 + 0.2 + len, stepX - 1.7), z0, z1: z0 + 2.8 }
      : { x0: Math.max(deck.x1 - 0.2 - len, stepX + 1.7), x1: deck.x1 - 0.2, z0, z1: z0 + 2.8 }
    if (p.x1 - p.x0 >= 3) pool = p
  }
  const planters: Rect[] = [
    { x0: tier.x0 + 0.35, x1: deck.x0 - 0.3, z0: tier.z0 + 0.5, z1: b.y1 + 1.6 },
    { x0: deck.x1 + 0.3, x1: tier.x1 - 0.35, z0: tier.z0 + 0.5, z1: b.y1 + 1.6 },
    { x0: deck.x0 + 0.4, x1: deck.x1 - 0.4, z0: tier.z0 + 0.5, z1: deck.z0 - 0.5 },
  ]
  const fz0 = deck.z1 + 1.2,
    fz1 = deck.z1 + 3.0
  if (!pool || left) planters.push({ x0: stepX + 1.7, x1: deck.x1, z0: fz0, z1: fz1 })
  if (!pool || !left) planters.push({ x0: deck.x0, x1: stepX - 1.7, z0: fz0, z1: fz1 })
  return { deck, tier, pool, planters: planters.filter((r) => r.x1 - r.x0 > 0.9 && r.z1 - r.z0 > 0.9), stepX, door }
}

/** caja entre dos alturas sobre un rectángulo */
function Slab({ r, y0, y1, mat, shadow = true }: { r: Rect; y0: number; y1: number; mat: THREE.Material; shadow?: boolean }) {
  return (
    <mesh
      geometry={BOX}
      material={mat}
      position={[(r.x0 + r.x1) / 2, (y0 + y1) / 2, (r.z0 + r.z1) / 2]}
      scale={[r.x1 - r.x0, y1 - y0, r.z1 - r.z0]}
      castShadow={shadow}
      receiveShadow
    />
  )
}

const UP = new THREE.Vector3(0, 1, 0)
const TRUNK = new THREE.CylinderGeometry(0.62, 1, 1, 10)

/** la vegetación no entra en el horneado de luz rebotada: cuesta dibujarla y casi no cambia la luz de adentro */
const NO_BAKE = { noBake: true }

export function Tree({
  x,
  y = 0,
  z,
  s = 1,
  variant = 0,
  rot = 0,
}: {
  x: number
  y?: number
  z: number
  s?: number
  variant?: number
  rot?: number
}) {
  const model = useMemo(() => treeModel(variant), [variant])
  const { mat, depth } = foliageMaterial()
  const bark = surfMat('#57432f', 0.95, 'wood', 0, 1.8)
  const quats = useMemo(
    () => model.trunk.map((t) => new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...t.dir).normalize())),
    [model],
  )
  return (
    <group position={[x, y, z]} scale={s} rotation={[0, rot, 0]} userData={NO_BAKE}>
      {model.trunk.map((t, i) => (
        <mesh key={i} geometry={TRUNK} material={bark} position={t.pos} quaternion={quats[i]} scale={[t.r0, t.len, t.r0]} castShadow />
      ))}
      <mesh geometry={model.canopy} material={mat} customDepthMaterial={depth} castShadow receiveShadow />
    </group>
  )
}

export function Shrub({
  x,
  y = 0,
  z,
  s = 0.6,
  variant = 0,
  rot = 0,
}: {
  x: number
  y?: number
  z: number
  s?: number
  variant?: number
  rot?: number
}) {
  const { mat, depth } = foliageMaterial()
  return (
    <mesh
      geometry={shrubGeometry(variant)}
      material={mat}
      customDepthMaterial={depth}
      position={[x, y, z]}
      scale={s}
      rotation={[0, rot, 0]}
      userData={NO_BAKE}
      castShadow
      receiveShadow
    />
  )
}

/** mapa de normales de ondas, enlosable, para el agua */
function waterNormals(): THREE.DataTexture {
  const S = 128
  const data = new Uint8Array(S * S * 4)
  const waves = [
    [1, 2, 0.3],
    [2, -1, 1.7],
    [3, 1, 4.1],
    [-2, 3, 2.2],
    [4, 2, 5.3],
    [1, -4, 0.9],
  ]
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let dx = 0,
        dy = 0
      for (const [kx, ky, ph] of waves) {
        const a = 2 * Math.PI * ((kx * x + ky * y) / S) + ph
        const c = Math.cos(a) / Math.hypot(kx, ky)
        dx += c * kx
        dy += c * ky
      }
      const n = new THREE.Vector3(-dx * 0.22, -dy * 0.22, 1).normalize()
      data.set([(n.x * 0.5 + 0.5) * 255, (n.y * 0.5 + 0.5) * 255, (n.z * 0.5 + 0.5) * 255, 255], (y * S + x) * 4)
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}

function Pool({ r, glow, lit }: { r: Rect; glow: number; lit: boolean }) {
  const mat = useMemo(() => {
    const n = waterNormals()
    n.repeat.set((r.x1 - r.x0) / 2.2, (r.z1 - r.z0) / 2.2)
    const m = new THREE.MeshStandardMaterial({
      color: '#0c3f4d',
      roughness: 0.09,
      metalness: 0.55,
      normalMap: n,
      normalScale: new THREE.Vector2(0.35, 0.35),
      envMapIntensity: 1.8,
      emissive: new THREE.Color('#1592ad'),
    })
    // el render final lo cambia por agua de verdad, con fondo
    m.userData.trace = 'water'
    return m
  }, [r.x0, r.x1, r.z0, r.z1])
  useEffect(
    () => () => {
      mat.normalMap?.dispose()
      mat.dispose()
    },
    [mat],
  )
  mat.emissiveIntensity = 0.05 + glow * 0.42
  // de día el agua se ve clara; de noche, oscura y espejada
  mat.color.set(glow > 0 ? '#0c3f4d' : '#2f9db6')
  mat.metalness = glow > 0 ? 0.55 : 0.15
  useFrame((_, dt) => {
    if (mat.normalMap) {
      mat.normalMap.offset.x += dt * 0.018
      mat.normalMap.offset.y += dt * 0.011
    }
  })
  const cx = (r.x0 + r.x1) / 2,
    cz = (r.z0 + r.z1) / 2
  const cope = surfMat('#e4e0d8', 0.5, 'concrete')
  const c = 0.22
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[cx, Y_TIER - 0.07, cz]} material={mat} receiveShadow>
        <planeGeometry args={[r.x1 - r.x0, r.z1 - r.z0]} />
      </mesh>
      {/* brocal */}
      <Slab r={{ x0: r.x0 - c, x1: r.x1 + c, z0: r.z0 - c, z1: r.z0 }} y0={Y_TIER - 0.02} y1={Y_TIER + 0.025} mat={cope} shadow={false} />
      <Slab r={{ x0: r.x0 - c, x1: r.x1 + c, z0: r.z1, z1: r.z1 + c }} y0={Y_TIER - 0.02} y1={Y_TIER + 0.025} mat={cope} shadow={false} />
      <Slab r={{ x0: r.x0 - c, x1: r.x0, z0: r.z0, z1: r.z1 }} y0={Y_TIER - 0.02} y1={Y_TIER + 0.025} mat={cope} shadow={false} />
      <Slab r={{ x0: r.x1, x1: r.x1 + c, z0: r.z0, z1: r.z1 }} y0={Y_TIER - 0.02} y1={Y_TIER + 0.025} mat={cope} shadow={false} />
      {glow > 0 && lit && <pointLight position={[cx, 0.5, cz]} color="#7fdcf2" intensity={3.2 * glow} distance={7} decay={1.7} />}
    </group>
  )
}

/** césped con manchones suaves y tono que se pierde hacia el horizonte; anillos finos cerca y sueltos lejos */
function lawnGeometry(R: number, size: number, cx: number, cz: number): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(0, 1, 96, 60)
  g.rotateX(-Math.PI / 2)
  const pos = g.attributes.position,
    uv = g.attributes.uv
  const col = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const x0 = pos.getX(i),
      z0 = pos.getZ(i),
      t = Math.hypot(x0, z0)
    const k = R * t * t
    const x = x0 * k,
      z = z0 * k
    pos.setXYZ(i, x, 0, z)
    const wx = x + cx,
      wz = z + cz
    uv.setXY(i, wx / size, wz / size)
    const a = 0.5 + 0.5 * Math.sin(wx * 0.23 + 1.3 * Math.sin(wz * 0.17)) * Math.cos(wz * 0.21 + 1.1 * Math.sin(wx * 0.13))
    const f = 0.8 + 0.3 * a
    col.set([f * 0.98, f, f * 0.94], i * 3)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g
}

const WIN = '#33404c'
const farCache = new Map<string, THREE.MeshStandardMaterial>()
/** material liso del vecindario */
function farStd(color: string, rough: number, metal = 0, emissive?: string, glow = 0): THREE.MeshStandardMaterial {
  const key = `${color}|${rough}|${metal}|${emissive ?? ''}|${glow}`
  let m = farCache.get(key)
  if (!m) {
    m = farMat(new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }))
    if (emissive) {
      m.emissive.set(emissive)
      m.emissiveIntensity = glow
    }
    farCache.set(key, m)
  }
  return m
}
let ground: {
  lawn: THREE.MeshStandardMaterial
  size: number
  paving: { mat: THREE.MeshStandardMaterial; size: number }
  asphalt: THREE.MeshStandardMaterial
} | null = null
/** césped, banqueta y asfalto: se crean una vez y se quedan, para no compilarlos en cada visita */
function groundMats() {
  if (ground) return ground
  const t = cladTexture('lawn')
  const lawn = new THREE.MeshStandardMaterial({
    color: '#c9d2a8',
    map: t.tex,
    normalMap: t.normal,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughness: 1,
    vertexColors: true,
  })
  // pasto fotografiado, leído a dos escalas giradas entre sí: la repetición deja de verse como cuadrícula
  phMat(lawn, { id: 'leafy_grass', tint: '#64793f', size: t.size, m: 2.6, bump: 0.7 })
  farMat(lawn, {
    key: 'cesped',
    patch: (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec2 gUv = vMapUv;
  vec3 gA = texture2D( map, gUv ).rgb, gB = texture2D( map, mat2( 0.8, 0.6, -0.6, 0.8 ) * gUv * 0.31 ).rgb;
  vec3 gM = textureLod( map, gUv, 12.0 ).rgb;
  float gP = textureLod( map, gUv * 0.021, 2.0 ).g / max( gM.g, 0.01 );
  // detalle de cerca, manchones a media distancia y zonas más secas
  vec3 gC = gA * mix( vec3( 1.0 ), gB / max( gM, vec3( 0.01 ) ), 0.55 ) * mix( 1.0, gP, 0.35 );
  diffuseColor.rgb *= mix( gC, gC * vec3( 1.22, 1.06, 0.72 ), smoothstep( 0.9, 1.25, gP ) * 0.6 );
#endif`,
      )
    },
  })
  // el render final arma su propio pasto: ahí las texturas muy repetidas salen en franjas
  lawn.userData.trace = 'lawn'
  const p = texMat('concrete', 0.85)
  const asphalt = farMat(cladMat('asphalt', 0.95).clone())
  ground = { lawn, size: t.size, paving: { mat: farMat(p.mat), size: p.size }, asphalt }
  return ground
}
let forest: THREE.MeshStandardMaterial | null = null
const forestMat = () => (forest ??= foliageMaterial(true).mat)
type Home = { x: number; z: number; w: number; d: number; h: number; rot: number; tone: string }

/** calle, banquetas, casas vecinas y arbolado: lo suficiente para que la casa esté en un lugar y no en un campo sin fin */
function Surroundings({ tier, y, glow }: { tier: Rect; y: number; glow: number }) {
  const cx = (tier.x0 + tier.x1) / 2,
    cz = (tier.z0 + tier.z1) / 2
  const G = groundMats()
  const lawn = useMemo(() => lawnGeometry(260, G.size, cx, cz), [cx, cz])
  useEffect(() => () => lawn.dispose(), [lawn])
  const X = 130
  const walk0 = tier.z1 + 2.2,
    walk1 = walk0 + 1.7,
    road0 = walk1 + 1.0,
    road1 = road0 + 7.2
  const { paving, asphalt } = G
  const curb = farStd('#a5a29a', 0.9)
  const paint = farStd('#b9b6ab', 0.85)
  const flat = (x0: number, x1: number, z0: number, z1: number, dy: number, size: number) => rectGeometry(x0, z0, x1, z1, y + dy, size)
  const geos = useMemo(
    () => ({
      walk: flat(cx - X, cx + X, walk0, walk1, 0.05, paving.size),
      road: flat(cx - X, cx + X, road0, road1, 0.012, 1),
      walk2: flat(cx - X, cx + X, road1 + 1, road1 + 2.7, 0.05, paving.size),
      path: flat(cx - 0.9, cx + 0.9, tier.z1 + 0.4, walk0, 0.04, paving.size),
      drive: flat(tier.x1 + 1, tier.x1 + 4.2, tier.z0 + 6, road0, 0.03, paving.size),
    }),
    [cx, y, tier.x0, tier.x1, tier.z0, tier.z1, paving.size],
  )
  useEffect(() => () => Object.values(geos).forEach((g) => g.dispose()), [geos])

  const { homes, trees } = useMemo(() => {
    const r = rng(Math.round((tier.x1 - tier.x0) * 131) + 3)
    const tones = ['#e6e2da', '#d9d3c7', '#cfcac2', '#e9e4dc', '#c9bfb0']
    const homes: Home[] = []
    const w0 = tier.x1 - tier.x0
    for (const side of [-1, 1]) {
      let x = cx + side * (w0 / 2 + 11)
      for (let i = 0; i < 3; i++) {
        const w = 9 + r() * 4
        homes.push({
          x: x + (side * w) / 2,
          z: cz - 1 + r() * 3,
          w,
          d: 9 + r() * 3,
          h: r() > 0.4 ? 5.8 : 3.3,
          rot: 0,
          tone: tones[(i + (side > 0 ? 2 : 0)) % tones.length],
        })
        x += side * (w + 8 + r() * 4)
      }
    }
    for (let i = -2; i <= 2; i++)
      homes.push({
        x: cx + i * 19 + r() * 4,
        z: road1 + 13 + r() * 3,
        w: 10 + r() * 4,
        d: 9,
        h: r() > 0.5 ? 5.8 : 3.3,
        rot: Math.PI,
        tone: tones[(i + 7) % tones.length],
      })
    for (let i = -2; i <= 2; i++)
      homes.push({
        x: cx + i * 20 + 8 + r() * 4,
        z: tier.z0 - 24 - r() * 4,
        w: 10 + r() * 4,
        d: 9,
        h: r() > 0.5 ? 5.8 : 3.3,
        rot: 0,
        tone: tones[(i + 4) % tones.length],
      })
    const trees: { x: number; z: number; s: number; v: number; rot: number }[] = []
    const add = (x: number, z: number, s: number) => trees.push({ x, z, s, v: trees.length % 3, rot: r() * 6.28 })
    // hilera al fondo del lote, arbolado de la calle y manchas entre las casas
    for (let i = 0; i < 9; i++) add(tier.x0 - 4 + ((w0 + 8) * i) / 8 + (r() - 0.5) * 1.5, tier.z0 - 5 - r() * 4, 1.25 + r() * 0.7)
    for (let i = -6; i <= 6; i++) if (Math.abs(i) > 1) add(cx + i * 10 + r() * 2, walk1 + 0.5, 1.0 + r() * 0.35)
    for (let i = -5; i <= 5; i++) add(cx + i * 11 + 4 + r() * 3, road1 + 0.5, 1.0 + r() * 0.35)
    for (const side of [-1, 1])
      for (let i = 0; i < 5; i++) add(cx + side * (w0 / 2 + 4.5 + r() * 3), tier.z0 - 2 + i * 4.6, 1.1 + r() * 0.6)
    for (let i = 0; i < 64; i++) {
      const a = r() * Math.PI * 2,
        d = 40 + r() * 62
      const x = cx + Math.cos(a) * d,
        z = cz + Math.sin(a) * d
      if (z > road0 - 2 && z < road1 + 2) continue
      add(x, z, 1.5 + r() * 1.1)
    }
    return { homes, trees }
  }, [tier.x0, tier.x1, tier.z0, tier.z1])

  return (
    <group userData={NO_BAKE}>
      <mesh position={[cx, y, cz]} geometry={lawn} material={G.lawn} receiveShadow />
      <mesh geometry={geos.walk} material={paving.mat} receiveShadow />
      <mesh geometry={geos.walk2} material={paving.mat} receiveShadow />
      <mesh geometry={geos.path} material={paving.mat} receiveShadow />
      <mesh geometry={geos.drive} material={paving.mat} receiveShadow />
      <mesh geometry={geos.road} material={asphalt} receiveShadow />
      {[road0 - 0.08, road1 + 0.08].map((z) => (
        <mesh key={z} geometry={BOX} material={curb} position={[cx, y + 0.05, z]} scale={[X * 2, 0.14, 0.16]} receiveShadow />
      ))}
      {Array.from({ length: 24 }, (_, i) => (
        <mesh
          key={i}
          geometry={BOX}
          material={paint}
          position={[cx - 69 + i * 6, y + 0.014, (road0 + road1) / 2]}
          scale={[2.4, 0.006, 0.12]}
        />
      ))}
      {homes.map((h, i) => (
        <Neighbour key={i} h={h} y={y} glow={glow} n={i} />
      ))}
      <Forest trees={trees} y={y} />
    </group>
  )
}

/** casa vecina: volumen sencillo con losa, ventanas y puerta; no compite con la principal */
function Neighbour({ h, y, glow, n }: { h: Home; y: number; glow: number; n: number }) {
  const wall = farStd(h.tone, 0.95)
  const roof = farStd('#a8a298', 0.9)
  const win = glow > 0 && n % 3 !== 1 ? farStd(WIN, 0.2, 0.1, '#ffc47c', 0.9 * glow) : farStd(WIN, 0.12, 0.2)
  const two = h.h > 4
  const cols = [-0.3, 0.3]
  return (
    <group position={[h.x, y, h.z]} rotation={[0, h.rot, 0]}>
      <mesh geometry={BOX} material={wall} position={[0, 1.55, 0]} scale={[h.w, 3.1, h.d]} castShadow receiveShadow />
      <mesh geometry={BOX} material={roof} position={[0, 3.2, 0]} scale={[h.w + 0.5, 0.24, h.d + 0.5]} castShadow receiveShadow />
      {two && (
        <>
          <mesh
            geometry={BOX}
            material={wall}
            position={[h.w * 0.12, 4.6, -0.4]}
            scale={[h.w * 0.72, 2.7, h.d * 0.8]}
            castShadow
            receiveShadow
          />
          <mesh
            geometry={BOX}
            material={roof}
            position={[h.w * 0.12, 6.05, -0.4]}
            scale={[h.w * 0.72 + 0.5, 0.22, h.d * 0.8 + 0.5]}
            castShadow
          />
          <mesh geometry={BOX} material={win} position={[h.w * 0.12, 4.65, -0.4 + h.d * 0.4]} scale={[h.w * 0.36, 1.5, 0.05]} />
        </>
      )}
      {cols.map((c) => (
        <mesh key={c} geometry={BOX} material={win} position={[h.w * c, 1.65, h.d / 2]} scale={[h.w * 0.24, 1.7, 0.05]} />
      ))}
      <mesh geometry={BOX} material={farStd('#6a4a33', 0.6)} position={[0, 1.15, h.d / 2]} scale={[1, 2.2, 0.05]} />
      {[-1, 1].map((s) => (
        <mesh key={s} geometry={BOX} material={win} position={[(s * h.w) / 2, 1.8, 0]} scale={[0.05, 1.2, 2]} />
      ))}
    </group>
  )
}

/** arbolado de fondo en instancias: decenas de árboles en media docena de llamadas de dibujo */
function Forest({ trees, y }: { trees: { x: number; z: number; s: number; v: number; rot: number }[]; y: number }) {
  const { depth } = foliageMaterial()
  const mat = forestMat()
  const sets = useMemo(() => {
    const bark = farStd('#57432f', 0.95)
    const at = new THREE.Matrix4(),
      part = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      e = new THREE.Euler()
    const out: THREE.InstancedMesh[] = []
    for (let v = 0; v < 3; v++) {
      const mine = trees.filter((t) => t.v === v)
      if (!mine.length) continue
      const model = treeModel(v)
      const crowns = new THREE.InstancedMesh(model.canopy, mat, mine.length)
      const trunk = model.trunk[0]
      const stems = new THREE.InstancedMesh(TRUNK, bark, mine.length)
      const tq = new THREE.Quaternion().setFromUnitVectors(UP, new THREE.Vector3(...trunk.dir).normalize())
      part.compose(new THREE.Vector3(...trunk.pos), tq, new THREE.Vector3(trunk.r0, trunk.len, trunk.r0))
      mine.forEach((t, i) => {
        at.compose(new THREE.Vector3(t.x, y, t.z), q.setFromEuler(e.set(0, t.rot, 0)), new THREE.Vector3(t.s, t.s, t.s))
        crowns.setMatrixAt(i, at)
        stems.setMatrixAt(i, at.multiply(part))
      })
      crowns.customDepthMaterial = depth
      for (const m of [crowns, stems]) {
        m.castShadow = true
        m.receiveShadow = true
        m.computeBoundingSphere()
        out.push(m)
      }
    }
    return out
  }, [trees, y, mat, depth])
  useEffect(() => () => sets.forEach((m) => m.dispose()), [sets])
  return (
    <>
      {sets.map((m, i) => (
        <primitive key={i} object={m} />
      ))}
    </>
  )
}

function Lounger({ x, z }: { x: number; z: number }) {
  const wood = surfMat('#9a6c44', 0.5, 'wood')
  const cushion = surfMat('#f1eee8', 0.92, 'fabric')
  return (
    <group position={[x, 0, z]}>
      <mesh geometry={BOX} material={wood} position={[0, 0.2, 0.1]} scale={[0.66, 0.05, 1.95]} castShadow receiveShadow />
      {[
        [-0.28, -0.7],
        [0.28, -0.7],
        [-0.28, 0.9],
        [0.28, 0.9],
      ].map(([lx, lz], i) => (
        <mesh key={i} geometry={BOX} material={wood} position={[lx, 0.09, lz]} scale={[0.05, 0.18, 0.05]} castShadow />
      ))}
      <mesh geometry={BOX} material={cushion} position={[0, 0.265, 0.42]} scale={[0.6, 0.08, 1.25]} castShadow receiveShadow />
      <group position={[0, 0.25, -0.2]} rotation={[0.62, 0, 0]}>
        <mesh geometry={BOX} material={wood} position={[0, 0, -0.36]} scale={[0.66, 0.05, 0.74]} castShadow />
        <mesh geometry={BOX} material={cushion} position={[0, 0.06, -0.36]} scale={[0.6, 0.08, 0.7]} castShadow />
      </group>
    </group>
  )
}

/** luminaria baja: se ve encendida aunque no proyecte luz propia */
function Spot({ x, y, z, glow }: { x: number; y: number; z: number; glow: number }) {
  const body = stdMat('#2b2c30', 0.5, 0.4)
  const lamp = stdMat('#fff1d0', 0.4, 0, undefined, '#ffc978', 0.2 + glow * 5)
  return (
    <group position={[x, y, z]}>
      <mesh geometry={CYL} material={body} position={[0, 0.06, 0]} scale={[0.035, 0.12, 0.035]} />
      <mesh geometry={CYL} material={lamp} position={[0, 0.125, 0]} scale={[0.045, 0.015, 0.045]} />
    </group>
  )
}

export function Landscape({
  plan,
  garden,
  pool,
  glow,
  sky,
  lights,
}: {
  /** luces de jardín que alumbran de verdad; desde adentro no se ven y salen caras */ lights: boolean
  plan: Plan
  garden: boolean
  pool: boolean
  glow: number
  sky: boolean
}) {
  const site = useMemo(() => siteLayout(plan, pool && garden), [plan.walls, plan.openings, pool, garden])
  const paver = useMemo(() => texMat('paver', 0.62), [])
  const concrete = useMemo(() => texMat('concrete', 0.8), [])
  const soil = useMemo(() => texMat('soil', 1), [])
  const side = surfMat('#c9c5bd', 0.75, 'concrete')
  const sideDark = surfMat('#aeaaa2', 0.8, 'concrete')
  const rim = surfMat('#dcd8d0', 0.72, 'concrete')
  const led = stdMat('#fff0d2', 0.4, 0, undefined, '#ffbf73', 0.15 + glow * 3.2)
  const { deck, tier, pool: P, planters, stepX } = site

  // el nivel bajo se arma en franjas para dejar el hueco real de la alberca
  const tierParts: Rect[] = P
    ? [
        { x0: tier.x0, x1: P.x0, z0: tier.z0, z1: tier.z1 },
        { x0: P.x1, x1: tier.x1, z0: tier.z0, z1: tier.z1 },
        { x0: P.x0, x1: P.x1, z0: tier.z0, z1: P.z0 },
        { x0: P.x0, x1: P.x1, z0: P.z1, z1: tier.z1 },
      ]
    : [tier]

  const plants = useMemo(() => {
    const r = rng(Math.round((deck.x1 - deck.x0) * 100) + 7)
    const shrubs: { x: number; z: number; s: number; v: number; rot: number }[] = []
    const trees: { x: number; z: number; s: number; v: number; rot: number }[] = []
    const spots: { x: number; z: number }[] = []
    planters.forEach((p, pi) => {
      const w = p.x1 - p.x0,
        d = p.z1 - p.z0
      const long = d > w
      const len = long ? d : w
      // árboles: los grandes a la izquierda y atrás; a la derecha (primer plano) más chicos
      const tt =
        pi === 0
          ? [
              [0.2, 1.05],
              [0.8, 1.3],
            ]
          : pi === 1
            ? [
                [0.16, 0.95],
                [0.62, 0.8],
              ]
            : pi === 2
              ? [
                  [0.25, 1.15],
                  [0.74, 1.0],
                ]
              : [[0.5, 0.72]]
      for (const [f, s] of tt) {
        if (len < 3 && s > 0.8) continue
        const tx = long ? (p.x0 + p.x1) / 2 + (r() - 0.5) * 0.3 : p.x0 + w * f
        const tz = long ? p.z0 + d * f : (p.z0 + p.z1) / 2 + (r() - 0.5) * 0.2
        trees.push({ x: tx, z: tz, s, v: trees.length % 3, rot: r() * 6.28 })
        spots.push({ x: tx + (long ? 0.55 : 0.1), z: tz + (long ? 0.1 : 0.5) })
      }
      const n = Math.round(w * d * 1.05)
      for (let i = 0; i < n; i++) {
        const s = 0.36 + r() * 0.34
        shrubs.push({
          x: p.x0 + 0.4 + r() * Math.max(0.1, w - 0.8),
          z: p.z0 + 0.4 + r() * Math.max(0.1, d - 0.8),
          s,
          v: i % 3,
          rot: r() * 6.28,
        })
      }
    })
    return { shrubs, trees, spots }
  }, [planters])

  const top = Y_TIER + PLANTER_H
  const walkZ0 = deck.z1 + 0.45
  const dots: [number, number][] = []
  for (let z = walkZ0 + 0.6; z < tier.z1 - 0.3; z += 1.5) dots.push([stepX - 1.05, z], [stepX + 1.05, z])

  return (
    <group>
      {/* terraza */}
      <Slab r={deck} y0={Y_TIER} y1={-0.004} mat={side} />
      <mesh
        geometry={useMemo(
          () => rectGeometry(deck.x0, deck.z0, deck.x1, deck.z1, -0.002, paver.size),
          [deck.x0, deck.z0, deck.x1, deck.z1, paver.size],
        )}
        material={paver.mat}
        receiveShadow
      />
      {garden && (
        <>
          {tierParts.map((t, i) => (
            <group key={i}>
              <Slab r={t} y0={Y_GROUND} y1={Y_TIER - 0.003} mat={sideDark} />
              <mesh geometry={rectGeometry(t.x0, t.z0, t.x1, t.z1, Y_TIER, concrete.size)} material={concrete.mat} receiveShadow />
            </group>
          ))}
          {/* escalón y andador */}
          <Slab r={{ x0: stepX - 1.4, x1: stepX + 1.4, z0: deck.z1, z1: deck.z1 + 0.45 }} y0={Y_TIER} y1={-0.1} mat={side} />
          <mesh
            geometry={rectGeometry(stepX - 0.85, walkZ0, stepX + 0.85, tier.z1, Y_TIER + 0.012, paver.size)}
            material={paver.mat}
            receiveShadow
          />
          <Slab r={{ x0: stepX - 1.4, x1: stepX + 1.4, z0: tier.z1, z1: tier.z1 + 0.45 }} y0={Y_GROUND} y1={Y_TIER - 0.1} mat={sideDark} />
          {/* tira de luz bajo el borde de la terraza */}
          <mesh
            geometry={BOX}
            material={led}
            position={[(deck.x0 + deck.x1) / 2, -0.035, deck.z1 + 0.006]}
            scale={[deck.x1 - deck.x0 - 0.3, 0.018, 0.012]}
          />
          <mesh geometry={BOX} material={led} position={[stepX, -0.125, deck.z1 + 0.456]} scale={[2.6, 0.016, 0.012]} />
          {dots.map(([x, z], i) => (
            <Spot key={i} x={x} y={Y_TIER} z={z} glow={glow} />
          ))}
          {planters.map((p, i) => (
            <group key={i}>
              <Slab r={p} y0={Y_TIER} y1={top} mat={rim} />
              <mesh
                geometry={rectGeometry(p.x0 + 0.09, p.z0 + 0.09, p.x1 - 0.09, p.z1 - 0.09, top + 0.004, soil.size)}
                material={soil.mat}
                receiveShadow
              />
            </group>
          ))}
          {plants.shrubs.map((s, i) => (
            <Shrub key={i} x={s.x} y={top - 0.02} z={s.z} s={s.s} variant={s.v} rot={s.rot} />
          ))}
          {plants.trees.map((t, i) => (
            <Tree key={i} x={t.x} y={top - 0.03} z={t.z} s={t.s} variant={t.v} rot={t.rot} />
          ))}
          {plants.spots.map((s, i) => (
            <group key={i}>
              <Spot x={s.x} y={top} z={s.z} glow={glow} />
              {glow > 0 && lights && i % 2 === 0 && i < 6 && (
                <pointLight position={[s.x, top + 0.35, s.z]} color="#ffc47a" intensity={6 * glow} distance={7} decay={1.6} />
              )}
            </group>
          ))}
          {P && (
            <>
              <Pool r={P} glow={glow} lit={lights} />
              <Lounger x={(P.x0 + P.x1) / 2 - 0.5} z={deck.z1 - 1.25} />
              <Lounger x={(P.x0 + P.x1) / 2 + 0.5} z={deck.z1 - 1.25} />
            </>
          )}
        </>
      )}
      {sky && <Surroundings tier={garden ? tier : deck} y={(garden ? Y_GROUND : Y_TIER) - 0.004} glow={glow} />}
    </group>
  )
}

/** centro y radio que debe encuadrar la cámara en la vista exterior */
export function siteFrame(plan: Plan, garden: boolean): { cx: number; cz: number; w: number; d: number } {
  const s = siteLayout(plan, false)
  const r = garden ? s.tier : s.deck
  return { cx: (r.x0 + r.x1) / 2, cz: (r.z0 + r.z1) / 2, w: r.x1 - r.x0, d: r.z1 - r.z0 }
}
