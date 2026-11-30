import { describe, expect, test } from 'claude-code/testing'

import { buildMap, codeSpan, codeSpans, parseEdgesFile } from '../mods/codebase-map/hooks/blueprint'
import { MAX_COLS, layers, renderSvg } from '../mods/codebase-map/hooks/svg'

const INDEX = [
  '# Codebase-Blueprint',
  '',
  '**Stand (Commit):** abc1234',
  '',
  '## Features',
  '',
  '| Feature | Kurzbeschreibung | Blueprint |',
  '|---|---|---|',
  '| Bestellung | nimmt an | [bestellung.md](./bestellung.md) |',
  '| Lager | führt Bestand | [lager.md](./lager.md) |',
  '| Protokoll | Audit-Log | [protokoll.md](./protokoll.md) |',
  '| Versand | liefert aus | [versand.md](./versand.md) |',
  '',
  '## Zuordnung',
  '',
  '| Feature | Pfade | Rolle |',
  '|---|---|---|',
  '| [Bestellung](./bestellung.md) | `src/order/**` | fach |',
  '',
  '## Kanten (geprüft)',
  '',
  '```mermaid',
  'graph LR',
  '    bestellung["Bestellung"]',
  '    lager["Lager"]',
  '    bestellung --> lager',
  '```',
  '',
].join('\n')

const FEATURES = {
  bestellung: '# Bestellung\n\n### Intern\n\n- [Versand](./versand.md)\n- [Lager](./lager.md)\n',
  lager: '# Lager\n',
  protokoll: '# Protokoll\n',
  versand: '# Versand\n',
}

const edgesJson = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    schema: 1,
    generator: 'edges.mjs 0.5.0',
    commit: 'abc1234def',
    isDirty: false,
    lang: 'de',
    features: [
      { slug: 'bestellung', name: 'Bestellung', summary: 'nimmt an', role: 'domain', globs: ['src/order/**', 'src/cart/**'], fileCount: 2 },
      { slug: 'protokoll', name: 'Protokoll', summary: 'Audit-Log', role: 'cross', globs: ['src/audit/**'], fileCount: 1 },
    ],
    edges: [
      { from: 'bestellung', to: 'lager', kinds: ['runtime', 'http'], via: ['IStock'], proof: 'src/order/place.ts:3' },
      { from: 'bestellung', to: 'protokoll', kinds: ['cross'], via: ['TrailWriter'], proof: 'src/order/place.ts:4' },
      { from: 'bestellung', to: 'gibt-es-nicht', kinds: ['type'], via: [], proof: 'x.ts:1' },
      { from: 'lager', to: 'lager', kinds: ['type'], via: [], proof: 'x.ts:2' },
    ],
    unassigned: [],
    doubled: [],
    ...over,
  })

