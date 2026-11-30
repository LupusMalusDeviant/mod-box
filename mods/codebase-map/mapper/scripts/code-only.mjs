// Aus einem Quelltext das machen, worin nur noch Code steht: Kommentare und der Inhalt von Zeichenketten werden
// zu Leerzeichen. Jedes Zeichen bleibt an seiner Stelle (gleiche Länge, gleiche Zeilen), damit Zeile und Spalte
// eines Fundes stimmen. Stehen bleibt, was in einer Zeichenkette Code ist: der Ausdruck in {…} ($"…", f"…")
// und in ${…} (JavaScript-Vorlage, Kotlin); darin wird wieder genauso gelesen.
//
// Kein Parser. Die Regel im Zweifel: lieber eine Stelle zu viel ausblenden als eine zu wenig. Eine Zeichenkette,
// die in ihrer Zeile nicht endet, gilt bis zum Zeilenende.

export const langOf = path =>
  /\.(cs|razor|cshtml)$/i.test(path) ? 'cs' : /\.(ts|tsx|js|jsx|mjs|cjs)$/i.test(path) ? 'ts' : /\.go$/i.test(path) ? 'go' : /\.py$/i.test(path) ? 'py' : 'java'

// Mit "u": ein Zeichen ausserhalb der Grundebene ('😀') ist ein Zeichen, nicht zwei.
const CHAR = /'(?:[^'\\\n]|\\(?:u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|x[0-9a-fA-F]{1,4}|[^\n]))'/uy
// Ein Name ganz, auch mit Umlauten; in JavaScript, Java und Kotlin gehört "$" dazu. Ein halber Name wäre ein
// anderes Wort: "$return" ist nicht "return", "Papierkorbübersicht" nicht "Papierkorb".
const IDENT = /[\p{L}_][\p{L}\p{N}_]*/uy
const IDENT_DOLLAR = /[\p{L}_$][\p{L}\p{N}_$]*/uy
// Nach diesen Zeichen und Wörtern beginnt mit "/" ein regulärer Ausdruck, sonst ist es eine Division.
const BEFORE_REGEX = '(,=:[!&|?{;+-*%~^'
const WORD_BEFORE_REGEX = /^(return|typeof|case|in|of|void|delete|throw|yield|await|do|else)$/
const MAX_NEST = 100

