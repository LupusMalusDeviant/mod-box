// Schema 1 von edges.json, so streng wie das Pane es liest (hooks/blueprint.ts, parseEdgesFile):
// was hier durchgeht, liest das Pane, und was das Pane abweist, meldet --check.
const KINDS = ['build', 'type', 'runtime', 'http', 'cross']
const ROLES = ['domain', 'contract', 'cross']
const MAX_VIA = 5
const MAX_LISTED = 200

const isRecord = value => typeof value === 'object' && value !== null && !Array.isArray(value)
const isTexts = value => Array.isArray(value) && value.every(one => typeof one === 'string')

// null, wenn der Wert Schema 1 entspricht, sonst die erste Abweichung als kurzer Text.
export const schemaError = file => {
  if (!isRecord(file)) return 'kein Objekt'
  if (file.schema !== 1) return 'schema ist nicht 1'
  if (typeof file.generator !== 'string') return 'generator fehlt oder ist kein Text'
  if (file.commit !== null && typeof file.commit !== 'string') return 'commit ist weder Text noch null'
  if (typeof file.isDirty !== 'boolean') return 'isDirty fehlt oder ist kein Wahrheitswert'
  if (file.lang !== 'de' && file.lang !== 'en') return 'lang ist weder "de" noch "en"'
  for (const key of ['unassigned', 'doubled']) {
    if (!isTexts(file[key])) return `${key} fehlt oder ist keine Liste von Texten`
    if (file[key].length > MAX_LISTED) return `${key} hat mehr als ${MAX_LISTED} Einträge`
  }
  if (!Array.isArray(file.features)) return 'features fehlt oder ist keine Liste'
  if (!Array.isArray(file.edges)) return 'edges fehlt oder ist keine Liste'
  for (const [i, f] of file.features.entries()) {
    const at = `features[${i}]`
    if (!isRecord(f)) return `${at} ist kein Objekt`
    if (typeof f.slug !== 'string' || f.slug === '') return `${at}.slug fehlt`
    if (typeof f.name !== 'string' || typeof f.summary !== 'string') return `${at}: name oder summary ist kein Text`
    if (!ROLES.includes(f.role)) return `${at}.role ist unbekannt`
    if (!isTexts(f.globs)) return `${at}.globs ist keine Liste von Texten`
    if (!Number.isInteger(f.fileCount) || f.fileCount < 0) return `${at}.fileCount ist keine ganze Zahl ab 0`
  }
  for (const [i, e] of file.edges.entries()) {
    const at = `edges[${i}]`
    if (!isRecord(e)) return `${at} ist kein Objekt`
    if (typeof e.from !== 'string' || typeof e.to !== 'string' || typeof e.proof !== 'string') return `${at}: from, to oder proof ist kein Text`
    if (!isTexts(e.kinds) || e.kinds.length === 0) return `${at}.kinds ist leer oder keine Liste von Texten`
    if (e.kinds.some(kind => !KINDS.includes(kind)) || new Set(e.kinds).size !== e.kinds.length) return `${at}.kinds nennt eine unbekannte oder doppelte Art`
    if (!isTexts(e.via) || e.via.length > MAX_VIA) return `${at}.via ist keine Liste von höchstens ${MAX_VIA} Texten`
  }
  return null
}
