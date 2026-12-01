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

### 11.12 Nachtrag 8: aus dem Lauf auf einem echten Repo (BurgCloud, 30. November 2026)

**Status: abgenommen am 30. November 2026.** Stand im Upstream: Zweig `fix/real-repo-findings`.

Der Lauf auf der BurgCloud (26 Features, 287 Quelldateien, Commit `89c0429`) hat vier Befunde geliefert; der Nutzer hat entschieden: „Ja, beheben“.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N42 | Ein Name zählt nur als Nutzung, wenn er im Code steht. Der Inhalt von Zeichenketten zählt nicht (`"Document" => "Dokument"`, eine Logmeldung, `console.debug('ChatHub …')`). Was in einer Zeichenkette Code ist, zählt weiter: `{…}` in `$"…"` und `f"…"`, `${…}` in JavaScript-Vorlagen und in Kotlin. Deklarationen, Routen und HTTP-Kanten lesen wie bisher. | 2.3 |
| N43 | In Razor (`.razor`, `.cshtml`) bleiben Zeichenketten stehen, weil Attributwerte dort oft Code sind (`TItem="Document"`). Leer wird der Fliesstext hinter `@:`; `@`-Ausdrücke darin zählen. | 2.3 |
| N44 | Ein Bezeichner endet nicht vor einem Buchstaben ausserhalb von ASCII: `Papierkorb` in `Papierkorbübersicht` ist keine Nutzung. | 2.3 |
| N45 | Keine Quelldateien sind zusätzlich: alles unter `wwwroot/lib/`, `bower_components/`, `third_party/` (auch `third-party`, `thirdparty`) und jede Datei `*.min.js`, `*.min.mjs`, `*.min.cjs`. Sie erscheinen weder unter „ohne Zuordnung“ noch als Start einer Kante, auch wenn ein Glob der Zuordnung sie träfe. | 2.2 |
| N46 | Ohne `--index` gilt `docs/blueprints/INDEX.md` in der Schreibweise, in der der Ordner im Repo liegt (etwa `Docs/blueprints`). Je Ebene gewinnt der genaue Name, sonst der eine Eintrag, der sich nur in Gross und Klein unterscheidet; bei mehreren bleibt es beim genauen Namen. Das Pane sucht ebenso, sobald es `docs/blueprints/INDEX.md` nicht findet. Geschrieben wird in den gefundenen Ordner. | 2.1, 3, 6 |
| N47 | Ein langer Feature-Name im Knoten von `map.html` bricht auf zwei Zeilen um, statt nach einer gekürzt zu werden; alle Knoten sind dafür 62 statt 46 px hoch. Vom Nutzer aus zwei Varianten gewählt (A, zweizeilig; B wäre ein breiterer Knoten gewesen). Ein Wort, das länger ist als die Zeile, bricht im Wort; wo der Browser deutsche Silbentrennung hat, an einer Silbe. | 4 |

Grenzen, die bleiben:

- N42 liest mit Mustern, nicht mit einem Parser. Ein einzelnes Anführungszeichen ausserhalb einer Zeichenkette (in einem regulären Ausdruck, in JSX-Text) kann den Rest der Zeile als Zeichenkette gelten lassen; dann fehlt eine Kante, es entsteht keine falsche.
- N43: ein Typname in einer C#-Zeichenkette innerhalb einer Ansicht (`ViewData["Title"] = "Document"`) zählt dort weiter als Nutzung.
- N46: der Hinweistext des Pane für ein Feature nennt weiter `docs/blueprints/<slug>.md`, auch wenn der Ordner anders geschrieben ist.

Gegenprobe auf demselben Klon der BurgCloud, alte Fassung (`main`, `f29cc8a`) gegen neue:

| Messgrösse | vorher | nachher |
|---|---|---|
| Kanten | 125 | 118 |
| Kanten, deren Beleg nur in einer Zeichenkette oder in Fliesstext steht | 7 | 0 |
| neue Kanten | – | 0 |
| Kanten mit kürzerer `via`-Liste (Namen nur aus Zeichenketten) | – | 6 |
| Dateien ohne Zuordnung | 8 (davon 4 unter `wwwroot/lib`) | 4 |

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum fehlenden Icon |
| `claude plugin test .` | 25 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 57 bestanden, 0 fehlgeschlagen (unter Windows) |

Im Browser auf der Karte der BurgCloud bei 1280 und 320 px: 26 Knoten, kein Name abgeschnitten, kein Überlauf, keine Konsolenfehler.

Von den acht neuen Skripttests zu N42 bis N46 scheitern sieben an der alten Fassung. Der achte (Ordner `Docs/blueprints`) besteht unter Windows auch dort, weil das Dateisystem Gross und Klein nicht unterscheidet; er greift erst in der CI unter Ubuntu.

Berichtigung: die erste Grenze oben („es entsteht keine falsche“) hat für die Fassung des Commits `9cd23ed` nicht gestimmt; ein Anführungszeichen in einem regulären Ausdruck konnte dort eine falsche Kante erzeugen (Befund 6 in Nachtrag 9). Die Grenze gilt in der Fassung von Nachtrag 9, mit der dort genannten Ausnahme.

### 11.13 Nachtrag 9: aus dem Codex-Review des Commits `9cd23ed` (30. November 2026)

**Status: abgenommen am 30. November 2026.** Stand im Upstream: Zweig `fix/real-repo-findings`.

