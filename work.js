// ---------- Malochen ----------
// Drei Minispiele, insgesamt 3 Runden pro Tag und Person. Faustregel für die
// Löhne: Ein ganzer Arbeitstag bringt im Schnitt etwas weniger als eine Dose.
// Gespeichert werden nur Zähler im Kirk-Konto (Feld "work"), keine Einzelrunden.
const WORK_ROUNDS_PER_DAY = 3;
const FRAUD_CHANCE = 34; // von 1000, bei 3 Runden am Tag also etwa alle 10 Tage
const FRAUD_PAY = 50;
const JAIL_MS = 2 * 60 * 60 * 1000;
const BAIL_COST = 5;

const FRAUD_LINES = [
  "Du hast 9 Stunden aufgeschrieben und warst 8 davon auf dem Klo.",
  "Ein Kollege hat dich eingestempelt, während du im Bett lagst.",
  "Du hast zum dritten Mal dieselbe Oma beerdigt.",
  "Deine Maus hat sich den ganzen Tag bewegt. Dank Ventilator.",
  "Du hast die Raucherpause als Außentermin abgerechnet.",
  "Zwei Stunden Überstunden, geleistet im Schlaf.",
];

const JOBS = {
  pfand: { icon: "🍾", name: "Pfand sammeln", pay: "bis 2 Kirks", info: "30 Sekunden Dosen antippen, bevor ein anderer sie holt." },
  kippen: { icon: "🚬", name: "Kippen stopfen", pay: "1 bis 2 Kirks", info: "Halten zum Füllen, nach rechts wischen zum Stopfen." },
  oma: { icon: "👵", name: "Enkeltrick", pay: "1 bis 8 Kirks", info: "Richtig antworten oder 2 Stunden Knast.", socialInfo: "Richtig antworten, sonst fliegst du auf." },
};

const workStage = document.getElementById("workStage");
const workResult = document.getElementById("workResult");
let activeJob = null;
let workStarting = false;
// Sozialstunden: ohne bezahlte Runden (oder im Knast) unbezahlt weiterspielen.
// Zählt nur als Sozialstunde, nicht für Lohn, Knast oder die anderen Erfolge.
let unpaid = false;
const wageText = (pay) => (unpaid ? "Lohn: ein feuchter Händedruck." : `+${kirks(pay)}`);

const workOf = (person) => casinoStats[person]?.work || {};
const dayKey = (ms) => new Date(ms).toLocaleDateString("sv-SE");
const jailedUntil = (person) => casinoStats[person]?.jailUntil || 0;

function roundsLeft(now) {
  const work = workOf(myName());
  return work.day === dayKey(now) ? Math.max(0, WORK_ROUNDS_PER_DAY - (work.rounds || 0)) : WORK_ROUNDS_PER_DAY;
}

function renderWork() {
  const now = Date.now();
  const left = roundsLeft(now);
  const jail = jailedUntil(myName());
  const jailed = jail > now;
  const social = activeJob ? unpaid : jailed || !left;
  document.getElementById("workRounds").textContent = social ? "🧹 Sozialstunden" : `Noch ${left} von ${WORK_ROUNDS_PER_DAY} Runden`;

  document.getElementById("jailBanner").innerHTML = jailed
    ? `<div class="jail-banner">🚔 Du sitzt im Knast, ${remainingTime(jail - now)}. Andere können dich für ${BAIL_COST} Kirks freikaufen. Bis dahin leistest du Sozialstunden. <strong>Für Merz, Abi und die Ukraine!!</strong></div>`
    : !left && !activeJob
      ? `<div class="social-banner">🧹 Deine ${WORK_ROUNDS_PER_DAY} bezahlten Runden sind durch. Ab jetzt leistest du Sozialstunden: kein Lohn. <strong>Für Merz, Abi und die Ukraine!!</strong></div>`
      : "";

  const blocked = !!activeJob || workStarting;
  document.getElementById("jobList").innerHTML = Object.entries(JOBS)
    .map(
      ([id, job]) => `<button type="button" class="job-card" data-job="${id}" ${blocked ? "disabled" : ""}>
        <span class="job-icon">${job.icon}</span>
        <span class="job-text"><strong>${job.name}</strong><small>${(social && job.socialInfo) || job.info}</small></span>
        <span class="job-pay">${social ? "unbezahlt" : job.pay}</span>
      </button>`
    )
    .join("");
  document.getElementById("jobList").classList.toggle("hidden", !!activeJob);
  document.getElementById("fraudHint").classList.toggle("hidden", social);

  document.getElementById("inmateList").innerHTML = getGroupPersons()
    .filter((p) => p !== myName() && jailedUntil(p) > now)
    .map(
      (p) => `<div class="entry-item">
        <div><div>🚔 ${escapeHtml(p)} sitzt im Knast</div><div class="meta">${remainingTime(jailedUntil(p) - now)}</div></div>
        <button type="button" class="chip" data-bail="${escapeHtml(p)}">Freikaufen (${BAIL_COST})</button>
      </div>`
    )
    .join("");
}

