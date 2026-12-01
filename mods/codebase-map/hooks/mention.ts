// Mod Box addition: features in the prompt. Typing @ and part of a feature name offers its
// blueprint (the engine then attaches it like any @file), and a mentioned code file gets one line
// naming the feature it belongs to and where its blueprint is. No $ here.
import type { MapData } from '../types'
import { BLUEPRINT_DIR, featureOf } from './blueprint'
import type { Lang } from './i18n'

const MAX_SUGGESTIONS = 8

// A slug is a file name, not a path: the rule of the pane's INDEX parser and of mapper/scripts/edges.mjs. The map
// read here may be one an earlier version stored, from before that rule: "../../secret" must not become a path.
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const isSlug = (slug: unknown): slug is string => typeof slug === 'string' && SLUG.test(slug) && !slug.includes('..')

// The folder as the map found it in the repo ("Docs/blueprints" on a file system that tells case apart).
// A map an earlier version stored has no folder, and a folder that is not docs/blueprints in some case is not
// one the map can have found: then the usual one.
const dirOf = (map: MapData) => {
  const dir: unknown = map.dir
  return typeof dir === 'string' && dir.toLowerCase() === BLUEPRINT_DIR ? dir : BLUEPRINT_DIR
}

// Not exported: every caller here has checked the slug first.
const blueprintPath = (map: MapData, slug: string) => `${dirOf(map)}/${slug}.md`

/** Typeahead rows for a token like "@auth": the features whose name or slug contains the rest. */
export function featureSuggestions(map: MapData, token: string, lang: Lang) {
  if (!token.startsWith('@')) return []
  const q = token.slice(1).toLowerCase()
  // A path being typed is the engine's own business.
  if (/[/\\.]/.test(q)) return []
  return map.features
    .filter(f => isSlug(f.slug))
    .filter(f => q === '' || f.name.toLowerCase().includes(q) || f.slug.toLowerCase().includes(q))
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)) || a.name.localeCompare(b.name))
    .slice(0, MAX_SUGGESTIONS)
    .map(f => ({
      text: `@${blueprintPath(map, f.slug)}`,
      label: `@${f.name}`,
      description: `${lang === 'de' ? 'Blueprint' : 'blueprint'}${f.summary ? `: ${f.summary}` : ''}`.slice(0, 120),
    }))
}

/** One line for the model when a mentioned file belongs to a mapped feature; null otherwise. */
export function mentionHint(map: MapData, rel: string, lang: Lang): string | null {
  // also "Docs/blueprints": the folder is found in whatever case it has in the repo
  if (rel.toLowerCase().startsWith(`${BLUEPRINT_DIR}/`)) return null
  // Only features with a slug that is a file name take part: one without neither gets the line nor takes a file
  // away from a feature that has one, nor is it named as a dependency.
  const features = map.features.filter(one => isSlug(one.slug))
  const slug = featureOf({ ...map, features }, rel)
  const found = slug === null ? undefined : features.find(one => one.slug === slug)
  if (!found) return null
  const f = { ...found, deps: found.deps.filter(isSlug) }
  const deps = f.deps.length ? (lang === 'de' ? ` Hängt ab von: ${f.deps.join(', ')}.` : ` Depends on: ${f.deps.join(', ')}.`) : ''
  return lang === 'de'
    ? `[Codebase Map] ${rel} gehört zum Feature „${f.name}“${f.summary ? `: ${f.summary}` : ''}.${deps} Blueprint: ${blueprintPath(map, f.slug)} (vor größeren Änderungen lesen).`
    : `[Codebase Map] ${rel} belongs to the feature "${f.name}"${f.summary ? `: ${f.summary}` : ''}.${deps} Blueprint: ${blueprintPath(map, f.slug)} (read it before larger changes).`
}