const scanText = (text, lang, isKotlin) => {
  const n = text.length
  const out = text.split('')
  const hide = (from, to) => {
    for (let k = from; k < to && k < n; k++) if (out[k] !== '\n') out[k] = ' '
  }
  const at = (s, i) => text.startsWith(s, i)
  const run = (ch, i) => {
    let k = i
    while (text[k] === ch) k++
    return k - i
  }
  const eol = i => {
    const e = text.indexOf('\n', i)
    return e < 0 ? n : e
  }
  const match = (re, i) => {
    re.lastIndex = i
    return re.exec(text)
  }

  // Ein Ausdruck in einer Zeichenkette, der wieder Zeichenketten mit Ausdrücken enthält: jede Ebene ruft den
  // Abtaster erneut auf. Ab MAX_NEST Ebenen wird nicht weiter hineingelesen; der Ausdruck gilt dann als Text der
  // Zeichenkette. So endet der Lauf auch bei einer Datei, die nur aus Schachtelung besteht.
  let level = 0
  const inner = (i, hole) => {
    if (level >= MAX_NEST) return i
    level++
    try { return code(i, hole) } finally { level-- }
  }

  // Eine Zeichenkette ab `start` (mit Präfix), Inhalt ab `open`. Zurück: die Stelle hinter ihr.
  //   close: Endzeichen; isRun: eine Folge von mindestens so vielen Anführungszeichen beendet (Rohzeichenkette)
  //   isMulti: darf über Zeilen gehen; esc: 'backslash' | 'double' | 'none'
  //   hole: null | { kind: 'brace', n } | { kind: 'dollar', hasIdent }
  const string = (start, open, o) => {
    let seg = start
    let k = open
    while (k < n) {
      const ch = text[k]
      if (ch === '\n' && !o.isMulti) break
      if (o.esc === 'pyraw' && ch === '\\') {
        // Rohzeichenkette: "\" schützt nur das Anführungszeichen (und sich selbst), keine Klammer. Vor dem
        // Zeilenende setzt es auch sie in der nächsten Zeile fort.
        k += text[k + 1] === o.close[0] || text[k + 1] === '\\' || text[k + 1] === '\n' ? 2 : 1
        continue
      }
      if (o.isPython && ch === '\\' && text[k + 1] === 'N' && text[k + 2] === '{') {
        // \N{SNOWMAN} ist ein benanntes Zeichen, kein Ausdruck.
        // Fehlt die schliessende Klammer in der Zeile (ein Name ist kurz), bleibt es bei den zwei Zeichen "\N".
        let e = k + 3
        while (e < n && e < k + 103 && text[e] !== '}' && text[e] !== '\n') e++
        k = text[e] === '}' ? e + 1 : k + 2
        continue
      }
      // "\{" ist in Python keine Maskierung: die Klammer öffnet weiter einen Ausdruck.
      if (o.isPython && o.hole && ch === '\\' && text[k + 1] === '{') { k++; continue }
      if (o.esc === 'backslash' && ch === '\\') {
        // "\" vor dem Zeilenende setzt eine einzeilige Zeichenkette nur dort fort, wo die Sprache es erlaubt.
        if (text[k + 1] === '\n' && !o.isMulti && !o.hasContinuation) { k++; break }
        k += 2
        continue
      }
      if (o.esc === 'double' && ch === '"' && text[k + 1] === '"') { k += 2; continue }
      if (o.isRun && ch === o.close[0]) {
        const r = run(ch, k)
        if (r >= o.close.length) { hide(seg, k + r); return k + r }
        k += r
        continue
      }
      if (!o.isRun && at(o.close, k)) { hide(seg, k + o.close.length); return k + o.close.length }
      if (o.hole?.kind === 'brace' && ch === '{') {
        const r = run('{', k)
        // {{ ist eine wörtliche Klammer; bei $$"""…""" öffnen erst so viele Klammern wie Dollarzeichen.
        // Die ganze Folge auf einmal: Paare sind Text, eine übrige einzelne Klammer öffnet danach den Ausdruck.
        if (o.hole.n === 1 && r >= 2) { k += r - (r % 2); continue }
        if (r < o.hole.n) { k += r; continue }
        const inside = k + r
        hide(seg, inside)
        const end = inner(inside, { isLine: !o.isMulti, hasFormat: true, hasNamed: o.isPython === true })
        seg = end
        if (text[end] !== '}') { k = end; continue }
        k = end + Math.min(o.hole.n, run('}', end))
        continue
      }
      if (o.hole?.kind === 'dollar' && ch === '$') {
        if (text[k + 1] === '{') {
          hide(seg, k + 2)
          const end = inner(k + 2, { isLine: !o.isMulti })
          seg = end
          k = text[end] === '}' ? end + 1 : end
          continue
        }
        const name = o.hole.hasIdent ? match(IDENT, k + 1) : null // Kotlin: "$name", ohne "$" im Namen
        if (name) {
          hide(seg, k + 1)
          seg = k + 1 + name[0].length
          k = seg
          continue
        }
      }
      k++
    }
    hide(seg, k)
    return k
  }

  // Beginnt an `i` eine Zeichenkette, wird sie gelesen; zurück die Stelle dahinter, sonst `i`.
  const stringAt = i => {
    const ch = text[i]
    if (lang === 'cs') {
      const m = match(/(\$+@?|@\$?)?("+)/y, i)
      if (m) {
        const prefix = m[1] ?? ''
        const quotes = m[2].length
        const hole = prefix.includes('$') ? { kind: 'brace', n: 1 } : null
        if (quotes >= 3 && !prefix.includes('@')) {
          const dollars = prefix.length
          return string(i, i + m[0].length, { close: '"'.repeat(quotes), isRun: true, isMulti: true, esc: 'none', hole: dollars ? { kind: 'brace', n: dollars } : null })
        }
        const open = i + prefix.length + 1
        if (prefix.includes('@')) return string(i, open, { close: '"', isMulti: true, esc: 'double', hole })
        return string(i, open, { close: '"', isMulti: false, esc: 'backslash', hole })
      }
    } else if (lang === 'ts') {
      if (ch === '"' || ch === "'") return string(i, i + 1, { close: ch, isMulti: false, esc: 'backslash', hasContinuation: true })
      if (ch === '`') return string(i, i + 1, { close: '`', isMulti: true, esc: 'backslash', hole: { kind: 'dollar', hasIdent: false } })
    } else if (lang === 'go') {
      if (ch === '"') return string(i, i + 1, { close: '"', isMulti: false, esc: 'backslash' })
      if (ch === '`') return string(i, i + 1, { close: '`', isMulti: true, esc: 'none' })
    } else if (lang === 'py') {
      if (ch === '"' || ch === "'") return pyString(i, i, '')
    } else {
      const hole = isKotlin ? { kind: 'dollar', hasIdent: true } : null
      if (at('"""', i)) return string(i, i + 3, { close: '"""', isRun: true, isMulti: true, esc: isKotlin ? 'none' : 'backslash', hole })
      if (ch === '"') return string(i, i + 1, { close: '"', isMulti: false, esc: 'backslash', hole })
    }
    // Ein Zeichen in Hochkommas ('a', '\n'); ein einzelnes Hochkomma sonst bleibt Code.
    if (ch === "'" && lang !== 'ts' && lang !== 'py') {
      const m = match(CHAR, i)
      if (m) { hide(i, i + m[0].length); return i + m[0].length }
    }
    return i
  }
  const pyString = (start, quoteAt, prefix) => {
    const q = text[quoteAt]
    const isTriple = at(q.repeat(3), quoteAt)
    const hole = /f/i.test(prefix) ? { kind: 'brace', n: 1 } : null
    const esc = /r/i.test(prefix) ? 'pyraw' : 'backslash'
    return string(start, quoteAt + (isTriple ? 3 : 1), { close: isTriple ? q.repeat(3) : q, isMulti: isTriple, esc, isPython: esc === 'backslash' && !/b/i.test(prefix), hasContinuation: true, hole })
  }

  // Code ab `i`. Ohne `hole` bis zum Ende; mit `hole` bis zur schliessenden Klammer des Ausdrucks (zurück: ihre
  // Stelle) oder, in einer einzeiligen Zeichenkette, bis zum Zeilenende.
  // Die Formatangabe eines Ausdrucks ({count:N2}, {x:#x}) ab dem ":" ist Text, bis zur schliessenden Klammer
  // (zurück: ihre Stelle). Ein Ausdruck darin ({x:{width}}) ist wieder Code.
  const formatSpec = (i, hole) => {
    let seg = i
    let k = i
    while (k < n) {
      const c = text[k]
      if (c === '}' || (c === '\n' && hole.isLine)) break
      if (hole.hasNamed && c === '\\' && text[k + 1] === 'N' && text[k + 2] === '{') {
        // \N{SNOWMAN} ist auch in der Formatangabe ein benanntes Zeichen, kein Ausdruck.
        let e = k + 3
        while (e < n && e < k + 103 && text[e] !== '}' && text[e] !== '\n') e++
        k = text[e] === '}' ? e + 1 : k + 2
        continue
      }
      if (c === '{') {
        hide(seg, k + 1)
        const end = inner(k + 1, hole)
        seg = end
        k = end
        if (text[end] !== '}') break
        k = end + 1
        continue
      }
      k++
    }
    hide(seg, k)
    return k
  }

  const code = (i, hole) => {
    let depth = 0
    let round = 0
    let last = ''
    let lastWord = ''
    const ident = lang === 'ts' || lang === 'java' ? IDENT_DOLLAR : IDENT
    while (i < n) {
      const ch = text[i]
      if (hole) {
        if (ch === '\n' && hole.isLine) return i
        if (ch === '}') {
          if (depth === 0) return i
          depth--
        } else if (ch === '{') depth++
        else if (ch === '(' || ch === '[') round++
        else if (ch === ')' || ch === ']') round--
        else if (ch === ':' && hole.hasFormat && depth === 0 && round <= 0) {
          // "::" (global::System) ist kein Beginn einer Formatangabe.
          if (text[i + 1] === ':') { i += 2; last = ':'; lastWord = ''; continue }
          return formatSpec(i, hole)
        }
      }
      if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') { i++; continue }
      if (lang === 'py') {
        // Ein Kommentar in einem Ausdruck geht nur über mehrere Zeilen (ab Python 3.12); in einer einzeiligen
        // Zeichenkette ist "#" dort kein Kommentar.
        if (ch === '#' && !hole?.isLine) { const e = eol(i); hide(i, e); i = e; continue }
      } else {
        if (at('//', i)) { const e = eol(i); hide(i, e); i = e; continue }
        if (at('/*', i)) {
          // In Kotlin dürfen Blockkommentare ineinander liegen; der äussere endet erst mit seinem eigenen "*/".
          let end = i + 2
          let open = 1
          while (end < n && open > 0) {
            if (isKotlin && at('/*', end)) { open++; end += 2 } else if (at('*/', end)) { open--; end += 2 } else end++
          }
          hide(i, end)
          i = end
          continue
        }
      }
      const word = match(ident, i)
      if (word) {
        const after = i + word[0].length
        const next = text[after]
        if (lang === 'py' && (next === '"' || next === "'") && /^[rRbBfFuU]{1,2}$/.test(word[0])) {
          i = pyString(i, after, word[0])
          last = 'x'
          lastWord = ''
          continue
        }
        last = 'a'
        lastWord = word[0]
        i = after
        continue
      }
      const after = stringAt(i)
      if (after > i) { i = after; last = 'x'; lastWord = ''; continue }
      // Eine Folge von "$" ohne Zeichenkette dahinter in einem Schritt: sonst würde sie an jeder Stelle neu geprüft.
      if (lang === 'cs' && ch === '$') { i += run('$', i); last = '$'; lastWord = ''; continue }
      if (lang === 'ts' && ch === '/' && (last === '' || BEFORE_REGEX.includes(last) || (last === 'a' && WORD_BEFORE_REGEX.test(lastWord)))) {
        // Regulärer Ausdruck: bis zum "/" ausserhalb einer Zeichenklasse. Endet er in der Zeile nicht, gilt die Zeile.
        // Das Zeilenende wird beim Lesen gefunden, nicht vorab gesucht: sonst kostet jeder Ausdruck die ganze Zeile.
        let k = i + 1
        let isClass = false
        let end = -1
        while (k < n && text[k] !== '\n') {
          const c = text[k]
          if (c === '\\' && text[k + 1] !== '\n') { k += 2; continue }
          if (c === '[') isClass = true
          else if (c === ']') isClass = false
          else if (c === '/' && !isClass) { end = k + 1; break }
          k++
        }
        if (end < 0) end = Math.min(k, n)
        hide(i, end)
        i = end
        last = 'x'
        lastWord = ''
        continue
      }
      last = ch
      lastWord = ''
      i++
    }
    return i
  }

  code(0, null)
  return out.join('')
}

// Razor: Attributwerte sind dort oft Code (TItem="Document"), darum bleiben Zeichenketten stehen. Leer wird der
// Fliesstext hinter "@:" bis auf die @-Ausdrücke darin; "@@" ist ein wörtliches "@" und kein Ausdruck.
// "@:" leitet nur am Anfang einer Zeile Text ein; in einer Zeichenkette ("@:") ist es keiner.
// Ein Ausdruck ist @(…) mit zueinander passenden Klammern oder @Name, gefolgt von .Name, (…) und […].
const RAZOR_NAME = /[\p{L}_][\p{L}\p{N}_]*/uy
const razorText = stripped =>
  stripped.replace(/^([ \t]*)@:([^\n]*)/gm, (whole, indent, line) => {
    const out = line.split('').map(() => ' ')
    const keep = (from, to) => { for (let k = from; k < to; k++) out[k] = line[k] }
    // Stelle hinter der Klammer, die zu der an `at` passt; ohne Gegenstück -1. Runde und eckige Klammern je für
    // sich, in einem Durchgang über die Zeile vorab bestimmt: nicht für jede Klammer neu gesucht.
    const closeOf = new Map()
    const open = { '(': [], '[': [] }
    for (let k = 0; k < line.length; k++) {
      const c = line[k]
      if (c === '(' || c === '[') open[c].push(k)
      else if (c === ')' || c === ']') {
        const from = open[c === ')' ? '(' : '['].pop()
        if (from !== undefined) closeOf.set(from, k + 1)
      }
    }
    const closing = at => closeOf.get(at) ?? -1
    let i = 0
    while (i < line.length) {
      if (line[i] !== '@') { i++; continue }
      if (line[i + 1] === '@') { i += 2; continue }
      let end = -1
      if (line[i + 1] === '(') end = closing(i + 1)
      else {
        RAZOR_NAME.lastIndex = i + 1
        const name = RAZOR_NAME.exec(line)
        if (name) {
          end = i + 1 + name[0].length
          for (;;) {
            if (line[end] === '(' || line[end] === '[') {
              const after = closing(end)
              if (after < 0) break
              end = after
              continue
            }
            if (line[end] !== '.') break
            RAZOR_NAME.lastIndex = end + 1
            const next = RAZOR_NAME.exec(line)
            if (!next) break
            end += 1 + next[0].length
          }
        }
      }
      if (end < 0) { i++; continue }
      keep(i, end)
      i = end
    }
    return `${indent}  ${out.join('')}`
  })

// raw: der Text der Datei; stripped: derselbe ohne Kommentare (für Razor, wie ihn edges.mjs schon hat).
export const codeOnly = (raw, stripped, path) =>
  /\.(razor|cshtml)$/i.test(path) ? razorText(stripped) : scanText(raw, langOf(path), /\.kts?$/i.test(path))
