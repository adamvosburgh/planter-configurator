import { site } from '../site/site'
import { useDesignStore } from '../state/useDesignStore'

/** Data for the building or street object under the cursor (pan mode). */
export function HoverTip() {
  const hover = useDesignStore((s) => s.hover)
  if (!hover) return null
  let title = ''
  let rows: [string, string][] = []
  if (hover.kind === 'object') {
    const o = site.objects[hover.index]
    if (!o) return null
    title = site.objectTypes[o.type]?.label ?? o.type
    rows = Object.entries(o.attrs).map(([k, v]) => [k, Array.isArray(v) ? v.join('; ') : v])
  } else {
    const b = site.buildings[hover.index]
    if (!b) return null
    const lot = site.lots[b.bbl] ?? {}
    title = lot.address ?? `BIN ${b.bin}`
    rows = [
      ['height', `${Math.round(b.h)} ft`],
      ['floors', lot.floors ?? '–'],
      ['retail', lot.retailArea ? `${lot.retailArea.toLocaleString()} sf` : 'none listed'],
      ...(lot.dining ? [['café license', lot.dining.join(', ').toLowerCase()] as [string, string]] : []),
      ['bbl', b.bbl],
    ]
  }
  return (
    <div className="tip" style={{ left: hover.x + 14, top: hover.y + 14 }} data-ui="hover-card">
      <div className="val">{title}</div>
      {rows.map(([k, v]) => (
        <div key={k}>
          <span className="dim">{k}</span> {v}
        </div>
      ))}
    </div>
  )
}
