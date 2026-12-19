// ---------- Kirk-Konto ----------
// Verdiente Kirks werden immer live aus den Einträgen berechnet, in Firestore
// liegt pro Person nur der Saldo aus dem Casino (Gewinne minus Einsätze).
// Seit der Gehaltserhöhung bringen Getränke und Erfolge das Fünffache. Ältere
// Einträge zählen zum alten Satz weiter, sonst wären alle schlagartig reich.
const RAISE_AT = Date.parse("2026-12-19T23:00:00+01:00");
const OLD_ML_PER_KIRK = 250;
const ML_PER_KIRK = 50;
const OLD_KIRKS_PER_DRINK = 1;
const KIRKS_PER_DRINK = 5;
const OLD_KIRKS_PER_ACHIEVEMENT = 3;
const KIRKS_PER_ACHIEVEMENT = 15;
const walletsRef = db.collection("groups").doc(groupId).collection("wallets");
const casinoEventsRef = db.collection("groups").doc(groupId).collection("casinoEvents");
const BIG_AMOUNT = 100;
const BIG_SHARE_MIN = 20;
let casinoNet = null; // null = noch nicht geladen
let casinoStats = {}; // Zähler pro Person für die Casino-Erfolge
// Schon gebuchter Gewinn, der erst nach der Animation sichtbar werden soll.
let hiddenPayout = 0;

auth.onAuthStateChanged((user) => {
  if (!user) return;
  walletsRef.onSnapshot((snap) => {
    casinoNet = {};
    casinoStats = {};
    for (const d of snap.docs) {
      const data = d.data();
      casinoNet[data.person] = data.net;
      casinoStats[data.person] = data;
    }
    renderCoins();
    renderBank();
    renderWork();
    if (document.getElementById("view-stats").classList.contains("active")) renderStats();
    announceReadyDeposits();
    if (entriesLoaded) renderAchievements(selectedStatsPerson || myName());
  });
  casinoEventsRef.orderBy("timestamp", "desc").limit(50).onSnapshot((snap) => {
    allCasinoEvents = snap.docs.map((d) => d.data());
    renderVerlauf();
  });
});

function casinoInfo(person) {
  const stats = casinoStats[person] || {};
  const games = stats.games || {};
  const work = stats.work || {};
  const persons = getGroupPersons();
  const own = person === myName();
  // Solange ein Spiel läuft, darf der schon gebuchte Gewinn nichts verraten.
  const hidden = own ? hiddenPayout : 0;
  // Angelegte Kirks gehören weiter zum Vermögen und sind kein Casino-Verlust.
  const deposited = depositedCoins(person);
  const wealth = (p) => coinBalance(p) + depositedCoins(p);
  const balance = wealth(person) - hidden;
  return {
    ...stats,
    games,
    achievements: stats.achievements || [],
    idle: !own || !(flipping || spinning || flight || (bj && !bj.over)),
    total: Object.values(games).reduce((a, b) => a + b, 0),
    work,
    // Nur das Casino-Ergebnis, ohne Lohn und Freikaufen.
    net: (casinoNet?.[person] || 0) + deposited - hidden - (work.earned || 0) + (work.bailsPaid || 0) * BAIL_COST,
    balance: casinoNet ? balance : null,
    richest: !!casinoNet && balance > 0 && persons.length > 1 && persons.every((p) => wealth(p) <= balance),
  };
}

// Verbucht eine Runde in einem einzigen Speichervorgang (spart Firestore-Zugriffe):
// netChange = Kirks, die jetzt noch gutgeschrieben/abgezogen werden, before =
// Guthaben vor dem Einsatz, extras = Zähler für die Erfolge, die um 1 steigen.
function recordGame(game, { before, stake, payout, netChange, extras = [], cashedAt = 0 }) {
  const add = firebase.firestore.FieldValue.increment;
  const diff = payout - stake;
  const old = casinoStats[myName()] || {};
  const update = { person: myName(), net: add(netChange), games: { [game]: add(1) }, wagered: add(stake) };

  if (diff) {
    const won = diff > 0;
    const [streak, best, other, biggest] = won
      ? ["winStreak", "bestWinStreak", "lossStreak", "biggestWin"]
      : ["lossStreak", "bestLossStreak", "winStreak", "biggestLoss"];
    update[streak] = (old[streak] || 0) + 1;
    update[best] = Math.max(old[best] || 0, update[streak]);
    update[other] = 0;
    update[biggest] = Math.max(old[biggest] || 0, Math.abs(diff));
    if (stake >= 10 && stake === before) update[won ? "allInWins" : "allInLosses"] = add(1);
  }
  if (cashedAt) update.bestCashout = Math.max(old.bestCashout || 0, cashedAt);
  if (new Date().getHours() < 4) update.nightGames = add(1);
  for (const key of extras) update[key] = add(1);
  casinoNet[myName()] = (casinoNet[myName()] || 0) + netChange;
  walletsRef.doc(encodeURIComponent(myName())).set(update, { merge: true });
}

