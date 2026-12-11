# Monster Tracker

Kleine Web-App (PWA) für euch, um getrackte Energy-Drinks mit Barcode-Scan live
untereinander zu synchronisieren.

## 1. Firebase-Projekt erstellen (einmalig, kostenlos)

1. Geh auf https://console.firebase.google.com und logg dich mit einem
   Google-Account ein.
2. "Projekt hinzufügen" → Namen vergeben (z.B. `monster-tracker`) → Google
   Analytics kannst du deaktivieren → Projekt erstellen.
3. Im Projekt links auf **Build → Firestore Database** → "Datenbank erstellen"
   → Standort wählen (z.B. `eur3 (europe-west)`) → im **Testmodus** starten
   (Regeln passen wir unten an).
4. Links auf **Build → Authentication** → "Los geht's" → Tab **Sign-in method**
   → **Anonym** aktivieren.
5. Zurück zur Projektübersicht (Zahnrad oben links → Projekteinstellungen)
   → runter scrollen zu "Deine Apps" → auf das `</>`-Symbol (Web-App
   hinzufügen) → App registrieren (Name egal, Hosting NICHT aktivieren).
6. Du bekommst einen Code-Block mit `const firebaseConfig = {...}`. Kopiere
   genau diese Werte in die Datei [`firebase-config.js`](firebase-config.js)
   in diesem Ordner (ersetzt die `HIER_EINFUEGEN`-Platzhalter).

## 2. Firestore-Regeln setzen

In der Firebase Console unter **Firestore Database → Regeln** diesen Text
einfügen und veröffentlichen:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /groups/{groupId}/{document=**} {
      allow read, write: if request.auth != null;
    }
  }
}
```

Das sorgt dafür, dass nur angemeldete (auch anonym angemeldete) Nutzer lesen
und schreiben können – reicht für eine private Freundesgruppe locker aus.

## 3. Lokal testen

Barcode-Scanning braucht Kamerazugriff, das verlangt die meisten Browser nur
über `https://` oder `localhost` – ein simples Doppelklicken der `index.html`
reicht nicht. Am einfachsten lokal:

```powershell
cd "MonsterTracker"
python -m http.server 8000
```

Dann im Browser `http://localhost:8000` öffnen.

## 4. Online verfügbar machen (damit Freunde es nutzen können)

Kostenlose Optionen, die **keine eigene Domain** brauchen:

- **Firebase Hosting** (passt am besten, da ihr Firebase schon nutzt):
  `firebase init hosting` im Ordner, dann `firebase deploy`.
- **GitHub Pages**: Ordner in ein GitHub-Repo pushen, unter Settings → Pages
  aktivieren.

Beides gibt euch eine `https://...`-URL, die ihr euch gegenseitig schicken
könnt – darüber läuft dann auch "Zum Startbildschirm hinzufügen" (die
App-Installation).

## 5. Benutzung

- Jede Person öffnet den Link, trägt einmal ihren Namen ein (wird lokal
  gespeichert).
- Der erste, der die App öffnet, bekommt eine zufällige Gruppen-ID in der
  URL (`?group=abc123`) – diesen Link an die anderen schicken, dann seid ihr
  alle in der gleichen Gruppe.
- "Barcode scannen" → Kamera hält automatisch nach einem Strichcode Ausschau
  → Produktname wird automatisch über eine offene Produktdatenbank
  (Open Food Facts) vorgeschlagen, kann vor dem Eintragen noch angepasst
  werden.
- Alle Einträge und die Stats-Übersicht aktualisieren sich bei allen live.

## 6. Eigene Hype-Sounds

Beim Eintragen eines Drinks bzw. bei einem neuen Achievement gibt's einen
Ding-/Airhorn-Sound. Wer will, kann zusätzlich eigene Sprach-Aufnahmen (eure
eigene Stimme, keine mitgeschnittenen Reels/Videos von anderen) reinlegen:

- `sounds/hype/` → wird beim Eintragen eines Drinks abgespielt
- `sounds/achievement/` → wird bei einem neuen Achievement abgespielt

Jeweilige Dateinamen dann in `app.js` bei `HYPE_AUDIO_FILES` bzw.
`ACHIEVEMENT_AUDIO_FILES` eintragen (siehe README in den jeweiligen Ordnern).
Ohne eigene Dateien bleibt es einfach beim Ding-/Airhorn-Sound, keine
Sprachausgabe mehr.

## Woran es noch fehlt / mögliche nächste Schritte

- Eigenes App-Icon (aktuell nur ein Platzhalter-Blitz-Symbol).
- Zeitraum-Filter in den Stats (z.B. "diese Woche").
- Löschen ist aktuell nur für eigene Einträge möglich.
