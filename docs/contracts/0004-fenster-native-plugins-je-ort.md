# Vertrag 0004: Fenster der Mod Box, native Plugins je Plugin statt je Eintrag

**Status: abgenommen am 1. Dezember 2026.**

Anlass: im Fenster steht `relay` dreimal, `csharp-lsp` dreimal. Jede Zeile ist ein Eintrag aus
`claude plugin list --json`: einer für den Nutzer, je einer für die Projekte Werkbank und Voynich. Das Fenster
nennt den Ort nicht, und die Version stammt aus dem Eintrag (`0.4.0`), nicht aus dem, was geladen wird. Der Nutzer
hat aus zwei Varianten die Variante A gewählt: eine Zeile je Plugin, die Orte darunter.

## 1. Wo was geändert wird

| Ort | Änderung |
|---|---|
| `tools/native.mjs`, `list()` | fasst die Einträge je Plugin-ID zusammen (Abschnitt 2) |
| `mods/settings/types/contract.d.ts` | `NativePlugin` bekommt `places` (Abschnitt 3) |
| `mods/settings/hooks/register.tsx` | liest `places`, zeichnet eine Zeile je Plugin (Abschnitt 4), Marke an Mod-Zeilen (Abschnitt 5) |
| `tools/native.test.mjs`, `tests/natives.test.ts` | Tests (Abschnitt 6) |

## 2. `node tools/box.mjs native list`

Je Plugin-ID genau ein Eintrag. Neu ist das Feld `places`, eines je Eintrag von Claude Code, in dieser
Reihenfolge: zuerst `user`, dann die übrigen nach `project` sortiert.

```jsonc
{
  "id": "relay@mod-box",
  "version": "0.5.0",          // die höchste Version unter den Orten
  "enabled": true,             // wahr, wenn ein Ort eingeschaltet ist
  "places": [
    { "scope": "user",    "project": null,                              "version": "0.4.0", "enabled": true },
    { "scope": "project", "project": "X:\\CodingAdventures2\\Voynich",  "version": "0.4.0", "enabled": true },
    { "scope": "project", "project": "X:\\CodingAdventures2\\Werkbank", "version": "0.5.0", "enabled": true }
  ]
  // alle übrigen Felder wie bisher (managed, trusted, group, tokens, …)
}
```

- `errors` und `notes` der Einträge werden zusammengeführt, gleiche nur einmal.
- `installPath` und `hasUserConfig` stammen vom Ort mit der höchsten Version.
- Versionen werden als Zahlenfolgen verglichen (`0.10.0` ist höher als `0.9.0`); was keine Zahlenfolge ist, gilt
  als niedriger als jede Zahlenfolge.
- Ein Plugin, das nur noch im Register der Box steht (`missing`), hat `places: []`.

## 3. Typ

```ts
export type NativePlace = {
  scope: string            // 'user', 'project', 'local', … wie Claude Code es meldet
  project: string | null   // Ordner des Projekts; null beim Nutzer
  version: string
  enabled: boolean
}

export type NativePlugin = {
  // … wie bisher …
  places?: NativePlace[]   // neu
}
```

Eine Liste, die eine ältere Fassung im Zustand abgelegt hat (`mb_natives` ohne `places`), wird wie `places: []`
gelesen.

## 4. Fenster, Block „Nativ verwaltet“

- Eine Zeile je Plugin: Schalter, Name, Marketplace, Version (die höchste).
- Hat ein Plugin mehr als einen Ort, steht in der Zeile `· N Orte`.
- Weichen die Versionen der Orte voneinander ab, steht in der Zeile `· Eintrag veraltet` in der Warnfarbe.
- Darunter, eingerückt und in der gedämpften Farbe, je Ort eine Zeile, sobald es mehr als einen gibt oder der eine
  Ort nicht der Nutzer ist: `Nutzer · alle Projekte` oder `Projekt · <Ordnername>`. Der Ordnername ist der letzte
  Teil des Pfads. Weicht die Version des Orts von der höchsten ab, folgt `(vermerkt <Version>)` in der Warnfarbe.
- Der Zähler oben rechts (`3/3`) zählt Plugins, nicht Einträge.
- Die Liste „Weitere installierte Plugins (nicht von der Box verwaltet)“ zeigt ebenfalls eine Zeile je Plugin, mit
  `· N Orte`, ohne die Zeilen je Ort.
- Schalten, Optionen, Aktualisieren und Deinstallieren bleiben, wie sie sind: sie gelten dem Plugin, nicht einem
  einzelnen Ort.

Schmal (320 Pixel): die Zusätze der Zeile brechen um; nichts wird abgeschnitten.

## 5. Fenster, Mod-Zeilen

Meldet die Update-Suche (`mb_updates`) für eine kopierte Mod `status: 'update'`, steht in ihrer Zeile `⬆ Update`.
Die Suche selbst bleibt, wie sie ist (auf Knopfdruck unter Quellen).

## 6. Abnahmekriterien

