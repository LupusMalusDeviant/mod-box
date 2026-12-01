import type { EdgeKind, EdgesFile, FeatureRole, MapData, MapEdge, MapFeature } from '../types'

export const BLUEPRINT_DIR = 'docs/blueprints'
export const INDEX_FILE = 'INDEX.md'
export const INDEX_PATH = `${BLUEPRINT_DIR}/${INDEX_FILE}`
export const EDGES_PATH = `${BLUEPRINT_DIR}/edges.json`
export const PAGE_PATH = `${BLUEPRINT_DIR}/map.html`

// Der Name, unter dem ein Eintrag wirklich im Ordner liegt: der genaue, sonst der eine, der sich nur in Gross und
// Klein unterscheidet ("Docs" für "docs"). Bei keinem oder mehreren bleibt es beim genauen Namen.
export const nameIn = (names: readonly string[], want: string): string => {
  if (names.includes(want)) return want
  const close = names.filter(name => name.toLowerCase() === want.toLowerCase())
  return close.length === 1 ? (close[0] ?? want) : want
}

// Eigene Ausgaben und der CLAUDE.md-Verweis zählen nicht als Code-Änderung. icase: der Ordner heisst in manchen
// Repos "Docs/blueprints".
export const CODE_ONLY = [
  '--',
  '.',
  ':(exclude,icase)docs/blueprints',
  ':(exclude,icase)docs/SkillUsed',
  ':(exclude)CLAUDE.md',
  ':(exclude).claude/CLAUDE.md',
]

// codebase-mapper schreibt den Anker immer wörtlich als `**Stand (Commit):** <hash>`.
const STAMP = /\*\*Stand \(Commit\):\*\*\s*([0-9a-f]{7,40})\b/i

export const parseStamp = (index: string): string | null =>
  STAMP.exec(index)?.[1]?.toLowerCase() ?? null


const section = (text: string, heading: RegExp): string => {
  const found = heading.exec(text)
  if (!found) return ''
  const rest = text.slice(found.index + found[0].length)
  const end = rest.search(/^#{1,3} /m)
  return end < 0 ? rest : rest.slice(0, end)
}

const norm = (name: string) => name.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '')

// Ein Slug ist ein Dateiname, kein Pfad: dieselbe Regel wie in mapper/scripts/edges.mjs. Aus Ordner und Slug wird
// ein Pfad gebaut; "../../geheim" führte aus dem Blueprint-Ordner hinaus.
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const isSlug = (slug: string) => SLUG.test(slug) && !slug.includes('..')

// Feature-Zeilen der INDEX-Tabelle: | Name | Kurzbeschreibung | [slug.md](./slug.md) |
// Auch eingerückt: edges.mjs liest solche Zeilen, und das Pane muss dieselben Features sehen.
// Eine Zeile mit einem Slug, der die Regel nicht erfüllt, ist kein Feature (das Skript bricht dort mit einer Meldung ab).
export const parseIndexRows = (index: string) =>
  [...index.matchAll(/^[ \t]*\|\s*([^|\n]+?)\s*\|\s*([^|\n]*?)\s*\|[^|\n]*\]\(\.\/([^)\s]+?)\.md\)[^|\n]*\|/gm)]
    .map(([, name = '', summary = '', slug = '']) => ({ name, summary, slug }))
    .filter(row => isSlug(row.slug))

