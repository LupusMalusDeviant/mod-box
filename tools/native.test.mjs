// node --test tools/native.test.mjs
// Native management end to end, in a throwaway Claude Code profile (CLAUDE_CONFIG_DIR) with a local
// marketplace made of the fixture plugins: install (off until trusted), trust, switch, details,
// options with a secret, profiles, update with a diff, adopt, uninstall. Needs Claude Code on this
// machine; nothing touches your real profile.
import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, afterEach, before, beforeEach, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { fixturePlugins } from './fixture-plugins.mjs'
import { compareVersions, groupByPlugin, hashTree, inPlaceOrder, movedPlace, placeEnabled, sameVersion, switchByProfile, update } from './native.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let tmp, env, market, exe

function box(args, input, cwd) {
  try {
    const out = execFileSync(process.execPath, [path.join(REPO, 'tools', 'box.mjs'), ...args, '--lang', 'en'], { encoding: 'utf8', env, input, cwd, timeout: 300_000, stdio: ['pipe', 'pipe', 'pipe'] })
    return { raw: out, ...JSON.parse(out.trim().split('\n').pop()) }
  } catch (err) {
    const out = String(err.stdout ?? '')
    return { raw: out + String(err.stderr ?? ''), ...JSON.parse(out.trim().split('\n').pop() || '{"ok":false}') }
  }
}

function claude(args, cwd) {
  return execFileSync(exe, args, { encoding: 'utf8', env, cwd, timeout: 300_000, stdio: ['ignore', 'pipe', 'pipe'] })
}

function findExe() {
  const base = path.join(process.env.APPDATA ?? '', 'Claude', 'claude-code')
  const found = []
  if (fs.existsSync(base)) for (const v of fs.readdirSync(base)) for (const h of fs.existsSync(path.join(base, v)) && fs.statSync(path.join(base, v)).isDirectory() ? fs.readdirSync(path.join(base, v)) : []) {
    const e = path.join(base, v, h, process.platform === 'win32' ? 'claude.exe' : 'claude')
    if (fs.existsSync(e)) found.push([v, e])
  }
  found.sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
  if (found.length) return found.pop()[1]
  // npm install -g (as in CI): the binary inside the package, not the .cmd shim
  try {
    const root = execSync('npm root -g', { encoding: 'utf8' }).trim()
    const e = path.join(root, '@anthropic-ai', 'claude-code', 'bin', process.platform === 'win32' ? 'claude.exe' : 'claude')
    if (fs.existsSync(e)) return e
  } catch {
    // no npm
  }
  return 'claude'
}

before(() => {
  // A short path: Windows refuses long ones inside git clones.
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mbn-'))
  market = path.join(tmp, 'market')
  fixturePlugins(market)
  env = { ...process.env, CLAUDE_CONFIG_DIR: path.join(tmp, 'cfg'), MODBOX_HOME: path.join(tmp, 'mb') }
  delete env.CLAUDE_CODE_PLUGIN_DIRS
  fs.mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true })
  exe = findExe()
  claude(['plugin', 'marketplace', 'add', market])
})
after(() => fs.rmSync(tmp, { recursive: true, force: true }))

