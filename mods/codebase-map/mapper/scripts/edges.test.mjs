// Tests für edges.mjs: ein kleines Wegwerf-Repo, darauf das Skript als Prozess.
// Aufruf: node --test mapper/scripts/edges.test.mjs
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { codeOnly } from './code-only.mjs'
import { schemaError } from './edges-schema.mjs'
import { anchorsOf, renderPage } from './map-page.mjs'
import { isWithinBy, wayToRepo } from './within.mjs'
import { writeOutputs } from './write-outputs.mjs'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'edges.mjs')

const INDEX = `# Codebase-Blueprint

**Stand (Commit):** 0000000

## Features

| Feature | Kurzbeschreibung | Blueprint |
|---------|------------------|-----------|
| Bestellung | Nimmt Bestellungen an | [bestellung.md](./bestellung.md) |
| Lager & "Bestand" | Führt den Bestand | [lager.md](./lager.md) |
| Protokoll | Schreibt das Audit-Log | [protokoll.md](./protokoll.md) |

## Zuordnung

| Feature | Pfade | Rolle |
|---------|-------|-------|
| [Bestellung](./bestellung.md) | \`src/order/**\` | fach |
| [Lager](./lager.md) | \`src/stock/**\` | fach |
| [Protokoll](./protokoll.md) | \`src/audit/**\` | Querschnitt |
`

const FILES = {
  'docs/blueprints/INDEX.md': INDEX,
  'docs/blueprints/bestellung.md': '# Bestellung\n\n## Dateien\n\n- `src/order/place.ts`\n',
  'docs/blueprints/lager.md': '# Lager\n\n## Dateien\n\n- `src/stock/shelf.ts`\n',
  'docs/blueprints/protokoll.md': '# Protokoll\n\n## Dateien\n\n- `src/audit/trail.ts`\n',
  'src/stock/shelf.ts': 'export class StockShelf {\n  take() {}\n}\n',
  'src/audit/trail.ts': 'export class TrailWriter {\n  note() {}\n}\n',
  'src/order/place.ts': "import { StockShelf } from '../stock/shelf'\nimport { TrailWriter } from '../audit/trail'\nexport const place = (s: StockShelf, t: TrailWriter) => s.take()\n",
  'src/loose/alone.ts': 'export const alone = 1\n',
}

let repo = ''
const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' })
const run = (...args) => spawnSync(process.execPath, [SCRIPT, repo, ...args], { encoding: 'utf8' })
const edgesPath = () => join(repo, 'docs/blueprints/edges.json')
const mapPath = () => join(repo, 'docs/blueprints/map.html')
const readEdges = () => JSON.parse(readFileSync(edgesPath(), 'utf8'))

before(() => {
  repo = mkdtempSync(join(tmpdir(), 'edges-test-'))
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true })
    writeFileSync(join(repo, path), text, 'utf8')
  }
  git('init', '-q')
  git('add', '-A')
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init')
})

after(() => rmSync(repo, { recursive: true, force: true }))

