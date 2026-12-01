// Liegt ein Pfad in einem Ordner? Eigene Datei, damit sich beide Pfadarten prüfen lassen ("\" und "/"), gleich
// auf welchem System der Test läuft.
// sep: das Trennzeichen. root und target: aufgelöste Pfade (realpath), in der Schreibweise des Dateisystems.
// Ja, wenn target der Ordner selbst ist oder mit ihm und einem Trennzeichen beginnt. Verglichen wird genau,
// auch Gross und Klein: "X:\work\REPO" liegt nicht in "X:\work\repo" (Windows kann beide nebeneinander haben).
// Ein Ordner, der schon auf dem Trennzeichen endet ("X:\", "/"), bekommt kein zweites.
export const isWithinBy = (sep, root, target) => target === root || target.startsWith(root.endsWith(sep) ? root : root + sep)

// Der Weg von einem Ordner nach oben bis zum Repo, an den Ordnern selbst geprüft, nicht an einem errechneten Pfad.
//   dir: der Ordner, in den geschrieben werden soll, so wie er angegeben wurde
//   rootReal: das Repo, aufgelöst (realpath)
//   fs: { lstatSync, realpath, dirname }; hineingereicht, damit sich Lagen prüfen lassen, die sich nicht anlegen lassen
// Zurück: 'ok'      von dir führt eine Kette gewöhnlicher Ordner hinauf zum Repo
//         'linked'  auf dem Weg liegt ein Symlink oder eine Junction, die nicht das Repo selbst ist
//         'outside' die Kette endet an der Wurzel, ohne beim Repo anzukommen
//         'missing' ein Ordner auf dem Weg lässt sich nicht lesen
// Je Stufe: Ist der Ordner aufgelöst das Repo, ist der Weg zu Ende. Sonst darf er kein Link sein; dann geht es
// eine Stufe hinauf. Ein Link, der genau auf das Repo zeigt, ist nur ein anderer Name dafür und beendet den Weg.
export const wayToRepo = (dir, rootReal, fs) => {
  let at = dir
  for (let step = 0; step < 4096; step++) {
    let real
    try { real = fs.realpath(at) } catch { return 'missing' }
    if (real === rootReal) return 'ok'
    let isLinked
    try { isLinked = fs.lstatSync(at).isSymbolicLink() } catch { return 'missing' }
    if (isLinked) return 'linked'
    const parent = fs.dirname(at)
    if (parent === at) return 'outside'
    at = parent
  }
  return 'outside'
}
