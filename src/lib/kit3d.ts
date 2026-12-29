// Geometrías, materiales y utilidades compartidas por la escena 3D.
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { MeshGroup } from '../engine'
import { baked, bakedKey, bakedShader } from './gi'
import { phMat, type TexId } from './ph'
import { FLOORS } from './catalog'
import { cladTexture, detailTexture, floorTexture, surfaceTexture, type CladKind, type DetailKind } from './textures'
import type { Vec2 } from '../types'

export const BOX = new THREE.BoxGeometry(1, 1, 1)
export const CYL = new THREE.CylinderGeometry(1, 1, 1, 24)
export const SPH = new THREE.SphereGeometry(1, 20, 14)
export const geoOf = (s: string) => (s === 'cyl' ? CYL : s === 'sphere' ? SPH : BOX)

const rounded = new Map<string, THREE.BufferGeometry>()
const matCache = new Map<string, THREE.MeshStandardMaterial>()
export function stdMat(color: string, rough = 0.8, metal = 0, opacity?: number, emissive?: string, glow = 0.9): THREE.MeshStandardMaterial {
  const key = `${color}|${rough}|${metal}|${opacity ?? 1}|${emissive ?? ''}|${glow}`
  let m = matCache.get(key)
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal })
    if (opacity !== undefined && opacity < 1) {
      m.transparent = true
      m.opacity = opacity
      m.depthWrite = false
    }
    if (emissive) {
      m.emissive = new THREE.Color(emissive)
      m.emissiveIntensity = glow
    }
    matCache.set(key, m)
  }
  return m
}

/**
 * UV en metros para cajas escaladas: se proyecta por la cara dominante usando el tamaño real de la pieza,
 * así una textura repetida no se estira aunque el muro mida 6 m y el zoclo 9 cm.
 */
