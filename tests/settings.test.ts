import { describe, expect, mock, test } from 'claude-code/testing'

import { CATALOG } from '../mods/settings/hooks/catalog'
import { compatIssues, failedLinks, findPrefix, osFromUname } from '../mods/settings/hooks/register'

// The tests read the German texts; the box itself defaults to English.
const DE = { options: { language: 'de' } }

const PANE = { component: 'Pane', requestId: 'mod-box-settings', props: { bodyColumns: 100 } }
const owner = { plugin: 'mod-box', tier: 'user' }

function rows() {
  return [
    { key: 'theme', label: 'Theme', kind: 'choice', value: 'dark', options: ['dark', 'light'], provider: { plugin: 'engine', tier: 'core' }, isLocked: false },
    { key: 'mod-box.blastRadius', label: 'Blast Radius', description: 'Hält riskante Befehle an.', kind: 'boolean', value: true, provider: owner, isLocked: false },
    { key: 'mod-box.nextSteps', label: 'Next Steps', description: 'Ein Haiku-Aufruf je Antwort.', kind: 'boolean', value: false, provider: owner, isLocked: false },
    { key: 'mod-box.savvyProgress', label: 'Savvy Progress', kind: 'boolean', value: true, provider: owner, isLocked: false },
    { key: 'mod-box.savvyLanguage', label: 'Savvy Progress: Sprache', kind: 'choice', value: 'auto', options: ['auto', 'en', 'ru'], provider: owner, isLocked: false },
    { key: 'mod-box.filetree', label: 'Filetree', kind: 'boolean', value: true, provider: owner, isLocked: false },
    { key: 'mod-box.filetreeOpen', label: 'Filetree: Öffnen mit', kind: 'text', value: '', provider: owner, isLocked: false },
  ]
}

let clock: any = null

