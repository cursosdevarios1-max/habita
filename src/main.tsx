import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { loadEngine } from './engine'
import { loadProjects } from './lib/db'
import { startDiag } from './lib/diag'
import './styles.css'

const root = createRoot(document.getElementById('root')!)

startDiag()
Promise.all([loadProjects(), loadEngine()])
  .then(async ([projects]) => {
    const [{ App }, { useStore }] = await Promise.all([import('./App'), import('./store')])
    useStore.setState({ projects })
    return App
  })
  .then((App) =>
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  )
  .catch((e) => {
    console.error(e)
    root.render(
      <div className="boot-error">
        No se pudo cargar el motor de Habita. Ejecuta <code>bun run engine</code> y recarga.
      </div>,
    )
  })
