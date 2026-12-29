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
- **Automatisch sichern** (einmal einrichten): Jeder Lernfortschritt landet von selbst im eigenen Google-Konto, und alle Geräte haben denselben Stand
- **Lernstand für Claude**: Die App schreibt ein lesbares Google-Dokument mit unsicheren, neuen und gefestigten Karten, das sich in ein Claude-Projekt einbinden lässt
- **Sichern von Hand**: Sicherungsdatei erstellen und auf einem anderen Gerät laden. Beim Laden wird zusammengeführt, es geht nichts verloren.
- Funktioniert **offline** und lässt sich wie eine App aufs Handy legen
- Hell- und Dunkelmodus

## Wo sind meine Karten?

Auf deinem Gerät, im Speicher des Browsers. Wenn du das automatische Sichern einrichtest, liegt zusätzlich eine Kopie in deinem eigenen Google Drive. Es gibt keinen fremden Server und keine Kosten.

- Lege die App auf den Home-Bildschirm (siehe unten). Dann behält der Browser die Daten dauerhaft.
- Richte unter **Sichern** das automatische Sichern ein oder erstelle ab und zu eine Sicherungsdatei.

## Automatisch sichern und mit Claude verknüpfen

In der App auf **Sichern** → **Einrichten** gehen und den vier Schritten folgen (einmalig, am leichtesten am Computer). Danach zeigt die App, wie das Dokument „Lernkiste – Lernstand“ in ein Claude-Projekt kommt.

Weitere Geräte: Auf dem verbundenen Gerät **Sichern** → **Verbindungscode kopieren**, auf dem neuen Gerät unter **Einrichten** einfügen. Der Code ist ein Zugangsschlüssel, also nicht weitergeben.

## Aufs Handy legen

**iPhone (Safari):** App-Link öffnen → unten auf **Teilen** (Quadrat mit Pfeil) → **Zum Home-Bildschirm** → **Hinzufügen**.

**Android (Chrome):** App-Link öffnen → oben rechts auf **⋮** → **App installieren** oder **Zum Startbildschirm hinzufügen**.

## Karten von Hand zwischen Handy und Laptop übertragen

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
| `js/sync.js` | Automatisches Sichern und Abgleich zwischen Geräten |
| `js/google-script.js` | Google Apps Script, das im Konto des Nutzers läuft und die zwei Dateien schreibt |
| `js/report.js` | Lernstand als Text für Claude |
| `js/db.js` | Speicherung im Browser (IndexedDB) |
| `js/vendor/ts-fsrs.mjs` | Bibliothek [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) 5.4.2, MIT-Lizenz |
| `sw.js`, `manifest.webmanifest` | Offline-Betrieb und Installation als App |

Lokal starten: `python3 -m http.server 8000` im Ordner ausführen und http://localhost:8000 öffnen.

**Wie der Abgleich funktioniert:** Die App schickt ihren ganzen Stand (gzip) an eine Apps-Script-Web-App. Jeder Stand hat eine Nummer. War ein anderes Gerät schneller, meldet das Skript einen Konflikt, die App holt dessen Stand, führt beide zusammen und sendet noch einmal. Zugang gibt es nur mit einem zufälligen Schlüssel, der nur auf den Geräten und im Skript steht, nie in diesem Repository oder in Sicherungsdateien.

Tests (braucht [Playwright](https://playwright.dev)): `node tests/e2e.cjs` und `node tests/sync.cjs`. Der zweite führt das echte Apps Script gegen nachgebaute Google-Dienste aus.
