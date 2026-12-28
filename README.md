# Milchbuch

Einfache Buchhaltung (Milchbuchrechnung) für Einzelunternehmen in der Schweiz – als Offline-Web-App fürs iPhone.

Eine kleine Web-App, die auf dem iPhone wie eine normale App läuft. **Kein Backend, keine Datenbank, kein Konto.**
Alle Daten (Buchungen und Belegfotos) liegen nur auf deinem iPhone. Die App funktioniert auch offline.

## Was sie kann

- **Erfassen in wenigen Sekunden:** «📷 Beleg fotografieren» öffnet direkt die Kamera, danach Betrag und Titel eintippen und sichern.
  Bekannte Titel werden vorgeschlagen, Kategorie und Zahlungsart vom letzten Mal übernommen.
- Pro Buchung: Art (Ausgabe / Einnahme / Privateinlage / Privatbezug), Betrag, Datum, Titel, Kategorie, bar/Bank, Beschreibung, ein oder mehrere Belegfotos.
- **Automatische Belegnummer** (z. B. `2026-014`). Schreib sie auf die Papierquittung, dann findest du sie später wieder.
- **Änderungsprotokoll:** Jede Änderung wird mit Zeitpunkt und altem Wert festgehalten. Buchungen werden nicht gelöscht, sondern *storniert*, bleiben also sichtbar.
- **Jahresabschluss:**
  - *PDF für die Steuererklärung:* Erfolgsrechnung nach Kategorien, Gewinn/Verlust, Privateinlagen/-bezüge, Vermögensstand mit Vorjahr, Buchungsjournal, Unterschriftenfeld.
  - *PDF fürs Archiv:* das Gleiche plus jede Buchung auf einer eigenen Seite mit Beleg, Änderungsprotokoll und stornierten Buchungen.
  - *CSV-Tabelle* für Excel oder die Treuhand.
  - **Jahr abschliessen:** sperrt das Jahr. Wieder öffnen geht nur mit Begründung, und das wird protokolliert.
- **Backup / Wiederherstellen** als eine einzige Datei (inkl. Fotos), z. B. in iCloud Drive.

Beispiele, wie die PDFs aussehen: [beispiele/Beispiel_Steuer.pdf](beispiele/Beispiel_Steuer.pdf), [beispiele/Beispiel_Archiv.pdf](beispiele/Beispiel_Archiv.pdf).

## Installation (einmalig, ca. 10 Minuten)

Die App muss einmal über **https** erreichbar sein, damit Safari sie installieren kann. Danach läuft sie offline vom Home-Bildschirm,
ohne Verbindung zum Server. Am einfachsten geht das gratis mit **GitHub Pages**. Jede andere Hosting-Möglichkeit für statische Seiten funktioniert aber auch.

**Eigene Kopie mit GitHub Pages:**
1. Dieses Repository forken oder die Dateien in ein eigenes Repository hochladen.
2. *Settings → Pages → Build and deployment*: Source **Deploy from a branch**, Branch **main**, Ordner **/ (root)** → *Save*.
3. Nach 1–2 Minuten ist die App unter `https://<benutzername>.github.io/<repository>/` erreichbar.

Auf dem Server liegt **nur der Programmcode**, keine Buchhaltungsdaten. Die bleiben auf dem iPhone.

**Auf dem iPhone:**
1. Die Adresse in **Safari** öffnen (nicht Chrome).
2. Unten auf `⋯` → **Teilen** → **«Zum Home-Bildschirm»** → «Als Web-App öffnen» eingeschaltet lassen → *Hinzufügen*.
3. Ab jetzt immer über das Symbol auf dem Home-Bildschirm öffnen. Nur dann schützt iOS die Daten vor dem automatischen Aufräumen.

> ⚠️ **Wichtig:** Wenn du das App-Symbol löschst oder in den Einstellungen die Safari-Websitedaten löschst, sind die Daten weg.
> Darum: **regelmässig ein Backup machen**. Die App erinnert dich daran.
> Auf ein neues iPhone wechseln: App dort installieren → *Backup einlesen*.

## Backups und Archiv-PDFs in Proton Drive