// Meldet große Ergebnisse im Verlauf für alle: ab 100 Kirks, oder ab 20, wenn es
// mindestens die Hälfte des Guthabens war.
function reportBigResult(game, before, diff) {
  const amount = Math.abs(diff);
  if (amount < BIG_AMOUNT && (amount < BIG_SHARE_MIN || amount < before / 2)) return;
  casinoEventsRef.add({ person: myName(), game, diff, timestamp: firebase.firestore.FieldValue.serverTimestamp() });
}

function achievementCoins(person) {
  const unlocked = new Set(casinoStats[person]?.achievements || []);
  // Nach der Gehaltserhöhung freigeschaltete stehen zusätzlich in achievementsNew.
  const fullPay = new Set(casinoStats[person]?.achievementsNew || []);
  return ACHIEVEMENTS.filter((a) => unlocked.has(a.id)).reduce(
    (sum, a) => sum + (fullPay.has(a.id) ? KIRKS_PER_ACHIEVEMENT : OLD_KIRKS_PER_ACHIEVEMENT),
    0
  );
}

// Schreibt neu freigeschaltete Erfolge ins Konto, die Kirks dafür ergeben sich daraus.
function creditAchievements(unlockedIds) {
  if (!casinoNet) return;
  const stored = new Set(casinoStats[myName()]?.achievements || []);
  const fresh = ACHIEVEMENTS.filter((a) => unlockedIds.has(a.id) && !stored.has(a.id)).map((a) => a.id);
  if (!fresh.length) return;
  const ids = firebase.firestore.FieldValue.arrayUnion(...fresh);
  walletsRef.doc(encodeURIComponent(myName())).set(
    { person: myName(), achievements: ids, achievementsNew: ids },
    { merge: true }
  );
  const label = fresh.length === 1 ? "Erfolg" : `${fresh.length} Erfolge`;
  showKirkToast(`${label}: ${kirks(fresh.length * KIRKS_PER_ACHIEVEMENT)} verdient!`);
}

function earnedCoins(person) {
  return coinsFor(allEntries.filter((e) => e.person === person)) + achievementCoins(person);
}

function coinsFor(mine) {
  // Gerade erst gespeicherte Einträge haben noch keine fertige Zeit, sind also neu.
  const isOld = (e) => typeof e.timestamp?.toMillis === "function" && e.timestamp.toMillis() < RAISE_AT;
  const pay = (entries, mlPerKirk, kirksPerDrink) => {
    const energyMl = entries.filter((e) => e.category === "energy").reduce((sum, e) => sum + (e.volumeMl || 0), 0);
    const drinks = entries.filter((e) => e.category === "beer" && !isAlcoholFree(e.product)).length;
    return Math.floor(energyMl / mlPerKirk) + drinks * kirksPerDrink;
  };
  return (
    pay(mine.filter(isOld), OLD_ML_PER_KIRK, OLD_KIRKS_PER_DRINK) +
    pay(mine.filter((e) => !isOld(e)), ML_PER_KIRK, KIRKS_PER_DRINK)
  );
}

function coinBalance(person) {
  return earnedCoins(person) + (casinoNet?.[person] || 0);
}

function visibleBalance() {
  return coinBalance(myName()) - hiddenPayout;
}

// true, solange das Ergebnis schon feststeht, aber die Animation noch läuft.
function resultHidden() {
  return flipping || spinning;
}

function bookCoins(amount) {
  // Sofort lokal verbuchen, damit man denselben Kirk nicht zweimal setzen kann,
  // bevor Firestore die Änderung zurückmeldet.
  casinoNet[myName()] = (casinoNet[myName()] || 0) + amount;
  walletsRef.doc(encodeURIComponent(myName())).set(
    { person: myName(), net: firebase.firestore.FieldValue.increment(amount) },
    { merge: true }
  );
}

function formatCoins(n) {
  return n.toLocaleString("de-DE");
}

function kirks(n) {
  return `${formatCoins(n)} ${n === 1 ? "Kirk" : "Kirks"}`;
}

// Vor dem Speichern aufrufen, solange der neue Eintrag noch nicht in allEntries ist.
function showEarnedKirks(entry) {
  if (!entriesLoaded) return;
  const mine = allEntries.filter((e) => e.person === myName());
  const earned = coinsFor([...mine, entry]) - coinsFor(mine);
  if (!earned) return;
  showKirkToast(`Du hast ${kirks(earned)} verdient!`);
}

function showKirkToast(text) {
  const toast = document.createElement("div");
  toast.className = "kirk-toast";
  toast.textContent = "🪙 " + text;
  document.getElementById("kirkToasts").appendChild(toast);
  setTimeout(() => toast.remove(), 3200);
}

