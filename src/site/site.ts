import type { Site } from './types'
import siteUrl from '../../data/production/site/broadway-e13.json?url'
import signsUrl from '../../data/production/site/broadway-e13-signs.json?url'
import streetsUrl from '../../data/production/site/broadway-e13-streets.json?url'

/** Parking signs that keep the curb clear at one moment (data/processing/06_parking_signs.py). */
export interface Signs {
  moment: string
  signs: [number, number, 'no' | 'bus'][] // x, y in site feet (out in the roadway), kind
}

/** Road markings as filled rings, site feet (data/processing/07_street_markings.py). */
export interface Markings {
  white: [number, number][][]
  yellow: [number, number][][]
}

// Loaded once in main.tsx before the app renders.
export let site: Site
export let signs: Signs
export let markings: Markings

export async function loadSite() {
  ;[site, signs, markings] = await Promise.all([siteUrl, signsUrl, streetsUrl].map((u) => fetch(u).then((r) => r.json())))
}
