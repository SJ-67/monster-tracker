// ---------- Gruppe (Freunde teilen sich einen Link mit ?group=xyz) ----------
// Ohne ?group= landen alle in derselben festen Gruppe, damit der normale Link
// und die installierte Homescreen-App (verliert auf iOS die URL-Parameter)
// immer bei allen in der gleichen Gruppe landen.
const DEFAULT_GROUP = "main";
const params = new URLSearchParams(location.search);
const groupId = params.get("group") || DEFAULT_GROUP;
document.getElementById("groupBadge").textContent = "Gruppe: " + groupId;
document.getElementById("shareLink").value = location.href;

document.getElementById("copyLinkBtn").addEventListener("click", () => {
  navigator.clipboard.writeText(location.href);
  document.getElementById("copyLinkBtn").textContent = "Kopiert!";
  setTimeout(() => (document.getElementById("copyLinkBtn").textContent = "Kopieren"), 1500);
});

// ---------- Name merken ----------
const nameInput = document.getElementById("nameInput");
const setupCard = document.getElementById("setupCard");
nameInput.value = localStorage.getItem("mt_name") || "";
document.getElementById("saveNameBtn").addEventListener("click", () => {
  localStorage.setItem("mt_name", nameInput.value.trim());
  setupCard.classList.toggle("hidden", !!nameInput.value.trim());
  renderCoins();
});
if (nameInput.value.trim()) setupCard.classList.add("hidden");

function myName() {
  const name = localStorage.getItem("mt_name") || "Anonym";
  // Ein Gerät ist noch als "julian" gespeichert, gehört aber zum Profil "Julian".
  return name === "julian" ? "Julian" : name;
}

// ---------- Tab-Navigation (die "Fenster") ----------
const views = ["koffein", "bier", "verlauf", "stats", "erfolge", "casino", "arbeit", "kirklog"];
document.querySelectorAll(".navbtn").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.view));
});

// Casino, Arbeit und Kirk-Verlauf teilen sich unten den Knopf "Kirks", der das
// zuletzt benutzte der drei Fenster öffnet.
const KIRK_VIEWS = ["casino", "arbeit", "kirklog"];
let lastKirkView = "casino";
document.querySelectorAll("[data-switch]").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.switch));
});

function switchView(name) {
  if (name === "kirks") name = lastKirkView;
  const isKirkView = KIRK_VIEWS.includes(name);
  if (isKirkView) lastKirkView = name;
  for (const v of views) {
    document.getElementById("view-" + v).classList.toggle("active", v === name);
  }
  document.querySelectorAll(".navbtn").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === (isKirkView ? "kirks" : name));
  });
  updateCasinoAudio();
  if (name === "arbeit") renderWork();
  if (name === "verlauf") renderVerlauf();
  if (name === "kirklog") renderKirkLog();
  if (name === "stats") renderStats();
  if (name === "erfolge") renderAchievements(selectedStatsPerson || myName());
}

// ---------- Firebase ----------
firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();
// Letzten bekannten Stand lokal cachen, damit die App bei schlechtem/keinem
// Netz nicht einfach hängen bleibt, sondern sofort die zuletzt gesehenen
// Daten zeigt (fühlt sich eher wie eine native App an als wie eine Webseite,
// die bei Netzproblemen einfach nichts mehr anzeigt).
db.enablePersistence().catch(() => {
  // Mehrere offene Tabs oder Browser ohne Unterstützung -> einfach ohne Offline-Cache weitermachen
});
const statusBar = document.getElementById("statusBar");

auth.signInAnonymously().catch((err) => {
  statusBar.textContent = "Fehler beim Verbinden: " + err.message;
});

// Die Einträge lösen Funktionen aus casino.js und achievements.js aus, also erst
// starten, wenn alle Skripte geladen sind.
const scriptsReady = new Promise((resolve) => document.addEventListener("DOMContentLoaded", resolve));

auth.onAuthStateChanged((user) => {
  if (user) {
    statusBar.textContent = navigator.onLine ? "Verbunden ✓" : "Offline – zeige letzten Stand";
    scriptsReady.then(listenToEntries);
  }
});

window.addEventListener("online", () => {
  statusBar.textContent = "Verbunden ✓";
});
window.addEventListener("offline", () => {
  statusBar.textContent = "Offline – zeige letzten Stand";
});

const entriesRef = db.collection("groups").doc(groupId).collection("entries");
const productsRef = db.collection("groups").doc(groupId).collection("products");
const shameRef = db.collection("groups").doc(groupId).collection("shame");
const flavorsRef = db.collection("groups").doc(groupId).collection("flavors");
// Nachgetragene Dosen: ein Dokument pro Person mit allen Zeitpunkten, weil
// jedes einzelne Dokument beim Öffnen gegen das Firestore-Gratislimit zählt.
const backfillRef = db.collection("groups").doc(groupId).collection("backfill");

// Zusammengepackte alte Monate, siehe archiveOldMonths().
const archiveRef = db.collection("groups").doc(groupId).collection("archive");

let allEntries = [];
let entriesLoaded = false;
let archiveDocs = null; // [{ id, kind, savedAt, items }]
let liveShame = [];
let archiveUnconfirmed = false; // Archiv enthält Änderungen, die der Server noch nicht bestätigt hat
let liveEntries = null;
let backfillEntries = null;
let allShame = [];
let allCustomFlavors = [];
let allCasinoEvents = [];

function expandBackfill({ person, times }) {
  return times.map((ms, i) => ({
    id: `backfill-${person}-${i}`,
    backfilled: true,
    person,
    category: "energy",
    brand: "Monster",
    product: "Monster",
    volumeMl: 500,
    caffeineMg: 160,
    timestamp: firebase.firestore.Timestamp.fromMillis(ms),
  }));
}

// ---------- Archiv: alte Monate zu je einem Dokument zusammenpacken ----------
// Spart Lesezugriffe, weil sonst jeder Eintrag bei jedem Öffnen einzeln zählt.
// Läuft in zwei Schritten mit einem Tag Abstand: erst kopieren, später die
// Einzeldokumente löschen. So fehlt nie etwas, auch wenn Handys zwischendurch
// offline sind. Doppelte filtert mergeArchive() über die ID raus.
const ARCHIVE_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
const ARCHIVE_DELETE_DELAY_MS = 24 * 60 * 60 * 1000;

function archiveKey(kind, item) {
  const d = item.timestamp.toDate();
  if (Date.now() - new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() < ARCHIVE_GRACE_MS) return null;
  const month = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  return kind === "entries" ? `${kind}_${month}_${encodeURIComponent(item.person)}` : `${kind}_${month}`;
}

function packItem({ id, imageUrl, timestamp, ...rest }) {
  return JSON.stringify({ ...rest, timestamp: timestamp.toMillis() });
}

function mergeArchive(kind, live) {
  const archived = archiveDocs
    .filter((doc) => doc.kind === kind)
    .flatMap((doc) =>
      Object.entries(doc.items).map(([id, json]) => {
        const item = JSON.parse(json);
        return { ...item, id, archived: true, timestamp: firebase.firestore.Timestamp.fromMillis(item.timestamp) };
      })
    );
  const ids = new Set(archived.map((item) => item.id));
  return [...live.filter((item) => !ids.has(item.id)), ...archived];
}

let archiving = false;
async function archiveOldMonths() {
  if (archiving || archiveUnconfirmed || !liveEntries || !archiveDocs || !navigator.onLine) return;
  archiving = true;
  try {
    for (const [kind, ref, live] of [["entries", entriesRef, liveEntries], ["shame", shameRef, liveShame]]) {
      const missing = {};
      const deletable = [];
      for (const item of live) {
        const key = item.timestamp && archiveKey(kind, item);
        if (!key) continue;
        const doc = archiveDocs.find((d) => d.id === key);
        if (!doc?.items[item.id]) (missing[key] ||= {})[item.id] = packItem(item);
        else if (Date.now() - doc.savedAt > ARCHIVE_DELETE_DELAY_MS) deletable.push(item.id);
      }
      for (const [key, items] of Object.entries(missing)) {
        await archiveRef.doc(key).set({ kind, savedAt: Date.now(), items }, { merge: true });
      }
      for (let i = 0; i < deletable.length; i += 400) {
        const batch = db.batch();
        deletable.slice(i, i + 400).forEach((id) => batch.delete(ref.doc(id)));
        await batch.commit();
      }
    }
  } catch (e) {
    // Offline oder Tageslimit erreicht -> beim nächsten Öffnen nochmal
  }
  archiving = false;
}

// Erst rechnen, wenn alles da ist: sonst würden kurz falsche Ränge gelten und
// Rang-Erfolge dauerhaft freigeschaltet.
function onEntriesChanged() {
  if (!liveEntries || !backfillEntries || !archiveDocs) return;
  allEntries = [...mergeArchive("entries", liveEntries), ...backfillEntries];
  entriesLoaded = true;
  checkMissingDay();
  renderVerlauf();
  renderStats();
  renderAchievements(selectedStatsPerson || myName());
  renderWork();
  renderCoins();
}

function listenToEntries() {
  const onSyncError = (err) => {
    statusBar.textContent = navigator.onLine ? "Sync-Fehler: " + err.message : "Offline – zeige letzten Stand";
  };
  const onShameChanged = () => {
    if (archiveDocs) allShame = mergeArchive("shame", liveShame);
    renderVerlauf();
  };
  archiveRef.onSnapshot((snap) => {
    archiveDocs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    archiveUnconfirmed = snap.metadata.hasPendingWrites;
    onShameChanged();
    onEntriesChanged();
  }, onSyncError);
  // Erst aufräumen, wenn nach dem Öffnen alles in Ruhe geladen ist.
  setTimeout(archiveOldMonths, 15000);
  backfillRef.onSnapshot((snap) => {
    backfillEntries = snap.docs.flatMap((d) => expandBackfill(d.data()));
    onEntriesChanged();
  }, onSyncError);
  entriesRef.orderBy("timestamp", "desc").onSnapshot(
    (snap) => {
      liveEntries = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      onEntriesChanged();
    },
    onSyncError
  );
  shameRef.orderBy("timestamp", "desc").limit(200).onSnapshot((snap) => {
    liveShame = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    onShameChanged();
  });
  flavorsRef.onSnapshot((snap) => {
    allCustomFlavors = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderAllCatalog();
  });
}