function reportWork(icon, text, good) {
  casinoEventsRef.add({ person: myName(), kind: "work", icon, text, good, timestamp: firebase.firestore.FieldValue.serverTimestamp() });
}

// counters = Zähler im Feld "work", die sich erhöhen; best = Höchstwerte.
function saveWork({ pay = 0, counters = {}, best = {}, jailUntil = null }) {
  const add = firebase.firestore.FieldValue.increment;
  const old = workOf(myName());
  const work = {};
  for (const [key, n] of Object.entries(counters)) if (n) work[key] = add(n);
  for (const [key, n] of Object.entries(best)) work[key] = Math.max(old[key] || 0, n);
  if (pay) work.earned = add(pay);
  const update = { person: myName(), net: add(pay), work };
  if (jailUntil) update.jailUntil = jailUntil;
  casinoNet[myName()] = (casinoNet[myName()] || 0) + pay;
  walletsRef.doc(encodeURIComponent(myName())).set(update, { merge: true });
}

async function startJob(id) {
  if (activeJob || workStarting || !entriesLoaded || !casinoNet) return;
  workStarting = true;
  renderWork();
  try {
    const now = await serverNow();
    unpaid = jailedUntil(myName()) > now || !roundsLeft(now);
    if (!unpaid) {
      // Runde sofort verbrauchen, damit Neuladen keinen neuen Versuch gibt.
      const day = dayKey(now);
      const rounds = workOf(myName()).day === day ? (workOf(myName()).rounds || 0) + 1 : 1;
      walletsRef.doc(encodeURIComponent(myName())).set(
        { person: myName(), net: firebase.firestore.FieldValue.increment(0), work: { day, rounds } },
        { merge: true }
      );
    }
    activeJob = id;
    showResult(workResult, "");
    workStage.classList.remove("hidden");
    ({ pfand: playPfand, kippen: playKippen, oma: playOma })[id](now);
  } catch (e) {
    showResult(workResult, e instanceof TypeError ? "Das hat nicht geklappt. Hast du Internet?" : e.message, "lose");
  }
  workStarting = false;
  renderWork();
}

function finishJob({ pay, text, counters, best, jailUntil }) {
  const id = activeJob;
  activeJob = null;
  workStage.classList.add("hidden");
  workStage.innerHTML = "";

  if (unpaid) {
    saveWork({ counters: { social: 1 } });
    showResult(workResult, text, pay ? "win" : "lose");
    if (pay) soundWin(false);
    else soundLose();
    return renderWork();
  }

  const fraud = randomInt(1000) < FRAUD_CHANCE;
  const total = pay + (fraud ? FRAUD_PAY : 0);
  saveWork({ pay: total, counters: { ...counters, shifts: 1, [id + "Shifts"]: 1, fraud: fraud ? 1 : 0 }, best, jailUntil });

  showResult(workResult, text, pay ? "win" : "lose");
  if (fraud) {
    const line = document.createElement("div");
    line.className = "fraud-note";
    line.textContent = `🕵️ Arbeitszeitbetrug! ${FRAUD_LINES[randomInt(FRAUD_LINES.length)]} +${kirks(FRAUD_PAY)}`;
    workResult.appendChild(line);
    spawnConfetti();
    reportWork("🕵️", `hat erfolgreich Arbeitszeitbetrug begangen und ${kirks(FRAUD_PAY)} kassiert.`, true);
  }
  if (total) {
    soundWin(fraud);
    showKirkToast(`Du hast ${kirks(total)} verdient!`);
  } else {
    soundLose();
  }
  renderWork();
}