function renderCoins() {
  const ready = entriesLoaded && casinoNet;
  const text = ready ? formatCoins(visibleBalance()) : "…";
  document.getElementById("coinBadge").textContent = "🪙 " + text;
  document.getElementById("casinoBalance").textContent = text;
  if (!ready) return;

  const ranking = getGroupPersons()
    .map((p) => [p, (p === myName() ? visibleBalance() : coinBalance(p)) + depositedCoins(p)])
    .sort((a, b) => b[1] - a[1]);
  document.getElementById("richList").innerHTML = ranking
    .map(([name, coins], i) => rankRow(i, name, "🪙 " + formatCoins(coins)))
    .join("");
}

document.getElementById("coinBadge").addEventListener("click", () => switchView("casino"));

// ---------- Gemeinsames ----------
function randomInt(max) {
  const limit = Math.floor(2 ** 32 / max) * max;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % max;
}

const stakeInput = document.getElementById("stakeInput");

document.querySelectorAll("#stakeChips [data-stake]").forEach((btn) => {
  btn.addEventListener("click", () => (stakeInput.value = btn.dataset.stake));
});
document.getElementById("allInBtn").addEventListener("click", () => {
  stakeInput.value = Math.max(0, visibleBalance() - rouletteTotal());
});

// Gibt den Einsatz zurück oder null (mit Hinweis), wenn er nicht drin ist.
function readStake(messageEl, alreadyPlaced = 0) {
  if (!entriesLoaded || !casinoNet) return null;
  const stake = Number(stakeInput.value);
  if (!Number.isInteger(stake) || stake < 1) {
    showResult(messageEl, "Setz mindestens 1 Kirk.", "lose");
    return null;
  }
  if (stake + alreadyPlaced > visibleBalance()) {
    showResult(messageEl, "So viele Kirks hast du nicht.", "lose");
    return null;
  }
  return stake;
}

function showResult(el, text, kind = "") {
  el.textContent = text;
  el.className = "casino-result " + kind;
}

function celebrate(payout, stake) {
  if (payout < stake) return soundLose();
  if (payout === stake) return;
  const big = payout >= stake * 10;
  soundWin(big);
  if (big) spawnConfetti();
}

document.querySelectorAll("#casinoTabs .chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#casinoTabs .chip").forEach((b) => b.classList.toggle("selected", b === btn));
    document.querySelectorAll(".casino-game").forEach((g) => g.classList.toggle("hidden", g.id !== "game-" + btn.dataset.game));
    document.querySelector('label[for="stakeInput"]').textContent = btn.dataset.game === "bank" ? "Betrag" : "Einsatz";
  });
});

// ---------- Coin Flip ----------
const coinEl = document.getElementById("flipCoin");
const flipResult = document.getElementById("flipResult");
let coinTurns = 0;
let flipping = false;

function flipCoin(choice) {
  if (flipping) return;
  const stake = readStake(flipResult);
  if (!stake) return;
  flipping = true;
  const before = visibleBalance();
  const side = randomInt(2) ? "Kopf" : "Zahl";
  const payout = side === choice ? stake * 2 : 0;
  hiddenPayout += payout;
  recordGame("Coin Flip", { before, stake, payout, netChange: payout - stake });
  showResult(flipResult, "…");
  soundCoinFlip(1.5);

  coinTurns = (Math.ceil(coinTurns / 360) + 5) * 360 + (side === "Zahl" ? 180 : 0);
  coinEl.style.transform = `rotateY(${coinTurns}deg)`;
  setTimeout(() => {
    flipping = false;
    hiddenPayout -= payout;
    renderCoins();
    showResult(
      flipResult,
      payout ? `${side}! Du gewinnst ${kirks(stake)}` : `${side}. ${kirks(stake)} weg.`,
      payout ? "win" : "lose"
    );
    celebrate(payout, stake);
    reportBigResult("Coin Flip", before, payout - stake);
    renderAchievements(selectedStatsPerson || myName());
  }, 1600);
}

document.querySelectorAll("[data-flip]").forEach((btn) => {
  btn.addEventListener("click", () => flipCoin(btn.dataset.flip));
});

// ---------- Roulette ----------
const WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const numberColor = (n) => (n === 0 ? "green" : RED.has(n) ? "red" : "black");

