import { FolderOpen, Home as HomeIcon, Moon, PencilRuler, Plus, Sun } from 'lucide-react'
import { useEffect } from 'react'
import { Editor } from './components/Editor'
import { Home } from './components/Home'
import { Wizard } from './components/Wizard'
import { onNavPop, syncNav } from './lib/nav'
import { useStore } from './store'

function Sidebar() {
  const screen = useStore((s) => s.screen)
  const theme = useStore((s) => s.theme)
  const project = useStore((s) => s.project)
  const { go, setTheme, closeProject } = useStore.getState()
  return (
    <nav className="sidebar">
      <button className="logo" onClick={() => (project ? closeProject() : go('home'))} title="Habita">
        <svg viewBox="0 0 32 32" width="26" height="26">
          <path
            d="M6 25V12l10-6 10 6v13M12.5 25v-8h7v8"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <div className="side-nav">
        <button className={screen === 'home' ? 'on' : ''} onClick={() => (project ? closeProject() : go('home'))}>
          <HomeIcon size={21} />
          <span>Inicio</span>
        </button>
        <button
          className={screen === 'wizard' ? 'on' : ''}
          onClick={() => {
            if (project) void useStore.getState().saveNow()
            go('wizard')
          }}
        >
          <Plus size={21} />
          <span>Nuevo</span>
        </button>
        {project && (
          <button className={screen === 'editor' ? 'on' : ''} onClick={() => go('editor')}>
            <PencilRuler size={21} />
            <span>Editor</span>
          </button>
        )}
        {!project && (
          <button
            onClick={() => {
              go('home')
              setTimeout(() => document.getElementById('proyectos')?.scrollIntoView({ behavior: 'smooth' }), 50)
            }}
          >
            <FolderOpen size={21} />
            <span>Proyectos</span>
          </button>
        )}
      </div>
      <button
        className="theme-btn"
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        title={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
      >
        {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
      </button>
    </nav>
  )
}

function Toast() {
  const toast = useStore((s) => s.toast)
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => useStore.setState({ toast: null }), toast.bad ? 9000 : 3800)
    return () => clearTimeout(t)
  }, [toast])
  if (!toast) return null
  return (
    <div className={`toast ${toast.bad ? 'bad' : ''}`} key={toast.n} role={toast.bad ? 'alert' : 'status'}>
      {toast.msg}
    </div>
  )
}

export function App() {
  const theme = useStore((s) => s.theme)
  const screen = useStore((s) => s.screen)
  const project = useStore((s) => s.project)
  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  // el asistente registra sus propios pasos; aquí solo inicio y editor
  const pid = project?.id
  useEffect(() => {
    if (screen === 'home') syncNav({ screen: 'home' })
    else if (screen === 'editor' && pid) syncNav({ screen: 'editor', pid })
  }, [screen, pid])
  useEffect(
    () =>
      onNavPop((s) => {
        const st = useStore.getState()
        if (s.screen === 'editor') {
          if (st.project?.id === s.pid) return st.go('editor')
          const p = st.projects.find((x) => x.id === s.pid)
          if (p) st.openProject(p)
          else if (st.project) st.closeProject()
          else st.go('home')
        } else {
          // igual que la barra lateral: «Nuevo» conserva el proyecto abierto, «Inicio» lo guarda y lo cierra
          if (s.screen === 'wizard') {
            if (st.project) void st.saveNow()
            st.go('wizard')
          } else if (st.project) st.closeProject()
          else st.go('home')
        }
      }),
    [],
  )
  return (
    <div className="app">
      <Sidebar />
      {screen === 'home' && <Home />}
      {screen === 'wizard' && <Wizard />}
      {screen === 'editor' && project && <Editor />}
      <Toast />
    </div>
  )
}
