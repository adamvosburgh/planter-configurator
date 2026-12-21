import type { Site, XY } from './types'
import siteUrl from '../../data/production/site/broadway-e13.json?url'
import signsUrl from '../../data/production/site/broadway-e13-signs.json?url'
import streetsUrl from '../../data/production/site/broadway-e13-streets.json?url'
import gratesUrl from '../../data/production/site/broadway-e13-grates.json?url'
import busUrl from '../../data/production/site/broadway-e13-bus.json?url'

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

/** Subway ventilation grates and emergency exits, rings in site feet (data/processing/08_grates.py). */
export interface Grates {
  grates: [number, number][][]
  exits: [number, number][][]
}

/** Bus stop zones: [x0, y0, x1, y1], from the block's upstream end to the last sign, off the curb (09_bus_stops.py). */
/** Bus stops (data/processing/09_bus_stops.py): the curb zone and the signs, out in the roadway. */
export type BusStops = { zone: [number, number, number, number]; signs: XY[] }[]

// Loaded once in main.tsx before the app renders.
export let site: Site
export let signs: Signs
export let markings: Markings
export let grates: Grates
export let busStops: BusStops

export async function loadSite() {
  ;[site, signs, markings, grates, busStops] = await Promise.all(
    [siteUrl, signsUrl, streetsUrl, gratesUrl, busUrl].map((u) => fetch(u).then((r) => r.json())),
  )
}
