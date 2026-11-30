#!/usr/bin/env node
// Ermittelt die Feature-Kanten eines Repos maschinell und prüft die Blueprint-Dateien gegen den Code.
// Aufruf:  node edges.mjs <repo> [--index docs/blueprints/INDEX.md] [--check] [--json] [--write] [--no-mermaid]
// Ohne Abhängigkeiten; braucht nur Node und git.
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

import { codeOnly, langOf } from './code-only.mjs'
import { schemaError } from './edges-schema.mjs'
import { MAX_EDGES, MAX_FEATURES, renderPage } from './map-page.mjs'
import { isWithinBy, wayToRepo } from './within.mjs'
import { writeOutputs } from './write-outputs.mjs'

const GENERATOR = 'edges.mjs 0.5.0'

const args = process.argv.slice(2)
const flag = name => args.includes(name)
const option = (name, fallback) => {
  const at = args.indexOf(name)
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback
}
if (flag('--help') || flag('-h')) {
  console.log(`node edges.mjs <repo> [--lang de|en] [--check] [--json] [--index <pfad>] [--write] [--html] [--fragment] [--no-mermaid]

Liest docs/blueprints/INDEX.md (Feature-Tabelle und Abschnitt "## Zuordnung" mit Pfad-Globs),
ordnet jede Quelldatei einem Feature zu und gibt den Abschnitt "## Kanten (geprüft)" aus.
--check prüft zusätzlich Pfade und Bezeichner in den Feature-Dateien gegen den Code
        und ob edges.json zum errechneten Stand passt.
--write schreibt die Kanten als edges.json neben INDEX.md (Quelle für die Karte).
--html schreibt zusätzlich map.html, die eigenständige Karte (schaltet --write ein).
--fragment gibt die Karte ohne Dokumentgerüst auf stdout aus (für ein Artefakt), schreibt nichts.
--no-mermaid lässt den Mermaid-Block im Abschnitt weg.`)
  process.exit(0)
}
const repo = args.find((a, i) => !a.startsWith('--') && !['--index', '--lang'].includes(args[i - 1] ?? '')) ?? '.'
// Ohne --index: docs/blueprints/INDEX.md, in der Schreibweise, in der der Ordner wirklich heisst (etwa
// "Docs/blueprints"). Ein Dateisystem, das Gross und Klein unterscheidet, fände ihn sonst nicht; eines, das es
// nicht tut, fände ihn, aber unter einem Pfad, den git anders schreibt. Je Ebene gewinnt der genaue Name, sonst
// der eine Eintrag, der sich nur in Gross und Klein unterscheidet; bei mehreren bleibt es beim genauen Namen.
const trueCase = (base, parts) => {
  let at = base
  const out = []
  // Hinter einem Symlink wird nicht nachgesehen, auch nicht, was dort liegt: ab da gelten die genauen Namen,
  // und die Prüfung unten weist den Pfad ab, wenn er aus dem Repo führt.
  let isLinked = false
  for (const want of parts) {
    let names = []
    if (!isLinked) try { names = readdirSync(at) } catch {}
    const close = names.filter(n => n.toLowerCase() === want.toLowerCase())
    const name = names.includes(want) || close.length !== 1 ? want : close[0]
    out.push(name)
    at = join(at, name)
    try { isLinked ||= lstatSync(at).isSymbolicLink() } catch {}
  }
  return out.join('/')
}
// Gesucht wird nur ohne --index.
// Liegt `target` in `root` (oder ist es `root`)? Beide aufgelöst (realpath); die Regel steht in within.mjs.
const isWithin = (root, target) => isWithinBy(sep, root, target)
const givenIndex = option('--index', null)
const indexPath = resolve(repo, givenIndex ?? trueCase(resolve(repo), ['docs', 'blueprints', 'INDEX.md']))
if (!existsSync(indexPath)) {
  console.error(`INDEX nicht gefunden: ${indexPath}\nErst die Feature-Tabelle und den Abschnitt "## Zuordnung" in INDEX.md schreiben, dann das Skript aufrufen.`)
  process.exit(2)
}
// Der selbst gefundene INDEX muss im Repo liegen: führt docs, blueprints oder INDEX.md als Symlink hinaus, wird
// nichts gelesen. Wer --index angibt, hat den Pfad selbst gewählt.
if (givenIndex === null) {
  let isInside = false
  try {
    isInside = isWithin(realpathSync.native(resolve(repo)), realpathSync.native(indexPath))
  } catch {}
  if (!isInside) {
    console.error(`Der INDEX liegt nicht im Repo (Symlink?): ${indexPath}\nNichts gelesen. Mit --index <pfad> lässt sich ein INDEX ausserhalb ausdrücklich angeben.`)
    process.exit(2)
  }
}
const warnings = []
// dirname, nicht "alles vor dem letzten Trennzeichen": zu "/INDEX.md" gehört "/", nicht der leere Pfad, der beim
// Schreiben der Ordner des Aufrufers wäre.
const blueprintDir = dirname(indexPath)
// Gehört eine Datei des Repos zum Blueprint-Ordner? Entschieden am Ordner der Datei, wie das Dateisystem ihn
// schreibt, nicht am Text ihres Pfades: git kann "DOCS/blueprints/x.md" nennen, was auf der Platte unter
// "docs/blueprints" liegt, und "--index DOCS/BLUEPRINTS/INDEX.md" meint unter Windows denselben Ordner.
// Ist der Blueprint-Ordner das Repo selbst, gehören nur die Dateien direkt darin dazu; liegt er ausserhalb, keine.
const realOrNull = path => { try { return realpathSync.native(path) } catch { return null } }
const repoReal = realOrNull(resolve(repo))
const blueprintReal = realOrNull(blueprintDir)
const realDirs = new Map()
const isBlueprintFile = path => {
  // Ausserhalb heisst auch: darüber. Ein INDEX in "/work" nimmt keine Datei des Repos "/work/repo" aus.
  if (blueprintReal === null || repoReal === null || !isWithin(repoReal, blueprintReal)) return false
  const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
  if (!realDirs.has(dir)) realDirs.set(dir, realOrNull(join(repo, dir)))
  const real = realDirs.get(dir)
  if (real === null) return false
  return blueprintReal === repoReal ? real === blueprintReal : isWithin(blueprintReal, real)
}

