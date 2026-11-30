# Vertrag 0002: Codebase-Map mit Kanten als JSON und einer HTML-Ansicht

**Status:** abgenommen am 30. November 2026 (E1–E6 wie vorgeschlagen; E5 wird vor dem Bau der Seite aus zwei Varianten gewählt) · **Betrifft:** `LupusMalusDeviant/codebase-map` (heute 0.4.1, Ziel 0.5.0) und danach `mods/codebase-map` sowie `mods/filetree` in der Mod Box

Heute schreibt `edges.mjs` die Kanten zwischen den Features als Mermaid-Block in `INDEX.md`, und die Karten-Pane liest sie per Regex wieder heraus. Dabei gehen Kantenart, Beleg und alle Querschnitt-Kanten verloren, und die Zuordnung der Knoten läuft über Namensvergleich mit Präfix-Raten (`hooks/blueprint.ts`, `parseIndexEdges`).

Künftig ist eine Datei `edges.json` die Quelle. Die Pane liest sie, `edges.mjs` erzeugt daraus zusätzlich eine eigenständige `map.html`, und Mermaid bleibt eine Nebenausgabe für GitHub. Die Live-Markierung bleibt in der Pane.

Dieser Vertrag legt Formate, Schalter und Verhalten fest. Offene Entscheidungen stehen in Abschnitt 9, jeweils mit Vorschlag. Gebaut wird erst nach der Abnahme.

---

## 1. Wo was geändert wird

| Ort | Änderung |
|---|---|
| `codebase-map`: `mapper/scripts/edges.mjs` | schreibt `edges.json` und `map.html` (Abschnitt 2 bis 4) |
| `codebase-map`: `hooks/blueprint.ts`, `hooks/svg.ts`, `hooks/register.tsx`, `types/index.d.ts` | Pane liest JSON, zeichnet Kantenarten, bricht breite Ebenen um (Abschnitt 5 und 6) |
| `codebase-map`: `mapper/INSTRUCTIONS.md`, `references/index-template.md`, `hooks/i18n.ts` | neuer Ablauf, neuer Befehl `share` (Abschnitt 7) |
| Mod Box | Übernahme mit `node tools/box.mjs update codebase-map`; die Box-eigenen Zusätze (`mention.ts`, Präfix `cm2`) bleiben |
| Mod Box: `mods/filetree` | keine Pflichtänderung: `MapFeature.deps` bleibt erhalten (5.2) |

Die Änderung entsteht im Original-Repo, nicht in der Kopie der Box. Sonst meldet der nächste Upstream-Abgleich sie als Konflikt.

---

## 2. `docs/blueprints/edges.json`

### 2.1 Format

```ts
export type EdgeKind = 'build' | 'type' | 'runtime' | 'http' | 'cross'
export type FeatureRole = 'domain' | 'contract' | 'cross'

export type EdgesFile = {
  schema: 1
  generator: string            // "edges.mjs 0.5.0"
  commit: string | null        // voller Hash von HEAD beim Lauf; null ohne Git
  isDirty: boolean             // Arbeitsverzeichnis hatte Änderungen an Quelldateien
  lang: 'de' | 'en'            // Sprache von name und summary
  features: {
    slug: string               // wie in INDEX.md, Dateiname ohne .md
    name: string
    summary: string            // Spalte "Kurzbeschreibung" der Feature-Tabelle
    role: FeatureRole          // aus dem Abschnitt "Zuordnung"; ohne Angabe 'domain'
    globs: string[]
    fileCount: number          // zugeordnete Quelldateien
  }[]
  edges: {
    from: string               // slug
    to: string                 // slug
    kinds: EdgeKind[]          // Reihenfolge fest: build, type, runtime, http, cross
    via: string[]              // höchstens 5 Bezeichner oder Routen
    proof: string              // "pfad:zeile" oder "pfad", relativ zur Repo-Wurzel, mit /
  }[]
  unassigned: string[]         // Quelldateien ohne Feature, höchstens 200
  doubled: string[]            // doppelt zugeordnete Dateien, höchstens 200
}
```

### 2.2 Regeln

- **Sprachneutrale Schlüssel.** Die Kantenart steht englisch und klein in der Datei. Die deutsche Tabelle in `INDEX.md` zeigt weiter `Build`, `Typ`, `Laufzeit`, `HTTP`, `Querschnitt`.
- **Gleiche Eingabe, gleiche Bytes.** Kein Zeitstempel in der Datei. Features in der Reihenfolge der Feature-Tabelle, Kanten nach `from`, dann `to` sortiert, Listen sortiert. Zwei Leerzeichen Einzug, `\n` als Zeilenende, ein Zeilenende am Schluss. So zeigt `git diff` nur echte Änderungen.
- **Nur Slugs als Verweis.** `from` und `to` nennen immer einen Slug aus `features`. Eine Kante mit unbekanntem Slug schreibt das Skript nicht, sondern meldet sie als Warnung.
- **Keine Inhalte aus dem Code** ausser Bezeichnern, Routen und Pfaden, wie sie heute schon in der Kantentabelle stehen.
- **Bestehender Schalter `--json` bleibt, wie er ist** (Ausgabe auf stdout, deutsche Kantenarten). Er ist für Prüfläufe gedacht und wird nicht zur Datei umgedeutet.

