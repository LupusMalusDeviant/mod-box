// Mehrere Ausgaben eines Laufs so schreiben, dass am Ende alle neu sind oder alle wie vorher.
// Eigene Datei, damit sich das Scheitern mitten im Schreiben und Veröffentlichen prüfen lässt (fs wird hineingereicht).
import { randomBytes } from 'node:crypto'
import { closeSync, existsSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'

const REAL = { closeSync, existsSync, lstatSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync }
// So oft wird das Löschen einer eigenen Hilfsdatei versucht (ein Virenscanner hält sie manchmal kurz fest).
const TRIES = 3

// outputs: [[pfad, text], …].
// Gelingt alles, kommt die Liste der Hilfsdateien zurück, die sich nicht löschen liessen (im Normalfall leer).
// Bei einem Fehler wirft die Funktion; dann steht jedes Ziel wieder so da wie vor dem Aufruf, und die Meldung
// nennt jede Datei, die trotzdem liegen geblieben ist.
// 1. Jede Ausgabe vollständig in eine neue Nachbardatei. Der Name ist zufällig und die Datei wird exklusiv
//    angelegt ("wx"): ein vorbereiteter Symlink unter einem festen Namen kann den Schreibzugriff nicht umlenken.
// 2. Von jedem vorhandenen Ziel eine Kopie daneben, ebenso angelegt.
// 3. Alle Nachbardateien auf ihre Ziele umbenennen. Scheitert eine, kommen die schon ersetzten Ziele aus den
//    Kopien zurück, und ein Ziel, das es vorher nicht gab, wird wieder entfernt.
export const writeOutputs = (outputs, fs = REAL) => {
  const name = (path, end) => `${path}.${randomBytes(6).toString('hex')}.${end}`
  const owned = new Set() // jede Hilfsdatei, die dieser Aufruf angelegt hat und die noch daliegt
  const staged = [] // [nachbar, ziel]
  const kept = new Map() // ziel -> kopie oder null (gab es nicht)
  const published = []
  // Erst anlegen, dann als eigene merken, dann füllen: scheitert das Füllen, ist die halbe Datei bekannt.
  const create = (path, data) => {
    const fd = fs.openSync(path, 'wx')
    owned.add(path)
    try { fs.writeFileSync(fd, data) } finally { fs.closeSync(fd) }
  }
  // Eigene Hilfsdateien löschen; zurück kommen die, die danach noch da sind.
  const sweep = () => {
    const left = []
    for (const path of [...owned]) {
      let isGone = false
      for (let i = 0; i < TRIES && !isGone; i++) {
        try { fs.unlinkSync(path); isGone = true } catch (error) { isGone = error?.code === 'ENOENT' }
      }
      if (isGone) owned.delete(path)
      else left.push(path)
    }
    return left
  }
  // Ein Ziel, das ein Symlink ist (auch einer ins Leere), wird nicht ersetzt: existsSync folgt dem Link und
  // hielte ihn für "nicht da", und beim Zurücksetzen ginge der Link verloren. Vor dem ersten Schreiben geprüft.
  for (const [path] of outputs) {
    let isLinked = false
    try { isLinked = fs.lstatSync(path).isSymbolicLink() } catch {}
    if (isLinked) throw new Error(`Ziel ist ein Symlink: ${path}`)
  }
  try {
    for (const [path, text] of outputs) {
      const beside = name(path, 'tmp')
      create(beside, text)
      staged.push([beside, path])
    }
    for (const [path] of outputs) {
      if (!fs.existsSync(path)) { kept.set(path, null); continue }
      const copy = name(path, 'bak')
      create(copy, fs.readFileSync(path))
      kept.set(path, copy)
    }
    for (const [beside, path] of staged) {
      fs.renameSync(beside, path)
      owned.delete(beside)
      published.push(path)
    }
  } catch (error) {
    const lost = []
    const copies = []
    for (const path of published.reverse()) {
      const copy = kept.get(path)
      try {
        if (copy === null) fs.unlinkSync(path)
        else { fs.renameSync(copy, path); owned.delete(copy) }
      } catch {
        lost.push(path)
        // Diese Kopie ist jetzt der einzige alte Stand: sie bleibt liegen und wird genannt.
        if (copy !== null) { owned.delete(copy); copies.push(copy) }
      }
    }
    const left = sweep()
    if (lost.length) error.message += ` (nicht zurückgesetzt: ${lost.join(', ')}${copies.length ? `; alter Stand in: ${copies.join(', ')}` : ''})`
    if (left.length) error.message += ` (nicht aufgeräumt: ${left.join(', ')})`
    throw error
  }
  return sweep()
}
