// Vordefinierte Sorten zum schnellen Antippen.
// Bei Monster: eigene, vom Nutzer geschickte Dosenfotos unter assets/cans/
// (einheitlicher Produktfoto-Stil statt der uneinheitlichen Open-Food-Facts-
// Crowd-Fotos, die vorher getestet und wieder verworfen wurden). Schlägt ein
// Bild mal fehl, fällt die Kachel automatisch auf Icon/Farbe zurück (siehe
// buildTile in app.js). Noch nicht alle Sorten haben ein Foto -> die ohne
// imageUrl nutzen weiterhin nur Icon/Farbe. Andere Marken (Kong Strong etc.)
// haben noch gar keine Fotos.
//
// Koffein-Werte: per Websuche gegen echte Produktseiten (REWE, Aldi Süd,
// Open Food Facts, Verbraucherzentrale) geprüft, Stand 2026-12. Monster,
// Kong Strong, Booster, Flying Power und Bullit landen bei 32mg/100ml
// (gesetzlicher Höchstwert, den die meisten Energy-Drinks ausreizen).
// Rockstar wird auf mehreren Händlerseiten konsistent mit 31mg/100ml
// deklariert. Für Black Cat fand sich keine exakte Dosen-Angabe, 32mg/100ml
// ist hier die Schätzung nach Kategorie-Durchschnitt. Kleinere Abweichungen
// zwischen Sorten/Chargen sind normal und für die Zwecke hier egal.
//
// match           = Namensteile, an denen gescannte Produkte erkannt werden.
// barcodes        = feste Zuordnung, falls die Produktdatenbank einen falschen Namen hat.
// defaultVolumeMl = wird ohne Auswahl direkt verwendet.
// volumeOptions   = stattdessen Chips zur Auswahl (wenn Größe nicht feststeht).

