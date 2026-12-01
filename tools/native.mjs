// Native management: plugins the box cannot (or should not) carry inside itself stay plugins of
// their own, installed by Claude Code. The box drives them through the official CLI
// (`claude plugin install | enable | disable | configure | details | update | uninstall`) and keeps
// a small registry of its own next to it: which plugins it manages, whether you trust them, and
// the attributes profiles judge them by. Nothing here edits Claude Code's settings files directly.
//
// Registry: $MODBOX_HOME/native.json (default ~/.claude/mod-box/native.json)
//   { "plugins": { "<name>@<marketplace>": { managed, trusted, group, tokens, compat, source,
//                                              addedAt, changedAt } } }
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const HOME = () => process.env.MODBOX_HOME || path.join(os.homedir(), '.claude', 'mod-box')
const REGISTRY = () => path.join(HOME(), 'native.json')
const DIFFS = () => path.join(HOME(), 'native-diffs')

export function readRegistry() {
  try {
    const j = JSON.parse(fs.readFileSync(REGISTRY(), 'utf8'))
    return { plugins: j.plugins ?? {} }
  } catch {
    return { plugins: {} }
  }
}

function writeRegistry(reg) {
  fs.mkdirSync(HOME(), { recursive: true })
  fs.writeFileSync(REGISTRY(), JSON.stringify(reg, null, 2) + '\n')
}

/** Runs the Claude Code CLI. Values for configure go through stdin only, never through argv. */
export function cli(exe, args, { input = undefined, timeout = 300_000 } = {}) {
  try {
    const stdout = execFileSync(exe, args, { encoding: 'utf8', input, timeout, stdio: ['pipe', 'pipe', 'pipe'], env: process.env })
    return { code: 0, stdout, stderr: '' }
  } catch (err) {
    return { code: typeof err.status === 'number' ? err.status : 1, stdout: String(err.stdout ?? ''), stderr: String(err.stderr ?? err.message ?? '') }
  }
}

/** The JSON of a `--json` run (the whole output, or its last line that parses), or null. */
function jsonLine(text) {
  try {
    return JSON.parse(String(text).trim())
  } catch {
    // several lines: take the last one that parses
  }
  for (const line of String(text).trim().split('\n').reverse()) {
    const l = line.trim()
    if (!l.startsWith('{') && !l.startsWith('[')) continue
    try {
      return JSON.parse(l)
    } catch {
      // not this line
    }
  }
  return null
}

const firstLine = s => String(s).trim().split('\n').filter(Boolean).pop() ?? ''

// A version as Claude Code reports it has one of four ranks, the higher one wins:
//   3  a run of numbers with at least one dot, a leading v allowed: 0.5.0, v2.1
//   2  any other text: a commit hash (also one of digits only), 1.0.0-rc.1
//   1  "unknown"
//   0  empty
const numbersOf = v => (/^v?\d+(\.\d+)+$/.test(String(v)) ? String(v).replace(/^v/, '').split('.').map(Number) : null)
const rankOf = v => (numbersOf(v) ? 3 : String(v ?? '') === '' ? 0 : String(v) === 'unknown' ? 1 : 2)

/** Which version is higher: 1, -1, or 0 when neither is. Runs of numbers compare as numbers: 0.10.0 is above 0.9.0. */
export function compareVersions(a, b) {
  const d = rankOf(a) - rankOf(b)
  if (d !== 0) return d < 0 ? -1 : 1
  const x = numbersOf(a)
  const y = numbersOf(b)
  if (x === null || y === null) return 0
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const step = (x[i] ?? 0) - (y[i] ?? 0)
    if (step !== 0) return step < 0 ? -1 : 1
  }
  return 0
}

/** The same version: equal as runs of numbers (1.0 and 1.0.0), or the same text. Two commit hashes are not. */
export function sameVersion(a, b) {
  return String(a ?? '') === String(b ?? '') || (numbersOf(a) !== null && numbersOf(b) !== null && compareVersions(a, b) === 0)
}