document.getElementById("jobList").addEventListener("click", (ev) => {
  const id = ev.target.closest("[data-job]")?.dataset.job;
  if (id) startJob(id);
});

document.getElementById("inmateList").addEventListener("click", (ev) => {
  const person = ev.target.closest("[data-bail]")?.dataset.bail;
  if (!person || jailedUntil(person) <= Date.now()) return;
  if (visibleBalance() < BAIL_COST) return showResult(workResult, "So viele Kirks hast du nicht.", "lose");
  const add = firebase.firestore.FieldValue.increment;
  const batch = db.batch();
  batch.set(walletsRef.doc(encodeURIComponent(myName())), { person: myName(), net: add(-BAIL_COST), work: { bailsPaid: add(1) } }, { merge: true });
  batch.set(walletsRef.doc(encodeURIComponent(person)), { person, jailUntil: 0, work: { bailedOut: add(1) } }, { merge: true });
  batch.commit().catch(() => showResult(workResult, "Das hat nicht geklappt.", "lose"));
  reportWork("🔓", `hat ${person} für ${kirks(BAIL_COST)} aus dem Knast geholt.`, true);
  showResult(workResult, `${person} ist wieder frei.`, "win");
});

setInterval(() => {
  if (document.getElementById("view-arbeit").classList.contains("active") && !document.hidden) renderWork();
}, 30000);

// ---------- Pfand sammeln ----------
const PFAND_SECONDS = 30;
const PFAND_CANS = 26;

// Im Park liegen die Dosen, die ihr wirklich getrunken habt.
function pfandPool() {
  const drunk = allEntries.filter((e) => e.category === "energy" || e.category === "beer");
  const real = drunk.filter((e) => !e.backfilled);
  const images = Object.fromEntries(flatEnergyItems().map((i) => [itemLabel(i), i.imageUrl]));
  const pool = (real.length ? real : drunk).map((e) => ({ owner: e.person, imageUrl: images[e.product], icon: e.category === "beer" ? "🍺" : "🥫" }));
  return pool.length ? pool : [{ owner: myName(), icon: "🥫" }];
}

