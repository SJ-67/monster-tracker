// ---------- Kirk-Konto ----------
// Verdiente Kirks werden immer live aus den Einträgen berechnet, in Firestore
// liegt pro Person nur der Saldo aus dem Casino (Gewinne minus Einsätze).
const ML_PER_COIN = 250;
const walletsRef = db.collection("groups").doc(groupId).collection("wallets");
let casinoNet = null; // null = noch nicht geladen
// Schon gebuchter Gewinn, der erst nach der Animation sichtbar werden soll.
let hiddenPayout = 0;

auth.onAuthStateChanged((user) => {
  if (!user) return;
  walletsRef.onSnapshot((snap) => {
    casinoNet = {};
    snap.docs.forEach((d) => (casinoNet[d.data().person] = d.data().net));
    renderCoins();
  });
});

function earnedCoins(person) {
  return coinsFor(allEntries.filter((e) => e.person === person));
}

function coinsFor(mine) {
  const energyMl = mine.filter((e) => e.category === "energy").reduce((sum, e) => sum + (e.volumeMl || 0), 0);
  const drinks = mine.filter((e) => e.category === "beer" && !isAlcoholFree(e.product)).length;
  return Math.floor(energyMl / ML_PER_COIN) + drinks;
}

function coinBalance(person) {
  return earnedCoins(person) + (casinoNet?.[person] || 0);
}

function visibleBalance() {
  return coinBalance(myName()) - hiddenPayout;
}

function bookCoins(amount) {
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
  const toast = document.createElement("div");
  toast.className = "kirk-toast";
  toast.setAttribute("role", "status");
  toast.textContent = `🪙 Du hast ${kirks(earned)} verdient!`;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 2800);
}

function renderCoins() {
  const ready = entriesLoaded && casinoNet;
  const text = ready ? formatCoins(visibleBalance()) : "…";
  document.getElementById("coinBadge").textContent = "🪙 " + text;
  document.getElementById("casinoBalance").textContent = text;
  if (!ready) return;

  const ranking = getGroupPersons()
    .map((p) => [p, p === myName() ? visibleBalance() : coinBalance(p)])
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
  if (payout <= stake) return;
  playDing();
  if (payout >= stake * 10) {
    spawnConfetti();
    playAirhorn();
  }
}

document.querySelectorAll("#casinoTabs .chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#casinoTabs .chip").forEach((b) => b.classList.toggle("selected", b === btn));
    document.querySelectorAll(".casino-game").forEach((g) => g.classList.toggle("hidden", g.id !== "game-" + btn.dataset.game));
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
  const side = randomInt(2) ? "Kopf" : "Zahl";
  const payout = side === choice ? stake * 2 : 0;
  hiddenPayout += payout;
  bookCoins(payout - stake);
  showResult(flipResult, "…");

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
  const index = randomInt(WHEEL.length);
  const n = WHEEL[index];
  const payout = roulettePayout(rouletteBets, n);
  hiddenPayout += payout;
  bookCoins(payout - total);
  showResult(rouletteResult, "Nichts geht mehr …");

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
  }
  bj.over = true;
  const payout = blackjackPayout(bj.player, bj.dealer, bj.stake);
  if (payout) bookCoins(payout);
  const diff = payout - bj.stake;
  let text;
  if (p > 21) text = `Überkauft. ${kirks(bj.stake)} weg.`;
  else if (diff > 0) text = `${isBlackjack(bj.player) ? "Blackjack!" : "Gewonnen!"} +${kirks(diff)}`;
  else if (diff === 0) text = "Unentschieden, Einsatz zurück.";
  else text = `Dealer gewinnt. ${kirks(-diff)} weg.`;
  showResult(bjResult, text, diff > 0 ? "win" : diff < 0 ? "lose" : "");
  renderBlackjack();
  celebrate(payout, bj.stake);
}

document.getElementById("bjDealBtn").addEventListener("click", () => {
  const stake = readStake(bjResult);
  if (!stake) return;
  // Einsatz sofort abbuchen, damit man eine schlechte Hand nicht wegladen kann.
  bookCoins(-stake);
  const deck = newDeck();
  bj = { deck, stake, over: false, player: [deck.pop(), deck.pop()], dealer: [deck.pop(), deck.pop()] };
  showResult(bjResult, `Einsatz: ${kirks(stake)}`);
  if (isBlackjack(bj.player) || isBlackjack(bj.dealer)) finishBlackjack();
  else renderBlackjack();
});

document.getElementById("bjHitBtn").addEventListener("click", () => {
  bj.player.push(bj.deck.pop());
  if (handValue(bj.player) >= 21) finishBlackjack();
  else renderBlackjack();
});

document.getElementById("bjStandBtn").addEventListener("click", finishBlackjack);

document.getElementById("bjDoubleBtn").addEventListener("click", () => {
  bookCoins(-bj.stake);
  bj.stake *= 2;
  bj.player.push(bj.deck.pop());
  finishBlackjack();
});

buildRoulette();
renderRouletteBets();
renderBlackjack();
renderCoins();
