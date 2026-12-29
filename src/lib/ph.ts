// Assets reales (Poly Haven, CC0) servidos desde /ph: texturas PBR, cielos HDRI y muebles en glTF.
// Todo carga en segundo plano: la escena arranca con lo generado en canvas y se cambia al llegar el archivo.
import { useEffect, useState, useSyncExternalStore } from 'react'
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { log } from './diag'
import gen from './ph.gen.json'

const BASE = import.meta.env.BASE_URL + 'ph/'

export type TexId = keyof typeof gen.tex
export type HdriId = keyof typeof gen.hdri
export type ModelId = keyof typeof gen.models
type TexInfo = { m: number; maps: string[]; mean?: number[]; rough?: number }
const TEX = gen.tex as Record<TexId, TexInfo>

// ---------- avisos de carga ----------

let version = 0
const subs = new Set<() => void>()
const bump = () => {
  version++
  subs.forEach((f) => f())
}
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => {
    subs.delete(f)
  }
}
/** avisa cuando llega un asset, fuera de React */
export const onPh = subscribe
/** cambia cada vez que llega un asset o se enciende/apaga el modo real */
export const usePhVersion = () => useSyncExternalStore(subscribe, () => version)

const fail = (que: string, id: string, e: unknown) => {
  console.warn('[ph]', que, id, e)
  log('no cargó', { que, id })
}

let on = true
export const realOn = () => on

// ---------- texturas ----------

const texLoader = new THREE.TextureLoader()
const texCache = new Map<string, Promise<THREE.Texture>>()

function loadTex(id: TexId, map: string): Promise<THREE.Texture> {
  const key = `${id}_${map}`
  let p = texCache.get(key)
  if (!p) {
    p = texLoader.loadAsync(`${BASE}tex/${key}.${map === 'nor' ? 'jpg' : 'webp'}`).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.anisotropy = 8
      if (map === 'diff') t.colorSpace = THREE.SRGBColorSpace
      return t
    })
    texCache.set(key, p)
  }
  return p
}

export type PbrSpec = {
  id: TexId
  /** metros que mide una unidad de UV en la geometría donde va el material */
  size: number
  /** metros por repetición de la textura; por defecto, los de su ficha */
  m?: number
  /** color al que se lleva el promedio de la textura (el estilo manda sobre la foto) */
  tint?: string
  bump?: number
  /** gira la textura un cuarto de vuelta: la veta corre a lo largo de u */
  turn?: boolean
}
type Look = {
  map: THREE.Texture | null
  normalMap: THREE.Texture | null
  roughnessMap: THREE.Texture | null
  color: THREE.Color
  roughness: number
  normalScale: THREE.Vector2
}
type Entry = { spec: PbrSpec; orig: Look; real?: Look }
const mats = new Map<THREE.MeshStandardMaterial, Entry>()

function put(m: THREE.MeshStandardMaterial, l: Look) {
  // cambiar de «con mapa» a «sin mapa» obliga a recompilar el shader
  if (!!m.map !== !!l.map || !!m.normalMap !== !!l.normalMap || !!m.roughnessMap !== !!l.roughnessMap) m.needsUpdate = true
  m.map = l.map
  m.normalMap = l.normalMap
  m.roughnessMap = l.roughnessMap
  m.color.copy(l.color)
  m.roughness = l.roughness
  m.normalScale.copy(l.normalScale)
}

function variant(t: THREE.Texture, rep: number, turn: boolean): THREE.Texture {
  const c = t.clone()
  c.repeat.set(rep, rep)
  if (turn) c.rotation = Math.PI / 2
  c.needsUpdate = true
  return c
}

/**
 * Registra un material para recibir su textura real cuando cargue. El material se usa desde ya
 * con lo que traiga; al llegar los archivos se le cambian los mapas en el sitio.
 */
export function phMat<T extends THREE.MeshStandardMaterial>(m: T, spec: PbrSpec): T {
  if (mats.has(m)) return m
  const entry: Entry = {
    spec,
    orig: {
      map: m.map,
      normalMap: m.normalMap,
      roughnessMap: m.roughnessMap,
      color: m.color.clone(),
      roughness: m.roughness,
      normalScale: m.normalScale.clone(),
    },
  }
  mats.set(m, entry)
  const info = TEX[spec.id]
  const rep = spec.size / (spec.m ?? info.m)
  Promise.all(info.maps.map((k) => loadTex(spec.id, k)))
    .then((ts) => {
      const by = Object.fromEntries(info.maps.map((k, i) => [k, variant(ts[i], rep, !!spec.turn)])) as Record<
        string,
        THREE.Texture | undefined
      >
      const o = entry.orig
      const color = o.color.clone()
      if (by.diff && info.mean) {
        const t = spec.tint ? new THREE.Color(spec.tint) : null
        if (t) color.setRGB(Math.min(t.r / info.mean[0], 3.2), Math.min(t.g / info.mean[1], 3.2), Math.min(t.b / info.mean[2], 3.2))
        else color.setRGB(1, 1, 1)
      }
      const k = spec.bump ?? 1
      entry.real = {
        map: by.diff ?? o.map,
        normalMap: by.nor ?? o.normalMap,
        roughnessMap: by.rough ?? null,
        color,
        // con mapa de rugosidad el número multiplica al mapa: se ajusta para conservar el promedio pedido
        roughness: by.rough && info.rough ? Math.min(o.roughness / info.rough, 2.2) : o.roughness,
        normalScale: new THREE.Vector2(k, k),
      }
      if (on) {
        put(m, entry.real)
        bump()
      }
    })
    .catch((e) => fail('textura', spec.id, e))
  return m
}