const SOURCE = /\.(cs|razor|cshtml|ts|tsx|js|jsx|mjs|cjs|go|py|java|kt)$/i
const TEST = /(^|\/)(tests?|__tests__|spec|testing|mocks?|fakes?)\/|\.(test|spec)\.\w+$|_test\.go$|(^|\/)test_[^/]*\.py$|Tests?\.cs$|\.Tests?\//i
// Auch mitgelieferte fremde Bibliotheken: wwwroot/lib (ASP.NET), bower_components, third_party, und jede
// verkleinerte Datei (*.min.js). Sie gehören zu keinem Feature und sollen nicht als "ohne Zuordnung" auffallen.
const SKIP = /(^|\/)(bin|obj|node_modules|bower_components|dist|build|out|vendor|third[-_]?party|generated|\.git|wwwroot\/lib)\/|\.min\.(js|mjs|cjs)$/i
const ROOT_FILE = /(^|\/)(Program|Startup)\.cs$|ServiceExtensions\.cs$|(^|\/)DependencyInjection\//
const CROSS = /^I?(Identity|IdentityContext|Settings|SettingsService|FileSystem|Audit|AuditLog|Telemetry|Logger|Log|Clock|TimeProvider|Options|Configuration)\w*$/

// ---------- INDEX lesen ----------
const readText = path => readFileSync(path, 'utf8').replace(/\r\n?/g, '\n')
const index = readText(indexPath)
const norm = s => s.toLowerCase().replace(/[^a-z0-9äöüß]+/g, '')
const sectionOf = (text, heading) => {
  const at = text.search(heading)
  if (at < 0) return ''
  const rest = text.slice(at).replace(/^[^\n]*\n/, '')
  const end = rest.search(/^#{1,2} /m)
  return end < 0 ? rest : rest.slice(0, end)
}
// Feature-Tabelle aus "## Features", je Slug nur einmal. Nur ein INDEX ganz ohne diese Überschrift (ältere
// Blueprints) wird als Ganzes durchsucht: ein leerer Abschnitt darf keine Tabelle weiter unten zur Feature-Liste machen.
const featureText = /^## Features\b/m.test(index) ? sectionOf(index, /^## Features\b/m) : index
// Ein Slug ist ein Dateiname ohne Endung: kein Pfad, kein "..". Er wird zu einem Pfad im Blueprint-Ordner.
const SLUG = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const hasFeatureSection = /^## Features\b/m.test(index)
const features = []
// Zeile für Zeile: erst die Zeile der Tabelle erkennen (Name, Kurzbeschreibung, Link in der dritten Spalte),
// dann den Slug prüfen. Ein Muster, das nur gültige Slugs fängt, liesse eine Zeile mit kaputtem Link still aus.
// Eine Tabellenzeile ist jede Zeile, die nach Leerraum mit "|" beginnt, auch eine eingerückte.
const featureLines = featureText.split('\n').map(line => line.trim())
const isRule = line => /^\|[\s:|-]*-[\s:|-]*$/.test(line ?? '')
for (let i = 0; i < featureLines.length; i++) {
  const line = featureLines[i]
  // Kopfzeile (die Zeile über der Trennlinie) und Trennlinie sind keine Features.
  if (!line.startsWith('|') || isRule(line) || isRule(featureLines[i + 1])) continue
  // Zellen zwischen den Strichen; verlangt sind ein Name, die Zelle der Kurzbeschreibung (sie darf leer sein,
  // wie bisher) und eine dritte Zelle, die mit "|" endet.
  const cells = line.split('|').slice(1)
  const row = cells.length >= 4 && cells[0].trim() !== '' ? cells : null
  // Ein ganzer Markdown-Link: [Text](Ziel). Nur ein Ziel "./<slug>.md" ist ein Feature.
  const target = row === null ? undefined : /\[[^\]]*\]\(([^)]*)\)/.exec(row[2])?.[1]
  // Das Ziel genau so, wie es dasteht, ohne Leerzeichen wegzunehmen: das Pane liest "( ./b.md )" nicht als
  // Feature, also darf es hier auch keines werden.
  const slug = target === undefined ? undefined : /^\.\/(.*)\.md$/.exec(target)?.[1]
  if (slug === undefined) {
    // Im Abschnitt "## Features" ist jede Tabellenzeile ein Feature und braucht ihren Link.
    // Ohne den Abschnitt wird der ganze INDEX durchsucht; dort gehören andere Zeilen zu anderen Tabellen.
    if (hasFeatureSection) fail(`Ungültiger Link in der Feature-Tabelle, erwartet wird "[…](./<slug>.md)" in der dritten Spalte: ${line}`)
    continue
  }
  if (!SLUG.test(slug) || slug.includes('..')) fail(`Ungültiger Feature-Slug im INDEX: "${slug}". Erlaubt sind Buchstaben, Ziffern, Punkt, Unterstrich und Bindestrich, ohne Pfad.`)
  if (!features.some(f => f.slug === slug)) features.push({ name: row[0].trim(), summary: row[1].trim(), slug })
}
const bySlug = new Map(features.map(f => [f.slug, f]))

