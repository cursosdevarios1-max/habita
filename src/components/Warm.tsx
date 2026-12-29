// Prepara en ratos libres lo que van a pedir las otras vistas (texturas, follaje, cielo), una cosa a la vez.
// Sin esto, la primera visita a Interior o Exterior lo hacía todo de golpe y la página se detenía.
import { useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import * as THREE from 'three'
import { foliageMaterial, shrubGeometry, treeModel } from '../lib/foliage'
import { warmSky, type HdriId } from '../lib/ph'
import { cladTexture, surfaceTexture, type CladKind, type Surf } from '../lib/textures'
import { gate } from './ViewGate'

const done = new Set<string>()
// Safari no tiene requestIdleCallback
const ric = typeof requestIdleCallback === 'function'
const idle = (f: () => void): number => (ric ? requestIdleCallback(f, { timeout: 1500 }) : +setTimeout(f, 60))
const stop = (id: number) => (ric ? cancelIdleCallback(id) : clearTimeout(id))

export function Warm({ sky }: { sky: HdriId }) {
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    const up = (t: THREE.Texture) => gl.initTexture(t)
    // la textura y su relieve se suben a la tarjeta de video en turnos distintos
    const surf = (key: string, make: () => Surf): [string, () => void][] => [
      [key, () => up(make().tex)],
      [key + '·n', () => up(make().normal)],
    ]
    const jobs: [string, () => void][] = [
      ...(['stone', 'board', 'soffit', 'deck', 'mosaic', 'wall_tile', 'lawn', 'asphalt'] as CladKind[]).flatMap((k) =>
        surf('c·' + k, () => cladTexture(k)),
      ),
      ...(['paver', 'concrete', 'soil'] as const).flatMap((k) => surf('s·' + k, () => surfaceTexture(k))),
      ...[0, 1, 2].map((i): [string, () => void] => [
        'v·' + i,
        () => {
          treeModel(i)
          shrubGeometry(i)
        },
      ]),
      ['hojas', () => up(foliageMaterial().mat.map!)],
      [
        'cielo·' + sky,
        () =>
          void warmSky(sky).then((s) => {
            if (s) {
              up(s.bg)
              up(s.hdr)
            }
          }),
      ],
    ]
    const left = jobs.filter(([k]) => !done.has(k))
    let id = 0
    const next = () => {
      if (!left.length) return
      if (!gate.busy) {
        const [k, run] = left.shift()!
        done.add(k)
        run()
      }
      id = idle(next)
    }
    const t = window.setTimeout(() => {
      id = idle(next)
    }, 700)
    return () => {
      window.clearTimeout(t)
      stop(id)
    }
  }, [gl, sky])
  return null
}