// The places of one plugin in their fixed order: the user first, then by project path character by character
// (not by the system's language), and for one path project before local before anything else.
const SCOPE_ORDER = ['project', 'local']
const scopeRank = scope => (SCOPE_ORDER.includes(scope) ? SCOPE_ORDER.indexOf(scope) : SCOPE_ORDER.length)
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
/** The entries of one plugin as Claude Code lists them, in the order of its places. */
export function inPlaceOrder(entries) {
  return [...entries].sort(
    (a, b) =>
      Number(a.scope !== 'user') - Number(b.scope !== 'user') ||
      byText(String(a.projectPath ?? ''), String(b.projectPath ?? '')) ||
      scopeRank(String(a.scope ?? '')) - scopeRank(String(b.scope ?? '')) ||
      byText(String(a.scope ?? ''), String(b.scope ?? '')),
  )
}

/**
 * Claude Code lists a plugin once per place it is installed in (the user, each project). One entry per plugin
 * here, its places beside it: the user first, then the others by project. The version is the highest one;
 * installPath and hasUserConfig come from the place that has it. `enabled` is what the switch works on: the
 * user's place where there is one (enable and disable go there), otherwise whether any place is on.
 */
export function groupByPlugin(installed) {
  const byId = new Map()
  for (const p of installed) {
    if (!byId.has(p.id)) byId.set(p.id, [])
    byId.get(p.id).push(p)
  }
  return [...byId.entries()].map(([id, unordered]) => {
    const entries = inPlaceOrder(unordered)
    const places = entries.map(p => ({ scope: String(p.scope ?? ''), project: p.projectPath ? String(p.projectPath) : null, version: String(p.version ?? ''), enabled: p.enabled === true }))
    // Among equals the place that comes first stays.
    const top = entries.reduce((best, p) => (compareVersions(p.version ?? '', best.version ?? '') > 0 ? p : best), entries[0])
    const all = key => [...new Set(entries.flatMap(p => (p[key] ?? []).map(String)))]
    const own = places.find(place => place.scope === 'user')
    return {
      id,
      version: String(top.version ?? ''),
      scope: places[0]?.scope ?? null,
      enabled: own ? own.enabled : places.some(place => place.enabled),
      installPath: top.installPath ?? null,
      hasUserConfig: top.hasUserConfig === true,
      errors: all('errors'),
      notes: all('notes'),
      places,
    }
  })
}

/** All installed plugins as Claude Code reports them, one entry per plugin, plus what the box knows about each. */
export function list(exe, { self = 'mod-box' } = {}) {
  const r = cli(exe, ['plugin', 'list', '--json'])
  let installed = []
  try {
    installed = JSON.parse(r.stdout)
  } catch {
    throw new Error(`claude plugin list --json: ${firstLine(r.stderr) || firstLine(r.stdout)}`)
  }
  const reg = readRegistry()
  const out = groupByPlugin(installed.filter(p => !p.id.startsWith(self + '@')))
    .map(p => {
      const meta = reg.plugins[p.id] ?? null
      return {
        id: p.id,
        version: p.version,
        scope: p.scope,
        enabled: p.enabled,
        installPath: p.installPath,
        hasUserConfig: p.hasUserConfig,
        errors: p.errors,
        notes: p.notes,
        places: p.places,
        managed: meta?.managed === true,
        trusted: meta?.trusted === true,
        group: meta?.group ?? 'native',
        tokens: meta?.tokens ?? 'none',
        compat: meta?.compat ?? null,
        changedAt: meta?.changedAt ?? null,
        source: meta?.source ?? null,
      }
    })
  // Registry entries whose plugin is gone (uninstalled outside the box) are reported, not hidden.
  for (const [id, meta] of Object.entries(reg.plugins)) {
    if (!out.some(p => p.id === id)) out.push({ id, version: '', scope: null, enabled: false, installPath: null, hasUserConfig: false, errors: ['not installed any more'], notes: [], managed: meta.managed === true, trusted: meta.trusted === true, group: meta.group ?? 'native', tokens: meta.tokens ?? 'none', compat: meta.compat ?? null, changedAt: meta.changedAt ?? null, source: meta.source ?? null, missing: true, places: [] })
  }
  return out
}