function playPfand() {
  workStage.innerHTML = `
    <div class="stage-bar"><span>🍾 <b id="pfandCount">0</b> Dosen</span><span id="pfandTime">${PFAND_SECONDS} s</span></div>
    <div id="park" class="park"><span class="tree" style="left:4%;top:6%">🌳</span><span class="tree" style="left:78%;top:3%">🌲</span><span class="tree" style="left:42%;top:40%">🌳</span></div>`;
  const park = document.getElementById("park");
  const pool = pfandPool();
  const owners = {};
  const startedAt = performance.now();
  let collected = 0;

  const spawn = (i) => {
    if (!park.isConnected) return;
    const item = pool[randomInt(pool.length)];
    const can = document.createElement("button");
    can.type = "button";
    can.className = "park-can";
    can.setAttribute("aria-label", "Dose aufheben");
    can.innerHTML = item.imageUrl ? `<img src="${item.imageUrl}" alt="" draggable="false">` : item.icon;
    can.style.left = 4 + randomInt(80) + "%";
    can.style.top = 6 + randomInt(70) + "%";
    can.style.transform = `rotate(${randomInt(120) - 60}deg)`;
    park.appendChild(can);
    // Gegen Ende wird die Konkurrenz schneller.
    const timer = setTimeout(() => {
      can.disabled = true;
      can.textContent = "🧔";
      can.style.transform = "none";
      setTimeout(() => can.remove(), 400);
    }, 1700 - 800 * (i / PFAND_CANS));
    can.addEventListener("pointerdown", () => {
      if (can.disabled) return;
      clearTimeout(timer);
      can.disabled = true;
      can.classList.add("collected");
      setTimeout(() => can.remove(), 200);
      collected++;
      owners[item.owner] = (owners[item.owner] || 0) + 1;
      document.getElementById("pfandCount").textContent = collected;
      soundCan();
    });
  };
  for (let i = 0; i < PFAND_CANS; i++) setTimeout(() => spawn(i), (i * (PFAND_SECONDS - 2) * 1000) / PFAND_CANS);

  const clock = setInterval(() => {
    const left = PFAND_SECONDS - (performance.now() - startedAt) / 1000;
    if (left > 0) return (document.getElementById("pfandTime").textContent = Math.ceil(left) + " s");
    clearInterval(clock);
    const rejected = Math.min(collected, randomInt(4));
    const paid = collected - rejected;
    const pay = paid >= 18 ? 2 : paid >= 9 ? 1 : 0;
    const top = Object.entries(owners).sort((a, b) => b[1] - a[1])[0];
    finishJob({
      pay,
      text:
        `${collected} von ${PFAND_CANS} Dosen gesammelt` +
        (rejected ? `, ${rejected} hat der Automat wieder ausgespuckt` : "") +
        `. ${pay ? wageText(pay) : "Das war nichts."}` +
        (top ? ` Die meisten (${top[1]}) waren von ${top[0]}.` : ""),
      counters: { cans: paid },
      best: { bestCans: collected },
    });
  }, 200);
}

// ---------- Kippen stopfen ----------
const PACK_SIZE = 20;
const MAX_BROKEN = 5;
const FILL_MIN = 72;

function playKippen() {
  workStage.innerHTML = `
    <div class="stage-bar"><span>🚬 <b id="cigCount">0</b>/${PACK_SIZE}</span><span id="cigBroken">Kaputt: 0/${MAX_BROKEN}</span></div>
    <div id="cigArea" class="cig-area">
      <div class="cig" id="cig"><div class="cig-filter"></div><div class="cig-paper"><div class="cig-zone"></div><div class="cig-tobacco" id="cigTobacco"></div></div></div>
      <div id="cigHint" class="cig-hint"></div>
    </div>
    <div id="cigPack" class="cig-pack"></div>`;
  const area = document.getElementById("cigArea");
  const cig = document.getElementById("cig");
  const tobacco = document.getElementById("cigTobacco");
  const hint = document.getElementById("cigHint");
  let done = 0;
  let broken = 0;
  let phase = "fill"; // fill -> push -> wait
  let fill = 0;
  let press = null; // { x, at } solange gedrückt wird

  const nextSleeve = () => {
    phase = "fill";
    fill = 0;
    press = null;
    tobacco.style.width = "0%";
    cig.className = "cig";
    hint.textContent = "Gedrückt halten: Tabak einfüllen";
  };

  const sleeveDone = (ok, message, cls) => {
    phase = "wait";
    press = null;
    hint.textContent = message;
    cig.classList.add(cls);
    if (ok) {
      done++;
      document.getElementById("cigCount").textContent = done;
      document.getElementById("cigPack").textContent = "🚬".repeat(done);
      soundCards(1);
    } else {
      broken++;
      document.getElementById("cigBroken").textContent = `Kaputt: ${broken}/${MAX_BROKEN}`;
      soundRip();
    }
    setTimeout(() => {
      if (done < PACK_SIZE && broken < MAX_BROKEN) return nextSleeve();
      const full = done >= PACK_SIZE;
      const pay = full ? (broken ? 1 : 2) : 0;
      finishJob({
        pay,
        text: full
          ? `Schachtel voll${broken ? `, ${broken} Hülsen kaputt` : ", komplett fehlerfrei"}! ${wageText(pay)}`
          : `${MAX_BROKEN} Hülsen kaputt, der Chef schickt dich nach Hause. ${done} Kippen geschafft.`,
        counters: { cigs: done, packs: full ? 1 : 0, perfectPacks: full && !broken ? 1 : 0 },
      });
    }, 450);
  };

  const fillStep = () => {
    if (phase !== "fill" || !press || !area.isConnected) return;
    // Wird mit jeder fertigen Kippe schneller.
    fill = ((performance.now() - press.at) / 1000) * (65 + done * 3.5);
    tobacco.style.width = Math.min(fill, 100) + "%";
    if (fill > 100) return sleeveDone(false, "Geplatzt! Zu viel Tabak.", "burst");
    requestAnimationFrame(fillStep);
  };

  area.addEventListener("pointerdown", (ev) => {
    if (phase === "wait") return;
    area.setPointerCapture(ev.pointerId);
    press = { x: ev.clientX, at: performance.now() };
    if (phase === "fill") fillStep();
  });
  area.addEventListener("pointerup", (ev) => {
    if (!press) return;
    const { x, at } = press;
    press = null;
    if (phase === "fill") {
      if (fill < FILL_MIN) return sleeveDone(false, "Zu wenig Tabak, das ist ein Lutscher.", "limp");
      phase = "push";
      cig.classList.add("ready");
      hint.textContent = "Schnell nach rechts wischen!";
      return;
    }
    const distance = ev.clientX - x;
    if (distance < 40) return;
    if (performance.now() - at > 450) return sleeveDone(false, "Zu zaghaft, die Hülse ist gerissen.", "burst");
    sleeveDone(true, "Sitzt!", "pushed");
  });
  area.addEventListener("pointercancel", () => {
    if (press && phase === "fill") sleeveDone(false, "Abgerutscht, Hülse hin.", "limp");
    press = null;
  });
  nextSleeve();
}

