import { useState } from 'react'
import { GENERAL } from '../warnings/general'

/** Top-left: approval risks no location check can settle. Collapsed to a badge by default. */
export function WarningsDock() {
  const [open, setOpen] = useState(false)
  return (
    <div className="dock" data-ui="general-warnings">
      <button className="badge" data-ui="general-warnings/badge" onClick={() => setOpen(!open)}>
        ⚠ {GENERAL.length} general risks {open ? '–' : '+'}
      </button>
      {open && (
        <div className="panel">
          <p className="note">Check these on site for every planter. The site data can’t show them.</p>
          <ul className="risks">
            {GENERAL.map((g) => (
              <li key={g.key} data-ui={`general-warnings/${g.key}`}>
                <b>{g.title}</b>
                <span>{g.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
