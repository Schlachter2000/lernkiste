# Lernkiste

Kostenlose Karteikarten-App für den Browser. Lege für jedes Modul einen eigenen Stapel an, fülle ihn mit Karten und lerne jeden Tag genau die Karten, die gerade dran sind.

**App öffnen:** https://schlachter2000.github.io/lernkiste/

## Was die App kann

- **Stapel pro Modul** anlegen, umbenennen und löschen
- **Karten** einzeln anlegen oder viele auf einmal einfügen (eine Zeile pro Karte: `Frage; Antwort`)
- Auf Wunsch jede Karte **auch andersherum** abfragen
- **Lernen mit Wiederholung im richtigen Moment**: Nach jeder Antwort bewertest du dich mit *Nochmal*, *Schwer*, *Gut* oder *Einfach*. Der Algorithmus FSRS berechnet daraus, wann die Karte wiederkommt.
- Karten suchen, bearbeiten, pausieren, zurücksetzen
- Letzte Antwort **rückgängig** machen
- **Sichern & Übertragen**: Sicherungsdatei erstellen und auf einem anderen Gerät laden. Beim Laden wird zusammengeführt, es geht nichts verloren.
- Funktioniert **offline** und lässt sich wie eine App aufs Handy legen
- Hell- und Dunkelmodus

## Wo sind meine Karten?

Nur auf deinem Gerät, im Speicher des Browsers. Es gibt keinen Server, kein Konto und keine Kosten. Deshalb:

- Lege die App auf den Home-Bildschirm (siehe unten). Dann behält der Browser die Daten dauerhaft.
- Erstelle ab und zu eine Sicherung unter **Sichern**. Die App erinnert dich nach einer Woche daran.

## Aufs Handy legen

**iPhone (Safari):** App-Link öffnen → unten auf **Teilen** (Quadrat mit Pfeil) → **Zum Home-Bildschirm** → **Hinzufügen**.

**Android (Chrome):** App-Link öffnen → oben rechts auf **⋮** → **App installieren** oder **Zum Startbildschirm hinzufügen**.

## Karten zwischen Handy und Laptop übertragen

1. Auf dem einen Gerät: **Sichern** → **Sicherung herunterladen** (oder **teilen**).
2. Die Datei aufs andere Gerät bringen (Mail an dich selbst, AirDrop, Cloud).
3. Auf dem anderen Gerät: **Sichern** → **Sicherungsdatei auswählen**.

Gibt es eine Karte auf beiden Geräten, gewinnt jeweils der neuere Stand.

---

## Für Entwickler

Reines HTML, CSS und JavaScript ohne Build-Schritt. Jede Änderung auf dem Branch `main` ist nach etwa einer Minute über GitHub Pages online.

| Datei | Inhalt |
| --- | --- |
| `index.html` | Einstiegsseite |
| `js/app.js` | Alle Bildschirme und Bedienung |
| `js/store.js` | Daten, Sichern und Zusammenführen |
| `js/scheduler.js` | Welche Karte wann dran ist (nutzt FSRS) |
| `js/db.js` | Speicherung im Browser (IndexedDB) |
| `js/vendor/ts-fsrs.mjs` | Bibliothek [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) 5.4.2, MIT-Lizenz |
| `sw.js`, `manifest.webmanifest` | Offline-Betrieb und Installation als App |

Lokal starten: `python3 -m http.server 8000` im Ordner ausführen und http://localhost:8000 öffnen.

Tests (braucht [Playwright](https://playwright.dev)): `node tests/e2e.cjs`