/** `claude plugin details` as data: component inventory and projected token cost. */
export function details(exe, id) {
  const r = cli(exe, ['plugin', 'details', id])
  if (r.code !== 0) throw new Error(firstLine(r.stderr) || firstLine(r.stdout) || `details ${id} failed`)
  return parseDetails(r.stdout)
}

export function parseDetails(text) {
  const components = {}
  for (const m of text.matchAll(/^\s+(Skills|Agents|Hooks|MCP servers|LSP servers|Commands|Output styles|Monitors|Workflows) \((\d+)\)[ \t]*([^\n]*)$/gm)) {
    const names = m[3].replace(/\s{2,}\(.*\)$/, '').split(',').map(s => s.trim()).filter(Boolean)
    components[m[1]] = { count: Number(m[2]), names }
  }
  const always = /Always-on:\s*~?\s*([<\d.,]+\s*\w*)\s*tok/.exec(text)?.[1]?.trim() ?? null
  const perComponent = []
  const table = text.split(/Per-component[^\n]*\n/)[1] ?? ''
  for (const line of table.split('\n')) {
    const m = /^\s{2}(\S+)\s+([<~\d.,k ]+?)\s{2,}([<~\d.,k ]+)$/.exec(line)
    if (m && m[1] !== 'component') perComponent.push({ name: m[1], alwaysOn: m[2].trim(), onInvoke: m[3].trim() })
  }
  return { components, tokens: { alwaysOn: always, perComponent } }
}

/** Options of a plugin: schema, which are set. Values of sensitive options are never returned. */
export function options(exe, id) {
  const r = cli(exe, ['plugin', 'configure', id, '--json'])
  const j = jsonLine(r.stdout)
  if (!j) throw new Error(firstLine(r.stderr) || firstLine(r.stdout) || `configure ${id} failed`)
  const fields = Object.entries(j.schema ?? {}).map(([key, s]) => ({
    key,
    type: s.type ?? 'string',
    title: s.title ?? key,
    description: s.description ?? '',
    sensitive: s.sensitive === true,
    required: s.required === true,
    options: Array.isArray(s.options) ? s.options : null,
    default: s.default ?? null,
    set: (j.configured ?? []).includes(key),
    // Plain values only; a sensitive one is never read back.
    value: s.sensitive ? null : (j.inputs ?? {})[key] ?? null,
  }))
  return { id, fields }
}

/** Saves option values. The values travel through stdin only and are never echoed or logged. */
export function setOptions(exe, id, values) {
  const clean = {}
  for (const [k, v] of Object.entries(values ?? {})) clean[k] = Array.isArray(v) ? v.map(String) : String(v)
  const r = cli(exe, ['plugin', 'configure', id, '--values-stdin'], { input: JSON.stringify(clean) })
  if (r.code !== 0) throw new Error(firstLine(r.stderr) || firstLine(r.stdout) || 'configure failed')
  touch(id)
  return { id, saved: Object.keys(clean), message: firstLine(r.stdout) }
}

function touch(id, patch = {}) {
  const reg = readRegistry()
  if (!reg.plugins[id]) return
  reg.plugins[id] = { ...reg.plugins[id], ...patch, changedAt: new Date().toISOString() }
  writeRegistry(reg)
}

/**
 * Installs a plugin natively and keeps it switched off until you trust it. `source` is a
 * marketplace source (owner/repo, git URL or a folder path) or empty when `plugin` is already
 * "name@marketplace" of an added marketplace. A marketplace-declared install command is never
 * accepted here: the result asks for confirmation with its sha256.
 */
