# Vertrag 0003: Codebase-Map, Zettel beim Bearbeiten und Tor am Ende

**Status:** abgenommen am 30. November 2026 („Ja, ich nehme Vertrag 0003 so ab.“), E1 bis E5 wie vorgeschlagen. Gebaut wird nach den Prüfungen aus Abschnitt 7 und nachdem 0.5.0 gepusht ist.

**Baut auf:** Vertrag 0002 (`edges.json`, Version 0.5.0). Ohne lesbare `edges.json` tut nichts aus diesem Vertrag etwas.

**Ziel:** Ein Agent, der in einem Repo mit Blueprint arbeitet, bekommt die Abhängigkeiten eines Features in dem Moment, in dem er es anfasst, und kann den Turn nicht beenden, während die Karte seinen eigenen Änderungen widerspricht. Beides geschieht durch Hooks, nicht durch eine Bitte im Prompt.

---

## 1. Wo was geändert wird

| Ort | Änderung |
|---|---|
| Upstream `codebase-map`, `hooks/` | Zettel (Abschnitt 2), Tor (Abschnitt 3), Suchhinweis (Abschnitt 4), Einstellungen (Abschnitt 5) |
| Upstream `codebase-map`, `mapper/scripts/edges.mjs` | neuer Schalter `--drift` (Abschnitt 3.2) |
| Mod Box | Übernahme mit `node tools/box.mjs update codebase-map`, Einträge im Einstellungskatalog |

Version: 0.6.0. Die State-Schlüssel aus 0002 bleiben; neue kommen dazu (Abschnitt 6).

---

## 2. Der Zettel

### 2.1 Wann

Beim **ersten gelungenen** `Edit`, `Write` oder `NotebookEdit` auf eine Datei, die `featureOf` einem Feature zuordnet, einmal je Feature und je Agent (Hauptagent und jeder Subagent zählen einzeln) und je Sitzung. Nach einer Kompaktierung beginnt die Zählung neu, weil der Zettel dann aus dem Kontext gefallen ist.

Kein Zettel:

- für Dateien ohne Feature und für die Blueprint-Dateien selbst,
- wenn die Karte aus Mermaid stammt (`source !== 'json'`) oder den Hinweis „unlesbar“ trägt,
- wenn das Feature weder benutzt wird noch etwas benutzt.

### 2.2 Inhalt

Text auf Englisch (Anweisungen an das Modell sind im Projekt englisch), Namen wie im Blueprint. Fest aufgebaut, damit er sich prüfen lässt:

```
[codebase-map] <file> belongs to feature "<Name>" (<role>).
Used by: <Name> (<kinds>, via <via>, <proof>); … (+<n> more)
Uses: <Name> (<kinds>, via <via>, <proof>); … (+<n> more)
A change to what "Used by" features rely on (the names under "via") must be checked there.
Blueprint: docs/blueprints/<slug>.md
```

Regeln:

- „Used by“ sind die eingehenden, „Uses“ die ausgehenden belegten Kanten, auch reine Querschnitt-Kanten. Unbelegte Kanten (Links aus `### Intern`) stehen dahinter mit dem Zusatz `unverified`.
- Je Richtung höchstens 6 Einträge, sortiert nach Slug; der Rest als Zahl. `via` höchstens 3 Namen je Eintrag.
- Obergrenze 1200 Zeichen; was darüber läge, wird von hinten gekürzt, die Zeile „Blueprint:“ bleibt.
- Passt der Stand der Karte nicht zum Repo (`note === 'other-stand'`), steht als zweite Zeile `The map is from another commit; treat it as a hint.`
- Alles aus dem Repo (Namen, `via`, Belege) steht als Text ohne Zeilenumbruch im Zettel; ein Name kann keine eigene Zeile und keine Anweisung in eigener Zeile eröffnen.

### 2.3 Wie er zum Agenten kommt

Angehängt an das Ergebnis des Werkzeugaufrufs, nach dem eigentlichen Ergebnis, durch eine Leerzeile getrennt. Der Aufruf selbst wird nicht aufgehalten und nicht verändert.

