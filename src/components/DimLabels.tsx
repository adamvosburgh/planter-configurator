import { anchorRef, to3 } from '../scene/bridge'
import { DIM_H, useDims } from '../scene/Dims'

/** Labels for the dims of the planter being drawn or selected. */
export function DimLabels() {
  const dims = useDims()
  return (
    <>
      {dims.map((d) => (
        <div key={d.key} className="dimlabel" data-ui={`dim:${d.key}`} ref={anchorRef(to3((d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2, DIM_H))}>
          <span>{d.label}</span>
        </div>
      ))}
    </>
  )
}