Das Review (gpt-6.1-sol) hat keinen hohen und neun mittlere Befunde geliefert; der Nutzer hat entschieden: „Ja, beheben“.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N48 | Was als Code gilt, liest ein eigener Abtaster (`mapper/scripts/code-only.mjs`) statt eines Musters je Sprache. Er zählt die Klammertiefe eines Ausdrucks in einer Zeichenkette und liest darin wieder Zeichenketten und Kommentare. Länge und Zeilen des Textes bleiben gleich. Ersetzt die Umsetzung von N42, nicht ihre Festlegung. | 2.3 |
| N49 | Wörtlich und kein Code sind: `{{…}}` in `$"…"` und `f"…"`, `\${…}` in JavaScript und Kotlin. Bei `$$"""…"""` öffnen erst so viele Klammern wie Dollarzeichen. Eine C#-Rohzeichenkette endet erst mit so vielen Anführungszeichen, wie sie begonnen hat. | 2.3 |
| N50 | Python: jede Zeichenkette zählt nicht, mit und ohne Präfix, auch über drei Anführungszeichen (Docstrings). In einem Ausdruck `{x:#x}` ist `#` kein Kommentar. | 2.3 |
| N51 | Eine Zeichenkette, die in ihrer Zeile nicht endet, gilt bis zum Zeilenende; die nächste Zeile ist wieder Code. In JavaScript und Python setzt `\` am Zeilenende sie fort. | 2.3 |
| N52 | JavaScript: nach `( , = : [ ! & | ? { ; + - * % ~ ^`, am Dateianfang und nach `return`, `typeof`, `case`, `in`, `of`, `void`, `delete`, `throw`, `yield`, `await`, `do`, `else` beginnt mit `/` ein regulärer Ausdruck; sein Inhalt zählt nicht. Sonst ist `/` eine Division. | 2.3 |
| N53 | Hinter `@:` ist `@@` ein wörtliches `@` und kein Ausdruck. Ergänzt N43. | 2.3 |
| N54 | Das Pane löst auch den Namen der INDEX-Datei auf (etwa `index.md`), wie das Skript, und hält sie nicht für ein Feature. Ergänzt N46. | 6 |

Grenzen, die bleiben:

- N52 ist eine Regel, kein Parser: ein regulärer Ausdruck direkt nach `)`, `]`, `}` oder einem Namen (`if (x) /"/.test(s)`) wird als Division gelesen. Enthält er ein Anführungszeichen, kann in dieser Zeile eine falsche Kante entstehen. Über die Zeile hinaus wirkt es nicht (N51).
- Ein Ausdruck `{…}` in einer einzeiligen Zeichenkette, der über das Zeilenende geht (C# ab 11), wird ab der nächsten Zeile als gewöhnlicher Code gelesen.
- N43 bleibt: in Razor zählen Zeichenketten weiter.

Gegenprobe auf demselben Klon der BurgCloud, Fassung des Commits `9cd23ed` gegen diese:

| Messgrösse | `9cd23ed` | jetzt |
|---|---|---|
| Kanten | 118 | 116 |
| neue Kanten | – | 0 |
| weggefallen | – | 2, beide aus dem Docstring von `scripts/lokal-office-probe.py` (Zeilen 8 und 17) |
| übrige Kanten mit geändertem Beleg oder geänderter `via`-Liste | – | 0 |

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum fehlenden Icon |
| `claude plugin test .` | 26 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 68 bestanden, 0 fehlgeschlagen (unter Windows) |

Je Befund des Reviews steht ein Test mit dem dort genannten Fall. Nicht gedeckt: Kotlin-Rohzeichenketten und Zeichenketten in Go mit `\` am Zeilenende.

### 11.14 Nachtrag 10: aus dem Codex-Review des Commits `6d4bc9b` (30. November 2026)

**Status: abgenommen am 30. November 2026.** Stand im Upstream: Zweig `fix/real-repo-findings`.

Das Review (gpt-6.1-sol) hat keinen hohen und sechs mittlere Befunde geliefert; der Nutzer hat entschieden: „Alle sechs“.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N55 | Der Abtaster liest einen Namen ganz: Buchstaben jeder Schrift, Ziffern und `_`; in JavaScript, Java und Kotlin gehört `$` dazu. `$return` ist nicht `return`, `Papierkorbübersicht` nicht `Papierkorb`. Schärft N44 und N52. | 2.3 |
| N56 | In `{…}` einer `$"…"`- oder `f"…"`-Zeichenkette ist alles ab dem ersten `:` ausserhalb von Klammern die Formatangabe und zählt nicht (`{count:N2}`, `{x:#x}`). Ein Ausdruck in der Formatangabe (`{x:{width}}`) zählt. `::` beginnt keine Formatangabe. Ersetzt den zweiten Satz von N50. | 2.3 |
| N57 | Python: `\N{…}` ist ein benanntes Zeichen und kein Ausdruck. In einer Rohzeichenkette (`rf"…"`) schützt `\` nur das Anführungszeichen; `\{` öffnet weiter einen Ausdruck. Ein `#` in einem Ausdruck ist ein Kommentar, wenn die Zeichenkette über mehrere Zeilen gehen darf (ab Python 3.12), in einer einzeiligen nicht. | 2.3 |
| N58 | Razor: `@:` leitet nur am Anfang einer Zeile Text ein. Ein Ausdruck dahinter ist `@(…)` mit zueinander passenden Klammern oder `@Name`, gefolgt von `.Name`, `(…)` und `[…]`. Schärft N43 und N53. | 2.3 |
| N59 | Eine Folge von `{{` wird in einem Schritt gelesen; die Laufzeit wächst mit der Länge des Textes, nicht mit ihrem Quadrat. | 2.3 |

Grenzen, die bleiben: die aus Nachtrag 9. Dazu: Klammern in einer Zeichenkette innerhalb eines Razor-Ausdrucks (`@(F(")"))`) zählen beim Abgleich der Klammern mit.

Gegenprobe auf demselben Klon der BurgCloud, Fassung des Commits `6d4bc9b` gegen diese: 116 Kanten vorher und nachher, keine neue, keine weggefallen, kein geänderter Beleg.

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum fehlenden Icon |
| `claude plugin test .` | 26 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 73 bestanden, 0 fehlgeschlagen (unter Windows) |

Je Befund des Reviews steht ein Test mit dem dort genannten Fall; der zu N59 liest 200.000 Klammerpaare und verlangt weniger als 2 Sekunden.

### 11.15 Nachtrag 11: aus dem Codex-Review des Commits `aa63db2` (30. November 2026)

**Status: abgenommen am 30. November 2026.** Stand im Upstream: Zweig `fix/real-repo-findings`.

Das Review (gpt-6.1-sol) hat keinen hohen, sechs mittlere und einen niedrigen Befund geliefert; der Nutzer hat entschieden: beheben wie empfohlen, alle ausser Befund 6.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N60 | Der INDEX, den das Skript ohne `--index` selbst findet, muss im Repo liegen. Führt `docs`, `blueprints` oder `INDEX.md` als Symlink hinaus, endet der Lauf mit 2 und liest nichts. Mit `--index` bleibt ein INDEX ausserhalb lesbar wie bisher; geschrieben wird dort weiterhin nicht (N23). Ergänzt N46. | 2.1, 3 |
| N61 | Die Laufzeit des Abtasters wächst mit der Länge des Textes, auch bei vielen regulären Ausdrücken in einer Zeile und bei vielen Klammern ohne Gegenstück hinter `@:`. Ergänzt N59. | 2.3 |
| N62 | Ausdrücke in Zeichenketten werden bis 100 Ebenen tief gelesen. Darüber gilt der Ausdruck als Text der Zeichenkette; der Lauf endet ohne Absturz. | 2.3 |
| N63 | Python: fehlt bei `\N{` die schliessende Klammer in der Zeile, gelten nur die zwei Zeichen `\N` als Maskierung. Die Regel aus N51 gilt auch hier. Schärft N57. | 2.3 |
| N64 | Das Pane hält nur den einen Eintrag für den INDEX, unter dem es ihn gelesen hat. Liegen `INDEX.md` und ein Feature `index.md` nebeneinander, bleibt das Feature mit seinen Dateien. Schärft N54. | 6 |

Grenzen, die bleiben: die aus den Nachträgen 9 und 10. Dazu:

- Befund 6 des Reviews, nicht behoben: eine Zeile, die innerhalb einer mehrzeiligen C#-Zeichenkette in einer Razor-Datei mit `@:` beginnt, gilt als Textzeile; ein Name darin zählt dann nicht. Sie zu erkennen hiesse, Razor-Dateien ganz abzutasten, was N43 ausschliesst.
- N62: jenseits von 100 Ebenen ist nicht festgelegt, was als Code gilt.

Gegenprobe auf demselben Klon der BurgCloud, Fassung des Commits `aa63db2` gegen diese: 116 Kanten vorher und nachher, keine neue, keine weggefallen, kein geänderter Beleg.

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum fehlenden Icon |
| `claude plugin test .` | 27 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 77 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows) |

Je behobenem Befund steht ein Test: N60 mit einer Junction aus dem Repo hinaus, N61 mit 300.000 regulären Ausdrücken in einer Zeile und 100.000 offenen Klammern (je unter 3 Sekunden), N62 mit 1.500 Ebenen.

### 11.16 Nachtrag 12: aus dem Codex-Review des Commits `51b8b2c` (30. November 2026)

**Status: abgenommen am 30. November 2026.** Stand im Upstream: Zweig `fix/real-repo-findings`.

Das Review (gpt-6.1-sol) hat keinen hohen, vier mittlere und zwei niedrige Befunde geliefert; der Nutzer hat entschieden: „Ja, beheben“.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N65 | Eine Folge von `$` ohne Zeichenkette dahinter (C#) wird in einem Schritt gelesen. Ergänzt N61. | 2.3 |
| N66 | Python: auch eine Rohzeichenkette (`r"…"`, `rf"…"`, `rb"…"`) geht hinter `\` am Zeilenende in der nächsten Zeile weiter. Ergänzt N51 und N57. | 2.3 |
| N67 | Python: `\N{…}` ist auch in einer Formatangabe ein benanntes Zeichen (`{value:\N{SNOWMAN}}`); in einer Rohzeichenkette bleibt es dort ein Ausdruck. Ergänzt N56 und N57. | 2.3 |
| N68 | Kotlin: Blockkommentare dürfen ineinander liegen; der äussere endet mit seinem eigenen `*/`. In den übrigen Sprachen endet ein Blockkommentar am ersten `*/`. | 2.3 |
| N69 | Ein Zeichen in Hochkommas ausserhalb der Grundebene (`'😀'`) ist ein Zeichen. | 2.3 |
| N70 | Die Suche nach dem INDEX sieht hinter einem Symlink nicht nach, auch nicht in die Liste eines Ordners: ab dem Symlink gelten die genauen Namen `blueprints` und `INDEX.md`. Gesucht wird nur ohne `--index`. Schärft N60. | 2.1 |

Folge von N70: liegt hinter einem Symlink `docs` ein Ordner in anderer Schreibweise (`Blueprints`), endet der Lauf auf einem Dateisystem, das Gross und Klein unterscheidet, mit „INDEX nicht gefunden“, sonst mit „liegt nicht im Repo“. Beide Male mit 2 und ohne Ausgabe.

Grenzen, die bleiben: die aus den Nachträgen 9 bis 11.

Gegenprobe auf demselben Klon der BurgCloud, Fassung des Commits `51b8b2c` gegen diese: 116 Kanten vorher und nachher, keine neue, keine weggefallen, kein geänderter Beleg.

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum fehlenden Icon |
| `claude plugin test .` | 27 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 82 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows) |

Je Befund des Reviews steht ein Test mit dem dort genannten Fall; der zu N65 liest 400.000 Dollarzeichen und verlangt weniger als 3 Sekunden, der zu N70 legt den Ordner hinter der Junction als `Blueprints` an.

### 11.17 Nachtrag 13: aus dem Codex-Review des Commits `c8d2909` (30. November 2026)

**Status: abgenommen am 30. November 2026.** Stand im Upstream: Zweig `fix/real-repo-findings`.

Das Review (gpt-6.1-sol) hat keinen hohen, zwei mittlere und einen niedrigen Befund geliefert; der Nutzer hat entschieden: Befund 3 beheben, 1 und 2 als Grenzen.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N71 | Ob ein Pfad im Repo liegt, entscheidet der relative Weg vom Repo zu ihm (führt nicht nach oben, nicht auf ein anderes Laufwerk), nicht der Anfang des Pfadtextes. Ein Repo im Wurzelordner eines Laufwerks (`X:\`, `/`) gilt damit als das, was es ist. Gilt für die Prüfung aus N60 und für die vor dem Schreiben (N23); die zweite hatte denselben Fehler schon auf `main`. | 2.1, 3 |

Grenzen, die neu dazukommen (Befunde 1 und 2, nicht behoben):

- C#: doppelte Klammern in einer Formatangabe (`$"{value:{{Document}}}"`) gelten als Ausdruck; ein Name darin zählt als Nutzung.
- Python: eine Formatangabe, die hinter `\` am Zeilenende in der nächsten Zeile weitergeht, gilt dort als Code. `\\N{…}` in einer Formatangabe wird als benanntes Zeichen gelesen, obwohl es ein maskierter Rückstrich vor einem Ausdruck ist.

Die übrigen Grenzen aus den Nachträgen 9 bis 11 bleiben.

Gegenprobe auf demselben Klon der BurgCloud: die JSON-Ausgabe ist Byte für Byte dieselbe wie mit dem Commit `c8d2909`; ein Lauf mit `--html` endet mit 0.

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum fehlenden Icon |
| `claude plugin test .` | 27 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 85 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows) |

Die drei neuen Tests prüfen die Regel mit Windows- und mit Unix-Pfaden (`path.win32`, `path.posix`), gleich auf welchem System sie laufen. Nicht geprüft: ein echter Lauf des Skripts auf einem Repo in einer Laufwerkswurzel.

### 11.18 Nachtrag 14: aus dem Codex-Review des Commits `bd76471` (30. November 2026)

**Status: abgenommen am 30. November 2026.** Stand im Upstream: Zweig `fix/real-repo-findings`.

Das Review (gpt-6.1-sol) hat einen mittleren Befund geliefert; der Nutzer hat entschieden: „Ja, beheben“.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N72 | Ersetzt die Regel in N71: ein Pfad liegt im Repo, wenn er der Repo-Ordner selbst ist oder mit ihm und einem Trennzeichen beginnt. Verglichen werden die aufgelösten Pfade genau, auch in Gross und Klein: `X:\work\REPO` liegt nicht in `X:\work\repo` (Windows kann beide nebeneinander haben). Ein Repo-Ordner, der schon auf dem Trennzeichen endet (`X:\`, `/`), bekommt kein zweites. | 2.1, 3 |

Berichtigung zu N71: der Vergleich über den relativen Weg hat unter Windows Gross und Klein nicht unterschieden und damit einen Nachbarordner in anderer Schreibweise für das Repo gehalten. Die Prüfung auf `main` hatte diese Lücke nicht; sie war mit dem Commit `bd76471` hineingekommen und ist nie gepusht worden.

Gegenprobe auf demselben Klon der BurgCloud: die JSON-Ausgabe ist Byte für Byte dieselbe wie mit dem Commit `bd76471`; ein Lauf mit `--html` endet mit 0.

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum fehlenden Icon |
| `claude plugin test .` | 27 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 86 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows) |

Vier Tests prüfen die Regel mit beiden Trennzeichen, darunter der Nachbarordner in anderer Schreibweise. Nicht geprüft: ein echter Lauf auf einem Ordner mit eingeschalteter Unterscheidung von Gross und Klein und auf einem Repo in einer Laufwerkswurzel.

### 11.19 Nachtrag 15: aus dem Codex-Review des Commits `7baa252` (30. November 2026)

**Status: abgenommen am 30. November 2026.** Stand im Upstream: Zweig `fix/real-repo-findings`.

Das Review (gpt-6.2-sol) hat einen mittleren und zwei niedrige Befunde geliefert, alle für ein Repo in einer Laufwerkswurzel; der Nutzer hat entschieden: „Ja, beheben“.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N73 | Der Blueprint-Ordner ist der Ordner der INDEX-Datei, auch wenn sie in der Wurzel des Dateisystems liegt (`/INDEX.md` gehört zu `/`). Er ist nie der leere Pfad, also nie der Ordner, aus dem das Skript aufgerufen wurde. | 3 |
| N74 | `--check` nimmt als Beleg für einen Bezeichner jede Textdatei des Repos ausser denen im Blueprint-Ordner. Was dazugehört, entscheidet der Pfad relativ zum Repo an einer Ordnergrenze: `docs/blueprints-notes/` gehört nicht dazu. Ist der Blueprint-Ordner das Repo selbst, gehören die Dateien direkt in der Wurzel dazu. | 5 |
| N75 | Vor dem Vergleich aus N72 werden beide Pfade so aufgelöst, wie das Dateisystem sie schreibt (`realpathSync.native`): `x:\repo` und `X:\repo` sind dasselbe Laufwerk. Der Vergleich selbst bleibt genau. | 2.1, 3 |

Folge von N74: bisher galt jeder Pfad, der mit `docs/blueprints` beginnt, als Blueprint, also auch `docs/blueprints-notes/`. Ein Bezeichner, der nur dort steht, gilt jetzt als im Repo vorhanden.

Gegenprobe auf demselben Klon der BurgCloud: die JSON-Ausgabe ist Byte für Byte dieselbe wie mit dem Commit `7baa252`; ein Lauf mit `--html` endet mit 0; `--check` meldet dieselben Befunde zu Pfaden und Bezeichnern wie die Fassung von `main`.

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum fehlenden Icon |
| `claude plugin test .` | 27 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 90 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows) |

Vier neue Tests: INDEX in der Repo-Wurzel bei Aufruf aus einem anderen Ordner, ein Bezeichner nur im Blueprint, ein Nachbarordner mit gleichem Anfang, der Laufwerksbuchstabe in anderer Schreibweise (nur unter Windows, in der CI unter Ubuntu übersprungen). Nicht geprüft und hier nicht prüfbar: ein echter Lauf auf einem Repo in der Wurzel eines Laufwerks oder des Dateisystems; N73 ist dort nur durch die Regel von `dirname` gedeckt.

### 11.20 Nachtrag 16: aus dem Codex-Review des Commits `14c2fb1` (30. November 2026)

**Status: abgenommen am 30. November 2026.** Stand im Upstream: Zweig `fix/real-repo-findings`.

Das Review (gpt-6.2-sol) hat einen hohen, zwei mittlere und zwei niedrige Befunde geliefert; der Nutzer hat entschieden: beheben wie empfohlen, alle ausser dem letzten.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N76 | Geschrieben wird nur, wenn sich der Blueprint-Ordner als Pfad unterhalb des Repos schreiben lässt, so wie beide angegeben wurden. Geht das nicht (etwa `--index \\?\C:\…` gegen ein Repo `c:\…`), endet der Lauf mit 2 und schreibt nichts: die Prüfung auf Symlinks (N23) geht diesen Pfad Teil für Teil ab und hätte sonst nichts abzugehen. Ergänzt N72 und N75. | 3 |
| N77 | Welche Dateien zum Blueprint-Ordner gehören (N74), bestimmt der Pfad, wie das Dateisystem ihn schreibt: `--index DOCS/BLUEPRINTS/INDEX.md` meint unter Windows denselben Ordner wie `docs/blueprints`. | 5 |
| N78 | `--check`: eine Datei im Blueprint-Ordner belegt einen Bezeichner auch nicht mit ihrem Namen. Schärft N74. | 5 |
| N79 | `--check`: auch `.txt`-Dateien sind Textdateien, deren Inhalt einen Bezeichner belegt. | 5 |

Berichtigung zu N75: mit dem Commit `14c2fb1` kam der Aufruf aus N76 an der Prüfung auf Symlinks vorbei und schrieb durch eine Junction in einen anderen Ordner des Repos. Die Fassung davor hat ihn abgewiesen. Der Commit ist nie gepusht worden.

Nicht behoben (Befund 5 des Reviews): der Test zu N73 legt den INDEX in die Wurzel des Repos, nicht in die des Dateisystems; den Fall `/INDEX.md` prüft kein Test.

Gegenprobe auf demselben Klon der BurgCloud: die JSON-Ausgabe ist Byte für Byte dieselbe wie mit dem Commit `14c2fb1`; ein Lauf mit `--html` endet mit 0; `--check` meldet dieselben Befunde zu Pfaden und Bezeichnern.

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum fehlenden Icon |
| `claude plugin test .` | 27 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 93 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows) |

Drei neue Tests; alle drei scheitern an der Fassung des Commits `14c2fb1`, darunter der zu N76 mit einer echten Junction. Zwei davon (N76, N77) laufen nur unter Windows und werden in der CI unter Ubuntu übersprungen, ebenso der zu N75.

### 11.21 Nachtrag 17: aus dem Codex-Review des Commits `9b6655b` (30. November 2026)

**Status: abgenommen am 30. November 2026.** Stand im Upstream: Zweig `fix/real-repo-findings`.

Das Review (gpt-6.2-sol) hat einen hohen, einen mittleren und zwei niedrige Befunde geliefert; der Nutzer hat entschieden: 1 bis 3 beheben, 4 als Grenze.

Gemeinsame Ursache der Befunde 1 bis 3: an zwei Stellen wurde ein Pfad „relativ zum Repo“ errechnet, und die Funktion dafür unterscheidet unter Windows Gross und Klein nicht. Beide Stellen rechnen jetzt nicht mehr, sondern sehen nach.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N80 | Ersetzt N76 und den Teil von N23, der den Weg zum Blueprint-Ordner prüft: vor dem Schreiben geht das Skript vom Blueprint-Ordner, so wie er angegeben wurde, Ordner für Ordner nach oben. Ist ein Ordner aufgelöst das Repo, ist der Weg in Ordnung. Ist er vorher ein Symlink oder eine Junction, endet der Lauf mit 2 („liegt hinter einem Symlink“). Kommt der Weg nie beim Repo an oder lässt sich ein Ordner nicht lesen, endet er mit 2 („kein Weg nach oben zum Repo“). Geschrieben wird in keinem dieser Fälle. | 3 |
| N81 | Ersetzt die Regel in N74 und N77: eine Datei des Repos gehört zum Blueprint-Ordner, wenn ihr Ordner, wie das Dateisystem ihn schreibt, der Blueprint-Ordner ist oder darin liegt. Ist der Blueprint-Ordner das Repo selbst, gehören nur die Dateien direkt darin dazu. Liegt er ausserhalb des Repos, gehört keine Datei des Repos dazu. | 5 |

Folge von N80: ein Link, der genau auf das Repo zeigt, ist ein anderer Name dafür und beendet den Weg; darunter wird wie im Repo weitergeprüft. Ein INDEX, der mit `\\?\C:\…` angegeben ist, wird nicht mehr allein deshalb abgewiesen (das war N76), sondern nur, wenn auf seinem Weg ein Link liegt.

Grenze, die neu dazukommt (Befund 4, nicht behoben): `--check` nimmt Textdateien unter den ausgenommenen Ordnern (`vendor/`, `node_modules/` und die übrigen aus N45) und Endungen ausserhalb seiner Liste (etwa `.rst`) nicht als Beleg.

Gegenprobe auf demselben Klon der BurgCloud: die JSON-Ausgabe ist Byte für Byte dieselbe wie mit dem Commit `9b6655b`; ein Lauf mit `--html` endet mit 0; `--check` meldet dieselben Befunde zu Pfaden und Bezeichnern.

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum fehlenden Icon |
| `claude plugin test .` | 27 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 101 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows) |

Acht neue Tests. Sechs prüfen N80 an einem nachgebildeten Dateisystem, darunter die Lage aus dem Review (Nachbarordner `REPO` als Junction in einen Unterordner von `repo`): ein Ordner mit eingeschalteter Unterscheidung von Gross und Klein lässt sich hier nicht anlegen, ein echter Lauf dieser Lage fehlt also. Die echte Junction aus Nachtrag 16 wird weiter abgewiesen. Zu N81: ein Test mit einer Datei, die git unter `DOCS/blueprints` führt (nur unter Windows; scheitert an der Fassung des Commits `9b6655b`), und einer mit einem INDEX ausserhalb des Repos.

### 11.22 Nachtrag 18: aus dem Codex-Review des Commits `e3cdb00` (30. November 2026)

**Status: abgenommen am 30. November 2026.** Stand im Upstream: Zweig `fix/real-repo-findings`.

Das Review (gpt-6.2-sol) hat keinen hohen, einen mittleren und einen niedrigen Befund geliefert, keinen zur Schreibprüfung aus N80; der Nutzer hat entschieden: „Ja, beheben“.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N82 | Schärft N81: „ausserhalb des Repos“ heisst auch darüber. Ein INDEX in `/work` nimmt bei `--check` keine Datei des Repos `/work/repo` aus. | 5 |

Keine neue Festlegung, nur Tests (Befund 2): der Test zur Junction hinter `\\?\C:\…` verlangt jetzt die Meldung „liegt hinter einem Symlink“, und ein neuer Test schreibt über `\\?\C:\…` in einen gewöhnlichen Ordner. Beide laufen nur unter Windows.

Gegenprobe auf demselben Klon der BurgCloud: die JSON-Ausgabe ist Byte für Byte dieselbe wie mit dem Commit `e3cdb00`; `--check` meldet dieselben Befunde zu Pfaden und Bezeichnern.

| Befehl | Ergebnis |
|---|---|
| `claude plugin validate .` | bestanden; dieselben 3 Typhinweise in `hooks/register.tsx` wie auf `main`, 1 Hinweis zum fehlenden Icon |
| `claude plugin test .` | 27 bestanden, 0 fehlgeschlagen |
| `node --test mapper/scripts/edges.test.mjs` | 103 bestanden, 0 fehlgeschlagen, 0 übersprungen (unter Windows) |

Der Test zu N82 (INDEX im Ordner über dem Repo) scheitert an der Fassung des Commits `e3cdb00` und läuft auf jedem System.

### 11.23 Nachtrag 19: aus dem Codex-Review der Übernahme in die Mod Box, Commit `f05cc32` (30. November 2026)

**Status: abgenommen am 30. November 2026.**

Das Review (gpt-6.1-sol) hat keinen hohen und einen mittleren Befund geliefert; der Nutzer hat entschieden: „Befunde beheben“.

Der Befund: die Pane findet den Blueprint-Ordner in jeder Schreibweise (N42), der gefundene Name geht danach aber verloren. Der Box-Zusatz `mention.ts` baut den Pfad einer Feature-Datei weiter aus dem festen `docs/blueprints`. Liegt der Ordner als `Docs/blueprints` auf einem Dateisystem, das Gross und Klein unterscheidet, schlägt `@alp` den Pfad `@docs/blueprints/alpha.md` vor, und die Auswahl hängt eine Datei an, die es nicht gibt. Dieselbe Angabe steht in der Hinweiszeile für eine erwähnte Code-Datei.

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N83 | `MapData` bekommt das Feld `dir: string`: der Blueprint-Ordner relativ zum Repo, mit `/` getrennt, in der Schreibweise, in der die Pane ihn gefunden hat (im Regelfall `docs/blueprints`, sonst etwa `Docs/blueprints`). Gesetzt wird es beim Laden der Karte in `hooks/register.tsx`. | 5.2 |
| N84 | Box-Zusatz `mention.ts`: der Vorschlag zu `@feature` und die Hinweiszeile für eine erwähnte Code-Datei nennen die Feature-Datei unter `MapData.dir`. Fehlt das Feld (eine Karte, die eine ältere Fassung im Zustand abgelegt hat), gilt `docs/blueprints`. | A10 |

Ort der Änderung, nach Abschnitt 1: N83 entsteht im Original-Repo `codebase-map` (`types/index.d.ts`, `hooks/register.tsx`, ein Test in `tests/map.test.ts`) und kommt mit `node tools/box.mjs update codebase-map` in die Box. N84 entsteht in der Box (`mods/codebase-map/hooks/mention.ts`, Test in `tests/codebase-map.test.ts`).

N46 bleibt, wie es ist: der Hinweistext der Pane selbst nennt weiter `docs/blueprints/<slug>.md`.

Tests: der Box-Test zu `Docs/blueprints` prüft zusätzlich, dass der zu `@al` vorgeschlagene Pfad im nachgebildeten Dateisystem des Tests eine Datei ist, und dass die Hinweiszeile denselben Pfad nennt. Im Original prüft ein Test, dass `dir` die gefundene Schreibweise trägt, und einer, dass es im Regelfall `docs/blueprints` ist.

#### Ergänzung aus dem Codex-Review des Upstream-Commits `b36e423` (30. November 2026)

**Status: abgenommen am 1. Dezember 2026.**

Das Review (gpt-6.2-sol) hat keinen hohen, einen mittleren und vier niedrige Befunde geliefert; der Nutzer hat entschieden: „Wie empfohlen“ (Befund 5, Befund 3 und die Zusicherungen aus Befund 2 beheben; Befund 1 als Grenze; Befund 4 bleibt).

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N85 | Die Pane nimmt aus der INDEX-Tabelle nur Zeilen, deren Slug dieselbe Regel erfüllt wie im Skript: Buchstaben, Ziffern, Punkt, Unterstrich und Bindestrich, am Anfang ein Buchstabe oder eine Ziffer, kein Pfad, kein `..`. Eine Zeile mit einem anderen Slug (etwa `[x](./../../geheim.md)`) ist für die Pane kein Feature. Das Skript bricht bei einer solchen Zeile weiter mit einer Meldung ab; die Pane übergeht sie still. | 5.1 |

Grenze zu N83 (Befund 1, angenommen): auf einem Dateisystem, das Gross und Klein nicht unterscheidet, gelingt schon der Leseversuch über `docs/blueprints/INDEX.md`, auch wenn der Ordner `Docs/Blueprints` heisst. `dir` ist dann `docs/blueprints`, nicht die Schreibweise auf der Platte. Ein Pfad daraus öffnet dort dieselbe Datei.

Nicht geändert (Befund 4): `buildMap` setzt `dir` auf `docs/blueprints`, `loadMap` überschreibt es mit dem gefundenen Ordner.

Tests im Original: einer zu N85; einer mit einer Karte aus einer älteren Fassung im Zustand, der nur `dir` fehlt und die deshalb neu geschrieben wird; drei geschärfte Zusicherungen (der Test zu `Docs/blueprints` verlangt `source: 'json'`, der Test zu `index.md` verlangt, dass die INDEX-Datei nur einmal gelesen wird, also nicht noch einmal als Feature-Datei, und ein neuer Fall, in dem von zwei nur in der Schreibweise verschiedenen Ordnern einer genau `docs/blueprints` heisst und gewinnt).

#### Aus dem Codex-Review des Upstream-Commits `e164ebd` (1. Dezember 2026)

Das Review (gpt-6.2-sol) hat keinen hohen, drei mittlere und einen niedrigen Befund geliefert, keinen zu N83; der Nutzer hat entschieden: „Wie empfohlen“ (nur Befund 4 beheben). Keine neue Festlegung.

- Befund 4, behoben: der Test zur älteren Karte legt jetzt eine Karte ab, der nur `dir` fehlt, und verlangt, dass sie neu geschrieben wird.
- Befund 1, offen für 0.6.0: die Pane liest jede `.md` im Blueprint-Ordner, auch solche, die der INDEX nicht nennt. Ist eine davon unlesbar, zeigt die Pane keine Karte. Bestand schon vor diesem Nachtrag.
- Befund 2, offen für 0.6.0: stehen in der dritten Spalte einer INDEX-Zeile zwei Links, nimmt das Skript den ersten und die Pane den letzten; die Pane liest ausserdem Tabellen ausserhalb des Abschnitts `## Features`. Bestand schon vor diesem Nachtrag.
- Befund 3, bleibt: ein Slug in `edges.json`, den der INDEX nicht hat, auch ein ungültiger, lässt die Kante wegfallen, wie in 5.1 festgelegt. Das Skript schreibt solche Slugs nicht.

#### Ergänzung aus dem Codex-Review des Box-Commits `9cabe07` (1. Dezember 2026)

**Status: abgenommen am 1. Dezember 2026.**

Das Review (gpt-6.2-sol) hat keinen hohen, zwei mittlere und drei niedrige Befunde geliefert; der Nutzer hat entschieden: „Wie empfohlen“ (Befund 1 und 4 beheben, den Satz aus Befund 5 präzisieren, Befund 3 als offenen Punkt, Befund 2 als Grenze).

| Nr. | Festlegung | Betrifft |
|---|---|---|
| N86 | Ergänzt N84: `mention.ts` nennt nur Features, deren Slug die Regel aus N85 erfüllt. Ein Feature mit einem anderen Slug (aus einer Karte, die eine ältere Fassung im Zustand abgelegt hat) bekommt keinen Vorschlag zu `@feature` und keine Hinweiszeile. Ebenso gilt ein `dir`, das nicht `docs/blueprints` in irgendeiner Gross- und Kleinschreibung ist, als fehlend: dann gilt `docs/blueprints`. | A10 |

Grenze (Befund 2, angenommen): `mention.ts` prüft nicht, ob die Feature-Datei da ist oder ein Symlink ist. Ein Vorschlag nennt den Pfad; angehängt wird, was die Engine dort mit ihren gewöhnlichen Rechten findet, wie bei einem von Hand getippten `@pfad`.

Offen für 0.6.0 (Befund 3): der Features-Tab des Filetree (`mods/filetree/hooks/register.tsx`) nennt weiter `docs/blueprints/<slug>.md`, auch wenn der Ordner anders geschrieben ist. Reine Anzeige, wie N46.

Präzisierung (Befund 5): der Box-Test zu `Docs/blueprints` prüft, dass der vorgeschlagene Pfad im nachgebildeten Dateisystem des Tests eine Datei ist. Dass die Engine sie anhängt, prüft er nicht.

Tests in der Box: einer zu N86 (Slug mit Pfad, fremdes `dir`); und die Zusicherung, dass ein erwähnter Blueprint selbst keine Hinweiszeile bekommt, läuft jetzt gegen eine Karte, in der die Blueprint-Datei einem Feature zugeordnet ist (Befund 4).

#### Aus dem Review des Box-Commits `6ee2d78` (1. Dezember 2026)

Das Review (Agy, gemini-4-neon-high, auf Wunsch des Nutzers statt Codex) hat keinen hohen, einen mittleren und fünf niedrige Befunde geliefert; der Nutzer hat entschieden: „Ja, wie empfohlen vorgehen“ (Befunde 2 bis 6 beheben, Befund 1 als Grenze). Keine neue Festlegung: die Korrekturen setzen N86 vollständig um.

- Befund 2, behoben: ein Feature mit ungültigem Slug nimmt in `mention.ts` an nichts mehr teil. Es nimmt einem gültigen Feature keine Datei weg und wird in „Hängt ab von“ nicht genannt.
- Befund 3, behoben: `@feature` vergleicht den Slug ohne Rücksicht auf Gross und Klein, wie den Namen. Ein Slug `AuthAPI` wird über `@auth` gefunden.
- Befund 4, behoben: `blueprintPath` ist nicht mehr exportiert; aufgerufen wird sie nur nach der Prüfung des Slugs.
- Befund 5, behoben: der Test zu N86 prüft weitere Slugs (`foo..bar`, `.hidden`, `-bad`, `a\b`, leer, kein Text) und Ordner (`docs\blueprints`, `docs/blueprints/`, kein Text).
- Befund 6, behoben: der Absatz „Tests“ des Nachtrags steht wieder vor den Ergänzungen, mit der Präzisierung aus Befund 5 des vorigen Reviews.
- Grenze (Befund 1, angenommen): `mention.ts` prüft an einer Karte aus dem Zustand den Slug und den Ordner, nicht ihre übrige Form. Eine Karte, deren `features`, `name`, `deps`, `files` oder `globs` nicht die Form des Typvertrags haben, lässt den Prompt-Hook scheitern, bis die Karte neu geladen ist. Den Zustand schreibt nur die Mod selbst.

---

## 12. Nicht Teil dieses Vertrags

- Weitere Sprachen für die Kantenerkennung (Rust, PHP, Kotlin-Formen).
- Klickbare Knoten in der Pane.
- Live-Markierung in `map.html`.
- Das Aufräumen der Mods aus der Bestandsaufnahme vom 30. November 2026 (Next Steps, Savvy Progress, alter Skill `codebase-mapper`, Upstream-Rückstände).
