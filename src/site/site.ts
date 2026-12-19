import type { Site } from './types'
import siteUrl from '../../data/production/site/broadway-e13.json?url'

// Loaded once in main.tsx before the app renders.
export let site: Site

export async function loadSite() {
  site = await (await fetch(siteUrl)).json()
}
