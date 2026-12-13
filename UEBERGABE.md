# Übergabe: Chrome-Erweiterung „Lead-Update für PKV CRM“

Stand: 11. Dezember 2026 · Version 2.0.1 („Lead-Cockpit“)
So machst du in einem neuen Chat oder Projekt weiter: Lade die Zip-Datei `lead-update-extension.zip` und diese Datei hoch und schreib zum Beispiel: „Hier ist meine Chrome-Erweiterung und die Übergabe. Lies beides und mach mit Version 2.0.1 weiter.“

---

## 1. Worum geht es

Eine Chrome-Erweiterung (Manifest V3) für das eigene CRM unter https://pkv-crm.foxwebpages.com (PKV Lead Management). Sie liest die Leads der angemeldeten Person und macht daraus einen Tagesplan:
- wen man heute zuerst anruft,
- was fällig ist,
- welche Mails und WhatsApps rausgehen,
- wie die eigenen Zahlen stehen.

Ergebnisse von Anrufen trägt sie per Klick ins CRM ein. Nutzer: Ray (Lead Setter, „Raymond Poljak“ im CRM). Die Erweiterung kann an Kollegen weitergegeben werden: Jede Person meldet sich mit ihrem eigenen CRM-Zugang an.

**Installation:**
1. Zip entpacken.
2. In Chrome `chrome://extensions` öffnen und den Entwicklermodus einschalten.
3. „Entpackte Erweiterung laden“ klicken und den Ordner wählen.

**Update:** Ordner ersetzen und bei „Lead-Update“ auf ↻ klicken. Die Version steht oben in den ⚙️ Einstellungen.

Feste Erweiterungs-ID über `key` im Manifest: `kilhfaljomkaiepggdhglbglngfdcpbb`. Die ID wird für Google OAuth gebraucht. Die Redirect-URL lautet `https://kilhfaljomkaiepggdhglbglngfdcpbb.chromiumapp.org/`.

## 2. Rays Regeln (immer einhalten)

1. **Nur die angemeldete Person.**
   - Keine Funktionen für andere Berater, keine Team-Rangliste, kein Team-Filter. Diese wurden in 1.7.3 entfernt.
   - Alle Leads unter /leads sind der angemeldeten Person zugewiesen.
2. **Daten bleiben lokal** in Chrome (`chrome.storage.local`, IndexedDB).
   - Ausnahmen nur, wenn man sie selbst einschaltet: Google-Kalender-Übertragung und Diktat (Spracherkennung über Google).
   - Keine Daten an fremde Dienste.
3. **Das CRM-Passwort gibt die Erweiterung nie ein.** Ray meldet sich selbst an.
4. **Ins CRM nur per Klick schreiben.**
   - CRM-Kampagnen (die verschicken Mails) nur mit Rückfrage.
   - „Als alten Lead markieren“ und „Wiedervorlage erledigt“ nur mit zweitem Klick.
5. **Gesprächs-Timer:** Die Dauer kommt nur in die eigenen Notizen der Erweiterung (Speicher `mynotes`), nie ins CRM.
6. **Kundentexte ohne Gedankenstriche** („ – “), weil sie sonst nach KI klingen. Natürlich formulieren. Die Lösung heißt immer „Tarifoptimierung nach § 204 VVG“.
7. **Buchungslink in jeder Mail** der Beitragserhöhungs-Aktion 2027 und in jeder Rückhol-Mail.
   - Gemeint ist der eigene Link aus dem CRM-Kalender, auch bei eigenen Vorlagen.
   - Unter jeder Mail steht der eigene Name.
8. **Arbeitsweise mit Ray:**
   - Ray schreibt Deutsch und ist in der Zeitzone Europa/Berlin.
   - Ideen erst als nummerierte Liste vorschlagen, Ray wählt aus, dann bauen.
   - Design-Änderungen vor dem Fertigstellen als Bilder zeigen.
   - Kurze Antworten.