Lässt die Hook-API das Ergebnis eines Aufrufs nicht ergänzen (Prüfung V1), gilt der Ersatzweg aus E1.

---

## 3. Das Tor

### 3.1 Wann

Am Ende eines Turns (`turn.complete`), wenn in diesem Turn mindestens eine Quelldatei mit Feature geändert wurde (das weiss der Mod aus `touched`) und der Turn nicht abgebrochen wurde.

### 3.2 Was geprüft wird

`node mapper/scripts/edges.mjs <repo> --drift`. Der Schalter schreibt nichts und gibt auf stdout JSON aus:

```json
{ "schema": 1, "added": [Kante…], "removed": [Kante…], "unassigned": ["pfad", …] }
```

- `added` / `removed`: Kanten (Form wie in `edges.json`), die der errechnete Stand gegenüber der abgelegten `edges.json` mehr oder weniger hat. Verglichen wird das Paar `from`/`to` und die Menge der Arten; ein anderer Beleg allein zählt nicht.
- `unassigned`: Quelldateien ohne Feature, die in der abgelegten Datei nicht standen.
- Ende mit 0, wenn alle drei Listen leer sind, mit 3, wenn nicht, mit 2 bei den Fehlern aus 0002.
- Ohne abgelegte `edges.json`: Ende mit 2, das Tor bleibt offen.

### 3.3 Was geschieht

Sind alle Listen leer, geschieht nichts. Sonst schickt der Mod **eine** Nachricht in die Sitzung, als Nachricht des Plugins gekennzeichnet, nicht als Wort des Nutzers:

```
[codebase-map] Your changes moved the map:
+ <From> → <To> (<kinds>, <proof>)
- <From> → <To>
? <path> has no feature
Say for each "+" whether the dependency is intended. Then run the mapper for the touched features (edges.mjs --html) so docs/blueprints matches the code. If a "+" is not intended, remove the dependency instead.
```

Grenzen:

- Höchstens **eine** solche Nachricht je Nutzer-Turn. Bleibt die Abweichung danach bestehen, erscheint sie als Zeile über dem Prompt und im Pane, der Agent wird nicht noch einmal angestossen. So entsteht keine Schleife.
- Höchstens 10 Zeilen je Liste, der Rest als Zahl.
- Dauert `--drift` länger als 10 Sekunden oder scheitert es, bleibt das Tor offen und das Pane nennt den Grund. Ein Fehler der Prüfung hält niemanden auf.
- Subagenten werden nicht angestossen; geprüft wird am Ende des Turns des Hauptagenten.

### 3.4 Was das Tor nicht ist

Es verweigert kein Werkzeug und keinen Commit. Es ist ein erzwungener Folgeschritt, kein Schloss: der Agent kann die Nachricht beantworten, ohne die Karte nachzuziehen. Dann bleibt die Abweichung sichtbar stehen (Zeile über dem Prompt), und `edges.mjs --check` in einer CI wäre das eigentliche Schloss (nicht Teil dieses Vertrags).

---

## 4. Hinweis bei breiter Suche

Bei `Grep` oder `Glob` ohne Pfad oder mit dem Repo-Stamm als Pfad, wenn das Suchmuster den Namen oder Slug genau eines Features enthält (ganzes Wort, ohne Gross und Klein): an das Ergebnis angehängt, einmal je Feature und Sitzung:

```
[codebase-map] "<Name>" lives in: <glob>, <glob>. Blueprint: docs/blueprints/<slug>.md
```

Kein Aufhalten, keine Umleitung der Suche.

---

## 5. Einstellungen

| Schlüssel | Werte | Vorgabe | Wirkung |
|---|---|---|---|
| `codebaseMap.note` | `on`, `off` | `on` | Zettel (Abschnitt 2) und Suchhinweis (Abschnitt 4) |
| `codebaseMap.gate` | `ask`, `show`, `off` | `ask` | `ask`: Nachricht nach 3.3. `show`: nur die Zeile über dem Prompt. `off`: keine Prüfung |

Im Einstellungskatalog der Box mit deutschem und englischem Text. `/codebase-map gate off` schaltet das Tor für die laufende Sitzung ab.