export function install(exe, plugin, { source = null, meta = {}, acceptCommand = null } = {}) {
  // With --marketplace the CLI wants the bare name; the marketplace part of the id comes from the source.
  const args = ['plugin', 'install', source ? plugin.split('@')[0] : plugin, '--json']
  if (source) args.push('--marketplace', source)
  if (acceptCommand) args.push('--accept-command', acceptCommand)
  const r = cli(exe, args)
  const j = jsonLine(r.stdout) ?? jsonLine(r.stderr)
  if (j?.shownCommand) return { ok: false, confirm: { sha256: j.shownCommand.sha256, command: j.shownCommand.command ?? j.shownCommand.text ?? '' }, message: j.message ?? '' }
  if (r.code !== 0 || (j && j.outcome && j.outcome !== 'ok')) throw new Error(j?.message ?? (firstLine(r.stderr) || firstLine(r.stdout) || 'install failed'))
  const id = j?.pluginId ?? plugin
  // Foreign code stays off until trusted.
  const off = cli(exe, ['plugin', 'disable', id, '--json'])
  const reg = readRegistry()
  reg.plugins[id] = { managed: true, trusted: false, group: meta.group ?? 'native', tokens: meta.tokens ?? 'none', compat: meta.compat ?? null, source: source ?? id.split('@')[1] ?? null, addedAt: new Date().toISOString(), changedAt: new Date().toISOString() }
  writeRegistry(reg)
  return { ok: true, id, message: j?.message ?? firstLine(r.stdout), disabled: off.code === 0 || /already disabled/i.test(off.stderr + off.stdout) }
}

export const LOCAL_MARKET = 'mod-box-local'
const MARKET_DIR = () => path.join(HOME(), 'local-market')

/**
 * A plugin without a marketplace (a plain repo or folder) goes into the box's own local marketplace:
 * a copy under $MODBOX_HOME/local-market/plugins/<name>, listed in its marketplace.json. The
 * marketplace is added to Claude Code once (or refreshed). Returns the id to install.
 */
export function stageLocal(exe, pluginDir, name) {
  const dir = MARKET_DIR()
  const target = path.join(dir, 'plugins', name)
  fs.rmSync(target, { recursive: true, force: true })
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.cpSync(pluginDir, target, { recursive: true, filter: p => !/[\\/](\.git|node_modules)([\\/]|$)/.test(p.slice(pluginDir.length)) })
  const mpFile = path.join(dir, '.claude-plugin', 'marketplace.json')
  let mp = { name: LOCAL_MARKET, owner: { name: 'Mod Box' }, description: 'Plugins the Mod Box installed from a repo or folder without a marketplace of its own.', plugins: [] }
  try {
    mp = JSON.parse(fs.readFileSync(mpFile, 'utf8'))
  } catch {
    // first plugin
  }
  mp.plugins = (mp.plugins ?? []).filter(p => p.name !== name).concat([{ name, source: './plugins/' + name }])
  fs.mkdirSync(path.dirname(mpFile), { recursive: true })
  fs.writeFileSync(mpFile, JSON.stringify(mp, null, 2) + '\n')
  const known = cli(exe, ['plugin', 'marketplace', 'list', '--json'])
  const has = /"mod-box-local"/.test(known.stdout)
  const r = has ? cli(exe, ['plugin', 'marketplace', 'update', LOCAL_MARKET]) : cli(exe, ['plugin', 'marketplace', 'add', dir])
  if (r.code !== 0) throw new Error(firstLine(r.stderr) || firstLine(r.stdout) || 'local marketplace failed')
  return `${name}@${LOCAL_MARKET}`
}

