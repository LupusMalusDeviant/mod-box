import { describe, expect, mock, test } from 'claude-code/testing'

import { fitRows } from '../mods/filetree/hooks/register'

// The file tree's Features tab: the Codebase Map's features next to the files, its actions through
// the Codebase Map's own command.
const PANE = { component: 'Pane', requestId: 'filetree', props: { bodyColumns: 100, placement: 'right', scroll: { bodyRows: 40 } } }
// A small blueprint, read by the Codebase Map at session start as it would be from the repo.
const BLUEPRINT: Record<string, string> = {
  '/w/docs/blueprints/INDEX.md': [
    '# Blueprint',
    '',
    '| Feature | Purpose | File |',
    '|---|---|---|',
    '| Core | The engine. | [core.md](./core.md) |',
    '| CLI | The command line. | [cli.md](./cli.md) |',
    '',
    '```mermaid',
    'graph LR',
    '  cli[CLI] --> core[Core]',
    '```',
  ].join('\n'),
  '/w/docs/blueprints/core.md': '# Core\n\n## Files\n\n- `src/core.ts`\n',
  '/w/docs/blueprints/cli.md': '# CLI\n\n## Files\n\n- `src/cli.ts`\n',
}

// The engine resolves paths for the system it runs on (X:\w\... on Windows): compare without drive and backslashes.
const norm = (p: unknown) => String(p).replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

// command.run from a pane is queued until the session is idle
const settle = () => new Promise(done => (globalThis as any).setTimeout(done, 50))

const TOASTS: string[] = []
const OPENED: string[] = []