9. **Keine Tests im echten CRM**, solange Ray es nicht ausdrücklich will (Rays Wort: „du testest nichts mehr“). Nur lesend prüfen ist ok.
   - Der Lead „Test Lead“ (id 421c2082-c25a-4e48-96b5-4c49cf79d526) wäre der einzige Lead, der für Tests geändert werden darf.
10. **Trello:** Kommt zum Schluss und ist pausiert. Plan: eigene App auf der Trello-API. Board „Danny Plaschnik Leads Roki“, Liste „AXA-Kunden“.

## 3. Dateien

| Datei | Inhalt |
|---|---|
| manifest.json | MV3. Rechte: scripting, storage, alarms, notifications, identity. Hosts: pkv-crm.foxwebpages.com, googleapis.com |
| background.js | Service Worker: Alarme (8-Uhr-Bericht, Tagesabschluss, Termin-Erinnerungen, Leitfaden vor Terminen, Wächter, Backup-Hinweis Freitag, Mitternacht), Benachrichtigungen, Badge (überfällige Wiedervorlagen ≤ 30 Tage), Ruhe-Modus |
| report.html | Die Oberfläche (öffnet sich beim Klick aufs Symbol), alle Dialoge |
| report.css + design27.css | Grundstil + Design 2027 (Tokens, 16 px, Komfort/Kompakt, hell/dunkel) |
| parse.js | `extractFromPage` (liest /leads im CRM-Tab), `analyze` (Score 0 bis 100, Prioritäten, Tagesvergleich), `draftFor` (Mail-Texte je Status) |
| features.js | `crmActionInPage` (Schreibaktionen im CRM), `fillTpl` (Platzhalter), WhatsApp, Einwände, Teamwoche (nicht mehr angezeigt), Live-Notizen |
| plus.js | Tagesplan, Wochenplan, Nachfass-Plan, Aktion 2027 (`INCREASE_2027`, `increaseDraft`, `winbackDraft`), Wert pro Lead, Provision |
| crm16.js | Dashboard, Wiedervorlagen, Buchungslinks, Leadseite lesen, Kampagne/Archiv, Lead-ROI, `ensureBooking`, `senderName` |
| v17.js | Design-Logik („⋯“-Menü, drei Bereiche im Tagesbericht), Vorlagen-Verwaltung, Aktion „der Reihe nach“, Terminbestätigung, Versionsanzeige |
| gcal.js | Google Kalender (Link pro Termin + optionale Auto-Übertragung per `launchWebAuthFlow`, Scope calendar.events) |
| report.js | Hauptlogik: Laden, Rendern aller Reiter, Anruf-Modus, Entwürfe, Einstellungen, Backup, PIN |
| ANLEITUNG.txt | Anleitung für Nutzer mit allen Versionen |
| GOOGLE-KALENDER.txt | Einrichtung OAuth-Client in Google Cloud (noch nicht von Ray gemacht) |
| FUNKTIONEN.pdf | 8 Seiten, alle Funktionen (Quelle war eine HTML-Datei, die nicht mitgeliefert ist) |

Die Skripte werden in report.html in dieser Reihenfolge geladen: parse, features, plus, crm16, v17, gcal, report. Alles läuft ohne Build und ohne Bibliotheken.

## 4. Wie die Erweiterung das CRM liest (technisch)

Grundprinzip: `chrome.scripting.executeScript` im CRM-Tab mit `world: 'MAIN'`, damit die React-Daten lesbar sind.

- **/leads**
  - Leadkarten: React-Prop `lead` an den Karten rund um die Knöpfe „Details ansehen“.
  - Die Sortierung wird per Combobox auf „activity“ gestellt.
  - Seitenwechsel über die Seitenzahl. Es wird gewartet, bis sich die erste Lead-ID ändert.
  - Englisch („View Details“) und Listenansicht werden kurz auf DE und Kachelansicht umgestellt und danach wiederhergestellt.
  - Ergebnis: `{cards, ids, raws, counts, total, complete, me}`.
  - Live gemessen: 334/334 Leads in etwa 11 Sekunden.