// Schämt dich in der App UND meldet es öffentlich im Verlauf, wenn gestern
// nichts eingetragen wurde (aber nur, wenn es davor schon Tracking-Historie gab).
// Eskaliert, je länger die Pause schon am Stück geht.
function countConsecutiveMissedDays(mine) {
  const daysWithEntry = new Set(mine.map((e) => e.timestamp.toDate().toDateString()));
  const earliest = Math.min(...mine.map((e) => e.timestamp.toDate().getTime()));
  let streak = 0;
  const cursor = new Date();
  cursor.setDate(cursor.getDate() - 1);
  cursor.setHours(0, 0, 0, 0);
  while (cursor.getTime() >= earliest) {
    if (daysWithEntry.has(cursor.toDateString())) break;
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function shameMessage(name, streak) {
  if (streak >= 3) return `${name} ist jetzt offiziell ein Erz-Hurensohn (${streak} Tage am Stück nichts). Respekt für die Konstanz im Versagen.`;
  if (streak === 2) return `${name} ist ein Hurensohn. Nicht mal Dome ist so eine Pussy.`;
  return `${name} ist ein Hurensohn.`;
}

function checkMissingDay() {
  const todayKey = "mt_shame_checked_" + new Date().toDateString();
  if (localStorage.getItem(todayKey)) return;
  localStorage.setItem(todayKey, "1");

  const me = myName();
  const mine = allEntries.filter((e) => e.person === me && e.timestamp);
  if (!mine.length) return; // neu hier, keiner wird am ersten Tag geshamed

  const streak = countConsecutiveMissedDays(mine);
  if (streak < 1) return;

  const yesterdayStr = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toDateString();
  })();

  showShameToast(streak);
  shameRef.doc(`${me}_${yesterdayStr}`.replace(/\s+/g, "_")).set({
    person: me,
    missedDate: yesterdayStr,
    streak,
    timestamp: firebase.firestore.FieldValue.serverTimestamp(),
  });
}

function showShameToast(streak) {
  const toast = document.createElement("div");
  toast.className = "achv-toast shame-toast";
  toast.innerHTML = "🖕 " + escapeHtml(shameMessage("DU", streak));
  document.body.appendChild(toast);
  shakeScreen();
  setTimeout(() => toast.remove(), 4800);
}

function escapeHtml(str) {
  const d = document.createElement("div");
  d.textContent = str ?? "";
  return d.innerHTML;
}

// ---------- Favoriten ----------
function favKey(item) {
  return `${item.brand}::${item.product}`;
}
function getFavorites() {
  return new Set(JSON.parse(localStorage.getItem("mt_favorites") || "[]"));
}
function toggleFavorite(key) {
  const favs = getFavorites();
  if (favs.has(key)) favs.delete(key);
  else favs.add(key);
  localStorage.setItem("mt_favorites", JSON.stringify([...favs]));
  renderAllCatalog();
}

// ---------- Quick-Pick Kacheln rendern ----------
function buildTile(item, category) {
  const tile = document.createElement("button");
  tile.className = "quicktile";
  tile.style.setProperty("--tile-color", item.color || "#333");
  const label = item.custom ? `Eigene Sorte (${item.brand})` : (item.product || item.brand);
  const iconHtml = item.imageUrl
    ? `<img class="quicktile-img" src="${item.imageUrl}" alt="" onerror="this.outerHTML='<div class=&quot;quicktile-icon&quot;>${item.icon}</div>'">`
    : `<div class="quicktile-icon">${item.icon}</div>`;
  tile.innerHTML = `${iconHtml}<div class="quicktile-label">${escapeHtml(label)}</div>`;
  if (!item.custom) {
    const star = document.createElement("button");
    star.type = "button";
    star.className = "fav-star";
    const key = favKey(item);
    star.textContent = getFavorites().has(key) ? "⭐" : "☆";
    star.addEventListener("click", (ev) => {
      ev.stopPropagation();
      toggleFavorite(key);
    });
    tile.appendChild(star);
  }
  tile.addEventListener("click", () => openConfirmSheet(category, item));
  return tile;
}

function renderGrid(gridEl, items, category) {
  gridEl.innerHTML = "";
  for (const item of items) {
    gridEl.appendChild(buildTile(item, category));
  }
}

// Energy-Marken: jede Marke bekommt ihre eigene Unterüberschrift + Kachelreihe.
function renderBrandSections(containerEl, brandGroups, category) {
  containerEl.innerHTML = "";
  for (const group of brandGroups) {
    const heading = document.createElement("h3");
    heading.className = "subhead";
    heading.textContent = group.brand;
    containerEl.appendChild(heading);

    const grid = document.createElement("div");
    grid.className = "quickgrid";
    containerEl.appendChild(grid);
    renderGrid(
      grid,
      group.flavors.map((f) => ({
        ...f,
        brand: group.brand,
        caffeinePer100ml: group.caffeinePer100ml,
        defaultVolumeMl: group.defaultVolumeMl,
        volumeOptions: group.volumeOptions,
      })),
      category
    );
  }
}

function flatEnergyItems() {
  return CATALOG.energy.flatMap((group) =>
    group.flavors
      .filter((f) => !f.custom)
      .map((f) => ({
        ...f,
        brand: group.brand,
        caffeinePer100ml: group.caffeinePer100ml,
        defaultVolumeMl: group.defaultVolumeMl,
        volumeOptions: group.volumeOptions,
      }))
  );
}

function renderFavoritesSection(containerEl, categories) {
  const favs = getFavorites();
  const pool = [];
  if (categories.includes("energy")) for (const it of flatEnergyItems()) pool.push({ item: it, category: "energy" });
  if (categories.includes("coffee")) for (const it of CATALOG.coffee.filter((f) => !f.custom)) pool.push({ item: it, category: "coffee" });
  if (categories.includes("preworkout")) for (const it of CATALOG.preworkout) pool.push({ item: it, category: "preworkout" });
  if (categories.includes("beer")) for (const it of CATALOG.beer.filter((f) => !f.custom)) pool.push({ item: it, category: "beer" });
  const favItems = pool.filter(({ item }) => favs.has(favKey(item)));

  containerEl.innerHTML = "";
  if (!favItems.length) return;
  const heading = document.createElement("h3");
  heading.className = "subhead";
  heading.textContent = "⭐ Favoriten";
  containerEl.appendChild(heading);
  const grid = document.createElement("div");
  grid.className = "quickgrid";
  containerEl.appendChild(grid);
  for (const { item, category } of favItems) grid.appendChild(buildTile(item, category));
}

// Von der Gruppe selbst hinzugefügte Sorten (Firestore "flavors") -> eigene
// Sektion pro Kategorie, damit sie nicht mit den vordefinierten CATALOG-Sorten
// vermischt werden müssen.
function renderCustomFlavorsSection(containerEl, category) {
  const builtIn = new Set(
    [...flatEnergyItems(), ...CATALOG.preworkout, ...CATALOG.coffee, ...CATALOG.beer].map((i) => (i.product || i.brand).toLowerCase())
  );
  // Gruppensorten, die es inzwischen fest im Katalog gibt, nicht doppelt zeigen.
  const items = allCustomFlavors.filter((f) => f.category === category && !builtIn.has(f.product.toLowerCase()));
  containerEl.innerHTML = "";
  if (!items.length) return;
  const heading = document.createElement("h3");
  heading.className = "subhead";
  heading.textContent = "➕ Eigene Sorten (Gruppe)";
  containerEl.appendChild(heading);
  const grid = document.createElement("div");
  grid.className = "quickgrid";
  containerEl.appendChild(grid);
  renderGrid(grid, items, category);
}

function renderAllCatalog() {
  renderFavoritesSection(document.getElementById("koffeinFavorites"), ["energy", "coffee", "preworkout"]);
  renderBrandSections(document.getElementById("energyBrands"), CATALOG.energy, "energy");
  renderCustomFlavorsSection(document.getElementById("energyCustomFlavors"), "energy");
  renderGrid(document.getElementById("preworkoutGrid"), CATALOG.preworkout, "preworkout");
  renderGrid(document.getElementById("coffeeGrid"), CATALOG.coffee, "coffee");
  renderCustomFlavorsSection(document.getElementById("coffeeCustomFlavors"), "coffee");
  renderFavoritesSection(document.getElementById("bierFavorites"), ["beer"]);
  renderGrid(document.getElementById("beerGrid"), CATALOG.beer, "beer");
  renderCustomFlavorsSection(document.getElementById("beerCustomFlavors"), "beer");
}
renderAllCatalog();

// ---------- Neue Sorte hinzufügen (für die ganze Gruppe) ----------
const addFlavorSheet = document.getElementById("addFlavorSheet");
const addFlavorTitle = document.getElementById("addFlavorTitle");
const newFlavorBrandWrap = document.getElementById("newFlavorBrandWrap");
const newFlavorBrand = document.getElementById("newFlavorBrand");
const newFlavorProduct = document.getElementById("newFlavorProduct");
const newFlavorCaffeineWrap = document.getElementById("newFlavorCaffeineWrap");
const newFlavorCaffeineLabel = document.getElementById("newFlavorCaffeineLabel");
const newFlavorCaffeine = document.getElementById("newFlavorCaffeine");
const newFlavorVolumeWrap = document.getElementById("newFlavorVolumeWrap");
const newFlavorVolume = document.getElementById("newFlavorVolume");

