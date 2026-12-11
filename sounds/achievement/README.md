# Eigene Achievement-Sounds

Gleiches Prinzip wie bei `sounds/hype/` – eigene Aufnahmen hier reinlegen,
dann in `app.js` bei `ACHIEVEMENT_AUDIO_FILES` eintragen:

```js
const ACHIEVEMENT_AUDIO_FILES = [
  "sounds/achievement/legendaer.mp3",
];
```

Wird abgespielt, sobald ein neues Achievement freigeschaltet wird (zusammen
mit dem Airhorn-Sound und Konfetti).