// Abschnitt "Zuordnung": | [Name](./slug.md) | `glob`, `glob` | fach / vertrag / querschnitt |
const globs = []
const role = new Map()
for (const line of sectionOf(index, /^## (Zuordnung|Mapping)\b/m).split('\n')) {
  const slug = /\]\(\.\/([^)\s]+?)\.md\)/.exec(line)?.[1]
  if (!slug) continue
  if (!bySlug.has(slug)) {
    warnings.push(`Zuordnung nennt ${slug}.md, das nicht in der Feature-Tabelle steht; Zeile ignoriert.`)
    continue
  }
  const cells = line.split('|').map(c => c.trim())
  const kind = norm(cells[3] ?? '')
  role.set(slug, kind.startsWith('vertrag') || kind.startsWith('contract') ? 'contract' : kind.startsWith('quer') || kind.startsWith('cross') ? 'cross' : 'domain')
  for (const [, glob] of (cells[2] ?? '').matchAll(/`([^`]+)`/g)) globs.push({ slug, glob, re: globRe(glob), weight: glob.split(/[*?]/)[0].length })
}
function globRe(glob) {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*' && glob[i + 1] === '*') { re += '.*'; i++; if (glob[i + 1] === '/') i++ }
    else if (c === '*') re += '[^/]*'
    else if (c === '?') re += '[^/]'
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${re}$`, 'i')
}
if (features.length === 0) fail('Keine Feature-Tabelle im INDEX gefunden.')
if (globs.length === 0) fail('Kein Abschnitt "## Zuordnung" mit Pfad-Globs im INDEX. Erst die Zuordnung schreiben.')

function fail(message) {
  console.error(message)
  process.exit(2)
}

// ---------- Dateien zuordnen ----------
const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
// -z: Namen roh und durch NUL getrennt, sonst setzt git Namen mit Umlauten in Anführungszeichen.
// Nur gewöhnliche Dateien: ein Symlink könnte auf etwas ausserhalb des Repos zeigen.
const isPlainAt = full => { try { return lstatSync(full).isFile() } catch { return false } }
// Der erste Teil eines Pfads im Repo, der ein Symlink ist, sonst null. Ordner werden je Lauf nur einmal befragt.
// withLast: auch den letzten Teil prüfen (für einen Ordner); sonst nur die Ordner über der Datei.
const linkSeen = new Map()
const isLink = rel => {
  if (!linkSeen.has(rel)) {
    let is = false
    try { is = lstatSync(join(repo, rel)).isSymbolicLink() } catch {}
    linkSeen.set(rel, is)
  }
  return linkSeen.get(rel)
}
function linkedPart(rel, withLast = false) {
  const parts = rel.split('/').filter(Boolean)
  for (let i = 1; i <= parts.length - (withLast ? 0 : 1); i++) {
    const upTo = parts.slice(0, i).join('/')
    if (isLink(upTo)) return upTo
  }
  return null
}
const isPlainFile = path => linkedPart(path) === null && isPlainAt(join(repo, path))
// Sortiert nach Zeichencode und ohne Doppelte: git nennt unverfolgte Dateien vor den verfolgten, und welcher Beleg
// für eine Kante zuerst gefunden wird, darf nicht davon abhängen, ob eine Datei schon im Index steht.
const listed = [...new Set(git('ls-files', '-z', '--cached', '--others', '--exclude-standard').split('\0').filter(Boolean))]
  .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
const tracked = listed.filter(isPlainFile)
const linked = listed.filter(p => linkedPart(p, true) !== null)
if (linked.length) warnings.push(`${linked.length} Symlink(s) übergangen (z. B. ${linked[0]}): gelesen werden nur gewöhnliche Dateien im Repo.`)
const sources = tracked.filter(p => SOURCE.test(p) && !TEST.test(p) && !SKIP.test(p))
const owner = new Map()
const unassigned = []
const doubled = []
for (const path of sources) {
  const hits = globs.filter(g => g.re.test(path))
  if (hits.length === 0) { unassigned.push(path); continue }
  const best = Math.max(...hits.map(h => h.weight))
  const top = [...new Set(hits.filter(h => h.weight === best).map(h => h.slug))]
  if (top.length > 1) doubled.push(`${path} (${top.join(', ')})`)
  owner.set(path, top[0])
}

