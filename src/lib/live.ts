// Lo que el render final necesita saber de la escena en vivo sin pasar por React.
import type { RootState } from '@react-three/fiber'
import type { Sky } from './ph'

/** entorno generado: cúpula en degradado [cenit, medio, horizonte, suelo] y paneles de luz que miran al centro */
export type EnvSpec = {
  cols: readonly string[]
  k: number
  panels: { color: string; power: number; pos: [number, number, number]; w: number; h: number }[]
}

export type LiveEnv = {
  /** cielo fotografiado, si está cargado; si no, se usa `spec` */
  real: Sky | null
  spec: EnvSpec
  /** giro del cielo real alrededor de Y, en radianes, igual que la cúpula de la escena */
  turn: number
  intensity: number
  /** cuánto pesa el cielo real como fondo visible */
  bgGain: number
  /** hay cielo de fondo; sin él la maqueta va sobre el color del estudio */
  sky: boolean
  dark: boolean
}

export const live: { get: (() => RootState) | null; env: LiveEnv | null } = { get: null, env: null }
