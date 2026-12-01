export type BlueprintStatus =
  | { kind: 'fresh'; head: string }
  | { kind: 'behind'; head: string; stamp: string; commits: number; files: number }
  | { kind: 'unknown-stamp'; head: string; stamp: string }
  | { kind: 'no-stamp'; head: string }

// Kantenart und Rolle, sprachneutral wie in docs/blueprints/edges.json.
export type EdgeKind = 'build' | 'type' | 'runtime' | 'http' | 'cross'
export type FeatureRole = 'domain' | 'contract' | 'cross'

// docs/blueprints/edges.json, geschrieben von mapper/scripts/edges.mjs --write.
export type EdgesFile = {
  schema: 1
  generator: string
  commit: string | null
  isDirty: boolean
  lang: 'de' | 'en'
  features: { slug: string; name: string; summary: string; role: FeatureRole; globs: string[]; fileCount: number }[]
  edges: { from: string; to: string; kinds: EdgeKind[]; via: string[]; proof: string }[]
  unassigned: string[]
  doubled: string[]
}

export type MapEdge = {
  from: string
  to: string
  // Leer bei Kanten aus dem Mermaid-Block oder aus den Feature-Dateien.
  kinds: EdgeKind[]
  via: string[]
  proof: string | null
  // true nur für Kanten aus edges.json.
  isVerified: boolean
}

export type MapFeature = {
  slug: string
  name: string
  summary: string
  files: string[]
  // Ziele aller gezeichneten Kanten, ohne reine Querschnitt-Kanten.
  deps: string[]
  // Pfad-Globs aus edges.json, sonst aus dem INDEX-Abschnitt "Zuordnung"; leer bei älteren Blueprints.
  globs: string[]
  // 'domain', wo unbekannt.
  role: FeatureRole
}

// Spiegelung nach Confluence (publish-on-confluence): Opt-in im INDEX-Frontmatter, Seiten-ID nach dem ersten Publish.
export type MapConfluence = { isOptedIn: boolean; pageId: string | null }

export type MapData = {
  features: MapFeature[]
  edges: MapEdge[]
  // Woher die Kanten stammen: edges.json oder, bei älteren Blueprints, der Mermaid-Block im INDEX.
  source: 'json' | 'mermaid'
  // 'unreadable': edges.json da, aber nicht lesbar; 'other-stand': ihr Commit weicht vom Stamp im INDEX ab.
  note: 'unreadable' | 'other-stand' | null
  // docs/blueprints/map.html liegt vor: nur dann bietet die Pane "Karte teilen" an.
  hasPage: boolean
  // Der Blueprint-Ordner relativ zum Repo, mit "/" getrennt, in der Schreibweise, in der er gefunden wurde:
  // im Regelfall "docs/blueprints", sonst etwa "Docs/blueprints". Wer einen Pfad dorthin nennt, nimmt ihn von hier.
  dir: string
  confluence: MapConfluence
}

export type MapActivity = {
  id: string
  slug: string | null
  file: string
  agentId: string | null
}

declare module 'claude-code' {
  interface PluginState {
    'codebase-map': {
      status: BlueprintStatus | null
      dismissedAt: string | null
      map: MapData | null
      selected: string | null
      active: MapActivity[]
      touched: { [slug: string]: string[] }
      unassigned: string[]
    }
  }
}
