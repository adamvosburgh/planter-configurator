import { useMemo } from 'react'
import { focusOn } from '../site/focus'
import { site } from '../site/site'
import { WIDTH_KEY } from '../scene/SiteLayers'
import { planterSize, useDesignStore, type Layer } from '../state/useDesignStore'
import { useWarnings } from '../warnings/useWarnings'

const LAYERS: [Layer, string][] = [
  ['buildings', 'buildings'],
  ['objects', 'street objects'],
  ['widths', 'sidewalk width'],
]

export function ControlsPanel() {
  const { tool, setTool, layers, toggleLayer, planters, selected, select } = useDesignStore()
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
          <button className={tool === 'draw' ? 'on' : ''} onClick={() => setTool('draw')}>draw planter</button>
          <button className={tool === 'pan' ? 'on' : ''} onClick={() => setTool('pan')}>pan · inspect</button>
        </div>
        <p className="note">
          {tool === 'draw'
            ? 'Drag on a sidewalk. Cells snap to a 3 ft grid that starts 18 in. back from the nearest curb.'
            : 'Drag to pan. Hover a building or object for its data.'}{' '}
          Right-drag turns the view; scroll zooms.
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
                <span className="sw" style={{ background: k.color }} /> {k.label}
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