describe('edges.mjs', () => {
  test('without the new switches nothing is written and the section still has its Mermaid block', () => {
    const ran = run()
    assert.equal(ran.status, 0, ran.stderr)
    assert.match(ran.stdout, /## Kanten \(geprüft\)/)
    assert.match(ran.stdout, /```mermaid\ngraph LR/)
    assert.equal(existsSync(edgesPath()), false)
  })

  test('--no-mermaid leaves the block out, the table stays', () => {
    const ran = run('--no-mermaid')
    assert.equal(ran.status, 0, ran.stderr)
    assert.doesNotMatch(ran.stdout, /```mermaid/)
    assert.match(ran.stdout, /\| Von \| Nach \| Art \| via \| Beleg \|/)
  })

  test('--write: edges.json follows the contract', () => {
    const ran = run('--write')
    assert.equal(ran.status, 0, ran.stderr)
    const file = readEdges()
    assert.equal(file.schema, 1)
    assert.match(file.generator, /^edges\.mjs \d+\.\d+\.\d+$/)
    assert.equal(file.commit, git('rev-parse', 'HEAD').trim())
    assert.equal(file.isDirty, false)
    assert.equal(file.lang, 'de')
    assert.deepEqual(file.features.map(f => f.slug), ['bestellung', 'lager', 'protokoll'])
    assert.deepEqual(file.features[0], {
      slug: 'bestellung',
      name: 'Bestellung',
      summary: 'Nimmt Bestellungen an',
      role: 'domain',
      globs: ['src/order/**'],
      fileCount: 1,
    })
    assert.equal(file.features[1].name, 'Lager & "Bestand"')
    assert.equal(file.features[2].role, 'cross')
    assert.deepEqual(file.edges, [
      { from: 'bestellung', to: 'lager', kinds: ['type'], via: ['StockShelf'], proof: 'src/order/place.ts:1' },
      { from: 'bestellung', to: 'protokoll', kinds: ['cross'], via: ['TrailWriter'], proof: 'src/order/place.ts:2' },
    ])
    assert.deepEqual(file.unassigned, ['src/loose/alone.ts'])
    assert.deepEqual(file.doubled, [])
    const slugs = new Set(file.features.map(f => f.slug))
    for (const e of file.edges) assert.ok(slugs.has(e.from) && slugs.has(e.to))
  })

  test('two runs on the same state give the same bytes', () => {
    run('--write')
    const first = readFileSync(edgesPath())
    run('--write')
    assert.ok(first.equals(readFileSync(edgesPath())))
    assert.ok(first.toString('utf8').endsWith('}\n'))
    assert.equal(first.includes(13), false, 'no carriage return')
    assert.equal(existsSync(`${edgesPath()}.tmp`), false)
  })

  test('--lang en writes the language, the kinds stay neutral', () => {
    run('--write', '--lang', 'en')
    const file = readEdges()
    assert.equal(file.lang, 'en')
    assert.deepEqual(file.edges[0].kinds, ['type'])
    run('--write')
  })

  test('--json on stdout is as before (German kinds), also beside --write', () => {
    const ran = run('--json')
    const out = JSON.parse(ran.stdout)
    assert.deepEqual(out.edges[0].kinds, ['Typ'])
    assert.deepEqual(Object.keys(out), ['sources', 'assigned', 'unassigned', 'doubled', 'edges', 'check'])
  })

  test('--check: a fitting edges.json is fine, a stale or missing one is reported', () => {
    run('--write')
    assert.doesNotMatch(run('--check').stdout, /edges\.json/)
    const file = readEdges()
    writeFileSync(edgesPath(), `${JSON.stringify({ ...file, commit: 'other', isDirty: true }, null, 2)}\n`)
    assert.doesNotMatch(run('--check').stdout, /edges\.json/, 'commit and isDirty do not count')
    writeFileSync(edgesPath(), `${JSON.stringify({ ...file, edges: [] }, null, 2)}\n`)
    assert.match(run('--check').stdout, /edges\.json passt nicht/)
    rmSync(edgesPath())
    assert.match(run('--check').stdout, /edges\.json fehlt/)
    run('--write')
  })

  test('a changed source file makes isDirty true', () => {
    writeFileSync(join(repo, 'src/stock/shelf.ts'), `${FILES['src/stock/shelf.ts']}// changed\n`)
    run('--write')
    assert.equal(readEdges().isDirty, true)
    writeFileSync(join(repo, 'src/stock/shelf.ts'), FILES['src/stock/shelf.ts'])
  })

  test('--html writes map.html and edges.json from the same run, the same bytes twice', () => {
    rmSync(edgesPath(), { force: true })
    const ran = run('--html')
    assert.equal(ran.status, 0, ran.stderr)
    assert.ok(existsSync(edgesPath()), '--html switches --write on')
    const first = readFileSync(mapPath())
    run('--html')
    assert.ok(first.equals(readFileSync(mapPath())))
    const html = first.toString('utf8')
    assert.ok(html.startsWith('<!doctype html>\n<html lang="de">'))
    assert.equal(first.includes(13), false, 'no carriage return')
    // the data is the content of edges.json
    const data = JSON.parse(/<script type="application\/json" id="cm-data">(.*?)<\/script>/s.exec(html)[1])
    assert.deepEqual(data, readEdges())
  })

  test('map.html loads nothing from outside', () => {
    const html = readFileSync(mapPath(), 'utf8')
    assert.doesNotMatch(html, /\b(src|href)\s*=\s*["']?(https?:)?\/\//i)
    // url(#…) is a reference inside the page (the arrow heads), anything else would load
    assert.doesNotMatch(html, /@import|url\((?!#)|<link\b|<iframe\b|<img\b/i)
    assert.doesNotMatch(html, /\bfetch\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|document\.cookie/)
    assert.doesNotMatch(html, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/)
    assert.equal((html.match(/<script\b/g) ?? []).length, 2)
  })

  test('a feature name with markup stays text: nothing in it ends the data or becomes an element', () => {
    const index = join(repo, 'docs/blueprints/INDEX.md')
    writeFileSync(index, INDEX.replace('| Bestellung | Nimmt Bestellungen an |', '| Bestellung</script><img src=x onerror=alert(1)> | <b>fett</b> & "quote" |'))
    const html = run('--fragment').stdout
    writeFileSync(index, INDEX)
    assert.doesNotMatch(html, /<img/i)
    assert.doesNotMatch(html, /<b>fett/)
    assert.equal((html.match(/<\/script>/g) ?? []).length, 2)
    const data = JSON.parse(/<script type="application\/json" id="cm-data">(.*?)<\/script>/s.exec(html)[1])
    assert.equal(data.features[0].name, 'Bestellung</script><img src=x onerror=alert(1)>')
    assert.equal(data.features[0].summary, '<b>fett</b> & "quote"')
  })

  test('--fragment prints the page without the document frame and writes nothing', () => {
    rmSync(edgesPath(), { force: true })
    rmSync(mapPath(), { force: true })
    const ran = run('--fragment', '--write', '--html')
    assert.equal(ran.status, 0, ran.stderr)
    assert.equal(existsSync(edgesPath()), false)
    assert.equal(existsSync(mapPath()), false)
    assert.ok(ran.stdout.startsWith('<title>Codebase-Karte</title>'))
    assert.doesNotMatch(ran.stdout, /<!doctype|<html|<head|<body|<\/body|<\/html/i)
    assert.match(ran.stdout, /data-fragment="1"/)
    assert.doesNotMatch(ran.stdout, /## Kanten/)
  })

  test('without a mapping the script ends with 2 and writes nothing', () => {
    rmSync(edgesPath(), { force: true })
    const index = join(repo, 'docs/blueprints/INDEX.md')
    writeFileSync(index, INDEX.slice(0, INDEX.indexOf('## Zuordnung')))
    const ran = run('--write')
    assert.equal(ran.status, 2)
    assert.equal(existsSync(edgesPath()), false)
    writeFileSync(index, INDEX)
  })
})

// Aus dem Review: was beim Schreiben, Zählen und Prüfen schiefgehen kann.
describe('edges.mjs, the ways it must not fail', () => {
  const index = () => join(repo, 'docs/blueprints/INDEX.md')

  test('a file waiting under the old temporary name is left alone', () => {
    const old = `${edgesPath()}.tmp`
    writeFileSync(old, 'keep')
    const ran = run('--html')
    assert.equal(ran.status, 0, ran.stderr)
    assert.equal(readFileSync(old, 'utf8'), 'keep')
    rmSync(old)
    const left = readdirSync(dirname(edgesPath())).filter(name => name.endsWith('.tmp'))
    assert.deepEqual(left, [], 'no staging file stays behind')
  })

  test('a symlink under the old temporary name does not lead the write into a source file', t => {
    const old = `${edgesPath()}.tmp`
    const target = join(repo, 'src/stock/shelf.ts')
    try {
      symlinkSync(target, old)
    } catch (error) {
      t.skip(`no symlinks here (${error.code})`)
      return
    }
    const ran = run('--write')
    rmSync(old)
    assert.equal(ran.status, 0, ran.stderr)
    assert.equal(readFileSync(target, 'utf8'), FILES['src/stock/shelf.ts'])
  })

  test('when map.html cannot be written, edges.json stays as it was: both from one run or neither', () => {
    run('--write')
    const before = readFileSync(edgesPath())
    writeFileSync(join(repo, 'src/order/place.ts'), `${FILES['src/order/place.ts']}export class Fresh {}\n`)
    rmSync(mapPath(), { force: true })
    mkdirSync(mapPath())
    const ran = run('--html')
    rmSync(mapPath(), { recursive: true })
    writeFileSync(join(repo, 'src/order/place.ts'), FILES['src/order/place.ts'])
    assert.notEqual(ran.status, 0)
    assert.match(ran.stderr, /Nichts geschrieben/)
    assert.ok(before.equals(readFileSync(edgesPath())))
  })

  test('--check names a map.html that does not come from the edges.json beside it', () => {
    run('--html')
    assert.doesNotMatch(run('--check').stdout, /map\.html/)
    writeFileSync(mapPath(), readFileSync(mapPath(), 'utf8').replace('Nimmt Bestellungen an', 'Etwas Altes'))
    assert.match(run('--check').stdout, /map\.html passt nicht zu edges\.json/)
    run('--html')
  })

  test('a file name outside ASCII is counted like any other', () => {
    const path = join(repo, 'src/stock/größe.ts')
    writeFileSync(path, 'export const size = 1\n')
    run('--write')
    rmSync(path)
    assert.equal(readEdges().features[1].fileCount, 2)
  })

  test('a source file in a new, untracked folder makes isDirty true', () => {
    run('--write')
    assert.equal(readEdges().isDirty, false)
    mkdirSync(join(repo, 'src/stock/neu'))
    writeFileSync(join(repo, 'src/stock/neu/extra.ts'), 'export const extra = 1\n')
    run('--write')
    rmSync(join(repo, 'src/stock/neu'), { recursive: true })
    assert.equal(readEdges().isDirty, true)
    run('--write')
  })

  test('an empty "## Features" does not make the next table of links the feature list', () => {
    const cut = INDEX.replace(/\| Feature \| Kurzbeschreibung[\s\S]*?(?=\n## Zuordnung)/, '')
    assert.match(cut, /## Features\n\n\n## Zuordnung/)
    writeFileSync(index(), cut)
    const ran = run('--write')
    writeFileSync(index(), INDEX)
    assert.equal(ran.status, 2)
    assert.match(ran.stderr, /Keine Feature-Tabelle/)
  })

  test('a slug that is a path ends the run with 2 before anything is read or written', () => {
    writeFileSync(index(), INDEX.replace('[lager.md](./lager.md)', '[lager.md](./../../README.md)'))
    const ran = run('--check', '--write')
    writeFileSync(index(), INDEX)
    assert.equal(ran.status, 2)
    assert.match(ran.stderr, /Ungültiger Feature-Slug/)
  })

  test('a row whose link is no "./<slug>.md" ends the run with 2 instead of dropping the feature', () => {
    for (const target of ['./bad name.md', './.md', 'lager.md', './lager.txt']) {
      rmSync(edgesPath(), { force: true })
      writeFileSync(index(), INDEX.replace('[lager.md](./lager.md) |\n| Protokoll', `[lager.md](${target}) |\n| Protokoll`))
      const ran = run('--write')
      writeFileSync(index(), INDEX)
      assert.equal(ran.status, 2, target)
      assert.match(ran.stderr, /Ungültiger (Link|Feature-Slug)/, target)
      assert.equal(existsSync(edgesPath()), false, target)
    }
    run('--write')
  })

  // Ein Ordner-Symlink; unter Windows eine Junction, die ohne besondere Rechte geht.
  const linkDir = (target, path) => symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir')

  test('a blueprint folder behind a symlink is not written into: map.html of the application stays', t => {
    const web = join(repo, 'web')
    mkdirSync(web)
    writeFileSync(join(web, 'INDEX.md'), INDEX)
    writeFileSync(join(web, 'map.html'), 'the application')
    const link = join(repo, 'docs/linked')
    try {
      linkDir(web, link)
    } catch (error) {
      rmSync(web, { recursive: true })
      t.skip(`no symlinks here (${error.code})`)
      return
    }
    const ran = run('--index', 'docs/linked/INDEX.md', '--html')
    const page = readFileSync(join(web, 'map.html'), 'utf8')
    const wrote = existsSync(join(web, 'edges.json'))
    rmSync(link, { recursive: true })
    rmSync(web, { recursive: true })
    assert.equal(ran.status, 2)
    assert.match(ran.stderr, /hinter einem Symlink/)
    assert.equal(page, 'the application')
    assert.equal(wrote, false)
  })

  // The folder is tracked, so git names the file whatever stands there now: only the check of the folders
  // above a file keeps it from being read through the link.
  test('a tracked file whose folder was replaced by a link is not read', t => {
    const outside = mkdtempSync(join(tmpdir(), 'edges-outside-'))
    writeFileSync(join(outside, 'trail.ts'), 'export class OutsideSecret {\n  note() {}\n}\n')
    const audit = join(repo, 'src/audit')
    const aside = join(repo, 'audit-aside')
    renameSync(audit, aside)
    const back = () => {
      rmSync(audit, { recursive: true, force: true })
      renameSync(aside, audit)
      rmSync(outside, { recursive: true })
    }
    try {
      linkDir(outside, audit)
    } catch (error) {
      back()
      t.skip(`no symlinks here (${error.code})`)
      return
    }
    assert.match(git('ls-files'), /src\/audit\/trail\.ts/)
    assert.equal(readFileSync(join(audit, 'trail.ts'), 'utf8').includes('OutsideSecret'), true, 'the link leads outside')
    const ran = run('--write')
    const file = readEdges()
    back()
    run('--write')
    assert.equal(ran.status, 0, ran.stderr)
    assert.equal(file.features[2].fileCount, 0)
    assert.doesNotMatch(JSON.stringify(file) + ran.stdout, /OutsideSecret/)
    // and the run says that it passed something over
    assert.match(ran.stdout + ran.stderr, /Symlink\(s\) übergangen/)
  })

  test('a row of the feature table without a whole link ends the run with 2', () => {
    const rows = [
      '| Lager | Führt den Bestand | [lager.md](./lager.md |',
      '| Lager | Führt den Bestand | lager.md |',
      '| Lager | Führt den Bestand |',
      // indented rows are rows too
      '  | Lager | Führt den Bestand | kein Link |',
      '\t| Lager | Führt den Bestand | [lager.md](./lager.md |',
      // half a link is none
      '| Lager | Führt den Bestand | ](./lager.md) |',
      '| Lager | Führt den Bestand | (./lager.md) |',
      // a target with spaces around it is none for the pane, so it is none here
      '| Lager | Führt den Bestand | [lager.md]( ./lager.md ) |',
      '| Lager | Führt den Bestand | [lager.md](./lager.md ) |',
      '| Lager | Führt den Bestand | [lager.md]( ./lager.md) |',
      // the third cell has to end
      '| Lager | Führt den Bestand | [lager.md](./lager.md)',
      '| | Führt den Bestand | [lager.md](./lager.md) |',
    ]
    for (const row of rows) {
      rmSync(edgesPath(), { force: true })
      writeFileSync(index(), INDEX.replace('| Lager & "Bestand" | Führt den Bestand | [lager.md](./lager.md) |', row))
      const ran = run('--write')
      writeFileSync(index(), INDEX)
      assert.equal(ran.status, 2, row)
      assert.match(ran.stderr, /Ungültiger Link in der Feature-Tabelle/, row)
      assert.equal(existsSync(edgesPath()), false, row)
    }
    run('--write')
  })

  test('an indented feature table is read like any other', () => {
    const indented = INDEX.replace(/^\| (Feature \| Kurz|-{3,}\|-|Bestellung \| Nimmt|Lager & |Protokoll \| Schreibt)/gm, '  | $1')
    assert.notEqual(indented, INDEX)
    writeFileSync(index(), indented)
    const ran = run('--write')
    const slugs = readEdges().features.map(f => f.slug)
    writeFileSync(index(), INDEX)
    run('--write')
    assert.equal(ran.status, 0, ran.stderr)
    assert.deepEqual(slugs, ['bestellung', 'lager', 'protokoll'])
  })

  test('a feature without a summary is a feature, as it always was', () => {
    for (const cell of ['', '   ']) {
      writeFileSync(index(), INDEX.replace('| Lager & "Bestand" | Führt den Bestand |', `| Lager |${cell}|`))
      const ran = run('--write')
      const lager = readEdges().features[1]
      writeFileSync(index(), INDEX)
      assert.equal(ran.status, 0, ran.stderr)
      assert.deepEqual([lager.slug, lager.name, lager.summary], ['lager', 'Lager', ''])
    }
    run('--write')
  })

  test('with --json the warnings still go to stderr, and stdout stays JSON alone', () => {
    writeFileSync(index(), `${INDEX}| [Fremd](./fremd.md) | \`src/fremd/**\` | fach |\n`)
    const ran = run('--json')
    writeFileSync(index(), INDEX)
    assert.equal(ran.status, 0, ran.stderr)
    assert.match(ran.stderr, /Zuordnung nennt fremd\.md/)
    assert.deepEqual(Object.keys(JSON.parse(ran.stdout)), ['sources', 'assigned', 'unassigned', 'doubled', 'edges', 'check'])
  })

  test('--check names an edges.json the pane would refuse, also when only commit or isDirty is wrong', () => {
    run('--write')
    const file = readEdges()
    const { isDirty, ...withoutDirty } = file
    const cases = [
      [withoutDirty, /isDirty/],
      [{ ...file, isDirty: 'no' }, /isDirty/],
      [{ ...file, commit: 42 }, /commit/],
      [{ ...file, generator: undefined }, /generator/],
      [{ ...file, lang: 'fr' }, /lang/],
      [{ ...file, unassigned: 'x' }, /unassigned/],
      [{ ...file, edges: [{ ...file.edges[0], kinds: ['nonsense'] }, ...file.edges.slice(1)] }, /kinds/],
    ]
    for (const [bad, what] of cases) {
      writeFileSync(edgesPath(), `${JSON.stringify(bad, null, 2)}\n`)
      const out = run('--check').stdout
      assert.match(out, /edges\.json entspricht nicht Schema 1/, String(what))
      assert.match(out, what)
    }
    writeFileSync(edgesPath(), '{ not json')
    assert.match(run('--check').stdout, /entspricht nicht Schema 1: kein JSON/)
    run('--write')
    assert.doesNotMatch(run('--check').stdout, /edges\.json/)
  })

  test('staging an unchanged file changes nothing: the proof does not depend on the index of git', () => {
    const extra = join(repo, 'src/order/zz.ts')
    writeFileSync(extra, "import { StockShelf } from '../stock/shelf'\nexport const zz = (s: StockShelf) => s\n")
    run('--write')
    const untracked = readFileSync(edgesPath())
    git('add', 'src/order/zz.ts')
    run('--write')
    const staged = readFileSync(edgesPath())
    git('rm', '-q', '--cached', 'src/order/zz.ts')
    rmSync(extra)
    run('--write')
    assert.ok(untracked.equals(staged))
    assert.equal(JSON.parse(staged.toString('utf8')).edges[0].proof, 'src/order/place.ts:1')
  })

  test('a changed file named only ".ts" at the root makes isDirty true', () => {
    const commit = message => git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', message)
    writeFileSync(join(repo, '.ts'), 'export const root = 1\n')
    git('add', '.ts')
    commit('root file')
    run('--write')
    const clean = readEdges().isDirty
    writeFileSync(join(repo, '.ts'), 'export const root = 2\n')
    assert.match(git('status', '--porcelain'), /^ M \.ts/)
    run('--write')
    const dirty = readEdges().isDirty
    git('rm', '-q', '-f', '.ts')
    commit('root file gone')
    run('--write')
    assert.equal(clean, false)
    assert.equal(dirty, true)
  })

  test('the output is whole on a pipe, also when it is larger than a pipe buffer', () => {
    const many = Array.from({ length: 400 }, (_, i) => `| Füller ${i} | ${'x'.repeat(300)} | [f${i}.md](./f${i}.md) |`).join('\n')
    writeFileSync(index(), INDEX.replace('\n## Zuordnung', `${many}\n\n## Zuordnung`))
    const ran = run('--fragment')
    writeFileSync(index(), INDEX)
    assert.equal(ran.status, 0, ran.stderr)
    assert.ok(ran.stdout.length > 120000)
    assert.ok(ran.stdout.trimEnd().endsWith('</script>'))
  })
})

describe('writeOutputs: all new or all as before', () => {
  let dir = ''
  before(() => { dir = mkdtempSync(join(tmpdir(), 'edges-write-')) })
  after(() => rmSync(dir, { recursive: true, force: true }))
  // das echte fs, nur das n-te Umbenennen scheitert
  const real = { closeSync, existsSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync }
  const failingAt = (...ns) => {
    let calls = 0
    return {
      ...real,
      renameSync: (from, to) => {
        calls++
        if (ns.includes(calls)) throw new Error('EBUSY: locked')
        renameSync(from, to)
      },
    }
  }
  // das n-te Füllen einer angelegten Datei bricht nach der Hälfte ab
  const fullAt = n => {
    let calls = 0
    return {
      ...real,
      writeFileSync: (fd, data) => {
        calls++
        if (calls !== n) return writeFileSync(fd, data)
        writeFileSync(fd, String(data).slice(0, 2))
        throw new Error('ENOSPC: no space left')
      },
    }
  }
  const names = () => readdirSync(dir).sort()

  test('both targets are replaced when nothing fails, and nothing else stays behind', () => {
    const a = join(dir, 'a.json'), b = join(dir, 'b.html')
    writeFileSync(a, 'old a')
    writeOutputs([[a, 'new a'], [b, 'new b']])
    assert.equal(readFileSync(a, 'utf8'), 'new a')
    assert.equal(readFileSync(b, 'utf8'), 'new b')
    assert.deepEqual(names(), ['a.json', 'b.html'])
  })

  test('the second rename fails: the first target is the old one again', () => {
    const a = join(dir, 'a.json'), b = join(dir, 'b.html')
    writeFileSync(a, 'old a')
    writeFileSync(b, 'old b')
    assert.throws(() => writeOutputs([[a, 'newer a'], [b, 'newer b']], failingAt(2)), /EBUSY/)
    assert.equal(readFileSync(a, 'utf8'), 'old a')
    assert.equal(readFileSync(b, 'utf8'), 'old b')
    assert.deepEqual(names(), ['a.json', 'b.html'])
  })

  test('the second rename fails and the first target did not exist before: it is gone again', () => {
    const a = join(dir, 'fresh.json'), b = join(dir, 'b.html')
    assert.throws(() => writeOutputs([[a, 'new'], [b, 'newer b']], failingAt(2)), /EBUSY/)
    assert.equal(existsSync(a), false)
    assert.equal(readFileSync(b, 'utf8'), 'old b')
    assert.deepEqual(names(), ['a.json', 'b.html'])
  })

  test('a file that could only be half written is removed again, staging file or copy', () => {
    const a = join(dir, 'a.json'), b = join(dir, 'b.html')
    // 1 and 2 fill the staging files, 3 and 4 the copies of the old targets
    for (const n of [1, 2, 3, 4]) {
      assert.throws(() => writeOutputs([[a, 'x'], [b, 'y']], fullAt(n)), /ENOSPC/, `write ${n}`)
      assert.equal(readFileSync(a, 'utf8'), 'old a', `write ${n}`)
      assert.equal(readFileSync(b, 'utf8'), 'old b', `write ${n}`)
      assert.deepEqual(names(), ['a.json', 'b.html'], `write ${n}`)
    }
  })

  test('the first rename fails: nothing was replaced', () => {
    const a = join(dir, 'a.json'), b = join(dir, 'b.html')
    assert.throws(() => writeOutputs([[a, 'x'], [b, 'y']], failingAt(1)), /EBUSY/)
    assert.equal(readFileSync(a, 'utf8'), 'old a')
    assert.equal(readFileSync(b, 'utf8'), 'old b')
    assert.deepEqual(names(), ['a.json', 'b.html'])
  })
})

describe('writeOutputs, when putting back fails too', () => {
  test('the error names the target and the copy of the old state stays beside it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'edges-lost-'))
    const a = join(dir, 'a.json'), b = join(dir, 'b.html')
    writeFileSync(a, 'old a')
    writeFileSync(b, 'old b')
    let calls = 0
    const fs = {
      closeSync, existsSync, lstatSync, openSync, readFileSync, unlinkSync, writeFileSync,
      // 1: a is replaced. 2: b fails. 3: putting a back fails.
      renameSync: (from, to) => {
        calls++
        if (calls >= 2) throw new Error('EBUSY: locked')
        renameSync(from, to)
      },
    }
    let message = ''
    try { writeOutputs([[a, 'new a'], [b, 'new b']], fs) } catch (error) { message = error.message }
    const left = readdirSync(dir).sort()
    const copy = left.find(name => name.endsWith('.bak'))
    const kept = copy === undefined ? '' : readFileSync(join(dir, copy), 'utf8')
    rmSync(dir, { recursive: true })
    assert.match(message, /EBUSY/)
    assert.ok(message.includes(`nicht zurückgesetzt: ${a}`), message)
    assert.equal(left.length, 3, left.join(' '))
    assert.match(copy ?? '', /^a\.json\.[0-9a-f]{12}\.bak$/)
    assert.equal(kept, 'old a')
  })
})

describe('writeOutputs, when a helper file cannot be deleted', () => {
  const real = { closeSync, existsSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync }
  const setUp = () => {
    const dir = mkdtempSync(join(tmpdir(), 'edges-left-'))
    const a = join(dir, 'a.json'), b = join(dir, 'b.html')
    writeFileSync(a, 'old a')
    writeFileSync(b, 'old b')
    return { dir, a, b }
  }
  const busy = () => Object.assign(new Error('EBUSY: locked'), { code: 'EBUSY' })

  test('a success names the copy that stayed, instead of keeping quiet about it', () => {
    const { dir, a, b } = setUp()
    let tries = 0
    const left = writeOutputs([[a, 'new a'], [b, 'new b']], {
      ...real,
      unlinkSync: path => {
        if (path.startsWith(a) && path.endsWith('.bak')) { tries++; throw busy() }
        unlinkSync(path)
      },
    })
    const names = readdirSync(dir).sort()
    const text = readFileSync(a, 'utf8')
    rmSync(dir, { recursive: true })
    assert.equal(text, 'new a')
    assert.equal(left.length, 1)
    assert.match(left[0], /a\.json\.[0-9a-f]{12}\.bak$/)
    assert.equal(tries, 3, 'tried more than once')
    assert.equal(names.length, 3)
  })

  test('a lock that goes away is waited out: nothing stays, nothing is named', () => {
    const { dir, a, b } = setUp()
    let failed = false
    const left = writeOutputs([[a, 'new a'], [b, 'new b']], {
      ...real,
      unlinkSync: path => {
        if (!failed) { failed = true; throw busy() }
        unlinkSync(path)
      },
    })
    const names = readdirSync(dir).sort()
    rmSync(dir, { recursive: true })
    assert.deepEqual(left, [])
    assert.deepEqual(names, ['a.json', 'b.html'])
  })

  test('a failure names the staging file that stayed', () => {
    const { dir, a, b } = setUp()
    let message = ''
    try {
      writeOutputs([[a, 'new a'], [b, 'new b']], {
        ...real,
        renameSync: () => { throw busy() },
        unlinkSync: path => {
          if (path.endsWith('.tmp') && path.startsWith(b)) throw busy()
          unlinkSync(path)
        },
      })
    } catch (error) { message = error.message }
    const names = readdirSync(dir).sort()
    const texts = [readFileSync(a, 'utf8'), readFileSync(b, 'utf8')]
    rmSync(dir, { recursive: true })
    assert.deepEqual(texts, ['old a', 'old b'])
    assert.match(message, /nicht aufgeräumt: .*b\.html\.[0-9a-f]{12}\.tmp/)
    assert.equal(names.length, 3)
  })
})

describe('a target that is a symlink', () => {
  test('writeOutputs refuses it before anything is staged, also when it leads nowhere and a rename would fail later', t => {
    const dir = mkdtempSync(join(tmpdir(), 'edges-linked-'))
    const a = join(dir, 'a.json'), b = join(dir, 'b.html')
    writeFileSync(b, 'old b')
    try {
      symlinkSync(join(dir, 'nowhere.json'), a)
    } catch (error) {
      rmSync(dir, { recursive: true })
      t.skip(`no symlinks here (${error.code})`)
      return
    }
    const fs = { closeSync, existsSync, lstatSync, openSync, readFileSync, unlinkSync, writeFileSync, renameSync: () => { throw new Error('EBUSY') } }
    let message = ''
    try { writeOutputs([[a, 'new a'], [b, 'new b']], fs) } catch (error) { message = error.message }
    const names = readdirSync(dir).sort()
    const isStillLink = lstatSync(a).isSymbolicLink()
    const text = readFileSync(b, 'utf8')
    rmSync(dir, { recursive: true })
    assert.match(message, /Ziel ist ein Symlink/)
    assert.equal(isStillLink, true)
    assert.equal(text, 'old b')
    assert.deepEqual(names, ['a.json', 'b.html'])
  })

  test('edges.mjs ends with 2 and leaves the link and map.html as they were', t => {
    run('--html')
    const page = readFileSync(mapPath())
    const kept = readFileSync(edgesPath())
    rmSync(edgesPath())
    try {
      symlinkSync(join(repo, 'docs/blueprints/nowhere.json'), edgesPath())
    } catch (error) {
      writeFileSync(edgesPath(), kept)
      t.skip(`no symlinks here (${error.code})`)
      return
    }
    const ran = run('--html')
    const isStillLink = lstatSync(edgesPath()).isSymbolicLink()
    const pageAfter = readFileSync(mapPath())
    rmSync(edgesPath())
    run('--html')
    assert.equal(ran.status, 2)
    assert.match(ran.stderr, /Ziel ist ein Symlink/)
    assert.equal(isStillLink, true)
    assert.ok(page.equals(pageAfter))
  })
})

// Ein eigenes kleines Repo je Fall: Zuordnung "<slug> -> src/<slug>/**", dazu die genannten Dateien.
const scratchRepo = (t, slugs, files, dir = 'docs/blueprints') => {
  const root = mkdtempSync(join(tmpdir(), 'edges-real-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const index = `# Blueprint\n\n## Features\n\n| Feature | Kurzbeschreibung | Blueprint |\n|---|---|---|\n${slugs.map(s => `| ${s} | x | [${s}.md](./${s}.md) |`).join('\n')}\n\n## Zuordnung\n\n| Feature | Pfade | Rolle |\n|---|---|---|\n${slugs.map(s => `| [${s}](./${s}.md) | \`src/${s}/**\` | fach |`).join('\n')}\n`
  const all = { [`${dir}/INDEX.md`]: index, ...Object.fromEntries(slugs.map(s => [`${dir}/${s}.md`, `# ${s}\n`])), ...files }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text, 'utf8')
  }
  const inRepo = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  inRepo('init', '-q')
  inRepo('add', '-A')
  inRepo('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init')
  const ran = spawnSync(process.execPath, [SCRIPT, root, '--json'], { encoding: 'utf8' })
  return { root, ran, data: ran.status === 0 ? JSON.parse(ran.stdout) : null }
}
const pairs = data => data.edges.map(e => `${e.from}>${e.to}:${e.via.join(',')}`)

describe('what counts as a use (found on a real repo)', () => {
  const TYPES = {
    'src/docs/Document.cs': 'namespace A;\npublic class Document { }\npublic class Folder { }\npublic class UploadToken { }\npublic class Papierkorb { }\n',
    'src/chat/hub.ts': 'export class ChatHub {}\n',
  }

  test('a type name inside a string is no use: a translation table, a log line, a console message', t => {
    const { data } = scratchRepo(t, ['docs', 'audit', 'chat'], {
      ...TYPES,
      'src/audit/AuditLogEntry.cs': 'namespace A;\npublic class AuditLogEntry {\n  string Name(string t) => t switch {\n    "Document" => "Dokument",\n    "Folder" => "Ordner",\n    "Token" or "UploadToken" => "Upload-Link",\n    _ => t };\n  void Log() => _logger.LogInformation("Erstelle Document: {Path}", 1);\n  string V = @"C:\\Folder\\";\n  char Q = \'"\';\n  string R = """\n    Document and Folder\n    """;\n}\n',
      'src/audit/layout.js': "console.debug('ChatHub reconnected')\nconst t = `ChatHub is down`\n",
    })
    assert.deepEqual(pairs(data), [])
  })

  test('code inside a string still counts: {…} in $"…" and ${…} in a template', t => {
    const { data } = scratchRepo(t, ['docs', 'audit', 'chat'], {
      ...TYPES,
      'src/audit/Note.cs': 'namespace A;\npublic class Note {\n  string S => $"Folder: {nameof(Document)} here";\n}\n',
      'src/audit/layout.ts': 'export const t = () => `hub ${ChatHub.name} is up`\n',
    })
    assert.deepEqual(pairs(data), ['audit>chat:ChatHub', 'audit>docs:Document'])
  })

  test('a use after a string on the same line and behind "//" inside a string is still found', t => {
    const { data } = scratchRepo(t, ['docs', 'audit'], {
      ...TYPES,
      'src/audit/Link.cs': 'namespace A;\npublic class Link {\n  object O = Make("http://example.invalid/x", new Document());\n  object P = Make("it\'s", new Folder());\n}\n',
    })
    assert.deepEqual(pairs(data), ['audit>docs:Document,Folder'])
  })

  test('running text behind "@:" in a view is no use, an expression in it is', t => {
    const { data } = scratchRepo(t, ['docs', 'audit'], {
      ...TYPES,
      'src/audit/Error.cshtml': '@if (true) {\n  @:Document nicht gefunden\n}\n',
    })
    assert.deepEqual(pairs(data), [])
    const second = scratchRepo(t, ['docs', 'audit'], {
      ...TYPES,
      'src/audit/Error.cshtml': '@if (true) {\n  @:Document nicht gefunden: @Folder.Name\n}\n',
    })
    assert.deepEqual(pairs(second.data), ['audit>docs:Folder'])
  })

  test('a name that goes on with an umlaut is another word', t => {
    const { data } = scratchRepo(t, ['docs', 'audit'], {
      ...TYPES,
      'src/audit/View.cshtml': '<a title="@Papierkorbübersicht">x</a>\n',
    })
    assert.deepEqual(pairs(data), [])
  })

  test('the proof still names the line of the use, not of the string before it', t => {
    const { data } = scratchRepo(t, ['docs', 'audit'], {
      ...TYPES,
      'src/audit/Two.cs': 'namespace A;\npublic class Two {\n  string A = "Document";\n  string B = @"Document\n  Document";\n  Document D;\n}\n',
    })
    assert.equal(data.edges[0].proof, 'src/audit/Two.cs:6')
  })
})

// What is left of a text as code: the words in it. Same length and same lines as the source, always.
const wordsOf = (text, path) => {
  const out = codeOnly(text, text, path)
  assert.equal(out.length, text.length, 'same length')
  assert.equal(out.replace(/[^\n]/g, ''), text.replace(/[^\n]/g, ''), 'same lines')
  return out.match(/[A-Za-z_]\w*/g) ?? []
}

describe('codeOnly: what stays of a source text as code', () => {
  test('Python: plain, prefixed and triple-quoted strings go, the expression in an f-string stays', () => {
    assert.deepEqual(wordsOf('note = "Document"\nother = \'Document\'\n', 'a.py'), ['note', 'other'])
    assert.deepEqual(wordsOf('a = rb"Document"\nb = """Document\nFolder"""\nc = 1  # Document\n', 'a.py'), ['a', 'b', 'c'])
    assert.deepEqual(wordsOf('a = f"x {Document.name} y {{Folder}} {n:#x}"\nb = Token\n', 'a.py'), ['a', 'Document', 'name', 'n', 'b', 'Token'])
  })

  test('escaped interpolation markers are text: {{…}} in C# and Python, \\${…} in JavaScript and Kotlin', () => {
    assert.deepEqual(wordsOf('var a = $"{{Document}}";', 'a.cs'), ['var', 'a'])
    assert.deepEqual(wordsOf('const a = `\\${Document}`', 'a.ts'), ['const', 'a'])
    assert.deepEqual(wordsOf('val a = "\\${Document} $Folder ${Token.x}"', 'a.kt'), ['val', 'a', 'Folder', 'Token', 'x'])
    assert.deepEqual(wordsOf('var a = $$"""{Document} {{Folder}}""";', 'a.cs'), ['var', 'a', 'Folder'])
  })

  test('strings and comments inside an interpolation are still strings and comments', () => {
    assert.deepEqual(wordsOf('const a = `${"Document"} ${1 /* Folder */} ${Token}`', 'a.ts'), ['const', 'a', 'Token'])
    assert.deepEqual(wordsOf('var a = $"{Get("Document")} x";', 'a.cs'), ['var', 'a', 'Get'])
    assert.deepEqual(wordsOf('const a = `a ${b ? `Document ${Folder}` : c} d`', 'a.ts'), ['const', 'a', 'b', 'Folder', 'c'])
  })

  test('nested braces do not end the interpolation early', () => {
    assert.deepEqual(wordsOf('var a = $"{Document.Name + new { Value = 1 }} Folder";', 'a.cs'), ['var', 'a', 'Document', 'Name', 'new', 'Value'])
    assert.deepEqual(wordsOf('const a = `${[1].map(x => { return Document })} Folder`', 'a.ts'), ['const', 'a', 'map', 'x', 'return', 'Document'])
  })

  test('a JavaScript string that goes on behind a backslash at the end of the line is one string', () => {
    assert.deepEqual(wordsOf('const a = "one \\\nDocument"\nconst b = Folder\n', 'a.js'), ['const', 'a', 'const', 'b', 'Folder'])
  })

  test('a quote inside a regular expression does not shift what counts as a string', () => {
    assert.deepEqual(wordsOf('const re = /"/; const x = "Document";', 'a.js'), ['const', 're', 'const', 'x'])
    assert.deepEqual(wordsOf('if (/[/"]/.test(s)) y = "Document"', 'a.js'), ['if', 'test', 's', 'y'])
    assert.deepEqual(wordsOf('const half = total / 2; const x = "Document" / Folder', 'a.js'), ['const', 'half', 'total', 'const', 'x', 'Folder'])
  })

  test('a string that does not end in its line hides the rest of the line, not the next one', () => {
    assert.deepEqual(wordsOf('const a = "Document\nconst b = Folder\n', 'a.js'), ['const', 'a', 'const', 'b', 'Folder'])
    assert.deepEqual(wordsOf('<p>Don\'t Document</p>\n<Folder />\n', 'a.tsx'), ['p', 'Don', 'Folder'])
  })

  test('C#: raw strings with longer delimiters, verbatim strings, characters', () => {
    assert.deepEqual(wordsOf('var s = """"some """ Document """";\nvar t = Folder;', 'a.cs'), ['var', 's', 'var', 't', 'Folder'])
    assert.deepEqual(wordsOf('var s = @"C:\\Document\\"; var t = @"a ""Folder"" b"; var u = Token;', 'a.cs'), ['var', 's', 'var', 't', 'var', 'u', 'Token'])
    assert.deepEqual(wordsOf("var c = '\"'; var d = \"Document\"; var e = '\\''; var f = Folder;", 'a.cs'), ['var', 'c', 'var', 'd', 'var', 'e', 'var', 'f', 'Folder'])
    assert.deepEqual(wordsOf('var s = "http://x/Document"; var t = Folder; // Token', 'a.cs'), ['var', 's', 'var', 't', 'Folder'])
  })

  test('Go and Java: raw strings, text blocks, runes', () => {
    assert.deepEqual(wordsOf('a := `Document\n"Folder`\nb := Token\n', 'a.go'), ['a', 'b', 'Token'])
    assert.deepEqual(wordsOf('String a = """\n  Document "x"\n  """;\nchar c = \'"\';\nFolder f;', 'A.java'), ['String', 'a', 'char', 'c', 'Folder', 'f'])
  })

  test('a name is read whole: "$" and umlauts belong to it', () => {
    assert.deepEqual(wordsOf('const n = $return / 2; const s = "http://example/Document";', 'a.js'), ['const', 'n', 'return', 'const', 's'])
    const kotlin = codeOnly('val a = "$Papierkorbübersicht"', '', 'a.kt')
    assert.match(kotlin, /Papierkorbübersicht/)
    assert.deepEqual(wordsOf('var größe = Document;', 'a.cs').slice(-1), ['Document'])
  })

  test('the format of an interpolation is text, an expression inside it is code', () => {
    assert.deepEqual(wordsOf('var a = $"{count:Document} {(ok ? Folder.A : Token.B):N2} {global::Sys.X}";', 'a.cs'), ['var', 'a', 'count', 'ok', 'Folder', 'A', 'Token', 'B', 'global', 'Sys', 'X'])
    assert.deepEqual(wordsOf('a = f"{count:Document} {x:{width}.{Folder}} {items[1:Token]}"\n', 'a.py'), ['a', 'count', 'x', 'width', 'Folder', 'items', 'Token'])
  })

  test('Python: \\N{…} is a character, a raw f-string still opens at "{", a comment in a multi-line expression is one', () => {
    assert.deepEqual(wordsOf('a = f"\\N{SNOWMAN} {Document}"\n', 'a.py'), ['a', 'Document'])
    assert.deepEqual(wordsOf('a = rf"\\{Document} \\d"\nb = Folder\n', 'a.py'), ['a', 'Document', 'b', 'Folder'])
    assert.deepEqual(wordsOf('a = f"""{1 # Document\n}"""\nb = Folder\n', 'a.py'), ['a', 'b', 'Folder'])
    assert.deepEqual(wordsOf('a = f"{n:#x} {Document}"\n', 'a.py'), ['a', 'n', 'Document'])
  })

  test('a long run of escaped braces is read once, not once per pair', () => {
    const text = `a = f"${'{'.repeat(200000)}${'}'.repeat(200000)}"\nb = Document\n`
    const started = Date.now()
    assert.deepEqual(wordsOf(text, 'a.py'), ['a', 'b', 'Document'])
    assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`)
    assert.deepEqual(wordsOf('var a = $"{{{Document}}}";', 'a.cs'), ['var', 'a', 'Document'])
  })

  test('Razor: an expression keeps its balanced brackets, and "@:" inside a string is no text line', () => {
    assert.deepEqual(wordsOf('@:Result @(Format(1) + Document.Count) rest @Folder.Items[Token.Id].Name(x) tail\n', 'a.cshtml'), ['Format', 'Document', 'Count', 'Folder', 'Items', 'Token', 'Id', 'Name', 'x'])
    assert.deepEqual(wordsOf('@{ var s = "@:"; var d = new Document(); }\n', 'a.cshtml').slice(-1), ['Document'])
  })

  test('long input is read in time that grows with its length: regular expressions, Razor brackets', () => {
    const timed = (text, path) => {
      const started = Date.now()
      codeOnly(text, text, path)
      return Date.now() - started
    }
    const regexes = `${'a=/x/;'.repeat(300000)}\nconst b = Document\n`
    assert.ok(timed(regexes, 'a.js') < 3000, 'regular expressions on one line')
    assert.deepEqual(wordsOf(`${'a=/x/;'.repeat(50)}\nconst b = Document\n`, 'a.js').slice(-3), ['const', 'b', 'Document'])
    const razor = `@:${'@('.repeat(100000)} @Document.Name\n`
    assert.ok(timed(razor, 'a.cshtml') < 3000, 'unmatched brackets behind @:')
    assert.deepEqual(wordsOf(`@:${'@('.repeat(50)} @Document.Name\n`, 'a.cshtml'), ['Document', 'Name'])
  })

  test('templates nested 1500 deep end without a crash; what lies behind them is code again', () => {
    const deep = `const a = ${'`${'.repeat(1500)}Document${'}`'.repeat(1500)}\nconst b = Folder\n`
    const words = wordsOf(deep, 'a.js')
    assert.deepEqual(words.slice(-3), ['const', 'b', 'Folder'])
    assert.deepEqual(wordsOf(`const a = ${'`${'.repeat(5)}Document${'}`'.repeat(5)}\n`, 'a.js'), ['const', 'a', 'Document'])
  })

  test('Python: an unfinished \\N{ does not swallow the lines after it', () => {
    assert.deepEqual(wordsOf('s = "\\N{unfinished\nDocument()\n', 'a.py'), ['s', 'Document'])
  })

  test('a long run of "$" without a string behind it is read once', () => {
    const text = `var a = ${'$'.repeat(400000)};\nvar b = Document;\n`
    const started = Date.now()
    assert.deepEqual(wordsOf(text, 'a.cs'), ['var', 'a', 'var', 'b', 'Document'])
    assert.ok(Date.now() - started < 3000, `took ${Date.now() - started} ms`)
  })

  test('Python: a raw string goes on behind a backslash at the end of the line', () => {
    assert.deepEqual(wordsOf('s = r"hello \\\nDocument"\nt = rf"x \\\nFolder {Token}"\nu = Other\n', 'a.py'), ['s', 't', 'Token', 'u', 'Other'])
  })

  test('Python: \\N{…} inside a format is a character, in a raw f-string it is an expression', () => {
    assert.deepEqual(wordsOf('a = f"{value:\\N{SNOWMAN}} {Document}"\n', 'a.py'), ['a', 'value', 'Document'])
    assert.deepEqual(wordsOf('a = rf"{value:\\N{width}}"\n', 'a.py'), ['a', 'value', 'width'])
  })

  test('Kotlin: block comments nest, also inside an interpolation', () => {
    assert.deepEqual(wordsOf('val s = "${1 /* outer /* inner */ } */ + Document.value}"\nval t = Folder\n', 'a.kt'), ['val', 's', 'Document', 'value', 'val', 't', 'Folder'])
    assert.deepEqual(wordsOf('int a = 1; /* outer /* inner */ Document d; /* x */ Folder f;', 'A.java'), ['int', 'a', 'Document', 'd', 'Folder', 'f'])
  })

  test('Go: a rune outside the basic plane is one character', () => {
    assert.deepEqual(wordsOf('var r = \'😀\'+\'"\'; var d = Document{}\n', 'a.go'), ['var', 'r', 'var', 'd', 'Document'])
  })

  test('Razor: behind "@:" only expressions stay, and "@@" is a literal "@"', () => {
    assert.deepEqual(wordsOf('@:literal @@Document and @Folder.Name\n<b TItem="Token"></b>\n', 'a.cshtml'), ['Folder', 'Name', 'b', 'TItem', 'Token', 'b'])
  })
})

describe('shipped libraries and the name of the folder (found on a real repo)', () => {
  test('a "Docs" that is a symlink out of the repo is not read: the script ends with 2', t => {
    const { root } = scratchRepo(t, ['docs'], { 'src/docs/a.ts': 'export class Alpha {}\n' }, 'kept/blueprints')
    const outside = mkdtempSync(join(tmpdir(), 'edges-away-'))
    t.after(() => rmSync(outside, { recursive: true, force: true }))
    // "Blueprints": found only by listing the folder behind the link, which the script must not do
    mkdirSync(join(outside, 'Blueprints'))
    writeFileSync(join(outside, 'Blueprints/INDEX.md'), readFileSync(join(root, 'kept/blueprints/INDEX.md')))
    try {
      symlinkSync(outside, join(root, 'Docs'), process.platform === 'win32' ? 'junction' : 'dir')
    } catch (error) {
      t.skip(`no symlinks here (${error.code})`)
      return
    }
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--json'], { encoding: 'utf8' })
    assert.equal(ran.status, 2, ran.stdout)
    // where case matters the folder behind the link is not even found; elsewhere it is found and refused
    assert.match(ran.stderr, /nicht im Repo|INDEX nicht gefunden/)
    assert.equal(ran.stdout, '')
    // named explicitly, it is the caller's choice and is read as before
    const named = spawnSync(process.execPath, [SCRIPT, root, '--index', 'Docs/Blueprints/INDEX.md', '--json'], { encoding: 'utf8' })
    assert.equal(named.status, 0, named.stderr)
  })

  test('an index named "index.md" is found without --index', t => {
    const { root } = scratchRepo(t, ['docs'], { 'src/docs/a.ts': 'export class Alpha {}\n' })
    renameSync(join(root, 'docs/blueprints/INDEX.md'), join(root, 'docs/blueprints/_i.md'))
    renameSync(join(root, 'docs/blueprints/_i.md'), join(root, 'docs/blueprints/index.md'))
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--json'], { encoding: 'utf8' })
    assert.equal(ran.status, 0, ran.stderr)
    assert.deepEqual(JSON.parse(ran.stdout).unassigned, [])
  })

  test('wwwroot/lib and minified files are no sources: not unassigned, no edges from them', t => {
    const { data } = scratchRepo(t, ['docs'], {
      'src/docs/a.ts': 'export class Alpha {}\n',
      'wwwroot/lib/signalr/signalr.js': 'var x = 1\n',
      'wwwroot/lib/pdfjs/web/viewer.mjs': 'var y = 1\n',
      'wwwroot/js/site.min.js': 'var z=1\n',
      'wwwroot/js/site.js': 'var z = 1\n',
    })
    assert.deepEqual(data.unassigned, ['wwwroot/js/site.js'])
  })

  test('a folder named "Docs/blueprints" is found without --index, and its files are written there', t => {
    const { root, ran } = scratchRepo(t, ['docs'], { 'src/docs/a.ts': 'export class Alpha {}\n' }, 'Docs/blueprints')
    assert.equal(ran.status, 0, ran.stderr)
    const wrote = spawnSync(process.execPath, [SCRIPT, root, '--html'], { encoding: 'utf8' })
    assert.equal(wrote.status, 0, wrote.stderr)
    assert.deepEqual(readdirSync(root).filter(n => /^docs$/i.test(n)), ['Docs'])
    assert.ok(readdirSync(join(root, 'Docs/blueprints')).includes('edges.json'))
    const checked = spawnSync(process.execPath, [SCRIPT, root, '--check'], { encoding: 'utf8' })
    assert.equal(checked.status, 0, checked.stdout + checked.stderr)
  })
})

describe('the blueprint folder, wherever it lies and however it is named', () => {
  test('an INDEX in the repo root, called from elsewhere: the outputs land beside it, nothing in the caller\'s folder', t => {
    const { root } = scratchRepo(t, ['docs'], { 'src/docs/a.ts': 'export class Alpha {}\n' }, '.')
    const caller = mkdtempSync(join(tmpdir(), 'edges-caller-'))
    t.after(() => rmSync(caller, { recursive: true, force: true }))
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--index', 'INDEX.md', '--html'], { encoding: 'utf8', cwd: caller })
    assert.equal(ran.status, 0, ran.stderr)
    assert.deepEqual(readdirSync(caller), [])
    assert.ok(existsSync(join(root, 'edges.json')) && existsSync(join(root, 'map.html')))
  })

  test('--check: a name that stands only in the blueprint itself is reported', t => {
    const { root } = scratchRepo(t, ['docs'], {
      'src/docs/a.ts': 'export class Alpha {}\n',
      'docs/blueprints/docs.md': '# docs\n\nUses `RemovedService` and `Alpha`.\n',
    })
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--check'], { encoding: 'utf8' })
    assert.match(ran.stdout, /Bezeichner nicht im Code: RemovedService/)
    assert.doesNotMatch(ran.stdout, /Bezeichner nicht im Code: Alpha/)
  })

  test('--check: a folder that only begins like the blueprint folder is ordinary text of the repo', t => {
    const { root } = scratchRepo(t, ['docs'], {
      'src/docs/a.ts': 'export class Alpha {}\n',
      'docs/blueprints/docs.md': '# docs\n\nUses `KeptService`.\n',
      'docs/blueprints-notes/plan.md': 'KeptService stays for now.\n',
    })
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--check'], { encoding: 'utf8' })
    assert.doesNotMatch(ran.stdout, /Bezeichner nicht im Code: KeptService/)
  })

  test('--check: the name of a file in the blueprint folder is no evidence, a plain text file elsewhere is', t => {
    const { root } = scratchRepo(t, ['docs'], {
      'src/docs/a.ts': 'export class Alpha {}\n',
      'docs/blueprints/docs.md': '# docs\n\nUses `RemovedService` and `KeptService`.\n',
      'docs/blueprints/RemovedService.md': 'left over\n',
      'notes/evidence.txt': 'KeptService is described here.\n',
    })
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--check'], { encoding: 'utf8' })
    assert.match(ran.stdout, /Bezeichner nicht im Code: RemovedService/)
    assert.doesNotMatch(ran.stdout, /Bezeichner nicht im Code: KeptService/)
  })

  test('Windows: a blueprint file git still lists under an old spelling of the folder is no evidence', t => {
    if (process.platform !== 'win32') { t.skip('needs a file system that does not tell case apart'); return }
    const { root } = scratchRepo(t, ['docs'], {
      'src/docs/a.ts': 'export class Alpha {}\n',
      'docs/blueprints/docs.md': '# docs\n\nUses `RemovedService`.\n',
    })
    writeFileSync(join(root, 'docs/blueprints/archive.md'), 'RemovedService was here.\n')
    // the index names the file "DOCS/blueprints/archive.md", the disk has it under "docs"
    execFileSync('git', ['-c', 'core.ignorecase=false', 'add', 'DOCS/blueprints/archive.md'], { cwd: root })
    const listed = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
    if (!listed.includes('DOCS/blueprints/archive.md')) { t.skip('git did not keep the other spelling'); return }
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--check'], { encoding: 'utf8' })
    assert.match(ran.stdout, /Bezeichner nicht im Code: RemovedService/)
  })

  test('--check: an index outside the repo makes no file of the repo a blueprint file', t => {
    const { root } = scratchRepo(t, ['docs'], {
      'src/docs/a.ts': 'export class Alpha {}\n',
      'docs/blueprints/notes.md': 'KeptService is explained here.\n',
    })
    const outside = mkdtempSync(join(tmpdir(), 'edges-ext-'))
    t.after(() => rmSync(outside, { recursive: true, force: true }))
    mkdirSync(join(outside, 'docs/blueprints'), { recursive: true })
    writeFileSync(join(outside, 'docs/blueprints/INDEX.md'), readFileSync(join(root, 'docs/blueprints/INDEX.md')))
    writeFileSync(join(outside, 'docs/blueprints/docs.md'), '# docs\n\nUses `KeptService`.\n')
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--index', join(outside, 'docs/blueprints/INDEX.md'), '--check'], { encoding: 'utf8' })
    assert.doesNotMatch(ran.stdout, /Bezeichner nicht im Code: KeptService/)
  })

  test('Windows: --index in another case names the same folder; its files are still no evidence', t => {
    if (process.platform !== 'win32') { t.skip('needs a file system that does not tell case apart'); return }
    const { root } = scratchRepo(t, ['docs'], {
      'src/docs/a.ts': 'export class Alpha {}\n',
      'docs/blueprints/docs.md': '# docs\n\nUses `RemovedService`.\n',
    })
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--index', 'DOCS/BLUEPRINTS/INDEX.md', '--check'], { encoding: 'utf8' })
    assert.match(ran.stdout, /Bezeichner nicht im Code: RemovedService/)
  })

  test('Windows: an index named with the long-path prefix does not get past the symlink check', t => {
    if (process.platform !== 'win32') { t.skip('the \\\\?\\ prefix is a Windows matter'); return }
    const { root } = scratchRepo(t, ['docs'], { 'src/docs/a.ts': 'export class Alpha {}\n' })
    const web = join(root, 'web')
    mkdirSync(web)
    writeFileSync(join(web, 'INDEX.md'), readFileSync(join(root, 'docs/blueprints/INDEX.md')))
    writeFileSync(join(web, 'map.html'), 'the application')
    try {
      symlinkSync(web, join(root, 'docs/linked'), 'junction')
    } catch (error) {
      t.skip(`no junctions here (${error.code})`)
      return
    }
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--index', `\\\\?\\${root}\\docs\\linked\\INDEX.md`, '--html'], { encoding: 'utf8' })
    const page = readFileSync(join(web, 'map.html'), 'utf8')
    const wrote = existsSync(join(web, 'edges.json'))
    rmSync(join(root, 'docs/linked'), { recursive: true })
    assert.equal(ran.status, 2, ran.stdout)
    // refused for the link on the way, not for the spelling of the path
    assert.match(ran.stderr, /liegt hinter einem Symlink/)
    assert.equal(page, 'the application')
    assert.equal(wrote, false)
  })

  test('Windows: an index named with the long-path prefix in an ordinary folder is written', t => {
    if (process.platform !== 'win32') { t.skip('the \\\\?\\ prefix is a Windows matter'); return }
    const { root } = scratchRepo(t, ['docs'], { 'src/docs/a.ts': 'export class Alpha {}\n' })
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--index', `\\\\?\\${root}\\docs\\blueprints\\INDEX.md`, '--html'], { encoding: 'utf8' })
    assert.equal(ran.status, 0, ran.stderr)
    assert.ok(existsSync(join(root, 'docs/blueprints/edges.json')) && existsSync(join(root, 'docs/blueprints/map.html')))
  })

  test('--check: an index in a folder above the repo makes no file of the repo a blueprint file', t => {
    const above = mkdtempSync(join(tmpdir(), 'edges-above-'))
    t.after(() => rmSync(above, { recursive: true, force: true }))
    const root = join(above, 'repo')
    const put = (path, text) => { mkdirSync(dirname(join(above, path)), { recursive: true }); writeFileSync(join(above, path), text, 'utf8') }
    put('INDEX.md', '# Blueprint\n\n## Features\n\n| Feature | Kurzbeschreibung | Blueprint |\n|---|---|---|\n| docs | x | [docs.md](./docs.md) |\n\n## Zuordnung\n\n| Feature | Pfade | Rolle |\n|---|---|---|\n| [docs](./docs.md) | `src/docs/**` | fach |\n')
    put('docs.md', '# docs\n\nUses `KeptService`.\n')
    put('repo/src/docs/a.ts', 'export class KeptService {}\n')
    const inRepo = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
    inRepo('init', '-q')
    inRepo('add', '-A')
    inRepo('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init')
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--index', join(above, 'INDEX.md'), '--check'], { encoding: 'utf8' })
    assert.equal(ran.status, 0, ran.stderr)
    assert.doesNotMatch(ran.stdout, /Bezeichner nicht im Code: KeptService/)
  })

  test('Windows: the drive letter in another case is the same drive, the outputs are written', t => {
    if (process.platform !== 'win32') { t.skip('drive letters are a Windows matter'); return }
    const { root } = scratchRepo(t, ['docs'], { 'src/docs/a.ts': 'export class Alpha {}\n' })
    const letter = root[0] === root[0].toLowerCase() ? root[0].toUpperCase() : root[0].toLowerCase()
    const index = `${letter}${root.slice(1)}\\docs\\blueprints\\INDEX.md`
    const ran = spawnSync(process.execPath, [SCRIPT, root, '--index', index, '--html'], { encoding: 'utf8' })
    assert.equal(ran.status, 0, ran.stderr)
    assert.ok(existsSync(join(root, 'docs/blueprints/edges.json')))
  })
})

// A made-up file system: which folders are links and where they lead. Paths as on Windows, case kept apart,
// as in a folder with case sensitivity switched on. This cannot be set up for real on a test machine.
describe('the way from the blueprint folder up to the repo', () => {
  const fake = links => {
    const real = path => {
      for (const [link, target] of Object.entries(links)) {
        if (path === link) return real(target)
        if (path.startsWith(`${link}\\`)) return real(target + path.slice(link.length))
      }
      return path
    }
    return {
      realpath: real,
      lstatSync: path => ({ isSymbolicLink: () => path in links }),
      dirname: path => (/^[A-Za-z]:\\$/.test(path) ? path : path.includes('\\', 3) ? path.slice(0, path.lastIndexOf('\\')) : path.slice(0, 3)),
    }
  }
  const ROOT = 'X:\\work\\repo'

  test('ordinary folders below the repo, and the repo itself', () => {
    assert.equal(wayToRepo('X:\\work\\repo\\docs\\blueprints', ROOT, fake({})), 'ok')
    assert.equal(wayToRepo(ROOT, ROOT, fake({})), 'ok')
  })

  test('a link on the way is refused, also when it leads into the repo', () => {
    const links = { 'X:\\work\\repo\\docs\\linked': 'X:\\work\\repo\\web' }
    assert.equal(wayToRepo('X:\\work\\repo\\docs\\linked', ROOT, fake(links)), 'linked')
    assert.equal(wayToRepo('X:\\work\\repo\\docs\\linked\\deep', ROOT, fake(links)), 'linked')
  })

  // the case the review named: a sibling "REPO" that is a junction into a subfolder of "repo"
  test('a sibling that differs only in case and is a junction into the repo is refused', () => {
    const links = { 'X:\\work\\REPO': 'X:\\work\\repo\\app' }
    assert.equal(wayToRepo('X:\\work\\REPO\\docs\\blueprints', ROOT, fake(links)), 'linked')
  })

  test('a sibling that is an ordinary folder is outside; one that cannot be read is missing', () => {
    assert.equal(wayToRepo('X:\\work\\REPO\\docs\\blueprints', ROOT, fake({})), 'outside')
    const broken = { ...fake({}), realpath: () => { throw new Error('gone') } }
    assert.equal(wayToRepo('X:\\work\\repo\\docs', ROOT, broken), 'missing')
  })

  test('another name for the repo itself ends the way: a link that leads exactly to it', () => {
    const links = { 'X:\\alias': ROOT }
    assert.equal(wayToRepo('X:\\alias\\docs\\blueprints', ROOT, fake(links)), 'ok')
  })

  test('a repo in the root of a drive', () => {
    assert.equal(wayToRepo('X:\\docs\\blueprints', 'X:\\', fake({})), 'ok')
    assert.equal(wayToRepo('Y:\\docs\\blueprints', 'X:\\', fake({})), 'outside')
  })
})

describe('inside the repo or not', () => {
  const win = (root, target) => isWithinBy('\\', root, target)
  const unix = (root, target) => isWithinBy('/', root, target)

  // Windows can hold "repo" and "REPO" side by side (case-sensitive folders): the other one is outside.
  test('a sibling that differs only in case is outside, on both kinds of path', () => {
    assert.equal(win('X:\\work\\repo', 'X:\\work\\REPO\\docs\\blueprints'), false)
    assert.equal(win('X:\\work\\repo', 'X:\\work\\REPO'), false)
    assert.equal(unix('/work/repo', '/work/REPO/docs/blueprints'), false)
  })

  test('a repo in the root of a drive or of the file system contains its files', () => {
    assert.equal(win('X:\\', 'X:\\docs\\blueprints\\INDEX.md'), true)
    assert.equal(win('X:\\', 'X:\\docs\\blueprints'), true)
    assert.equal(unix('/', '/docs/blueprints/INDEX.md'), true)
  })

  test('below, the folder itself, a name that only begins with two dots', () => {
    assert.equal(win('X:\\repo', 'X:\\repo\\docs\\INDEX.md'), true)
    assert.equal(win('X:\\repo', 'X:\\repo'), true)
    assert.equal(unix('/repo', '/repo/..docs/INDEX.md'), true)
  })

  test('above, beside with the same beginning, on another drive: outside', () => {
    assert.equal(win('X:\\repo', 'X:\\INDEX.md'), false)
    assert.equal(win('X:\\repo', 'X:\\repo-other\\docs\\INDEX.md'), false)
    assert.equal(win('X:\\repo', 'Y:\\repo\\docs\\INDEX.md'), false)
    assert.equal(unix('/repo', '/repo-other/docs/INDEX.md'), false)
    assert.equal(unix('/repo', '/'), false)
  })
})

describe('schema 1, as the script checks it', () => {
  const good = () => ({
    schema: 1, generator: 'edges.mjs 0.5.0', commit: null, isDirty: false, lang: 'de',
    features: [{ slug: 'a', name: 'A', summary: '', role: 'domain', globs: [], fileCount: 0 }],
    edges: [{ from: 'a', to: 'b', kinds: ['type', 'cross'], via: ['X'], proof: 'x.ts:1' }],
    unassigned: [], doubled: [],
  })
  test('what edges.mjs writes passes', () => {
    assert.equal(schemaError(good()), null)
    assert.equal(schemaError({ ...good(), commit: 'abc' }), null)
  })
  test('each deviation the pane refuses is named', () => {
    const edge = good().edges[0], feature = good().features[0]
    const bad = [
      null, [], { ...good(), schema: 2 }, { ...good(), features: 'x' }, { ...good(), edges: null },
      { ...good(), doubled: Array.from({ length: 201 }, () => 'x') },
      { ...good(), features: [{ ...feature, role: 'boss' }] },
      { ...good(), features: [{ ...feature, fileCount: 1.5 }] },
      { ...good(), features: [{ ...feature, slug: '' }] },
      { ...good(), features: [null] },
      { ...good(), edges: [{ ...edge, kinds: [] }] },
      { ...good(), edges: [{ ...edge, kinds: ['type', 'type'] }] },
      { ...good(), edges: [{ ...edge, via: ['a', 'b', 'c', 'd', 'e', 'f'] }] },
      { ...good(), edges: [{ ...edge, proof: null }] },
      { ...good(), edges: ['x'] },
    ]
    for (const [i, file] of bad.entries()) assert.equal(typeof schemaError(file), 'string', `case ${i}`)
  })
})

describe('the anchors of the page', () => {
  test('one anchor per feature: case stays, and two slugs never share one', () => {
    const anchors = anchorsOf(['API', 'api', 'a.b', 'a-b', 'a_b', 'f-a-b'])
    assert.equal(anchors.API, 'f-API')
    assert.equal(anchors.api, 'f-api')
    assert.equal(anchors['a.b'], 'f-a-b')
    assert.equal(anchors['a-b'], 'f-a-b-2')
    assert.equal(anchors['a_b'], 'f-a-b-3')
    assert.equal(new Set(Object.values(anchors)).size, 6)
    for (const anchor of Object.values(anchors)) assert.match(anchor, /^[A-Za-z0-9-]+$/)
  })

  test('the page carries the same function, and its script parses', () => {
    const html = renderPage({ schema: 1, generator: 't', commit: null, isDirty: false, lang: 'de', features: [], edges: [], unassigned: [], doubled: [] })
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)[1]
    assert.ok(script.startsWith('function anchorsOf('))
    assert.doesNotThrow(() => new Function(`return function(){${script}}`))
    assert.equal(html.includes('\r'), false)
  })

  // Found on a real repo: "Dokumentenverwaltu…". The name wraps onto a second line instead.
  test('a long feature name wraps onto two lines and is not cut after one', () => {
    const html = renderPage({ schema: 1, generator: 't', commit: null, isDirty: false, lang: 'de', features: [], edges: [], unassigned: [], doubled: [] })
    const rule = /\.cm-node b \{([^}]*)\}/.exec(html)?.[1] ?? ''
    assert.match(rule, /-webkit-line-clamp: 2/)
    assert.doesNotMatch(rule, /nowrap|ellipsis/)
    // room for two lines of the name and the line below it
    assert.ok(Number(/nodeH = (\d+)/.exec(html)?.[1]) >= 60)
  })

  test('each kind of edge has its own stroke', () => {
    const html = renderPage({ schema: 1, generator: 't', commit: null, isDirty: false, lang: 'de', features: [], edges: [], unassigned: [], doubled: [] })
    const dash = /DASH = (\{[^}]*\})/.exec(html)?.[1] ?? ''
    const strokes = [...dash.matchAll(/(\w+): '([^']*)'/g)].map(([, kind, stroke]) => [kind, stroke])
    assert.deepEqual(strokes.map(([kind]) => kind), ['build', 'type', 'runtime', 'http', 'cross'])
    assert.equal(new Set(strokes.map(([, stroke]) => stroke)).size, 5)
  })
})