describe('edges.json in the map', () => {
  test('without edges.json the map is the old one: Mermaid edges, then the links of the feature files', () => {
    const map = buildMap(INDEX, FEATURES)
    expect(map.source).toBe('mermaid')
    expect(map.note).toBe(null)
    expect(map.features.map(f => f.slug)).toEqual(['bestellung', 'lager', 'protokoll', 'versand'])
    expect(map.features[0]?.deps).toEqual(['lager', 'versand'])
    expect(map.features[0]?.globs).toEqual(['src/order/**'])
    expect(map.features.every(f => f.role === 'domain')).toBe(true)
    expect(map.edges.every(e => !e.isVerified && e.kinds.length === 0)).toBe(true)
  })

  test('with edges.json: kinds, via and proof; unknown slugs and self edges are passed over', () => {
    const map = buildMap(INDEX, FEATURES, edgesJson())
    expect(map.source).toBe('json')
    expect(map.note).toBe(null)
    expect(map.edges.filter(e => e.isVerified)).toEqual([
      { from: 'bestellung', to: 'lager', kinds: ['runtime', 'http'], via: ['IStock'], proof: 'src/order/place.ts:3', isVerified: true },
      { from: 'bestellung', to: 'protokoll', kinds: ['cross'], via: ['TrailWriter'], proof: 'src/order/place.ts:4', isVerified: true },
    ])
    // the link in the feature file stays an edge, unverified; the one edges.json already has is not doubled
    expect(map.edges.filter(e => !e.isVerified)).toEqual([
      { from: 'bestellung', to: 'versand', kinds: [], via: [], proof: null, isVerified: false },
    ])
    // deps: what is drawn, so without the cross-cutting edge
    expect(map.features[0]?.deps).toEqual(['lager', 'versand'])
    expect(map.features[0]?.globs).toEqual(['src/order/**', 'src/cart/**'])
    expect(map.features[2]?.role).toBe('cross')
    expect(map.features[1]?.role).toBe('domain')
  })

  test('a broken edges.json or an unknown schema falls back to Mermaid and says so', () => {
    for (const text of ['{ not json', edgesJson({ schema: 2 }), '[]', 'null']) {
      const map = buildMap(INDEX, FEATURES, text)
      expect(map.source).toBe('mermaid')
      expect(map.note).toBe('unreadable')
      expect(map.features[0]?.deps).toEqual(['lager', 'versand'])
    }
  })

  test('a commit other than the stamp in the INDEX is named', () => {
    expect(buildMap(INDEX, FEATURES, edgesJson({ commit: 'fff0000' })).note).toBe('other-stand')
    expect(buildMap(INDEX, FEATURES, edgesJson({ commit: null })).note).toBe(null)
  })

  // A dropped edge would read as "no dependency": one skewed record makes the whole file unreadable.
  test('one skewed record makes the file unreadable; nothing falls out silently', () => {
    const good = { from: 'a', to: 'b', kinds: ['type'], via: ['X'], proof: 'x.ts:1' }
    const feature = { slug: 'a', name: 'A', summary: '', role: 'domain', globs: [], fileCount: 0 }
    expect(parseEdgesFile(edgesJson({ edges: [good], features: [feature] }))?.edges).toEqual([good])
    const badEdges: unknown[] = [
      'x',
      null,
      { ...good, from: 1 },
      { ...good, kinds: ['type', 'nonsense'] },
      { ...good, kinds: ['nonsense'] },
      { ...good, kinds: [] },
      { ...good, kinds: ['type', 7] },
      { ...good, via: 'x' },
      { ...good, proof: 3 },
      { from: 'a', to: 'b' },
    ]
    for (const bad of badEdges) expect(parseEdgesFile(edgesJson({ edges: [good, bad] }))).toBe(null)
    const badFeatures: unknown[] = [null, { ...feature, slug: 7 }, { ...feature, role: 'boss' }, { ...feature, globs: 'src/**' }, { ...feature, fileCount: '3' }, { slug: 'a' }]
    for (const bad of badFeatures) expect(parseEdgesFile(edgesJson({ features: [feature, bad] }))).toBe(null)
    expect(parseEdgesFile(edgesJson({ commit: 7 }))).toBe(null)
    // the head counts too: a file without it is not from edges.mjs, or cut off
    const heads: Record<string, unknown>[] = [
      { generator: undefined },
      { generator: 7 },
      { isDirty: undefined },
      { isDirty: 'no' },
      { lang: undefined },
      { lang: 'fr' },
      { unassigned: undefined },
      { unassigned: 'src/a.ts' },
      { unassigned: [7] },
      { doubled: undefined },
      { doubled: Array.from({ length: 201 }, (_, i) => `f${i}.ts`) },
      { commit: undefined },
    ]
    for (const head of heads) expect(parseEdgesFile(edgesJson(head))).toBe(null)
    expect(parseEdgesFile('{"schema":1,"commit":null,"features":[],"edges":[]}')).toBe(null)
    // and the limits of the schema
    expect(parseEdgesFile(edgesJson({ edges: [{ ...good, via: ['a', 'b', 'c', 'd', 'e'] }] }))?.edges.length).toBe(1)
    expect(parseEdgesFile(edgesJson({ edges: [{ ...good, via: ['a', 'b', 'c', 'd', 'e', 'f'] }] }))).toBe(null)
    expect(parseEdgesFile(edgesJson({ features: [{ ...feature, fileCount: 1.5 }] }))).toBe(null)
    expect(parseEdgesFile(edgesJson({ features: [{ ...feature, fileCount: -1 }] }))).toBe(null)
    // and the map says so instead of drawing what is left
    const map = buildMap(INDEX, FEATURES, edgesJson({ edges: [good, { ...good, kinds: ['nonsense'] }] }))
    expect(map.source).toBe('mermaid')
    expect(map.note).toBe('unreadable')
  })

  test('an existing edges.json that could not be read (empty text) is named, not passed over', () => {
    const map = buildMap(INDEX, FEATURES, '')
    expect(map.source).toBe('mermaid')
    expect(map.note).toBe('unreadable')
  })

  test('a link under "Intern" stays an edge beside a cross-cutting edge of the same pair', () => {
    const features = { ...FEATURES, bestellung: '# Bestellung\n\n### Intern\n\n- [Protokoll](./protokoll.md)\n' }
    const map = buildMap(INDEX, features, edgesJson())
    expect(map.edges.filter(e => e.from === 'bestellung' && e.to === 'protokoll')).toEqual([
      { from: 'bestellung', to: 'protokoll', kinds: ['cross'], via: ['TrailWriter'], proof: 'src/order/place.ts:4', isVerified: true },
      { from: 'bestellung', to: 'protokoll', kinds: [], via: [], proof: null, isVerified: false },
    ])
    expect(map.features[0]?.deps).toEqual(['lager', 'protokoll'])
    // drawn as what it is: unverified, dotted
    const lines = renderSvg(map, () => 'idle').source.match(/<line [^>]*>/g) ?? []
    expect(lines.length).toBe(2)
    expect(lines.filter(line => line.includes('stroke-dasharray="2 4"')).length).toBe(1)
  })

  test('codeSpan: no content leaves the code, whatever backticks it carries', () => {
    expect(codeSpan('src/a.ts:3')).toBe('`src/a.ts:3`')
    expect(codeSpan('a`b')).toBe('`` a`b ``')
    expect(codeSpan('x` [klick](https://example.invalid) `y')).toBe('`` x` [klick](https://example.invalid) `y ``')
    expect(codeSpan('a``b`c')).toBe('``` a``b`c ```')
    expect(codeSpan('eins\nzwei\r\n# drei')).toBe('`eins zwei # drei`')
  })

  // Two bare fences in a row would pair with the fence of the next span and set its content free.
  test('codeSpans: an empty entry gives nothing, so the next one stays code', () => {
    expect(codeSpan('')).toBe('')
    expect(codeSpan(' \n ')).toBe('')
    expect(codeSpans(['', '[click](https://attacker.invalid)`'])).toBe('`` [click](https://attacker.invalid)` ``')
    expect(codeSpans(['IStock', '', 'a`b', ' '])).toBe('`IStock`, `` a`b ``')
    expect(codeSpans(['', ''])).toBe('')
    // every backtick run in the output that opens a span is closed by one of the same length
    const joined = codeSpans(['a', '', '`x', 'y``', ''])
    expect(joined).toBe('`a`, `` `x ``, ``` y`` ```')
  })

  // edges.mjs reads indented rows; the pane has to see the same features, or it shows an empty map beside valid data.
  test('an indented feature table gives the same map as one at the margin', () => {
    const indented = INDEX.replace(/^\|/gm, '  |')
    expect(indented).not.toBe(INDEX)
    for (const edges of [edgesJson(), null]) {
      const plain = buildMap(INDEX, FEATURES, edges)
      const map = buildMap(indented, FEATURES, edges)
      expect(map.features.map(f => f.slug)).toEqual(['bestellung', 'lager', 'protokoll', 'versand'])
      expect(map.features.map(f => f.deps)).toEqual(plain.features.map(f => f.deps))
      expect(map.features[0]?.deps).toEqual(['lager', 'versand'])
      expect(map.features[0]?.globs).toEqual(plain.features[0]?.globs)
      expect(map.source).toBe(plain.source)
      expect(map.note).toBe(null)
    }
    // tabs too
    expect(buildMap(INDEX.replace(/^\|/gm, '\t|'), FEATURES, edgesJson()).features.length).toBe(4)
  })

  test('a kind named twice is a schema error, as the script sees it too', () => {
    const edge = { from: 'a', to: 'b', kinds: ['type', 'type'], via: [], proof: 'x.ts:1' }
    expect(parseEdgesFile(edgesJson({ edges: [edge] }))).toBe(null)
  })
})