// pays = Auszahlung inklusive Einsatz
const OUTSIDE_BETS = {
  low: { label: "1–18", pays: 2, wins: (n) => n >= 1 && n <= 18 },
  even: { label: "Gerade", pays: 2, wins: (n) => n > 0 && n % 2 === 0 },
  red: { label: "Rot", pays: 2, wins: (n) => numberColor(n) === "red" },
  black: { label: "Schwarz", pays: 2, wins: (n) => numberColor(n) === "black" },
  odd: { label: "Ungerade", pays: 2, wins: (n) => n % 2 === 1 },
  high: { label: "19–36", pays: 2, wins: (n) => n >= 19 },
  dozen1: { label: "1–12", pays: 3, wins: (n) => n >= 1 && n <= 12 },
  dozen2: { label: "13–24", pays: 3, wins: (n) => n >= 13 && n <= 24 },
  dozen3: { label: "25–36", pays: 3, wins: (n) => n >= 25 },
};

const wheelEl = document.getElementById("rouletteWheel");
const rouletteTable = document.getElementById("rouletteTable");
const rouletteResult = document.getElementById("rouletteResult");
let rouletteBets = {};
let wheelAngle = 0;
let spinning = false;

function rouletteTotal() {
  return Object.values(rouletteBets).reduce((a, b) => a + b, 0);
}

function buildRoulette() {
  const seg = 360 / WHEEL.length;
  const colors = { green: "#1f9d55", red: "#c0303f", black: "#20242c" };
  const stops = WHEEL.map((n, i) => `${colors[numberColor(n)]} ${i * seg}deg ${(i + 1) * seg}deg`).join(",");
  wheelEl.style.background = `conic-gradient(from ${-seg / 2}deg, ${stops})`;
  wheelEl.innerHTML = WHEEL.map((n, i) => `<span style="transform:rotate(${i * seg}deg)">${n}</span>`).join("");

  const cell = (key, label, cls) => `<button type="button" class="bet-cell ${cls}" data-bet="${key}">${label}</button>`;
  let html = cell("0", "0", "green wide");
  for (let n = 1; n <= 36; n++) html += cell(String(n), n, numberColor(n));
  for (const [key, bet] of Object.entries(OUTSIDE_BETS)) html += cell(key, bet.label, "outside " + key);
  rouletteTable.innerHTML = html;
  rouletteTable.querySelectorAll(".bet-cell").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (spinning) return;
      const stake = readStake(rouletteResult, rouletteTotal());
      if (!stake) return;
      rouletteBets[btn.dataset.bet] = (rouletteBets[btn.dataset.bet] || 0) + stake;
      renderRouletteBets();
      soundChip();
    });
  });
}

function renderRouletteBets() {
  rouletteTable.querySelectorAll(".bet-cell").forEach((btn) => {
    const amount = rouletteBets[btn.dataset.bet];
    if (amount) btn.dataset.amount = formatCoins(amount);
    else delete btn.dataset.amount;
  });
  const total = rouletteTotal();
  showResult(rouletteResult, total ? `Gesetzt: ${kirks(total)}` : "Tipp auf Felder, um zu setzen.");
}

function roulettePayout(bets, n) {
  return Object.entries(bets).reduce((sum, [key, amount]) => {
    const bet = OUTSIDE_BETS[key];
    if (bet) return sum + (bet.wins(n) ? amount * bet.pays : 0);
    return sum + (Number(key) === n ? amount * 36 : 0);
  }, 0);
}

document.getElementById("rouletteClearBtn").addEventListener("click", () => {
  if (spinning) return;
  rouletteBets = {};
  renderRouletteBets();
});

document.getElementById("rouletteSpinBtn").addEventListener("click", () => {
  if (spinning) return;
  const total = rouletteTotal();
  if (!total) return showResult(rouletteResult, "Erst auf ein Feld setzen.", "lose");
  if (total > visibleBalance()) return showResult(rouletteResult, "So viele Kirks hast du nicht.", "lose");
  spinning = true;
  const before = visibleBalance();
  const index = randomInt(WHEEL.length);
  const n = WHEEL[index];
  const payout = roulettePayout(rouletteBets, n);
  hiddenPayout += payout;
  const extras = rouletteBets[n] ? ["directHits", ...(n === 0 ? ["zeroHits"] : [])] : [];
  recordGame("Roulette", { before, stake: total, payout, netChange: payout - total, extras });
  showResult(rouletteResult, "Nichts geht mehr …");
  soundRouletteSpin(4.2);

  wheelAngle = (Math.ceil(wheelAngle / 360) + 5) * 360 - index * (360 / WHEEL.length);
  wheelEl.style.transform = `rotate(${wheelAngle}deg)`;
  setTimeout(() => {
    spinning = false;
    hiddenPayout -= payout;
    rouletteBets = {};
    renderRouletteBets();
    renderCoins();
    const color = { green: "Grün", red: "Rot", black: "Schwarz" }[numberColor(n)];
    const diff = payout - total;
    const outcome = diff > 0 ? `Gewinn: ${kirks(diff)}` : diff === 0 ? "Einsatz zurück." : `${kirks(-diff)} weg.`;
    showResult(rouletteResult, `${n} ${color}. ${outcome}`, diff > 0 ? "win" : diff < 0 ? "lose" : "");
    celebrate(payout, total);
    reportBigResult("Roulette", before, diff);
    renderAchievements(selectedStatsPerson || myName());
  }, 4300);
});