Proton Drive erscheint (Stand Ende 2026) nicht direkt als App in der Teilen-Leiste, aber als Speicherort in der *Dateien*-App. Darüber geht es.

**Einmalig einrichten:**
1. Die App **Proton Drive** aus dem App Store installieren und anmelden.
2. In der *Dateien*-App → *Durchsuchen* → oben rechts `…` → *Bearbeiten* → **Proton Drive** einschalten.
3. In Proton Drive einen Ordner **Milchbuch** anlegen (z. B. mit Unterordnern `Backups` und `Archiv`).
4. Falls du in der Proton-Drive-App eine **PIN- oder Face-ID-Sperre** aktiviert hast und Proton Drive beim Sichern nicht erscheint
   oder hängt: Proton Drive einmal öffnen und entsperren, dann erneut versuchen. Hilft das nicht, die App-Sperre testweise ausschalten.

**Jedes Mal (dauert ca. 10 Sekunden):**
Milchbuch → *Einstellungen* → **Backup erstellen** → **Teilen / Sichern** → **«In Dateien sichern»** →
unter *Orte* **Proton Drive** → Ordner `Milchbuch/Backups` → **Sichern**.
Beim nächsten Mal schlägt iOS den zuletzt benutzten Ordner automatisch vor.

Am Jahresende das **Archiv-PDF** gleich sichern, nach `Milchbuch/Archiv`. Für die 10-jährige Aufbewahrung zusätzlich eine
zweite Kopie anderswo (USB-Stick oder Computer) ablegen. Eine einzelne Cloud ist kein Archiv.

**Wiederherstellen:** Milchbuch → *Einstellungen* → *Backup einlesen …* → in der Dateiauswahl *Proton Drive* → Backup-Datei wählen.

Die Backup-Datei enthält alle Belegfotos und ist unverschlüsselt. In Proton Drive ist sie Ende-zu-Ende-verschlüsselt gespeichert,
gib sie aber sonst nicht weiter.

## Ablauf übers Jahr

1. **Laufend:** Jede Einnahme und Ausgabe sofort mit Foto erfassen. Als **Datum gilt das Zahlungsdatum** (Ist-Methode).
   Eine Rechnung, die im Dezember gestellt und im Januar bezahlt wird, gehört also ins neue Jahr.
2. **Rechnung kommt, wird aber erst später bezahlt:** «🧾 Rechnung erhalten – noch nicht bezahlt» → fotografieren, Betrag,
   Rechnungsdatum und optional «Zahlbar bis» eintragen. Das Papier kannst du danach wegwerfen bzw. ablegen.
   Die Rechnung erscheint unter **Offene Rechnungen** (überfällige rot) und zählt noch nicht als Ausgabe.
   Bei der Zahlung auf **«Bezahlt»** tippen → Zahlungsdatum und Betrag bestätigen. Erst jetzt wird sie zur Ausgabe mit Belegnummer.
   **Teilzahlungen** (z. B. Raten an die SVA): einfach einen kleineren Betrag eingeben, der Rest bleibt offen.
   Das Gleiche geht für Rechnungen an deine Kunden: im Formular «Einnahme» und «Noch offen» wählen, später «Erhalten» tippen.
   Am Jahresende setzt die App die offenen Beträge per 31.12. automatisch im Vermögensstand ein, und die PDFs listen sie einzeln auf.
3. **Gemischte Kosten** (z. B. Handyabo zu 50 % privat): nur den geschäftlichen Teil als Betrag erfassen und in der Beschreibung vermerken.
4. **Privat:** Holst du Geld vom Geschäftskonto für Privates, ist das ein *Privatbezug*. Zahlst du Geschäftliches mit privatem Geld, erfasst du
   ganz normal eine *Ausgabe*. Wer kein separates Geschäftskonto hat, braucht die Privat-Buchungen meist kaum.
5. **Ende Jahr:** Tab *Abschluss* → Vermögensstand per 31.12. eintragen (Kontostand, Bargeld, offene Rechnungen, Restwert von Geräten) →
   *Steuer-PDF* erstellen und prüfen → **Jahr abschliessen** → *Archiv-PDF* erstellen und sicher ablegen → Backup.

## Was das Gesetz verlangt und wie die App das abdeckt

