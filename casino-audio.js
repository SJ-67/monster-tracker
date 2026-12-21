// ---------- Casino-Musik und -Geräusche ----------
// Alles per Web Audio erzeugt, keine Audiodateien (kein Copyright, kein Download).
// Sämtliche Casino-Töne laufen über einen Bus, der nur offen ist, solange das
// Casino-Fenster sichtbar ist. Ein laufendes Spiel verstummt also beim Verlassen.
let casinoBus = null; // { ctx, out, music, noise }

function getCasinoBus() {
  if (casinoBus) return casinoBus;
  const ctx = getAudioCtx();
  const limiter = ctx.createDynamicsCompressor();
  limiter.connect(ctx.destination);
  const out = ctx.createGain();
  out.gain.value = 0;
  out.connect(limiter);
  const music = ctx.createGain();
  music.gain.value = 0.5;
  music.connect(out);

  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  casinoBus = { ctx, out, music, noise };
  return casinoBus;
}

function casinoVisible() {
  return document.getElementById("view-casino").classList.contains("active") && !document.hidden;
}

function workVisible() {
  return document.getElementById("view-arbeit").classList.contains("active") && !document.hidden;
}

// Geräusche und Musik gibt es im Casino und beim Malochen, jeweils mit eigener Musik.
function gamesVisible() {
  return casinoVisible() || workVisible();
}

function musicMode() {
  if (casinoVisible()) return "casino";
  if (workVisible()) return "work";
  return null;
}

function musicEnabled() {
  return localStorage.getItem("mt_casino_music") !== "0";
}

// ---------- Bausteine ----------
function note(freq, at, duration, { type = "sine", volume = 0.2, attack = 0.005, slideTo, target } = {}) {
  const { ctx, out } = getCasinoBus();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + duration);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  osc.connect(gain).connect(target || out);
  osc.start(at);
  osc.stop(at + duration + 0.02);
}

function hiss(at, duration, { freq = 4000, slideTo, q = 1, type = "bandpass", volume = 0.2, target } = {}) {
  const { ctx, out, noise } = getCasinoBus();
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(freq, at);
  if (slideTo) filter.frequency.exponentialRampToValueAtTime(slideTo, at + duration);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
  src.connect(filter).connect(gain).connect(target || out);
  src.start(at, Math.random() * 0.5);
  src.stop(at + duration + 0.02);
}

// ---------- Musik: Swing-Schleife über Dm7 G7 Cmaj7 A7 ----------
const BEAT = 60 / 112;
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const MUSIC_BARS = [
  { bass: [38, 41, 45, 44], chord: [60, 65, 69, 72], scale: [69, 72, 74, 77, 79] },
  { bass: [43, 47, 50, 49], chord: [59, 65, 69, 74], scale: [71, 74, 76, 77, 81] },
  { bass: [36, 40, 43, 46], chord: [59, 64, 67, 74], scale: [72, 74, 76, 79, 83] },
  { bass: [45, 49, 52, 40], chord: [61, 67, 70, 76], scale: [73, 76, 79, 81, 82] },
];
let musicTimer = null;
let nextBeatAt = 0;
let beatCount = 0;

function scheduleBeat(at, count) {
  const { music } = getCasinoBus();
  const bar = MUSIC_BARS[Math.floor(count / 4) % MUSIC_BARS.length];
  const beat = count % 4;
  const offbeat = at + BEAT * 0.66; // Swing
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  note(midi(bar.bass[beat]), at, BEAT * 0.95, { type: "triangle", volume: 0.5, target: music });
  hiss(at, 0.12, { type: "highpass", freq: 8000, volume: 0.06, target: music });
  if (beat % 2) {
    hiss(offbeat, 0.07, { type: "highpass", freq: 9000, volume: 0.05, target: music });
    hiss(at, 0.09, { freq: 2500, volume: 0.07, target: music });
  }

  const stab = beat === 0 ? at : beat === 2 ? offbeat : null;
  if (stab) bar.chord.forEach((n) => note(midi(n), stab, beat === 0 ? BEAT * 1.6 : BEAT * 0.5, { volume: 0.07, target: music }));

  // Jede zweite Vierer-Gruppe mit Melodie, dazwischen Luft lassen.
  if (Math.floor(count / 16) % 2 === 0) return;
  if (Math.random() < 0.65) note(midi(pick(bar.scale)), at, BEAT * 0.8, { type: "triangle", volume: 0.12, target: music });
  if (Math.random() < 0.45) note(midi(pick(bar.scale)), offbeat, BEAT * 0.4, { type: "triangle", volume: 0.1, target: music });
}