function boxUv(m: THREE.Material, tile: number, grain: boolean) {
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
      {
        vec3 hSc = vec3( length( modelMatrix[0].xyz ), length( modelMatrix[1].xyz ), length( modelMatrix[2].xyz ) );
        vec3 hP = position * hSc;
        vec3 hN = abs( normal );
        vec2 hUv; vec2 hDim;
        if ( hN.y > hN.x && hN.y > hN.z ) { hUv = hP.xz; hDim = hSc.xz; }
        else if ( hN.x > hN.z ) { hUv = hP.zy; hDim = hSc.zy; }
        else { hUv = hP.xy; hDim = hSc.xy; }
        ${grain ? 'if ( hDim.y > hDim.x * 1.5 ) hUv = hUv.yx;' : ''}
        hUv = hUv * ${(1 / tile).toFixed(4)} + modelMatrix[3].xz * 0.613 + modelMatrix[3].y * 0.371;
        // las texturas reales traen su propia escala y giro: se respeta la transformación de cada mapa
        #ifdef USE_MAP
          vMapUv = ( mapTransform * vec3( hUv, 1.0 ) ).xy;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = ( normalMapTransform * vec3( hUv, 1.0 ) ).xy;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = ( roughnessMapTransform * vec3( hUv, 1.0 ) ).xy;
        #endif
      }`,
    )
    bakedShader(sh)
  }
  m.customProgramCacheKey = () => `boxuv|${tile}|${grain ? 1 : 0}${bakedKey()}`
  // el render final no corre este parche: con estos datos calcula las mismas UV en la geometría
  m.userData.boxUv = { tile, grain }
}

/** textura real que corresponde a cada relieve generado */
const REAL: Record<DetailKind, TexId> = {
  stucco: 'painted_plaster_wall',
  concrete: 'concrete_wall_008',
  fabric: 'rough_linen',
  wood: 'oak_veneer_01',
}
const real = (m: THREE.MeshStandardMaterial, color: string, kind: DetailKind, size: number, bump: number) =>
  phMat(m, { id: REAL[kind], size, tint: color, bump: kind === 'stucco' ? bump * 1.6 : bump, turn: kind === 'wood' })

const surfCache = new Map<string, THREE.MeshStandardMaterial>()
/** material con relieve fino (yeso, concreto, tela o madera) sobre un color liso */
export function surfMat(color: string, rough: number, kind: DetailKind, metal = 0, bump = 1): THREE.MeshStandardMaterial {
  const key = `${color}|${rough}|${kind}|${metal}|${bump}`
  let m = surfCache.get(key)
  if (!m) {
    const d = detailTexture(kind)
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: rough,
      metalness: metal,
      map: d.map,
      normalMap: d.normal,
      normalScale: new THREE.Vector2(bump, bump),
    })
    boxUv(m, d.size, kind === 'wood')
    real(m, color, kind, d.size, bump)
    surfCache.set(key, m)
  }
  return m
}

const surfUv = new Map<string, THREE.MeshStandardMaterial>()
/** igual que surfMat, para geometría del motor: ya trae sus UV en metros y no necesita el parche */
export function surfMatUv(color: string, rough: number, kind: DetailKind, metal = 0, bump = 1): THREE.MeshStandardMaterial {
  const key = `${color}|${rough}|${kind}|${metal}|${bump}`
  let m = surfUv.get(key)
  if (!m) {
    const d = detailTexture(kind)
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: rough,
      metalness: metal,
      map: d.map,
      normalMap: d.normal,
      normalScale: new THREE.Vector2(bump, bump),
    })
    real(m, color, kind, d.size, bump)
    surfUv.set(key, m)
  }
  return m
}

/**
 * Pasa un grupo del motor a una BufferGeometry. Si la anterior tiene el mismo tamaño (lo normal al
 * arrastrar un mueble) solo se reescriben sus datos, sin crear ni liberar búferes en la GPU.
 */
export function fillGeometry(prev: THREE.BufferGeometry | undefined, g: MeshGroup): THREE.BufferGeometry {
  const pa = prev?.getAttribute('position') as THREE.BufferAttribute | undefined
  if (prev && pa && prev.index && pa.array.length === g.pos.length && prev.index.array.length === g.idx.length) {
    const na = prev.getAttribute('normal') as THREE.BufferAttribute
    const ua = prev.getAttribute('uv') as THREE.BufferAttribute
    ;(pa.array as Float32Array).set(g.pos)
    ;(na.array as Float32Array).set(g.nor)
    ;(ua.array as Float32Array).set(g.uv)
    ;(prev.index.array as Uint32Array).set(g.idx)
    pa.needsUpdate = na.needsUpdate = ua.needsUpdate = prev.index.needsUpdate = true
    prev.computeBoundingSphere()
    prev.computeBoundingBox()
    return prev
  }
  prev?.dispose()
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(g.pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(g.nor, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2))
  geo.setIndex(new THREE.BufferAttribute(g.idx, 1))
  geo.computeBoundingSphere()
  return geo
}

const cladMats = new Map<string, THREE.MeshStandardMaterial>()
/**
 * Revestimiento a escala real. `uv`: metros que mide una unidad de UV en la geometría (1 en la del motor);
 * con 0 las UV se calculan en el shader, para cajas escaladas.
 */
export function cladMat(kind: CladKind, rough: number, uv = 1, color = '#ffffff'): THREE.MeshStandardMaterial {
  const key = `${kind}|${rough}|${uv}|${color}`
  let m = cladMats.get(key)
  if (!m) {
    const t = cladTexture(kind)
    const rep = (x: THREE.Texture) => {
      const y = x.clone()
      y.repeat.setScalar((uv || t.size) / t.size)
      y.needsUpdate = true
      return y
    }
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, map: rep(t.tex), normalMap: rep(t.normal) })
    if (!uv) boxUv(m, t.size, false)
    cladMats.set(key, m)
  }
  return m
}

const SURF_REAL: Partial<Record<Parameters<typeof surfaceTexture>[0], { id: TexId; tint: string; m?: number }>> = {
  paver: { id: 'concrete_wall_008', tint: '#bdb8af', m: 2.4 },
  concrete: { id: 'concrete_wall_008', tint: '#a39f97' },
  grass: { id: 'leafy_grass', tint: '#6b9150' },
}
/** material de una superficie exterior (losas, concreto, pasto…) con UV en metros / size */
export function texMat(kind: Parameters<typeof surfaceTexture>[0], rough: number): { mat: THREE.MeshStandardMaterial; size: number } {
  const t = surfaceTexture(kind)
  const mat = new THREE.MeshStandardMaterial({ map: t.tex, normalMap: t.normal, roughness: rough })
  const r = SURF_REAL[kind]
  if (r) phMat(mat, { ...r, size: t.size })
  return { mat, size: t.size }
}

const FLOOR_REAL: Record<string, { id: TexId; m?: number }> = {
  oak: { id: 'laminate_floor_02' },
  birch: { id: 'laminate_floor_02' },
  walnut: { id: 'wood_floor' },
  concrete: { id: 'concrete_wall_008' },
  concrete_dark: { id: 'concrete_wall_008' },
  marble: { id: 'marble_01' },
  tile: { id: 'marble_01', m: 1.2 },
}
const floors = new Map<string, { mat: THREE.MeshStandardMaterial; size: number }>()
/** material de piso interior; el color del acabado elegido tiñe la textura real */
export function floorMat(floor: string): { mat: THREE.MeshStandardMaterial; size: number } {
  let f = floors.get(floor)
  if (!f) {
    const t = floorTexture(floor)
    const mat = new THREE.MeshStandardMaterial({
      map: t.tex,
      normalMap: t.normal,
      roughness: floor.startsWith('marble') || floor === 'tile' ? 0.2 : floor.startsWith('concrete') ? 0.5 : 0.4,
    })
    const r = FLOOR_REAL[floor]
    if (r) phMat(mat, { ...r, size: t.size, tint: FLOORS.find((x) => x.id === floor)?.base })
    f = { mat, size: t.size }
    floors.set(floor, f)
  }
  return f
}

let glass: THREE.MeshStandardMaterial | null = null
/**
 * Vidrio: casi transparente de frente, pero los reflejos (cielo, luces de estudio, lámparas) se suman completos.
 * Con la opacidad normal los reflejos se desvanecerían junto con el vidrio.
 */
export function glassMat(): THREE.MeshStandardMaterial {
  if (glass) return glass
  const m = new THREE.MeshStandardMaterial({
    color: '#9fc0cc',
    roughness: 0.03,
    metalness: 0,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    envMapIntensity: 0.9,
  })
  m.premultipliedAlpha = true
  m.onBeforeCompile = (sh) => {
    bakedShader(sh)
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <opaque_fragment>',
        `vec3 hSpec = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
        vec3 hDiff = max( outgoingLight - hSpec, vec3( 0.0 ) )${baked.on ? ' * 0.12' : ''};
        float hA = diffuseColor.a${baked.on ? ' * 0.4' : ''};
        gl_FragColor = vec4( hDiff * hA + hSpec, clamp( hA + dot( hSpec, vec3( 0.299, 0.587, 0.114 ) ), 0.0, 1.0 ) );`,
      )
      .replace('#include <premultiplied_alpha_fragment>', '')
  }
  m.customProgramCacheKey = () => 'habita-glass' + bakedKey()
  // el render final lo cambia por vidrio físico
  m.userData.trace = 'glass'
  glass = m
  return m
}

let curtain: THREE.BufferGeometry | null = null
/** cortina con pliegues, 1×1 m centrada: se escala al tamaño del paño */
export function curtainGeometry(): THREE.BufferGeometry {
  if (curtain) return curtain
  const g = new THREE.PlaneGeometry(1, 1, 72, 1)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) + 0.5
    pos.setZ(i, Math.sin(u * Math.PI * 2 * 9) * 0.5 + Math.sin(u * Math.PI * 2 * 3.5 + 1) * 0.2)
  }
  curtain = g
  return g
}

/** las normales de la cortina se calculan ya escalada, para que los pliegues sombreen bien */
export function curtainFor(w: number, h: number, depth = 0.05): THREE.BufferGeometry {
  const key = `c|${w.toFixed(2)}|${h.toFixed(2)}|${depth}`
  let g = rounded.get(key)
  if (!g) {
    g = curtainGeometry().clone().scale(w, h, depth)
    g.computeVertexNormals()
    rounded.set(key, g)
  }
  return g
}

/** polígono plano horizontal a la altura y */
/** el mismo contorno, `d` metros hacia afuera: la lámina se mete en los muros y no queda rendija en la orilla */
export function grow(poly: Vec2[], d: number): Vec2[] {
  const n = poly.length
  let area = 0
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % n]
    area += p.x * q.y - q.x * p.y
  })
  const s = area > 0 ? 1 : -1
  return poly.map((p, i) => {
    const a = poly[(i + n - 1) % n],
      b = poly[(i + 1) % n]
    const l1 = Math.hypot(p.x - a.x, p.y - a.y) || 1,
      l2 = Math.hypot(b.x - p.x, b.y - p.y) || 1
    const n1 = { x: ((p.y - a.y) / l1) * s, y: (-(p.x - a.x) / l1) * s },
      n2 = { x: ((b.y - p.y) / l2) * s, y: (-(b.x - p.x) / l2) * s }
    const k = d / Math.max(0.35, 1 + n1.x * n2.x + n1.y * n2.y)
    return { x: p.x + (n1.x + n2.x) * k, y: p.y + (n1.y + n2.y) * k }
  })
}

export function flatGeometry(poly: Vec2[], y: number, up: boolean, uv = 1): THREE.BufferGeometry {
  const contour = poly.map((p) => new THREE.Vector2(p.x, p.y))
  const tris = THREE.ShapeUtils.triangulateShape(contour, [])
  const pos = new Float32Array(poly.length * 3)
  const nor = new Float32Array(poly.length * 3)
  const uvs = new Float32Array(poly.length * 2)
  poly.forEach((p, i) => {
    pos.set([p.x, y, p.y], i * 3)
    nor.set([0, up ? 1 : -1, 0], i * 3)
    uvs.set([p.x / uv, p.y / uv], i * 2)
  })
  const idx: number[] = []
  for (const [a, b, c] of tris) {
    const ab = { x: poly[b].x - poly[a].x, z: poly[b].y - poly[a].y }
    const ac = { x: poly[c].x - poly[a].x, z: poly[c].y - poly[a].y }
    const ny = ab.z * ac.x - ab.x * ac.z
    if (ny > 0 === up) idx.push(a, b, c)
    else idx.push(a, c, b)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  g.setIndex(idx)
  return g
}

/** caja con aristas redondeadas a tamaño real (no se escala, para no deformar el radio) */
export function roundedBox(w: number, h: number, d: number, soft: boolean): THREE.BufferGeometry {
  const min = Math.min(w, h, d)
  const r = soft ? Math.min(0.055, min * 0.42) : Math.min(0.009, min * 0.3)
  const key = `${w.toFixed(3)}|${h.toFixed(3)}|${d.toFixed(3)}|${soft ? 1 : 0}`
  let g = rounded.get(key)
  if (!g) {
    if (rounded.size > 2500) {
      rounded.forEach((x) => x.dispose())
      rounded.clear()
    }
    g = r < 0.002 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, soft ? 3 : 1, r)
    rounded.set(key, g)
  }
  return g
}

/** rectángulo horizontal con UV en metros */
export function rectGeometry(x0: number, z0: number, x1: number, z1: number, y: number, uv = 1): THREE.BufferGeometry {
  return flatGeometry(
    [
      { x: x0, y: z0 },
      { x: x1, y: z0 },
      { x: x1, y: z1 },
      { x: x0, y: z1 },
    ],
    y,
    true,
    uv,
  )
}