---

## 3. Schalter von `edges.mjs`

```
node edges.mjs <repo> [--lang de|en] [--index <pfad>] [--check] [--json]
               [--write] [--html] [--no-mermaid]
```

| Schalter | Verhalten |
|---|---|
| ohne neue Schalter | wie heute: Abschnitt „Kanten (geprüft)“ auf stdout, nichts wird geschrieben |
| `--write` | schreibt `edges.json` neben `INDEX.md`. Der Abschnitt geht weiter auf stdout. |
| `--html` | schreibt zusätzlich `map.html` neben `INDEX.md`. Setzt `--write` voraus und schaltet es ein. |
| `--no-mermaid` | lässt den Mermaid-Block im Abschnitt weg |

- Das Skript schreibt nie eine andere Datei als diese beiden und ändert `INDEX.md` nicht selbst. Den Abschnitt setzt weiter Claude ein.
- Geschrieben wird erst vollständig in eine Nachbardatei, dann umbenannt. Bricht der Lauf ab, bleibt die alte Datei stehen.
- Ohne Feature-Tabelle oder ohne Zuordnung endet das Skript wie heute mit Code 2 und schreibt nichts.
- Weiter ohne Abhängigkeiten: nur Node und git.

---

## 4. `docs/blueprints/map.html`

### 4.1 Aufbau

- **Eine Datei, eigenständig.** CSS und JavaScript stehen in der Datei. Kein Aufruf ins Netz, keine Schriften, keine Bibliothek von aussen, kein Speichern im Browser.
- **Die Daten sind der Inhalt von `edges.json`**, eingebettet als `<script type="application/json">`. `</` im Inhalt wird maskiert. Texte kommen nur über `textContent` in die Seite, nie als HTML.
- **Gleiche Eingabe, gleiche Bytes**, wie bei `edges.json`.
- Grenze: Über 300 Features oder 2000 Kanten schreibt das Skript die Seite ohne Graph, nur mit Liste und Suche, und sagt das in einer Warnung.

### 4.2 Was die Seite kann

| Funktion | Verhalten |
|---|---|
| Graph | Features als Knoten, Kanten mit Pfeil „benutzt“. Laufzeit- und HTTP-Kanten gestrichelt. |
| Auswahl | Klick oder Enter auf einen Knoten: Nachbarn bleiben hervorgehoben, der Rest tritt zurück. Daneben ein Feld mit Kurzbeschreibung, Rolle, „benutzt“, „wird benutzt von“ (je Kante Art, `via`, Beleg), Globs und einem Link auf `./<slug>.md`. |
| Suche | filtert nach Name, Slug und `via` |
| Filter | je Kantenart ein Schalter. Querschnitt-Kanten sind anfangs aus. |
| Liste | dieselben Features als Liste unter dem Graphen, für schmale Fenster und Vorlesegeräte |
| Zoom | Ziehen und Mausrad, dazu Knöpfe für „einpassen“, „+“ und „−“ |
| Adresse | Auswahl steht im Anker (`#feature=<slug>`), damit ein Link auf ein Feature zeigt |

### 4.3 Darstellung

- Hell und dunkel über `prefers-color-scheme`. Kontrast mindestens WCAG AA für Text und für Knotenränder gegen den Hintergrund.
- Bei 320 Pixeln Breite kein waagerechter Überlauf der Seite: Der Graph bekommt einen eigenen Bereich, die Liste ist ohne Graph benutzbar.
- Alles mit der Tastatur erreichbar. Zustände (ausgewählt, Nachbar) unterscheiden sich nicht nur durch Farbe.
- **Das Aussehen wird vor dem Bau gewählt:** zwei Varianten nur des Graphen (Anordnung und Knotenform), je bei 1280 und 320 Pixeln gezeigt. Erst danach entsteht der Rest (Entscheidung E5).

### 4.4 Was die Seite nicht kann

Keine Live-Markierung, kein Stand gegenüber `HEAD`, keine Knöpfe, die Claude etwas tun lassen. Das bleibt in der Pane.

---

## 5. Pane: Daten

### 5.1 Lesereihenfolge

1. `docs/blueprints/edges.json` vorhanden, gültiges JSON und `schema === 1`: Kanten, Rollen und Globs kommen von dort.
2. Sonst der Mermaid-Block in `INDEX.md`, wie heute. Ältere Blueprints funktionieren unverändert.
3. Eine unlesbare `edges.json` oder ein unbekanntes `schema` führt zu Weg 2. Die Pane sagt das in einer Zeile.

Namen, Kurzbeschreibungen und Dateilisten liest die Pane weiter aus `INDEX.md` und den Feature-Dateien. Nennt `edges.json` einen Slug, den `INDEX.md` nicht hat, wird die Kante übergangen.