let addFlavorCategory = "energy";

function openAddFlavorSheet(category) {
  addFlavorCategory = category;
  newFlavorBrand.value = "";
  newFlavorProduct.value = "";
  newFlavorCaffeine.value = "";
  newFlavorVolume.value = "";

  if (category === "energy") {
    addFlavorTitle.textContent = "Neue Energy-Sorte";
    newFlavorBrandWrap.classList.remove("hidden");
    newFlavorCaffeineWrap.classList.remove("hidden");
    newFlavorCaffeineLabel.textContent = "Koffein pro 100ml (mg, optional)";
    newFlavorVolumeWrap.classList.remove("hidden");
  } else if (category === "coffee") {
    addFlavorTitle.textContent = "Neue Kaffee-Sorte";
    newFlavorBrandWrap.classList.add("hidden");
    newFlavorCaffeineWrap.classList.remove("hidden");
    newFlavorCaffeineLabel.textContent = "Koffein gesamt pro Tasse (mg, optional)";
    newFlavorVolumeWrap.classList.add("hidden");
  } else {
    addFlavorTitle.textContent = "Neue Alkohol-Sorte";
    newFlavorBrandWrap.classList.add("hidden");
    newFlavorCaffeineWrap.classList.remove("hidden");
    newFlavorCaffeineLabel.textContent = "Alkohol in Vol.-% (optional, sonst 5)";
    newFlavorVolumeWrap.classList.add("hidden");
  }

  addFlavorSheet.classList.remove("hidden");
  newFlavorProduct.focus();
}

document.getElementById("addEnergyFlavorBtn").addEventListener("click", () => openAddFlavorSheet("energy"));
document.getElementById("addCoffeeFlavorBtn").addEventListener("click", () => openAddFlavorSheet("coffee"));
document.getElementById("addBeerFlavorBtn").addEventListener("click", () => openAddFlavorSheet("beer"));

document.getElementById("addFlavorCancelBtn").addEventListener("click", () => {
  addFlavorSheet.classList.add("hidden");
});

document.getElementById("addFlavorSaveBtn").addEventListener("click", () => {
  const product = newFlavorProduct.value.trim();
  if (!product) return;
  const category = addFlavorCategory;

  const doc = {
    category,
    product,
    addedBy: myName(),
    timestamp: firebase.firestore.FieldValue.serverTimestamp(),
  };

  if (category === "energy") {
    doc.brand = newFlavorBrand.value.trim() || "Sonstige";
    doc.icon = "⚡";
    doc.color = "#444";
    const caf = parseInt(newFlavorCaffeine.value, 10);
    doc.caffeinePer100ml = Number.isFinite(caf) ? caf : 32;
    const vol = parseInt(newFlavorVolume.value, 10);
    doc.defaultVolumeMl = Number.isFinite(vol) ? vol : 500;
  } else if (category === "coffee") {
    doc.brand = "Kaffee";
    doc.icon = "☕";
    doc.color = "#6f4e37";
    const caf = parseInt(newFlavorCaffeine.value, 10);
    doc.caffeineMg = Number.isFinite(caf) ? caf : 60;
  } else {
    doc.brand = "Bier";
    doc.icon = "🍺";
    doc.color = "#d7a33c";
    const abv = parseFloat(newFlavorCaffeine.value);
    doc.abv = Number.isFinite(abv) ? abv : DEFAULT_ABV;
  }

  flavorsRef.add(doc);
  addFlavorSheet.classList.add("hidden");
});

// ---------- Bestätigungs-Sheet (Produkt + Menge bestätigen) ----------
const confirmSheet = document.getElementById("confirmSheet");
const confirmIcon = document.getElementById("confirmIcon");
const confirmProductInput = document.getElementById("confirmProductInput");
const confirmVolumeWrap = document.getElementById("confirmVolumeWrap");
const volumeChips = document.getElementById("volumeChips");
const barcodeInfo = document.getElementById("barcodeInfo");

let pending = null; // { category, brand, product, icon, volumeMl, caffeineMg, caffeinePer100ml, barcode, imageUrl }

function formatVolume(ml) {
  return (ml / 1000).toLocaleString("de-DE", { minimumFractionDigits: 2 }).replace(/0+$/, "").replace(/,$/, "") + "l";
}

function updateCaffeineFromVolume() {
  if (pending && pending.caffeinePer100ml && pending.volumeMl) {
    pending.caffeineMg = Math.round((pending.caffeinePer100ml * pending.volumeMl) / 100);
  }
}

function renderVolumeChips(category, volumes) {
  const list = volumes || VOLUME_OPTIONS[category];
  confirmVolumeWrap.classList.remove("hidden");
  volumeChips.innerHTML = "";
  if (pending.volumeMl == null) pending.volumeMl = list[0];
  list.forEach((ml) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip" + (ml === pending.volumeMl ? " selected" : "");
    chip.textContent = formatVolume(ml);
    chip.addEventListener("click", () => {
      volumeChips.querySelectorAll(".chip").forEach((c) => c.classList.remove("selected"));
      chip.classList.add("selected");
      pending.volumeMl = ml;
      updateCaffeineFromVolume();
    });
    volumeChips.appendChild(chip);
  });
  updateCaffeineFromVolume();
}

// Marken mit fester Standardmenge brauchen keine Auswahl; "andere Menge" holt die Chips nachträglich ein.
function setupVolumeUI(category, defaultVolumeMl, volumeOptions) {
  if (defaultVolumeMl) {
    pending.volumeMl = defaultVolumeMl;
    updateCaffeineFromVolume();
    confirmVolumeWrap.classList.remove("hidden");
    volumeChips.innerHTML = `
      <span class="fixed-volume">${formatVolume(defaultVolumeMl)} (Standard)</span>
      <button type="button" class="chip ghost" id="changeVolumeBtn">andere Menge</button>
    `;
    document.getElementById("changeVolumeBtn").addEventListener("click", () => {
      renderVolumeChips(category, volumeOptions);
    });
    return;
  }
  const volumes = volumeOptions || VOLUME_OPTIONS[category];
  if (volumes) {
    renderVolumeChips(category, volumes);
  } else {
    pending.volumeMl = null;
    confirmVolumeWrap.classList.add("hidden");
  }
}

function openConfirmSheet(category, item) {
  pending = {
    category,
    brand: item.brand,
    product: item.product,
    icon: item.icon,
    volumeMl: null,
    caffeineMg: item.caffeineMg ?? null,
    caffeinePer100ml: item.caffeinePer100ml ?? null,
    barcode: null,
    imageUrl: item.imageUrl || null,
  };
  confirmIcon.innerHTML = item.imageUrl
    ? `<img src="${item.imageUrl}" alt="" class="confirm-img">`
    : item.icon || "⚡";
  confirmProductInput.value = item.custom ? "" : itemLabel(item);
  confirmProductInput.disabled = false;
  barcodeInfo.textContent = "";

  setupVolumeUI(category, item.defaultVolumeMl, item.volumeOptions);

  confirmSheet.classList.remove("hidden");
  if (item.custom) confirmProductInput.focus();
}

document.getElementById("confirmCancelBtn").addEventListener("click", () => {
  confirmSheet.classList.add("hidden");
  pending = null;
});

document.getElementById("confirmAddBtn").addEventListener("click", () => {
  if (!pending) return;
  const typed = confirmProductInput.value.trim();
  if (!typed) return;
  const known = pending.barcode ? findCatalogItem(pending.category, typed) : null;
  const product = known ? itemLabel(known) : typed;
  const entry = {
    person: myName(),
    category: pending.category,
    brand: known ? known.brand : pending.brand,
    product,
    volumeMl: pending.volumeMl,
    caffeineMg: pending.caffeineMg ?? null,
    barcode: pending.barcode,
    imageUrl: pending.imageUrl,
    timestamp: firebase.firestore.FieldValue.serverTimestamp(),
  };
  showEarnedKirks(entry);
  entriesRef.add(entry);
  if (pending.barcode) {
    productsRef.doc(pending.barcode).set({
      name: product,
      imageUrl: pending.imageUrl || null,
      caffeinePer100ml: pending.caffeinePer100ml || null,
    });
  }
  playDing();
  playHypeAudio(HYPE_AUDIO_FILES);
  confirmSheet.classList.add("hidden");
  pending = null;
});

// ---------- Barcode-Scanner ----------
const scannerWrap = document.getElementById("scannerWrap");
let html5QrCode = null;
let scanCategory = "energy";

document.querySelectorAll(".scan-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    scanCategory = btn.dataset.scanCategory;
    startScanner();
  });
});
document.getElementById("cancelScanBtn").addEventListener("click", stopScanner);

function startScanner() {
  scannerWrap.classList.remove("hidden");
  html5QrCode = new Html5Qrcode("scanner");
  const config = {
    fps: 10,
    qrbox: { width: 250, height: 150 },
    formatsToSupport: [
      Html5QrcodeSupportedFormats.EAN_13,
      Html5QrcodeSupportedFormats.EAN_8,
      Html5QrcodeSupportedFormats.UPC_A,
      Html5QrcodeSupportedFormats.UPC_E,
      Html5QrcodeSupportedFormats.CODE_128,
    ],
  };
  html5QrCode
    .start({ facingMode: "environment" }, config, onScanSuccess)
    .catch((err) => {
      statusBar.textContent = "Kamera-Fehler: " + err;
      scannerWrap.classList.add("hidden");
    });
}

function stopScanner() {
  if (html5QrCode) {
    html5QrCode.stop().catch(() => {});
  }
  scannerWrap.classList.add("hidden");
}

function itemLabel(item) {
  return item.product ? `${item.brand} ${item.product}` : item.brand;
}