const CATALOG = {
  energy: [
    {
      brand: "Monster",
      caffeinePer100ml: 32,
      defaultVolumeMl: 500,
      flavors: [
        { product: "Ultra Zero", match: ["ultra zero", "ultra white", "zero ultra"], icon: "🔵", color: "#2b6fd1", imageUrl: "assets/cans/ultra-zero.png" },
        { product: "Ultra Paradise", match: ["paradise"], icon: "🌴", color: "#1aa8a0", imageUrl: "assets/cans/ultra-paradise.png" },
        { product: "Ultra Watermelon", match: ["watermelon"], icon: "🍉", color: "#e24b6b", imageUrl: "assets/cans/ultra-watermelon.png" },
        { product: "Ultra Fiesta", match: ["fiesta"], icon: "🎉", color: "#e0a400", imageUrl: "assets/cans/ultra-fiesta.png" },
        { product: "Ultra Peachy Keen", match: ["peachy keen"], icon: "🍑", color: "#f0956f", imageUrl: "assets/cans/ultra-peachy-keen.png" },
        { product: "Ultra Rosá", match: ["rosá", "ultra rosa"], icon: "🌸", color: "#e87fb0", imageUrl: "assets/cans/ultra-rosa.png" },
        { product: "Ultra Violet", match: ["violet"], icon: "🟣", color: "#8a4fd1" },
        { product: "Ultra Gold", match: ["ultra gold"], icon: "🟡", color: "#d4af00", imageUrl: "assets/cans/ultra-gold.png" },
        { product: "Ultra Strawberry Dreams", match: ["strawberry dreams"], icon: "🍓", color: "#e85d75", imageUrl: "assets/cans/ultra-strawberry-dreams.png" },
        { product: "Pipeline Punch", match: ["pipeline"], barcodes: ["5060517883607"], icon: "🌺", color: "#f26a8d", imageUrl: "assets/cans/pipeline-punch.png" },
        { product: "Fantasy Ruby Red", match: ["ruby red"], icon: "💎", color: "#9b1b30", imageUrl: "assets/cans/fantasy-ruby-red.png" },
        { product: "Lando Norris Zero Sugar (Yuzu Melon)", match: ["lando norris"], icon: "🏎️", color: "#d4af37", imageUrl: "assets/cans/lando-norris.png" },
        { product: "Lewis Hamilton Zero Sugar (Peach Nectarine)", match: ["hamilton"], icon: "🏎️", color: "#00d2be", imageUrl: "assets/cans/top-speed.png" },
        { product: "VR46 Zero Sugar", match: ["vr46", "vr 46", "the doctor"], icon: "🏍️", color: "#f2c230", imageUrl: "assets/cans/vr46.png" },
      ],
    },
    {
      // Unsicher ob's wirklich 0,3l gibt -> bewusst mit Auswahl statt festem Default.
      brand: "Kong Strong",
      caffeinePer100ml: 32,
      volumeOptions: [250, 300, 500],
      flavors: [{ product: "Original", icon: "🦍", color: "#6b4f2a" }],
    },
    {
      brand: "Booster",
      caffeinePer100ml: 32,
      defaultVolumeMl: 250,
      flavors: [{ product: null, icon: "🚀", color: "#444" }],
    },
    {
      brand: "Rockstar",
      caffeinePer100ml: 31,
      defaultVolumeMl: 500,
      flavors: [{ product: null, icon: "🤘", color: "#444" }],
    },
    {
      brand: "Black Cat",
      caffeinePer100ml: 32,
      defaultVolumeMl: 500,
      flavors: [
        { product: null, icon: "🐈‍⬛", color: "#444" },
        { product: "Zero", match: ["zero"], barcodes: ["4044703009942"], icon: "🐈‍⬛", color: "#6b6b6b", imageUrl: "assets/cans/black-cat-zero.png" },
        { product: "Mango Zero", match: ["mango"], barcodes: ["4044703017404"], icon: "🥭", color: "#f4a300", imageUrl: "assets/cans/black-cat-mango-zero.png" },
      ],
    },
    {
      brand: "Gönrgy",
      caffeinePer100ml: 32,
      defaultVolumeMl: 500,
      flavors: [{ product: null, match: ["gönrgy", "gonrgy", "goenrgy"], icon: "⚡", color: "#444" }],
    },
    {
      brand: "Flying Power",
      caffeinePer100ml: 32,
      defaultVolumeMl: 250,
      flavors: [{ product: null, icon: "🛫", color: "#444" }],
    },
    {
      brand: "Bullit",
      caffeinePer100ml: 32,
      defaultVolumeMl: 250,
      flavors: [{ product: null, icon: "🐂", color: "#444" }],
    },
  ],
  // Koffein schwankt bei Kaffee stark je nach Bohne/Zubereitung, es gibt keinen
  // Fixwert. Per Websuche (Deutscher Kaffeeverband, test.de, FITBOOK, 2026-12)
  // grobe Mittelwerte genommen: Filterkaffee 60-130mg/Tasse -> 90mg Mitte.
  // Espresso 35-100mg -> 63mg (häufig zitierter Wert). Cappuccino/Latte
  // Macchiato basieren auf einem Espresso-Shot + Milch (Milch verdünnt nur,
  // ändert die Koffein-Gesamtmenge nicht) -> ca. 60mg. Passt für den groben
  // Überblick hier locker.
  coffee: [
    { brand: "Kaffee", product: "Filterkaffee", icon: "☕", color: "#6f4e37", caffeineMg: 90 },
    { brand: "Kaffee", product: "Espresso", icon: "☕", color: "#4b2e1e", caffeineMg: 63 },
    { brand: "Kaffee", product: "Latte Macchiato", icon: "☕", color: "#c9a27a", caffeineMg: 60 },
    { brand: "Kaffee", product: "Cappuccino", icon: "☕", color: "#a97450", caffeineMg: 60 },
    { brand: "Sonstige", product: null, icon: "☕", color: "#444", custom: true, caffeineMg: 60 },
  ],
  // Eigene Kategorie statt "energy", damit Portionen nicht als Dosen/Liter zählen.
  preworkout: [
    { brand: "Preworkout", product: null, icon: "💪", color: "#c0392b", caffeineMg: 200 },
  ],
  // abv = typischer Alkoholgehalt in Vol.-%, Durchschnittswerte für den Alkohol-Tracker.
  beer: [
    { brand: "Bier", product: "Pils", icon: "🍺", color: "#d7a33c", abv: 4.9 },
    { brand: "Bier", product: "Weizen", icon: "🍺", color: "#e8c468", abv: 5.4 },
    { brand: "Bier", product: "Helles", icon: "🍺", color: "#e0b84c", abv: 5 },
    { brand: "Bier", product: "Radler", icon: "🍺", color: "#c7d13a", abv: 2.5 },
    { brand: "Pennergranate", product: null, icon: "💣", color: "#8a8f98", defaultVolumeMl: 500, abv: 5 },
    { brand: "Glühwein", product: null, icon: "🍷", color: "#8e2442", defaultVolumeMl: 200, volumeOptions: [200, 250, 300], abv: 10 },
    { brand: "Wein", product: null, icon: "🍷", color: "#722f37", defaultVolumeMl: 200, volumeOptions: [100, 200, 250, 500, 750], abv: 12 },
    { brand: "Sonstige", product: null, icon: "🍺", color: "#444", custom: true },
  ],
};

// Fallback-Mengen, falls eine Marke keine eigenen volumeOptions/defaultVolumeMl hat.
const VOLUME_OPTIONS = {
  energy: [250, 330, 500],
  beer: [250, 300, 330, 500],
  coffee: [150, 200, 300],
};

// Biermarken für den Scanner. Der Wert ist die Sorte, die gemeint ist, wenn in der
// Produktdatenbank nur der Markenname steht (null = keine eindeutige Hauptsorte).
const BEER_BRANDS = {
  "Krombacher": "Pils", "Bitburger": "Pils", "Veltins": "Pils", "Warsteiner": "Pils", "Beck's": "Pils",
  "Jever": "Pils", "Radeberger": "Pils", "Hasseröder": "Pils", "König": "Pils", "Flensburger": "Pils",
  "Rothaus": "Pils", "Stuttgarter Hofbräu": "Pils", "Dinkelacker": "Pils", "Pilsner Urquell": "Pils",
  "Augustiner": "Helles", "Tegernseer": "Helles", "Bayreuther": "Helles",
  "Paulaner": "Weizen", "Erdinger": "Weizen", "Franziskaner": "Weizen", "Schneider": "Weizen", "Maisel's": "Weizen",
  "Oettinger": null, "Hacker-Pschorr": null, "Löwenbräu": null, "Spaten": null, "Weihenstephaner": null,
  "Mönchshof": null, "Schwaben Bräu": null, "Wulle": null, "Sanwald": null, "Gösser": null,
};