// ---------- Enkeltrick ----------
// risk = Chance in %, trotz richtiger Antwort aufzufliegen.
const OMA_STAGES = [
  { pay: 1, risk: 5 },
  { pay: 2, risk: 15 },
  { pay: 3, risk: 30 },
  { pay: 5, risk: 45 },
  { pay: 8, risk: 55 },
];

// talk: [Oma sagt, richtige Antwort, falsch, falsch]
const OMAS = [
  {
    name: "Oma Gerda",
    trait: "hört nicht mehr so gut",
    talk: [
      ["Hallo? Wer ist da? Ich hab mein Hörgerät nicht drin.", "ICH BIN'S, DEIN ENKEL!", "Hier spricht ein unbekannter Fremder.", "*flüstert* Ich bin's."],
      ["Welcher Senkel? Meine Schuhe sind doch zu.", "ENKEL, Oma! Nicht Senkel!", "Ja genau, der Senkel.", "Dann mach sie halt auf."],
      ["Ach, Bärbel! Bist du wieder schwanger?", "Nein Oma, nur pleite.", "Ja, Drillinge.", "Wer zum Teufel ist Bärbel?"],
      ["Brei? Ich koch dir gerne Brei, Kind.", "Brei klingt super, Oma.", "Ich hasse deinen Brei.", "Ich bin allergisch auf Omas."],
      ["Das Sparschwein steht hinter den Erbsen. Wie heißt du nochmal?", "Na, dein Lieblingsenkel!", "Moment, ich guck in meine Notizen.", "Wie heißt dein Enkel denn?"],
    ],
  },
  {
    name: "Oma Hildegard",
    trait: "liebt nur ihre Katze",
    talk: [
      ["Pscht! Mauzi schläft. Wer ist da?", "*flüstert* Dein Enkel. Wie geht's Mauzi?", "WUFF!", "Welche Mauzi?"],
      ["Mauzi hat heute dreimal geniest.", "Oh nein! Hat sie Fieber?", "Ist doch nur eine Katze.", "Gesundheit. Kontonummer?"],
      ["Sie guckt so komisch zum Telefon. Ich glaube, sie mag dich nicht.", "Gib ihr ein Leckerli von mir.", "Ich mag sie auch nicht.", "Leg mal die Katze auf."],
      ["Der Tierarzt will 300 Euro, stell dir das vor!", "Für Mauzi ist nichts zu teuer.", "Dafür kriegst du drei neue.", "Lustig, ich brauche auch genau 300."],
      ["Mauzi will dich kurz sprechen.", "Miau.", "Ich rede nicht mit Tieren.", "Sag ihr, ich ruf zurück."],
    ],
  },
  {
    name: "Oma Renate",
    trait: "ist selbst vom Fach",
    talk: [
      ["Na endlich rufst du an! Ich bin's, deine Oma!", "Das wollte ich gerade sagen!", "Ich hab gar keine Oma.", "Moment, wer trickst hier wen?"],
      ["Ich hatte einen Unfall und brauche ganz schnell 2000 Euro.", "Komisch, ich auch.", "Klar, wohin damit?", "Nimmst du auch Pfandbons?"],
      ["Dann schicken wir uns gegenseitig 2000, dann hat jeder was.", "Klingt fair. Du zuerst.", "Klingt fair. Ich zuerst.", "Mathe hab ich abgewählt, passt."],
      ["Ein Kollege, äh, ein Polizist holt das gleich ab.", "Meiner auch, die können zusammen fahren.", "Gut, ich mach ihm einen Kaffee.", "Polizei? Dann leg ich auf."],
      ["Du bist gut, Kleiner. Suchst du einen Job?", "Nur mit Dienstwagen.", "Ich bin eigentlich Polizist.", "Nein, ich bin ehrlich."],
    ],
  },
  {
    name: "Oma Ursel",
    trait: "ist auf Energy",
    talk: [
      ["Wer stört? Ich bin grad beim dritten Monster.", "Dein Enkel! Welche Sorte?", "Oma, das ist ungesund.", "Ich verkaufe Kamillentee."],
      ["Ultra Zero, was sonst. Und du?", "Auch Ultra Zero, wir sind doch verwandt.", "Stilles Wasser.", "Red Bull."],
      ["Mein Herz klopft so. Ist das normal?", "Setz dich kurz hin und trink ein Wasser.", "Trink noch eins, dann hört's auf.", "Keine Ahnung, hast du Geld da?"],
      ["Hier stehen 40 Euro Pfand rum. Holst du das ab?", "Bin in zehn Minuten da.", "Behalt deinen Müll.", "Kannst du es faxen?"],
      ["Wehe, du bist nicht mein Enkel. Was steht auf meinem Tattoo?", "Enkel Nummer eins!", "Monster.", "Du hast ein Tattoo?!"],
    ],
  },
];