// Ordnet einen gescannten Produktnamen der passenden Katalog-Sorte zu, damit
// Scan und Kachel nicht als zwei verschiedene Sorten zählen.
function findCatalogItem(category, name, barcode) {
  if (category !== "energy") return null;
  const items = flatEnergyItems();
  const byBarcode = barcode && items.find((i) => i.barcodes?.includes(barcode));
  if (byBarcode) return byBarcode;

  const lower = (name || "").toLowerCase();
  const bare = lower.replace(/\b(energy|drink|original)\b/g, "").replace(/\s+/g, " ").trim();
  const byBrand = items.find((i) => (!i.product || i.product === "Original") && i.brand.toLowerCase() === bare);
  if (byBrand) return byBrand;

  // Andere Marken nur mit ihren eigenen Sorten vergleichen ("Black Cat Zero" ist kein Monster Ultra Zero).
  const otherBrand = CATALOG.energy.find((g) => g.brand !== "Monster" && lower.includes(g.brand.toLowerCase()));
  const pool = items.filter((i) => (otherBrand ? i.brand === otherBrand.brand : i.brand === "Monster"));
  const longest = (i) => Math.max(0, ...(i.match || []).filter((m) => lower.includes(m)).map((m) => m.length));
  const hits = pool.filter((i) => longest(i) > 0).sort((a, b) => longest(b) - longest(a));
  if (otherBrand) return hits[0] || null;
  // "Monster Ultra Zero Sugar Peachy Keen" enthält auch "ultra zero": die speziellere Sorte gewinnt.
  return hits.find((i) => i.product !== "Ultra Zero") || hits[0] || null;
}

// ---------- Biersorten ----------
function knownBeerBrand(text) {
  const norm = (t) => t.toLowerCase().replace(/[’´`]/g, "'").replace(/-/g, " ");
  return Object.keys(BEER_BRANDS).find((b) => norm(text).includes(norm(b))) || null;
}

function isAlcoholFree(text) {
  return /alkoholfrei|alcohol.?free|\b0[.,]0/i.test(text);
}

function beerType(name) {
  const lower = (name || "").toLowerCase();
  if (/radler|alsterwasser/.test(lower)) return "Radler";
  if (/wei(ß|ss)bier|weizen|hefe|wei(ß|ss)e\b/.test(lower)) return "Weizen";
  if (/pils|tannenzäpfle/.test(lower)) return "Pils";
  if (/\bhell(es)?\b/.test(lower)) return "Helles";
  // Nur wenn außer der Marke nichts dasteht, sonst würde z.B. "Paulaner Spezi" zum Weizen.
  const brand = knownBeerBrand(lower);
  const rest = lower.replace(/alkoholfrei|0[.,]0\s*%?|premium|bier/g, "").trim();
  return brand && rest === brand.toLowerCase() ? BEER_BRANDS[brand] : null;
}

// Baut aus den uneinheitlichen Datenbank-Angaben einen festen Namen, z.B. "Krombacher Pils".
function beerName(name, brands, categories) {
  const first = (brands || "").split(",")[0].trim();
  const brand = knownBeerBrand(`${name} ${brands}`) || first;
  if (!brand) return name;
  const tags = categories || [];
  const free = isAlcoholFree(name) || tags.includes("en:non-alcoholic-beers");
  const type =
    beerType(name) ||
    (tags.includes("en:wheat-beers") && "Weizen") ||
    (tags.includes("en:pilsners") && "Pils") ||
    (!name.toLowerCase().includes(brand.toLowerCase()) && beerType(`${brand} ${name}`.trim()));
  const suffix = free ? " alkoholfrei" : "";
  if (type) return (brand.toLowerCase().includes(type.toLowerCase()) ? brand : `${brand} ${type}`) + suffix;
  return name.toLowerCase().includes(brand.toLowerCase()) ? name : `${brand} ${name}`.trim();
}

async function onScanSuccess(decodedText) {
  stopScanner();
  const { name, imageUrl, caffeinePer100ml } = await lookupProduct(decodedText);
  const known = findCatalogItem(scanCategory, name, decodedText);
  if (known) {
    openConfirmSheet(scanCategory, known);
    pending.barcode = decodedText;
    barcodeInfo.textContent = "Barcode: " + decodedText;
    return;
  }
  pending = {
    category: scanCategory,
    brand: "",
    product: name,
    icon: scanCategory === "beer" ? "🍺" : "⚡",
    volumeMl: null,
    caffeineMg: null,
    caffeinePer100ml: caffeinePer100ml || null,
    barcode: decodedText,
    imageUrl: imageUrl || null,
  };
  confirmIcon.innerHTML = imageUrl
    ? `<img src="${imageUrl}" alt="" class="confirm-img">`
    : pending.icon;
  confirmProductInput.value = name || "";
  barcodeInfo.textContent = "Barcode: " + decodedText + (caffeinePer100ml ? ` · ${caffeinePer100ml}mg Koffein/100ml` : "");

  setupVolumeUI(scanCategory, null, null);

  confirmSheet.classList.remove("hidden");
  confirmProductInput.focus();
  confirmProductInput.select();
}

// Open Food Facts pflegt den Koffeinwert nur selten. Falls er fehlt, auf den
// (per Websuche geprüften) Marken-Durchschnitt aus catalog.js zurückfallen,
// erkannt am Markennamen im gescannten Produktnamen. Ohne Markentreffer bei
// einem Energy-Scan den EU-Höchstwert (32mg/100ml) als Schätzung nehmen –
// 10mg mehr oder weniger ist für die Statistik nicht entscheidend.
function guessCaffeinePer100ml(category, name) {
  if (category !== "energy") return null;
  const lower = (name || "").toLowerCase();
  const match = CATALOG.energy.find((b) => lower.includes(b.brand.toLowerCase()));
  return match ? match.caffeinePer100ml : 32;
}

async function lookupProduct(barcode) {
  const cached = await productsRef.doc(barcode).get();
  if (cached.exists) {
    const d = cached.data();
    return { name: d.name, imageUrl: d.imageUrl, caffeinePer100ml: d.caffeinePer100ml || null };
  }

  try {
    const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${barcode}.json`);
    const data = await res.json();
    if (data.status === 1 && scanCategory === "beer" && (data.product?.product_name || data.product?.brands)) {
      return {
        name: beerName(data.product.product_name || "", data.product.brands, data.product.categories_tags),
        imageUrl: data.product.image_front_small_url || data.product.image_url || null,
        caffeinePer100ml: null,
      };
    }
    if (data.status === 1 && data.product?.product_name) {
      // Koffeinwert ist bei Open Food Facts nur selten gepflegt -> falls vorhanden, mitnehmen,
      // sonst per Markenname aus catalog.js schätzen.
      const caffeine100g = data.product.nutriments?.caffeine_100g;
      const name = data.product.product_name;
      // Ab 100mg/100ml wurde dort fast sicher der Wert der ganzen Dose eingetragen.
      const fromOff = typeof caffeine100g === "number" && caffeine100g < 0.1 ? Math.round(caffeine100g * 1000) : null;
      return {
        name,
        imageUrl: data.product.image_front_small_url || data.product.image_url || null,
        caffeinePer100ml: fromOff ?? guessCaffeinePer100ml(scanCategory, name),
      };
    }
  } catch (e) {
    // offline oder API nicht erreichbar -> leer lassen, Nutzer tippt selbst
  }
  return { name: "", imageUrl: null, caffeinePer100ml: guessCaffeinePer100ml(scanCategory, "") };
}

// ---------- Verlauf ----------
let verlaufRange = "7";
document.querySelectorAll("#verlaufFilter .chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#verlaufFilter .chip").forEach((b) => b.classList.remove("selected"));
    btn.classList.add("selected");
    verlaufRange = btn.dataset.range;
    renderVerlauf();
  });
});

function categoryIcon(category) {
  return { energy: "⚡", coffee: "☕", preworkout: "💪", beer: "🍺" }[category] || "•";
}

function formatDayLabel(dayString) {
  const today = new Date().toDateString();
  const yesterday = new Date(Date.now() - 86400000).toDateString();
  if (dayString === today) return "Heute";
  if (dayString === yesterday) return "Gestern";
  const d = new Date(dayString);
  return d.toLocaleDateString("de-DE", { weekday: "long", day: "2-digit", month: "2-digit" });
}

function renderVerlauf() {
  const content = document.getElementById("verlaufContent");
  if (!content) return;

  let items = allEntries
    .filter((e) => e.timestamp)
    .map((e) => ({ kind: "entry", data: e, day: e.timestamp.toDate().toDateString(), sortTime: e.timestamp.toDate().getTime() }));

  items = items.concat(
    allShame.map((s) => ({
      kind: "shame",
      data: s,
      day: s.missedDate,
      // ans Ende des verpassten Tages sortieren, damit es wie ein Tages-Fazit wirkt
      sortTime: new Date(s.missedDate).getTime() + 86399000,
    }))
  );

  if (verlaufRange !== "all") {
    const days = parseInt(verlaufRange, 10);
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    items = items.filter((it) => it.sortTime >= cutoff);
  }
  items.sort((a, b) => b.sortTime - a.sortTime);
  renderDayGroups(content, items, emptyHint());
}

// ---------- Kirk-Verlauf (Casino + Arbeit) ----------
let kirkLogFilter = "all";
document.querySelectorAll("#kirkLogFilter .chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#kirkLogFilter .chip").forEach((b) => b.classList.remove("selected"));
    btn.classList.add("selected");
    kirkLogFilter = btn.dataset.kind;
    renderKirkLog();
  });
});

function renderKirkLog() {
  const content = document.getElementById("kirkLogContent");
  if (!content) return;
  const items = allCasinoEvents
    .filter((c) => c.timestamp)
    .filter((c) => kirkLogFilter === "all" || (kirkLogFilter === "work") === (c.kind === "work"))
    .map((c) => ({ kind: "casino", data: c, day: c.timestamp.toDate().toDateString(), sortTime: c.timestamp.toDate().getTime() }))
    .sort((a, b) => b.sortTime - a.sortTime);
  renderDayGroups(content, items, `<div class="hint">Noch nichts gezockt oder gearbeitet.</div>`);
}