// ---------- Echte Aufnahmen fürs Malochen ----------
// Ketten und Amboss von BigSoundBank (CC0, gemeinfrei). Werden erst geladen,
// wenn jemand zum ersten Mal das Arbeits-Fenster öffnet.
const SAMPLE_FILES = {
  chainA: "0355", chainB: "0357", chainC: "0360", chainD: "0361", chainHeavy: "0359", anvil: "3590",
};
// Wann die Ketten jeweils anfangen zu klirren (Sekunden), damit kein Leerlauf am Anfang ist.
const CHAIN_STARTS = { chainA: 0.15, chainB: 0.05, chainC: 0.28, chainD: 0.15 };
// Einzelne, saubere Hammerschläge in der Amboss-Aufnahme.
const ANVIL_HITS = [0.18, 1.24, 2.28, 3.26, 4.32, 5.68, 6.36, 7.1, 7.94, 8.6, 9.88, 10.58, 12.56, 13.52, 14.5, 15.3, 16.06, 17.04, 18.02, 18.88, 19.8];
const samples = {};
let samplesLoading = null;

function loadSamples() {
  if (samplesLoading) return samplesLoading;
  const { ctx } = getCasinoBus();
  samplesLoading = Promise.all(
    Object.entries(SAMPLE_FILES).map(async ([name, id]) => {
      try {
        const data = await (await fetch(`assets/sounds/${id}.mp3`)).arrayBuffer();
        samples[name] = await new Promise((ok, fail) => ctx.decodeAudioData(data, ok, fail));
      } catch (e) {
        // Ohne die Datei fehlt eben dieses Geräusch.
      }
    })
  );
  return samplesLoading;
}

function playSample(name, at, { offset = 0, duration, volume = 1, rate = 1, fade = 0.15, target } = {}) {
  const buffer = samples[name];
  if (!buffer) return;
  const { ctx, out } = getCasinoBus();
  const length = Math.min(duration ?? buffer.duration, (buffer.duration - offset) / rate);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = rate;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(volume, at);
  gain.gain.setValueAtTime(volume, at + Math.max(0, length - fade));
  gain.gain.linearRampToValueAtTime(0.0001, at + length);
  src.connect(gain).connect(target || out);
  src.start(at, offset, length + 0.02);
}

const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
const vary = (spread) => 1 + (Math.random() * 2 - 1) * spread;

function chainClank(at, { duration = 0.9, volume = 0.6, target } = {}) {
  const name = pickOne(Object.keys(CHAIN_STARTS));
  playSample(name, at, { offset: CHAIN_STARTS[name], duration, volume: volume * vary(0.15), rate: vary(0.08), fade: 0.3, target });
}

function anvilHit(at, { volume = 0.7, target } = {}) {
  playSample("anvil", at, { offset: pickOne(ANVIL_HITS) - 0.01, duration: 0.6, volume: volume * vary(0.1), rate: vary(0.04), fade: 0.25, target });
}

// ---------- Musik beim Malochen: Galeerentrommel, Amboss und Ketten in a-Moll ----------
const WORK_BEAT = 60 / 80;
const WORK_BARS = [
  { root: 45, chord: [57, 60, 64] }, // a-Moll
  { root: 45, chord: [57, 60, 64] },
  { root: 41, chord: [53, 57, 60] }, // F-Dur
  { root: 40, chord: [52, 56, 59] }, // E-Dur
];
// Leise, langsame Melodie über 8 Takte: [Schlag, Ton, Länge in Schlägen].
const WORK_MELODY = [
  [0, 69, 2], [2, 67, 1], [3, 64, 1],
  [4, 64, 3.5],
  [8, 65, 2], [10, 64, 1], [11, 62, 1],
  [12, 64, 2], [14, 68, 2],
  [16, 69, 2], [18, 71, 1], [19, 72, 1],
  [20, 71, 2], [22, 69, 2],
  [24, 65, 2], [26, 67, 1], [27, 65, 1],
  [28, 64, 3.5],
];

// Weicher, gehaltener Ton (langsam ein- und ausblenden) für Fläche und Melodie.
function softNote(freq, at, duration, { volume = 0.05, attack = 0.3, release = 0.5, type = "sine", detune = 0, target } = {}) {
  const { ctx, out } = getCasinoBus();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  osc.detune.value = detune;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(volume, at + attack);
  gain.gain.setValueAtTime(volume, at + Math.max(attack, duration - release));
  gain.gain.linearRampToValueAtTime(0, at + duration);
  osc.connect(gain).connect(target || out);
  osc.start(at);
  osc.stop(at + duration + 0.05);
}