// Kanten des Mermaid-Graphen im INDEX: A --> B heißt "A benutzt B".
export const parseIndexEdges = (index: string, rows: { name: string; slug: string }[]) => {
  const block = /```mermaid\s+graph[\s\S]*?```/.exec(index)?.[0] ?? ''
  const label = new Map<string, string>()
  for (const [, id = '', text = ''] of block.matchAll(/(\w+)\[([^\]]+)\]/g)) label.set(id, text)
  const keys = rows.map(row => ({ slug: row.slug, name: norm(row.name), file: norm(row.slug) }))
  // Knoten über Label oder Id zuordnen: erst Name oder Slug exakt, dann ein eindeutiger Präfix ("Observability" zu "Observability & Monitoring").
  const match = (raw: string) => {
    const key = norm(raw)
    if (key === '') return undefined
    const exact = keys.find(k => k.name === key || k.file === key)
    if (exact) return exact.slug
    const prefixed = keys.filter(k => k.name.startsWith(key) || k.file.startsWith(key))
    return prefixed.length === 1 ? prefixed[0]?.slug : undefined
  }
  const slugOf = (id: string) => match(label.get(id) ?? '') ?? match(id)
  const edges: [string, string][] = []
  // Durchgezogen (-->) und gestrichelt (-.->, Laufzeitkante) zählen gleich.
  for (const [, from = '', to = ''] of block.matchAll(/(\w+)(?:\[[^\]]*\])?\s*(?:-->|-\.->)\s*(?:\|[^|]*\|\s*)?(\w+)/g)) {
    const a = slugOf(from)
    const b = slugOf(to)
    if (a && b && a !== b) edges.push([a, b])
  }
  return edges
}

const isPathLike = (token: string) => /^[\w.@\-/]+$/.test(token) && (/\.\w+$/.test(token) || token.endsWith('/'))