---

## 6. Daten und Typen

```ts
// neue State-Schlüssel
notes: Record<string, string[]>        // agentId ('' = Hauptagent) -> Slugs, für die der Zettel schon kam
drift: {
  added: MapEdge[]
  removed: MapEdge[]
  unassigned: string[]
  isAsked: boolean                     // in diesem Nutzer-Turn schon angestossen
  error: string | null
} | null

// rein, ohne Zugriff nach aussen, einzeln getestet
noteFor(map: MapData, slug: string, file: string): string | null
driftMessage(drift: Drift, map: MapData): string | null
searchHint(map: MapData, pattern: string): string | null
```

`MapData`, `MapEdge` und `deps` bleiben wie in 0002.

---

## 7. Prüfungen vor dem Bau

| Nr. | Frage | Marke |
|---|---|---|
| V1 | Kann ein `tool.call`-Hook das Ergebnis eines gelungenen Aufrufs ergänzen, und sieht das Modell den Zusatz? | [Claude-prüfbar] |
| V2 | Kann der Mod am Turn-Ende eine Nachricht schicken, die nicht als Wort des Nutzers erscheint (`$.prompt.submit` ohne `asUser`)? | [Claude-prüfbar] |
| V3 | Meldet die API eine Kompaktierung, sodass die Zählung der Zettel neu beginnen kann? | [Claude-prüfbar] |
| V4 | Laufzeit von `--drift` auf diesem Repo und auf einem grossen (über 5000 Quelldateien) | [Claude-prüfbar] |
| V5 | Kommt der Zettel in der Desktop-App wirklich beim Agenten an, und hält das Tor einen echten Turn offen? | [braucht Nutzer/Unreal/Hardware] |

Fällt V1, V2 oder V3 negativ aus, kommt vor dem Bau ein Nachtrag mit dem Ersatzweg.

### 7.1 Ergebnisse (30. November 2026)

Nachgeschlagen in den API-Typen dieses Builds (`claude-code.d.ts`, Claude Code 2.1.331), nicht in einer laufenden Sitzung ausprobiert; das bleibt V5.

| Nr. | Ergebnis |
|---|---|
| V1 | **Ja.** `ToolCallResult` hat das Feld `context?: readonly string[]`: „What the model reads after the tool's result and the user never sees“. Der Hook ruft `next(e)` und gibt das Ergebnis mit ergänztem `context` zurück. Der Zettel kommt also nicht in den Text des Ergebnisses (2.3), sondern als `context` dahinter; der Nutzer sieht ihn nicht im Werkzeugergebnis. E1 (Ersatzweg) entfällt. |
| V2 | **Ja.** `$.prompt.submit({ text })` ohne `asUser` liest das Modell als „The <name> plugin sent a message: …“. |
| V3 | **Ja.** Es gibt das Ereignis `session.compact`, mit `agentId` für das Protokoll eines Subagenten. Die Zählung der Zettel beginnt dann für diesen Agenten neu. |
| V4 | `edges.mjs --json` auf einem erzeugten Repo mit 6000 Quelldateien (50 Features, 2450 Kanten): 2,7 s und 2,5 s in zwei Läufen. Im Testrepo (4 Quelldateien) rund 0,15 s. `--drift` rechnet dasselbe und vergleicht dann; die Grenze von 10 s aus 3.3 hält. Die Mod Box selbst hat keinen Blueprint und liess sich nicht messen. |
| V5 | offen, braucht den Nutzer in der Desktop-App |

Folge für A13: geprüft wird nicht „Zettel sichtbar im Werkzeugergebnis“, sondern dass der Agent ihn erkennbar hat (er nennt auf Nachfrage die Nutzer des Features, ohne die Karte gelesen zu haben).

---

## 8. Offene Entscheidungen

