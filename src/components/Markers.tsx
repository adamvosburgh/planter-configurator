import { anchorRef, to3 } from '../scene/bridge'
import { PLANTER_H } from '../scene/Planters'
import { CURB } from '../scene/SiteLayers'
import { cells, useDesignStore } from '../state/useDesignStore'
import { useWarnings } from '../warnings/useWarnings'

/** A warning count floating over each planter that has object-level flags. */
export function Markers() {
  const planters = useDesignStore((s) => s.planters)
  const select = useDesignStore((s) => s.select)
  const moving = useDesignStore((s) => s.moving)
  const warnings = useWarnings()
  return (
    <>
      {planters.map((p) => {
        const n = warnings.get(p.id)?.length ?? 0
        if (!n || p.id === moving) return null
        const cs = cells(p)
        const x = cs.reduce((a, c) => a + c.c[0], 0) / cs.length
        const y = cs.reduce((a, c) => a + c.c[1], 0) / cs.length
        return (
          <button key={p.id} className="marker" data-ui={`marker:${p.id}`} ref={anchorRef(to3(x, y, CURB + PLANTER_H + 1))} onClick={() => select(p.id)}>
            ⚠ {n}
          </button>
        )
      })}
    </>
  )
}
