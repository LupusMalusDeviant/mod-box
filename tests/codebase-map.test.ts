import { describe, expect, mock, test } from 'claude-code/testing'

import { featureSuggestions, mentionHint } from '../mods/codebase-map/hooks/mention'
import type { MapData } from '../mods/codebase-map/types'

// locked: there, but reading is refused. blind: even the question whether it is there fails.
const boot = async ($: any, on: any, seen: any[] = [], files: Record<string, string> = {}, locked: string[] = [], blind: string[] = []) => {
  mock.clock(on); mock.store(on)
  on('session.id', () => ({ value: 's' }))
  on('session.usage', () => ({ value: undefined }))
  on('prompt.submit', (_$: any, e: any) => {
    seen.push(e)
    return { text: e.text }
  })
  on('session.start', (_$: any, e: any) => ({ sessionId: 's', cwd: e.cwd }))
  on('command.register', (_$: any, e: any) => ({ value: { command: e.name } }))
  on('config.list', () => ({ value: [] }))
  on('env.get', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: false } }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.cwd', () => ({ value: '/w' }))
  on('session.root', () => ({ value: '/w' }))
  // Windows makes /w X:\w: compare paths without drive and backslashes
  const norm = (p: unknown) => String(p).split(String.fromCharCode(92)).join('/').replace(/^[A-Za-z]:/, '')
  on('fs.exists', (_$: any, e: any) => (blind.includes(norm(e.path)) ? { deny: 'none' } : { value: norm(e.path) in files }))
  on('fs.read', (_$: any, e: any) => (norm(e.path) in files && !locked.includes(norm(e.path)) ? { value: files[norm(e.path)] } : { deny: 'none' }))
  on('fs.list', (_$: any, e: any) => {
    const dir = norm(e.path).replace(/\/$/, '') + '/'
    // direct children only, a folder once: as the real listing gives them
    const below = Object.keys(files).filter(p => p.startsWith(dir)).map(p => p.slice(dir.length).split('/'))
    const names = [...new Set(below.map(parts => parts[0] as string))]
    return { value: names.map(name => ({ name, kind: below.some(parts => parts[0] === name && parts.length > 1) ? 'dir' : 'file' })) }
  })
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }))
  on('command.run', () => ({ text: 'NOBODY' }))
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/w' })
}