// Liste mit Überschrift pro Tag, für beide Verläufe.
function renderDayGroups(content, items, emptyHtml) {
  content.innerHTML = "";
  if (!items.length) {
    content.innerHTML = emptyHtml;
    return;
  }

  const groups = [];
  let lastDay = null;
  for (const it of items) {
    if (it.day !== lastDay) {
      groups.push({ day: it.day, items: [] });
      lastDay = it.day;
    }
    groups[groups.length - 1].items.push(it);
  }

  for (const group of groups) {
    const heading = document.createElement("div");
    heading.className = "rank-title verlauf-day";
    heading.textContent = formatDayLabel(group.day);
    content.appendChild(heading);

    const ul = document.createElement("ul");
    ul.className = "entry-list";
    for (const it of group.items) {
      const li = document.createElement("li");

      if (it.kind === "shame") {
        li.className = "entry-item shame-item";
        li.innerHTML = `
          <div>
            <div>🖕 ${escapeHtml(shameMessage(it.data.person, it.data.streak || 1))}</div>
            <div class="meta">Nichts eingetragen an diesem Tag.</div>
          </div>
        `;
        ul.appendChild(li);
        continue;
      }

      if (it.kind === "casino") {
        const { person, game, diff, timestamp, kind, icon, text, good } = it.data;
        const work = kind === "work";
        const won = work ? good : diff > 0;
        const headline = work
          ? `${escapeHtml(icon)} ${escapeHtml(person)} ${escapeHtml(text)}`
          : `${won ? "🤑" : "💸"} ${escapeHtml(person)} hat beim ${escapeHtml(game)} ${kirks(Math.abs(diff))} ${won ? "gewonnen!" : "verzockt."}`;
        li.className = "entry-item " + (won ? "casino-win-item" : "shame-item");
        li.innerHTML = `
          <div>
            <div>${headline}</div>
            <div class="meta">${work ? "Arbeit" : "Casino"} · ${timestamp.toDate().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}</div>
          </div>
        `;
        ul.appendChild(li);
        continue;
      }

      const e = it.data;
      li.className = "entry-item";
      const time = e.timestamp.toDate().toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
      const vol = e.volumeMl ? ` · ${formatVolume(e.volumeMl)}` : "";
      li.innerHTML = `
        <div>
          <div>${categoryIcon(e.category)} ${escapeHtml(e.product)}${vol}</div>
          <div class="meta">${escapeHtml(e.person)} · ${time}</div>
        </div>
      `;
      if (e.person === myName() && !e.backfilled && !e.archived) {
        const delBtn = document.createElement("button");
        delBtn.textContent = "Löschen";
        delBtn.addEventListener("click", () => {
          entriesRef.doc(e.id).delete();
          const n = parseInt(localStorage.getItem("mt_own_deletes") || "0", 10) + 1;
          localStorage.setItem("mt_own_deletes", String(n));
        });
        li.appendChild(delBtn);
      }
      ul.appendChild(li);
    }
    content.appendChild(ul);
  }
}

// ---------- Stats ----------
// Standardmäßig zählt alles nur fürs laufende Jahr; "All-Time" ist der Ausnahme-Umschalter.
let statsRange = "year";
document.querySelectorAll("#statsRangeFilter .chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#statsRangeFilter .chip").forEach((b) => b.classList.remove("selected"));
    btn.classList.add("selected");
    statsRange = btn.dataset.range;
    renderStats();
  });
});

document.getElementById("goToErfolgeBtn").addEventListener("click", () => switchView("erfolge"));

// Profil-Umschalter: welche Person wird in "Top-Sorten" / Erfolgen angezeigt.
// null heißt "ich selbst".
let selectedStatsPerson = null;

function getGroupPersons() {
  const set = new Set(allEntries.map((e) => e.person));
  set.add(myName());
  return [...set].sort((a, b) => a.localeCompare(b));
}

function renderStatsPersonFilter() {
  const wrap = document.getElementById("statsPersonFilter");
  const current = selectedStatsPerson || myName();
  wrap.innerHTML = "";
  for (const person of getGroupPersons()) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip" + (person === current ? " selected" : "");
    chip.textContent = person === myName() ? "Du" : person;
    chip.addEventListener("click", () => {
      selectedStatsPerson = person;
      renderStats();
    });
    wrap.appendChild(chip);
  }
}

function entriesInStatsRange() {
  if (statsRange === "all") return allEntries;
  const year = new Date().getFullYear();
  return allEntries.filter((e) => e.timestamp && e.timestamp.toDate().getFullYear() === year);
}

function renderStats() {
  renderStatsPersonFilter();
  const content = document.getElementById("statsContent");
  content.innerHTML = "";
  const scoped = entriesInStatsRange();
  const yearLabel = statsRange === "year" ? ` ${new Date().getFullYear()}` : " (All-Time)";
  content.appendChild(buildStatsBlock("Energy" + yearLabel, ["energy"], scoped, {}));
  content.appendChild(buildStatsBlock("Koffein gesamt" + yearLabel, ["energy", "coffee", "preworkout"], scoped, { showCaffeine: true, titleFn: koffeinTitle }));
  content.appendChild(buildEnergyPerDayBlock(scoped));
  content.appendChild(buildStatsBlock("Alkohol" + yearLabel, ["beer"], scoped, { titleFn: bierTitle }));
  content.appendChild(buildAlcoholBlock(scoped, yearLabel));
  content.appendChild(buildProjectionBlock());
  content.appendChild(buildWorkBlock());
  content.appendChild(buildPersonTopFlavorsBlock(scoped, selectedStatsPerson || myName()));
  content.appendChild(buildGlobalTopFlavorsBlock(scoped));
}

// Pauschal nachgetragene Dosen heißen nur "Monster" ohne Sorte und würden das
// Sorten-Ranking verfälschen. In allen anderen Stats zählen sie normal mit.
function countByFlavor(entries) {
  const byProduct = {};
  for (const e of entries) {
    if (e.product === "Monster") continue;
    // Biermarken zählen zusammen unter ihrer Sorte: "Krombacher Pils" -> "Bier Pils".
    const type = e.category === "beer" && beerType(e.product);
    const key = type ? `Bier ${type}` : e.product;
    byProduct[key] = (byProduct[key] || 0) + 1;
  }
  return byProduct;
}

const DEFAULT_ABV = 5;

function alcoholGrams(entry) {
  if (entry.category !== "beer" || !entry.volumeMl) return 0;
  // Ältere Einträge und Gruppensorten sind als "Bier <Sorte>" gespeichert.
  const name = entry.product.toLowerCase().replace(/^bier /, "");
  if (isAlcoholFree(name)) return 0;
  const items = [...CATALOG.beer, ...allCustomFlavors.filter((f) => f.category === "beer")].filter((i) => !i.custom);
  const match = items.find((i) => (i.product || i.brand).toLowerCase() === name) || items.find((i) => i.product === beerType(name));
  // 1 ml reiner Alkohol wiegt rund 0,8 g
  return entry.volumeMl * ((match?.abv ?? DEFAULT_ABV) / 100) * 0.8;
}

function buildAlcoholBlock(sourceEntries, yearLabel) {
  const wrap = document.createElement("div");
  wrap.className = "stats-block";
  const byPerson = {};
  let total = 0;
  for (const e of sourceEntries) {
    const grams = alcoholGrams(e);
    if (!grams) continue;
    byPerson[e.person] = (byPerson[e.person] || 0) + grams;
    total += grams;
  }
  const fmt = (g) => Math.round(g).toLocaleString("de-DE") + " g";
  const ranking = Object.entries(byPerson).sort((a, b) => b[1] - a[1]);
  wrap.innerHTML = `
    <h3 class="subhead">🧪 Reiner Alkohol${yearLabel} <span class="total-pill">${fmt(total)} gesamt</span></h3>
    <div class="rank-section">
      <div class="rank-title">Gramm pro Person (Durchschnittswerte)</div>
      ${ranking.length ? ranking.map(([name, g], i) => rankRow(i, name, fmt(g))).join("") : emptyHint()}
    </div>
  `;
  return wrap;
}

// Top-Sorten der ausgewählten Person (per Profil-Umschalter oben, Default: man selbst).
function buildPersonTopFlavorsBlock(sourceEntries, person) {
  const wrap = document.createElement("div");
  wrap.className = "stats-block";
  const theirs = sourceEntries.filter((e) => e.person === person);

  const byProduct = countByFlavor(theirs);
  const ranking = Object.entries(byProduct).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const title = person === myName() ? "⭐ Deine Top-Sorten" : `⭐ Top-Sorten: ${escapeHtml(person)}`;

  wrap.innerHTML = `
    <h3 class="subhead">${title}</h3>
    <div class="rank-section">
      ${ranking.length ? ranking.map(([name, count], i) => rankRow(i, name, count)).join("") : emptyHint()}
    </div>
  `;
  return wrap;
}

// Alle Einträge der ganzen Gruppe: welche Sorten laufen insgesamt am meisten (über alle Kategorien).
function buildGlobalTopFlavorsBlock(sourceEntries) {
  const wrap = document.createElement("div");
  wrap.className = "stats-block";

  const byProduct = countByFlavor(sourceEntries);
  const ranking = Object.entries(byProduct).sort((a, b) => b[1] - a[1]).slice(0, 8);

  wrap.innerHTML = `
    <h3 class="subhead">🌍 Beliebteste Sorten (Gruppe)</h3>
    <div class="rank-section">
      ${ranking.length ? ranking.map(([name, count], i) => rankRow(i, name, count)).join("") : emptyHint()}
    </div>
  `;
  return wrap;
}