- **Eigener Name:** In der Seitenleiste das `p` neben dem Avatar-Buchstaben, zum Beispiel „Raymond Poljak“ / „Lead Setter“.
- **/dashboard**
  - Kennzahlen für „Diesen Monat“, „7 Tage“ und „Alle“: Geldeingang, Mandat-Quote, Anrufe und weitere.
  - Gesamtkosten werden aus „N Leads · Gesamtkosten X €“ gelesen.
- **/follow-ups:** Wiedervorlagen über die React-Prop `item` (followUpId, scheduled_at, notes, lead). Der Haken hat den Titel „Als erledigt markieren“.
- **/calendar**
  - Buchungslinks `a[href*="/book/"]`. Rays Links: `/book/Raymond%20Poljak/erst-beratung`, `erstgespraech-15-min`, `info-gespraech`, `30-minuten-telefonat`.
  - Werden als Erstes gelesen und 15 Minuten zwischengespeichert.
  - Fehlen sie beim Öffnen einer Mail, lädt `ensureBooking()` sie nach (höchstens alle 10 Minuten).
- **/leads/<id> (Leadseite)**
  - Lead-Objekt im React-Hook-State (memoizedState-Kette etwa 4 Ebenen über den Reiter-Knöpfen).
  - Notizen unter „Notizen & Kommentare“.
  - Reiter Automatisierungen: Kampagne „Kunde Nicht Erricht“ + Knopf „Starten“.
  - Knopf „Als alten Lead markieren“.
- **Schreibaktionen** (`crmActionInPage`):
  - Plus-Knopf neben ANRUFVERSUCHE.
  - Status-Select (fragt das CRM nach Angaben, bleibt der Tab offen).
  - Notiz-Textfeld + Senden.
  - Wiedervorlage „Morgen“.
  - Kampagne, Archiv, Wiedervorlage erledigt.
  - Das CRM hat kein Minus für Anrufversuche und kein Löschen von Notizen. Rückgängig geht nur für den Status.
- Lesen über die Supabase-API des CRM wurde nicht genutzt (war blockiert). Es wird nur über die Seite gelesen.

## 5. Gespeicherte Daten (`chrome.storage.local`)

settings, templates (email, wa, custom, fav, objections), history (Tagesstände 45 Tage), lastData, details (Komplett-Backup), crmExtras (dashboard, fu, booking, me), kpiHistory, mailed, mynotes, notesCache, archived, listPrices, increases, checklists, dismissed, unpaused, dailyBackups, pin, gcalAccount, gcalLast. Der Backup-Ordner liegt in IndexedDB `lead-update`/kv/backupDir.

## 6. Funktionen (Kurzfassung)

Die ausführliche Fassung steht in FUNKTIONEN.pdf und ANLEITUNG.txt.

- **Tagesbericht** mit drei Bereichen:
  - „Jetzt anrufen“: Heute zuerst, Hot Leads, heute wieder anrufen.
  - „Heute fällig“: Termine, Wiedervorlagen aus dem CRM, Angebote nachhaken, Heute E-Mail.
  - „Überblick“: eingeklappt.
  - Pro Lead-Zeile „📞 Anrufen“ + „⋯“.
- **Anruf-Modus**
  - Tasten: 1 bis 5 Ergebnisse, ←/→, N, D, W, T, Z.
  - Reihenfolge nach bester Erreichbarkeit.
  - Live-Notizen, Timer nur lokal, Rückgängig nur für den Status.
- **Gesprächsleitfaden** mit Reitern Gespräch / Kundendaten (+ Ersparnis-Rechner) / Notizen & Verlauf / Abschluss. Öffnet sich 10 Minuten vor Terminen.
- **Schnell-Aktionen ⚡** im CRM, Kampagne mit Rückfrage, alter Lead.
- **Mail-Entwürfe** je Status.
  - Oben „Vorlage wählen“.
  - WhatsApp nur bei deutschen Handynummern (+4915/16/17).
  - Terminbestätigung mit Datum und Uhrzeit.
