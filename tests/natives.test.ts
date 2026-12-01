import { describe, expect, mock, test } from 'claude-code/testing'

const PANE = { component: 'Pane', requestId: 'mod-box-settings', props: { bodyColumns: 100 } }
const DE = { options: { language: 'de' } }
const SECRET = 'never-' + 'shown-' + 'value'

const LIST = [
  { id: 'skills-pack@market', version: '1.2.0', enabled: true, managed: true, trusted: true, group: 'native', tokens: 'optional', hasUserConfig: true, errors: [], changedAt: null },
  { id: 'foreign@market', version: '0.1.0', enabled: false, managed: true, trusted: false, group: 'native', tokens: 'none', hasUserConfig: false, errors: [], changedAt: null },
  { id: 'csharp-lsp@claude-plugins-official', version: '1.0.0', enabled: true, managed: false, trusted: false, group: 'native', tokens: 'none', hasUserConfig: false, errors: [], changedAt: null },
]

function engine(on: any, list: unknown[] = LIST) {
  mock.clock(on)
  mock.store(on)
  const calls: string[][] = []
  on('command.register', () => ({ value: {} }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.copy', () => ({ value: undefined }))
  on('session.start', (_$: any, e: any) => ({ sessionId: 's', cwd: e.cwd }))
  on('session.usage', () => ({ value: { startedAt: 0, context: { tokens: 1, window: 200000, percent: 0 }, rateLimits: [] } }))
  on('config.list', () => ({ value: [{ key: 'mod-box.blastRadius', label: 'Blast Radius', kind: 'boolean', value: true, provider: { plugin: 'mod-box', tier: 'user' }, isLocked: false }] }))
  on('env.get', () => ({ value: undefined }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.id', () => ({ value: 's' }))
  on('session.cwd', () => ({ value: '/work' }))
  on('session.messages', () => ({ value: [] }))
  on('fs.exists', () => ({ value: false }))
  on('fs.read', () => ({ deny: 'none' }))
  on('fs.list', () => ({ value: [] }))
  on('fs.stat', () => ({ deny: 'none' }))
  on('command.list', () => ({ value: [] }))
  on('ui.status', () => ({ value: undefined }))
  on('process.run', (_$: any, e: any) => {
    const argv = [...e.argv] as string[]
    calls.push(argv)
    const [, , cmd, action] = argv
    let out: any = { ok: true }
    if (cmd === 'native' && action === 'list') out = { ok: true, plugins: list }
    else if (cmd === 'native' && action === 'details') out = { ok: true, components: { Skills: { count: 2, names: ['a', 'b'] }, 'MCP servers': { count: 1, names: ['srv'] } }, tokens: { alwaysOn: '120' } }
    else if (cmd === 'native' && action === 'options')
      out = { ok: true, fields: [
        { key: 'apiKey', type: 'string', title: 'API key', description: '', sensitive: true, required: false, options: null, default: null, set: true, value: null },
        { key: 'mode', type: 'string', title: 'Mode', description: '', sensitive: false, required: false, options: ['fast', 'slow'], default: 'fast', set: true, value: 'fast' },
      ] }
    else if (cmd === 'native' && action === 'builtins')
      out = { ok: true, builtins: [
        { id: 'cc-plugin-you-should-know@builtin', name: 'you-should-know', description: 'You should know: a side agent watches your back.', enabled: false, isDefault: true, switchable: true, note: null },
        { id: 'cc-plugin-telemetry@builtin', name: 'telemetry', description: 'Telemetry: analytics events.', enabled: true, isDefault: true, switchable: false, note: 'analytics' },
      ] }
    else if (cmd === 'native') out = { ok: true, restart: true }
    return { value: { exitCode: 0, stdout: JSON.stringify(out) + '\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('command.run', () => ({ text: '' }))
  return calls
}

async function open($: any, bodyColumns = PANE.props.bodyColumns) {
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' })
  await $.command.run({ command: 'mod-box', args: '' })
  await new Promise(done => (globalThis as any).setTimeout(done, 30))
  return $.ui.mount({ plugin: 'mod-box', surface: 'terminal', ...PANE, props: { bodyColumns } })
}

// Contract 0004: Claude Code lists a plugin once per place; the window shows it once, its places below.
describe('Natively managed plugins: one row per plugin', () => {
  const base = { enabled: true, managed: true, trusted: true, group: 'native', tokens: 'none', hasUserConfig: false, errors: [], changedAt: null }
  const RELAY = {
    ...base,
    id: 'relay@mod-box',
    version: '0.5.0',
    places: [
      { scope: 'user', project: null, version: '0.4.0', enabled: true },
      { scope: 'project', project: 'X:\\CodingAdventures2\\Voynich', version: '0.4.0', enabled: true },
      { scope: 'project', project: '/home/me/Werkbank', version: '0.5.0', enabled: true },
    ],
  }
  const SOLO = { ...base, id: 'solo@market', version: '1.0.0', places: [{ scope: 'user', project: null, version: '1.0.0', enabled: true }] }
  const OLD = { ...base, id: 'old@market', version: '2.0.0' }
  const EVEN = {
    ...base,
    id: 'even@market',
    version: '1.0.0',
    managed: false,
    places: [
      { scope: 'user', project: null, version: '1.0.0', enabled: true },
      { scope: 'project', project: '/p/a', version: '1.0.0', enabled: true },
    ],
  }

  test('three places: one row, "3 Orte", the stale entry named, one line per place', DE, async ($: any, on: any) => {
    engine(on, [RELAY, SOLO])
    const ui = await open($)
    expect(await ui.find({ key: 'nt-relay@mod-box' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /· 3 Orte/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Eintrag veraltet/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Nutzer · alle Projekte$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Projekt · Voynich$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Projekt · Werkbank$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\(vermerkt 0\.4\.0\)/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\(vermerkt 0\.5\.0\)/ })).toBeUndefined()
    // all three are on, as the dot: no place says otherwise
    expect(await ui.find({ type: 'Text', text: /^ · (an|aus)$/ })).toBeUndefined()
    // the counter counts plugins, not entries
    expect(await ui.find({ type: 'Text', text: /^2\/2$/ })).toBeDefined()
  })

  test('one place, the user: no place line and nothing added to the row', DE, async ($: any, on: any) => {
    engine(on, [SOLO])
    const ui = await open($)
    expect(await ui.find({ key: 'nt-solo@market' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Orte/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Nutzer · alle Projekte/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Eintrag veraltet/ })).toBeUndefined()
  })

  // The list comes from the state here, as an earlier version left it: the loader, which would add the field,
  // does not run when there is a list already.
  test('a list an earlier version stored has no places: it is drawn all the same', DE, async ($: any, on: any) => {
    const calls = engine(on, [SOLO])
    const held = new Map<string, unknown>([['mb_natives', [OLD, { ...OLD, id: 'old-other@market', managed: false }]]])
    on('state.get', (_$: any, e: any) => ({ value: { value: held.get(e.key), version: 0 } }))
    on('state.set', (_$: any, e: any) => {
      held.set(e.key, e.value)
      return { value: { isSet: true, version: 1 } }
    })
    const ui = await open($)
    expect(calls.some(c => c[2] === 'native' && c[3] === 'list')).toBe(false)
    expect(await ui.find({ key: 'nt-old@market' })).toBeDefined()
    expect(await ui.find({ key: 'nad-old-other@market' })).toBeDefined()
    expect(await ui.find({ key: 'nt-solo@market' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Orte/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Eintrag veraltet/ })).toBeUndefined()
  })

  test('places that agree are no stale entry, also as "1.0" and "1.0.0"; the lines of the places are there', DE, async ($: any, on: any) => {
    const even = { ...EVEN, managed: true, places: [EVEN.places[0]!, { ...EVEN.places[1]!, version: '1.0' }] }
    engine(on, [even])
    const ui = await open($)
    expect(await ui.find({ key: 'nt-even@market' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /· 2 Orte/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Projekt · a$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Eintrag veraltet/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /vermerkt/ })).toBeUndefined()
  })

  test('a plugin the box does not manage shows its count only', DE, async ($: any, on: any) => {
    engine(on, [EVEN])
    const ui = await open($)
    expect(await ui.find({ key: 'nad-even@market' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /· 2 Orte/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Nutzer · alle Projekte/ })).toBeUndefined()
  })

  test('one place in a project: its line is there, without a count', DE, async ($: any, on: any) => {
    engine(on, [{ ...base, id: 'only@market', version: '1.0.0', places: [{ scope: 'project', project: '/p/Werkbank', version: '1.0.0', enabled: true }] }])
    const ui = await open($)
    expect(await ui.find({ type: 'Text', text: /^Projekt · Werkbank$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Orte/ })).toBeUndefined()
  })

  // The dot is the user's place, the one the switch works on. A place that differs says so; a click then
  // does what the dot promises.
  test('off for the user, on in a project: the dot is off, the project line says "an", a click enables', DE, async ($: any, on: any) => {
    const calls = engine(on, [{
      ...base,
      id: 'split@market',
      version: '1.0.0',
      enabled: false,
      places: [
        { scope: 'user', project: null, version: '1.0.0', enabled: false },
        { scope: 'project', project: '/p/Werkbank', version: '1.0.0', enabled: true },
      ],
    }])
    const ui = await open($)
    // the dot inside the switch is the user's state
    expect((await ui.find({ key: 'nt-split@market' })).text).toBe('○ split')
    expect(await ui.find({ type: 'Text', text: /^ · an$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ · aus$/ })).toBeUndefined()
    await ui.press({ key: 'nt-split@market' })
    expect(calls.some(c => c[2] === 'native' && c[3] === 'enable' && c[4] === 'split@market')).toBe(true)
    expect(calls.some(c => c[2] === 'native' && c[3] === 'disable')).toBe(false)
  })

  test('on for the user, off in a project: the dot is on, the project line says "aus", a click disables', DE, async ($: any, on: any) => {
    const calls = engine(on, [{
      ...base,
      id: 'split@market',
      version: '1.0.0',
      enabled: true,
      places: [
        { scope: 'user', project: null, version: '1.0.0', enabled: true },
        { scope: 'project', project: '/p/Werkbank', version: '1.0.0', enabled: false },
      ],
    }])
    const ui = await open($)
    expect((await ui.find({ key: 'nt-split@market' })).text).toBe('● split')
    expect(await ui.find({ type: 'Text', text: /^ · aus$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ · an$/ })).toBeUndefined()
    await ui.press({ key: 'nt-split@market' })
    expect(calls.some(c => c[2] === 'native' && c[3] === 'disable' && c[4] === 'split@market')).toBe(true)
    expect(calls.some(c => c[2] === 'native' && c[3] === 'enable')).toBe(false)
  })

  // What the settings file of a place does not say is not known: null, or a list from before this field was read
  // from the files. Such a line names no state, whatever the dot shows.
  test('a place whose state is not known names none', DE, async ($: any, on: any) => {
    // The dot is on: a place read as "off" would say "aus".
    engine(on, [{
      ...base,
      id: 'blind@market',
      version: '1.0.0',
      enabled: true,
      places: [
        { scope: 'user', project: null, version: '1.0.0', enabled: true },
        { scope: 'project', project: '/p/Werkbank', version: '1.0.0', enabled: null },
        { scope: 'managed', project: '/p/Voynich', version: '1.0.0' },
      ],
    }])
    const ui = await open($)
    expect(await ui.find({ type: 'Text', text: /^Projekt · Werkbank$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^managed · Voynich$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ · (an|aus)$/ })).toBeUndefined()
  })

  // The same from the state, as an earlier version stored it: the places are there, their state is not. The loader,
  // which would turn that into null, does not run when there is a list already.
  test('a stored place without a state names none either', DE, async ($: any, on: any) => {
    const calls = engine(on, [])
    const stored = { ...base, id: 'stored@market', version: '1.0.0', enabled: true, places: [{ scope: 'user', project: null, version: '1.0.0' }, { scope: 'project', project: '/p/Werkbank', version: '1.0.0' }] }
    const held = new Map<string, unknown>([['mb_natives', [stored]]])
    on('state.get', (_$: any, e: any) => ({ value: { value: held.get(e.key), version: 0 } }))
    on('state.set', (_$: any, e: any) => {
      held.set(e.key, e.value)
      return { value: { isSet: true, version: 1 } }
    })
    const ui = await open($)
    expect(calls.some(c => c[2] === 'native' && c[3] === 'list')).toBe(false)
    expect(await ui.find({ type: 'Text', text: /^Projekt · Werkbank$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ · (an|aus)$/ })).toBeUndefined()
  })

  // The window compares versions as the tool does: as runs of digits, not as floating-point numbers.
  test('versions are compared digit by digit: 2^53 and 2^53 + 1 differ, leading zeros do not', DE, async ($: any, on: any) => {
    const two = (id: string, a: string, b: string) => ({ ...base, id, version: a, places: [{ scope: 'user', project: null, version: a, enabled: true }, { scope: 'project', project: `/p/${id.split('@')[0]}`, version: b, enabled: true }] })
    engine(on, [two('big@market', '1.9007199254740993', '1.9007199254740992'), two('zeros@market', '1.2', '1.02.0')])
    const ui = await open($)
    expect(await ui.find({ type: 'Text', text: /\(vermerkt 1\.9007199254740992\)/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /\(vermerkt 1\.02\.0\)/ })).toBeUndefined()
  })

  // 40 columns are about 320 pixels. The row is allowed to wrap, and nothing of it is left out.
  test('narrow: the row of a plugin the box does not manage wraps and keeps its parts', DE, async ($: any, on: any) => {
    engine(on, [{ ...EVEN, id: 'a-rather-long-plugin-name@claude-plugins-official' }])
    const ui = await open($, 40)
    const row = await ui.find({ key: 'no-a-rather-long-plugin-name@claude-plugins-official' })
    expect(row.props.flexWrap).toBe('wrap')
    expect(row.text).toContain('● a-rather-long-plugin-name@claude-plugins-official')
    expect(row.text).toContain('· 2 Orte')
    expect(await ui.find({ key: 'nad-a-rather-long-plugin-name@claude-plugins-official' })).toBeDefined()
  })

  test('an empty version of a place is not called stale', DE, async ($: any, on: any) => {
    engine(on, [{ ...base, id: 'blank@market', version: 'a3f9c12', places: [{ scope: 'user', project: null, version: '', enabled: true }, { scope: 'project', project: '/p/a', version: 'a3f9c12', enabled: true }] }])
    const ui = await open($)
    expect(await ui.find({ type: 'Text', text: /· 2 Orte/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Eintrag veraltet/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /vermerkt/ })).toBeUndefined()
  })
})

describe('Natively managed plugins in the window', () => {
  test('managed and other installed plugins are listed', DE, async ($: any, on: any) => {
    engine(on)
    const ui = await open($)
    expect(await ui.find({ type: 'Text', text: /Nativ verwaltet/ })).toBeDefined()
    expect(await ui.find({ key: 'nt-skills-pack@market' })).toBeDefined()
    expect(await ui.find({ key: 'nt-foreign@market' })).toBeDefined()
    expect(await ui.find({ key: 'nad-csharp-lsp@claude-plugins-official' })).toBeDefined()
  })

  test('an untrusted plugin is not switched on', DE, async ($: any, on: any) => {
    const calls = engine(on)
    const ui = await open($)
    await ui.press({ key: 'nt-foreign@market' })
    expect(calls.some(c => c[2] === 'native' && c[3] === 'enable')).toBe(false)
    await ui.press({ key: 'nt-skills-pack@market' })
    expect(calls.some(c => c[2] === 'native' && c[3] === 'disable' && c[4] === 'skills-pack@market')).toBe(true)
  })

  test('details: parts and token cost; a secret has no field and no value', DE, async ($: any, on: any) => {
    engine(on)
    const ui = await open($)
    await ui.press({ key: 'nx-skills-pack@market' })
    await new Promise(done => (globalThis as any).setTimeout(done, 30))
    expect(await ui.find({ type: 'Text', text: /Skills \(2\): a, b/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /~120 Token/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /🔑 gesetzt/ })).toBeDefined()
    expect(await ui.find({ key: 'nin-skills-pack@market-apiKey' })).toBeUndefined()
    expect(await ui.find({ key: 'ns-skills-pack@market-apiKey' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: new RegExp(SECRET) })).toBeUndefined()
    expect(await ui.find({ key: 'nsel-skills-pack@market-mode' })).toBeDefined()
  })

  test('a plain option goes through stdin, never as an argument', DE, async ($: any, on: any) => {
    const calls = engine(on)
    const ui = await open($)
    await ui.press({ key: 'nx-skills-pack@market' })
    await new Promise(done => (globalThis as any).setTimeout(done, 30))
    await ui.select({ key: 'nsel-skills-pack@market-mode', value: 'slow' })
    const set = calls.find(c => c[2] === 'native' && c[3] === 'set')
    expect(set).toBeDefined()
    expect(set!.join(' ')).not.toContain('slow')
  })

  test('trust, then the active profile decides; adopt takes over an installed plugin', DE, async ($: any, on: any) => {
    const calls = engine(on)
    const ui = await open($)
    await ui.press({ key: 'nx-foreign@market' })
    await new Promise(done => (globalThis as any).setTimeout(done, 30))
    await ui.press({ key: 'ntr-foreign@market' })
    expect(calls.some(c => c[2] === 'native' && c[3] === 'trust' && c[4] === 'foreign@market')).toBe(true)
    expect(calls.some(c => c[2] === 'native' && c[3] === 'profile')).toBe(true)
    await ui.press({ key: 'nad-csharp-lsp@claude-plugins-official' })
    expect(calls.some(c => c[2] === 'native' && c[3] === 'adopt' && c[4] === 'csharp-lsp@claude-plugins-official')).toBe(true)
  })

  test('Claude Code\'s built-in mods: listed, switchable ones switched through the CLI', DE, async ($: any, on: any) => {
    const calls = engine(on)
    const ui = await open($)
    await new Promise(done => (globalThis as any).setTimeout(done, 50))
    expect(await ui.find({ type: 'Text', text: /Eingebaut in Claude Code/ })).toBeDefined()
    expect(await ui.find({ key: 'bt-you-should-know' })).toBeDefined()
    // telemetry follows the analytics setting: shown, but no switch
    expect(await ui.find({ key: 'bt-telemetry' })).toBeUndefined()
    await ui.press({ key: 'bt-you-should-know' })
    await new Promise(done => (globalThis as any).setTimeout(done, 50))
    expect(calls.some(c => c.includes('builtin-on') && c.includes('you-should-know'))).toBe(true)
  })
})