Weicht `commit` in `edges.json` vom Stamp in `INDEX.md` ab, zeigt die Pane „Kanten und Blueprint sind nicht vom selben Stand“.

### 5.2 Typen

```ts
export type MapEdge = {
  from: string
  to: string
  kinds: EdgeKind[]            // leer bei Kanten aus Weg 2 oder aus Feature-Dateien
  via: string[]
  proof: string | null
  isVerified: boolean          // true nur für Kanten aus edges.json
}

export type MapFeature = {
  slug: string
  name: string
  summary: string
  files: string[]
  deps: string[]               // bleibt: Ziele aller gezeichneten Kanten, ohne 'cross'
  globs: string[]
  role: FeatureRole            // neu; 'domain', wo unbekannt
}

export type MapData = {
  features: MapFeature[]
  edges: MapEdge[]             // neu
  source: 'json' | 'mermaid'   // neu
  confluence: MapConfluence
}
```

- `deps` bleibt, damit der Features-Tab des Filetree und `mention.ts` ohne Änderung weiterlaufen.
- Die Schlüssel des Zustands (`map`, `status`, `active`, `touched`, `unassigned`, `selected`, `dismissedAt`) bleiben.
- Links im Abschnitt „Intern“ der Feature-Dateien zählen weiter als Kante, mit `isVerified: false` (Entscheidung E3).

---

## 6. Pane: Zeichnung

- **Kantenart sichtbar.** Reine Laufzeit- oder HTTP-Kanten gestrichelt, unbelegte Kanten (`isVerified: false`) gepunktet. Querschnitt-Kanten werden nicht gezeichnet und stehen im Detail des Features.
- **Breite Ebenen brechen um.** Mehr als 6 Features in einer Ebene werden auf mehrere Zeilen verteilt. Die Zeichnung wird damit höchstens 1170 Pixel breit (6 × 176 + 5 × 18 + 2 × 12).
- **Detail mit Beleg.** Unter „benutzt“ und „wird benutzt von“ steht je Kante Art, `via` und Beleg.
- **Farben.** Legende und Kanten müssen im hellen und im dunklen Design mindestens AA erreichen. Ob die Oberflächen `prefers-color-scheme` im SVG auswerten, ist nicht geprüft (Prüfung V2). Wenn nicht, bekommt die Zeichnung einen eigenen hellen Hintergrund.
- Terminal: die Liste wie heute, mit `⇢` statt `→` für gestrichelte Kanten.
- Weiter gilt: nur neu schreiben, was sich geändert hat, keine feste Grösse am `Svg`.

Knoten bleiben nicht klickbar. Das `Svg`-Element läuft ohne Skript, die Auswahl bleibt bei der Liste darunter.

---

## 7. Ablauf und Befehle

- **Mapper** (`INSTRUCTIONS.md`): ruft `edges.mjs` mit `--write --html` auf. `edges.json` und `map.html` werden mit dem Blueprint eingecheckt (Entscheidung E2).
- **`/codebase-map share`**: füllt einen Prompt vor, mit dem Claude `map.html` als Artefakt veröffentlicht. Vorher gilt dieselbe Prüfung auf Geheimnisse und Personendaten wie beim Confluence-Weg, und ein Treffer hält an. Der Mod veröffentlicht nie selbst, er bereitet nur den Prompt vor.
- **Pane**: Knopf „Karte teilen“ neben dem Confluence-Knopf, nur wenn `map.html` existiert.
- **Aktualität:** `docs/blueprints` ist schon von der Prüfung ausgenommen, die neuen Dateien lassen den Blueprint also nicht veraltet aussehen.
- **`edges.mjs --check`** meldet zusätzlich, wenn `edges.json` fehlt oder nicht zu dem passt, was das Skript gerade errechnet.
- **Confluence** bleibt unverändert.

---

## 8. Prüfungen vor dem Bau

| Nr. | Frage | Marke |
|---|---|---|
| V1 | Läuft eine eigenständige `map.html` mit eingebettetem Skript unverändert als Artefakt, oder verlangen die Artefakt-Regeln eine andere Form? | [Claude-prüfbar] |
| V2 | Wertet das `Svg`-Element auf Desktop und VS Code `prefers-color-scheme` aus? | [braucht Nutzer] |
| V3 | Wie gross wird `map.html` bei einem echten Blueprint mit 30 und mit 100 Features? | [Claude-prüfbar] |

---

## 9. Offene Entscheidungen