function shuffled(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function playOma(startedAt) {
  const oma = OMAS[randomInt(OMAS.length)];
  const t0 = performance.now();
  let stage = 0; // geschaffte Stufen
  workStage.innerHTML = `
    <div class="stage-bar"><span>👵 <b>${oma.name}</b> ${oma.trait}</span></div>
    <div id="omaChat" class="oma-chat" aria-live="polite"></div>
    <div class="oma-risk"><span id="omaRisk"></span><div class="risk-bar"><div id="omaRiskFill"></div></div></div>
    <div id="omaAnswers" class="oma-answers"></div>
    <button type="button" id="omaHangUp" class="btn hidden"></button>`;
  const chat = document.getElementById("omaChat");
  const answers = document.getElementById("omaAnswers");
  const hangUp = document.getElementById("omaHangUp");

  const say = (text, who) => {
    const bubble = document.createElement("div");
    bubble.className = "bubble " + who;
    bubble.textContent = text;
    chat.appendChild(bubble);
    chat.scrollTop = chat.scrollHeight;
  };

  const cashOut = () => {
    const { pay } = OMA_STAGES[stage - 1];
    finishJob({
      pay,
      text: stage === OMA_STAGES.length ? `${oma.name} komplett um den Finger gewickelt! ${wageText(pay)}` : `Rechtzeitig aufgelegt. ${wageText(pay)}`,
      counters: { omaWins: 1, omaMax: stage === OMA_STAGES.length ? 1 : 0 },
      best: { bestOma: stage },
    });
  };

  const busted = (text) => {
    answers.innerHTML = "";
    hangUp.classList.add("hidden");
    say(text, "oma");
    soundSiren();
    setTimeout(soundChains, 1700);
    setTimeout(() => {
      finishJob({
        pay: 0,
        text: unpaid ? "👮 Aufgeflogen! Zur Strafe gibt es noch mehr Sozialstunden." : "👮 Aufgeflogen! 2 Stunden Knast, kein Lohn.",
        counters: { jails: 1 },
        best: { bestOma: stage },
        jailUntil: startedAt + (performance.now() - t0) + JAIL_MS,
      });
      if (!unpaid) reportWork("👮", `wurde beim Enkeltrick erwischt. ${oma.name} hat die Polizei gerufen.`, false);
    }, 1800);
  };

  const nextStage = () => {
    const [question, right, ...wrong] = oma.talk[stage];
    const { pay, risk } = OMA_STAGES[stage];
    say(question, "oma");
    document.getElementById("omaRisk").textContent = `Stufe ${stage + 1}${unpaid ? "" : `: ${kirks(pay)}`} · Misstrauen ${risk} %`;
    document.getElementById("omaRiskFill").style.width = risk + "%";
    hangUp.classList.toggle("hidden", !stage);
    if (stage) hangUp.textContent = unpaid ? "Rechtzeitig auflegen" : `Auflegen und ${kirks(OMA_STAGES[stage - 1].pay)} nehmen`;
    answers.innerHTML = "";
    for (const text of shuffled([right, ...wrong])) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn";
      btn.textContent = text;
      btn.addEventListener("click", () => {
        answers.innerHTML = "";
        hangUp.classList.add("hidden");
        say(text, "me");
        setTimeout(() => {
          if (text !== right) return busted("Du bist nicht mein Enkel! Ich ruf die Polizei!");
          if (randomInt(100) < risk) return busted("Moment mal … mein Enkel sitzt doch gerade neben mir!");
          stage++;
          soundChip();
          if (stage === OMA_STAGES.length) cashOut();
          else nextStage();
        }, 900);
      });
      answers.appendChild(btn);
    }
  };

  hangUp.addEventListener("click", cashOut);
  nextStage();
}