// Hochrechnung: beim bisherigen Jahres-Schnitt, wo stehst du am 31.12.
function buildProjectionBlock() {
  const year = new Date().getFullYear();
  const startOfYear = new Date(year, 0, 1).getTime();
  const daysElapsed = Math.max(1, Math.floor((Date.now() - startOfYear) / 86400000) + 1);
  const daysInYear = Math.round((new Date(year, 11, 31) - new Date(year, 0, 1)) / 86400000) + 1;
  const factor = daysInYear / daysElapsed;

  const yearEntries = allEntries.filter((e) => e.timestamp && e.timestamp.toDate().getFullYear() === year);
  const byPerson = {};
  for (const e of yearEntries) {
    const d = (byPerson[e.person] ||= { koffein: 0, energyMl: 0 });
    if (e.category !== "beer") d.koffein++;
    if (e.category === "energy") d.energyMl += e.volumeMl || 0;
  }
  const rows = Object.entries(byPerson).map(([person, d]) => ({
    person,
    projKoffein: Math.round(d.koffein * factor),
    projLiters: (d.energyMl / 1000) * factor,
  }));
  const byKoffein = [...rows].sort((a, b) => b.projKoffein - a.projKoffein);
  const byLiters = [...rows].sort((a, b) => b.projLiters - a.projLiters);
  const fmt1 = (n) => n.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  const wrap = document.createElement("div");
  wrap.className = "stats-block";
  wrap.innerHTML = `
    <h3 class="subhead">📈 Hochrechnung aufs Jahr ${year} <span class="total-pill">Tag ${daysElapsed}/${daysInYear}</span></h3>
    <div class="rank-section">
      <div class="rank-title">Voraussichtl. Koffein-Einträge (bei bisherigem Schnitt)</div>
      ${byKoffein.length ? byKoffein.map((r, i) => rankRow(i, r.person, "~" + r.projKoffein)).join("") : emptyHint()}
    </div>
    <div class="rank-section">
      <div class="rank-title">Voraussichtl. Energy-Liter</div>
      ${byLiters.length ? byLiters.map((r, i) => rankRow(i, r.person, "~" + fmt1(r.projLiters) + " L")).join("") : emptyHint()}
    </div>
  `;
  return wrap;
}

// Energy/Tag-Tracker: 0,5l gilt als "eine Dose" (Richtwert), damit unterschiedliche
// Dosengrößen vergleichbar werden. Liter gesamt kommt direkt aus den Mengen-Angaben.
function buildEnergyPerDayBlock(sourceEntries) {
  const wrap = document.createElement("div");
  wrap.className = "stats-block";
  const energyEntries = sourceEntries.filter((e) => e.category === "energy" && e.timestamp && e.volumeMl);

  const byPerson = {};
  for (const e of energyEntries) {
    const d = (byPerson[e.person] ||= { ml: 0, first: null, last: null });
    d.ml += e.volumeMl;
    const t = e.timestamp.toDate().getTime();
    if (d.first === null || t < d.first) d.first = t;
    if (d.last === null || t > d.last) d.last = t;
  }

  const rows = Object.entries(byPerson).map(([person, d]) => {
    const liters = d.ml / 1000;
    const dayspan = Math.max(1, Math.round((d.last - d.first) / 86400000) + 1);
    const cansPerDay = d.ml / 500 / dayspan;
    return { person, liters, cansPerDay };
  });

  const byLiters = [...rows].sort((a, b) => b.liters - a.liters);
  const byCansPerDay = [...rows].sort((a, b) => b.cansPerDay - a.cansPerDay);

  const fmt = (n) => n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  wrap.innerHTML = `
    <h3 class="subhead">⚡ Energy pro Tag <span class="total-pill">0,5l = 1 Dose (Richtwert)</span></h3>
    <div class="rank-section">
      <div class="rank-title">Liter Energy insgesamt</div>
      ${byLiters.length ? byLiters.map((r, i) => rankRow(i, r.person, fmt(r.liters) + " L")).join("") : emptyHint()}
    </div>
    <div class="rank-section">
      <div class="rank-title">Ø Dosen (0,5l) pro Tag</div>
      ${byCansPerDay.length ? byCansPerDay.map((r, i) => rankRow(i, r.person, fmt(r.cansPerDay) + "/Tag")).join("") : emptyHint()}
    </div>
  `;
  return wrap;
}

// Dramatische Zusatz-Titel je nach Leidensgrad, rein zum Spaß.
function koffeinTitle(count) {
  if (count >= 1000) return " 👑💀";
  if (count >= 500) return " 🩺";
  if (count >= 250) return " ⚙️";
  if (count >= 100) return " 🔥";
  if (count >= 25) return " 🫨";
  return "";
}
function bierTitle(count) {
  if (count >= 100) return " 💀";
  if (count >= 50) return " 🫠";
  if (count >= 20) return " 😵";
  return "";
}

function buildStatsBlock(title, categories, sourceEntries, { showCaffeine, titleFn } = {}) {
  const wrap = document.createElement("div");
  wrap.className = "stats-block";
  const filtered = sourceEntries.filter((e) => categories.includes(e.category));

  const byPerson = {};
  const caffeineByPerson = {};
  for (const e of filtered) {
    byPerson[e.person] = (byPerson[e.person] || 0) + 1;
    if (typeof e.caffeineMg === "number") {
      caffeineByPerson[e.person] = (caffeineByPerson[e.person] || 0) + e.caffeineMg;
    }
  }
  const personRanking = Object.entries(byPerson).sort((a, b) => b[1] - a[1]);
  const caffeineRanking = Object.entries(caffeineByPerson).sort((a, b) => b[1] - a[1]);

  wrap.innerHTML = `
    <h3 class="subhead">${title} <span class="total-pill">${filtered.length} gesamt</span></h3>
    <div class="rank-section">
      <div class="rank-title">Ranking Personen</div>
      ${personRanking.length ? personRanking.map(([name, count], i) => rankRow(i, name + (titleFn ? titleFn(count) : ""), count)).join("") : emptyHint()}
    </div>
    ${
      showCaffeine
        ? `<div class="rank-section">
      <div class="rank-title">Koffein-Ranking</div>
      ${caffeineRanking.length ? caffeineRanking.map(([name, mg], i) => rankRow(i, name, mg + " mg")).join("") : emptyHint()}
    </div>`
        : ""
    }
  `;
  return wrap;
}

function rankRow(i, label, count) {
  const medal = ["🥇", "🥈", "🥉"][i] || `${i + 1}.`;
  return `<div class="rank-row"><span class="rank-medal">${medal}</span><span class="rank-label">${escapeHtml(label)}</span><span class="rank-count">${count}</span></div>`;
}

function emptyHint() {
  return `<div class="hint">Noch keine Einträge.</div>`;
}

// ---------- Erfolge ----------
// Koffein = alles außer Bier (Energy + Kaffee zusammen).
function koffeinCount(mine) {
  return mine.filter((e) => e.category !== "beer").length;
}
function totalCaffeine(mine) {
  return mine.reduce((sum, e) => sum + (typeof e.caffeineMg === "number" ? e.caffeineMg : 0), 0);
}
function distinctDays(mine) {
  return new Set(mine.filter((e) => e.timestamp).map((e) => e.timestamp.toDate().toDateString())).size;
}
function maxEntriesInOneDay(mine) {
  const perDay = {};
  for (const e of mine) {
    if (!e.timestamp) continue;
    const day = e.timestamp.toDate().toDateString();
    perDay[day] = (perDay[day] || 0) + 1;
  }
  return Math.max(0, ...Object.values(perDay));
}
function sortedTimestamps(mine) {
  return mine.filter((e) => e.timestamp).map((e) => e.timestamp.toDate().getTime()).sort((a, b) => a - b);
}
function hasGapOfAtLeast(mine, ms) {
  const ts = sortedTimestamps(mine);
  for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] >= ms) return true;
  return false;
}
function hasGapOfAtMost(mine, ms) {
  const ts = sortedTimestamps(mine);
  for (let i = 1; i < ts.length; i++) if (ts[i] - ts[i - 1] > 0 && ts[i] - ts[i - 1] <= ms) return true;
  return false;
}
function longestSameProductStreak(mine) {
  const sorted = mine.filter((e) => e.timestamp).sort((a, b) => a.timestamp.toDate() - b.timestamp.toDate());
  let best = 0, cur = 0, prev = null;
  for (const e of sorted) {
    cur = e.product === prev ? cur + 1 : 1;
    prev = e.product;
    best = Math.max(best, cur);
  }
  return best;
}
function categoriesPerDay(mine) {
  const byDay = {};
  for (const e of mine) {
    if (!e.timestamp) continue;
    const day = e.timestamp.toDate().toDateString();
    (byDay[day] ||= new Set()).add(e.category);
  }
  return Object.values(byDay);
}
function budgetBrands() {
  return CATALOG.energy.filter((g) => g.brand !== "Monster").map((g) => g.brand);
}
// Rang-Achievements brauchen die Einträge der GANZEN Gruppe, nicht nur die eigenen.
function koffeinCountsByPerson(all) {
  const byPerson = {};
  for (const e of all) {
    if (e.category === "beer") continue;
    byPerson[e.person] = (byPerson[e.person] || 0) + 1;
  }
  return byPerson;
}