| Nr. | Frage | Vorschlag |
|---|---|---|
| E1 | Mermaid-Block in `INDEX.md` weiter schreiben? | Ja, als Voreinstellung. GitHub zeigt ihn direkt an; abschaltbar mit `--no-mermaid`. |
| E2 | `map.html` einchecken oder ignorieren? | Einchecken. Die Datei ist bei gleicher Eingabe gleich und damit im Repo ohne Werkzeug lesbar. |
| E3 | Zählen Links aus den Feature-Dateien weiter als Kante? | Ja, gepunktet und als unbelegt markiert. |
| E4 | Ein Beleg je Kante oder mehrere? | Einer, wie heute. Mehrere blähen die Datei auf. |
| E5 | Anordnung des Graphen in `map.html` | Wahl aus zwei Varianten vor dem Bau: Ebenen wie in der Pane, oder Gruppen nach Rolle. |
| E6 | Features-Tab im Filetree behalten? | Getrennt entscheiden; dieser Vertrag lässt ihn laufen. |

---

## 10. Abnahmekriterien

| Nr. | Kriterium | Marke |
|---|---|---|
| A1 | Zwei Läufe von `edges.mjs --write --html` auf demselben Stand ergeben bytegleiche Dateien. | [Claude-prüfbar] |
| A2 | `edges.json` entspricht dem Typ aus 2.1; jede Kante nennt nur bekannte Slugs. | [Claude-prüfbar] |
| A3 | Ohne neue Schalter ist die Ausgabe von `edges.mjs` gegenüber 0.4.1 unverändert. | [Claude-prüfbar] |
| A4 | Ein Blueprint ohne `edges.json` ergibt in der Pane dieselbe `MapData.features` wie 0.4.1. | [Claude-prüfbar] |
| A5 | Mit `edges.json` zeigt die Pane Kantenart und Beleg; eine kaputte Datei führt zu Weg 2 mit Hinweis. | [Claude-prüfbar] |
| A6 | Eine Ebene mit 15 Features wird höchstens 1170 Pixel breit gezeichnet. | [Claude-prüfbar] |
| A7 | `map.html` lädt nichts aus dem Netz und zeigt keine Konsolenfehler. | [Claude-prüfbar] |
| A8 | `map.html` bei 320, 768 und 1280 Pixeln ohne waagerechten Überlauf, Kontrast AA in hell und dunkel. | [Claude-prüfbar] |
| A9 | Ein Feature-Name mit `<`, `"` oder `</script>` erscheint als Text und führt nichts aus. | [Claude-prüfbar] |
| A10 | Der Features-Tab des Filetree und `@feature` im Prompt laufen ohne Änderung weiter. | [Claude-prüfbar] |
| A11 | Die Pane sieht in der Desktop-App im hellen und im dunklen Design lesbar aus. | [braucht Nutzer] |
| A12 | `/codebase-map share` veröffentlicht die Karte als Artefakt, und sie lässt sich dort bedienen. | [braucht Nutzer] |

Geprüft wird im Original-Repo mit `claude plugin validate .` und `claude plugin test .`, in der Box mit dem Befehl aus `.claude/verify.json`.

---

## 11. Nachtrag 1 (30. November 2026)

**Stand der Abnahme:** E5 ist entschieden: **Variante B, Gruppen nach Rolle, mit Farben** („Bau in Variante B auch gern Farben mit ein, um alles besser unterscheiden zu können“). Auf die Frage nach der Abnahme dieses Nachtrags kam diese Bauanweisung statt einer ausdrücklichen Antwort; N1 bis N11 liegen dem Bau deshalb wie hier beschrieben zugrunde und gelten bis zum Widerspruch.

Ergebnis der Prüfung V1 und drei Stellen, an denen der Bau der Abschnitte 2, 3, 5 und 6 den Vertrag genauer fassen musste.

### 11.1 V1: `map.html` als Artefakt

Geprüft an den Regeln des Artefakt-Werkzeugs. Eingebettetes Skript, eingebettetes CSS und eine Seite ohne Netzaufrufe sind erlaubt. Zwei Punkte passen nicht zu Abschnitt 4:

| Nr. | Befund | Änderung am Vertrag |
|---|---|---|
| N1 | Ein Artefakt wird beim Veröffentlichen selbst in `<!doctype>`, `<html>`, `<head>` und `<body>` eingepackt; die Datei darf diese Elemente nicht mitbringen. `map.html` braucht sie aber, damit sie sich aus dem Repo öffnen lässt. | Neuer Schalter `--fragment`: gibt die Seite ohne diese vier Elemente auf stdout aus und schreibt nichts. `/codebase-map share` lässt Claude diese Ausgabe veröffentlichen, nicht die Datei. Ersetzt in Abschnitt 7 „`map.html` als Artefakt veröffentlicht“. |
| N2 | Ein Artefakt reicht nur einen einfachen Anker durch (`#name` aus Buchstaben, Ziffern und Bindestrichen), kein `#feature=<slug>`. | Der Anker heisst `#f-<slug>`. Zeichen im Slug ausserhalb von `a–z`, `0–9` und `-` werden für den Anker durch `-` ersetzt. Ersetzt die Zeile „Adresse“ in 4.2. |
| N3 | Ein Artefakt bekommt das Design des Betrachters auch über `data-theme="dark"` oder `"light"` am Wurzelelement, nicht nur über `prefers-color-scheme`. | Die Seite definiert alle Farben als Variablen auf `:root` und berücksichtigt beide Wege. Ergänzt 4.3. |

