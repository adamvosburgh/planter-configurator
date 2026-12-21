import { useState } from 'react'
import { anchorRef, to3 } from '../scene/bridge'
import { DIM_H, useDims } from '../scene/Dims'
import { CURB } from '../scene/SiteLayers'
import { GUIDELINES_PDF } from '../site/dims'

/** Labels for the dims of the planter being drawn or selected. Hovering one shows the DOT rule it
 * measures against; clicking opens the guidelines PDF at that page (comment 7). */
export function DimLabels() {
  const dims = useDims()
  const [tip, setTip] = useState<{ key: string; x: number; y: number } | null>(null)
  const hovered = tip && dims.find((d) => d.key === tip.key)
  return (
    <>
      {dims.map((d) => (
        <div key={d.key} className="dimlabel" data-ui={`dim:${d.key}`} ref={anchorRef(to3((d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2, d.za === undefined ? DIM_H : CURB + ((d.za + (d.zb ?? d.za)) / 2)))}>
          <span
            className={d.rule ? 'cited' : undefined}
            onPointerMove={d.rule ? (e) => setTip({ key: d.key, x: e.clientX, y: e.clientY }) : undefined}
            onPointerLeave={() => setTip(null)}
            onClick={d.rule ? () => window.open(`${GUIDELINES_PDF}#page=${d.rule!.page}`, '_blank', 'noopener') : undefined}
          >
            {d.label}
          </span>
        </div>
      ))}
      {tip && hovered?.rule && (
        <div className="tip" style={{ left: tip.x + 14, top: tip.y + 14 }} data-ui="dim-tip">
          <div className="val">{hovered.rule.need}</div>
          <div>{hovered.rule.text}</div>
          <div className="dim">DOT Permanent Planter Guidelines, p.{hovered.rule.page}. Click to open.</div>
        </div>
      )}
    </>
  )
}
