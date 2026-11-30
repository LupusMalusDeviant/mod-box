// Baut aus dem Inhalt von edges.json die eigenständige Karte map.html: eine Datei, kein Aufruf ins Netz.
// renderPage(file) ergibt das ganze Dokument, renderPage(file, { fragment: true }) dieselbe Seite ohne
// <!doctype>, <html>, <head> und <body> (so verlangt es ein Artefakt, das sein Gerüst selbst mitbringt).
// Gleiche Eingabe ergibt gleiche Bytes: kein Zeitstempel, keine Zufallswerte.

// Über diesen Grenzen wird kein Graph gezeichnet, nur Liste und Suche.
export const MAX_FEATURES = 300
export const MAX_EDGES = 2000

const STYLE = `
:root {
  --bg: #f5f6f8; --panel: #ffffff; --fg: #17202b; --muted: #4f5d6c; --rule: #c4cbd4; --node-border: #5a6675;
  --focus: #0b57d0; --dim: 0.28;
  --domain: #1f5fd0; --domain-bg: #e9f0fd; --contract: #6f3fc0; --contract-bg: #f1eafc; --cross: #8f5200; --cross-bg: #fbf0dc;
  --k-build: #1a7a47; --k-type: #56626f; --k-runtime: #ad2b74; --k-http: #b84a0e; --k-cross: #8f5200; --k-loose: #7b8794;
  color-scheme: light;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --bg: #11151a; --panel: #1a2027; --fg: #e8edf2; --muted: #a9b4c0; --rule: #3b4551; --node-border: #9aa6b4;
    --focus: #8ab4ff; --dim: 0.3;
    --domain: #7fb0ff; --domain-bg: #1b2a44; --contract: #c0a3f5; --contract-bg: #2a2140; --cross: #e3a653; --cross-bg: #3a2c14;
    --k-build: #5fcf93; --k-type: #a3aebb; --k-runtime: #f08cc3; --k-http: #ff9d66; --k-cross: #e3a653; --k-loose: #8996a4;
    color-scheme: dark;
  }
}
:root[data-theme="dark"] {
  --bg: #11151a; --panel: #1a2027; --fg: #e8edf2; --muted: #a9b4c0; --rule: #3b4551; --node-border: #9aa6b4;
  --focus: #8ab4ff; --dim: 0.3;
  --domain: #7fb0ff; --domain-bg: #1b2a44; --contract: #c0a3f5; --contract-bg: #2a2140; --cross: #e3a653; --cross-bg: #3a2c14;
  --k-build: #5fcf93; --k-type: #a3aebb; --k-runtime: #f08cc3; --k-http: #ff9d66; --k-cross: #e3a653; --k-loose: #8996a4;
  color-scheme: dark;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 14px/1.45 system-ui, "Segoe UI", Roboto, sans-serif; }
.cm { max-width: 1280px; margin: 0 auto; padding-block: 14px 28px; padding-left: max(16px, env(safe-area-inset-left, 0px)); padding-right: max(16px, env(safe-area-inset-right, 0px)); }
.cm h1 { font-size: 18px; margin: 0; text-wrap: balance; }
.cm h2 { font-size: 15px; margin: 0 0 4px; }
.cm h3 { font-size: 13px; margin: 12px 0 4px; color: var(--muted); font-weight: 600; }
.cm-head { display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: baseline; margin-bottom: 10px; }
.cm-head span { color: var(--muted); font-size: 13px; }
.cm-bar { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; margin-bottom: 10px; }
.cm-bar input[type="search"] { flex: 1 1 200px; min-width: 0; max-width: 340px; padding: 6px 10px; border: 1px solid var(--node-border); border-radius: 6px; background: var(--panel); color: var(--fg); font: inherit; }
.cm-kinds { display: flex; flex-wrap: wrap; gap: 4px 12px; }
.cm-kinds label { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; cursor: pointer; }
.cm-kinds svg { width: 30px; height: 10px; flex: none; }
.cm-zoom { display: inline-flex; gap: 4px; }
.cm button { font: inherit; color: var(--fg); }
.cm-zoom button { min-width: 32px; padding: 4px 8px; border: 1px solid var(--node-border); border-radius: 6px; background: var(--panel); cursor: pointer; }
.cm :focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
.cm-view { background: var(--panel); border: 1px solid var(--rule); border-radius: 8px; overflow: auto; max-height: 78vh; }
.cm-stage { position: relative; transform-origin: 0 0; }
.cm-stage > svg { position: absolute; left: 0; top: 0; pointer-events: none; }
.cm-band { position: absolute; border: 1.5px dashed var(--rule); border-radius: 10px; }
.cm-band span { position: absolute; left: 10px; top: 5px; font-size: 12px; font-weight: 600; }
.cm-band.domain { background: color-mix(in srgb, var(--domain-bg) 45%, transparent); border-color: var(--domain); }
.cm-band.contract { background: color-mix(in srgb, var(--contract-bg) 45%, transparent); border-color: var(--contract); }
.cm-band.cross { background: color-mix(in srgb, var(--cross-bg) 45%, transparent); border-color: var(--cross); }
.cm-band.domain span { color: var(--domain); } .cm-band.contract span { color: var(--contract); } .cm-band.cross span { color: var(--cross); }
.cm-node { position: absolute; text-align: left; border-radius: 22px; padding: 4px 10px 4px 28px; border: 1.5px solid var(--node-border); background: var(--panel); cursor: pointer; overflow: hidden; }
.cm-node b { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; font-weight: 600; line-height: 1.2; overflow: hidden; overflow-wrap: anywhere; hyphens: auto; }
.cm-node small { display: block; color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.cm-node::before, .cm-mark::before { content: ""; position: absolute; left: 10px; top: 50%; width: 10px; height: 10px; margin-top: -5px; border-radius: 50%; background: var(--domain); }
.cm-node.domain { background: var(--domain-bg); border-color: var(--domain); }
.cm-node.contract { background: var(--contract-bg); border-color: var(--contract); }
.cm-node.cross { background: var(--cross-bg); border-color: var(--cross); }
.cm-node.contract::before, .cm-mark.contract::before { background: var(--contract); border-radius: 2px; }
.cm-node.cross::before, .cm-mark.cross::before { background: var(--cross); border-radius: 0; transform: rotate(45deg); }
.cm-node.is-dim { opacity: var(--dim); }
.cm-node.is-selected { border-width: 3px; border-color: var(--fg); padding: 2.5px 8.5px 2.5px 26.5px; }
.cm-node.is-near { border-width: 2.5px; border-style: double; }
.cm-main { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; margin-top: 14px; }
@media (min-width: 900px) { .cm-main { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; } }
.cm-card { background: var(--panel); border: 1px solid var(--rule); border-radius: 8px; padding: 12px 14px; min-width: 0; }
.cm-card p { margin: 4px 0; }
.cm-card ul { margin: 0; padding: 0; list-style: none; }
.cm-card li { padding: 5px 0; border-top: 1px solid var(--rule); overflow-wrap: anywhere; }
.cm-card li:first-child { border-top: 0; }
.cm-card code { font: 12px/1.4 ui-monospace, "Cascadia Mono", Consolas, monospace; overflow-wrap: anywhere; }
.cm-link { background: none; border: 0; padding: 0; color: var(--focus); font-weight: 600; cursor: pointer; text-align: left; text-decoration: underline; }
.cm-mark { position: relative; padding-left: 20px; display: inline-block; }
.cm-mark::before { left: 2px; }
.cm-chip { display: inline-block; font-size: 12px; padding: 0 6px; border: 1px solid currentColor; border-radius: 10px; margin-left: 6px; white-space: nowrap; }
.cm-muted { color: var(--muted); }
.cm-note { color: var(--muted); font-size: 13px; margin: 8px 0 0; }
.cm a { color: var(--focus); }
@media (prefers-reduced-motion: no-preference) { .cm-node { transition: opacity 0.12s; } }
`