### 11.2 Was der Bau genauer gefasst hat

| Nr. | Stelle | Festlegung |
|---|---|---|
| N4 | 5.2, `MapData` | Zusätzliches Feld `note: 'unreadable' \| 'other-stand' \| null`. Die Pane braucht es für die beiden Hinweise aus 5.1; ohne das Feld müsste sie `edges.json` beim Zeichnen ein zweites Mal lesen. |
| N5 | 6, gepunktete Kanten | Gepunktet wird nur gezeichnet, wenn die Kanten aus `edges.json` stammen (`source: 'json'`). Bei einem älteren Blueprint ohne `edges.json` bleiben alle Linien durchgezogen wie in 0.4.1, sonst sähe jede alte Karte nach dem Update unbelegt aus. |
| N6 | 3, `--check` | Verglichen wird `edges.json` ohne `commit` und `isDirty`. Beide ändern sich mit jedem Commit und würden die Prüfung sonst immer anschlagen lassen. |
| N7 | 10, Prüfung | `edges.mjs` bekommt eigene Tests (`mapper/scripts/edges.test.mjs`, `node --test`) und einen Schritt in der CI des Original-Repos. `claude plugin test` startet keine Prozesse gegen ein echtes Git-Repo. |

### 11.3 Variante B und Farben

| Nr. | Festlegung |
|---|---|
| N8 | **Farbe je Rolle:** fachlich blau, Vertrag violett, Querschnitt bernstein, für Knoten und Rahmen. Dazu je Rolle eine eigene Marke im Knoten (Punkt, Quadrat, Raute). **Farbe je Kantenart:** Build grün, Typ grau, Laufzeit magenta, HTTP orange, Querschnitt bernstein, unbelegt hellgrau. Dazu je Art ein eigenes Strichmuster. Hat eine Kante mehrere Arten, zählt die erste in der Reihenfolge Build, Typ, Laufzeit, HTTP. Die Legende ist zugleich der Filter. |
| N9 | **Kanten treten erst bei Auswahl hervor.** Ohne Auswahl sind alle Kanten blass gezeichnet; mit Auswahl sind nur die Kanten des gewählten Features sichtbar und kräftig. Das löst das Knäuel innerhalb des Rahmens „Fachlich“, das die Probe gezeigt hat. Der Graph liegt in einem eigenen Rollbereich; gezoomt wird mit den Knöpfen und mit Strg + Mausrad, damit das Mausrad allein die Seite weiter rollt. Ersetzt die Zeile „Zoom“ in 4.2. |

### 11.4 Stand des Baus

| Abschnitt | Stand |
|---|---|
| 2, 3 (`edges.json`, `--write`, `--no-mermaid`, `--check`) | gebaut und getestet im Zweig `feat/edges-json` des Original-Repos, nicht committet |
| 5, 6 (Pane liest JSON, Kantenarten, Umbruch, Detail mit Beleg) | gebaut und getestet, ebenda. Die Farben der Zeichnung sind unverändert, bis V2 beantwortet ist. |
| 4 (`map.html`, `--html`, `--fragment`) | gebaut und getestet, ebenda (`mapper/scripts/map-page.mjs`), Variante B mit Farben |
| 7 (`share`, Knopf in der Pane, Mapper-Anleitung) | gebaut und getestet. README des Original-Repos, `index-template.md` und die Versionsnummer 0.5.0 in `plugin.json` sind nachgezogen. |
| Commit, Codex-Review und Push im Original-Repo | offen, wartet auf den Nutzer |
| Übernahme in die Mod Box | nicht begonnen |

Zusätzlich aus dem Bau: **N10**, `MapData` bekommt `hasPage: boolean` (liegt `map.html` vor?), weil der Knopf „Karte teilen“ laut Abschnitt 7 nur dann erscheint. **N11**, eine Kante, deren direkter Weg einen fremden Knoten schneiden würde, läuft durch die Gassen zwischen den Zeilen und Spalten.

### 11.5 Ergebnisse der Prüfungen

| Nr. | Ergebnis |
|---|---|
| V1 | Siehe 11.1. Eingebettetes Skript ist erlaubt; Gerüst, Anker und Design brauchten N1 bis N3. Ein echtes Artefakt ist noch nicht veröffentlicht worden (A12 bleibt offen). |
| V2 | offen, braucht den Nutzer in der Desktop-App |
| V3 | `map.html` misst 28 KB mit 14 Features und 19 Kanten, 33 KB mit 30 und 54, 56 KB mit 100 und 194. Der feste Anteil (Stil und Skript) liegt bei rund 25 KB. |