// ---------- Blackjack ----------
const bjResult = document.getElementById("bjResult");
let bj = null; // { deck, player, dealer, stake, over }

function newDeck() {
  const deck = [];
  for (let d = 0; d < 6; d++)
    for (const suit of ["♠", "♥", "♦", "♣"])
      for (const rank of ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]) deck.push({ rank, suit });
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function handValue(cards) {
  let sum = 0;
  let aces = 0;
  for (const { rank } of cards) {
    if (rank === "A") aces++;
    sum += rank === "A" ? 11 : Number(rank) || 10;
  }
  while (sum > 21 && aces) {
    sum -= 10;
    aces--;
  }
  return sum;
}

const isBlackjack = (cards) => cards.length === 2 && handValue(cards) === 21;

function blackjackPayout(player, dealer, stake) {
  const p = handValue(player);
  const d = handValue(dealer);
  if (p > 21) return 0;
  if (isBlackjack(player) !== isBlackjack(dealer)) return isBlackjack(player) ? Math.floor(stake * 2.5) : 0;
  if (d > 21 || p > d) return stake * 2;
  return p === d ? stake : 0;
}

function renderBlackjack() {
  const card = (c) => `<div class="playing-card ${"♥♦".includes(c.suit) ? "red" : ""}">${c.rank}<span>${c.suit}</span></div>`;
  const back = `<div class="playing-card back"></div>`;
  const dealerCards = !bj ? "" : bj.over ? bj.dealer.map(card).join("") : card(bj.dealer[0]) + back;
  document.getElementById("bjDealer").innerHTML = dealerCards || back + back;
  document.getElementById("bjPlayer").innerHTML = bj ? bj.player.map(card).join("") : back + back;
  document.getElementById("bjDealerSum").textContent = bj ? handValue(bj.over ? bj.dealer : bj.dealer.slice(0, 1)) : "";
  document.getElementById("bjPlayerSum").textContent = bj ? handValue(bj.player) : "";

  const running = !!bj && !bj.over;
  document.getElementById("bjDealBtn").classList.toggle("hidden", running);
  document.getElementById("bjHitBtn").classList.toggle("hidden", !running);
  document.getElementById("bjStandBtn").classList.toggle("hidden", !running);
  document.getElementById("bjDoubleBtn").classList.toggle("hidden", !running || bj.player.length !== 2 || bj.stake > visibleBalance());
}

function finishBlackjack() {
  const p = handValue(bj.player);
  if (p <= 21 && !isBlackjack(bj.player)) {
    while (handValue(bj.dealer) < 17) bj.dealer.push(bj.deck.pop());
    soundCards(bj.dealer.length - 1);
  }
  bj.over = true;
  const payout = blackjackPayout(bj.player, bj.dealer, bj.stake);
  const diff = payout - bj.stake;
  let text;
  if (p > 21) text = `Überkauft. ${kirks(bj.stake)} weg.`;
  else if (diff > 0) text = `${isBlackjack(bj.player) ? "Blackjack!" : "Gewonnen!"} +${kirks(diff)}`;
  else if (diff === 0) text = "Unentschieden, Einsatz zurück.";
  else text = `Dealer gewinnt. ${kirks(-diff)} weg.`;
  showResult(bjResult, text, diff > 0 ? "win" : diff < 0 ? "lose" : "");
  renderBlackjack();
  celebrate(payout, bj.stake);
  const extras = [];
  if (isBlackjack(bj.player)) extras.push("naturals");
  if (diff > 0 && bj.doubled) extras.push("doubleWins");
  if (diff > 0 && bj.player.length >= 5) extras.push("fiveCardWins");
  recordGame("Blackjack", { before: bj.before, stake: bj.stake, payout, netChange: payout, extras });
  reportBigResult("Blackjack", bj.before, diff);
}

document.getElementById("bjDealBtn").addEventListener("click", () => {
  const stake = readStake(bjResult);
  if (!stake) return;
  // Einsatz sofort abbuchen, damit man eine schlechte Hand nicht wegladen kann.
  const before = visibleBalance();
  bookCoins(-stake);
  const deck = newDeck();
  bj = { deck, stake, before, over: false, player: [deck.pop(), deck.pop()], dealer: [deck.pop(), deck.pop()] };
  showResult(bjResult, `Einsatz: ${kirks(stake)}`);
  soundCards(4);
  if (isBlackjack(bj.player) || isBlackjack(bj.dealer)) finishBlackjack();
  else renderBlackjack();
});

document.getElementById("bjHitBtn").addEventListener("click", () => {
  bj.player.push(bj.deck.pop());
  soundCards(1);
  if (handValue(bj.player) >= 21) finishBlackjack();
  else renderBlackjack();
});