describe('Codebase Map', () => {
  test('/codebase-map answers with its usage for an unknown argument', { options: { codebaseMap: true } }, async ($: any, on: any) => {
    await boot($, on)
    const r = await $.command.run({ command: 'codebase-map', args: 'nonsense' })
    expect(r.text).toMatch(/codebase-map \[create\|update \[feature\]\|check\|publish \[feature\]\|share\]/)
  })

  // The other mods with a prompt.submit hook read e.origin, which the test kit does not set; switch them off here.
  test('a blueprint prompt gets the pointer to the mapper instructions inside the box', { options: { codebaseMap: true, cacheMeter: false, filetree: false } }, async ($: any, on: any) => {
    const seen: any[] = []
    await boot($, on, seen)
    await $.prompt.submit({ text: 'update the blueprint' })
    expect(seen.at(-1)?.context?.at(-1)).toMatch(/mods\/codebase-map\/mapper\/INSTRUCTIONS\.md/)
  })

  test('switched off, the mod leaves prompts alone', async ($: any, on: any) => {
    const seen: any[] = []
    await boot($, on, seen)
    await $.prompt.submit({ text: 'update the blueprint' })
    expect(seen.at(-1)?.context ?? []).toEqual([])
  })

  // Every state write redraws the pane, and the desktop then reloads the graph's frame: a flash.
  test('an unchanged map is not written again (no redraw, no flicker)', { options: { codebaseMap: true, cacheMeter: false, filetree: false } }, async ($: any, on: any) => {
    const files: Record<string, string> = {
      '/w/docs/blueprints/INDEX.md': '# Codebase blueprint\n\n| Feature | What | File |\n|---|---|---|\n| Alpha | first | [alpha.md](./alpha.md) |\n',
      '/w/docs/blueprints/alpha.md': '# Alpha\n\nThe first feature.\n',
    }
    on('tool.call', () => ({ result: 'ok', text: 'ok' }))
    on('turn.complete', () => ({ text: '' }))
    on('tool.register', () => ({ value: {} }))
    // the host's state, counting the writes per key
    const held = new Map<string, unknown>()
    const writes: Record<string, number> = {}
    on('state.get', (_$: any, e: any) => ({ value: { value: held.get(e.key), version: writes[e.key] ?? 0 } }))
    on('state.set', (_$: any, e: any) => {
      held.set(e.key, e.value)
      writes[e.key] = (writes[e.key] ?? 0) + 1
      return { value: { isSet: true, version: writes[e.key] } }
    })
    await boot($, on, [], files)
    expect((held.get('cm2_map') as any)?.features?.map((f: any) => f.slug)).toEqual(['alpha'])
    const first = { version: writes.cm2_map ?? 0 }
    // a shell command marks the map dirty, the end of the turn reads it again: same content
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.turn.complete({ turnId: 't1', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' })
    expect(writes.cm2_map).toBe(first.version)
    expect(writes.cm2_status ?? 0).toBeLessThanOrEqual(1)
    // a real change is written
    files['/w/docs/blueprints/INDEX.md'] = files['/w/docs/blueprints/INDEX.md']!.replace('| first |', '| the first, renamed |')
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.turn.complete({ turnId: 't2', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' })
    expect(writes.cm2_map).toBeGreaterThan(first.version)
  })
})

// Since 0.5.0: edges.json beside the INDEX is the source of the edges, map.html the page to share.
describe('Codebase Map: edges.json and map.html through the file system', () => {
  const options = { options: { codebaseMap: true, cacheMeter: false, filetree: false } }
  const INDEX = '/w/docs/blueprints/INDEX.md'
  const EDGES = '/w/docs/blueprints/edges.json'
  const blueprint = (): Record<string, string> => ({
    [INDEX]: '| Feature | What | File |\n|---|---|---|\n| Alpha | first | [alpha.md](./alpha.md) |\n| Beta | second | [beta.md](./beta.md) |\n',
    '/w/docs/blueprints/alpha.md': '# Alpha\n',
    '/w/docs/blueprints/beta.md': '# Beta\n',
  })
  const edgesJson = JSON.stringify({
    schema: 1,
    generator: 'edges.mjs 0.5.0',
    commit: null,
    isDirty: false,
    lang: 'en',
    features: [],
    edges: [{ from: 'alpha', to: 'beta', kinds: ['build'], via: [], proof: 'package.json' }],
    unassigned: [],
    doubled: [],
  })
  // the host's state, as the mod writes it
  const state = (on: any) => {
    const held = new Map<string, unknown>()
    const versions: Record<string, number> = {}
    on('state.get', (_$: any, e: any) => ({ value: { value: held.get(e.key), version: versions[e.key] ?? 0 } }))
    on('state.set', (_$: any, e: any) => {
      held.set(e.key, e.value)
      versions[e.key] = (versions[e.key] ?? 0) + 1
      return { value: { isSet: true, version: versions[e.key] } }
    })
    on('tool.call', () => ({ result: 'ok', text: 'ok' }))
    on('turn.complete', () => ({ text: '' }))
    on('tool.register', () => ({ value: {} }))
    return () => held.get('cm2_map') as any
  }

  test('edges.json is read: the map names it as its source and carries kind and proof', options, async ($: any, on: any) => {
    const map = state(on)
    await boot($, on, [], { ...blueprint(), [EDGES]: edgesJson })
    expect(map().source).toBe('json')
    expect(map().note).toBe(null)
    expect(map().features.map((f: any) => f.slug)).toEqual(['alpha', 'beta'])
    expect(map().features[0].deps).toEqual(['beta'])
    expect(map().edges).toEqual([{ from: 'alpha', to: 'beta', kinds: ['build'], via: [], proof: 'package.json', isVerified: true }])
  })

  test('without edges.json there is nothing to name', options, async ($: any, on: any) => {
    const map = state(on)
    await boot($, on, [], blueprint())
    expect(map().source).toBe('mermaid')
    expect(map().note).toBe(null)
  })

  test('an edges.json that is there but cannot be read is named as unreadable', options, async ($: any, on: any) => {
    const map = state(on)
    await boot($, on, [], { ...blueprint(), [EDGES]: edgesJson }, [EDGES])
    expect(map().source).toBe('mermaid')
    expect(map().note).toBe('unreadable')
  })

  test('when even the question "is it there" fails, the file counts as unreadable, also if a read would work', options, async ($: any, on: any) => {
    const map = state(on)
    await boot($, on, [], { ...blueprint(), [EDGES]: edgesJson }, [], [EDGES])
    expect(map().source).toBe('mermaid')
    expect(map().note).toBe('unreadable')
  })

  test('map.html is noticed once it appears', options, async ($: any, on: any) => {
    const map = state(on)
    const files = blueprint()
    await boot($, on, [], files)
    expect(map().hasPage).toBe(false)
    files['/w/docs/blueprints/map.html'] = '<!doctype html>'
    await $.tool.call({ tool: 'Bash', command: 'ls' })
    await $.turn.complete({ turnId: 't1', answer: 'ok', durationMs: 1, isAborted: false, reason: 'answer' })
    expect(map().hasPage).toBe(true)
  })

  // Found on a real repo: the folder was "Docs/blueprints". The made-up file system here tells case apart.
  const ROW = '| Feature | What | File |\n|---|---|---|\n| Alpha | first | [alpha.md](./alpha.md) |\n'

  test('a blueprint under "Docs/blueprints" is found, with its edges and its page', options, async ($: any, on: any) => {
    const map = state(on)
    await boot($, on, [], {
      '/w/Docs/blueprints/INDEX.md': ROW,
      '/w/Docs/blueprints/alpha.md': '# Alpha\n',
      '/w/Docs/blueprints/edges.json': edgesJson,
      '/w/Docs/blueprints/map.html': '<!doctype html>',
    })
    expect(map().features.map((f: any) => f.slug)).toEqual(['alpha'])
    expect(map().source).toBe('json')
    expect(map().hasPage).toBe(true)
  })

  test('an index named "index.md" is found and is not taken for a feature', options, async ($: any, on: any) => {
    const map = state(on)
    await boot($, on, [], { '/w/docs/blueprints/index.md': ROW, '/w/docs/blueprints/alpha.md': '# Alpha\n' })
    expect(map().features.map((f: any) => f.slug)).toEqual(['alpha'])
  })

  test('INDEX.md and a feature file index.md side by side: the feature keeps its files', options, async ($: any, on: any) => {
    const map = state(on)
    await boot($, on, [], {
      '/w/docs/blueprints/INDEX.md': '| Feature | What | File |\n|---|---|---|\n| Index | search index | [index.md](./index.md) |\n',
      '/w/docs/blueprints/index.md': '# Index\n\n## Files\n\n- `src/index/build.ts`\n',
    })
    expect(map().features.map((f: any) => [f.slug, f.files])).toEqual([['index', ['src/index/build.ts']]])
  })

  test('two folders that differ only in case: no guess is made', options, async ($: any, on: any) => {
    const map = state(on)
    await boot($, on, [], { '/w/Docs/blueprints/INDEX.md': ROW, '/w/DOCS/blueprints/INDEX.md': ROW })
    expect(map() ?? null).toBe(null)
  })
})

describe('Codebase Map: features in the prompt', () => {
  // The whole shape of the map, as buildMap gives it since 0.5.0: checked against the type, not only by use.
  const MAP = {
    confluence: { isOptedIn: false, pageId: null },
    features: [
      { slug: 'auth', name: 'Auth', summary: 'login and sessions', files: ['src/auth/login.ts'], deps: ['storage'], globs: [], role: 'domain' },
      { slug: 'storage', name: 'Storage', summary: 'files on disk', files: ['src/store/'], deps: [], globs: [], role: 'domain' },
    ],
    edges: [{ from: 'auth', to: 'storage', kinds: [], via: [], proof: null, isVerified: false }],
    source: 'mermaid',
    note: null,
    hasPage: false,
    dir: 'docs/blueprints',
  } satisfies MapData

  test('the blueprint is named under the folder the map found, not under a fixed one', () => {
    const map = { ...MAP, dir: 'Docs/blueprints' }
    expect(featureSuggestions(map, '@au', 'en')[0]!.text).toBe('@Docs/blueprints/auth.md')
    expect(mentionHint(map, 'src/auth/login.ts', 'en')).toMatch(/Blueprint: Docs\/blueprints\/auth\.md/)
    expect(mentionHint(map, 'src/auth/login.ts', 'de')).toMatch(/Blueprint: Docs\/blueprints\/auth\.md/)
    expect(mentionHint(map, 'Docs/blueprints/auth.md', 'en')).toBe(null)
  })

  // A map from before the slug rule may still lie in the state when a prompt hook reads it.
  test('a feature whose slug is a path gets no suggestion and no line; a folder the map cannot have found is not used', () => {
    const bad = { ...MAP, features: [{ ...MAP.features[0]!, slug: '../../secret' }, MAP.features[1]!] }
    expect(featureSuggestions(bad, '@', 'en').map(r => r.text)).toEqual(['@docs/blueprints/storage.md'])
    expect(mentionHint(bad, 'src/auth/login.ts', 'en')).toBe(null)
    expect(mentionHint(bad, 'src/store/disk.ts', 'en')).toMatch(/Blueprint: docs\/blueprints\/storage\.md/)
    for (const slug of ['foo..bar', '.hidden', '-bad', 'a\\b', 'sub/x', '', 7, null]) {
      const map = { ...MAP, features: [{ ...MAP.features[0]!, slug }, MAP.features[1]!] } as unknown as MapData
      expect(featureSuggestions(map, '@', 'en').map(r => r.text)).toEqual(['@docs/blueprints/storage.md'])
      expect(mentionHint(map, 'src/auth/login.ts', 'en')).toBe(null)
    }
    for (const dir of ['../..', 'src', 'docs/blueprints/../..', '', 'docs\\blueprints', 'docs/blueprints/', 7, null]) {
      const map = { ...MAP, dir } as unknown as MapData
      expect(featureSuggestions(map, '@au', 'en')[0]!.text).toBe('@docs/blueprints/auth.md')
      expect(mentionHint(map, 'src/auth/login.ts', 'en')).toMatch(/Blueprint: docs\/blueprints\/auth\.md/)
    }
  })

  test('a feature whose slug is a path takes no file from another and is not named as a dependency', () => {
    const thief = { slug: '../../secret', name: 'Thief', summary: '', files: ['src/store/disk.ts'], deps: [], globs: [], role: 'domain' as const }
    const map = { ...MAP, features: [{ ...MAP.features[0]!, deps: ['storage', '../../secret'] }, MAP.features[1]!, thief] }
    // the exact file would belong to the thief, were it counted
    expect(mentionHint(map, 'src/store/disk.ts', 'en')).toMatch(/feature "Storage".*Blueprint: docs\/blueprints\/storage\.md/)
    const line = mentionHint(map, 'src/auth/login.ts', 'en')
    expect(line).toMatch(/Depends on: storage\./)
    expect(line).not.toMatch(/secret/)
  })

  test('@ finds a feature by its slug in any case', () => {
    const map = { ...MAP, features: [{ ...MAP.features[0]!, slug: 'AuthAPI', name: 'Login' }, MAP.features[1]!] }
    expect(featureSuggestions(map, '@auth', 'en').map(r => r.text)).toEqual(['@docs/blueprints/AuthAPI.md'])
    expect(featureSuggestions(map, '@AUTH', 'en').map(r => r.text)).toEqual(['@docs/blueprints/AuthAPI.md'])
  })

  // The blueprint file is itself a file of a feature here: only the exception keeps the line away.
  test('a mentioned blueprint gets no line, even when a feature claims the folder it lies in', () => {
    const map = { ...MAP, features: [...MAP.features, { slug: 'docs', name: 'Docs', summary: 'the written part', files: ['docs/', 'Docs/'], deps: [], globs: [], role: 'domain' as const }] }
    expect(mentionHint(map, 'docs/guide.md', 'en')).toMatch(/belongs to the feature "Docs"/)
    expect(mentionHint(map, 'docs/blueprints/auth.md', 'en')).toBe(null)
    expect(mentionHint({ ...map, dir: 'Docs/blueprints' }, 'Docs/blueprints/auth.md', 'en')).toBe(null)
  })

  test('a map an earlier version stored has no folder: the usual one is named', () => {
    const { dir: _dir, ...old } = MAP
    expect(featureSuggestions(old as MapData, '@au', 'en')[0]!.text).toBe('@docs/blueprints/auth.md')
    expect(mentionHint(old as MapData, 'src/auth/login.ts', 'en')).toMatch(/Blueprint: docs\/blueprints\/auth\.md/)
  })

  test('@ and part of a name offers the blueprint; a path is left to the engine', () => {
    const rows = featureSuggestions(MAP, '@au', 'en')
    expect(rows.map(r => r.label)).toEqual(['@Auth'])
    expect(rows[0]!.text).toBe('@docs/blueprints/auth.md')
    expect(rows[0]!.description).toContain('login and sessions')
    expect(featureSuggestions(MAP, '@', 'en').length).toBe(2)
    expect(featureSuggestions(MAP, '@src/au', 'en')).toEqual([])
    expect(featureSuggestions(MAP, 'au', 'en')).toEqual([])
  })

  test('a mentioned code file names its feature and blueprint; a blueprint itself does not', () => {
    expect(mentionHint(MAP, 'src/auth/login.ts', 'en')).toMatch(/belongs to the feature "Auth": login and sessions\. Depends on: storage\. Blueprint: docs\/blueprints\/auth\.md/)
    expect(mentionHint(MAP, 'src/store/disk.ts', 'de')).toMatch(/gehört zum Feature „Storage“/)
    expect(mentionHint(MAP, 'docs/blueprints/auth.md', 'en')).toBe(null)
    expect(mentionHint(MAP, 'README.md', 'en')).toBe(null)
  })

  test('inside the box: typeahead rows and the mention line', { options: { codebaseMap: true, cacheMeter: false, filetree: false } }, async ($: any, on: any) => {
    const files: Record<string, string> = {
      '/w/docs/blueprints/INDEX.md': '# Codebase blueprint\n\n| Feature | What | File |\n|---|---|---|\n| Alpha | first | [alpha.md](./alpha.md) |\n',
      '/w/docs/blueprints/alpha.md': '# Alpha\n\nThe first feature.\n\n## Files\n\n- `src/alpha/main.ts`\n',
    }
    on('prompt.autocomplete', () => ({ suggestions: [{ text: '@src/' }] }))
    on('prompt.mention', () => ({ type: 'file' }))
    on('tool.register', () => ({ value: {} }))
    await boot($, on, [], files)
    const typed = await $.prompt.autocomplete({ text: '@alp', cursor: 4, token: '@alp', start: 0 })
    expect(typed.suggestions.map((r: any) => r.text)).toEqual(['@src/', '@docs/blueprints/alpha.md'])
    const read = await $.prompt.mention({ mention: 'src/alpha/main.ts', path: '/w/src/alpha/main.ts' })
    expect(read.type).toBe('file')
    expect(read.context?.at(-1)).toMatch(/feature "Alpha"/)
  })

  // From the review of the import: on a file system that tells case apart, "@docs/blueprints/alpha.md" is no file
  // when the folder is "Docs/blueprints".
  test('inside the box, folder "Docs/blueprints": the offered blueprint is a file that is there', { options: { codebaseMap: true, cacheMeter: false, filetree: false } }, async ($: any, on: any) => {
    const files: Record<string, string> = {
      '/w/Docs/blueprints/INDEX.md': '| Feature | What | File |\n|---|---|---|\n| Alpha | first | [alpha.md](./alpha.md) |\n',
      '/w/Docs/blueprints/alpha.md': '# Alpha\n\n## Files\n\n- `src/alpha/main.ts`\n',
    }
    on('prompt.autocomplete', () => ({ suggestions: [] }))
    on('prompt.mention', () => ({ type: 'file' }))
    on('tool.register', () => ({ value: {} }))
    await boot($, on, [], files)
    const typed = await $.prompt.autocomplete({ text: '@al', cursor: 3, token: '@al', start: 0 })
    const offered = typed.suggestions.map((r: any) => r.text)
    expect(offered).toEqual(['@Docs/blueprints/alpha.md'])
    expect(`/w/${offered[0].slice(1)}` in files).toBe(true)
    const read = await $.prompt.mention({ mention: 'src/alpha/main.ts', path: '/w/src/alpha/main.ts' })
    expect(read.context?.at(-1)).toMatch(/Blueprint: Docs\/blueprints\/alpha\.md/)
  })
})
