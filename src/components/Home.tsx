import { ArrowRight, BedDouble, Building2, FileImage, PencilRuler, Trash2, Upload } from 'lucide-react'
import { useMemo, useRef } from 'react'
import { detectRooms } from '../engine'
import { demoProject, newProject } from '../lib/builders'
import { fmtArea, uid } from '../lib/geo'
import { useStore } from '../store'
import type { Project } from '../types'
import { PlanArt } from './PlanArt'
import { startWizard, type Flow } from './Wizard'

function Card({ p }: { p: Project }) {
  const rooms = useMemo(() => detectRooms(p.plan), [p.plan])
  const { openProject, deleteProject } = useStore.getState()
  const area = rooms.reduce((s, r) => s + r.area, 0)
  return (
    <article className="proj-card" onClick={() => openProject(p)}>
      <div className="art">
        {p.plan.walls.length ? <PlanArt plan={p.plan} rooms={rooms} /> : <span className="muted">Lienzo vacío</span>}
      </div>
      <footer>
        <div>
          <b>{p.name}</b>
          <span>
            {rooms.length ? `${fmtArea(area)} · ${rooms.length} ${rooms.length === 1 ? 'espacio' : 'espacios'}` : 'Sin muros'} ·{' '}
            {new Date(p.updatedAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}
          </span>
        </div>
        <button
          className="icon-btn"
          title="Eliminar proyecto"
          onClick={(e) => {
            e.stopPropagation()
            if (window.confirm(`¿Eliminar «${p.name}»? No se puede deshacer.`)) deleteProject(p.id)
          }}
        >
          <Trash2 size={16} />
        </button>
      </footer>
    </article>
  )
}

export function Home() {
  const projects = useStore((s) => s.projects)
  const { go, openProject, notify } = useStore.getState()
  const file = useRef<HTMLInputElement>(null)
  const starts = [
    { id: 'room' as Flow, icon: <BedDouble size={22} />, t: 'Un cuarto', d: 'Dame medidas y usos; te propongo cómo acomodarlo.' },
    {
      id: 'house' as Flow,
      icon: <Building2 size={22} />,
      t: 'Una casa desde cero',
      d: 'Terreno, recámaras y baños: genero la distribución.',
    },
    {
      id: 'plan' as Flow,
      icon: <FileImage size={22} />,
      t: 'Desde un plano o dibujo',
      d: 'Sube la imagen; detecto los muros o los calcas.',
    },
    { id: 'blank' as Flow, icon: <PencilRuler size={22} />, t: 'Dibujar mi plano', d: 'Lienzo en blanco con muros, puertas y ventanas.' },
  ]
  return (
    <main className="home">
      <section className="hero">
        <p className="eyebrow">Habita</p>
        <h1>Prueba tu espacio antes de mover un solo mueble.</h1>
        <p className="lead">Pasa de medidas, un plano o un dibujo a un modelo 3D que puedes reacomodar, recorrer por dentro y calificar.</p>
        <div className="hero-cta">
          <button
            className="btn primary big"
            onClick={() => {
              startWizard(null)
              go('wizard')
            }}
          >
            Nuevo proyecto
            <ArrowRight size={18} />
          </button>
          <button
            className="btn ghost big"
            onClick={() => {
              const p = demoProject()
              if (p) openProject(p)
              else notify('No se pudo crear la muestra.')
            }}
          >
            Ver una casa de muestra
          </button>
        </div>
      </section>
      <section className="starts">
        {starts.map((s) => (
          <button
            key={s.t}
            className="start-card panel"
            onClick={() => {
              if (s.id === 'blank') {
                openProject(newProject('blank', 'Proyecto nuevo', { walls: [], openings: [], items: [], labels: [] }))
                useStore.getState().setView('plan')
                useStore.getState().setTool('room')
                return
              }
              startWizard(s.id)
              go('wizard')
            }}
          >
            <i>{s.icon}</i>
            <b>{s.t}</b>
            <span>{s.d}</span>
          </button>
        ))}
      </section>
      <section className="projects" id="proyectos">
        <header>
          <h2>Tus proyectos</h2>
          <input
            ref={file}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              try {
                const p = JSON.parse(await f.text()) as Project
                if (!p.plan || !Array.isArray(p.plan.walls)) throw new Error('formato')
                openProject({ ...newProject(p.kind ?? 'blank', p.name ?? 'Importado', p.plan), ...p, id: uid('p'), updatedAt: Date.now() })
              } catch {
                notify('Ese archivo no es un proyecto de Habita.')
              }
            }}
          />
          <button className="btn ghost" onClick={() => file.current?.click()}>
            <Upload size={15} />
            Importar
          </button>
        </header>
        {projects.length ? (
          <div className="proj-grid">
            {projects.map((p) => (
              <Card key={p.id} p={p} />
            ))}
          </div>
        ) : (
          <div className="empty panel">
            <p>Todavía no tienes proyectos. Se guardan solos en este navegador.</p>
            <button className="btn soft" onClick={() => go('wizard')}>
              Crear el primero
            </button>
          </div>
        )}
      </section>
    </main>
  )
}