| Nr. | Frage | Vorschlag |
|---|---|---|
| E1 | Ersatzweg, falls V1 scheitert: den ersten Edit je Feature einmal abweisen und den Zettel als Grund mitgeben (der Agent wiederholt den Edit), oder den Zettel erst mit der nächsten Nutzer-Nachricht als Kontext liefern? | Abweisen. Es kostet einen Aufruf je Feature, kommt aber vor der Änderung an; der andere Weg kommt zu spät. |
| E2 | Zettel auch schon beim ersten `Read` einer Datei des Features? | Nein. Gelesen wird viel und breit; beim Schreiben ist klar, dass das Feature betroffen ist. |
| E3 | Vorgabe für das Tor: `ask` oder `show`? | `ask`. Wer es leiser will, stellt um. |
| E4 | Soll das Tor bei `added` auch dann anstossen, wenn nur die Art einer bestehenden Kante wechselt (etwa `type` zu `runtime`)? | Ja, als eigene Zeile `~ From → To (type → runtime)`. |
| E5 | Zettel für Subagenten? | Ja. Sie ändern am häufigsten ohne den Zusammenhang. |

---

## 9. Abnahmekriterien

| Nr. | Kriterium | Marke |
|---|---|---|
| A1 | Erster Edit in einem Feature mit Kanten: das Ergebnis trägt den Zettel in der Form aus 2.2; der zweite Edit im selben Feature trägt keinen. | [Claude-prüfbar] |
| A2 | Hauptagent und Subagent bekommen den Zettel je einmal. | [Claude-prüfbar] |
| A3 | Ohne `edges.json`, mit unlesbarer `edges.json` und für ein Feature ohne Kanten kommt kein Zettel; der Aufruf läuft unverändert durch. | [Claude-prüfbar] |
| A4 | Ein Name oder Beleg mit Zeilenumbruch, Backticks oder dem Text `[codebase-map]` erzeugt keine zusätzliche Zeile im Zettel. | [Claude-prüfbar] |
| A5 | Der Zettel bleibt bei 40 eingehenden Kanten unter 1200 Zeichen und nennt die Zahl der ausgelassenen. | [Claude-prüfbar] |
| A6 | `--drift`: gleicher Stand gibt 0 und drei leere Listen; ein neuer Import zwischen zwei Features gibt 3 und die Kante unter `added`; ein entfernter gibt sie unter `removed`; es wird nichts geschrieben. | [Claude-prüfbar] |
| A7 | Turn mit Änderung und Abweichung: genau eine Nachricht nach 3.3; ein zweiter Turn-Abschluss im selben Nutzer-Turn schickt keine weitere. | [Claude-prüfbar] |
| A8 | Turn ohne Änderung an Quelldateien, abgebrochener Turn, `gate: off`: `--drift` läuft nicht. | [Claude-prüfbar] |
| A9 | Scheitert `--drift` oder läuft es über die Zeit, endet der Turn normal und `drift.error` ist gesetzt. | [Claude-prüfbar] |
| A10 | Suchhinweis nach Abschnitt 4 kommt einmal je Feature; bei einem Muster, das zwei Features trifft, keiner. | [Claude-prüfbar] |
| A11 | Blueprints ohne `edges.json` verhalten sich wie in 0.5.0 (bestehende Tests bleiben unverändert grün). | [Claude-prüfbar] |
| A12 | Prüfbefehl der Box grün nach der Übernahme. | [Claude-prüfbar] |
| A13 | In der Desktop-App: Zettel sichtbar im Werkzeugergebnis, Tor stösst einen echten Turn an, Zeile über dem Prompt erscheint. | [braucht Nutzer/Unreal/Hardware] |

---

## 10. Nicht Teil dieses Vertrags

- Ein eigenes Werkzeug zum Abfragen der Karte (kostet in jeder Sitzung Tokens, wird nur auf Verdacht gerufen).
- Die ganze Karte beim Sitzungsstart in den Kontext.
- Ein Schloss vor Commit oder Push; dafür ist `edges.mjs --check` in der CI des jeweiligen Repos der Ort.
- Automatisches Nachziehen der Karte durch den Hook selbst: die Feature-Dateien schreibt weiter der Mapper, also das Modell.
- Die Umzüge aus der Liste der Box-Verbesserungen (Features-Reiter aus Filetree, Fehlerprotokoll der Hooks).
