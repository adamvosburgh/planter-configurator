import { useMemo } from 'react'
import { focusOn } from '../site/focus'
import { corridorLines } from '../site/lines'
import { useDesignStore } from '../state/useDesignStore'

/** Curb lines on the focus property's street (memoized on the focus). */
export function useCorridorLines() {
  const focus = useDesignStore((s) => s.focus)
  return useMemo(() => {
    const f = focusOn(focus)
    return f ? corridorLines(f) : []
  }, [focus])
}
