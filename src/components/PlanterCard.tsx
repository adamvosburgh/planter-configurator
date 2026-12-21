import { planterSize, useDesignStore } from '../state/useDesignStore'
import { soilCf } from '../site/tree'
import { planterWidth } from '../warnings/rules'
import { useWarnings } from '../warnings/useWarnings'

/** The selected planter: size, sidewalk width, and its location-tied approval risks. */
export function PlanterCard() {
  const { planters, selected, remove, setLight } = useDesignStore()
  const warnings = useWarnings()
  const p = planters.find((q) => q.id === selected)
  if (!p) return null
  const { along, across } = planterSize(p)
  const list = warnings.get(p.id) ?? []
  return (
    <div className="panel card" data-ui="planter-card">
      <h4>planter {p.id}</h4>
      <div className="row">{along} ft along the curb × {across} ft across × 3 ft high</div>
      <div className="row">{soilCf(p)} cf of soil</div>
      <div className="row">sidewalk ≈ {Math.round(planterWidth(p) * 10) / 10} ft wide</div>
      {!!p.benches?.length && (
        <div className="row">
          bench: {p.benches.length} × 3 ft metal module{p.benches.length > 1 ? 's' : ''}
        </div>
      )}
      <label className="row" data-ui="planter-card/light">
        <input type="checkbox" checked={!!p.light} onChange={(e) => setLight(p.id, e.target.checked)} /> uplight at the tree
      </label>
      <section data-ui="planter-card/warnings">
        <h4 className={list.length ? 'warn' : ''}>{list.length ? `⚠ ${list.length} approval risks` : 'no location flags'}</h4>
        <ul className="risks">
          {list.map((w) => (
            <li key={w.key} className="warn">{w.text}</li>
          ))}
        </ul>
      </section>
      <button data-ui="planter-card/delete" onClick={() => remove(p.id)}>delete (⌫)</button>
    </div>
  )
}
