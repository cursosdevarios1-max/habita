/** Historial del navegador: los botones atrás/adelante cambian de pantalla y de paso del asistente. */
export type NavState = { screen: 'home' | 'wizard' | 'editor'; pid?: string; flow?: string | null; step?: number }

let popping = false

const same = (a: NavState | null, b: NavState) =>
  !!a &&
  a.screen === b.screen &&
  (a.pid ?? '') === (b.pid ?? '') &&
  (a.flow ?? null) === (b.flow ?? null) &&
  (a.step ?? 0) === (b.step ?? 0)

/** Registra el estado actual; mientras se atiende un atrás/adelante solo corrige la entrada, sin apilar otra. */
export function syncNav(next: NavState) {
  const cur = history.state as NavState | null
  if (same(cur, next)) return
  if (popping || !cur) history.replaceState(next, '')
  else history.pushState(next, '')
}

export function onNavPop(fn: (s: NavState) => void) {
  const h = (e: PopStateEvent) => {
    popping = true
    fn((e.state as NavState | null) ?? { screen: 'home' })
    setTimeout(() => {
      popping = false
    }, 0)
  }
  window.addEventListener('popstate', h)
  return () => window.removeEventListener('popstate', h)
}