/** Takes an installed plugin under the box's management. One you installed yourself counts as trusted. */
export function adopt(id, meta = {}) {
  const reg = readRegistry()
  const old = reg.plugins[id] ?? null
  // Fresh attributes win; trust stays as it was (an install through the box starts untrusted).
  reg.plugins[id] = {
    source: id.split('@')[1] ?? null,
    addedAt: new Date().toISOString(),
    ...(old ?? {}),
    managed: true,
    trusted: old ? old.trusted === true : true,
    group: meta.group ?? old?.group ?? 'native',
    tokens: meta.tokens ?? old?.tokens ?? 'none',
    compat: meta.compat ?? old?.compat ?? null,
    changedAt: new Date().toISOString(),
  }
  writeRegistry(reg)
  return { ok: true, id }
}

export function setTrust(id, trusted) {
  const reg = readRegistry()
  if (!reg.plugins[id]) throw new Error(`${id} is not managed by the box`)
  reg.plugins[id] = { ...reg.plugins[id], trusted, changedAt: new Date().toISOString() }
  writeRegistry(reg)
  return { ok: true, id, trusted }
}

/** Switches a plugin. A managed plugin nobody trusted yet is not switched on. */
export function setEnabled(exe, id, enabled) {
  const meta = readRegistry().plugins[id]
  if (enabled && meta?.managed && !meta.trusted) throw new Error(`${id} is not trusted yet: trust it first (it is foreign code)`)
  const r = cli(exe, ['plugin', enabled ? 'enable' : 'disable', id, '--json'])
  const j = jsonLine(r.stdout)
  const already = /already (enabled|disabled)/i.test(r.stderr + r.stdout) || j?.failureCode === 'already_in_goal_state'
  if (r.code !== 0 && !already) throw new Error(j?.message ?? (firstLine(r.stderr) || firstLine(r.stdout) || 'failed'))
  touch(id)
  return { ok: true, id, enabled, unchanged: already, restart: !already }
}

/**
 * A profile over the native plugins: only managed, trusted, installed ones are switched, and only where the
 * profile wants something else than the plugin shows. A switch Claude Code answers with "was already so" is no
 * change and asks for no restart.
 *   wantOf(plugin): what the profile wants; setOne(id, want): setEnabled, returning { unchanged }.
 */
export function switchByProfile(plugins, wantOf, setOne) {
  const changes = []
  for (const n of plugins) {
    if (!n.managed || !n.trusted || n.missing) continue
    const want = wantOf(n)
    if (want === n.enabled) continue
    if (!setOne(n.id, want).unchanged) changes.push({ id: n.id, enabled: want })
  }
  return changes
}

function hashTree(dir) {
  const out = {}
  const walk = d => {
    if (!d || !fs.existsSync(d)) return
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules') continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else out[path.relative(dir, p).replace(/\\/g, '/')] = crypto.createHash('sha1').update(fs.readFileSync(p)).digest('hex')
    }
  }
  walk(dir)
  return out
}

/**
 * Updates a plugin and records what changed: files added, removed and changed between the old and
 * the new installed copy, and a text diff of the changed text files (kept for the window).
 */
/** The entries of one plugin as `claude plugin list --json` gives them, in the order of its places. */
function entriesOf(exe, id) {
  const r = cli(exe, ['plugin', 'list', '--json'])
  let installed = []
  try {
    installed = JSON.parse(r.stdout)
  } catch {
    throw new Error(`claude plugin list --json: ${firstLine(r.stderr) || firstLine(r.stdout)}`)
  }
  return inPlaceOrder(installed.filter(p => p.id === id))
}

const placeKey = p => `${p.scope ?? ''}|${p.projectPath ?? ''}`

/**
 * Which place an update moved: the first, in the order of the places, whose version or folder differs between
 * before and after. An update touches one place (the user's, by default); the plugin's highest version may sit
 * in another and stay as it was. Null when nothing moved.
 */