const ACHIEVEMENTS = [
  // --- Koffein-Mengen-Meilensteine ---
  { id: "first", icon: "🎉", title: "Erster Kontakt", desc: "Dein erster Eintrag. Es gibt kein Zurück mehr.", check: (m) => m.length >= 1 },
  { id: "ten", icon: "🔥", title: "Warm-Up", desc: "10x Koffein getrackt. Grinder-Status erreicht.", check: (m) => koffeinCount(m) >= 10 },
  { id: "twentyfive", icon: "🫨", title: "Zittrige Hände", desc: "25 Koffein-Einträge. Löffel zittert schon beim Anblick.", check: (m) => koffeinCount(m) >= 25 },
  { id: "fifty", icon: "💓", title: "Herzrasen inklusive", desc: "50x Koffein. Dein Puls sagt danke (nicht wirklich).", check: (m) => koffeinCount(m) >= 50 },
  { id: "hundred", icon: "💯", title: "100er Club", desc: "100 Koffein-Einträge. Respekt und Mitgefühl zugleich.", check: (m) => koffeinCount(m) >= 100 },
  { id: "twofifty", icon: "⚙️", title: "Methabolisch kaputt", desc: "250x. Dein Stoffwechsel hat aufgegeben.", check: (m) => koffeinCount(m) >= 250 },
  { id: "fivehundred", icon: "🩺", title: "Ärzte hassen dich", desc: "500 Koffein-Einträge. Zeit für einen Check-up.", check: (m) => koffeinCount(m) >= 500 },
  { id: "sevenfifty", icon: "🧪", title: "40% Taurin", desc: "750x. Wissenschaftlich fragwürdig, respektabel trotzdem.", check: (m) => koffeinCount(m) >= 750 },
  { id: "thousand", icon: "👑", title: "KOFFEIN-GOTT", desc: "1000 Koffein-Einträge. Legende und Mahnmal zugleich.", check: (m) => koffeinCount(m) >= 1000 },
  { id: "fifteenhundred", icon: "☠️", title: "Nicht mehr zu retten", desc: "1500x. Bitte auch mal Wasser trinken.", check: (m) => koffeinCount(m) >= 1500 },
  { id: "twothousand", icon: "🏆", title: "Unsterblich. Vermutlich.", desc: "2000 Koffein-Einträge. Die Wissenschaft will dich studieren.", check: (m) => koffeinCount(m) >= 2000 },
  { id: "threethousand", icon: "🫧", title: "Realität verschwommen", desc: "3000 Koffein-Einträge. War das echt alles real?", check: (m) => koffeinCount(m) >= 3000 },
  { id: "fivethousand", icon: "🧟", title: "Lebender Gegenbeweis", desc: "5000 Koffein-Einträge. Die Medizin hat keine Erklärung für dich.", check: (m) => koffeinCount(m) >= 5000 },

  // --- Koffein-mg-Meilensteine ---
  { id: "caf1000", icon: "🫗", title: "1.000mg geschafft", desc: "Ein ordentlicher Anfang.", check: (m) => totalCaffeine(m) >= 1000 },
  { id: "caf2500", icon: "🥤", title: "2.500mg Club", desc: "Langsam wird's ernst.", check: (m) => totalCaffeine(m) >= 2500 },
  { id: "caf5000", icon: "🧃", title: "5.000mg Club", desc: "Insgesamt 5.000mg+ Koffein. Dein Blut ist quasi Energy Drink.", check: (m) => totalCaffeine(m) >= 5000 },
  { id: "caf10000", icon: "💥", title: "10.000mg erreicht", desc: "Du spürst dein Herz jetzt auch in den Fingerspitzen.", check: (m) => totalCaffeine(m) >= 10000 },
  { id: "caf20000", icon: "🫀", title: "Kardiologe im Kontaktbuch", desc: "20.000mg Koffein insgesamt. Nummer vielleicht speichern.", check: (m) => totalCaffeine(m) >= 20000 },
  { id: "caf50000", icon: "⚡", title: "50.000mg. Du bist jetzt ein Akku.", desc: "Rein rechnerisch solltest du leuchten.", check: (m) => totalCaffeine(m) >= 50000 },
  { id: "caf100000", icon: "💣", title: "100.000mg Club", desc: "Du gehörst jetzt eigentlich ins Periodensystem.", check: (m) => totalCaffeine(m) >= 100000 },

  // --- Bier-Meilensteine ---
  { id: "beerone", icon: "🍺", title: "Erstes Bier", desc: "Der Anfang vom Ende (im guten Sinne).", check: (m) => m.filter((e) => e.category === "beer").length >= 1 },
  { id: "beerten", icon: "🍻", title: "Bierfan", desc: "10x Bier getrackt.", check: (m) => m.filter((e) => e.category === "beer").length >= 10 },
  { id: "beertwentyfive", icon: "🍻", title: "Stammgast", desc: "25x Bier. Der Kellner kennt dich beim Namen.", check: (m) => m.filter((e) => e.category === "beer").length >= 25 },
  { id: "beerfifty", icon: "🫠", title: "Alte Leber", desc: "50x Bier. Deine Leber schreibt Beschwerdebriefe.", check: (m) => m.filter((e) => e.category === "beer").length >= 50 },
  { id: "beerhundred", icon: "💀", title: "Hopfen-Hundertschaft", desc: "100x Bier. Ein Denkmal wäre angebracht.", check: (m) => m.filter((e) => e.category === "beer").length >= 100 },
  { id: "beertwohundred", icon: "🪦", title: "Hopfen-Grabstein", desc: "200x Bier. R.I.P. Leber, 20XX–heute.", check: (m) => m.filter((e) => e.category === "beer").length >= 200 },

  // --- Vielfalt / Marken ---
  { id: "variety", icon: "🌈", title: "Vielfalt", desc: "5 verschiedene Sorten probiert.", check: (m) => new Set(m.map((e) => e.product)).size >= 5 },
  { id: "varietyten", icon: "🧬", title: "Sortenfetischist", desc: "10 verschiedene Sorten. Quasi Sommelier.", check: (m) => new Set(m.map((e) => e.product)).size >= 10 },
  { id: "varietyfifteen", icon: "🔬", title: "Vollzeit-Sortenforscher", desc: "15 verschiedene Sorten probiert.", check: (m) => new Set(m.map((e) => e.product)).size >= 15 },
  { id: "allrounder", icon: "🧭", title: "Allrounder", desc: "Energy, Kaffee und Bier je einmal getrackt.", check: (m) => ["energy", "coffee", "beer"].every((c) => m.some((e) => e.category === c)) },
  {
    id: "allbrands",
    icon: "🗺️",
    title: "Marken-Komplettist",
    desc: "Mindestens eine Sorte von jeder Energy-Marke getrackt.",
    check: (m) => {
      const brands = new Set(m.filter((e) => e.category === "energy").map((e) => e.brand));
      return CATALOG.energy.every((g) => brands.has(g.brand));
    },
  },
  {
    id: "mixedbag",
    icon: "🎲",
    title: "Markenhopper",
    desc: "3 verschiedene Energy-Marken probiert.",
    check: (m) => new Set(m.filter((e) => e.category === "energy").map((e) => e.brand)).size >= 3,
  },
  {
    id: "cheaprally",
    icon: "🪙",
    title: "Geizhals-Rallye",
    desc: "4 von 6 Billig-Marken probiert (alles außer Monster).",
    check: (m) => {
      const tried = new Set(m.filter((e) => e.category === "energy").map((e) => e.brand));
      return budgetBrands().filter((b) => tried.has(b)).length >= 4;
    },
  },
  {
    id: "loyalist",
    icon: "🫡",
    title: "Loyalist",
    desc: "15x hintereinander die gleiche Sorte getrackt.",
    check: (m) => longestSameProductStreak(m) >= 15,
  },

  // --- Zeit-/Verhaltens-Achievements ---
  { id: "night", icon: "🦉", title: "Nachteule", desc: "Ein Eintrag zwischen 0 und 4 Uhr.", check: (m) => m.some((e) => e.timestamp && e.timestamp.toDate().getHours() < 4) },
  { id: "weekend", icon: "🎊", title: "Wochenend-Krieger", desc: "Eintrag an einem Samstag oder Sonntag.", check: (m) => m.some((e) => e.timestamp && [0, 6].includes(e.timestamp.toDate().getDay())) },
  { id: "earlybird", icon: "🎒", title: "Vor der ersten Stunde", desc: "Eintrag vor 8 Uhr morgens. Bildung braucht Koffein.", check: (m) => m.some((e) => e.timestamp && e.timestamp.toDate().getHours() < 8) },
  { id: "lastcall", icon: "🌌", title: "Last Call", desc: "Eintrag zwischen 23 und 24 Uhr.", check: (m) => m.some((e) => e.timestamp && e.timestamp.toDate().getHours() === 23) },
  {
    id: "nightowlweekend",
    icon: "🦇",
    title: "Das war keine gute Idee",
    desc: "Eintrag zwischen 3 und 5 Uhr an einem Wochenende.",
    check: (m) => m.some((e) => e.timestamp && (() => { const d = e.timestamp.toDate(); return [0, 6].includes(d.getDay()) && d.getHours() >= 3 && d.getHours() < 5; })()),
  },
  { id: "dayrush5", icon: "💀", title: "Tagesdosis überschritten", desc: "5+ Einträge an einem einzigen Tag.", check: (m) => maxEntriesInOneDay(m) >= 5 },
  { id: "dayrush10", icon: "🚑", title: "Rettungsdienst informiert", desc: "10+ Einträge an einem einzigen Tag.", check: (m) => maxEntriesInOneDay(m) >= 10 },
  { id: "streak7", icon: "🔁", title: "Das ist jetzt ein Habit", desc: "An 7 verschiedenen Tagen getrackt. (Problem?)", check: (m) => distinctDays(m) >= 7 },
  { id: "streak30", icon: "📅", title: "Kalenderjahr-Abo", desc: "An 30 verschiedenen Tagen getrackt.", check: (m) => distinctDays(m) >= 30 },
  {
    id: "fullweek",
    icon: "🗓️",
    title: "Vollständiger Wochensatz",
    desc: "An jedem Wochentag (Mo–So) schon mindestens einmal getrackt.",
    check: (m) => new Set(m.filter((e) => e.timestamp).map((e) => e.timestamp.toDate().getDay())).size >= 7,
  },
  { id: "doubletap", icon: "⏱️", title: "Doppelschlag", desc: "Zwei Einträge innerhalb von 5 Minuten.", check: (m) => hasGapOfAtMost(m, 5 * 60 * 1000) },
  {
    id: "triathlon",
    icon: "🎪",
    title: "Triathlon",
    desc: "Energy, Kaffee und Bier am selben Tag getrackt.",
    check: (m) => categoriesPerDay(m).some((s) => s.has("energy") && s.has("coffee") && s.has("beer")),
  },
  {
    id: "liquidcombo",
    icon: "🫠",
    title: "Du bist quasi flüssig",
    desc: "Koffein und Bier am selben Tag. Stimulans trifft Depressivum.",
    check: (m) => categoriesPerDay(m).some((s) => s.has("beer") && (s.has("energy") || s.has("coffee"))),
  },
  { id: "comeback", icon: "🔄", title: "Rückfall", desc: "Nach mindestens 7 Tagen Pause wieder zugeschlagen.", check: (m) => hasGapOfAtLeast(m, 7 * 24 * 60 * 60 * 1000) },
  {
    id: "regret",
    ownDeviceOnly: true, // steht nur im localStorage dieses Geräts
    icon: "🏳️",
    title: "Reue",
    desc: "Einen eigenen Eintrag wieder gelöscht.",
    check: () => parseInt(localStorage.getItem("mt_own_deletes") || "0", 10) >= 1,
  },

  // --- Gruppen-Rangliste (vergleicht mit allen in der Gruppe) ---
  {
    id: "rankfirst",
    icon: "👑",
    title: "Chef vom Dienst",
    desc: "Aktuell die meisten Koffein-Einträge in der Gruppe.",
    check: (m, all) => {
      const counts = koffeinCountsByPerson(all);
      const me = counts[myName()] || 0;
      const max = Math.max(0, ...Object.values(counts));
      return me > 0 && me === max;
    },
  },
  {
    id: "rankpodium",
    icon: "🥉",
    title: "Stockerlplatz",
    desc: "Unter den Top 3 im Koffein-Ranking der Gruppe.",
    check: (m, all) => {
      const counts = koffeinCountsByPerson(all);
      const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
      const idx = sorted.findIndex(([p]) => p === myName());
      return idx >= 0 && idx < 3 && counts[myName()] > 0;
    },
  },
  {
    id: "rankworst",
    icon: "🥄",
    title: "Ehren-Schlusslicht",
    desc: "Wenigste Koffein-Einträge in der Gruppe. Immerhin lebst du länger.",
    check: (m, all) => {
      const counts = koffeinCountsByPerson(all);
      const entries = Object.entries(counts).filter(([, c]) => c > 0);
      if (entries.length < 2) return false;
      const min = Math.min(...entries.map(([, c]) => c));
      return (counts[myName()] || 0) === min;
    },
  },
];

