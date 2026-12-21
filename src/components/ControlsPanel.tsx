import { useMemo } from 'react'
import { focusOn } from '../site/focus'
import { site } from '../site/site'
import { WIDTH_KEY } from '../scene/SiteLayers'
import { planterSize, useDesignStore, type Layer } from '../state/useDesignStore'
import { useWarnings } from '../warnings/useWarnings'

const LAYERS: [Layer, string][] = [
  ['buildings', 'buildings'],
  ['objects', 'street objects'],
  ['cars', 'parking (weekday 1 pm)'],
  ['widths', 'sidewalk width'],
]

export function ControlsPanel() {
  const { tool, setTool, layers, toggleLayer, planters, selected, select, past, future, undo, redo } = useDesignStore()
  const warnings = useWarnings()
  const focus = useDesignStore((s) => s.focus)
  const f = useMemo(() => focusOn(focus), [focus])
  return (
    <div className="panel" data-ui="controls">
      <h1 style={{ marginBottom: '0.3rem' }}>{f?.address.toLowerCase() ?? site.name}</h1>
      {f && (
        <p className="note" data-ui="controls/property" style={{ marginBottom: "1.25rem" }}>
          {Math.round(f.length)} ft frontage · sidewalk ≈ {Math.round(f.sidewalk * 10) / 10} ft
        </p>
      )}
      <section data-ui="controls/tool">
        <h4>tool</h4>
        <div className="seg">
          <button className={tool === 'draw' ? 'on' : ''} onClick={() => setTool('draw')}>draw · move</button>
          <button className={tool === 'erase' ? 'on' : ''} onClick={() => setTool('erase')}>erase</button>
          <button className={tool === 'bench' ? 'on' : ''} onClick={() => setTool('bench')}>bench</button>
        </div>
        <div className="seg" style={{ marginTop: '0.4rem' }} data-ui="controls/marks">
          <button className={tool === 'door' ? 'on' : ''} onClick={() => setTool('door')}>door</button>
          <button className={tool === 'cellar' ? 'on' : ''} onClick={() => setTool('cellar')}>cellar door</button>
        </div>
        <div className="seg" style={{ marginTop: '0.4rem' }} data-ui="controls/history">
          <button disabled={!past.length} onClick={undo} title="cmd/ctrl Z">undo</button>
          <button disabled={!future.length} onClick={redo} title="cmd/ctrl shift Z">redo</button>
        </div>
        <p className="note">
          {tool === 'draw'
            ? 'Drag inside a box to draw; drag a planter to move it; drag anywhere else to pan. The boxes show where DOT siting rules leave room, along the curb and along the building, and update as you draw; dots are a 1 ft grid; planters snap to 6 in. One piece is at most 15 ft. The cells marked + beside the selected planter are where it can grow: drag from one to add cells (an L, S or T).'
            : tool === 'erase'
              ? 'Click a planter cell to remove it. A cell taken from the middle leaves two pieces 3 ft apart. Click a door or cellar door to remove it. Drag to pan.'
              : tool === 'bench'
                ? 'Hover a planter wall to see a 3 ft metal bench module there (red where it doesn’t fit); click to add it, click a bench to remove it. A bench counts as part of the planter: it keeps out of the clear path and clearances, and counts toward the 15 ft.'
              : tool === 'door'
                ? 'Click a facade to place a 3 ft door there. Planters keep 5 ft from it.'
                : 'Click a facade to place a cellar door there (4 ft along it, 5 ft out). Planters keep 3 ft from it.'}{' '}
          Hover a building or object for its data. Right-drag turns the view; scroll zooms.
        </p>
      </section>
      <section data-ui="controls/layers">
        <h4>layers</h4>
        {LAYERS.map(([k, label]) => (
          <label key={k} className="row">
            <input type="checkbox" checked={layers[k]} onChange={() => toggleLayer(k)} /> {label}
          </label>
        ))}
        {layers.widths && (
          <div className="legend">
            {WIDTH_KEY.map((k) => (
              <div className="key" key={k.label}>
                <span className="sw sq" style={{ background: k.color }} /> {k.label}
              </div>
            ))}
          </div>
        )}
      </section>
      <section data-ui="controls/planters">
        <h4>planters</h4>
        {planters.length === 0 ? (
          <p className="note">None yet.</p>
        ) : (
          <ul className="near">
            {planters.map((p) => {
              const { along, across } = planterSize(p)
              const n = warnings.get(p.id)?.length ?? 0
              return (
                <li key={p.id}>
                  <button className={p.id === selected ? 'on' : ''} onClick={() => select(p.id)}>
                    <span>{p.id} · {along} × {across} ft</span>
                    <span className={n ? 'warn' : 'n'}>{n ? `⚠ ${n}` : 'no flags'}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