// Contract 0004: one entry per plugin, its places beside it.
describe('one entry per plugin', () => {
  // `on` is what the place's settings file would say (true, false, or null for nothing). Claude Code's own
  // `enabled` is the same on every entry of a plugin and is not what the places show: it is set to the opposite
  // here, so a test that passes cannot have read it.
  const entry = (scope, projectPath, version, more = {}) => ({ id: 'relay@mod-box', scope, projectPath, version, on: true, installPath: `/cache/${version}`, ...more })
  const group = list =>
    groupByPlugin(
      list.map(e => ({ ...e, enabled: e.on !== true })),
      (id, scope, project) => list.find(e => e.id === id && e.scope === scope && (e.projectPath ?? null) === project)?.on ?? null,
    )

  test('three entries of one id become one, the user first, then by project', () => {
    const out = group([
      entry('project', 'X:\\w\\Werkbank', '0.5.0', { hasUserConfig: true }),
      entry('user', undefined, '0.4.0', { errors: ['e1'] }),
      entry('project', 'X:\\w\\Voynich', '0.4.0', { on: false, errors: ['e1', 'e2'] }),
      { id: 'other@market', scope: 'user', version: '1.0.0', on: false },
    ])
    assert.equal(out.length, 2)
    const relay = out.find(p => p.id === 'relay@mod-box')
    assert.deepEqual(relay.places, [
      { scope: 'user', project: null, version: '0.4.0', enabled: true },
      { scope: 'project', project: 'X:\\w\\Voynich', version: '0.4.0', enabled: false },
      { scope: 'project', project: 'X:\\w\\Werkbank', version: '0.5.0', enabled: true },
    ])
    assert.equal(relay.version, '0.5.0')
    assert.equal(relay.installPath, '/cache/0.5.0')
    assert.equal(relay.hasUserConfig, true)
    assert.equal(relay.enabled, true)
    assert.deepEqual(relay.errors, ['e1', 'e2'])
    const other = out.find(p => p.id === 'other@market')
    assert.equal(other.enabled, false)
    assert.deepEqual(other.places, [{ scope: 'user', project: null, version: '1.0.0', enabled: false }])
  })

  test('the version is the highest as numbers: 0.10.0 beats 0.9.0, and any number beats what is none', () => {
    assert.equal(compareVersions('0.10.0', '0.9.0'), 1)
    assert.equal(compareVersions('0.9.0', '0.10.0'), -1)
    assert.equal(compareVersions('1.0', '1.0.0'), 0)
    assert.equal(compareVersions('1.0.0', 'unknown'), 1)
    assert.equal(compareVersions('', '0.0.1'), -1)
    assert.equal(compareVersions('abc', 'def'), 0)
    // numbers beyond what a floating-point value holds apart (2^53 and 2^53 + 1), and leading zeros
    assert.equal(compareVersions('1.9007199254740993', '1.9007199254740992'), 1)
    assert.equal(sameVersion('1.9007199254740993', '1.9007199254740992'), false)
    const huge = '1.' + '9'.repeat(400)
    assert.equal(compareVersions(huge, huge), 0)
    assert.equal(compareVersions(huge, '1.' + '9'.repeat(399)), 1)
    assert.equal(sameVersion('1.02.0', '1.2'), true)
    assert.equal(compareVersions('1.010', '1.9'), 1)
    assert.equal(group([entry('user', undefined, '0.9.0'), entry('project', '/a', '0.10.0'), entry('project', '/b', 'unknown')])[0].version, '0.10.0')
  })

  test('four ranks: numbers with a dot, other text, "unknown", empty', () => {
    // a commit hash beats "unknown" and empty, whichever comes first
    assert.equal(compareVersions('a3f9c12b4e01', 'unknown'), 1)
    assert.equal(compareVersions('', 'a3f9c12b4e01'), -1)
    assert.equal(compareVersions('unknown', ''), 1)
    // a hash of digits only is text, not a huge version; so is a number without a dot
    assert.equal(compareVersions('4829103', '0.5.0'), -1)
    assert.equal(compareVersions('7', '0.0.1'), -1)
    // a leading v is a version; a pre-release is text
    assert.equal(compareVersions('v2.1', '2.0.9'), 1)
    assert.equal(compareVersions('1.0.0-rc.1', '0.0.1'), -1)
    for (const first of ['unknown', '']) {
      const p = group([entry('user', undefined, first), entry('project', '/a', 'a3f9c12b4e01')])[0]
      assert.equal(p.version, 'a3f9c12b4e01')
      assert.equal(p.installPath, '/cache/a3f9c12b4e01')
    }
    // among equals the place that comes first stays: the user's
    assert.equal(group([entry('project', '/a', 'bbbbbbb'), entry('user', undefined, 'aaaaaaa')])[0].version, 'aaaaaaa')
  })

  test('the same version: equal as numbers or the same text, two hashes are not', () => {
    assert.equal(sameVersion('1.0', '1.0.0'), true)
    assert.equal(sameVersion('v1.2', '1.2.0'), true)
    assert.equal(sameVersion('aaaaaaa', 'aaaaaaa'), true)
    assert.equal(sameVersion('aaaaaaa', 'bbbbbbb'), false)
    assert.equal(sameVersion('1.0.0', '1.0.1'), false)
    assert.equal(sameVersion('', ''), true)
    assert.equal(sameVersion('unknown', ''), false)
  })

  test('enabled is the place the switch works on: the user\'s where there is one', () => {
    const on = (scope, projectPath, state) => entry(scope, projectPath, '1.0.0', { on: state })
    // off for the user, on in a project: the dot is off, so a click enables
    const split = group([on('project', '/a', true), on('user', undefined, false)])[0]
    assert.equal(split.enabled, false)
    assert.deepEqual(split.places.map(p => p.enabled), [false, true])
    assert.equal(group([on('project', '/a', false), on('user', undefined, true)])[0].enabled, true)
    // no place with the user: on when any place is
    assert.equal(group([on('project', '/a', false), on('project', '/b', true)])[0].enabled, true)
    assert.equal(group([on('project', '/a', false), on('local', '/a', false)])[0].enabled, false)
    // the user's state is not known: as if there were no such place; a place nobody knows the state of is null
    const blind = group([on('user', undefined, null), on('project', '/a', true)])[0]
    assert.equal(blind.enabled, true)
    assert.deepEqual(blind.places.map(p => p.enabled), [null, true])
    assert.equal(group([on('user', undefined, null), on('project', '/a', null)])[0].enabled, false)
  })

  test('the state of a place is read from its settings file; a missing file or entry is null', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbs-'))
    const old = process.env.CLAUDE_CONFIG_DIR
    try {
      const write = (file, enabledPlugins) => {
        fs.mkdirSync(path.dirname(file), { recursive: true })
        fs.writeFileSync(file, JSON.stringify({ enabledPlugins }))
      }
      process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'cfg')
      const project = path.join(dir, 'proj')
      write(path.join(dir, 'cfg', 'settings.json'), { 'a@m': false, 'odd@m': 'yes' })
      write(path.join(project, '.claude', 'settings.json'), { 'a@m': true })
      write(path.join(project, '.claude', 'settings.local.json'), { 'a@m': false })
      assert.equal(placeEnabled('a@m', 'user', null), false)
      assert.equal(placeEnabled('a@m', 'project', project), true)
      assert.equal(placeEnabled('a@m', 'local', project), false)
      // no entry, not a boolean, no file, a place without a file here
      assert.equal(placeEnabled('b@m', 'user', null), null)
      assert.equal(placeEnabled('odd@m', 'user', null), null)
      assert.equal(placeEnabled('a@m', 'project', path.join(dir, 'nowhere')), null)
      assert.equal(placeEnabled('a@m', 'managed', project), null)
      assert.equal(placeEnabled('a@m', 'project', null), null)
      // and through the grouping, without a state function: off for the user, on in the project
      const p = groupByPlugin([
        { id: 'a@m', scope: 'user', version: '1.0.0', enabled: true },
        { id: 'a@m', scope: 'project', projectPath: project, version: '1.0.0', enabled: true },
      ])[0]
      assert.equal(p.enabled, false)
      assert.deepEqual(p.places.map(place => place.enabled), [false, true])
      // and the other way round: on for the user, off in the project
      write(path.join(dir, 'cfg', 'settings.json'), { 'a@m': true })
      write(path.join(project, '.claude', 'settings.json'), { 'a@m': false })
      const q = groupByPlugin([
        { id: 'a@m', scope: 'project', projectPath: project, version: '1.0.0', enabled: false },
        { id: 'a@m', scope: 'user', version: '1.0.0', enabled: false },
      ])[0]
      assert.equal(q.enabled, true)
      assert.deepEqual(q.places.map(place => [place.scope, place.enabled]), [['user', true], ['project', false]])
      // a byte order mark in front (as Windows PowerShell writes it) is passed over
      const marked = path.join(dir, 'marked')
      fs.mkdirSync(path.join(marked, '.claude'), { recursive: true })
      fs.writeFileSync(path.join(marked, '.claude', 'settings.json'), '﻿' + JSON.stringify({ enabledPlugins: { 'a@m': true } }))
      assert.equal(placeEnabled('a@m', 'project', marked), true)
      // more than 1 MiB is not read, though what it says is plain
      const huge = path.join(dir, 'huge')
      fs.mkdirSync(path.join(huge, '.claude'), { recursive: true })
      fs.writeFileSync(path.join(huge, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'a@m': true }, pad: 'x'.repeat(1024 * 1024) }))
      assert.equal(placeEnabled('a@m', 'project', huge), null)
      // a folder where the file should be
      const odd = path.join(dir, 'odd')
      fs.mkdirSync(path.join(odd, '.claude', 'settings.json'), { recursive: true })
      assert.equal(placeEnabled('a@m', 'project', odd), null)
      // a relative project path is not read against the folder the tool runs in
      const cwd = process.cwd()
      process.chdir(dir)
      try {
        assert.equal(placeEnabled('a@m', 'project', 'proj'), null)
        assert.equal(placeEnabled('a@m', 'project', path.resolve('proj')), false)
      } finally {
        process.chdir(cwd)
      }
      // a name every object has is no entry
      assert.equal(placeEnabled('constructor', 'user', null), null)
    } finally {
      if (old === undefined) delete process.env.CLAUDE_CONFIG_DIR
      else process.env.CLAUDE_CONFIG_DIR = old
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test('the order of the places does not depend on the system: by character, project before local', () => {
    const scopes = list => list.map(p => `${p.scope}:${p.projectPath ?? ''}`)
    const mixed = [entry('zeta', '/a', '1.0.0'), entry('local', '/a', '1.0.0'), entry('project', '/ä', '1.0.0'), entry('project', '/a', '1.0.0'), entry('project', '/Z', '1.0.0'), entry('user', undefined, '1.0.0')]
    assert.deepEqual(scopes(inPlaceOrder(mixed)), ['user:', 'project:/Z', 'project:/a', 'local:/a', 'zeta:/a', 'project:/ä'])
    assert.deepEqual(scopes(inPlaceOrder([...mixed].reverse())), ['user:', 'project:/Z', 'project:/a', 'local:/a', 'zeta:/a', 'project:/ä'])
  })

  test('an update is reported for one place, the same before and after: the one that moved', () => {
    const key = p => (p ? `${p.scope}:${p.projectPath ?? ''}@${p.version}` : null)
    const pair = (before, after) => {
      const m = movedPlace(before, after)
      return m ? [key(m.before), key(m.after)] : null
    }
    const user = v => entry('user', undefined, v)
    const proj = (v, more) => entry('project', '/w', v, more)
    // the user's place moved, the highest version sits in the project and stayed
    assert.deepEqual(pair([user('0.4.0'), proj('0.5.0')], [user('0.5.0'), proj('0.5.0')]), ['user:@0.4.0', 'user:@0.5.0'])
    // two moved: the user's first, whichever way the list comes
    assert.deepEqual(pair([proj('0.4.0'), user('0.4.0')], [proj('0.5.0'), user('0.5.0')]),['user:@0.4.0', 'user:@0.5.0'])
    // the same version in a new folder is a move too
    assert.equal(movedPlace([user('1.0.0')], [entry('user', undefined, '1.0.0', { installPath: '/cache/new' })]).after.installPath, '/cache/new')
    // only the spelling changed: no move, so the real one in the project is reported
    assert.deepEqual(
      pair([entry('user', undefined, '1.0', { installPath: '/c/u' }), proj('0.4.0')], [entry('user', undefined, 'v1.0.0', { installPath: '/c/u' }), proj('0.5.0')]),
      ['project:/w@0.4.0', 'project:/w@0.5.0'],
    )
    // nothing moved: the place with the highest version, against itself
    assert.deepEqual(pair([user('0.4.0'), proj('0.5.0')], [user('0.4.0'), proj('0.5.0')]), ['project:/w@0.5.0', 'project:/w@0.5.0'])
    // a place appeared with a higher version: it has no before, and the project's folder is not its before
    assert.deepEqual(pair([proj('0.5.0')], [user('0.6.0'), proj('0.5.0')]), [null, 'user:@0.6.0'])
    // a place only went away: what is left, against itself, never against the one that is gone
    assert.deepEqual(pair([user('0.6.0'), proj('0.5.0')], [proj('0.5.0')]), ['project:/w@0.5.0', 'project:/w@0.5.0'])
    // no place left
    assert.equal(movedPlace([user('1.0.0')], []), null)
  })

  test('a link in a plugin folder is noted as a link and never followed', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbh-'))
    try {
      fs.writeFileSync(path.join(dir, 'a.txt'), 'a')
      fs.writeFileSync(path.join(dir, 'outside.txt'), 'secret')
      fs.mkdirSync(path.join(dir, 'plugin', 'sub'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'plugin', 'sub', 'b.txt'), 'b')
      try {
        fs.symlinkSync(path.join(dir, 'gone.txt'), path.join(dir, 'plugin', 'dead'))
        fs.symlinkSync(path.join(dir, 'outside.txt'), path.join(dir, 'plugin', 'out'))
      } catch (err) {
        // Windows without the right to make links
        t.skip(`no symlinks here: ${err.code}`)
        return
      }
      const tree = hashTree(path.join(dir, 'plugin'))
      assert.deepEqual(Object.keys(tree).sort(), ['dead', 'out', 'sub/b.txt'])
      assert.match(tree.dead, /^link:.*gone\.txt$/)
      assert.match(tree.out, /^link:.*outside\.txt$/)
      // the link to a file outside changes when the file does not: its content was never read
      fs.writeFileSync(path.join(dir, 'outside.txt'), 'another secret')
      assert.equal(hashTree(path.join(dir, 'plugin')).out, tree.out)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  test('a profile counts a switch only when something changed', () => {
    const plugin = (id, enabled, more = {}) => ({ id, enabled, managed: true, trusted: true, missing: false, ...more })
    const calls = []
    const setOne = (id, want) => {
      calls.push([id, want])
      return { unchanged: id === 'stuck@m' }
    }
    const changes = switchByProfile(
      [
        plugin('a@m', true, { places: [{ scope: 'user' }, { scope: 'project' }] }),
        plugin('stuck@m', true),
        plugin('same@m', false),
        plugin('foreign@m', true, { trusted: false }),
        plugin('other@m', true, { managed: false }),
        plugin('gone@m', true, { missing: true }),
        // installed in a project only: the switch does not reach it
        plugin('elsewhere@m', true, { places: [{ scope: 'project' }] }),
      ],
      () => false,
      setOne,
    )
    assert.deepEqual(changes, [{ id: 'a@m', enabled: false }])
    assert.deepEqual(calls, [['a@m', false], ['stuck@m', false]])
  })
})

// Contract 0004, Nachtrag 2, G6 and G7: update() itself, with a function standing in for Claude Code. It lists
// the places as they were until the update ran, and as they are after.
describe('native update, one place before and after', () => {
  const ID = 'p@m'
  let dir, oldHome, left
  const copies = () => fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('mbx-old-')).sort()
  const folder = (name, files) => {
    const d = path.join(dir, name)
    for (const [f, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true })
      fs.writeFileSync(path.join(d, f), text)
    }
    return d
  }
  const place = (scope, projectPath, version, installPath) => ({ id: ID, scope, projectPath, version, installPath })
  const standIn = (was, now, { fail = false, brokenList = false } = {}) => {
    let done = false
    return (_exe, args) => {
      if (args[1] === 'list') return { code: 0, stdout: done && brokenList ? 'not json' : JSON.stringify([...(done ? now : was), { id: 'other@m', scope: 'user', version: '9.0.0' }]), stderr: '' }
      if (args[1] === 'update' && fail) return { code: 1, stdout: '', stderr: 'no network' }
      if (args[1] === 'update') {
        done = true
        return { code: 0, stdout: JSON.stringify({ message: 'updated' }), stderr: '' }
      }
      throw new Error('unexpected: ' + args.join(' '))
    }
  }
  const run = (was, now, more) => update('claude', ID, { run: standIn(was, now, more) })
  let u1, u2, pr

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbu-'))
    oldHome = process.env.MODBOX_HOME
    process.env.MODBOX_HOME = path.join(dir, 'mb')
    left = copies()
    // the user's copy before and after, and a project's copy with files of its own
    u1 = folder('u1', { 'a.txt': 'one\n', 'gone.txt': 'x\n', 'sub/same.txt': 's\n' })
    u2 = folder('u2', { 'a.txt': 'two\n', 'new.txt': 'n\n', 'sub/same.txt': 's\n' })
    pr = folder('pr', { 'a.txt': 'project\n', 'only-project.txt': 'y\n', 'node_modules/dep/x.js': 'x\n' })
  })
  afterEach(() => {
    if (oldHome === undefined) delete process.env.MODBOX_HOME
    else process.env.MODBOX_HOME = oldHome
    fs.rmSync(dir, { recursive: true, force: true })
  })

  test('the user\'s place moved, a project holds the highest version: the user\'s own files are compared', () => {
    const r = run([place('user', undefined, '0.4.0', u1), place('project', '/w', '0.9.0', pr)], [place('user', undefined, '0.6.0', u2), place('project', '/w', '0.9.0', pr)])
    assert.deepEqual([r.ok, r.from, r.to], [true, '0.4.0', '0.6.0'])
    assert.deepEqual([r.added, r.removed, r.changed], [['new.txt'], ['gone.txt'], ['a.txt']])
    const diff = fs.readFileSync(r.diffFile, 'utf8')
    assert.match(diff, /-one/)
    assert.match(diff, /\+two/)
    assert.doesNotMatch(diff, /project/)
    assert.deepEqual(copies(), left)
  })

  test('a place appeared: it has no before, everything in it is added, nothing is removed', () => {
    const r = run([place('project', '/w', '0.5.0', pr)], [place('user', undefined, '0.6.0', u2), place('project', '/w', '0.5.0', pr)])
    assert.deepEqual([r.from, r.to], ['', '0.6.0'])
    assert.deepEqual([r.added.sort(), r.removed, r.changed], [['a.txt', 'new.txt', 'sub/same.txt'], [], []])
    assert.deepEqual(copies(), left)
  })

  test('a place only went away, or nothing moved: what is left is compared with itself', () => {
    for (const was of [[place('user', undefined, '0.6.0', u1), place('project', '/w', '0.5.0', pr)], [place('project', '/w', '0.5.0', pr)]]) {
      const r = run(was, [place('project', '/w', '0.5.0', pr)])
      assert.deepEqual([r.from, r.to], ['0.5.0', '0.5.0'])
      assert.deepEqual([r.added, r.removed, r.changed], [[], [], []])
    }
    assert.deepEqual(copies(), left)
  })

  test('links in the copy of another place do not stop the update, and are not followed', t => {
    const outside = folder('outside', { 'secret.txt': 'secret\n' })
    let made = 0
    // a link to a folder: a junction on Windows, which needs no special right
    for (const [target, name, type] of [[outside, 'linked', 'junction'], [path.join(dir, 'nowhere.txt'), 'dead', 'file']]) {
      try {
        fs.symlinkSync(target, path.join(pr, name), type)
        made++
      } catch {
        // not allowed here
      }
    }
    if (!made) {
      t.skip('no links here')
      return
    }
    const tree = hashTree(pr)
    assert.ok(!Object.keys(tree).some(f => f.includes('secret')), JSON.stringify(Object.keys(tree)))
    assert.match(tree.linked ?? '', /^link:/)
    const r = run([place('user', undefined, '0.4.0', u1), place('project', '/w', '0.9.0', pr)], [place('user', undefined, '0.6.0', u2), place('project', '/w', '0.9.0', pr)])
    assert.deepEqual([r.ok, r.from, r.to], [true, '0.4.0', '0.6.0'])
    assert.deepEqual(copies(), left)
  })

  test('the temporary copies are removed when the update fails, and when the list after it does', () => {
    const was = [place('user', undefined, '0.4.0', u1), place('project', '/w', '0.9.0', pr)]
    assert.throws(() => run(was, was, { fail: true }), /no network/)
    assert.deepEqual(copies(), left)
    assert.throws(() => run(was, was, { brokenList: true }), /plugin list/)
    assert.deepEqual(copies(), left)
  })

  test('the folder of a plugin under a folder called node_modules is copied all the same', () => {
    const old = folder('node_modules/host/old', { 'a.txt': 'one\n' })
    const fresh = folder('node_modules/host/new', { 'a.txt': 'two\n' })
    const r = run([place('user', undefined, '1.0.0', old)], [place('user', undefined, '1.1.0', fresh)])
    assert.deepEqual(r.changed, ['a.txt'])
    assert.match(fs.readFileSync(r.diffFile, 'utf8'), /-one/)
  })

  test('a plugin that is not installed is not updated', () => {
    assert.throws(() => run([], []), /not installed/)
  })
})