// ---------- Stats ----------
function buildWorkBlock() {
  const wrap = document.createElement("div");
  wrap.className = "stats-block";
  const ranking = (title, key, format) => {
    const rows = getGroupPersons()
      .map((p) => [p, workOf(p)[key] || 0])
      .filter(([, n]) => n)
      .sort((a, b) => b[1] - a[1]);
    return `<div class="rank-section">
      <div class="rank-title">${title}</div>
      ${rows.length ? rows.map(([name, n], i) => rankRow(i, name, format(n))).join("") : emptyHint()}
    </div>`;
  };
  const total = getGroupPersons().reduce((sum, p) => sum + (workOf(p).shifts || 0), 0);
  wrap.innerHTML = `
    <h3 class="subhead">⚒️ Malochen (All-Time) <span class="total-pill">${formatCoins(total)} Schichten</span></h3>
    ${ranking("Lohn insgesamt", "earned", kirks)}
    ${ranking("Gesammelte Pfanddosen", "cans", formatCoins)}
    ${ranking("Gestopfte Kippen", "cigs", formatCoins)}
    ${ranking("Arbeitszeitbetrug", "fraud", (n) => n + "x")}
    ${ranking("Sozialstunden", "social", formatCoins)}
    ${ranking("Im Knast", "jails", (n) => n + "x")}
  `;
  return wrap;
}

renderWork();