- **Vorlagen-Verwaltung**
  - Kategorien, E-Mail/WhatsApp, Platzhalter {anrede} {name} {gesellschaft} {beitrag} {termin} {buchungslink} {erhoehung} {mehrkosten} {anrufe} {absender}.
  - Vorschau, Favorit, duplizieren, löschen, Export/Import.
- **Beitragserhöhungs-Aktion 2027**
  - Mail mit Erhöhungswissen und Mehrkosten, „der Reihe nach“, 14 Tage überspringen, Buchungslink immer drin, Rückhol-Liste.
  - Erhöhungswerte haben Stand 5.12.2026: PKV-Verband ca. 53 % betroffen, Ø 13,4 %. Debeka 6,7 %, AXA 6 bis 11,7 %, Gothaer 9 bis 18 % und weitere.
  - In der Oberfläche je Gesellschaft änderbar.
- **Alle Leads:** Filter, Sortierung, CSV der Auswahl, Schnellsuche Strg+K.
- **Kunden & Chancen:** Prognose, Bestandskunden-Check, Geburtstage, Empfehlungen, Dubletten.
- **Ziele & Auswertung:** CRM-Zahlen, Ziele, Leadquellen, Lead-ROI pro Liste, Provision, Monats-PDF.
- **Hintergrund**
  - 8-Uhr-Bericht, Termin-Erinnerung, Hinweis bei neuem Termin über den Buchungslink.
  - Wächter alle 30 Minuten (Vollmacht angesehen, Status hoch, neue Leads).
  - Ruhe-Modus.
- **Backup:** Schnell-Backup, Komplett-Backup (etwa 8 bis 10 Minuten, CRM-Tab vorn), tägliches Mini-Backup, PIN-Sperre.
- **Design:** 16 px, Komfort/Kompakt, hell/dunkel, auch für schmale Fenster.

## 7. Offene Punkte

1. **Schreibaktionen nie im echten CRM getestet.** Das betrifft Status, Anrufversuch, Notiz, Wiedervorlage, Kampagne, alter Lead und Wiedervorlage erledigt. Getestet wurde nur mit Testdaten, im CRM nur lesend. Testen nur auf Rays Wunsch und dann nur am „Test Lead“.
2. **Google Kalender Auto-Übertragung:** Ray muss noch einen OAuth-Web-Client anlegen (Anleitung in GOOGLE-KALENDER.txt).
3. **Erhöhungswerte 2027** aktualisieren, sobald die Schreiben der Gesellschaften da sind.
4. **Für später gemerkt** (von Ray):
   - Webex-Anrufnotizen, falls Webex das kann.
   - Freitags-PDF für die Teamleitung.
   - Auto-Updates über den Chrome Web Store.
   - Trello-App.
5. **Ein Handy-Einsatz** geht mit einer Chrome-Erweiterung nicht. Dafür bräuchte es eine eigene App (PWA).

## 8. Prüfung mit Spec Kit (6.12.2026)

Spec-Kit-Dokumente liegen im Projekt unter `lead-update-spec/`:
- constitution.md (Rays Regeln)
- spec.md (15 Anforderungen)
- plan.md
- tasks.md
- analyse.md (Befunde)

Alle Befunde sind behoben. Offen sind nur die Punkte aus Abschnitt 7.

## 9. Versionsverlauf (kurz)