// Pfade aus dem Abschnitt "Dateien"; Kurznamen in derselben Zeile gelten relativ zum Ordner des letzten vollen Pfads.
export const parseFeatureFiles = (feature: string): string[] => {
  const files = new Set<string>()
  for (const line of section(feature, /^## (Dateien|Files)[^\n]*$/m).split('\n')) {
    let dir = ''
    for (const [, token = ''] of line.matchAll(/`([^`]+)`/g)) {
      const path = token.replace(/^\.\//, '')
      if (!isPathLike(path) || (!path.includes('/') && path.startsWith('.'))) continue
      if (path.includes('/')) {
        dir = path.endsWith('/') ? path : path.slice(0, path.lastIndexOf('/') + 1)
        files.add(path)
      } else {
        files.add(dir + path)
      }
    }
  }
  return [...files]
}

// Interne Abhängigkeiten aus dem Feature-Blueprint: Links auf ./<slug>.md
export const parseFeatureDeps = (feature: string): string[] =>
  [...section(feature, /^### (Intern|Internal)[^\n]*$/m).matchAll(/\]\(\.\/([^)\s]+?)\.md\)/g)].map(([, slug = '']) => slug)

// Abschnitt "Zuordnung" im INDEX: | [Name](./slug.md) | `glob`, `glob` | Rolle |
export const parseIndexGlobs = (index: string): Map<string, string[]> => {
  const globs = new Map<string, string[]>()
  for (const line of section(index, /^## (Zuordnung|Mapping)\b[^\n]*$/m).split('\n')) {
    const slug = /\]\(\.\/([^)\s]+?)\.md\)/.exec(line)?.[1]
    if (!slug) continue
    const cells = line.split('|')
    const list = [...(cells[2] ?? '').matchAll(/`([^`]+)`/g)].map(([, glob = '']) => glob)
    globs.set(slug, [...(globs.get(slug) ?? []), ...list])
  }
  return globs
}

const globRe = (glob: string) => {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i] ?? ''
    if (c === '*' && glob[i + 1] === '*') {
      re += '.*'
      i++
      if (glob[i + 1] === '/') i++
    } else if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`, 'i')
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/
const PAGE_ID = /<!--\s*confluence-page-id:\s*(\S+?)\s*-->/

export const parseConfluence = (index: string) => ({
  isOptedIn: /^publish:\s*true\s*$/m.test(FRONTMATTER.exec(index)?.[1] ?? ''),
  pageId: PAGE_ID.exec(index)?.[1] ?? null,
})

const KINDS: EdgeKind[] = ['build', 'type', 'runtime', 'http', 'cross']
const ROLES: FeatureRole[] = ['domain', 'contract', 'cross']

// Die Grenzen des Schemas: so viel schreibt edges.mjs höchstens.
const MAX_VIA = 5
const MAX_LISTED = 200
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(one => typeof one === 'string')

// edges.json lesen; null bei allem, was nicht genau Schema 1 ist. Ein einziger schiefer Eintrag macht die ganze
// Datei ungültig: stillschweigend ausgelassene Kanten sähen aus wie "keine Abhängigkeit", und darauf verlässt
// sich, wer wissen will, was eine Änderung nicht berührt.
export const parseEdgesFile = (text: string | null | undefined): Pick<EdgesFile, 'commit' | 'features' | 'edges'> | null => {
  if (text === null || text === undefined) return null
  let file: unknown
  try {
    file = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(file) || file.schema !== 1 || !Array.isArray(file.edges) || !Array.isArray(file.features)) return null
  if (file.commit !== null && typeof file.commit !== 'string') return null
  // Auch der Kopf muss stimmen: eine Datei, der Felder fehlen, stammt nicht von edges.mjs oder ist abgeschnitten.
  if (typeof file.generator !== 'string' || typeof file.isDirty !== 'boolean' || (file.lang !== 'de' && file.lang !== 'en')) return null
  if (!isTexts(file.unassigned) || !isTexts(file.doubled) || file.unassigned.length > MAX_LISTED || file.doubled.length > MAX_LISTED) return null
  const features: EdgesFile['features'] = []
  for (const f of file.features as unknown[]) {
    const role = isRecord(f) ? ROLES.find(one => one === f.role) : undefined
    if (!isRecord(f) || typeof f.slug !== 'string' || f.slug === '' || typeof f.name !== 'string' || typeof f.summary !== 'string') return null
    if (role === undefined || !isTexts(f.globs) || !Number.isInteger(f.fileCount) || (f.fileCount as number) < 0) return null
    features.push({ slug: f.slug, name: f.name, summary: f.summary, role, globs: f.globs, fileCount: f.fileCount as number })
  }
  const edges: EdgesFile['edges'] = []
  for (const e of file.edges as unknown[]) {
    if (!isRecord(e) || typeof e.from !== 'string' || typeof e.to !== 'string' || typeof e.proof !== 'string') return null
    if (!isTexts(e.kinds) || e.kinds.length === 0 || !isTexts(e.via) || e.via.length > MAX_VIA) return null
    const kinds = KINDS.filter(kind => (e.kinds as string[]).includes(kind))
    // Eine unbekannte oder doppelt genannte Art ist ein Schemafehler, keine Kante ohne Art.
    if (kinds.length !== e.kinds.length) return null
    edges.push({ from: e.from, to: e.to, kinds, via: e.via, proof: e.proof })
  }
  return { commit: file.commit === null ? null : file.commit.toLowerCase(), features, edges }
}

// Text als Markdown-Code, den kein Inhalt verlassen kann: der Zaun ist länger als jede Backtick-Folge im Text.
// Ein leerer Text ergibt nichts: zwei nackte Zäune hintereinander würden sich mit dem Zaun des nächsten
// Abschnitts paaren und dessen Inhalt freilegen.
export const codeSpan = (text: string): string => {
  const flat = text.replace(/[\r\n]+/g, ' ')
  if (flat.trim() === '') return ''
  const longest = Math.max(0, ...[...flat.matchAll(/`+/g)].map(([run]) => run.length))
  const fence = '`'.repeat(longest + 1)
  return longest === 0 ? `${fence}${flat}${fence}` : `${fence} ${flat} ${fence}`
}

// Mehrere Texte als Code, durch Komma getrennt; leere fallen heraus.
export const codeSpans = (texts: readonly string[]): string =>
  texts
    .map(codeSpan)
    .filter(span => span !== '')
    .join(', ')

// Reine Querschnitt-Kanten stehen nur im Detail, nicht in der Zeichnung.
export const isDrawn = (edge: MapEdge) => edge.kinds.length === 0 || edge.kinds.some(kind => kind !== 'cross')

