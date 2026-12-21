// General warnings: approval risks the site data can't check, so they apply to every planter.
// From the DOT Permanent Planter Guidelines (2019), via the vault's Planter Constraints note.
export interface GeneralWarning {
  key: string
  title: string
  text: string
}

export const GENERAL: GeneralWarning[] = [
  { key: 'entrances', title: 'Building entrances', text: 'Keep 5 ft from a principal entrance. Entrances and exits are not mapped.' },
  { key: 'cellar', title: 'Cellar doors, areaways, grates', text: '3 ft from cellar doors, areaways, sidewalk grates, utility covers, and transformer vaults; confirm cellar access with the owner. Not mapped.' },
  { key: 'vaults', title: 'Sidewalk vaults', text: 'Vaults may sit under the sidewalk. Design for a 600 psf live load. Not mapped.' },
  { key: 'fire', title: 'Fire escapes', text: 'Not under a fire escape, and 5 ft from where its ladder lands. Not mapped.' },
  { key: 'corners', title: 'Crosswalks and corners', text: 'The grid stays out of the corner quadrant and 10 ft past it, worked out from lot lines,. Crosswalks and stop bars are drawn from the street centerline, not surveyed. Driveways (10 ft) are not mapped: check them.' },
  { key: 'signs', title: 'Street signs', text: '3 ft from sign poles (10 ft from wayfinding signs). Sign locations in the DOT data are approximate, so they aren’t shown.' },
  { key: 'other', title: 'Lights, mailboxes, newsstands', text: '4 ft from street lights and mailboxes; 15 ft from newsstands. Not in this data.' },
  { key: 'busstop', title: 'Bus stops', text: '15 ft along the whole stop, not just the shelter. The stop’s length isn’t mapped.' },
  { key: 'cafes', title: 'Sidewalk cafés', text: '15 ft from a café. Licenses are known by lot; the café’s footprint is not.' },
  { key: 'vendors', title: 'Street vendors', text: 'Don’t displace legally operating vendors.' },
  { key: 'art', title: 'Public art', text: 'Within 75 ft of artwork needs Public Design Commission review.' },
  { key: 'trees', title: 'Street-tree first', text: 'Planters are allowed only where the sidewalk can’t take a street tree or in-ground planting.' },
]