| Nr. | Kriterium | Prüfung |
|---|---|---|
| B1 | Drei Einträge derselben ID ergeben einen Eintrag mit drei `places` in der Reihenfolge aus Abschnitt 2. | `tools/native.test.mjs` |
| B2 | `version` ist die höchste; `0.10.0` schlägt `0.9.0`. | `tools/native.test.mjs` |
| B3 | Das Fenster zeichnet für drei Einträge eine Zeile mit `3 Orte`, bei abweichenden Versionen `Eintrag veraltet` und je Ort eine Zeile. | `tests/natives.test.ts` |
| B4 | Ein Plugin mit einem einzigen Ort beim Nutzer hat keine Ortszeile und keinen Zusatz. | `tests/natives.test.ts` |
| B5 | Der Zähler zählt Plugins. | `tests/natives.test.ts` |
| B6 | Eine Liste ohne `places` aus dem Zustand zeichnet ohne Fehler. | `tests/natives.test.ts` |
| B7 | Eine Mod mit gemeldetem Update trägt `⬆ Update`. | `tests/settings.test.ts` |
| B8 | Im echten Fenster steht `relay` einmal, mit drei Orten. | `[braucht Nutzer]` Blick ins Fenster nach einem Neustart |

## 6a. Nachtrag 1: aus dem Review des Commits `c058106` (1. Dezember 2026)

**Status: abgenommen am 1. Dezember 2026.**

Das Review (Agy, gemini-4-neon-high) hat einen hohen, vier mittlere und zwei niedrige Befunde geliefert; der Nutzer
hat entschieden: „Ja, alle beheben“.

| Nr. | Festlegung | Ersetzt / betrifft |
|---|---|---|
| F1 | `enabled` eines Plugins ist der Zustand des Ortes, den der Schalter bedient: des Nutzers, wenn es dort installiert ist. Nur wenn es keinen Ort beim Nutzer gibt, gilt „wahr, wenn ein Ort eingeschaltet ist“. | Abschnitt 2, `enabled` |
| F2 | Jede gezeichnete Ortszeile, deren Zustand vom Punkt der Zeile abweicht, nennt ihn: `· an` oder `· aus`. Weichen die Zustände der Orte voneinander ab, werden die Ortszeilen auch dann gezeichnet, wenn es nur einen Ort gäbe, der nicht der Nutzer ist (das ist schon Abschnitt 4). | Abschnitt 4 |
| F3 | `native profile` zählt eine Umschaltung nur, wenn Claude Code wirklich etwas geändert hat; „war schon so“ ist keine Änderung und verlangt keinen Neustart. | `tools/box.mjs` |
| F4 | Versionen haben vier Ränge, der höhere gewinnt: Zahlenfolge mit mindestens einem Punkt, ein `v` davor erlaubt (`0.5.0`, `v2.1`); sonstiger Text (ein Commit-Hash, auch einer nur aus Ziffern, `1.0.0-rc.1`); `unknown`; leer. Innerhalb der Zahlenfolgen entscheidet der Zahlenvergleich. Im selben Rang ohne Zahlenvergleich gewinnt keiner; dann steht der Ort vorn, der in `places` zuerst kommt. | Abschnitt 2, Versionsvergleich |
| F5 | Zwei Versionen gelten als gleich, wenn sie als Zahlenfolgen gleich sind (`1.0` und `1.0.0`) oder derselbe Text sind. „Eintrag veraltet“ und `(vermerkt …)` richten sich danach. Eine leere Version eines Orts wird nicht als veraltet gemeldet. | Abschnitt 4 |
| F6 | `native update` meldet den Unterschied des Ortes, der sich geändert hat (Version oder Ordner vorher und nachher verschieden), den Nutzer zuerst. Hat sich kein Ort geändert, meldet es wie bisher den der höchsten Version. | `tools/native.mjs`, `update()` |
| F7 | Der Katalog nennt je Mod die kopierten Ordner, aus denen sie zusätzlich gebaut ist (`copies`, aus `extraDirs` in `box.json`; für Cache-Meter `cache-tax`). Eine Mod-Zeile trägt `⬆ Update`, wenn die Suche eines für sie selbst oder für einen dieser Ordner meldet. | Abschnitt 5 |
| F8 | Reihenfolge der Orte: der Nutzer zuerst, dann nach Projektpfad Zeichen für Zeichen (unabhängig von der Systemsprache), bei gleichem Pfad `project` vor `local` vor allem anderen. | Abschnitt 2 |
| F9 | `places` ist im Typ optional (`places?: NativePlace[]`), wie in Abschnitt 3 beschrieben; der dortige Kasten ist entsprechend berichtigt. | Abschnitt 3 |
| F10 | Die Zeilen unter „Weitere installierte Plugins“ brechen schmal um. | Abschnitt 4 |

Grenze (aus Befund 1): geschaltet wird weiter nur beim Nutzer. Ein Plugin, das in einem Projekt eingeschaltet ist,
bleibt dort an, auch wenn es beim Nutzer aus ist oder ihm das Vertrauen entzogen wurde; die Ortszeile zeigt das.
Schalten je Ort ist nicht Teil dieses Vertrags.

Tests zusätzlich: die Stelle, die eine Liste ohne `places` aushalten muss, wird mit einer solchen Liste im Zustand
geprüft, nicht über die Ladefunktion; „gleiche Versionen sind nicht veraltet“ läuft an einem verwalteten Plugin;
ein einzelner Ort in einem Projekt; die Ränge aus F4; F1 bis F3, F6 und F7 je ein Test.

## 7. Nicht Teil dieses Vertrags

- Eine Update-Suche beim Sitzungsstart und das Auffrischen des zwischengespeicherten Klons (`--refresh`).
- Das Bereinigen der veralteten Einträge in `installed_plugins.json`; das Fenster zeigt sie nur an.
- Schalten oder Deinstallieren je Ort.
- Abschalten oder Entfernen einzelner Mods (Savvy Progress, Next Steps).
- Die übrigen Auffälligkeiten des Fensters: abgeschnittene Beschreibungen, die Zeile „Band-Reihenfolge“.