const boot = async ($: any, on: any, filled: string[] = [], FILES: Record<string, string> = BLUEPRINT) => {
  mock.clock(on); mock.store(on)
  on('session.id', () => ({ value: 's' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { tokens: 1, window: 200000, percent: 0 }, rateLimits: [] } }))
  on('session.start', (_$: any, e: any) => ({ sessionId: 's', cwd: e.cwd }))
  on('command.register', (_$: any, e: any) => ({ value: { command: e.name } }))
  on('config.list', () => ({ value: [] }))
  on('env.get', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.open', (_$: any, e: any) => {
    OPENED.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.close', () => ({ value: undefined }))
  on('ui.toast', (_$: any, e: any) => {
    TOASTS.push(String(e.text ?? e.message ?? JSON.stringify(e)))
    return { value: undefined }
  })
  on('session.cwd', () => ({ value: '/w' }))
  on('session.root', () => ({ value: '/w' }))
  on('fs.exists', (_$: any, e: any) => ({ value: norm(e.path) in FILES }))
  on('fs.read', (_$: any, e: any) => {
    const p = norm(e.path)
    return p in FILES ? { value: FILES[p] } : { deny: 'none' }
  })
  on('fs.list', (_$: any, e: any) =>
    norm(e.path).replace(/\/$/, '') === '/w/docs/blueprints'
      ? { value: ['INDEX.md', 'core.md', 'cli.md'].map(name => ({ name, kind: 'file' })) }
      : { value: [] })
  on('fs.stat', () => ({ deny: 'none' }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('prompt.fill', (_$: any, e: any) => {
    filled.push(e.text)
    return { isFilled: true }
  })
  on('command.list', () => ({ value: [] }))
  on('tool.register', () => ({ value: {} }))
  on('session.messages', () => ({ value: [] }))
  on('command.run', () => ({ text: 'NOBODY' }))
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/w' })
}

describe('File tree: Features tab', () => {
  test('with the Codebase Map on: features, their links, and the actions of the map', { options: { codebaseMap: true, filetree: true, language: 'en' } }, async ($: any, on: any) => {
    const filled: string[] = []
    await boot($, on, filled)
    const ui = await $.ui.mount({ plugin: 'mod-box', surface: 'terminal', ...PANE })
    expect(await ui.find({ key: 'tab-features' })).toBeDefined()
    await ui.press({ key: 'tab-features' })
    expect(await ui.find({ type: 'Text', text: /2 Features/ })).toBeDefined()
    await ui.press({ key: 'fs-cli' })
    // CLI uses Core; Core's button opens Core
    expect(await ui.find({ key: 'fd-core' })).toBeDefined()
    expect(await ui.find({ key: 'ffb-src/cli.ts' })).toBeDefined()
    await ui.press({ key: 'fa-feature-update' })
    await settle()
    expect(filled.at(-1)).toMatch(/update the blueprint for the feature "CLI"/)
    await ui.press({ key: 'fa-check' })
    await settle()
    expect(filled.at(-1)).toMatch(/blueprint/i)
    await ui.press({ key: 'fa-map' })
    await settle()
    expect(OPENED).toContain('codebase-map')
    await ui.unmount()
  })

  test('with the Codebase Map off: no tabs, the tree as before', { options: { codebaseMap: false, filetree: true } }, async ($: any, on: any) => {
    await boot($, on)
    const ui = await $.ui.mount({ plugin: 'mod-box', surface: 'terminal', ...PANE })
    expect(await ui.find({ key: 'tab-features' })).toBeUndefined()
    await ui.unmount()
  })
})

// Since 0.5.0 the edges come from docs/blueprints/edges.json; the Mermaid block is only the fallback.
describe('File tree: Features tab with edges.json', () => {
  const INDEX = '/w/docs/blueprints/INDEX.md'
  const EDGES = '/w/docs/blueprints/edges.json'
  // the same blueprint, but the INDEX has no Mermaid block: the only place that knows "CLI uses Core" is the JSON
  const bare = { ...BLUEPRINT, [INDEX]: BLUEPRINT[INDEX]!.slice(0, BLUEPRINT[INDEX]!.indexOf('```mermaid')) }
  const edgesJson = JSON.stringify({
    schema: 1,
    generator: 'edges.mjs 0.5.0',
    commit: null,
    isDirty: false,
    lang: 'en',
    features: [
      { slug: 'core', name: 'Core', summary: 'The engine.', role: 'domain', globs: ['src/core.ts'], fileCount: 1 },
      { slug: 'cli', name: 'CLI', summary: 'The command line.', role: 'domain', globs: ['src/cli.ts'], fileCount: 1 },
    ],
    edges: [{ from: 'cli', to: 'core', kinds: ['type'], via: ['Engine'], proof: 'src/cli.ts:1' }],
    unassigned: [],
    doubled: [],
  })
  const usesCore = async ($: any) => {
    const ui = await $.ui.mount({ plugin: 'mod-box', surface: 'terminal', ...PANE })
    await ui.press({ key: 'tab-features' })
    await ui.press({ key: 'fs-cli' })
    const found = (await ui.find({ key: 'fd-core' })) !== undefined
    await ui.unmount()
    return found
  }
  const options = { options: { codebaseMap: true, filetree: true, language: 'en' } }

  test('a dependency that only edges.json knows reaches the tab', options, async ($: any, on: any) => {
    await boot($, on, [], { ...bare, [EDGES]: edgesJson })
    expect(await usesCore($)).toBe(true)
  })

  test('without edges.json and without a Mermaid block there is no such dependency', options, async ($: any, on: any) => {
    await boot($, on, [], bare)
    expect(await usesCore($)).toBe(false)
  })

  test('an unreadable edges.json falls back to the Mermaid block instead of losing the edges', options, async ($: any, on: any) => {
    await boot($, on, [], { ...BLUEPRINT, [EDGES]: '{ not json' })
    expect(await usesCore($)).toBe(true)
  })

  test('an edges.json with a record outside the schema is not half used: the Mermaid block counts', options, async ($: any, on: any) => {
    // JSON says "Core uses CLI" beside a broken record; the INDEX says "CLI uses Core"
    const skewed = JSON.stringify({ ...JSON.parse(edgesJson), edges: [{ from: 'core', to: 'cli', kinds: ['type'], via: [], proof: 'x' }, { from: 'cli' }] })
    await boot($, on, [], { ...BLUEPRINT, [EDGES]: skewed })
    expect(await usesCore($)).toBe(true)
  })
})

describe('Codebase Map command', () => {
  test('/codebase-map update <feature> prepares the prompt for that one feature', { options: { codebaseMap: true, language: 'en' } }, async ($: any, on: any) => {
    const filled: string[] = []
    await boot($, on, filled)
    await $.command.run({ command: 'codebase-map', args: 'update core' })
    expect(filled.at(-1)).toMatch(/update the blueprint for the feature "Core"/)
    const r = await $.command.run({ command: 'codebase-map', args: 'update nothing-like-it' })
    expect(r.text).toMatch(/Usage/)
  })

  test('/codebase-map publish <feature> prepares the prompt for that one feature', { options: { codebaseMap: true, language: 'en' } }, async ($: any, on: any) => {
    const filled: string[] = []
    await boot($, on, filled)
    await $.command.run({ command: 'codebase-map', args: 'publish cli' })
    expect(filled.at(-1)).toMatch(/"CLI"/)
    expect(filled.at(-1)).toMatch(/confluence/i)
  })

  test('/codebase-map share prepares the prompt that shares the map as an artifact', { options: { codebaseMap: true, language: 'en' } }, async ($: any, on: any) => {
    const filled: string[] = []
    await boot($, on, filled)
    await $.command.run({ command: 'codebase-map', args: 'share' })
    expect(filled.at(-1)).toMatch(/blueprint/i)
    expect(filled.at(-1)).toMatch(/artifact/i)
  })
})

describe('File tree: desktop size limit', () => {
  test('rows past the Client limit are cut from the end farther from the cursor', () => {
    const rows = Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}`, left: [{ t: 'x'.repeat(150) }], right: [] }))
    const fit = fitRows(rows, 'r900')
    expect(JSON.stringify(fit).length).toBeLessThan(100_000)
    expect(fit.some(r => r.id === 'r900')).toBe(true)
    expect(fit.at(-1)!.id).toBe('r999') // the cursor sits near the end: the start was cut
    const small = rows.slice(0, 10)
    expect(fitRows(small, 'r3')).toBe(small)
  })
})