// ---------- Sound / Hype-TTS ----------
// Keine echten Audio-Clips (Copyright an Stimme/Aufnahme von echten Personen wie
// David Goggins o.ä.) – stattdessen eigene, selbst geschriebene Hype-Sprüche, die
// der Browser per Sprachsynthese vorliest, plus simple selbst erzeugte Signaltöne.
function randomFrom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function soundEnabled() {
  return localStorage.getItem("mt_sound_enabled") !== "0";
}

const soundToggleBtn = document.getElementById("soundToggle");
function syncSoundToggleLabel() {
  soundToggleBtn.textContent = soundEnabled() ? "🔊" : "🔇";
}
syncSoundToggleLabel();
soundToggleBtn.addEventListener("click", () => {
  localStorage.setItem("mt_sound_enabled", soundEnabled() ? "0" : "1");
  syncSoundToggleLabel();
});

let audioCtx = null;
function getAudioCtx() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

function playTone(freq, duration, type) {
  if (!soundEnabled()) return;
  try {
    const ctx = getAudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type || "sine";
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + duration);
  } catch (e) {
    // Browser ohne Web-Audio-Support -> einfach stumm bleiben
  }
}

function playDing() {
  playTone(880, 0.15, "sine");
  setTimeout(() => playTone(1320, 0.18, "sine"), 90);
}

function playAirhorn() {
  playTone(150, 0.5, "sawtooth");
  setTimeout(() => playTone(150, 0.5, "sawtooth"), 180);
  setTimeout(() => playTone(150, 0.6, "sawtooth"), 360);
}

// Eigene Aufnahmen: einfach eigene mp3/m4a/wav-Dateien in sounds/hype/ bzw.
// sounds/achievement/ legen und hier in den beiden Listen eintragen (siehe
// README.md Abschnitt "Eigene Sounds"). Ohne eigene Datei bleibt es bei den
// Ding/Airhorn-SFX, keine Browser-Robotstimme mehr.
const HYPE_AUDIO_FILES = [
  // "sounds/hype/mein-spruch-1.mp3",
];
const ACHIEVEMENT_AUDIO_FILES = [
  // "sounds/achievement/mein-spruch-1.mp3",
];

function playHypeAudio(audioFiles) {
  if (!soundEnabled() || !audioFiles.length) return;
  try {
    new Audio(randomFrom(audioFiles)).play().catch(() => {});
  } catch (e) {
    // Datei fehlt/kaputt -> einfach ohne Ton weitermachen
  }
}

// ---------- Konfetti / Shake / Toast ----------
function spawnConfetti(count = 50) {
  const emojis = ["⚡", "🔥", "💀", "👑", "🍺", "🫨", "💥", "🧃"];
  for (let i = 0; i < count; i++) {
    const piece = document.createElement("div");
    piece.className = "confetti-piece";
    piece.textContent = emojis[Math.floor(Math.random() * emojis.length)];
    piece.style.left = Math.random() * 100 + "vw";
    piece.style.fontSize = (1 + Math.random() * 1.4) + "rem";
    const duration = 1.5 + Math.random() * 1.5;
    piece.style.animationDuration = duration + "s";
    document.body.appendChild(piece);
    setTimeout(() => piece.remove(), duration * 1000 + 200);
  }
}

function shakeScreen() {
  document.body.classList.add("shake");
  setTimeout(() => document.body.classList.remove("shake"), 500);
}

function showAchvToast(achv, more) {
  const toast = document.createElement("div");
  toast.className = "achv-toast";
  toast.innerHTML = `🏆 ACHIEVEMENT UNLOCKED<br>${achv.icon} ${escapeHtml(achv.title)}${more ? `<br>und ${more} weitere` : ""}`;
  document.body.appendChild(toast);
  setTimeout(() => toast.remove(), 3200);
}

function renderAchievements(viewPerson) {
  const person = viewPerson || myName();
  const isOwnProfile = person === myName();
  // Ergebnis ist schon gespeichert, soll aber erst nach der Animation sichtbar sein.
  if (isOwnProfile && resultHidden()) return;
  const mine = allEntries.filter((e) => e.person === person);
  const casino = casinoInfo(person);

  // "seen" = jemals unlocked (dauerhaft, auch wenn z.B. ein Rang-Achievement
  // später nicht mehr live zutrifft, bleibt die Trophäe trotzdem bestehen).
  // Gespeichert ist das im Kirk-Konto der Person (für alle sichtbar) und
  // zusätzlich lokal. Fremde Profile werden nur angezeigt, ohne Toast/Konfetti/Sound.
  const seenKey = "mt_seen_achv_" + person;
  const seen = new Set([...casino.achievements, ...(isOwnProfile ? JSON.parse(localStorage.getItem(seenKey) || "[]") : [])]);
  const isFirstRun = seen.size === 0; // keine Konfetti-Lawine beim ersten Laden alter Daten
  const newlyUnlocked = [];
  const cardsByGroup = {};

  for (const a of ACHIEVEMENTS) {
    const liveTrue = (isOwnProfile || !a.ownDeviceOnly) && a.check(mine, allEntries, casino);
    const unlocked = liveTrue || seen.has(a.id);
    if (liveTrue && !seen.has(a.id)) {
      newlyUnlocked.push(a);
      seen.add(a.id);
    }
    const card = document.createElement("div");
    card.className = "achv-card" + (unlocked ? " unlocked" : "");
    card.innerHTML = `
      <div class="achv-icon">${unlocked ? a.icon : "🔒"}</div>
      <div class="achv-title">${escapeHtml(a.title)}</div>
      <div class="achv-desc">${escapeHtml(a.desc)}</div>
    `;
    (cardsByGroup[a.group || "Klassiker"] ||= []).push({ card, unlocked });
  }

  const grid = document.getElementById("achievementsGrid");
  grid.innerHTML = "";
  let unlockedTotal = 0;
  for (const group of ACHIEVEMENT_GROUPS) {
    const cards = cardsByGroup[group] || [];
    const unlockedCount = cards.filter((x) => x.unlocked).length;
    unlockedTotal += unlockedCount;
    const heading = document.createElement("h3");
    heading.className = "subhead achv-group";
    heading.innerHTML = `${group} <span class="total-pill">${unlockedCount}/${cards.length}</span>`;
    grid.append(heading, ...cards.map((x) => x.card));
  }
  document.getElementById("erfolgeHeading").textContent =
    `🏆 Erfolge${isOwnProfile ? "" : ": " + person} (${unlockedTotal}/${ACHIEVEMENTS.length})`;

  if (!isOwnProfile) return;
  localStorage.setItem(seenKey, JSON.stringify([...seen]));
  if (mine.length) creditAchievements(seen);

  if (newlyUnlocked.length && !isFirstRun) {
    showAchvToast(newlyUnlocked[newlyUnlocked.length - 1], newlyUnlocked.length - 1);
    spawnConfetti();
    shakeScreen();
    playAirhorn();
    playHypeAudio(ACHIEVEMENT_AUDIO_FILES);
  }
}

// ---------- Service Worker (PWA) ----------
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