| Abnahmekriterium | Nachweis am 30. November 2026 |
|---|---|
| A1 bis A3, A7, A9 | `node --test mapper/scripts/edges.test.mjs`: 13 bestanden, 0 fehlgeschlagen |
| A4 bis A6 | `claude plugin test .`: 13 bestanden, 0 fehlgeschlagen |
| A8 | Im Browser mit Beispieldaten (14 Features): bei 320, 768 und 1280 Pixeln ist die Seite nicht breiter als das Fenster, kein Name ist gekürzt, keine Konsolenfehler, nur die eigene Datei wird geladen. Kontrast gerechnet: 42 Farbpaare in hell und dunkel, keines unter der Grenze (knappstes 5,22 zu 4,5). |
| A10 | offen bis zur Übernahme in die Box |
| A11, A12 | offen, brauchen den Nutzer |

### 11.6 Nachtrag 2: aus dem Codex-Review des Commits `39ef7d7` (30. November 2026)

Das Review (gpt-6.2-sol) hat 14 Befunde geliefert; der Nutzer hat entschieden, sie vor dem Push zu beheben („Ja, beheben“). Wo die Korrektur den Vertrag genauer fasst oder von ihm abweicht, steht es hier.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N12 | `edges.json` wird im Pane **streng** gelesen. Ein einziger Eintrag ausserhalb von Schema 1 (fehlendes Feld, unbekannte Rolle, unbekannte oder leere Art, `via` oder `proof` vom falschen Typ) macht die ganze Datei unlesbar: Rückfall auf Mermaid mit dem Hinweis „unlesbar“. Vorher fielen schiefe Einträge still heraus, und eine fehlende Kante sieht aus wie „keine Abhängigkeit“. | 5.1 |
| N13 | Liegt `edges.json` vor, lässt sich aber nicht lesen (Zugriff verweigert), gilt dasselbe wie bei N12. „Fehlt“ heisst nur noch: die Datei gibt es nicht. | 5.1 |
| N14 | Nur eine gezeichnete Kante verdrängt einen Link aus `### Intern`. Neben einer reinen Querschnitt-Kante desselben Paars bleibt der Link als unbelegte Kante stehen (gepunktet), `deps` behält die Abhängigkeit. | 5.1, 6 |
| N15 | Anker in `map.html`: `f-<slug>`, Gross und Klein bleiben, andere Zeichen als Buchstaben, Ziffern und Bindestrich werden zum Bindestrich. Fallen zwei Slugs auf denselben Anker, bekommt der spätere `-2`, `-3` … angehängt. | 4.2 |
| N16 | Jede Art hat in `map.html` einen eigenen Strich: `build` durchgezogen, `type` lang gestrichelt (`14 4`), `runtime` `6 4`, `http` `8 3 2 3`, `cross` `2 4`. Vorher teilten sich `build` und `type` den durchgezogenen Strich und waren ohne Farbe nicht zu unterscheiden. | 4.3 |
| N17 | Schreiben: `edges.json` und `map.html` entstehen in zufällig benannten, exklusiv angelegten Nachbardateien und werden erst umbenannt, wenn beide vollständig sind; scheitert eine, bleibt keine ersetzt. Geschrieben wird nur in einen Blueprint-Ordner, der nach Auflösen von Symlinks im Repo liegt, nie auf einen Ordner. | 3 |
| N18 | `--check` meldet zusätzlich „map.html passt nicht zu edges.json“, wenn die Seite nicht aus der daneben liegenden `edges.json` stammt. | 3 |
| N19 | Lesen: ein Feature-Slug ist ein Dateiname ohne Pfad (`[A-Za-z0-9][A-Za-z0-9._-]*`, kein `..`), sonst endet der Lauf mit 2. Symlinks werden übergangen und gemeldet. Ein leerer Abschnitt `## Features` endet mit 2, statt die nächste Link-Tabelle zur Feature-Liste zu machen. Dateinamen kommen roh von git (`-z`), Namen mit Umlauten zählen mit. | 2.2, 3 |
| N20 | `isDirty` ist auch bei einer Quelldatei in einem neuen, noch nicht verfolgten Ordner `true`, und vorsichtshalber `true`, wenn `git status` scheitert. Sortiert wird nach Zeichencode, nicht nach der Sprache des Rechners. | 2.2 |
| N21 | Teilen als Artefakt (Schritt 8 der Anleitung): erst das Fragment erzeugen, dann **genau diese Datei** auf Privates und Geheimnisse prüfen, dann unverändert veröffentlichen. Vorher wurde `INDEX.md` und die abgelegte `edges.json` geprüft, veröffentlicht aber ein frisch errechnetes Fragment. | 7 |
| N22 | Im Pane stehen `via` und Beleg in einem Code-Abschnitt, dessen Zaun länger ist als jede Backtick-Folge im Text; Zeilenumbrüche werden zu Leerzeichen. Ein Beleg kann so kein Markdown mehr werden. | 6 |

Nachweis nach den Korrekturen, im Upstream-Repo, dieselben drei Befehle wie in der CI:

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden, mit den bekannten Hinweisen (Marketplace-Manifest, Hooks-Modul) |
| `claude plugin test .` | 17 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 25 bestanden, 0 fehlgeschlagen, 0 übersprungen |

