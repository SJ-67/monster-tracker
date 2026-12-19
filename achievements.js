// ---------- Weitere Erfolge (Monster, Koffein, Alkohol, Casino) ----------
// check(m, all, c): m = Einträge der Person, all = alle Einträge der Gruppe,
// c = Casino-Daten der Person aus casinoInfo() in casino.js.
// Nachgetragene Dosen (backfilled) haben keine echte Uhrzeit/Sorte und zählen
// deshalb nur bei Mengen, nicht bei Sorten- und Datums-Erfolgen.
const DAY_MS = 24 * 60 * 60 * 1000;
const logged = (m) => m.filter((e) => !e.backfilled && e.timestamp);
const byCategory = (m, category) => m.filter((e) => e.category === category);
const countProduct = (m, product) => m.filter((e) => e.product === product).length;
const monsterCount = (m, flavor) => countProduct(m, "Monster " + flavor);
const energyLiters = (m) => byCategory(m, "energy").reduce((sum, e) => sum + (e.volumeMl || 0), 0) / 1000;
const totalAlcohol = (m) => m.reduce((sum, e) => sum + alcoholGrams(e), 0);
const onDate = (m, day, month) => logged(m).some((e) => e.timestamp.toDate().getDate() === day && e.timestamp.toDate().getMonth() === month - 1);

const LANDO = "Lando Norris Zero Sugar (Yuzu Melon)";
const HAMILTON = "Lewis Hamilton Zero Sugar (Peach Nectarine)";
const VR46 = "VR46 Zero Sugar";

function monsterFlavorsTried(m) {
  return CATALOG.energy[0].flavors.filter((f) => monsterCount(m, f.product)).length;
}

function mostFlavorsWithin(m, days) {
  const list = logged(m)
    .filter((e) => e.product.startsWith("Monster "))
    .map((e) => ({ time: e.timestamp.toDate().getTime(), product: e.product }));
  return Math.max(0, ...list.map((a) => new Set(list.filter((b) => b.time >= a.time && b.time < a.time + days * DAY_MS).map((b) => b.product)).size));
}

const beersOfType = (m, type) => byCategory(m, "beer").filter((e) => beerType(e.product) === type).length;
const alcoholFreeCount = (m) => byCategory(m, "beer").filter((e) => isAlcoholFree(e.product)).length;
// "Bier Glühwein" heißen Einträge, die noch aus der alten Gruppensorte stammen.
const countDrink = (m, name) => countProduct(m, name) + countProduct(m, "Bier " + name);

const ACHIEVEMENT_GROUPS = ["Klassiker", "Monster", "Koffein", "Alkohol", "Kalender", "Casino", "Roulette", "Blackjack", "Coin Flip", "Flieger", "Kirks", "Malochen"];