export function movedPlace(before, after) {
  for (const old of before) {
    const now = after.find(p => placeKey(p) === placeKey(old))
    if (now && (String(now.version ?? '') !== String(old.version ?? '') || (now.installPath ?? null) !== (old.installPath ?? null))) return { before: old, after: now }
  }
  return null
}

export function update(exe, id) {
  const top = list(exe).find(p => p.id === id)
  if (!top) throw new Error(`${id} is not installed`)
  const placesBefore = entriesOf(exe, id)
  // Every place's folder may be the one the update replaces: keep a temporary copy of each for the diff.
  const kept = new Map()
  const snapshot = dir => {
    if (!dir || kept.has(dir)) return
    const keep = fs.existsSync(dir) ? fs.mkdtempSync(path.join(os.tmpdir(), 'mbx-old-')) : null
    if (keep) fs.cpSync(dir, keep, { recursive: true, filter: p => !/[\\/](\.git|node_modules)([\\/]|$)/.test(p) })
    kept.set(dir, { keep, hashes: hashTree(dir) })
  }
  for (const dir of [top.installPath, ...placesBefore.map(p => p.installPath ?? null)]) snapshot(dir)
  const dropKept = () => {
    for (const { keep } of kept.values()) if (keep) fs.rmSync(keep, { recursive: true, force: true })
  }
  const r = cli(exe, ['plugin', 'update', id, '--json'])
  const j = jsonLine(r.stdout) ?? jsonLine(r.stderr)
  if (j?.shownCommand) {
    dropKept()
    return { ok: false, confirm: { sha256: j.shownCommand.sha256, command: j.shownCommand.command ?? '' }, message: j.message ?? '' }
  }
  if (r.code !== 0) {
    dropKept()
    throw new Error(j?.message ?? (firstLine(r.stderr) || firstLine(r.stdout) || 'update failed'))
  }
  // The place that moved; when none did, the plugin's highest one as before.
  const moved = movedPlace(placesBefore, entriesOf(exe, id))
  const before = moved ? { version: String(moved.before.version ?? ''), installPath: moved.before.installPath ?? null } : top
  const after = moved ? { version: String(moved.after.version ?? ''), installPath: moved.after.installPath ?? null } : list(exe).find(p => p.id === id)
  const { keep = null, hashes: oldHashes = {} } = kept.get(before.installPath) ?? {}
  const newHashes = hashTree(after?.installPath)
  const added = Object.keys(newHashes).filter(f => !(f in oldHashes))
  const removed = Object.keys(oldHashes).filter(f => !(f in newHashes))
  const changed = Object.keys(newHashes).filter(f => f in oldHashes && oldHashes[f] !== newHashes[f])
  let diffText = ''
  if (keep && after?.installPath && changed.length) {
    const d = cli('git', ['diff', '--no-index', '--no-color', '--stat', '-p', keep, after.installPath], { timeout: 60_000 })
    diffText = (d.stdout || '').slice(0, 200_000)
  }
  dropKept()
  fs.mkdirSync(DIFFS(), { recursive: true })
  const diffFile = path.join(DIFFS(), id.replace(/[^\w.-]/g, '_') + '.diff')
  fs.writeFileSync(diffFile, diffText)
  touch(id)
  return { ok: true, id, from: before.version, to: after?.version ?? '', added, removed, changed, diffFile, message: j?.message ?? firstLine(r.stdout), restart: true }
}

/** Uninstalls; with prune also dependencies nobody needs any more. */
export function uninstall(exe, id, { prune = false, keepData = false } = {}) {
  const args = ['plugin', 'uninstall', id]
  if (prune) args.push('--prune', '-y')
  else args.push('--json')
  if (keepData) args.push('--keep-data')
  const r = cli(exe, args)
  if (r.code !== 0) throw new Error(firstLine(r.stderr) || firstLine(r.stdout) || 'uninstall failed')
  const reg = readRegistry()
  delete reg.plugins[id]
  writeRegistry(reg)
  return { ok: true, id, message: jsonLine(r.stdout)?.message ?? firstLine(r.stdout) }
}