function scheduleWorkBeat(at, count) {
  const { music } = getCasinoBus();
  const bar = WORK_BARS[Math.floor(count / 4) % WORK_BARS.length];
  const beat = count % 4;

  // Trommel auf 1 und 3, damit alle im Takt rudern.
  if (beat % 2 === 0) {
    note(75, at, 0.45, { volume: beat === 0 ? 0.9 : 0.6, slideTo: 42, target: music });
    hiss(at, 0.08, { type: "lowpass", freq: 300, volume: 0.4, target: music });
  }
  // Hammer auf den Amboss auf 2 und 4.
  if (beat % 2) anvilHit(at, { volume: beat === 3 ? 0.6 : 0.4, target: music });
  // Ketten schleifen hinterher.
  if (beat === 1) chainClank(at + WORK_BEAT * 0.45, { duration: WORK_BEAT * 1.2, target: music });
  if (beat === 3 && Math.random() < 0.4) chainClank(at + WORK_BEAT * 0.5, { duration: WORK_BEAT * 0.8, volume: 0.5, target: music });

  if (beat === 0) {
    note(midi(bar.root - 12), at, WORK_BEAT * 3.9, { type: "triangle", volume: 0.3, attack: 0.1, target: music });
    // Leise Akkord-Fläche, zwei leicht verstimmte Stimmen pro Ton klingen wärmer.
    for (const n of bar.chord) {
      softNote(midi(n), at, WORK_BEAT * 4.1, { volume: 0.022, attack: 0.8, release: 0.9, detune: -6, target: music });
      softNote(midi(n), at, WORK_BEAT * 4.1, { volume: 0.022, attack: 0.8, release: 0.9, detune: 6, target: music });
    }
  }
  // Melodie: erst nach dem ersten Durchgang einsetzen, dann immer leise mitlaufen.
  if (count < 16) return;
  const step = count % 32;
  for (const [b, tone, length] of WORK_MELODY) {
    if (b !== step) continue;
    softNote(midi(tone), at, WORK_BEAT * length, { volume: 0.045, attack: 0.06, release: WORK_BEAT * length * 0.6, target: music });
    softNote(midi(tone + 12), at, WORK_BEAT * length, { volume: 0.008, attack: 0.06, release: WORK_BEAT * length * 0.6, type: "triangle", target: music });
  }
}

let musicPlaying = null; // "casino", "work" oder null

function updateCasinoAudio() {
  const open = gamesVisible() && soundEnabled();
  if (!open && !casinoBus) return;
  const { ctx, out, music } = getCasinoBus();
  if (open && ctx.state !== "running") ctx.resume().catch(() => {});
  out.gain.setTargetAtTime(open ? 1 : 0, ctx.currentTime, 0.08);

  if (open && workVisible()) loadSamples();
  const mode = open && musicEnabled() ? musicMode() : null;
  music.gain.setTargetAtTime(mode ? 0.5 : 0, ctx.currentTime, 0.08);
  if (mode === musicPlaying) return;

  clearInterval(musicTimer);
  musicTimer = null;
  musicPlaying = mode;
  if (!mode) return;
  const beatLength = mode === "work" ? WORK_BEAT : BEAT;
  const schedule = mode === "work" ? scheduleWorkBeat : scheduleBeat;
  beatCount = 0;
  nextBeatAt = 0;
  musicTimer = setInterval(() => {
    if (ctx.state !== "running") return;
    if (nextBeatAt < ctx.currentTime) nextBeatAt = ctx.currentTime + 0.05;
    while (nextBeatAt < ctx.currentTime + 0.4) {
      schedule(nextBeatAt, beatCount++);
      nextBeatAt += beatLength;
    }
  }, 100);
}

const musicToggleBtns = document.querySelectorAll("#musicToggle, #workMusicToggle");
function syncMusicToggle() {
  musicToggleBtns.forEach((btn) => {
    btn.textContent = musicEnabled() ? "🎵 An" : "🎵 Aus";
    btn.setAttribute("aria-pressed", musicEnabled());
  });
}
syncMusicToggle();
musicToggleBtns.forEach((btn) =>
  btn.addEventListener("click", () => {
    localStorage.setItem("mt_casino_music", musicEnabled() ? "0" : "1");
    syncMusicToggle();
    updateCasinoAudio();
  })
);
soundToggleBtn.addEventListener("click", updateCasinoAudio);
document.addEventListener("visibilitychange", updateCasinoAudio);

// ---------- Geräusche ----------
function casinoSound(play) {
  if (!soundEnabled() || !gamesVisible()) return;
  try {
    play(getCasinoBus().ctx.currentTime + 0.01);
  } catch (e) {
    // Browser ohne Web-Audio-Support -> Spiel läuft einfach ohne Ton weiter
  }
}

function soundChip() {
  casinoSound((t) => {
    note(2600, t, 0.05, { type: "triangle", volume: 0.25 });
    note(3400, t + 0.045, 0.06, { type: "triangle", volume: 0.2 });
  });
}

function soundCards(count) {
  casinoSound((t) => {
    for (let i = 0; i < count; i++) {
      hiss(t + i * 0.13, 0.09, { freq: 1800, slideTo: 5000, volume: 0.4 });
      note(180, t + i * 0.13 + 0.05, 0.05, { volume: 0.25 });
    }
  });
}