/** enciende o apaga todo lo real: texturas, cielo y muebles */
export function setReal(v: boolean) {
  if (on === v) return
  on = v
  mats.forEach((e, m) => put(m, v && e.real ? e.real : e.orig))
  bump()
}

// ---------- cielos ----------

export type Sky = { hdr: THREE.DataTexture; bg: THREE.Texture; sunU: number; sunEl: number; horizon: string }
const skies = new Map<HdriId, Promise<Sky>>()

function loadSky(id: HdriId): Promise<Sky> {
  let p = skies.get(id)
  if (!p) {
    p = Promise.all([new HDRLoader().loadAsync(`${BASE}hdri/${id}_1k.hdr`), texLoader.loadAsync(`${BASE}hdri/${id}_bg.jpg`)]).then(
      ([hdr, bg]) => {
        // el disco del sol vale miles: se recorta para que no duplique a la luz direccional ni deje chispas
        // en los reflejos. En medio flotante los valores positivos conservan el orden al compararlos como enteros.
        const d = hdr.image.data as Uint16Array
        const top = THREE.DataUtils.toHalfFloat(14)
        for (let i = 0; i < d.length; i += 4) {
          if (d[i] > top) d[i] = top
          if (d[i + 1] > top) d[i + 1] = top
          if (d[i + 2] > top) d[i + 2] = top
        }
        hdr.needsUpdate = true
        bg.colorSpace = THREE.SRGBColorSpace
        bg.anisotropy = 4
        return { hdr, bg, ...gen.hdri[id] }
      },
    )
    skies.set(id, p)
  }
  return p
}

/** pide el cielo antes de que haga falta; null si lo real está apagado o no carga */
export const warmSky = (id: HdriId): Promise<Sky | null> => (on ? loadSky(id).catch(() => null) : Promise.resolve(null))

/** cielo real de una hora del día, o null mientras carga o si lo real está apagado */
export function useSky(id: HdriId | null): Sky | null {
  const [sky, setSky] = useState<{ id: HdriId; sky: Sky } | null>(null)
  const v = usePhVersion()
  useEffect(() => {
    if (!id || !on) return
    let live = true
    loadSky(id)
      .then((s) => live && setSky({ id, sky: s }))
      .catch((e) => fail('cielo', id, e))
    return () => {
      live = false
    }
  }, [id, v])
  return id && on && sky?.id === id ? sky.sky : null
}

// ---------- modelos ----------

export type Model = { scene: THREE.Object3D; min: THREE.Vector3; size: THREE.Vector3 }
const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const models = new Map<ModelId, Model | 'loading' | 'error'>()
const noRay = () => {}

/** modelo ya cargado, o null si todavía no (y lo pide) */
export function getModel(id: ModelId): Model | null {
  const hit = models.get(id)
  if (hit) return typeof hit === 'string' ? null : hit
  models.set(id, 'loading')
  gltf
    .loadAsync(`${BASE}models/${id}.glb`)
    .then((g) => {
      g.scene.updateMatrixWorld(true)
      g.scene.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (!mesh.isMesh) return
        mesh.castShadow = true
        mesh.receiveShadow = true
        // el clic lo resuelve una caja por mueble: no hace falta probar miles de triángulos
        mesh.raycast = noRay
        const mat = mesh.material as THREE.MeshStandardMaterial
        if (mat.map) mat.map.anisotropy = 4
        // la esfera de la lámpara es vidrio opalino: en el archivo llega opaca y oscura, aquí se enciende
        if (id === 'modern_ceiling_lamp_01' && /glass|globe/.test(mat.name)) {
          mat.map = null
          mat.color.set('#fff6e8')
          mat.metalness = 0
          mat.roughness = 0.35
          mat.emissive = new THREE.Color('#ffd9a3')
          mat.emissiveIntensity = 1.3
        }
      })
      const box = new THREE.Box3().setFromObject(g.scene)
      models.set(id, { scene: g.scene, min: box.min.clone(), size: box.getSize(new THREE.Vector3()) })
      bump()
    })
    .catch((e) => {
      fail('modelo', id, e)
      models.set(id, 'error')
    })
  return null
}