document.getElementById("bjStandBtn").addEventListener("click", finishBlackjack);

document.getElementById("bjDoubleBtn").addEventListener("click", () => {
  bookCoins(-bj.stake);
  bj.stake *= 2;
  bj.doubled = true;
  bj.player.push(bj.deck.pop());
  finishBlackjack();
});

// ---------- Flieger ----------
const PLANE_GROWTH = 0.13; // 2x nach rund 5 s, 10x nach rund 18 s
const PLANE_MAX = 1000;
const planeSky = document.getElementById("planeSky");
const planeShape = document.getElementById("planeShape");
const planeResult = document.getElementById("planeResult");
const planeStartBtn = document.getElementById("planeStartBtn");
const planeCashBtn = document.getElementById("planeCashBtn");
let flight = null; // { stake, crashAt, startedAt }
let planeHistory = [];

// Chance, mindestens x zu erreichen, ist 0,97/x. Bei jeder Ausstiegs-Strategie
// behält das Haus damit im Schnitt 3 %, ähnlich wie beim Roulette.
function randomCrashPoint() {
  const u = (randomInt(1000000) + 1) / 1000000;
  return Math.min(PLANE_MAX, Math.max(1, Math.floor(97 / u) / 100));
}

function planeMultiplierAt(seconds) {
  return Math.floor(Math.exp(PLANE_GROWTH * seconds) * 100) / 100;
}

function formatMultiplier(x) {
  return x.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "x";
}

function drawPlane(seconds) {
  const span = Math.max(8, seconds);
  const top = Math.max(1, Math.exp(PLANE_GROWTH * seconds) - 1);
  const point = (s) => [20 + (s / span) * 245, 160 - ((Math.exp(PLANE_GROWTH * s) - 1) / top) * 120];
  const points = Array.from({ length: 31 }, (_, i) => point((seconds * i) / 30));
  document.getElementById("planeTrail").setAttribute("d", "M" + points.map((p) => p.map((v) => v.toFixed(1)).join(" ")).join(" L"));
  const [x, y] = points[30];
  const [px, py] = points[29];
  const angle = seconds ? (Math.atan2(y - py, x - px) * 180) / Math.PI : 0;
  planeShape.style.transform = `translate(${x}px, ${y}px) rotate(${angle}deg)`;
  return [x, y];
}

function planeSeconds() {
  return (performance.now() - flight.startedAt) / 1000;
}

function planeFrame() {
  if (!flight) return;
  const seconds = planeSeconds();
  const multiplier = planeMultiplierAt(seconds);
  if (multiplier >= flight.crashAt) return endFlight(null);
  document.getElementById("planeMultiplier").textContent = formatMultiplier(multiplier);
  soundEngineUpdate(multiplier);
  planeCashBtn.textContent = `Aussteigen mit ${kirks(Math.floor(flight.stake * multiplier))}`;
  drawPlane(seconds);
  requestAnimationFrame(planeFrame);
}

// cashedAt = Multiplikator beim Ausstieg, null = abgestürzt
function endFlight(cashedAt) {
  const { stake, before, crashAt } = flight;
  flight = null;
  soundEngineStop();
  planeStartBtn.classList.remove("hidden");
  planeCashBtn.classList.add("hidden");
  document.getElementById("planeMultiplier").textContent = formatMultiplier(cashedAt ?? crashAt);

  planeHistory = [crashAt, ...planeHistory].slice(0, 8);
  document.getElementById("planeHistory").innerHTML = planeHistory
    .map((x) => `<span class="${x >= 2 ? "high" : ""}">${formatMultiplier(x)}</span>`)
    .join("");

  if (cashedAt === null) {
    const [x] = drawPlane(Math.log(crashAt) / PLANE_GROWTH);
    planeSky.classList.add("crashed");
    soundCrash();
    planeShape.getBoundingClientRect(); // Position festschreiben, damit der Sturz animiert wird
    planeShape.classList.add("falling");
    planeShape.style.transform = `translate(${Math.min(280, x + 25)}px, 210px) rotate(80deg)`;
    showResult(planeResult, `Abgestürzt bei ${formatMultiplier(crashAt)}. ${kirks(stake)} weg.`, "lose");
    recordGame("Flieger", { before, stake, payout: 0, netChange: 0, extras: crashAt === 1 ? ["instantCrashes"] : [] });
    reportBigResult("Flieger", before, -stake);
    return;
  }
  const payout = Math.floor(stake * cashedAt);
  const profit = payout - stake;
  showResult(
    planeResult,
    `${profit ? `+${kirks(profit)}` : "Einsatz zurück"} bei ${formatMultiplier(cashedAt)}. Absturz wäre bei ${formatMultiplier(crashAt)} gewesen.`,
    profit ? "win" : ""
  );
  celebrate(payout, stake);
  recordGame("Flieger", { before, stake, payout, netChange: payout, cashedAt });
  reportBigResult("Flieger", before, profit);
}