function soundCoinFlip(seconds) {
  casinoSound((t) => {
    note(1900, t, 0.5, { volume: 0.2 });
    for (let at = 0.08, gap = 0.07; at < seconds - 0.15; at += gap, gap *= 1.08) {
      note(3100, t + at, 0.05, { type: "triangle", volume: 0.1 });
    }
    note(2300, t + seconds, 0.35, { volume: 0.2 });
    note(2750, t + seconds + 0.03, 0.3, { volume: 0.12 });
  });
}

// Kugel rollt und klackert über die Fächer: erst schnell, dann immer langsamer.
function soundRouletteSpin(seconds) {
  casinoSound((t) => {
    hiss(t, seconds, { freq: 900, slideTo: 250, q: 2, volume: 0.8 });
    const clicks = 70;
    for (let i = 0; i < clicks; i++) {
      const at = seconds * (1 - Math.sqrt(1 - i / clicks));
      note(1500 + (i % 3) * 180, t + at, 0.03, { type: "square", volume: 0.12 + 0.12 * (i / clicks) });
    }
    [0, 0.12, 0.2, 0.25].forEach((d, i) => note(900 - i * 90, t + seconds - 0.3 + d, 0.06, { type: "triangle", volume: 0.35 - i * 0.06 }));
  });
}

function soundWin(big) {
  casinoSound((t) => {
    const melody = big ? [72, 76, 79, 84, 79, 84, 88, 91] : [72, 76, 79, 84];
    melody.forEach((n, i) => {
      note(midi(n), t + i * 0.09, 0.3, { type: "triangle", volume: 0.3 });
      note(midi(n + 12), t + i * 0.09, 0.2, { volume: 0.1 });
    });
    const coins = big ? 24 : 6;
    for (let i = 0; i < coins; i++) note(2400 + Math.random() * 1800, t + 0.35 + i * 0.06, 0.08, { type: "triangle", volume: 0.12 });
  });
}

function soundLose() {
  casinoSound((t) => {
    [58, 57, 56].forEach((n, i) => note(midi(n), t + i * 0.2, 0.2, { type: "sawtooth", volume: 0.1, attack: 0.03 }));
    note(midi(55), t + 0.6, 0.6, { type: "sawtooth", volume: 0.1, attack: 0.03, slideTo: midi(52) });
  });
}

function soundCan() {
  casinoSound((t) => {
    note(1250, t, 0.07, { type: "square", volume: 0.08 });
    hiss(t, 0.08, { freq: 5200, q: 3, volume: 0.35 });
    note(900, t + 0.05, 0.08, { type: "triangle", volume: 0.2 });
  });
}

function soundRip() {
  casinoSound((t) => hiss(t, 0.28, { freq: 6000, slideTo: 900, volume: 0.6 }));
}

// Schwere Kette rasselt: ab in den Knast.
function soundChains() {
  casinoSound((t) => {
    playSample("chainHeavy", t, { volume: 1, fade: 0.6 });
    chainClank(t + 0.3, { duration: 1.4, volume: 0.7 });
  });
}

function soundSiren() {
  casinoSound((t) => {
    for (let i = 0; i < 6; i++) note(i % 2 ? 585 : 440, t + i * 0.28, 0.3, { type: "square", volume: 0.09, attack: 0.02 });
  });
}

let engine = null;

function soundEngineStart() {
  casinoSound((t) => {
    const { ctx, out } = getCasinoBus();
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = "sawtooth";
    osc.frequency.value = 70;
    filter.type = "lowpass";
    filter.frequency.value = 500;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.16, t + 0.3);
    osc.connect(filter).connect(gain).connect(out);
    osc.start(t);
    engine = { osc, filter, gain, ctx };
  });
}

// Motor wird mit steigendem Multiplikator höher.
function soundEngineUpdate(multiplier) {
  if (!engine) return;
  const pitch = 70 * Math.min(multiplier, 20) ** 0.6;
  engine.osc.frequency.setTargetAtTime(pitch, engine.ctx.currentTime, 0.05);
  engine.filter.frequency.setTargetAtTime(pitch * 6, engine.ctx.currentTime, 0.05);
}

function soundEngineStop() {
  if (!engine) return;
  const { osc, gain, ctx } = engine;
  engine = null;
  gain.gain.cancelScheduledValues(ctx.currentTime);
  gain.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
  osc.stop(ctx.currentTime + 0.3);
}

function soundCrash() {
  casinoSound((t) => {
    note(900, t, 0.85, { type: "sawtooth", volume: 0.12, slideTo: 90 });
    hiss(t + 0.8, 0.9, { type: "lowpass", freq: 1800, slideTo: 80, volume: 0.6 });
    note(70, t + 0.8, 0.6, { volume: 0.6, slideTo: 30 });
  });
}