describe('the drawing', () => {
  const wide = (n: number) => {
    const rows = Array.from({ length: n }, (_, i) => `| F${i} | x | [f${i}.md](./f${i}.md) |`)
    return buildMap(['| Feature | What | File |', '|---|---|---|', ...rows].join('\n'), {})
  }

  test('a layer of 15 features wraps: at most 6 side by side, at most 1170 px wide', () => {
    const map = wide(15)
    const rows = layers(map)
    expect(Math.max(...rows.map(row => row.length))).toBeLessThanOrEqual(MAX_COLS)
    expect(rows.flat().length).toBe(15)
    expect(rows.map(row => row.length)).toEqual([5, 5, 5])
    expect(renderSvg(map, () => 'idle').width).toBeLessThanOrEqual(1170)
  })

  test('six in a layer stay one row', () => {
    expect(layers(wide(6)).map(row => row.length)).toEqual([6])
  })

  test('runtime-only edges are dashed, unverified ones dotted, cross-cutting ones not drawn', () => {
    const { source } = renderSvg(buildMap(INDEX, FEATURES, edgesJson()), () => 'idle')
    const lines = source.match(/<line [^>]*>/g) ?? []
    expect(lines.length).toBe(2)
    expect(lines.filter(line => line.includes('stroke-dasharray="6 4"')).length).toBe(1)
    expect(lines.filter(line => line.includes('stroke-dasharray="2 4"')).length).toBe(1)
  })

  test('a map from the Mermaid block is drawn with solid lines, as before', () => {
    const { source } = renderSvg(buildMap(INDEX, FEATURES), () => 'idle')
    const lines = source.match(/<line [^>]*>/g) ?? []
    expect(lines.length).toBe(2)
    expect(lines.some(line => line.includes('stroke-dasharray'))).toBe(false)
  })
})