describe('native management', () => {
  test('install: installed, but off and untrusted until you decide', () => {
    const r = box(['native', 'install', 'fx-mixed@modbox-fixtures'])
    assert.equal(r.ok, true, r.error)
    const p = box(['native', 'list']).plugins.find(x => x.id === 'fx-mixed@modbox-fixtures')
    assert.equal(p.enabled, false)
    assert.equal(p.managed, true)
    assert.equal(p.trusted, false)
    assert.equal(p.tokens, 'optional') // skills/agents/MCP put text into the context
  })

  test('no switching on before trust; after trust it works', () => {
    assert.equal(box(['native', 'enable', 'fx-mixed@modbox-fixtures']).ok, false)
    assert.equal(box(['native', 'trust', 'fx-mixed@modbox-fixtures']).ok, true)
    const r = box(['native', 'enable', 'fx-mixed@modbox-fixtures'])
    assert.equal(r.ok, true, r.error)
    assert.equal(r.restart, true)
    assert.equal(box(['native', 'list']).plugins.find(x => x.id === 'fx-mixed@modbox-fixtures').enabled, true)
  })

  test('details: every component and the token cost', () => {
    const r = box(['native', 'details', 'fx-mixed@modbox-fixtures'])
    assert.equal(r.ok, true, r.error)
    assert.equal(r.components.Skills.count, 2)
    assert.equal(r.components.Agents.count, 1)
    assert.deepEqual(r.components['MCP servers'].names, ['fx-server'])
    assert.ok(r.tokens.alwaysOn)
  })

  test('a secret is saved through stdin and never shown again', () => {
    assert.equal(box(['native', 'install', 'fx-secret@modbox-fixtures']).ok, true)
    const secret = 'fixture-' + Math.random().toString(36).slice(2) + Date.now()
    const set = box(['native', 'set', 'fx-secret@modbox-fixtures'], JSON.stringify({ apiKey: secret }))
    assert.equal(set.ok, true, set.error)
    assert.ok(!set.raw.includes(secret))
    const o = box(['native', 'options', 'fx-secret@modbox-fixtures'])
    assert.ok(!o.raw.includes(secret))
    const f = o.fields.find(x => x.key === 'apiKey')
    assert.equal(f.sensitive, true)
    assert.equal(f.set, true)
    assert.equal(f.value, null)
    assert.ok(!box(['native', 'list']).raw.includes(secret))
    // the registry of the box holds no values either
    assert.ok(!fs.readFileSync(path.join(env.MODBOX_HOME, 'native.json'), 'utf8').includes(secret))
  })

  test('profiles switch managed, trusted plugins by the same rules as the box mods', () => {
    const off = box(['native', 'profile', 'guards'])
    assert.equal(off.ok, true, off.error)
    assert.deepEqual(off.changes, [{ id: 'fx-mixed@modbox-fixtures', enabled: false }])
    // fx-secret is untrusted: profiles leave it alone
    assert.ok(!off.changes.some(c => c.id === 'fx-secret@modbox-fixtures'))
    const on = box(['native', 'profile', 'all'])
    assert.deepEqual(on.changes, [{ id: 'fx-mixed@modbox-fixtures', enabled: true }])
  })

  test('"was already so" is no change: no restart, and the registry keeps its time', () => {
    const file = path.join(env.MODBOX_HOME, 'native.json')
    const timeOf = () => JSON.parse(fs.readFileSync(file, 'utf8')).plugins['fx-mixed@modbox-fixtures'].changedAt
    const before = timeOf()
    const r = box(['native', 'enable', 'fx-mixed@modbox-fixtures'])
    assert.equal(r.ok, true, r.error)
    assert.equal(r.unchanged, true)
    assert.equal(r.restart, false)
    assert.equal(timeOf(), before)
    const p = box(['native', 'profile', 'all'])
    assert.deepEqual([p.changes, p.restart], [[], false])
    assert.equal(timeOf(), before)
  })

  // Contract 0004, Nachtrag 2: one plugin for the user and in a project, with the real Claude Code.
  describe('two places', () => {
    const ID = 'fx-lsp@modbox-fixtures'
    let project
    const stateIn = file => JSON.parse(fs.readFileSync(file, 'utf8')).enabledPlugins?.[ID]
    const userState = () => stateIn(path.join(env.CLAUDE_CONFIG_DIR, 'settings.json'))
    const projectState = () => stateIn(path.join(project, '.claude', 'settings.json'))
    const listed = cwd => box(['native', 'list'], undefined, cwd).plugins.find(x => x.id === ID)

    before(() => {
      project = path.join(tmp, 'proj')
      fs.mkdirSync(project, { recursive: true })
      execFileSync('git', ['init', '-q'], { cwd: project })
      claude(['plugin', 'install', ID, '--scope', 'user'])
      claude(['plugin', 'install', ID, '--scope', 'project'], project)
    })

    test('the switch works for the user, also when the tool runs inside the project', () => {
      assert.deepEqual([userState(), projectState()], [true, true])
      // Without --scope Claude Code would switch the project here.
      const off = box(['native', 'disable', ID], undefined, project)
      assert.equal(off.ok, true, off.error)
      assert.deepEqual([userState(), projectState()], [false, true])
    })

    test('each place shows its own state, and the plugin the user\'s, wherever the list is asked from', () => {
      for (const cwd of [project, tmp]) {
        const p = listed(cwd)
        assert.deepEqual(p.places.map(place => [place.scope, place.enabled]), [['user', false], ['project', true]])
        assert.equal(p.enabled, false)
      }
      const on = box(['native', 'enable', ID], undefined, project)
      assert.equal(on.ok, true, on.error)
      assert.deepEqual([userState(), projectState()], [true, true])
      assert.equal(listed(project).enabled, true)
    })

    test('update: one place is reported, the same before and after, and no temporary copy is left', () => {
      const copies = () => fs.readdirSync(os.tmpdir()).filter(n => n.startsWith('mbx-old-')).sort()
      const left = copies()
      const pj = path.join(market, 'fx-lsp', '.claude-plugin', 'plugin.json')
      const from = JSON.parse(fs.readFileSync(pj, 'utf8')).version
      fs.writeFileSync(pj, fs.readFileSync(pj, 'utf8').replace(`"${from}"`, '"9.9.0"'))
      fs.writeFileSync(path.join(market, 'fx-lsp', 'NEW.md'), 'new in 9.9.0\n')
      claude(['plugin', 'marketplace', 'update', 'modbox-fixtures'])
      const r = box(['native', 'update', ID], undefined, project)
      assert.equal(r.ok, true, r.error)
      assert.deepEqual([r.from, r.to], [from, '9.9.0'])
      assert.deepEqual(r.added, ['NEW.md'])
      assert.deepEqual(r.removed, [])
      assert.ok(r.changed.includes('.claude-plugin/plugin.json'), JSON.stringify(r.changed))
      assert.deepEqual(copies(), left)
    })

    test('installed in a project only: not switched, and the error names the project', () => {
      claude(['plugin', 'uninstall', ID, '--scope', 'user'])
      const p = listed(tmp)
      assert.deepEqual(p.places.map(place => place.scope), ['project'])
      assert.equal(p.enabled, true)
      for (const action of ['disable', 'enable']) {
        const r = box(['native', action, ID])
        assert.equal(r.ok, false)
        assert.ok(String(r.error).includes(project), r.error)
      }
      assert.deepEqual([userState(), projectState()], [undefined, true])
      claude(['plugin', 'uninstall', ID, '--scope', 'project'], project)
    })

    // Nachtrag 3, H1: the plugin is on in the project already, and the box installs it from inside that project.
    test('install from inside a project that has the plugin: installed and off for the user, the project untouched', () => {
      const NEW = 'fx-plain@modbox-fixtures'
      const state = file => JSON.parse(fs.readFileSync(file, 'utf8')).enabledPlugins?.[NEW]
      const both = () => [state(path.join(env.CLAUDE_CONFIG_DIR, 'settings.json')), state(path.join(project, '.claude', 'settings.json'))]
      claude(['plugin', 'install', NEW, '--scope', 'project'], project)
      assert.deepEqual(both(), [undefined, true])
      const r = box(['native', 'install', NEW], undefined, project)
      assert.equal(r.ok, true, r.error)
      assert.deepEqual(both(), [false, true])
      const p = box(['native', 'list'], undefined, project).plugins.find(x => x.id === NEW)
      assert.deepEqual([p.enabled, p.trusted, p.places.map(place => place.scope)], [false, false, ['user', 'project']])
      assert.equal(box(['native', 'uninstall', NEW]).ok, true)
      claude(['plugin', 'uninstall', NEW, '--scope', 'project'], project)
    })

    // H2: Claude Code answers "already disabled at user scope" for a plugin it has never heard of.
    test('a plugin that is installed nowhere is not switched', () => {
      for (const action of ['disable', 'enable']) {
        const r = box(['native', action, 'fx-nowhere@modbox-fixtures'])
        assert.equal(r.ok, false)
        assert.match(String(r.error), /not installed/)
      }
    })
  })

  test('update: new version, with the changed files and a diff', () => {
    const pj = path.join(market, 'fx-mixed', '.claude-plugin', 'plugin.json')
    fs.writeFileSync(pj, fs.readFileSync(pj, 'utf8').replace('"1.0.0"', '"1.1.0"'))
    fs.appendFileSync(path.join(market, 'fx-mixed', 'skills', 'fx-skill', 'SKILL.md'), '\nA new line in 1.1.0.\n')
    claude(['plugin', 'marketplace', 'update', 'modbox-fixtures'])
    const r = box(['native', 'update', 'fx-mixed@modbox-fixtures'])
    assert.equal(r.ok, true, r.error)
    assert.equal(r.to, '1.1.0')
    assert.ok(r.changed.some(f => f.endsWith('SKILL.md')) || r.added.some(f => f.endsWith('SKILL.md')))
    assert.match(fs.readFileSync(r.diffFile, 'utf8'), /A new line in 1\.1\.0/)
  })

  test('adopt: a plugin you installed yourself comes under the box, trusted', () => {
    claude(['plugin', 'install', 'fx-classic@modbox-fixtures'])
    const r = box(['native', 'adopt', 'fx-classic@modbox-fixtures'])
    assert.equal(r.ok, true, r.error)
    const p = box(['native', 'list']).plugins.find(x => x.id === 'fx-classic@modbox-fixtures')
    assert.equal(p.managed, true)
    assert.equal(p.trusted, true)
  })

  test('a plugin folder without a marketplace goes through the box\'s local marketplace', () => {
    const src = path.join(tmp, 'folder-plugin')
    fs.cpSync(path.join(market, 'fx-lsp'), src, { recursive: true })
    const pj = path.join(src, '.claude-plugin', 'plugin.json')
    fs.writeFileSync(pj, fs.readFileSync(pj, 'utf8').replace(/fx-lsp/g, 'fx-folder'))
    const r = box(['native', 'install', 'fx-folder', '--dir', src])
    assert.equal(r.ok, true, r.error)
    assert.equal(r.id, 'fx-folder@mod-box-local')
    const p = box(['native', 'list']).plugins.find(x => x.id === 'fx-folder@mod-box-local')
    assert.equal(p.enabled, false)
    assert.equal(p.trusted, false)
  })

  test('built-in mods: switched through Claude Code, in this profile\'s user settings only', () => {
    // Which built-ins a build offers is asked once and cached; a fresh profile without sign-in is
    // offered none, so the cache is told this one is there.
    const first = box(['native', 'builtins'])
    assert.equal(first.ok, true, first.error)
    const cacheFile = path.join(env.MODBOX_HOME, 'builtins.json')
    const cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8'))
    cache.items['cc-plugin-you-should-know'] = { available: true, description: 'You should know: a side agent.' }
    fs.writeFileSync(cacheFile, JSON.stringify(cache))
    const off = box(['native', 'builtins']).builtins.find(b => b.name === 'you-should-know')
    assert.deepEqual([off.enabled, off.isDefault, off.switchable], [false, true, true])
    const on = box(['native', 'builtin-on', 'you-should-know'])
    assert.equal(on.ok, true, on.error)
    const settings = JSON.parse(fs.readFileSync(path.join(env.CLAUDE_CONFIG_DIR, 'settings.json'), 'utf8'))
    assert.equal(settings.enabledPlugins['cc-plugin-you-should-know@builtin'], true)
    const now = box(['native', 'builtins']).builtins.find(b => b.name === 'you-should-know')
    assert.deepEqual([now.enabled, now.isDefault], [true, false])
    assert.equal(box(['native', 'builtin-off', 'you-should-know']).ok, true)
    // the locked ones are not switched here
    const locked = box(['native', 'builtin-off', 'sec-default'])
    assert.equal(locked.ok, false)
  })

  test('uninstall: gone from Claude Code and from the registry', () => {
    for (const id of ['fx-mixed@modbox-fixtures', 'fx-secret@modbox-fixtures', 'fx-classic@modbox-fixtures', 'fx-folder@mod-box-local']) {
      const r = box(['native', 'uninstall', id])
      assert.equal(r.ok, true, r.error)
    }
    const left = box(['native', 'list']).plugins.filter(p => p.id.endsWith('@modbox-fixtures') || p.id.endsWith('@mod-box-local'))
    assert.deepEqual(left, [])
  })
})