Nicht durch einen Test gedeckt: das Skript der Seite wird geparst, aber nicht in einem Browser ausgeführt (Suche, Filter, Zoom, Auswahl bleiben eine Prüfung von Hand, A8).

### 11.7 Nachtrag 3: aus dem zweiten Codex-Review, Commit `84bb1cf` (30. November 2026)

Das Review (gpt-6.1-sol) hat sechs Befunde geliefert; der Nutzer hat entschieden: „Beheben und danach drittes Review“. Behoben sind 1 bis 5; Befund 6 (das Skript der Seite läuft in keinem Test) bleibt die oben genannte Lücke.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N23 | Geschrieben wird nicht in einen Blueprint-Ordner, zu dem unterhalb des Repo-Stamms ein Symlink führt (Ende mit 2). Quelldateien hinter einem verlinkten Ordner werden nicht gelesen; unter Windows gilt das auch für Junctions. Ergänzt N17 und N19. | 3 |
| N24 | Der Kopf von `edges.json` gehört zum Schema: fehlt `generator`, `isDirty`, `lang`, `unassigned` oder `doubled`, hat eines den falschen Typ oder ist eine Grenze überschritten (`via` über 5, `unassigned` / `doubled` über 200, `fileCount` keine ganze Zahl ab 0), ist die Datei unlesbar. Ergänzt N12. | 5.1 |
| N25 | Scheitert das Umbenennen einer Ausgabe, nachdem eine andere schon ersetzt ist, kommt die ersetzte aus einer vorher angelegten Kopie zurück; ein Ziel, das es vorher nicht gab, wird wieder entfernt. Gelingt auch das nicht, nennt die Fehlermeldung die Datei und die Kopie (`.bak`) bleibt liegen. Das Schreiben liegt in `mapper/scripts/write-outputs.mjs`. Ergänzt N17. | 3 |
| N26 | In der Feature-Tabelle endet jede Zeile, deren Link in der dritten Spalte nicht `./<slug>.md` mit gültigem Slug ist, mit 2. Vorher fiel eine Zeile mit Leerzeichen im Link still heraus. Ein INDEX ohne `## Features` wird weiter als Ganzes durchsucht; dort werden fremde Links übergangen. Ergänzt N19. | 2.2 |
| N27 | Scheitert im Pane schon die Abfrage, ob `edges.json` existiert, gilt die Datei als unlesbar. Fehlend ist nur, was sicher nicht da ist. Ergänzt N13. | 5.1 |

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden, mit den bekannten Hinweisen |
| `claude plugin test .` | 19 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 32 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows; die Symlink-Tests liefen dort über Junctions) |

### 11.8 Nachtrag 4: aus dem dritten Codex-Review, Commit `d08ae80` (30. November 2026)

Das Review (gpt-6.1-sol) hat keinen hohen, drei mittlere und drei niedrige Befunde geliefert; der Nutzer hat entschieden: „Ja, beheben“. Alle sechs sind behoben.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N28 | Im Abschnitt `## Features` ist jede Tabellenzeile ausser Kopf und Trennlinie ein Feature. Fehlt ihr der Link `./<slug>.md` in der dritten Spalte (kein Link, abgeschnittener Link, zu wenige Spalten), endet der Lauf mit 2. Schärft N26. | 2.2 |
| N29 | Scheitert im Pane die Abfrage, ob `edges.json` existiert, gilt die Datei als unlesbar, auch wenn ein Leseversuch danach gelänge; es wird dann nicht gelesen. Schärft N27. | 5.1 |
| N30 | Die Dateiliste von git wird vor der Auswertung nach Zeichencode sortiert. Welcher Beleg zu einer Kante gehört, hängt damit nicht davon ab, ob eine Datei schon im Index von git steht. | 2.2 |
| N31 | Eine Zwischendatei oder Kopie, die nur halb geschrieben werden konnte, wird wieder entfernt. Liegen bleibt nach einem Fehler nur die Kopie eines Ziels, das sich nicht zurücksetzen liess (N25). | 3 |
| N32 | Die Ausgabe von `git status` wird roh ausgewertet, nicht getrimmt: der Zustand eines Eintrags kann mit einem Leerzeichen beginnen. | 2.2 |

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden, mit den bekannten Hinweisen |
| `claude plugin test .` | 20 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 37 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows) |

Gegenprobe zu Befund 6: ohne die Prüfung der Ordner über einer Datei und ohne die Sortierung werden genau die zwei dafür geschriebenen Tests rot (35 bestanden, 2 fehlgeschlagen).

Berichtigung: Die Zeile „bestanden, mit den bekannten Hinweisen“ stimmte für 11.7 und 11.8 nicht ganz. Seit dem Commit `d08ae80` meldete die Validierung einen **neuen** Typhinweis (`hooks/blueprint.ts`, TS2322), der erst im vierten Review auffiel. Er ist mit Nachtrag 5 behoben.

### 11.9 Nachtrag 5: aus dem vierten Codex-Review, Commit `16cb250` (30. November 2026)