// Der Anker je Feature, "f-<slug>": nur Buchstaben, Ziffern und Bindestriche, Gross und Klein bleiben.
// Fallen zwei Slugs auf denselben Anker ("a.b" und "a-b"), bekommt der spätere eine Nummer angehängt;
// so öffnet ein Anker immer genau das Feature, für das er vergeben wurde.
// Steht hier als eigene Funktion: die Seite bekommt ihren Quelltext, die Tests rufen sie direkt auf.
export function anchorsOf(slugs) {
  const taken = new Set()
  const anchors = {}
  for (const slug of slugs) {
    const base = `f-${String(slug).replace(/[^A-Za-z0-9-]/g, '-')}`
    let anchor = base
    for (let n = 2; taken.has(anchor); n++) anchor = `${base}-${n}`
    taken.add(anchor)
    anchors[slug] = anchor
  }
  return anchors
}

// Läuft im Browser. Steht hier als Funktion, damit sie geprüft und formatiert wird wie der Rest;
// in die Seite kommt ihr Quelltext. Sie benutzt nichts von aussen.
function client() {
  const data = JSON.parse(document.getElementById('cm-data').textContent)
  const root = document.getElementById('cm')
  const isFragment = root.dataset.fragment === '1'
  const EN = data.lang === 'en'
  const T = EN
    ? {
        title: n => `Codebase map · ${n} features`, stand: c => `as of commit ${c}`, dirty: 'working tree had changes', search: 'Search features, names, routes',
        roles: { domain: 'Domain', contract: 'Contracts', cross: 'Cross-cutting' },
        kinds: { build: 'Build', type: 'Type', runtime: 'Runtime', http: 'HTTP', cross: 'Cross-cutting' },
        fit: 'Fit', zoomIn: 'Zoom in', zoomOut: 'Zoom out', files: n => `${n} ${n === 1 ? 'file' : 'files'}`,
        pick: 'Pick a feature in the map or in the list.', uses: 'Uses', usedBy: 'Used by', none: 'none', paths: 'Paths', blueprint: 'Blueprint',
        list: 'Features', noHit: 'No feature matches the search.', via: 'via', proof: 'evidence',
        tooBig: 'Too many features or edges for the graph. The list and the search work as usual.',
        hint: 'Arrow = "uses". Without a selection all edges are drawn faintly; pick a feature to see only its own. Ctrl + mouse wheel zooms.',
        graph: 'Dependency graph', filter: 'Kinds of edges shown',
      }
    : {
        title: n => `Codebase-Karte · ${n} Features`, stand: c => `Stand Commit ${c}`, dirty: 'Arbeitsverzeichnis hatte Änderungen', search: 'Features, Namen, Routen suchen',
        roles: { domain: 'Fachlich', contract: 'Verträge', cross: 'Querschnitt' },
        kinds: { build: 'Build', type: 'Typ', runtime: 'Laufzeit', http: 'HTTP', cross: 'Querschnitt' },
        fit: 'Einpassen', zoomIn: 'Vergrössern', zoomOut: 'Verkleinern', files: n => `${n} ${n === 1 ? 'Datei' : 'Dateien'}`,
        pick: 'Wähle ein Feature in der Karte oder in der Liste.', uses: 'Benutzt', usedBy: 'Wird benutzt von', none: 'keine', paths: 'Pfade', blueprint: 'Blueprint',
        list: 'Features', noHit: 'Kein Feature passt zur Suche.', via: 'via', proof: 'Beleg',
        tooBig: 'Zu viele Features oder Kanten für den Graphen. Liste und Suche arbeiten wie gewohnt.',
        hint: 'Pfeil = „benutzt“. Ohne Auswahl sind alle Kanten blass gezeichnet; wähle ein Feature, um nur seine zu sehen. Strg + Mausrad zoomt.',
        graph: 'Abhängigkeitsgraph', filter: 'Gezeigte Kantenarten',
      }
  const KINDS = ['build', 'type', 'runtime', 'http', 'cross']
  const ROLES = ['domain', 'contract', 'cross']
  // Je Art ein eigenes Muster, damit nichts allein an der Farbe hängt: Build durchgezogen, Typ lang gestrichelt.
  const DASH = { build: '', type: '14 4', runtime: '6 4', http: '8 3 2 3', cross: '2 4' }
  const NS = 'http://www.w3.org/2000/svg'
  const features = data.features
  const edges = data.edges
  const bySlug = new Map(features.map(f => [f.slug, f]))
  const anchors = anchorsOf(features.map(f => f.slug))
  const anchorOf = slug => anchors[slug]
  const isTooBig = features.length > Number(root.dataset.maxFeatures) || edges.length > Number(root.dataset.maxEdges)

  const state = { selected: null, query: '', kinds: new Set(['build', 'type', 'runtime', 'http']), scale: 1 }

  const h = (tag, props, ...children) => {
    const node = document.createElement(tag)
    for (const key in props ?? {}) {
      if (key === 'class') node.className = props[key]
      else if (key === 'text') node.textContent = props[key]
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), props[key])
      else node.setAttribute(key, props[key])
    }
    node.append(...children.filter(child => child !== null && child !== undefined))
    return node
  }
  const s = (tag, attrs) => {
    const node = document.createElementNS(NS, tag)
    for (const key in attrs) node.setAttribute(key, attrs[key])
    return node
  }

  // Erste gezeigte Art in fester Reihenfolge bestimmt Farbe und Strich.
  const kindOf = edge => KINDS.find(kind => edge.kinds.includes(kind) && state.kinds.has(kind)) ?? null
  const shown = () => edges.filter(edge => kindOf(edge) !== null && bySlug.has(edge.from) && bySlug.has(edge.to))
  const matches = f => {
    const q = state.query.trim().toLowerCase()
    if (q === '') return true
    if (f.name.toLowerCase().includes(q) || f.slug.toLowerCase().includes(q)) return true
    return edges.some(e => (e.from === f.slug || e.to === f.slug) && e.via.some(v => v.toLowerCase().includes(q)))
  }

  // ---------- Gerüst ----------
  const head = h('div', { class: 'cm-head' }, h('h1', { text: T.title(features.length) }))
  if (data.commit) head.append(h('span', { text: T.stand(data.commit.slice(0, 8)) + (data.isDirty ? ` · ${T.dirty}` : '') }))
  const search = h('input', { type: 'search', id: 'cm-search', placeholder: T.search, 'aria-label': T.search, oninput: e => { state.query = e.target.value; paint() } })
  const kindBox = h('div', { class: 'cm-kinds', role: 'group', 'aria-label': T.filter })
  for (const kind of KINDS) {
    const line = s('svg', { viewBox: '0 0 30 10', 'aria-hidden': 'true' })
    line.append(s('line', { x1: 1, y1: 5, x2: 29, y2: 5, stroke: `var(--k-${kind})`, 'stroke-width': 2.5, 'stroke-dasharray': DASH[kind] }))
    const box = h('input', { type: 'checkbox', id: `cm-kind-${kind}`, onchange: e => { e.target.checked ? state.kinds.add(kind) : state.kinds.delete(kind); paint() } })
    box.checked = state.kinds.has(kind)
    kindBox.append(h('label', {}, box, line, h('span', { text: T.kinds[kind] })))
  }
  const view = h('div', { class: 'cm-view', id: 'cm-view', tabindex: '0', role: 'group', 'aria-label': T.graph })
  const stage = h('div', { class: 'cm-stage' })
  view.append(stage)
  const zoom = h('div', { class: 'cm-zoom' },
    h('button', { type: 'button', id: 'cm-fit', text: T.fit, onclick: () => setScale(1) }),
    h('button', { type: 'button', id: 'cm-in', text: '+', 'aria-label': T.zoomIn, onclick: () => setScale(state.scale * 1.25) }),
    h('button', { type: 'button', id: 'cm-out', text: '−', 'aria-label': T.zoomOut, onclick: () => setScale(state.scale / 1.25) }))
  const bar = h('div', { class: 'cm-bar' }, search, kindBox, isTooBig ? null : zoom)
  const detail = h('section', { class: 'cm-card', id: 'cm-detail', 'aria-live': 'polite' })
  const list = h('section', { class: 'cm-card', id: 'cm-list' })
  root.append(head, bar)
  if (isTooBig) root.append(h('p', { class: 'cm-note', text: T.tooBig }))
  else root.append(view, h('p', { class: 'cm-note', text: T.hint }))
  root.append(h('div', { class: 'cm-main' }, detail, list))

  // ---------- Anordnung: je Rolle ein Rahmen ----------
  const layout = width => {
    // minW: rund 22 Zeichen je Zeile. nodeH: Platz für einen Namen über zwei Zeilen und die Zeile darunter;
    // ein längerer Name bricht um, statt gekürzt zu werden.
    const pad = 14, gap = 16, nodeH = 62, gx = 12, gy = 12, top = 28, minW = 176
    const groups = ROLES.map(role => ({ role, list: features.filter(f => f.role === role) })).filter(g => g.list.length > 0)
    const isWide = width >= 760 && groups.length > 1
    const at = new Map(), bands = []
    const inner = width - pad * 2 - (isWide ? gap * (groups.length - 1) : 0)
    // Breite der Rahmen nach der Wurzel ihrer Grösse: ein grosser Rahmen bekommt mehr, erdrückt die kleinen aber nicht.
    const weight = groups.map(g => Math.max(1, Math.sqrt(g.list.length)))
    const sum = weight.reduce((a, b) => a + b, 0)
    let x = pad, y = pad, height = 0
    groups.forEach((g, i) => {
      const bw = isWide ? Math.max(minW + 20, (inner * weight[i]) / sum) : inner
      const cols = Math.max(1, Math.min(g.list.length, Math.floor((bw - 20 + gx) / (minW + gx))))
      const w = (bw - 20 - (cols - 1) * gx) / cols
      const rows = Math.ceil(g.list.length / cols)
      const bh = top + rows * nodeH + (rows - 1) * gy + 12
      g.list.forEach((f, n) => at.set(f.slug, { x: x + 10 + (n % cols) * (w + gx), y: y + top + Math.floor(n / cols) * (nodeH + gy), w, h: nodeH }))
      bands.push({ role: g.role, x, y, w: bw, h: bh })
      if (isWide) { x += bw + gap; height = Math.max(height, y + bh) } else { y += bh + gap; height = y - gap }
    })
    if (isWide) for (const band of bands) band.h = height - pad
    return { at, bands, isWide, lane: gy / 2, margin: pad + 5, width: isWide ? x - gap + pad : width, height: height + pad }
  }

  // Punkt auf einer kubischen Kurve; zum Prüfen, ob sie einen fremden Knoten schneidet.
  const cubicAt = (p, t) => {
    const u = 1 - t
    return [u * u * u * p[0] + 3 * u * u * t * p[2] + 3 * u * t * t * p[4] + t * t * t * p[6], u * u * u * p[1] + 3 * u * u * t * p[3] + 3 * u * t * t * p[5] + t * t * t * p[7]]
  }
  const hitsOther = (points, from, to) => {
    for (let i = 1; i < 16; i++) {
      const [x, y] = cubicAt(points, i / 16)
      for (const [slug, r] of placed.at) {
        if (slug !== from && slug !== to && x > r.x - 2 && x < r.x + r.w + 2 && y > r.y - 2 && y < r.y + r.h + 2) return true
      }
    }
    return false
  }
  // Eckiger Weg mit runden Ecken.
  const rounded = pts => {
    let d = `M${pts[0][0]},${pts[0][1]}`
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = pts[i - 1], [x, y] = pts[i], [nx, ny] = pts[i + 1]
      const r = Math.min(6, Math.hypot(x - px, y - py) / 2, Math.hypot(nx - x, ny - y) / 2)
      if (r < 0.5) { d += ` L${x},${y}`; continue }
      const ix = x + (Math.sign(px - x) * r), iy = y + (Math.sign(py - y) * r)
      const ox = x + (Math.sign(nx - x) * r), oy = y + (Math.sign(ny - y) * r)
      d += ` L${ix},${iy} Q${x},${y} ${ox},${oy}`
    }
    const last = pts[pts.length - 1]
    return `${d} L${last[0]},${last[1]}`
  }
  // Umweg durch die Gassen: unter der Zeile des Starts entlang, dann in der Gasse links vom Ziel
  // (gestapelt: am linken Rand) hinauf oder hinab und von links ins Ziel. Gassen kreuzen keinen Knoten.
  const viaLanes = (a, b) => {
    const ax = a.x + a.w * 0.5, laneY = a.y + a.h + placed.lane
    const laneX = placed.isWide ? b.x - placed.lane : placed.margin
    return rounded([[ax, a.y + a.h], [ax, laneY], [laneX, laneY], [laneX, b.y + b.h / 2], [b.x, b.y + b.h / 2]])
  }

  const curve = (a, b, from, to) => {
    const direct = direct_(a, b)
    return hitsOther(direct.points, from, to) ? viaLanes(a, b) : direct.d
  }

  const direct_ = (a, b) => {
    const ax = a.x + a.w / 2, ay = a.y + a.h / 2, bx = b.x + b.w / 2, by = b.y + b.h / 2
    if (Math.abs(bx - ax) > Math.abs(by - ay) || Math.abs(by - ay) < 1) {
      const isRight = bx > ax, x1 = isRight ? a.x + a.w : a.x, x2 = isRight ? b.x : b.x + b.w, mx = (x1 + x2) / 2
      const points = [x1, ay, mx, ay, mx, by, x2, by]
      return { points, d: `M${x1},${ay} C${mx},${ay} ${mx},${by} ${x2},${by}` }
    }
    const isDown = by > ay, y1 = isDown ? a.y + a.h : a.y, y2 = isDown ? b.y : b.y + b.h, my = (y1 + y2) / 2
    const points = [ax, y1, ax, my, bx, my, bx, y2]
    return { points, d: `M${ax},${y1} C${ax},${my} ${bx},${my} ${bx},${y2}` }
  }

  const nodes = new Map()
  let placed = null

  const drawGraph = () => {
    if (isTooBig) return
    const width = Math.max(288, view.clientWidth - 2)
    placed = layout(width)
    stage.textContent = ''
    nodes.clear()
    stage.style.width = `${placed.width}px`
    stage.style.height = `${placed.height}px`
    for (const band of placed.bands) {
      const box = h('div', { class: `cm-band ${band.role}` }, h('span', { text: T.roles[band.role] }))
      Object.assign(box.style, { left: `${band.x}px`, top: `${band.y}px`, width: `${band.w}px`, height: `${band.h}px` })
      stage.append(box)
    }
    const svg = s('svg', { width: placed.width, height: placed.height, viewBox: `0 0 ${placed.width} ${placed.height}`, 'aria-hidden': 'true' })
    const defs = s('defs', {})
    for (const kind of KINDS) {
      const marker = s('marker', { id: `cm-arrow-${kind}`, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 9, markerHeight: 9, markerUnits: 'userSpaceOnUse', orient: 'auto' })
      marker.append(s('path', { d: 'M0,0 L10,5 L0,10 z', fill: `var(--k-${kind})` }))
      defs.append(marker)
    }
    svg.append(defs)
    const near = state.selected === null ? null : e => e.from === state.selected || e.to === state.selected
    for (const edge of shown()) {
      if (near !== null && !near(edge)) continue
      const kind = kindOf(edge)
      const path = s('path', {
        d: curve(placed.at.get(edge.from), placed.at.get(edge.to), edge.from, edge.to), fill: 'none', 'stroke-linejoin': 'round', stroke: `var(--k-${kind})`,
        'stroke-width': near === null ? 1.2 : 2.4, 'stroke-opacity': near === null ? 0.45 : 1, 'marker-end': `url(#cm-arrow-${kind})`,
      })
      if (DASH[kind] !== '') path.setAttribute('stroke-dasharray', DASH[kind])
      svg.append(path)
    }
    stage.append(svg)
    for (const f of features) {
      const p = placed.at.get(f.slug)
      const node = h('button', { type: 'button', class: `cm-node ${f.role}`, id: `cm-node-${anchorOf(f.slug)}`, title: f.name, onclick: () => select(f.slug === state.selected ? null : f.slug) },
        h('b', { text: f.name }), h('small', { text: T.files(f.fileCount) }))
      Object.assign(node.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${p.w}px`, height: `${p.h}px` })
      nodes.set(f.slug, node)
      stage.append(node)
    }
    markNodes()
    applyScale()
  }

  const markNodes = () => {
    const linked = new Set()
    if (state.selected !== null) for (const e of shown()) {
      if (e.from === state.selected) linked.add(e.to)
      if (e.to === state.selected) linked.add(e.from)
    }
    for (const [slug, node] of nodes) {
      const f = bySlug.get(slug)
      const isSelected = slug === state.selected
      const isNear = linked.has(slug)
      node.classList.toggle('is-selected', isSelected)
      node.classList.toggle('is-near', isNear)
      node.classList.toggle('is-dim', !matches(f) || (state.selected !== null && !isSelected && !isNear))
      node.setAttribute('aria-pressed', String(isSelected))
    }
  }

  const applyScale = () => {
    if (placed === null) return
    stage.style.transform = state.scale === 1 ? '' : `scale(${state.scale})`
    // Der Rollbereich folgt der gezeichneten Grösse, nicht der unskalierten.
    stage.style.marginRight = `${placed.width * (state.scale - 1)}px`
    stage.style.marginBottom = `${placed.height * (state.scale - 1)}px`
  }
  const setScale = next => { state.scale = Math.min(3, Math.max(0.4, Math.round(next * 100) / 100)); applyScale() }

  // ---------- Detail und Liste ----------
  const edgeItem = (edge, other) => {
    const f = bySlug.get(other)
    const item = h('li', {}, h('button', { type: 'button', class: `cm-link cm-mark ${f.role}`, text: f.name, onclick: () => select(other) }))
    for (const kind of edge.kinds) {
      const chip = h('span', { class: 'cm-chip', text: T.kinds[kind] })
      chip.style.color = `var(--k-${kind})`
      item.append(chip)
    }
    if (edge.via.length > 0) {
      item.append(h('div', { class: 'cm-muted' }, `${T.via} `, ...edge.via.flatMap((v, i) => [i > 0 ? ', ' : null, h('code', { text: v })])))
    }
    if (edge.proof) item.append(h('div', { class: 'cm-muted' }, `${T.proof} `, h('code', { text: edge.proof })))
    return item
  }

  const drawDetail = () => {
    detail.textContent = ''
    const f = state.selected === null ? null : bySlug.get(state.selected)
    if (!f) { detail.append(h('p', { class: 'cm-muted', text: T.pick })); return }
    detail.append(h('h2', {}, h('span', { class: `cm-mark ${f.role}`, text: f.name })))
    detail.append(h('p', { class: 'cm-muted', text: `${T.roles[f.role]} · ${T.files(f.fileCount)}` }))
    if (f.summary) detail.append(h('p', { text: f.summary }))
    for (const [label, own, otherOf] of [[T.uses, e => e.from === f.slug, e => e.to], [T.usedBy, e => e.to === f.slug, e => e.from]]) {
      const mine = edges.filter(e => own(e) && bySlug.has(otherOf(e)))
      detail.append(h('h3', { text: `${label} (${mine.length})` }))
      detail.append(mine.length === 0 ? h('p', { class: 'cm-muted', text: T.none }) : h('ul', {}, ...mine.map(e => edgeItem(e, otherOf(e)))))
    }
    if (f.globs.length > 0) {
      detail.append(h('h3', { text: T.paths }), h('p', {}, ...f.globs.flatMap((g, i) => [i > 0 ? ', ' : null, h('code', { text: g })])))
    }
    // In einem Artefakt gibt es die Nachbardatei nicht; dort entfällt der Verweis.
    if (!isFragment) detail.append(h('p', {}, `${T.blueprint}: `, h('a', { href: `./${encodeURIComponent(f.slug)}.md`, text: `${f.slug}.md` })))
  }

  const drawList = () => {
    list.textContent = ''
    const hits = features.filter(matches)
    list.append(h('h2', { text: `${T.list} (${hits.length})` }))
    if (hits.length === 0) { list.append(h('p', { class: 'cm-muted', text: T.noHit })); return }
    list.append(h('ul', {}, ...hits.map(f =>
      h('li', {},
        h('button', { type: 'button', class: `cm-link cm-mark ${f.role}`, text: f.name, 'aria-pressed': String(f.slug === state.selected), onclick: () => select(f.slug) }),
        h('span', { class: 'cm-chip cm-muted', text: T.roles[f.role] }),
        f.summary ? h('div', { class: 'cm-muted', text: f.summary }) : null))))
  }

  const paint = () => { drawGraph(); drawDetail(); drawList() }

  const select = slug => {
    state.selected = slug
    paint()
    // Nur ein einfacher Anker: Buchstaben, Ziffern, Bindestriche.
    try {
      const next = slug === null ? '' : `#${anchorOf(slug)}`
      if (location.hash !== next) history.replaceState(null, '', next === '' ? location.pathname + location.search : next)
    } catch {}
  }
  const fromHash = () => {
    const want = location.hash.slice(1)
    const hit = features.find(f => anchorOf(f.slug) === want)
    state.selected = hit ? hit.slug : null
    paint()
  }

  if (!isTooBig) {
    view.addEventListener('wheel', e => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      setScale(state.scale * (e.deltaY < 0 ? 1.1 : 1 / 1.1))
    }, { passive: false })
    // Ziehen verschiebt den Ausschnitt.
    let drag = null
    view.addEventListener('pointerdown', e => { if (e.target === view || e.target === stage || e.target.classList.contains('cm-band')) drag = { x: e.clientX, y: e.clientY, left: view.scrollLeft, top: view.scrollTop } })
    addEventListener('pointermove', e => { if (drag) { view.scrollLeft = drag.left - (e.clientX - drag.x); view.scrollTop = drag.top - (e.clientY - drag.y) } })
    addEventListener('pointerup', () => { drag = null })
    let lastWidth = 0
    new ResizeObserver(() => { if (view.clientWidth !== lastWidth) { lastWidth = view.clientWidth; drawGraph() } }).observe(view)
  }
  addEventListener('hashchange', fromHash)
  fromHash()
}