| Version | Inhalt |
|---|---|
| 1.0 bis 1.2 | Bericht, Prioritäten, Entwürfe, Backup, Links ins CRM |
| 1.3 | Schnellsuche, Ein-Klick-Aktionen, Leitfaden, Erinnerungen, 8-Uhr-Bericht, Chancen |
| 1.4 | Anruf-Modus, Diktat, WhatsApp, eigene Vorlagen, Google Kalender, feste ID |
| 1.5 | Tasten im Anruf-Modus, Planung, Aktion 2027, Wächter, PIN, Live-Notizen |
| 1.6 | CRM-Zahlen, Wiedervorlagen, Buchungslinks, Hot Leads, Kampagnen, Lead-ROI |
| 1.7 | Design 2027, drei Bereiche, Vorlagen-Verwaltung, Aktion der Reihe nach, Terminbestätigung |
| 1.7.1 | Buchungslink und eigener Name sicher in Aktions-Mails, keine Gedankenstriche |
| 1.7.2 | Spec-Kit-Korrekturen beim Buchungslink |
| 1.7.3 | Team-Teile entfernt |

## 10. Tipps für die Weiterarbeit

- Getestet wurde bisher mit einer nachgebauten Testseite (Playwright, Testdaten aus einem Lese-Durchlauf). Diese Testumgebung ist nicht in der Zip. Für neue Tests baut man am besten eine kleine Testseite, die report.html mit Beispieldaten lädt (`window.__FIXTURE`).
- Nach jeder Änderung: Version in manifest.json erhöhen, einen Abschnitt in ANLEITUNG.txt ergänzen und die Zip neu packen.

## 8. Version 2.0 (Lead-Cockpit)

Neue Dateien: `v2.js` (Oberfläche mit Reitern und Hauptmenü je Anwendung, Verbindungen, Pipeline, Lead-Akte, Termine, Vorlagen-Seite, Wochenrückblick, Assistent, Sync), `v2.css`, `mail.js` (Gmail API, Microsoft Graph, Strato über Relay), `strato-relay/server.js`, `E-MAIL-EINRICHTEN.txt`. Ladereihenfolge: … report, mail, v2.

- v2.js hängt sich über `renderAll`, `renderChances`, `openDraft`, `renderCall`, `callResult` (Wrapper) ein. Die alten Ansichten bleiben, Aktion 2027 wird aus „Kunden & Chancen“ in `#view-aktion` verschoben.
- Neue Speicher: connections, mailboxes, mailTok, replies, repliesTs, seqState, leadDates, referrals, mailLog, syncTs. Sync (chrome.storage.sync, 3000-Zeichen-Teile): settings, templates, connections.
- Neue Einstellungen: seqPlan, speedLead, weekly, msClientId. Manifest: sidePanel, side_panel, gmail/graph-Hosts, optional_host_permissions https://*/* (nur für den Strato-Relay).
- Trello, HubSpot & Co. sind als Verbindungen (Schnellzugang) gespeichert, lesen noch keine Daten.
- E-Mail-Zugang ist eingebaut, aber noch nicht eingerichtet (Ray: „am Ende“). Gmail/Outlook brauchen Client-IDs, Strato einen Relay-Server.
- Rays Entscheidungen 11.12.: alle Ideen außer 12 (Chrome Web Store, später), 22 (DSGVO-Werkzeuge), 23 (Änderungsprotokoll); bei 18 nur Empfehlungen, kein Cross-Selling.
- Getestet mit Testdaten im Headless-Chrome (alle Ansichten, Dialoge, schmale Seitenleiste). Nicht im echten CRM getestet.
- 2.0.1: Name-Klick öffnet überall die Lead-Akte (↗ daneben = CRM). Akte zeigt Kundendaten und Verlauf mit allen CRM-Notizen (nur lesen). Anruf-Modus zeigt alle Notizen. Dubletten „Zusammenführen“: einen Lead behalten, die anderen im Add-on ausblenden (Speicher dupHidden), CRM bleibt unverändert.
- Rays Regel 11.12.: Tests nur offline mit Testdaten, nie ins CRM schreiben (auch nicht am Test Lead).

## 9. Version 2.1.0 (Anruf-Durchlauf, 12.12.2026)