*Zusammengefasst nach dem Stand meines Wissens. Das ist keine Rechts- oder Steuerberatung. Bei Unsicherheit kurz bei der kantonalen Steuerverwaltung nachfragen.*

| Vorschrift | Inhalt | In der App |
|---|---|---|
| **Art. 957 Abs. 2 OR** | Einzelunternehmen mit **weniger als CHF 500'000 Umsatz** müssen nur über **Einnahmen, Ausgaben und Vermögenslage** Buch führen («Milchbuchrechnung»). Keine doppelte Buchhaltung, keine Bilanz nach OR nötig. | Einnahmen/Ausgaben-Erfassung plus Vermögensstand per 31.12. |
| **Art. 957a OR** (sinngemäss) | Vollständig, wahrheitsgetreu, systematisch; **keine Buchung ohne Beleg**; klar und nachprüfbar. | Pflichtfelder, fortlaufende Belegnummern, Fotos, Warnung bei fehlendem Beleg, Storno statt Löschen. |
| **Art. 958f OR** | Bücher und Belege **10 Jahre** aufbewahren; elektronisch ist erlaubt. | Archiv-PDF mit allen Belegen. **Die Ablage machst du:** Proton Drive plus eine zweite Kopie (USB-Stick, Computer). |
| **GeBüV** (Geschäftsbücherverordnung) | Elektronische Unterlagen müssen unverändert, nachvollziehbar und lesbar bleiben. | Änderungsprotokoll, Jahressperre mit protokolliertem Wiedereröffnen, PDF als dauerhaft lesbares Format. |
| **Art. 125 Abs. 2 DBG / Art. 42 Abs. 3 StHG** | Selbständige ohne kaufmännische Buchhaltung legen der Steuererklärung **Aufstellungen über Aktiven und Passiven, Einnahmen und Ausgaben sowie Privatentnahmen und -einlagen** bei. | Genau das enthält das Steuer-PDF. |
| **Art. 10 MWSTG** | MWST-Pflicht erst ab **CHF 100'000** Umsatz pro Jahr. | Keine MWST-Funktion. Wird das ein Thema, reicht diese App nicht mehr. |
| **AHV** | Die Steuerverwaltung meldet das Einkommen aus der selbständigen Tätigkeit der Ausgleichskasse. | Eigene AHV/IV/EO-Beiträge haben eine eigene Kategorie. |

Viele Kantone haben ein eigenes Formular («Hilfsblatt für Selbständigerwerbende», «Fragebogen für Selbständigerwerbende»).
Die Zahlen aus dem Steuer-PDF lassen sich direkt dort übertragen. Das PDF selbst legst du als Beilage dazu.

## Grenzen (bewusst weggelassen)

- Keine **Abschreibungen**: Grössere Anschaffungen landen in der Kategorie «Anschaffungen». Ob sie sofort abgezogen oder über
  mehrere Jahre abgeschrieben werden, entscheidest du bzw. die Steuererklärung. Den Restwert trägst du im Vermögensstand ein.
- Keine MWST, keine Rechnungsstellung, keine Lohnbuchhaltung.
- Belege nur als **Bild**. PDF-Rechnungen aus dem Mail: Screenshot machen und mit «Bild wählen» anhängen.
- Läuft auf **einem Gerät**. Zwischen Geräten geht es nur über Backup/Import.

## Technisches

- Dateien: `index.html`, `style.css`, `app.js` (die ganze Logik), `sw.js` (Offline-Cache), `vendor/jspdf.umd.min.js` (PDF-Erzeugung, MIT-Lizenz).
- Daten: IndexedDB im Browser. Beträge werden als ganze Rappen gespeichert, so entstehen keine Rundungsfehler.
- Fotos werden beim Erfassen auf max. 1800 px verkleinert (ca. 200–400 KB pro Beleg). Gut lesbar, braucht aber nicht viel Speicher.
- Nach einer Änderung am Code in `sw.js` die Version (`milchbuch-v1` → `v2`) erhöhen, sonst zeigt das iPhone weiter die alte Version.
- Lokal testen: `python3 -m http.server 8765` im Ordner, dann <http://localhost:8765>.
