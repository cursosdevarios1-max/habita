// Follaje procedural: cada copa son cientos de «tarjetas» con una textura de hojas recortada.
// Las normales apuntan hacia afuera de la copa para que la luz la modele como un volumen.
import { bakedKey, bakedShader, farMat } from './gi'
import * as THREE from 'three'

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

let leafTex: THREE.CanvasTexture | null = null

/** racimo de hojas sobre fondo transparente */
export function leafTexture(): THREE.CanvasTexture {
  if (leafTex) return leafTex
  const S = 256
  const c = document.createElement('canvas')
  c.width = c.height = S
  const ctx = c.getContext('2d')!
  const r = rng(77)
  const greens = ['#33592f', '#3f6b38', '#4d7c3f', '#5d8f47', '#2b4b2a', '#6a9a4e']
  // una ramita central y hojas a los lados
  for (let b = 0; b < 3; b++) {
    const ang = -Math.PI / 2 + (b - 1) * 0.75 + (r() - 0.5) * 0.3
    const ox = S / 2,
      oy = S * 0.82
    const len = S * (0.55 + r() * 0.16)
    ctx.strokeStyle = '#4a3b28'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(ox, oy)
    ctx.lineTo(ox + Math.cos(ang) * len, oy + Math.sin(ang) * len)
    ctx.stroke()
    for (let i = 1; i <= 7; i++) {
      for (const side of [-1, 1]) {
        const t = i / 7.5
        const px = ox + Math.cos(ang) * len * t
        const py = oy + Math.sin(ang) * len * t
        const la = ang + side * (0.75 + r() * 0.35)
        const ll = S * (0.13 + r() * 0.06) * (1.1 - t * 0.45)
        ctx.save()
        ctx.translate(px, py)
        ctx.rotate(la)
        ctx.fillStyle = greens[Math.floor(r() * greens.length)]
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.quadraticCurveTo(ll * 0.5, -ll * 0.34, ll, 0)
        ctx.quadraticCurveTo(ll * 0.5, ll * 0.34, 0, 0)
        ctx.fill()
        ctx.strokeStyle = 'rgba(20,40,18,0.35)'
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(0, 0)
        ctx.lineTo(ll * 0.92, 0)
        ctx.stroke()
        ctx.restore()
      }
    }
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  leafTex = tex
  return tex
}

type Clump = { x: number; y: number; z: number; rx: number; ry: number; rz: number; cards: number }

/** geometría fusionada de tarjetas repartidas en varios elipsoides */
function cardsGeometry(seed: number, clumps: Clump[], size: number, floor = -Infinity): THREE.BufferGeometry {
  const r = rng(seed)
  const total = clumps.reduce((n, c) => n + c.cards, 0)
  const pos = new Float32Array(total * 12)
  const nor = new Float32Array(total * 12)
  const uv = new Float32Array(total * 8)
  const col = new Float32Array(total * 12)
  const idx: number[] = []
  const q = new THREE.Quaternion()
  const e = new THREE.Euler()
  const v = new THREE.Vector3()
  const n = new THREE.Vector3()
  const corners = [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ]
  const uvs = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
  let k = 0
  for (const c of clumps) {
    for (let i = 0; i < c.cards; i++) {
      // punto en el elipsoide, cargado hacia la cáscara
      const th = r() * Math.PI * 2
      const ph = Math.acos(2 * r() - 1)
      const rad = 0.45 + 0.55 * Math.cbrt(r())
      const ux = Math.sin(ph) * Math.cos(th),
        uy = Math.cos(ph),
        uz = Math.sin(ph) * Math.sin(th)
      const px = c.x + ux * rad * c.rx
      const py = Math.max(floor, c.y + uy * rad * c.ry)
      const pz = c.z + uz * rad * c.rz
      e.set((r() - 0.5) * 2.4, r() * Math.PI * 2, (r() - 0.5) * 2.4)
      q.setFromEuler(e)
      const s = size * (0.7 + r() * 0.6)
      // normal «de volumen»: hacia afuera de la copa, algo levantada
      n.set(ux, uy + 0.35, uz).normalize()
      // más oscuro adentro y abajo: sombra propia barata
      const shade = (0.42 + 0.58 * ((uy + 1) / 2)) * (0.6 + 0.4 * rad) * (0.85 + r() * 0.3)
      const warm = 0.92 + r() * 0.16
      for (let j = 0; j < 4; j++) {
        v.set(corners[j][0] * s, corners[j][1] * s, 0).applyQuaternion(q)
        pos.set([px + v.x, py + v.y, pz + v.z], k * 12 + j * 3)
        nor.set([n.x, n.y, n.z], k * 12 + j * 3)
        uv.set(uvs[j], k * 8 + j * 2)
        col.set([shade * warm, shade, shade * (2 - warm) * 0.92], k * 12 + j * 3)
      }
      idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3)
      k++
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeBoundingSphere()
  return g
}

export type TreeModel = {
  canopy: THREE.BufferGeometry
  trunk: { pos: [number, number, number]; dir: [number, number, number]; r0: number; r1: number; len: number }[]
  height: number
}

const trees = new Map<number, TreeModel>()

/** árbol de ~4.5 m: tronco con ramas y copa en varios racimos */
export function treeModel(variant: number): TreeModel {
  const hit = trees.get(variant)
  if (hit) return hit
  const r = rng(1000 + variant * 97)
  const trunkH = 1.5 + r() * 0.5
  const clumps: Clump[] = []
  const trunk: TreeModel['trunk'] = [{ pos: [0, trunkH / 2, 0], dir: [0, 1, 0], r0: 0.1, r1: 0.065, len: trunkH }]
  const branches = 4 + Math.floor(r() * 2)
  for (let i = 0; i < branches; i++) {
    const a = (i / branches) * Math.PI * 2 + r() * 0.8
    const tilt = 0.45 + r() * 0.4
    const len = 1.1 + r() * 0.7
    const dx = Math.sin(tilt) * Math.cos(a),
      dz = Math.sin(tilt) * Math.sin(a),
      dy = Math.cos(tilt)
    const by = trunkH - 0.15 - r() * 0.25
    trunk.push({
      pos: [(dx * len) / 2, by + (dy * len) / 2, (dz * len) / 2],
      dir: [dx, dy, dz],
      r0: 0.05,
      r1: 0.022,
      len,
    })
    const ex = dx * len,
      ey = by + dy * len,
      ez = dz * len
    const s = 0.75 + r() * 0.45
    clumps.push({ x: ex, y: ey + 0.25, z: ez, rx: 0.95 * s, ry: 0.7 * s, rz: 0.95 * s, cards: 150 })
  }
  clumps.push({ x: 0, y: trunkH + 1.55, z: 0, rx: 1.15, ry: 0.95, rz: 1.15, cards: 230 })
  clumps.push({ x: (r() - 0.5) * 0.6, y: trunkH + 0.75, z: (r() - 0.5) * 0.6, rx: 1.25, ry: 0.75, rz: 1.25, cards: 200 })
  const model: TreeModel = { canopy: cardsGeometry(500 + variant * 13, clumps, 0.5), trunk, height: trunkH + 2.6 }
  trees.set(variant, model)
  return model
}

const shrubs = new Map<number, THREE.BufferGeometry>()

/** arbusto de radio ~1 (se escala al colocarlo) */
export function shrubGeometry(variant: number): THREE.BufferGeometry {
  let g = shrubs.get(variant)
  if (!g) {
    const r = rng(300 + variant * 31)
    const clumps: Clump[] = [{ x: 0, y: 0.55, z: 0, rx: 0.95, ry: 0.6, rz: 0.95, cards: 90 }]
    for (let i = 0; i < 3; i++) {
      const a = r() * Math.PI * 2
      clumps.push({ x: Math.cos(a) * 0.45, y: 0.4 + r() * 0.35, z: Math.sin(a) * 0.45, rx: 0.6, ry: 0.45, rz: 0.6, cards: 45 })
    }
    g = cardsGeometry(900 + variant * 7, clumps, 0.42, 0.06)
    shrubs.set(variant, g)
  }
  return g
}

let leafMat: THREE.MeshStandardMaterial | null = null
let leafDepth: THREE.MeshDepthMaterial | null = null

function makeLeaf(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({
    map: leafTexture(),
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0,
  })
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <normal_fragment_begin>',
        'float faceDirection = 1.0;\nvec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;',
      )
      // la hoja es delgada: a contraluz el sol la atraviesa y sale más amarilla
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
  float leafBack = pow( saturate( dot( - geometryViewDir, directionalLights[ 0 ].direction ) ), 3.0 ) + 0.18;
  reflectedLight.directDiffuse += directionalLights[ 0 ].color * diffuseColor.rgb * vec3( 1.25, 1.15, 0.45 ) * leafBack * 0.16;
#endif`,
      )
    bakedShader(shader)
  }
  m.customProgramCacheKey = () => 'habita-foliage' + bakedKey()
  return m
}

/** material de hojas: recorte por alfa, dos caras y sin invertir la normal en la cara trasera; `far`: sin lámparas */
export function foliageMaterial(far = false): { mat: THREE.MeshStandardMaterial; depth: THREE.MeshDepthMaterial } {
  leafDepth ??= new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: leafTexture(),
    alphaTest: 0.45,
    side: THREE.DoubleSide,
  })
  if (far) return { mat: farMat(makeLeaf()), depth: leafDepth }
  leafMat ??= makeLeaf()
  return { mat: leafMat, depth: leafDepth }
}