const EXTRA_ACHIEVEMENTS = {
  Monster: [
    ["monscan", "📷", "Piep", "Zum ersten Mal einen Barcode gescannt.", (m) => m.some((e) => e.barcode)],
    ["monscan10", "🛒", "Kassierer des Monats", "10 Barcodes gescannt.", (m) => m.filter((e) => e.barcode).length >= 10],
    ["monflav3", "🎨", "Angefixt", "3 verschiedene Monster-Sorten probiert.", (m) => monsterFlavorsTried(m) >= 3],
    ["monflav7", "🗃️", "Halbes Kühlregal", "7 verschiedene Monster-Sorten probiert.", (m) => monsterFlavorsTried(m) >= 7],
    ["monflav10", "🧪", "Geschmackslabor", "10 verschiedene Monster-Sorten probiert.", (m) => monsterFlavorsTried(m) >= 10],
    ["monflavall", "🏛️", "Museum eröffnet", "Jede Monster-Sorte in der App probiert.", (m) => monsterFlavorsTried(m) >= CATALOG.energy[0].flavors.length],
    ["monweek5", "🌪️", "Keine Bindung", "5 verschiedene Monster-Sorten innerhalb von 7 Tagen.", (m) => mostFlavorsWithin(m, 7) >= 5],
    ["monzero10", "🤍", "Weiße Weste", "10x Ultra Zero.", (m) => monsterCount(m, "Ultra Zero") >= 10],
    ["monzero50", "🥼", "Weißer als weiß", "50x Ultra Zero. Es gibt auch andere Farben.", (m) => monsterCount(m, "Ultra Zero") >= 50],
    ["monruby10", "💎", "Juwelier", "10x Fantasy Ruby Red.", (m) => monsterCount(m, "Fantasy Ruby Red") >= 10],
    ["monruby50", "👠", "Rubinrote Zunge", "50x Fantasy Ruby Red.", (m) => monsterCount(m, "Fantasy Ruby Red") >= 50],
    ["monpipe", "🏄", "Surferboy", "5x Pipeline Punch.", (m) => monsterCount(m, "Pipeline Punch") >= 5],
    ["monparadise", "🌴", "Paradies gefunden", "Ultra Paradise probiert.", (m) => monsterCount(m, "Ultra Paradise") >= 1],
    ["monfiesta", "🪅", "Fiesta ohne Siesta", "Ultra Fiesta probiert.", (m) => monsterCount(m, "Ultra Fiesta") >= 1],
    ["mongold", "🪙", "Goldrausch", "Ultra Gold probiert.", (m) => monsterCount(m, "Ultra Gold") >= 1],
    ["monviolet", "🟣", "Einhorn gesichtet", "Ultra Violet probiert. Hat immer noch kein Foto.", (m) => monsterCount(m, "Ultra Violet") >= 1],
    ["monmelon", "🍉", "Kernlos", "Ultra Watermelon probiert.", (m) => monsterCount(m, "Ultra Watermelon") >= 1],
    ["monlando", "🧡", "Papaya-Fan", "Lando Norris getrunken.", (m) => monsterCount(m, LANDO) >= 1],
    ["monlewis", "🔨", "Hammer Time", "Lewis Hamilton getrunken.", (m) => monsterCount(m, HAMILTON) >= 1],
    ["monrossi", "🏍️", "The Doctor", "VR46 getrunken.", (m) => monsterCount(m, VR46) >= 1],
    ["monpodium", "🏁", "Podium komplett", "Lando, Lewis und Rossi alle getrunken.", (m) => [LANDO, HAMILTON, VR46].every((f) => monsterCount(m, f))],
    ["monpeach", "🍑", "Pfirsich-Kartell", "Peachy Keen und Lewis Hamilton probiert.", (m) => monsterCount(m, "Ultra Peachy Keen") && monsterCount(m, HAMILTON)],
    ["monpink", "💖", "Pinke Phase", "Ultra Rosá, Strawberry Dreams und Pipeline Punch probiert.", (m) => ["Ultra Rosá", "Ultra Strawberry Dreams", "Pipeline Punch"].every((f) => monsterCount(m, f))],
    ["moncheat", "💔", "Fremdgegangen", "Einen Energy getrunken, der kein Monster ist.", (m) => byCategory(m, "energy").some((e) => !e.product.startsWith("Monster"))],
    ["lit10", "🪣", "Putzeimer", "10 Liter Energy getrunken.", (m) => energyLiters(m) >= 10],
    ["lit50", "⛽", "Vollgetankt", "50 Liter Energy. Ein voller Autotank.", (m) => energyLiters(m) >= 50],
    ["lit150", "🛁", "Badewanne", "150 Liter Energy. Eine volle Badewanne.", (m) => energyLiters(m) >= 150],
    ["lit300", "🛢️", "Regentonne", "300 Liter Energy.", (m) => energyLiters(m) >= 300],
    ["lit500", "🐠", "Aquarium", "500 Liter Energy. Bitte keine Fische einsetzen.", (m) => energyLiters(m) >= 500],
    ["lit1000", "🏊", "Eigener Pool", "1000 Liter Energy.", (m) => energyLiters(m) >= 1000],
    ["break3", "🧘", "Innere Ruhe", "3 Tage am Stück ohne Energy ausgehalten.", (m) => hasGapOfAtLeast(byCategory(m, "energy"), 3 * DAY_MS)],
    ["break14", "🥶", "Kalter Entzug", "14 Tage ohne Energy. Respekt, ehrlich.", (m) => hasGapOfAtLeast(byCategory(m, "energy"), 14 * DAY_MS)],
  ],

  Koffein: [
    ["cof1", "☕", "Erwachsen geworden", "Erster Kaffee getrackt.", (m) => byCategory(m, "coffee").length >= 1],
    ["cof25", "🫘", "Bohnenkönig", "25 Kaffees getrackt.", (m) => byCategory(m, "coffee").length >= 25],
    ["cof100", "🏢", "Büromensch", "100 Kaffees getrackt.", (m) => byCategory(m, "coffee").length >= 100],
    ["cofall", "👨‍🍳", "Barista", "Filterkaffee, Espresso, Latte Macchiato und Cappuccino probiert.", (m) => ["Filterkaffee", "Espresso", "Latte Macchiato", "Cappuccino"].every((p) => countProduct(m, "Kaffee " + p))],
    ["pre1", "💪", "Es kribbelt", "Erstes Preworkout getrackt.", (m) => byCategory(m, "preworkout").length >= 1],
    ["pre10", "🏋️", "Gym-Inventar", "10 Preworkouts getrackt.", (m) => byCategory(m, "preworkout").length >= 10],
    ["pre50", "🦍", "Trocken geschaufelt", "50 Preworkouts getrackt.", (m) => byCategory(m, "preworkout").length >= 50],
    ["trinity", "🔺", "Heilige Dreifaltigkeit", "Energy, Kaffee und Preworkout probiert.", (m) => ["energy", "coffee", "preworkout"].every((c) => byCategory(m, c).length)],
    ["caf250000", "☢️", "Meldepflichtig", "250.000 mg Koffein insgesamt.", (m) => totalCaffeine(m) >= 250000],
  ],

  Alkohol: [
    ["alcwine", "🍷", "Weinkenner", "Erstes Glas Wein. Im Abgang: Alkohol.", (m) => countDrink(m, "Wein") >= 1],
    ["alcwine10", "🍇", "Winzerfreund", "10x Wein getrackt.", (m) => countDrink(m, "Wein") >= 10],
    ["alcgluh", "🎄", "Weihnachtsmarkt", "Ersten Glühwein getrackt.", (m) => countDrink(m, "Glühwein") >= 1],
    ["alcgluh5", "🎅", "Stammgast am Stand", "5x Glühwein getrackt.", (m) => countDrink(m, "Glühwein") >= 5],
    ["alcpenner", "💣", "Entschärft", "Erste Pennergranate.", (m) => countDrink(m, "Pennergranate") >= 1],
    ["alcpenner10", "🌉", "Unter der Brücke", "10 Pennergranaten.", (m) => countDrink(m, "Pennergranate") >= 10],
    ["alcpils", "🌾", "Pilsator", "20x Pils getrackt.", (m) => beersOfType(m, "Pils") >= 20],
    ["alcweizen", "🥨", "Ehrenbayer", "5x Weizen getrackt.", (m) => beersOfType(m, "Weizen") >= 5],
    ["alchelles", "💡", "Helle Momente", "5x Helles getrackt.", (m) => beersOfType(m, "Helles") >= 5],
    ["alcradler", "🚴", "Tour de Radler", "Erstes Radler. Keiner hat was gesagt.", (m) => beersOfType(m, "Radler") >= 1],
    ["alctypes", "🍻", "Bierkarte durch", "Pils, Weizen, Helles und Radler probiert.", (m) => ["Pils", "Weizen", "Helles", "Radler"].every((t) => beersOfType(m, t))],
    ["alcmix", "🍸", "Durcheinander", "Bier, Wein, Glühwein und Pennergranate probiert.", (m) => beersOfType(m, "Pils") + beersOfType(m, "Weizen") + beersOfType(m, "Helles") > 0 && ["Wein", "Glühwein", "Pennergranate"].every((d) => countDrink(m, d))],
    ["alcbrands", "🏷️", "Etikettensammler", "5 verschiedene Biere gescannt.", (m) => new Set(byCategory(m, "beer").filter((e) => e.barcode).map((e) => e.product)).size >= 5],
    ["alcfree", "😇", "Fahrer", "Ein alkoholfreies Bier getrackt. Ehrenmann.", (m) => alcoholFreeCount(m) >= 1],
    ["alcfree10", "🚗", "Shuttle-Service", "10 alkoholfreie Biere getrackt.", (m) => alcoholFreeCount(m) >= 10],
    ["alcearly", "🌅", "Frühschoppen", "Alkohol zwischen 8 und 12 Uhr getrackt.", (m) => logged(byCategory(m, "beer")).some((e) => { const h = e.timestamp.toDate().getHours(); return h >= 8 && h < 12; })],
    ["alcg100", "⚗️", "Chemie-Grundkurs", "100 g reiner Alkohol insgesamt.", (m) => totalAlcohol(m) >= 100],
    ["alcg500", "🧫", "Laborbedarf", "500 g reiner Alkohol insgesamt.", (m) => totalAlcohol(m) >= 500],
    ["alcg1000", "🧴", "Desinfiziert", "1 kg reiner Alkohol insgesamt. Keime haben keine Chance.", (m) => totalAlcohol(m) >= 1000],
    ["alcdry7", "🏜️", "Trockenwoche", "7 Tage Pause zwischen zwei Drinks.", (m) => hasGapOfAtLeast(byCategory(m, "beer"), 7 * DAY_MS)],
    ["alcdry30", "🐪", "Kamel", "30 Tage Pause zwischen zwei Drinks. Leber sagt danke.", (m) => hasGapOfAtLeast(byCategory(m, "beer"), 30 * DAY_MS)],
  ],

  Kalender: [
    ["calnewyear", "🎆", "Guter Vorsatz gebrochen", "Eintrag am 1. Januar.", (m) => onDate(m, 1, 1)],
    ["calvalentine", "💘", "Date mit der Dose", "Eintrag am Valentinstag.", (m) => onDate(m, 14, 2)],
    ["calapril", "🃏", "Kein Scherz", "Eintrag am 1. April.", (m) => onDate(m, 1, 4)],
    ["calhalloween", "🎃", "Süßes oder Koffein", "Eintrag an Halloween.", (m) => onDate(m, 31, 10)],
    ["calnikolaus", "👢", "Stiefel gefüllt", "Eintrag am Nikolaustag.", (m) => onDate(m, 6, 12)],
    ["calxmas", "🎁", "Stille Nacht, wache Nacht", "Eintrag an Heiligabend.", (m) => onDate(m, 24, 12)],
    ["calsylvester", "🥂", "Jahresabschluss", "Eintrag an Silvester.", (m) => onDate(m, 31, 12)],
    ["calfriday13", "🐈‍⬛", "Pechvogel", "Eintrag an einem Freitag, dem 13.", (m) => logged(m).some((e) => e.timestamp.toDate().getDay() === 5 && e.timestamp.toDate().getDate() === 13)],
    ["calmonday", "😩", "Montagsmonster", "Energy an einem Montag vor 9 Uhr.", (m) => logged(byCategory(m, "energy")).some((e) => e.timestamp.toDate().getDay() === 1 && e.timestamp.toDate().getHours() < 9)],
    ["cal1111", "✨", "Schnapszahl", "Eintrag genau um 11:11 oder 22:22 Uhr.", (m) => logged(m).some((e) => { const d = e.timestamp.toDate(); return [11, 22].includes(d.getHours()) && d.getHours() === d.getMinutes(); })],
  ],

  Casino: [
    ["cas1", "🎰", "Anfängerglück?", "Erstes Casino-Spiel.", (m, a, c) => c.total >= 1],
    ["cas25", "🎟️", "Dauerkarte", "25 Casino-Spiele.", (m, a, c) => c.total >= 25],
    ["cas100", "🪑", "Eigener Barhocker", "100 Casino-Spiele.", (m, a, c) => c.total >= 100],
    ["cas500", "🏨", "Wohnt jetzt hier", "500 Casino-Spiele.", (m, a, c) => c.total >= 500],
    ["cas1000", "🧛", "Kein Tageslicht", "1000 Casino-Spiele.", (m, a, c) => c.total >= 1000],
    ["casall", "🧩", "Komplettpaket", "Alle vier Casino-Spiele ausprobiert.", (m, a, c) => ["Roulette", "Blackjack", "Coin Flip", "Flieger"].every((g) => c.games[g])],
    ["caswin50", "💵", "Taschengeld", "50 Kirks in einem Spiel gewonnen.", (m, a, c) => c.biggestWin >= 50],
    ["caswin250", "💰", "Geldsack", "250 Kirks in einem Spiel gewonnen.", (m, a, c) => c.biggestWin >= 250],
    ["caswin1000", "🤑", "Die Bank hasst dich", "1000 Kirks in einem Spiel gewonnen.", (m, a, c) => c.biggestWin >= 1000],
    ["caswin5000", "🏦", "Bank gesprengt", "5000 Kirks in einem Spiel gewonnen.", (m, a, c) => c.biggestWin >= 5000],
    ["caslose50", "💸", "Lehrgeld", "50 Kirks in einem Spiel verloren.", (m, a, c) => c.biggestLoss >= 50],
    ["caslose250", "📉", "Das tat weh", "250 Kirks in einem Spiel verloren.", (m, a, c) => c.biggestLoss >= 250],
    ["caslose1000", "🕳️", "Schwarzes Loch", "1000 Kirks in einem Spiel verloren.", (m, a, c) => c.biggestLoss >= 1000],
    ["caswins3", "🍀", "Lauf", "3 Siege in Folge.", (m, a, c) => c.bestWinStreak >= 3],
    ["caswins5", "🔥", "Heiße Hand", "5 Siege in Folge.", (m, a, c) => c.bestWinStreak >= 5],
    ["caswins8", "🕵️", "Security ist unterwegs", "8 Siege in Folge.", (m, a, c) => c.bestWinStreak >= 8],
    ["casloss5", "🌧️", "Pechsträhne", "5 Niederlagen in Folge.", (m, a, c) => c.bestLossStreak >= 5],
    ["casloss10", "⛈️", "Verflucht", "10 Niederlagen in Folge.", (m, a, c) => c.bestLossStreak >= 10],
    ["casallinwin", "😎", "Eier aus Stahl", "All-in gewonnen (mindestens 10 Kirks).", (m, a, c) => c.allInWins >= 1],
    ["casallinlose", "🤡", "Alles auf nichts", "All-in verloren (mindestens 10 Kirks).", (m, a, c) => c.allInLosses >= 1],
    ["caswager1000", "🎩", "High Roller", "Insgesamt 1000 Kirks gesetzt.", (m, a, c) => c.wagered >= 1000],
    ["caswager10000", "🛥️", "Yacht-Kunde", "Insgesamt 10.000 Kirks gesetzt.", (m, a, c) => c.wagered >= 10000],
    ["casnight", "🌚", "Nachtschicht", "Zwischen 0 und 4 Uhr gezockt.", (m, a, c) => c.nightGames >= 1],
  ],

  Roulette: [
    ["rou25", "🎡", "Dreht am Rad", "25 Runden Roulette.", (m, a, c) => c.games.Roulette >= 25],
    ["rou100", "🌀", "Schwindelfrei", "100 Runden Roulette.", (m, a, c) => c.games.Roulette >= 100],
    ["rouhit", "🎯", "Volltreffer", "Auf eine einzelne Zahl gesetzt und getroffen.", (m, a, c) => c.directHits >= 1],
    ["rouhit5", "🔮", "Hellseher", "5 Volltreffer auf einzelne Zahlen.", (m, a, c) => c.directHits >= 5],
    ["rouzero", "🟢", "Grüner Daumen", "Auf die 0 gesetzt und getroffen.", (m, a, c) => c.zeroHits >= 1],
  ],

  Blackjack: [
    ["bj25", "🃏", "Kartenhai", "25 Runden Blackjack.", (m, a, c) => c.games.Blackjack >= 25],
    ["bj100", "🦈", "Weißer Hai", "100 Runden Blackjack.", (m, a, c) => c.games.Blackjack >= 100],
    ["bjnatural", "🖤", "21 auf einen Streich", "Einen Blackjack mit den ersten zwei Karten.", (m, a, c) => c.naturals >= 1],
    ["bjnatural10", "♠️", "Kartenzähler", "10 Blackjacks. Reiner Zufall, klar.", (m, a, c) => c.naturals >= 10],
    ["bjdouble", "✌️", "Doppelt hält besser", "Verdoppelt und gewonnen.", (m, a, c) => c.doubleWins >= 1],
    ["bjfive", "🖐️", "Fünf Karten", "Mit 5 oder mehr Karten gewonnen.", (m, a, c) => c.fiveCardWins >= 1],
  ],

  "Coin Flip": [
    ["flip25", "🪙", "Entscheidungsschwach", "25 Münzwürfe.", (m, a, c) => c.games["Coin Flip"] >= 25],
    ["flip100", "⚖️", "Statistiker", "100 Münzwürfe. Es bleibt bei 50/50.", (m, a, c) => c.games["Coin Flip"] >= 100],
  ],

  Flieger: [
    ["fly25", "✈️", "Vielflieger", "25 Flüge.", (m, a, c) => c.games.Flieger >= 25],
    ["fly100", "🧑‍✈️", "Kapitän", "100 Flüge.", (m, a, c) => c.games.Flieger >= 100],
    ["fly3x", "🪂", "Sauber abgesprungen", "Bei mindestens 3x ausgestiegen.", (m, a, c) => c.bestCashout >= 3],
    ["fly10x", "🚀", "Stratosphäre", "Bei mindestens 10x ausgestiegen.", (m, a, c) => c.bestCashout >= 10],
    ["fly25x", "🛰️", "Umlaufbahn", "Bei mindestens 25x ausgestiegen.", (m, a, c) => c.bestCashout >= 25],
    ["fly100x", "👽", "Kontakt aufgenommen", "Bei mindestens 100x ausgestiegen.", (m, a, c) => c.bestCashout >= 100],
    ["flystart", "🛬", "Startabbruch", "Schon bei 1,00x abgestürzt.", (m, a, c) => c.instantCrashes >= 1],
  ],

  Kirks: [
    ["kirk100", "🐖", "Sparschwein", "100 Kirks auf dem Konto.", (m, a, c) => c.balance >= 100],
    ["kirk1000", "💳", "Kreditwürdig", "1000 Kirks auf dem Konto.", (m, a, c) => c.balance >= 1000],
    ["kirk3000", "🏠", "Immobilienhai", "3000 Kirks auf dem Konto.", (m, a, c) => c.balance >= 3000],
    ["kirk10000", "🐉", "Drache auf dem Goldberg", "10.000 Kirks auf dem Konto.", (m, a, c) => c.balance >= 10000],
    ["kirkplus", "📈", "Im Plus", "Insgesamt 200 Kirks Gewinn im Casino.", (m, a, c) => c.net >= 200],
    ["kirkminus", "🧾", "Steuerlich absetzbar", "Insgesamt 200 Kirks Verlust im Casino.", (m, a, c) => c.net <= -200],
    ["kirkbroke", "🥫", "Blank", "Im Casino alles verzockt, 0 Kirks übrig.", (m, a, c) => c.total >= 1 && c.idle && c.balance === 0],
    ["bank1", "🏦", "Bausparer", "Zum ersten Mal Kirks angelegt.", (m, a, c) => c.depositsMade >= 1],
    ["bankearly", "⏳", "Keine Geduld", "Eine Anlage vorzeitig aufgelöst.", (m, a, c) => c.earlyWithdrawals >= 1],
    ["bank30", "🗿", "Diamantenhände", "Eine 30-Tage-Anlage durchgehalten.", (m, a, c) => c.longDeposits >= 1],
    ["bankint100", "🧐", "Privatier", "100 Kirks Zinsen kassiert.", (m, a, c) => c.interestEarned >= 100],
    ["kirkrich", "👑", "Oligarch", "Reichste Person der Gruppe.", (m, a, c) => c.richest],
  ],

  Malochen: [
    ["work1", "👷", "Erster Arbeitstag", "Eine Schicht geschafft. Ab jetzt geht's bergab.", (m, a, c) => c.work.shifts >= 1],
    ["work10", "🧰", "Probezeit bestanden", "10 Schichten.", (m, a, c) => c.work.shifts >= 10],
    ["work50", "📆", "Unbefristet", "50 Schichten.", (m, a, c) => c.work.shifts >= 50],
    ["work200", "🏅", "Betriebsjubiläum", "200 Schichten. Es gibt einen Kugelschreiber.", (m, a, c) => c.work.shifts >= 200],
    ["workall", "🎓", "Lückenloser Lebenslauf", "Alle drei Jobs ausprobiert.", (m, a, c) => c.work.pfandShifts && c.work.kippenShifts && c.work.omaShifts],
    ["workpay25", "🪙", "Mindestlohn", "25 Kirks erarbeitet.", (m, a, c) => c.work.earned >= 25],
    ["workpay250", "💶", "Besserverdiener", "250 Kirks erarbeitet.", (m, a, c) => c.work.earned >= 250],
    ["workpay1000", "🏭", "Arbeiterklasse", "1000 Kirks erarbeitet.", (m, a, c) => c.work.earned >= 1000],
    ["fraud1", "🕵️", "Stempelkartenkünstler", "Zum ersten Mal Arbeitszeitbetrug begangen.", (m, a, c) => c.work.fraud >= 1],
    ["fraud5", "🛌", "Homeoffice-Profi", "5x Arbeitszeitbetrug.", (m, a, c) => c.work.fraud >= 5],
    ["fraud15", "🏖️", "Karteileiche", "15x Arbeitszeitbetrug. Arbeitest du überhaupt?", (m, a, c) => c.work.fraud >= 15],
    ["pfand50", "🍾", "Grüner Daumen", "50 Dosen Pfand gesammelt.", (m, a, c) => c.work.cans >= 50],
    ["pfand500", "🛒", "Einkaufswagen voll", "500 Dosen Pfand gesammelt.", (m, a, c) => c.work.cans >= 500],
    ["pfand2000", "♻️", "Recyclinghof", "2000 Dosen Pfand gesammelt.", (m, a, c) => c.work.cans >= 2000],
    ["pfandbest", "🦅", "Adlerauge", "In einer Runde 24 Dosen erwischt.", (m, a, c) => c.work.bestCans >= 24],
    ["cig20", "🚬", "Erste Schachtel", "Eine Schachtel vollgestopft.", (m, a, c) => c.work.packs >= 1],
    ["cig10p", "🏪", "Kiosk-Lieferant", "10 Schachteln vollgestopft.", (m, a, c) => c.work.packs >= 10],
    ["cigperfect", "🤌", "Feinmotoriker", "Eine Schachtel ohne kaputte Hülse.", (m, a, c) => c.work.perfectPacks >= 1],
    ["cigperfect10", "🦾", "Stopfmaschine", "10 fehlerfreie Schachteln.", (m, a, c) => c.work.perfectPacks >= 10],
    ["oma1", "☎️", "Hallo Oma", "Beim Enkeltrick rechtzeitig aufgelegt.", (m, a, c) => c.work.omaWins >= 1],
    ["oma4", "🎭", "Oscarreif", "Beim Enkeltrick Stufe 4 geschafft.", (m, a, c) => c.work.bestOma >= 4],
    ["omamax", "👑", "Lieblingsenkel", "Eine Oma komplett um den Finger gewickelt.", (m, a, c) => c.work.omaMax >= 1],
    ["jail1", "🚔", "Vorbestraft", "Zum ersten Mal im Knast.", (m, a, c) => c.work.jails >= 1],
    ["jail10", "⛓️", "Stammzelle", "10x im Knast. Dein Name steht an der Tür.", (m, a, c) => c.work.jails >= 10],
    ["social1", "🧹", "Gemeinnützig", "Zum ersten Mal Sozialstunden geleistet.", (m, a, c) => c.work.social >= 1],
    ["social25", "🦺", "Orange steht dir", "25 Sozialstunden geleistet.", (m, a, c) => c.work.social >= 25],
    ["social100", "😇", "Vom Saulus zum Paulus", "100 Sozialstunden geleistet. Ganz ohne Geld.", (m, a, c) => c.work.social >= 100],
    ["bail1", "🔓", "Wahre Freundschaft", "Jemanden aus dem Knast freigekauft.", (m, a, c) => c.work.bailsPaid >= 1],
    ["bailed1", "🤝", "Schuldet dir was", "Aus dem Knast freigekauft worden.", (m, a, c) => c.work.bailedOut >= 1],
  ],
};

for (const [group, list] of Object.entries(EXTRA_ACHIEVEMENTS)) {
  for (const [id, icon, title, desc, check] of list) ACHIEVEMENTS.push({ id, icon, title, desc, check, group });
}