Das Review (gpt-6.1-sol) hat keinen hohen, drei mittlere und einen niedrigen Befund geliefert; der Nutzer hat entschieden: „Ja, beheben“. Alle vier und der Typhinweis sind behoben.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N33 | Im Pane ergibt ein leerer Eintrag in `via` (oder ein leerer Beleg) keinen Code-Abschnitt; er fällt aus der Aufzählung heraus. Zwei nackte Zäune hintereinander hätten den nächsten Eintrag aus dem Code befreit. Ergänzt N22. | 6 |
| N34 | Feature-Tabelle: eine Tabellenzeile ist jede Zeile, die nach Leerraum mit `\|` beginnt, auch eine eingerückte. Verlangt sind ein Name, eine Kurzbeschreibung und eine dritte, mit `\|` abgeschlossene Zelle mit einem ganzen Markdown-Link `[Text](./<slug>.md)`. Alles andere endet im Abschnitt `## Features` mit 2. Ersetzt die Zeilenerkennung aus N26 und N28. | 2.2 |
| N35 | `--check` prüft die abgelegte `edges.json` zuerst gegen Schema 1, so streng wie das Pane (`mapper/scripts/edges-schema.mjs`), und meldet „edges.json entspricht nicht Schema 1: …“. Erst danach folgt der Vergleich des Stands ohne `commit` und `isDirty`. Eine doppelt genannte Art ist in Pane und Skript ein Schemafehler. | 3, 5.1 |
| N36 | Lässt sich eine eigene Zwischendatei oder Kopie nach drei Versuchen nicht löschen, wird sie genannt: nach gelungenem Schreiben als Warnung des Laufs, nach einem Fehler in der Fehlermeldung. Ergänzt N31. | 3 |

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; 3 Typhinweise in `hooks/register.tsx` (TS2345, Zeilen 99 bis 102), dieselben drei wie auf `main`; 1 Hinweis des Plugin-Verzeichnisses (Marketplace-Manifest). Kein Hinweis mehr in `hooks/blueprint.ts`. |
| `claude plugin test .` | 22 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 44 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows) |

### 11.10 Nachtrag 6: aus dem fünften Codex-Review, Commit `0fda185` (30. November 2026)

Das Review (gpt-6.1-sol) hat keinen hohen, einen mittleren und zwei niedrige Befunde geliefert; der Nutzer hat entschieden: „Ja, beheben“, bei Befund 3 durch Anpassen des Vertrags statt des Codes.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N37 | Auch das Pane liest eingerückte Zeilen der Feature-Tabelle. Skript und Pane sehen bei eingerücktem INDEX dieselben Features. Ergänzt N34. | 5.1 |
| N38 | Mit `--json` gehen die Warnungen des Laufs auf stderr, bevor er endet; stdout bleibt reines JSON in der alten Form. Ergänzt N36. | 3 |
| N39 | **Berichtigung zu N34:** Die Kurzbeschreibung eines Features darf leer sein, wie in 0.4.1. Verlangt ist die Zelle, nicht ihr Inhalt. Skript und Pane nehmen eine solche Zeile an (`summary: ""`). | 2.2 |

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum Marketplace-Manifest |
| `claude plugin test .` | 23 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 46 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows) |

### 11.11 Nachtrag 7: aus dem sechsten Codex-Review, Commit `9228ec9` (30. November 2026)

Das Review (gpt-6.1-sol) hat keinen hohen und zwei mittlere Befunde geliefert; der Nutzer hat entschieden: „Ja, beheben“.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N40 | Das Ziel des Links in der Feature-Tabelle gilt genau so, wie es dasteht: `[b]( ./b.md )` mit Leerzeichen in der Klammer ist kein Feature-Link und endet im Abschnitt `## Features` mit 2. Das Pane liest eine solche Zeile ebenfalls nicht. Schärft N34. | 2.2 |
| N41 | Ein Ziel (`edges.json`, `map.html`), das ein Symlink ist, wird nicht ersetzt, auch wenn der Link ins Leere zeigt: Ende mit 2, nichts geschrieben. Ergänzt N23 und N25. | 3 |

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum Marketplace-Manifest |
| `claude plugin test .` | 23 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 48 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows) |

Weiter nicht durch einen Test gedeckt (aus Nachtrag 6): dass genau die Warnung über eine nicht aufgeräumte Hilfsdatei mit `--json` auf stderr erscheint. Geprüft ist der Weg mit einer anderen Warnung (unbekanntes Feature in der Zuordnung) und die Rückgabe von `writeOutputs` für sich.

---

## 12. Nicht Teil dieses Vertrags

- Weitere Sprachen für die Kantenerkennung (Rust, PHP, Kotlin-Formen).
- Klickbare Knoten in der Pane.
- Live-Markierung in `map.html`.
- Das Aufräumen der Mods aus der Bestandsaufnahme vom 30. November 2026 (Next Steps, Savvy Progress, alter Skill `codebase-mapper`, Upstream-Rückstände).