function engine(on: any, extra: unknown[] = []) {
  clock = mock.clock(on)
  mock.store(on)
  const sets: Array<{ key: string; value: unknown }> = []
  on('command.register', () => ({ value: {} }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.start', (_$: any, e: any) => ({ sessionId: 's', cwd: e.cwd }))
  on('config.list', () => ({ value: [...rows(), ...extra] }))
  on('config.set', (_$: any, e: any) => {
    sets.push({ key: e.key, value: e.value })
    return { value: e.value }
  })
  return sets
}

const pane = ($: any, surface: 'terminal' | 'desktop') => $.ui.mount({ plugin: 'mod-box', surface, ...PANE })

describe('Settings window', () => {
  for (const surface of ['terminal', 'desktop'] as const) {
    test(`shows only the box rows (${surface})`, DE, async ($: any, on: any) => {
      engine(on)
      const ui = await pane($, surface)
      expect(await ui.find({ type: 'Text', text: /Blast Radius/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /💰/ })).toBeDefined()
      expect(await ui.find({ key: 'sel-savvyLanguage' })).toBeUndefined() // collapsed
      await ui.press({ key: 'exp-savvyProgress' })
      expect(await ui.find({ type: 'Text', text: /^Theme$/ })).toBeUndefined()
      expect(await ui.find({ key: 'sel-savvyLanguage' })).toBeDefined()
    })

    test(`shows what a mod may do (${surface})`, DE, async ($: any, on: any) => {
      engine(on)
      const ui = await pane($, surface)
      expect(await ui.find({ type: 'Text', text: /Darf:/ })).toBeUndefined() // collapsed: marks only
      await ui.press({ key: 'exp-filetree' })
      expect(await ui.find({ type: 'Text', text: /Darf: .*schreibt Dateien.*startet Programme [(].*git/ })).toBeDefined()
    })

    test(`saves switches and parameters via config.set (${surface})`, DE, async ($: any, on: any) => {
      const sets = engine(on)
      const ui = await pane($, surface)
      await ui.press({ key: 't-nextSteps' })
      await ui.press({ key: 't-blastRadius' })
      await ui.press({ key: 'exp-savvyProgress' })
      await ui.press({ key: 'exp-filetree' })
      await ui.select({ key: 'sel-savvyLanguage', value: 'en' })
      await ui.input({ key: 'in-filetreeOpen', text: 'code {path}' })
      expect(sets).toEqual([
        { key: 'mod-box.nextSteps', value: true },
        { key: 'mod-box.blastRadius', value: false },
        { key: 'mod-box.savvyLanguage', value: 'en' },
        { key: 'mod-box.filetreeOpen', value: 'code {path}' },
      ])
    })
  }
})

describe('Profiles and sources', () => {
  test('profile "guards only" sets only the differing switches', DE, async ($: any, on: any) => {
    const sets = engine(on)
    const ui = await pane($, 'terminal')
    await ui.press({ key: 'tab-profiles' })
    await ui.press({ key: 'prof-b-guards' })
    expect(sets).toEqual([
      { key: 'mod-box.savvyProgress', value: false },
      { key: 'mod-box.filetree', value: false },
    ])
  })

  test('sources: show the catalog and import a mod', DE, async ($: any, on: any) => {
    engine(on)
    const calls: string[][] = []
    on('process.run', (_$: any, e: any) => {
      calls.push([...e.argv])
      const out = e.argv[2] === 'catalog'
        ? { ok: true, sources: [{ kind: 'link', name: 'sammlung', link: 'owner/repo', dir: '/c', plugins: [
            { name: 'token-weather', description: 'Wetter', isMod: true, extras: [], imported: null, verdict: 'integrate', reasons: [], components: { modules: ['./register.ts'], commands: ['/weather'] } },
            { name: 'skills-only', description: 'nur Skills', isMod: false, extras: ['skills'], imported: null, verdict: 'native', reasons: ['Hat Skills'], components: { skills: ['a'] } },
          ] }] }
        : { ok: true, id: 'token-weather', toggle: 'tokenWeather', notes: ['Hinweis A'] }
      return { value: { exitCode: 0, stdout: JSON.stringify(out) + '\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    on('command.run', () => ({ text: '' }))
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' })
    const ui = await pane($, 'terminal')
    await ui.press({ key: 'tab-sources' })
    await ui.input({ key: 'link-new', text: 'owner/repo' })
    expect(calls.filter(c => c[2] === 'catalog').at(-1)?.slice(3)).toEqual(['--url', 'owner/repo', '--lang', 'de'])
    expect(await ui.find({ type: 'Text', text: /token-weather/ })).toBeDefined()
    // a plugin with skills cannot go into the box, but can be installed natively
    expect(await ui.find({ key: 'imp-owner/repo-skills-only' })).toBeUndefined()
    expect(await ui.find({ key: 'nat-owner/repo-skills-only' })).toBeDefined()
    await ui.press({ key: 'imp-owner/repo-token-weather' })
    const imp = calls.find(c => c[2] === 'import')
    expect(imp?.[1]?.endsWith('/tools/box.mjs')).toBe(true)
    expect(imp?.slice(2)).toEqual(['import', '--url', 'owner/repo', '--plugin', 'token-weather', '--strategy', 'auto', '--lang', 'de'])
    expect(await ui.find({ type: 'Text', text: /Hinweis A/ })).toBeDefined()
  })

  test('community catalogue: search, see what a mod may do, import it', DE, async ($: any, on: any) => {
    engine(on)
    const calls: string[][] = []
    on('process.run', (_$: any, e: any) => {
      calls.push([...e.argv])
      const out = e.argv[2] === 'modcat'
        ? { ok: true, total: 2, count: 4000, generated: '2026-10-13', mods: [
            { name: 'split-view', repo: 'someone/split-view', path: '', url: 'https://github.com/someone/split-view', description: 'Diffs side by side', reach: { level: 1, name: 'draws', labels: ['draws'] }, license: 'MIT', stars: 12, pushedAt: '2026-10-12', validated: 'passed', inBox: false },
            { name: 'prompt-rail', repo: 'oikon48/prompt-rail', path: '', url: '', description: 'Rail', reach: { level: 2, name: 'writes or runs', labels: ['runs commands'] }, license: 'MIT', stars: 30, pushedAt: null, validated: 'passed', inBox: true },
          ] }
        : e.argv[2] === 'import' ? { ok: true, id: 'split-view', toggle: 'splitView', notes: [] } : { ok: true, sources: [] }
      return { value: { exitCode: 0, stdout: JSON.stringify(out) + '\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    on('command.run', () => ({ text: '' }))
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' })
    const ui = await pane($, 'terminal')
    await ui.press({ key: 'tab-sources' })
    await ui.input({ key: 'modcat-q', text: 'diff' })
    expect(calls.find(c => c[2] === 'modcat')?.slice(3)).toEqual(['--query', 'diff', '--limit', '20', '--lang', 'de'])
    expect(await ui.find({ type: 'Text', text: /2 Treffer von 4000 Mods/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /writes or runs/ })).toBeDefined()
    // already in the box: no import button
    expect(await ui.find({ key: 'mc-imp-oikon48/prompt-rail:prompt-rail' })).toBeUndefined()
    await ui.press({ key: 'mc-imp-someone/split-view:split-view' })
    expect(calls.find(c => c[2] === 'import')?.slice(2, 7)).toEqual(['import', '--url', 'https://github.com/someone/split-view', '--plugin', 'split-view'])
  })
})

describe('Language and design', () => {
  test('English UI', { options: { language: 'en' } }, async ($: any, on: any) => {
    engine(on)
    const ui = await pane($, 'terminal')
    expect(await ui.find({ key: 'tab-profiles' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /[0-9]+ on$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /General/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /kostet Token/ })).toBeUndefined()
  })

})

describe('Upstream updates', () => {
  test('check, show the diff, apply', DE, async ($: any, on: any) => {
    engine(on)
    const calls: string[][] = []
    const opened: string[] = []
    on('command.run', () => ({ text: '' }))
    on('ui.open', (_$: any, e: any) => {
      opened.push(e.id)
      return { value: { isPlaced: true } }
    })
    on('process.run', (_$: any, e: any) => {
      const argv = [...e.argv]
      calls.push(argv)
      const cmd = argv[2]
      const out =
        cmd === 'updates'
          ? { ok: true, mods: [
              { id: 'blast-radius', status: 'update', from: 'aaa1111', to: 'bbb2222', changed: ['hooks/blast-radius.mjs'], added: [], removed: [] },
              { id: 'filetree', status: 'current', from: 'ccc3333', to: 'ccc3333', changed: [], added: [], removed: [] },
            ] }
          : cmd === 'diff'
            ? { ok: true, from: 'aaa1111', to: 'bbb2222', diff: '--- a/hooks/blast-radius.mjs\n+++ b/hooks/blast-radius.mjs\n@@ -1 +1 @@\n-alt\n+neu\n' }
            : { ok: true, from: 'aaa1111', to: 'bbb2222', files: 1, notes: [] }
      return { value: { exitCode: 0, stdout: JSON.stringify(out) + '\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    })
    const ui = await pane($, 'terminal')
    await ui.press({ key: 'tab-sources' })
    await ui.press({ key: 'upd-check' })
    expect(await ui.find({ type: 'Text', text: /aaa1111 → bbb2222/ })).toBeDefined()
    expect(await ui.find({ key: 'upd-apply-filetree' })).toBeUndefined()
    // the mod's own row says so too
    await ui.press({ key: 'tab-mods' })
    expect(await ui.find({ type: 'Text', text: /⬆ Update/ })).toBeDefined()
    await ui.press({ key: 'tab-sources' })
    await ui.press({ key: 'upd-diff-blast-radius' })
    expect(opened).toContain('mod-box-diff')
    await ui.press({ key: 'upd-apply-blast-radius' })
    expect(calls.find(c => c[2] === 'update')?.slice(2, 4)).toEqual(['update', 'blast-radius'])
    expect(await ui.find({ type: 'Text', text: /Update blast-radius/ })).toBeDefined()
  })

  // cache-tax is a copied folder without a row of its own: Cache Meter is built from it.
  for (const [id, isMarked] of [['cache-tax', true], ['no-such-mod', false]] as const) {
    test(`an update of ${id}: the row of the mod built from it ${isMarked ? 'carries' : 'does not carry'} the mark`, DE, async ($: any, on: any) => {
      expect(CATALOG.find(m => m.id === 'cache-meter')?.copies).toEqual(['cache-tax'])
      engine(on, [{ key: 'mod-box.cacheMeter', label: 'Cache Meter', kind: 'boolean', value: true, provider: owner, isLocked: false }])
      on('command.run', () => ({ text: '' }))
      on('process.run', (_$: any, e: any) => {
        const out = e.argv[2] === 'updates' ? { ok: true, mods: [{ id, status: 'update', from: 'aaa1111', to: 'bbb2222', changed: ['hooks/register.ts'], added: [], removed: [] }] } : { ok: true }
        return { value: { exitCode: 0, stdout: JSON.stringify(out) + '\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
      })
      const ui = await pane($, 'terminal')
      await ui.press({ key: 'tab-sources' })
      await ui.press({ key: 'upd-check' })
      await ui.press({ key: 'tab-mods' })
      expect(await ui.find({ type: 'Text', text: /Cache.Meter/ })).toBeDefined()
      const mark = await ui.find({ type: 'Text', text: /⬆ Update/ })
      if (isMarked) expect(mark).toBeDefined()
      else expect(mark).toBeUndefined()
    })
  }
})

describe('Diagnosis', () => {
  test('detects failed box hooks in the trace', () => {
    const trace = [
      { plugin: 'mod-box', outcome: 'returned' },
      { plugin: 'mod-box', outcome: 'kept' },
      { plugin: 'mod-box', outcome: 'skipped', reason: 'bypassed by other' },
      { plugin: 'mod-box', outcome: 'skipped' },
      { plugin: 'fremd', outcome: 'expired' },
      { plugin: 'engine', outcome: 'returned' },
    ]
    expect(failedLinks(trace, 'mod-box')).toEqual(['kept', 'skipped'])
  })

  test('failing hooks show up in the tab', DE, async ($: any, on: any) => {
    // Deliberately without command.register: the session.start hooks that register commands fail.
    clock = mock.clock(on)
    mock.store(on)
    on('ui.toast', () => ({ value: undefined }))
    on('config.list', () => ({ value: rows() }))
    on('session.start', (_$: any, e: any) => ({ sessionId: 's', cwd: e.cwd }))
    on('session.id', () => ({ value: 's' }))
    on('session.cwd', () => ({ value: '/work' }))
    on('session.usage', () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }))
    on('env.get', () => ({ value: undefined }))
    on('fs.exists', () => ({ value: false }))
    on('fs.stat', () => ({ value: undefined }))
    on('session.version', () => ({ value: { version: '2.1.293' } }))
    on('process.run', () => ({ value: { exitCode: 0, stdout: 'v1\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' })
    await clock.advance(5000)
    const ui = await pane($, 'terminal')
    await ui.press({ key: 'tab-diag' })
    expect(await ui.find({ type: 'Text', text: /✘ session\.start/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /command\.register/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /in Frage/ })).toBeDefined()
  })
})

describe('Prefix of the /config rows', () => {
  test('mod-box. and mod-box@marketplace. are recognised', () => {
    expect(findPrefix(['theme', 'mod-box.blastRadius'], 'mod-box', ['blastRadius'])).toBe('mod-box.')
    expect(findPrefix(['theme', 'mod-box@mod-box.language', 'mod-box@mod-box.blastRadius'], 'mod-box', ['blastRadius'])).toBe('mod-box@mod-box.')
    expect(findPrefix(['other.blastRadius'], 'mod-box', ['blastRadius'])).toBe(null)
  })
})

describe('Without /config rows (desktop app)', () => {
  test('builds the rows itself and writes settings.json', DE, async ($: any, on: any) => {
    mock.clock(on)
    mock.store(on)
    let file = JSON.stringify({ model: 'opus', pluginConfigs: { 'mod-box@inline': { options: { filetreeGlyphs: 'nerd' } } } })
    on('config.list', () => ({ value: [{ key: 'theme', label: 'Theme', kind: 'choice', value: 'dark', options: ['dark'], provider: { plugin: 'engine', tier: 'core' }, isLocked: false }] }))
    on('config.set', () => ({ deny: 'no row' }))
    on('ui.toast', () => ({ value: undefined }))
    on('env.get', (_$: any, e: any) => ({ value: e.name === 'USERPROFILE' ? 'C:/Users/x' : undefined }))
    on('fs.read', () => ({ value: file }))
    on('fs.write', (_$: any, e: any) => {
      if (/settings\.json$/.test(e.path)) file = e.text
      return { value: undefined }
    })
    on('command.run', () => ({ text: '' }))
    const ui = await $.ui.mount({ plugin: 'mod-box', surface: 'desktop', ...PANE })
    expect(await ui.find({ type: 'Text', text: /Keine Einstellungen/ })).toBeUndefined()
    expect(await ui.find({ key: 't-nextSteps' })).toBeDefined()
    await ui.press({ key: 't-nextSteps' })
    const saved = JSON.parse(file)
    expect(saved.model).toBe('opus')
    expect(saved.pluginConfigs['mod-box@inline'].options).toEqual({ filetreeGlyphs: 'nerd', nextSteps: true })
  })
})

describe('Compatibility', () => {
  test('reads the system from uname', () => {
    expect(osFromUname('Darwin')).toBe('mac')
    expect(osFromUname('Linux')).toBe('linux')
    expect(osFromUname('MINGW64_NT-10.0-26300')).toBe('windows')
    expect(osFromUname('FreeBSD')).toBe(null)
  })

  test('an unknown system raises no OS warning', () => {
    const c = { surfaces: ['terminal'], os: ['windows'], needs: [] }
    expect(compatIssues(c, { os: '', surface: 'terminal', missing: [] })).toEqual([])
  })

  test('names what is missing here', () => {
    const c = { surfaces: ['terminal', 'desktop'], os: ['windows'], needs: ['gh', 'git'] }
    expect(compatIssues(c, { os: 'windows', surface: 'desktop', missing: [] })).toEqual([])
    const issues = compatIssues(c, { os: 'linux', surface: 'mobile', missing: ['gh'] }).map(x => x.en)
    expect(issues).toEqual(['terminal, desktop app only', 'Windows only', 'needs gh (signed in)'])
  })
})
