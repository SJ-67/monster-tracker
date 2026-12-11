# Eigene Hype-Sounds

Hier reinlegen: kurze Audiodateien (.mp3, .m4a oder .wav), die beim Eintragen
eines Drinks zufällig abgespielt werden – **euer eigener Aufnahme/eure eigene
Stimme**, keine mitgeschnittenen Reels/Videos von anderen Leuten.

Danach in `app.js` bei `HYPE_AUDIO_FILES` eintragen, z.B.:

```js
const HYPE_AUDIO_FILES = [
  "sounds/hype/los-gehts.mp3",
  "sounds/hype/noch-eine-dose.mp3",
];
```

Solange die Liste leer ist, liest der Browser stattdessen die Standard-Sprüche
automatisch per Sprachsynthese vor.
