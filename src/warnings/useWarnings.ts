import { useDesignStore, type Planter } from '../state/useDesignStore'
import { planterWarnings, type Warning } from './rules'

// Warnings depend only on the planter list, so they are worked out once per change.
let cache: { key: Planter[] | null; val: Map<string, Warning[]> } = { key: null, val: new Map() }

export function warningsFor(planters: Planter[]) {
  if (cache.key !== planters) cache = { key: planters, val: new Map(planters.map((p) => [p.id, planterWarnings(p, planters)])) }
  return cache.val
}

export const useWarnings = () => warningsFor(useDesignStore((s) => s.planters))
