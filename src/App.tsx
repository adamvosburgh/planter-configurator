import { lazy, Suspense, useEffect } from 'react'
import { ControlsPanel } from './components/ControlsPanel'
import { DimLabels } from './components/DimLabels'
import { HoverTip } from './components/HoverTip'
import { Markers } from './components/Markers'
import { PlanterCard } from './components/PlanterCard'
import { WarningsDock } from './components/WarningsDock'
import { Scene } from './scene/Scene'
import { useDesignStore } from './state/useDesignStore'

// Dev-only feedback tool; the production build drops it (import.meta.env.DEV is false there).
const CommentLayer = import.meta.env.DEV ? lazy(() => import('./comments/CommentLayer')) : null

export default function App() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return
      const { selected, remove, select, undo, redo } = useDesignStore.getState()
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        return e.shiftKey ? redo() : undo()
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'y') return redo()
      if (selected && (e.key === 'Backspace' || e.key === 'Delete')) remove(selected)
      if (e.key === 'Escape') select(null)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  return (
    <>
      <div className="stage" data-ui="scene">
        <Scene />
      </div>
      <div className="layer overlay">
        <DimLabels />
        <Markers />
      </div>
      <WarningsDock />
      <div className="rightcol">
        <ControlsPanel />
        <PlanterCard />
      </div>
      <HoverTip />
      {CommentLayer && (
        <Suspense fallback={null}>
          <CommentLayer />
        </Suspense>
      )}
    </>
  )
}