// ---------------------------------------------------------------- built-in mods
// Mods that ship inside Claude Code (`<name>@builtin`). `claude plugin list` does not show them,
// so the documented ones are asked for one by one (`plugin details`; a missing one is not offered
// to this account or build). Their switch is `claude plugin enable|disable <name>@builtin`, which
// always writes the user's settings (enabledPlugins), whatever scope is passed; without an entry
// there, the built-in default holds. https://code.claude.com/docs/en/plugins/mods/overview
export const BUILTINS = [
  { name: 'cc-plugin-you-should-know', default: false, switchable: true },
  { name: 'cc-plugin-agents-md', default: true, switchable: true },
  { name: 'cc-plugin-diff', default: true, switchable: true },
  { name: 'cc-plugin-plugin-authoring', default: true, switchable: true },
  { name: 'cc-plugin-telemetry', default: true, switchable: false, note: 'analytics' },
  { name: 'cc-plugin-sec-default', default: true, switchable: false, note: 'locked' },
]
const BUILTIN_CACHE = () => path.join(HOME(), 'builtins.json')
const userSettings = () => path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json')

/** The built-in mods this build offers, with description and whether each is on. */
export function builtins(exe, { refresh = false } = {}) {
  let cache = null
  try {
    cache = JSON.parse(fs.readFileSync(BUILTIN_CACHE(), 'utf8'))
  } catch {
    cache = null
  }
  // Which built-ins exist only changes with the Claude Code build: asked once per build.
  if (refresh || !cache || cache.exe !== exe) {
    const items = {}
    for (const b of BUILTINS) {
      const r = cli(exe, ['plugin', 'details', `${b.name}@builtin`], { timeout: 60_000 })
      items[b.name] = { available: r.code === 0, description: /Description:\s*([^\n]+)/.exec(r.stdout)?.[1]?.trim() ?? '' }
    }
    cache = { exe, at: new Date().toISOString(), items }
    fs.mkdirSync(HOME(), { recursive: true })
    fs.writeFileSync(BUILTIN_CACHE(), JSON.stringify(cache, null, 2) + '\n')
  }
  let enabled = {}
  try {
    enabled = JSON.parse(fs.readFileSync(userSettings(), 'utf8')).enabledPlugins ?? {}
  } catch {
    enabled = {}
  }
  return BUILTINS.filter(b => cache.items[b.name]?.available).map(b => {
    const id = `${b.name}@builtin`
    const explicit = typeof enabled[id] === 'boolean'
    return {
      id,
      name: b.name.replace(/^cc-plugin-/, ''),
      description: cache.items[b.name].description,
      enabled: explicit ? enabled[id] : b.default,
      isDefault: !explicit,
      switchable: b.switchable,
      note: b.note ?? null,
    }
  })
}

/** Switches a built-in mod (user settings, through Claude Code). */
export function setBuiltin(exe, name, on) {
  const b = BUILTINS.find(x => x.name === name || x.name === `cc-plugin-${name}`)
  if (!b) throw new Error(`unknown built-in mod ${name}`)
  if (!b.switchable) throw new Error(`${b.name} is not switched here (${b.note})`)
  const r = cli(exe, ['plugin', on ? 'enable' : 'disable', `${b.name}@builtin`, '--json'])
  const j = jsonLine(r.stdout) ?? jsonLine(r.stderr)
  const already = /already (enabled|disabled)/i.test(`${r.stdout}${r.stderr}`)
  if ((r.code !== 0 || (j && j.outcome && j.outcome !== 'ok')) && !already) throw new Error(j?.message ?? (firstLine(r.stderr) || firstLine(r.stdout) || 'failed'))
  return { ok: true, id: `${b.name}@builtin`, enabled: on, unchanged: already, restart: !already }
}