Neue Dateien `v21.js` + `v21.css` (Ladereihenfolge: … v2, v21). Manifest: Version 2.1.0, Recht `clipboardWrite` (Nummer kopieren ohne Klick). ID/Key unverändert.

- Reiter `dl` „📞 Anruf-Durchlauf“ (per `APPS.splice`), Ansicht `#view-durchlauf`, Render über Wrapper um `v2AfterRender`.
- Neue Speicher: `dlLists` [{id,name,keys,res}], `dlLog` (lokales Anruf-Protokoll je Ergebnis, max. 5000), `dlNfr` (Nachfass-Reihe je Lead), `objUse`, `lossReasons` (Einwand vor „kein Interesse“). Pref `dlActive`.
- Neue Einstellungen: dlCopy, waAfter, dlSeries, sleepDays, potScore.
- Wrapper: `postAnalyze` (Potenzial-Score + Umsortierung `A.prio`), `renderCall` (Durchlauf-Kopf, Zeit, Zähler, Bibliothek, Nummer kopieren), `callResult` (Protokoll, Reihe, Listen-Ergebnis). Keine neuen CRM-Schreibaktionen.
- Getestet offline mit Testdaten (Headless-Chrome, Stub statt CRM). Nicht im echten CRM.

## 10. Version 2.2.0 (12.12.2026)

Neue Dateien `v22.js` + `v22.css` (nach v21). Manifest 2.2.0.

- Wrapper: `dictate` (nur mit settings.dictation), `freeSlots` (Google-belegte Zeiten aus `gcalBusy`, gelesen per events.list mit vorhandenem Scope calendar.events), `callQueue` (ohne falsche Nummern), `renderCall`, `callResult`, `openLead`, `renderPipe`, `renderDL`, `v2AfterRender`.
- Neue Speicher: tasks, dlViews, scripts, lossReasons, callBlocks, gcalBusy, badNums, dayLog. IndexedDB `lead-cockpit-docs`/files (Dokumente je Lead-Key).
- Neue Einstellungen: dictation (aus), autoTasks, dayStart, blockMin, pauseMin.
- Rays Regel 12.12.: Notizen dürfen per Klick „Speichern + ins CRM“ ins CRM. Über `crmRun(l,'comment')` (CRM-Notizfeld, Rays Sitzung, sein Name als Autor), nur der Text, kein Zusatz, kein KI-Hinweis. Alle vorbereiteten Texte natürlich formulieren. Timer-Dauer nie ins CRM.
- Getestet offline mit Testdaten. Nicht getestet: echtes CRM (auch der freigegebene Test am „Test Lead“ war von hier nicht möglich), Google Kalender (keine Client-ID).

## 11. Version 2.3.0 (12.12.2026)

Neue Dateien `v23.js` + `v23.css` (nach v22). Manifest 2.3.0. `background.js`: Alarm-Listener für `cb|…` (Rückruf-Erinnerung aus Speicher `cbRem`).

- Wrapper: `renderCall`, `callResult` (Undo-Verzögerung `undoSec`, Standard 0), `openLead`, `renderDL`, `dlFiltered`, `dlStart`, `callQueue` (ohne pausierte), `quickSearch` (Teil-Nummern), `dictate` (Satzzeichen), `postAnalyze` (qualityWatch), `v2AfterRender`.
- Speicher `v23_*`: personal, tags, paused, offerNf, tplLog, clip, checks, plans, needs; dazu cbRem, cockpitBackups, seenKeys.
- Neue Einstellungen: undoSec, newLeadsTop, pauseHint, quietGuard, offerNf, tplStats, fontScale, startApp, ampel, success, tzHint, dictPunct, autoBackup, coach, callFrom, callTo.
- Tasten: Strg/⌘+K Palette (Capture, ersetzt Schnellsuche), ? Hilfe, P pausieren, R Rückruf.
- Keine neuen CRM-Schreibwege (crmRun nur wie in 2.2). Getestet offline mit Testdaten; nicht getestet: echtes CRM, Google Kalender.
