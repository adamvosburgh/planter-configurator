// Dev-only feedback tool. Press C (or the button) to enter comment mode, click any panel,
// control, building, object, or planter, and type a note. Notes are saved to
// utilities/ui-comments.json by the dev server (vite.config.ts), with numbered pins on screen.
// App.tsx loads this only when import.meta.env.DEV, so it is not in the production build.
import { useEffect, useRef, useState } from 'react'
import { bridge } from '../scene/bridge'
import { useDesignStore } from '../state/useDesignStore'

type Anchor =
  | { kind: 'ui'; id: string }
  | { kind: '3d'; id: string; point: [number, number, number] }
  | { kind: 'screen'; x: number; y: number } // fraction of the window

interface Comment {
  n: number
  anchor: Anchor
  text: string
  status: 'open' | 'resolved'
  created: string
}

const API = '/__comments'

async function call(method: string, body?: unknown): Promise<Comment[]> {
  const r = await fetch(API, { method, body: body ? JSON.stringify(body) : undefined })
  return r.json()
}

function anchorAt(e: MouseEvent): Anchor {
  const el = e.target as HTMLElement
  if (el.closest('canvas')) {
    const hit = bridge.pick?.(e.clientX, e.clientY)
    if (hit) return { kind: '3d', ...hit }
  }
  const ui = el.closest<HTMLElement>('[data-ui]')
  if (ui) return { kind: 'ui', id: ui.dataset.ui! }
  return { kind: 'screen', x: e.clientX / window.innerWidth, y: e.clientY / window.innerHeight }
}

function screenPos(a: Anchor): { x: number; y: number } | null {
  if (a.kind === 'screen') return { x: a.x * window.innerWidth, y: a.y * window.innerHeight }
  if (a.kind === '3d') return bridge.project?.(a.point) ?? null
  const el = document.querySelector(`[data-ui="${CSS.escape(a.id)}"]`)
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: r.right - 4, y: r.top + 4 }
}

const label = (a: Anchor) => (a.kind === 'screen' ? 'screen' : a.id)

export default function CommentLayer() {
  const [on, setOn] = useState(false)
  const [list, setList] = useState<Comment[]>([])
  const [showResolved, setShowResolved] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [draft, setDraft] = useState<{ anchor: Anchor; x: number; y: number } | null>(null)
  const [text, setText] = useState('')
  const pins = useRef(new Map<number, HTMLElement>())

  useEffect(() => {
    call('GET').then(setList)
  }, [])

  // C toggles comment mode (not while typing).
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return
      if (e.key === 'c' && !e.metaKey && !e.ctrlKey) setOn((v) => !v)
      if (e.key === 'Escape') {
        setDraft(null)
        setOn(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  // In comment mode, a click anywhere outside the comment UI places a note instead of acting.
  useEffect(() => {
    if (!on) return
    const block = (e: Event) => {
      if ((e.target as HTMLElement).closest('.cm-ui')) return
      e.preventDefault()
      e.stopPropagation()
    }
    const click = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('.cm-ui')) return
      block(e)
      setDraft({ anchor: anchorAt(e), x: e.clientX, y: e.clientY })
      setText('')
    }
    document.addEventListener('pointerdown', block, true)
    document.addEventListener('mousedown', block, true)
    document.addEventListener('click', click, true)
    document.body.classList.add('commenting')
    return () => {
      document.removeEventListener('pointerdown', block, true)
      document.removeEventListener('mousedown', block, true)
      document.removeEventListener('click', click, true)
      document.body.classList.remove('commenting')
    }
  }, [on])

  // Keep pins on their anchors as the view and panels move.
  useEffect(() => {
    let raf = 0
    const tick = () => {
      for (const c of list) {
        const el = pins.current.get(c.n)
        if (!el) continue
        const p = screenPos(c.anchor)
        el.style.display = p ? '' : 'none'
        if (p) el.style.transform = `translate(${p.x}px, ${p.y}px)`
      }
      raf = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(raf)
  }, [list])

  const save = async () => {
    if (!draft || !text.trim()) return setDraft(null)
    const s = useDesignStore.getState()
    const state = { view: bridge.view?.(), selected: s.selected, planters: s.planters.length, tool: s.tool, layers: s.layers }
    setList(await call('POST', { anchor: draft.anchor, text: text.trim(), state }))
    setDraft(null)
  }
  const setStatus = async (n: number, status: Comment['status']) => setList(await call('PATCH', { n, status }))

  const shown = list.filter((c) => showResolved || c.status === 'open')
  const open = list.filter((c) => c.status === 'open').length

  return (
    <>
      {shown.map((c) => (
        <div
          key={c.n}
          className={`cm-ui cm-pin ${c.status}`}
          ref={(el) => {
            if (el) pins.current.set(c.n, el)
            else pins.current.delete(c.n)
          }}
          title={c.text}
        >
          {c.n}
        </div>
      ))}

      {draft && (
        <div className="cm-ui cm-draft" style={{ left: Math.min(draft.x, window.innerWidth - 280), top: Math.min(draft.y, window.innerHeight - 140) }}>
          <div className="dim">on {label(draft.anchor)}</div>
          <textarea
            autoFocus
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                save()
              }
              if (e.key === 'Escape') setDraft(null)
            }}
            placeholder="Comment (enter saves, shift-enter new line)"
          />
        </div>
      )}

      <div className="cm-ui cm-list">
        <div className="cm-head">
          <button className={on ? 'on' : ''} onClick={() => setOn(!on)}>
            {on ? 'commenting: click to place (esc)' : 'comment (C)'}
          </button>
          <button onClick={() => setListOpen(!listOpen)}>
            {open} open {listOpen ? '–' : '+'}
          </button>
        </div>
        {listOpen && shown.length > 0 && (
          <ul>
            {shown.map((c) => (
              <li key={c.n} className={c.status}>
                <span className="cm-n">{c.n}</span>
                <span className="cm-text">
                  {c.text}
                  <span className="dim"> · {label(c.anchor)}</span>
                </span>
                <button onClick={() => setStatus(c.n, c.status === 'open' ? 'resolved' : 'open')}>
                  {c.status === 'open' ? 'resolve' : 'reopen'}
                </button>
              </li>
            ))}
          </ul>
        )}
        {listOpen && list.length > open && (
          <label className="row">
            <input type="checkbox" checked={showResolved} onChange={() => setShowResolved(!showResolved)} /> show resolved
          </label>
        )}
      </div>
    </>
  )
}