// Kanten aus edges.json, wenn die Datei lesbar ist; sonst aus dem Mermaid-Block im INDEX (ältere Blueprints).
export const buildMap = (index: string, features: Record<string, string>, edgesText: string | null = null): MapData => {
  const rows = parseIndexRows(index)
  const known = new Set(rows.map(row => row.slug))
  const file = parseEdgesFile(edgesText)
  const edges: MapEdge[] =
    file !== null
      ? file.edges
          .filter(e => known.has(e.from) && known.has(e.to) && e.from !== e.to)
          .map(e => ({ ...e, proof: e.proof === '' ? null : e.proof, isVerified: true }))
      : parseIndexEdges(index, rows).map(([from, to]) => ({ from, to, kinds: [], via: [], proof: null, isVerified: false }))
  // Nur gezeichnete Kanten verdrängen einen Link: neben einer reinen Querschnitt-Kante bleibt er stehen,
  // sonst verlöre das Feature eine Abhängigkeit, die die Karte bisher gezeigt hat.
  const has = new Set(edges.filter(isDrawn).map(e => `${e.from}>${e.to}`))
  // Links im Abschnitt "Intern" der Feature-Dateien zählen weiter, als unbelegte Kante.
  for (const row of rows) {
    for (const to of parseFeatureDeps(features[row.slug] ?? '')) {
      if (!known.has(to) || to === row.slug || has.has(`${row.slug}>${to}`)) continue
      has.add(`${row.slug}>${to}`)
      edges.push({ from: row.slug, to, kinds: [], via: [], proof: null, isVerified: false })
    }
  }
  const indexGlobs = parseIndexGlobs(index)
  const fromFile = new Map((file?.features ?? []).map(f => [f.slug, f]))
  const list: MapFeature[] = rows.map(row => ({
    ...row,
    files: parseFeatureFiles(features[row.slug] ?? ''),
    deps: [...new Set(edges.filter(e => e.from === row.slug && isDrawn(e)).map(e => e.to))],
    globs: fromFile.get(row.slug)?.globs ?? indexGlobs.get(row.slug) ?? [],
    role: fromFile.get(row.slug)?.role ?? 'domain',
  }))
  const stamp = parseStamp(index)
  const note =
    file === null
      ? edgesText === null ? null : 'unreadable'
      : file.commit !== null && stamp !== null && !file.commit.startsWith(stamp) ? 'other-stand' : null
  return { features: list, edges, source: file === null ? 'mermaid' : 'json', note, hasPage: false, dir: BLUEPRINT_DIR, confluence: parseConfluence(index) }
}

const slash = (path: string) => path.replace(/\\/g, '/')

// Absoluter Tool-Pfad -> Pfad relativ zur Projektwurzel (ohne Groß/Klein-Unterschied, wie unter Windows).
export const relativeTo = (root: string, path: string): string | null => {
  const base = `${slash(root).replace(/\/+$/, '')}/`
  const full = slash(path)
  if (!/^([a-zA-Z]:)?\//.test(full)) return full.replace(/^\.\//, '')
  return full.toLowerCase().startsWith(base.toLowerCase()) ? full.slice(base.length) : null
}

const dirOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

// Exakter Treffer; dann der spezifischste Glob aus der Zuordnung; sonst der Ordner, wenn genau ein Feature dort Dateien führt.
export const featureOf = (map: MapData, rel: string): string | null => {
  const path = rel.toLowerCase()
  const exact = map.features.find(f => f.files.some(file => file.toLowerCase() === path))
  if (exact) return exact.slug
  let best: { slug: string; weight: number } | null = null
  for (const f of map.features) {
    for (const glob of f.globs ?? []) {
      const weight = glob.split(/[*?]/)[0]?.length ?? 0
      if (globRe(glob).test(rel) && (best === null || weight > best.weight)) best = { slug: f.slug, weight }
    }
  }
  if (best) return best.slug
  const owners = map.features.filter(f =>
    f.files.some(file => {
      const own = file.toLowerCase()
      return own.endsWith('/') ? path.startsWith(own) : dirOf(own) !== '' && dirOf(own) === dirOf(path)
    }),
  )
  return owners.length === 1 ? (owners[0]?.slug ?? null) : null
}

export const blueprintSlugOf = (rel: string): string | null =>
  rel.toLowerCase().startsWith(`${BLUEPRINT_DIR}/`) && rel.endsWith('.md') ? rel.slice(BLUEPRINT_DIR.length + 1, -3) : null