const lf = text => text.replace(/\r\n?/g, '\n')

const escapeHtml = text => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// JSON so einbetten, dass kein Inhalt das Skript-Element beenden oder als HTML gelesen werden kann.
const embed = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

export const renderPage = (file, { fragment = false } = {}) => {
  const title = file.lang === 'en' ? 'Codebase map' : 'Codebase-Karte'
  const top = [
    `<title>${escapeHtml(title)}</title>`,
    '<meta name="claude:viewport-fit-sides" content="cover">',
    `<style>${lf(STYLE)}</style>`,
  ].join('\n')
  const body = [
    `<main class="cm" id="cm" data-fragment="${fragment ? '1' : '0'}" data-max-features="${MAX_FEATURES}" data-max-edges="${MAX_EDGES}"></main>`,
    `<script type="application/json" id="cm-data">${embed(file)}</script>`,
    // Der Quelltext der Funktionen, auf \n gebracht: ein Auschecken mit CRLF darf die Seite nicht ändern.
    `<script>${lf(anchorsOf.toString())}\n(${lf(client.toString())})()</script>`,
  ].join('\n')
  if (fragment) return `${top}\n${body}\n`
  return [
    '<!doctype html>',
    `<html lang="${file.lang === 'en' ? 'en' : 'de'}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    top,
    '</head>',
    '<body>',
    body,
    '</body>',
    '</html>',
    '',
  ].join('\n')
}