// ---------- Deklarationen und Nutzungen ----------
// Kommentare entfernen (Zeilen bleiben erhalten); in Razor zusätzlich reinen Text zwischen Tags, damit Fließtext keine Bezeichner liefert.
const blank = m => m.replace(/[^\n]/g, '')
const strip = (text, path) => {
  if (/\.py$/.test(path)) return text.replace(/#[^\n]*/g, '')
  const code = text.replace(/\/\*[\s\S]*?\*\//g, blank).replace(/\/\/[^\n]*/g, '').replace(/@\*[\s\S]*?\*@/g, blank)
  return /\.(razor|cshtml)$/i.test(path) ? code.replace(/>([^<@{}]*)</g, (m, inner) => `>${blank(inner)}<`) : code
}

const declared = new Map() // Name -> [{slug, path, line, kind}]
const implementsOf = new Map() // Interface -> Set(slug)
const texts = new Map()
const usages = new Map() // Pfad -> Text nur mit Code, für die Suche nach Nutzungen
const lineAt = (text, offset) => text.slice(0, offset).split('\n').length

const DECL = {
  cs: /^([ \t]*)((?:(?:public|internal|private|protected|static|sealed|abstract|partial|readonly|file|ref|unsafe|new)\s+)*)(class|interface|record|struct|enum)\s+([A-Z]\w*)([^{;\n]*)/gm,
  ts: /^[ \t]*export\s+(?:default\s+)?(?:declare\s+)?(abstract\s+)?(class|interface|type|enum|function|const)\s+([A-Za-z_$][\w$]*)([^{=\n]*)/gm,
  go: /^type\s+([A-Z]\w*)\s+(struct|interface)?/gm,
  py: /^class\s+([A-Za-z_]\w*)\s*(\([^)]*\))?/gm,
  java: /^[ \t]*(?:public\s+|protected\s+)?(?:abstract\s+|final\s+|sealed\s+)*(class|interface|enum|record)\s+([A-Z]\w*)([^{\n]*)/gm,
}
const addDecl = (name, entry) => (declared.get(name) ?? declared.set(name, []).get(name)).push(entry)
const addImpl = (iface, slug) => (implementsOf.get(iface) ?? implementsOf.set(iface, new Set()).get(iface)).add(slug)
const baseNames = list => [...list.matchAll(/([A-Z]\w*)(?:<[^>]*>)?/g)].map(m => m[1])

for (const path of sources) {
  const slug = owner.get(path)
  const raw = readText(join(repo, path))
  const text = strip(raw, path)
  texts.set(path, text)
  usages.set(path, codeOnly(raw, text, path))
  if (!slug) continue
  const lang = langOf(path)
  if (lang === 'cs' && !/\.cs$/i.test(path)) continue
  const found = [...text.matchAll(DECL[lang])]
  if (lang === 'cs') {
    const indents = found.map(m => m[1].replace(/\t/g, '    ').length)
    const top = Math.min(...indents)
    found.forEach((m, i) => {
      const mods = m[2] ?? ''
      if (indents[i] > top || /\b(private|protected)\b/.test(mods)) return
      const kind = m[3] === 'interface' ? 'interface' : 'type'
      addDecl(m[4], { slug, path, line: lineAt(text, m.index), kind })
      const bases = /^\s*(?:<[^>]*>)?\s*(?:\([^)]*\))?\s*:\s*(.*?)(?:\bwhere\b|$)/.exec(m[5] ?? '')?.[1]
      if (bases && m[3] !== 'interface' && !/\babstract\b/.test(mods)) for (const b of baseNames(bases)) addImpl(b, slug)
    })
  } else if (lang === 'ts') {
    for (const m of found) {
      addDecl(m[3], { slug, path, line: lineAt(text, m.index), kind: m[2] === 'interface' ? 'interface' : 'type' })
      const impl = /\bimplements\s+([^{]+)/.exec(m[4] ?? '')?.[1]
      if (impl && !m[1]) for (const b of baseNames(impl)) addImpl(b, slug)
    }
  } else if (lang === 'go') {
    for (const m of found) addDecl(m[1], { slug, path, line: lineAt(text, m.index), kind: m[2] === 'interface' ? 'interface' : 'type' })
  } else if (lang === 'py') {
    for (const m of found) {
      addDecl(m[1], { slug, path, line: lineAt(text, m.index), kind: 'type' })
      for (const b of baseNames(m[2] ?? '')) addImpl(b, slug)
    }
  } else {
    for (const m of found) {
      addDecl(m[2], { slug, path, line: lineAt(text, m.index), kind: m[1] === 'interface' ? 'interface' : 'type' })
      const impl = /\bimplements\s+([^{]+)/.exec(m[3] ?? '')?.[1]
      if (impl) for (const b of baseNames(impl)) addImpl(b, slug)
    }
  }
}

// Eindeutig: nur ein Feature deklariert den Namen (partielle Klassen im selben Feature zählen als eins).
const unique = new Map()
for (const [name, list] of declared) {
  const slugs = new Set(list.map(d => d.slug))
  if (slugs.size === 1 && name.length >= 4) unique.set(name, list[0])
}

// ---------- Kanten ----------
const edges = new Map() // "a>b" -> {from, to, kinds:Set, via:Set, proof}
const addEdge = (from, to, kind, via, proof) => {
  if (!from || !to || from === to) return
  const key = `${from}>${to}`
  const edge = edges.get(key) ?? edges.set(key, { from, to, kinds: new Set(), via: new Set(), proof }).get(key)
  edge.kinds.add(kind)
  if (via) edge.via.add(via)
}
const isCross = (name, slug) => role.get(slug) === 'cross' || CROSS.test(name)

for (const [path, text] of usages) {
  const from = owner.get(path)
  if (!from || ROOT_FILE.test(path) || role.get(from) === 'contract') continue
  const seen = new Set()
  // Ein Bezeichner endet nicht vor einem Umlaut: "Papierkorb" in "Papierkorbübersicht" ist keine Nutzung.
  for (const m of text.matchAll(/(?<![\p{L}\p{N}_])[A-Za-z_]\w{2,}(?![\p{L}\p{N}_])/gu)) {
    const name = m[0]
    if (seen.has(name)) continue
    const decl = unique.get(name)
    if (!decl || decl.slug === from && decl.kind !== 'interface') continue
    seen.add(name)
    const proof = `${path}:${lineAt(text, m.index)}`
    if (decl.slug !== from && role.get(decl.slug) !== 'contract') addEdge(from, decl.slug, isCross(name, decl.slug) ? 'Querschnitt' : 'Typ', name, proof)
    if (decl.kind === 'interface') {
      for (const impl of implementsOf.get(name) ?? []) {
        if (impl === from || role.get(impl) === 'contract') continue
        addEdge(from, impl, isCross(name, impl) ? 'Querschnitt' : 'Laufzeit', name, proof)
      }
    }
  }
}

// Build-Kanten aus csproj (ProjectReference) und package.json (Workspace-Pakete).
const manifestOwner = path => globs.filter(g => g.re.test(path) || g.re.test(path.replace(/[^/]+$/, 'x.cs'))).sort((a, b) => b.weight - a.weight)[0]?.slug
const projects = tracked.filter(p => /\.(csproj|fsproj)$/i.test(p))
const projectSlug = new Map(projects.map(p => [p.replace(/^.*\//, '').toLowerCase(), manifestOwner(p)]))
for (const p of projects) {
  const from = manifestOwner(p)
  const text = readText(join(repo, p))
  for (const m of text.matchAll(/<ProjectReference\s+Include="([^"]+)"/g)) {
    const to = projectSlug.get(m[1].replace(/\\/g, '/').replace(/^.*\//, '').toLowerCase())
    if (to && role.get(to) !== 'contract') addEdge(from, to, 'Build', '', `${p}:${lineAt(text, m.index)}`)
  }
}
const packages = tracked.filter(p => /(^|\/)package\.json$/.test(p) && !SKIP.test(p))
const pkgSlug = new Map()
for (const p of packages) {
  try { const name = JSON.parse(readFileSync(join(repo, p), 'utf8')).name; if (name) pkgSlug.set(name, manifestOwner(p)) } catch {}
}
for (const p of packages) {
  try {
    const json = JSON.parse(readFileSync(join(repo, p), 'utf8'))
    for (const dep of Object.keys({ ...json.dependencies, ...json.devDependencies, ...json.peerDependencies })) {
      const to = pkgSlug.get(dep)
      if (to && role.get(to) !== 'contract') addEdge(manifestOwner(p), to, 'Build', '', p)
    }
  } catch {}
}

// HTTP-Kanten: Ein Feature enthält einen Pfad-String ("/api/chat", $"api/databases/{id}"), der zu einer
// Server-Route eines anderen Features passt. Sagt nur, dass A den Endpunkt von B anspricht, nicht ob die Stelle
// zur Laufzeit erreicht wird oder ob die genaue Unterroute existiert.
const segments = path => path.replace(/[?#].*$/, '').replace(/^~?\/+|\/+$/g, '').toLowerCase().split('/').filter(Boolean)
  .map(s => (/^\{.*\}$|^:\w+$|\{|\$/.test(s) ? '*' : s))
const routes = [] // {slug, segs, proof}
for (const [path, text] of texts) {
  const slug = owner.get(path)
  if (!slug) continue
  // ASP.NET: [Route("...")] an der Controller-Klasse, [controller] = Klassenname ohne "Controller".
  for (const m of text.matchAll(/\[Route\("([^"]*)"\)\][\s\S]{0,400}?\bclass\s+(\w+?)(?:Controller)?\b/g)) {
    routes.push({ slug, segs: segments(m[1].replace(/\[controller\]/gi, m[2])), proof: `${path}:${lineAt(text, m.index)}` })
  }
  // Minimal APIs und Express-artige Router.
  for (const m of text.matchAll(/\b(?:Map(?:Get|Post|Put|Patch|Delete|Group|Methods)|(?:app|router|server)\.(?:get|post|put|patch|delete|use|route))\(\s*["'`]([^"'`]+)["'`]/g)) {
    routes.push({ slug, segs: segments(m[1]), proof: `${path}:${lineAt(text, m.index)}` })
  }
}
const routeOf = segs => {
  let best = null
  for (const r of routes) {
    if (r.segs.length === 0 || r.segs.length > segs.length) continue
    if (r.segs.every((s, i) => s === '*' || segs[i] === '*' || s === segs[i]) && (!best || r.segs.length > best.segs.length)) best = r
  }
  return best
}
if (routes.length) {
  for (const [path, raw] of texts) {
    const from = owner.get(path)
    if (!from) continue
    for (const m of raw.matchAll(/["'`]((?:https?:\/\/[^"'`\/]+)?\/?(?:api|v\d)\/[^"'`\s]*)["'`]/g)) {
      const segs = segments(m[1].replace(/^https?:\/\/[^/]+/, ''))
      const route = routeOf(segs)
      if (route && route.slug !== from) addEdge(from, route.slug, 'HTTP', `/${segs.join('/')}`, `${path}:${lineAt(raw, m.index)}`)
    }
  }
}

// ---------- Ausgabe ----------
const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0)
// stdout ganz abgeben, bevor der Prozess endet: an einer langsamen Pipe ginge sonst der Rest verloren.
const emit = text => new Promise((done, failed) => process.stdout.write(text, error => (error ? failed(error) : done())))
const ORDER =['Build', 'Typ', 'Laufzeit', 'HTTP', 'Querschnitt']
const rows = [...edges.values()]
  .map(e => ({ ...e, kinds: ORDER.filter(k => e.kinds.has(k)), via: [...e.via].slice(0, 5) }))
  // Nach Zeichenwert, nicht nach Sprache des Systems: sonst ordnet ein schwedischer Rechner "ä" anders als ein englischer.
  .sort((a, b) => byCode(a.from, b.from) || byCode(a.to, b.to))
const nodeId = slug => slug.replace(/[^A-Za-z0-9]/g, '_')

const EN = option('--lang', 'de') === 'en'

// ---------- edges.json: die Quelle für die Karte ----------
// Sprachneutrale Schlüssel, feste Reihenfolge, kein Zeitstempel: gleiche Eingabe ergibt gleiche Bytes.
const KIND_KEY = { Build: 'build', Typ: 'type', Laufzeit: 'runtime', HTTP: 'http', Querschnitt: 'cross' }
const edgesPath = join(blueprintDir, 'edges.json')
const gitOrNull = (...a) => { try { return git(...a).trim() } catch { return null } }
const fileCount = new Map()
for (const slug of owner.values()) fileCount.set(slug, (fileCount.get(slug) ?? 0) + 1)
const known = rows.filter(e => bySlug.has(e.from) && bySlug.has(e.to))
for (const e of rows) if (!known.includes(e)) warnings.push(`Kante ${e.from} > ${e.to} nennt ein unbekanntes Feature; nicht geschrieben.`)
// Geänderte oder neue Quelldateien: -z liefert rohe Namen, --untracked-files=all auch die Dateien in einem
// neuen Ordner (sonst nur den Ordner). Nach einer Umbenennung folgt der alte Name als eigener Eintrag.
const dirtySources = () => {
  // Roh, ohne trim: die ersten zwei Zeichen jedes Eintrags sind der Zustand, und der kann mit einem Leerzeichen beginnen.
  let out = null
  try { out = git('status', '--porcelain', '-z', '--untracked-files=all') } catch {}
  if (out === null) {
    warnings.push('git status ist fehlgeschlagen; isDirty steht vorsichtshalber auf true.')
    return true
  }
  const entries = out.split('\0')
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]
    if (entry.length < 4) continue
    if (SOURCE.test(entry.slice(3))) return true
    if (/[RC]/.test(entry.slice(0, 2))) { if (SOURCE.test(entries[i + 1] ?? '')) return true; i++ }
  }
  return false
}
const edgesFile = {
  schema: 1,
  generator: GENERATOR,
  commit: gitOrNull('rev-parse', 'HEAD'),
  isDirty: dirtySources(),
  lang: EN ? 'en' : 'de',
  features: features.map(f => ({
    slug: f.slug,
    name: f.name,
    summary: f.summary,
    role: role.get(f.slug) ?? 'domain',
    globs: globs.filter(g => g.slug === f.slug).map(g => g.glob).sort(),
    fileCount: fileCount.get(f.slug) ?? 0,
  })),
  edges: known.map(e => ({ from: e.from, to: e.to, kinds: e.kinds.map(k => KIND_KEY[k]), via: e.via, proof: e.proof })),
  unassigned: [...unassigned].sort().slice(0, 200),
  doubled: [...doubled].sort().slice(0, 200),
}
const edgesText = `${JSON.stringify(edgesFile, null, 2)}\n`
// Stand und Arbeitsverzeichnis ändern sich mit jedem Commit; verglichen wird nur, was errechnet ist.
const computedPart = text => { try { const { commit, isDirty, ...rest } = JSON.parse(text); return JSON.stringify(rest) } catch { return null } }
const pagePath = join(blueprintDir, 'map.html')
// Alle Ausgaben eines Laufs: erst jede vollständig in eine eigene, neu angelegte Nachbardatei, dann alle umbenennen.
// - Der Name der Nachbardatei ist zufällig und sie wird exklusiv angelegt ("wx"): ein vorbereiteter Symlink
//   unter einem festen Namen kann den Schreibzugriff so nicht auf eine Quelldatei umlenken.
// - Scheitert eine Nachbardatei, ist noch kein Ziel ersetzt: edges.json und map.html bleiben vom selben Lauf.
const writeAll = outputs => {
  if (outputs.length === 0) return
  // Geschrieben wird nur in einen Ordner, der wirklich im Repo liegt (auch nach Auflösen von Symlinks).
  const inside = (() => {
    try {
      return isWithin(realpathSync.native(resolve(repo)), realpathSync.native(blueprintDir))
    } catch { return false }
  })()
  if (!inside) fail(`Der Blueprint-Ordner liegt nicht im Repo: ${blueprintDir}. Nichts geschrieben.`)
  // Auch kein Symlink auf dem Weg dorthin: er könnte auf einen anderen Ordner des Repos zeigen,
  // und map.html landete dann auf einer gleichnamigen Datei der Anwendung.
  // Geprüft wird der Ordner, in den wirklich geschrieben wird, von ihm aus nach oben bis zum Repo (within.mjs),
  // nicht ein daraus errechneter Pfad "relativ zum Repo": der kann unter Windows einen anderen Ordner meinen.
  const way = wayToRepo(blueprintDir, realpathSync.native(resolve(repo)), { lstatSync, realpath: realpathSync.native, dirname })
  if (way === 'linked') fail(`Der Blueprint-Ordner liegt hinter einem Symlink: ${blueprintDir}. Nichts geschrieben.`)
  if (way !== 'ok') fail(`Vom Blueprint-Ordner führt kein Weg nach oben zum Repo: ${blueprintDir}. Nichts geschrieben.`)
  for (const [path] of outputs) {
    let isDir = false, isLinked = false
    try { const stat = lstatSync(path); isDir = stat.isDirectory(); isLinked = stat.isSymbolicLink() } catch {}
    if (isDir) fail(`Ziel ist ein Ordner, keine Datei: ${path}. Nichts geschrieben.`)
    // Auch ein Symlink ins Leere: ersetzt würde der Link selbst, und zurücksetzen liesse er sich nicht.
    if (isLinked) fail(`Ziel ist ein Symlink, keine Datei: ${path}. Nichts geschrieben.`)
  }
  try {
    const left = writeOutputs(outputs)
    if (left.length) warnings.push(`Geschrieben, aber nicht aufgeräumt (bitte löschen): ${left.join(', ')}`)
  } catch (error) {
    console.error(`Schreiben fehlgeschlagen: ${error.message}`)
    process.exit(1)
  }
}
// --fragment: die Karte ohne Dokumentgerüst auf stdout (für ein Artefakt); schreibt nichts.
if (flag('--fragment')) {
  await emit(renderPage(edgesFile, { fragment: true }))
  process.exit(0)
}
// --html schreibt map.html daneben und schaltet --write ein: beide Dateien sind immer vom selben Lauf.
const pageText = renderPage(edgesFile)
if (flag('--html') && (features.length > MAX_FEATURES || known.length > MAX_EDGES)) {
  warnings.push(`map.html ohne Graph: ${features.length} Features und ${known.length} Kanten liegen über der Grenze (${MAX_FEATURES} / ${MAX_EDGES}).`)
}
writeAll([
  ...(flag('--write') || flag('--html') ? [[edgesPath, edgesText]] : []),
  ...(flag('--html') ? [[pagePath, pageText]] : []),
])

const check = flag('--check') ? checkBlueprints() : null
if (check) {
  const current = existsSync(edgesPath) && isPlainAt(edgesPath) ? readFileSync(edgesPath, 'utf8') : null
  // Erst das Schema, dann der Stand: commit und isDirty bleiben beim Vergleich aussen vor, müssen aber da sein
  // und den richtigen Typ haben, sonst weist das Pane die Datei ab und --check hätte sie durchgewinkt.
  let wrong = null
  if (current !== null) { try { wrong = schemaError(JSON.parse(current)) } catch { wrong = 'kein JSON' } }
  if (current === null) check.push('edges.json fehlt (edges.mjs --write)')
  else if (wrong !== null) check.push(`edges.json entspricht nicht Schema 1: ${wrong} (edges.mjs --write)`)
  else if (computedPart(current) !== computedPart(edgesText)) check.push('edges.json passt nicht zum errechneten Stand (edges.mjs --write)')
  // Eine Karte, die nicht aus der vorliegenden edges.json stammt, sähe gültig aus und zeigte Altes.
  if (current !== null && existsSync(pagePath)) {
    let fromCurrent = null
    try { fromCurrent = renderPage(JSON.parse(current)) } catch {}
    if (!isPlainAt(pagePath) || fromCurrent === null || readFileSync(pagePath, 'utf8') !== fromCurrent) check.push('map.html passt nicht zu edges.json (edges.mjs --html)')
  }
}
if (flag('--json')) {
  // stdout bleibt reines JSON in der alten Form; die Warnungen gehen wie im anderen Zweig auf stderr,
  // sonst bliebe etwa eine nicht aufgeräumte Hilfsdatei ungenannt.
  for (const w of warnings) console.error(w)
  await emit(`${JSON.stringify({ sources: sources.length, assigned: owner.size, unassigned, doubled, edges: rows, check }, null, 1)}\n`)
  process.exit(0)
}

const out = []
out.push(`<!-- edges.mjs: ${sources.length} Quelldateien, ${owner.size} zugeordnet, ${unassigned.length} ohne Feature, ${doubled.length} doppelt -->`)
const KIND_EN ={ Build: 'Build', Typ: 'Type', Laufzeit: 'Runtime', HTTP: 'HTTP', Querschnitt: 'Cross-cutting' }
out.push('', EN ? '## Edges (verified)' : '## Kanten (geprüft)', '')
out.push(EN ? '| From | To | Kind | via | Evidence |' : '| Von | Nach | Art | via | Beleg |', '|-----|------|-----|-----|-------|')
for (const e of rows) {
  const kinds = e.kinds.map(k => (EN ? KIND_EN[k] : k)).join(', ')
  out.push(`| [${bySlug.get(e.from)?.name ?? e.from}](./${e.from}.md) | [${bySlug.get(e.to)?.name ?? e.to}](./${e.to}.md) | ${kinds} | ${e.via.map(v => `\`${v}\``).join(', ')} | \`${e.proof}\` |`)
}
if (!flag('--no-mermaid')) {
  out.push('', '```mermaid', 'graph LR')
  for (const f of features) out.push(`    ${nodeId(f.slug)}["${f.name.replace(/["[\]]/g, '')}"]`)
  for (const e of rows) {
    const drawn = e.kinds.filter(k => k !== 'Querschnitt')
    if (drawn.length === 0) continue
    out.push(`    ${nodeId(e.from)} ${drawn.every(k => k === 'Laufzeit' || k === 'HTTP') ? '-.->' : '-->'} ${nodeId(e.to)}`)
  }
  out.push('```')
}
out.push('', EN
  ? 'Arrow = "uses". Solid: build or type edge; dashed: runtime only, through an interface (DI) or an HTTP endpoint. An HTTP edge means the source names a route of the target; whether that code path is reached, and whether the exact sub-route exists, needs a look at the code. Cross-cutting edges (settings, audit, identity, logging) appear only in the table.'
  : 'Pfeil = „benutzt“. Durchgezogen: Build- oder Typ-Kante; gestrichelt: nur zur Laufzeit über ein Interface (DI) oder einen HTTP-Endpunkt. Eine HTTP-Kante heißt: Die Quelle nennt eine Route des Ziels; ob diese Stelle zur Laufzeit erreicht wird und ob die genaue Unterroute existiert, zeigt erst der Code. Querschnitt-Kanten (Settings, Audit, Identity, Logging) stehen nur in der Tabelle.')
if (warnings.length) {
  out.push('', '<!-- Warnungen:')
  for (const w of warnings) out.push(`  ${w}`)
  out.push('-->')
  for (const w of warnings) console.error(w)
}
if (unassigned.length || doubled.length) {
  out.push('', '<!-- Zuordnung unvollständig:')
  for (const p of unassigned.slice(0, 40)) out.push(`  ohne Feature: ${p}`)
  if (unassigned.length > 40) out.push(`  ... und ${unassigned.length - 40} weitere`)
  for (const p of doubled.slice(0, 20)) out.push(`  doppelt: ${p}`)
  out.push('-->')
}
if (check) {
  out.push('', '<!-- Prüfung der Blueprint-Dateien:')
  for (const c of check) out.push(`  ${c}`)
  if (check.length === 0) out.push('  keine Befunde')
  out.push('-->')
}
console.log(out.join('\n'))

// ---------- Prüfung der Feature-Dateien (Pfade und Bezeichner) ----------
function checkBlueprints() {
  const findings = []
  const ignored = path => { try { git('check-ignore', '-q', path); return true } catch { return false } }
  // Bezeichner aus allen versionierten Textdateien (auch Kommentare, csproj, Dockerfile, YAML) und alle Dateinamen ohne Endung.
  const tokens = new Set()
  const TEXT_FILE = /\.(cs|razor|cshtml|ts|tsx|js|jsx|mjs|cjs|go|py|java|kt|csproj|fsproj|props|targets|json|ya?ml|toml|xml|config|sh|ps1|conf|env|example|sql|html|css|md|txt)$|(^|\/)(Dockerfile[^/]*|Makefile|\.env[^/]*)$/i
  for (const path of tracked) {
    // Der Blueprint belegt sich nicht selbst, auch nicht mit dem Namen einer seiner Dateien.
    if (isBlueprintFile(path)) continue
    for (const part of path.split('/')) tokens.add(part.replace(/\..*$/, ''))
    if (!TEXT_FILE.test(path) || SKIP.test(path)) continue
    try { for (const m of readFileSync(join(repo, path), 'utf8').matchAll(/\b[A-Za-z_]\w{2,}\b/g)) tokens.add(m[0]) } catch {}
  }
  for (const f of features) {
    const file = join(blueprintDir, `${f.slug}.md`)
    if (!existsSync(file) || !isPlainAt(file)) { findings.push(`${f.slug}.md fehlt`); continue }
    const md = readText(file)
    const files = sectionOf(md, /^## (Dateien|Files)\b/m)
    for (const line of files.split('\n')) {
      let dir = ''
      for (const [, token] of line.matchAll(/`([^`]+)`/g)) {
        const path = token.replace(/^\.\//, '')
        if (!/^[\w.@\-/]+$/.test(path) || path.endsWith('/')) continue
        if (!path.includes('/') && path.startsWith('.')) continue
        const full = path.includes('/') ? path : dir + path
        if (path.includes('/')) dir = path.slice(0, path.lastIndexOf('/') + 1)
        if (!path.includes('/') && /^[A-Z]\w*(\.[A-Z]\w*)+$/.test(path)) continue // Namespace wie System.Text.Json
        if (!SOURCE.test(full) && !/\.(csproj|json|ya?ml|toml|mod|sql)$/.test(full)) continue
        if (!existsSync(join(repo, full)) && !ignored(full)) findings.push(`${f.slug}.md: Pfad existiert nicht: ${full}`)
      }
    }
    for (const [, token] of md.matchAll(/`([A-Z][A-Za-z0-9_]{3,})(?:\.[A-Za-z_]\w*)?(?:\(\))?`/g)) {
      if (!tokens.has(token)) findings.push(`${f.slug}.md: Bezeichner nicht im Code: ${token}`)
    }
  }
  return [...new Set(findings)]
}
