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
  places: NativePlace[]    // neu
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

## 7. Nicht Teil dieses Vertrags

- Eine Update-Suche beim Sitzungsstart und das Auffrischen des zwischengespeicherten Klons (`--refresh`).
- Das Bereinigen der veralteten Einträge in `installed_plugins.json`; das Fenster zeigt sie nur an.
- Schalten oder Deinstallieren je Ort.
- Abschalten oder Entfernen einzelner Mods (Savvy Progress, Next Steps).
- Die übrigen Auffälligkeiten des Fensters: abgeschnittene Beschreibungen, die Zeile „Band-Reihenfolge“.