planeStartBtn.addEventListener("click", () => {
  if (flight) return;
  const stake = readStake(planeResult);
  if (!stake) return;
  const before = visibleBalance();
  bookCoins(-stake);
  planeSky.classList.remove("crashed");
  planeShape.classList.remove("falling");
  flight = { stake, before, crashAt: randomCrashPoint(), startedAt: performance.now() };
  planeStartBtn.classList.add("hidden");
  planeCashBtn.classList.remove("hidden");
  showResult(planeResult, `Einsatz: ${kirks(stake)}`);
  soundEngineStart();
  planeFrame();
});

planeCashBtn.addEventListener("click", () => {
  if (!flight) return;
  // Zeit neu messen: das zuletzt gezeichnete Bild kann älter sein als der Absturz.
  const multiplier = planeMultiplierAt(planeSeconds());
  endFlight(multiplier >= flight.crashAt ? null : multiplier);
});

// ---------- Bank ----------
const BANK_TERMS = [
  { days: 1, percent: 3 },
  { days: 3, percent: 10 },
  { days: 7, percent: 25 },
  { days: 30, percent: 120 },
];
// Obergrenze, damit große Guthaben nicht allein durch Zinsen davonziehen.
const BANK_LIMIT = 500;
// Mindestbetrag, ab dem trotz Abrunden mindestens 1 Kirk Zinsen rauskommt.
const bankMin = (term) => Math.max(10, Math.ceil(100 / term.percent));
const bankResult = document.getElementById("bankResult");
const bankDepositBtn = document.getElementById("bankDepositBtn");
let bankTerm = BANK_TERMS[2];
let bankBusy = false;
let confirmingId = null; // Anlage, deren vorzeitige Auflösung einmal angetippt wurde

function depositsOf(person) {
  return Object.entries(casinoStats[person]?.deposits || {})
    .map(([id, d]) => ({ id, ...d }))
    .sort((a, b) => a.endsAt - b.endsAt);
}

function depositedCoins(person) {
  return depositsOf(person).reduce((sum, d) => sum + d.amount, 0);
}

const depositPayout = (amount, percent) => amount + Math.floor((amount * percent) / 100);

// Uhrzeit vom Webserver, sonst könnte man die Handy-Uhr vorstellen.
async function serverNow() {
  const res = await fetch("manifest.json", { cache: "no-store" });
  return new Date(res.headers.get("date")).getTime();
}

function remainingTime(ms) {
  const minutes = Math.ceil(ms / 60000);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days) return `noch ${days} T ${hours} Std`;
  return hours ? `noch ${hours} Std ${minutes % 60} Min` : `noch ${minutes} Min`;
}

function renderBank() {
  document.getElementById("bankTerms").innerHTML = BANK_TERMS.map(
    (t) => `<button type="button" class="bank-term ${t === bankTerm ? "selected" : ""}" data-days="${t.days}" aria-pressed="${t === bankTerm}">
      <strong>+${t.percent} %</strong>${t.days === 1 ? "1 Tag" : t.days + " Tage"}
    </button>`
  ).join("");

  const amount = Number(stakeInput.value);
  const until = new Date(Date.now() + bankTerm.days * DAY_MS).toLocaleDateString("de-DE", { weekday: "short", day: "numeric", month: "numeric" });
  document.getElementById("bankPreview").textContent =
    Number.isInteger(amount) && amount >= bankMin(bankTerm)
      ? `Aus ${kirks(amount)} werden ${formatCoins(depositPayout(amount, bankTerm.percent))} am ${until}`
      : `Bei dieser Laufzeit mindestens ${bankMin(bankTerm)} Kirks.`;

  const deposits = depositsOf(myName());
  document.getElementById("bankUsed").textContent = `${formatCoins(depositedCoins(myName()))}/${BANK_LIMIT}`;
  document.getElementById("bankList").innerHTML =
    deposits
      .map((d) => {
        const ready = d.endsAt <= Date.now();
        const label = ready ? "Abholen" : d.id === confirmingId ? "Ohne Zinsen?" : "Auflösen";
        return `<div class="entry-item bank-item ${ready ? "ready" : ""}">
          <div>
            <div>${formatCoins(d.amount)} → ${kirks(depositPayout(d.amount, d.percent))}</div>
            <div class="meta">+${d.percent} % · ${ready ? "fertig" : remainingTime(d.endsAt - Date.now())}</div>
          </div>
          <button type="button" class="chip ${ready ? "selected" : ""}" data-deposit="${d.id}">${label}</button>
        </div>`;
      })
      .join("") || `<div class="hint">Noch nichts angelegt.</div>`;
}

function announceReadyDeposits() {
  const key = "mt_bank_announced";
  const announced = new Set(JSON.parse(localStorage.getItem(key) || "[]"));
  const ready = depositsOf(myName()).filter((d) => d.endsAt <= Date.now() && !announced.has(d.id));
  if (!ready.length) return;
  localStorage.setItem(key, JSON.stringify([...announced, ...ready.map((d) => d.id)].slice(-30)));
  showKirkToast("Deine Anlage in der Bank ist fertig!");
}

async function runBankAction(action) {
  if (bankBusy) return;
  bankBusy = true;
  bankDepositBtn.disabled = true;
  try {
    await action();
  } catch (e) {
    const limit = e.code === "resource-exhausted"; // Gratis-Tageslimit von Firestore
    showResult(bankResult, limit ? "Die Datenbank ist für heute voll. Ab 9 Uhr geht's wieder." : "Das hat nicht geklappt. Hast du Internet?", "lose");
  }
  bankBusy = false;
  bankDepositBtn.disabled = false;
  renderBank();
}

bankDepositBtn.addEventListener("click", () => {
  const amount = readStake(bankResult);
  if (!amount) return;
  if (amount < bankMin(bankTerm)) return showResult(bankResult, `Bei dieser Laufzeit mindestens ${bankMin(bankTerm)} Kirks.`, "lose");
  const free = BANK_LIMIT - depositedCoins(myName());
  if (amount > free) return showResult(bankResult, `Maximal ${BANK_LIMIT} Kirks insgesamt, frei sind noch ${formatCoins(free)}.`, "lose");

  const { days, percent } = bankTerm;
  runBankAction(async () => {
    const startedAt = await serverNow();
    const add = firebase.firestore.FieldValue.increment;
    const id = Date.now().toString(36) + randomInt(1e6).toString(36);
    await db.runTransaction(async (t) => {
      const ref = walletsRef.doc(encodeURIComponent(myName()));
      const used = Object.values((await t.get(ref)).data()?.deposits || {}).reduce((sum, d) => sum + d.amount, 0);
      if (used + amount > BANK_LIMIT) throw new Error("limit");
      t.set(
        ref,
        { person: myName(), net: add(-amount), depositsMade: add(1), deposits: { [id]: { amount, percent, days, endsAt: startedAt + days * DAY_MS } } },
        { merge: true }
      );
    });
    soundChip();
    showResult(bankResult, `${kirks(amount)} angelegt.`, "win");
  });
});

document.getElementById("bankList").addEventListener("click", (ev) => {
  const id = ev.target.closest("[data-deposit]")?.dataset.deposit;
  const deposit = depositsOf(myName()).find((d) => d.id === id);
  if (!deposit || bankBusy) return;
  if (deposit.endsAt > Date.now() && confirmingId !== id) {
    confirmingId = id;
    return renderBank();
  }
  confirmingId = null;
  const wantsInterest = deposit.endsAt <= Date.now();
  runBankAction(async () => {
    const now = await serverNow();
    const early = deposit.endsAt > now;
    if (early && wantsInterest) return showResult(bankResult, "Die Laufzeit ist noch nicht vorbei.", "lose");
    const { increment, delete: remove } = firebase.firestore.FieldValue;
    const payout = early ? deposit.amount : depositPayout(deposit.amount, deposit.percent);
    const interest = payout - deposit.amount;
    await db.runTransaction(async (t) => {
      const ref = walletsRef.doc(encodeURIComponent(myName()));
      // Schon auf einem anderen Gerät abgeholt -> nicht doppelt auszahlen.
      if (!(await t.get(ref)).data()?.deposits?.[id]) throw new Error("already paid");
      const update = { [`deposits.${id}`]: remove(), net: increment(payout) };
      if (early) update.earlyWithdrawals = increment(1);
      else update.interestEarned = increment(interest);
      if (!early && deposit.days === 30) update.longDeposits = increment(1);
      t.update(ref, update);
    });
    showResult(bankResult, early ? `${kirks(payout)} zurück, ohne Zinsen.` : `${kirks(payout)} ausgezahlt, davon ${formatCoins(interest)} Zinsen!`, early ? "" : "win");
    if (!early) soundWin(false);
  });
});

document.getElementById("bankTerms").addEventListener("click", (ev) => {
  const days = Number(ev.target.closest("[data-days]")?.dataset.days);
  if (!days) return;
  bankTerm = BANK_TERMS.find((t) => t.days === days);
  renderBank();
});
stakeInput.addEventListener("input", renderBank);
document.getElementById("stakeChips").addEventListener("click", renderBank);
setInterval(() => {
  if (casinoVisible()) renderBank();
}, 30000);

buildRoulette();
renderRouletteBets();
renderBlackjack();
drawPlane(0);
renderBank();
renderCoins();
