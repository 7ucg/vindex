// vindex Android — Browse-UI (Phase 2 Starter). Bottom-Nav lädt den Portal-Katalog
// über den `catalog`-Command, die Suche über `search`. Noch ohne Poster/Virtualisierung
// (kommt später); begrenzt die Darstellung, damit tausende Treffer flüssig bleiben.
const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
const PORTALS = { aniworld: "aniworld.to", serienstream: "serienstream.to", filmo: "filmo.to" };

// Inkognito: nichts mitschreiben (kein Weiterschauen, keine letzten Suchen, keine Resume-
// Position). Rein lokal; beim Abspielen wird zusätzlich episodeKey=null gesendet, dann
// legt auch der Player keine Position/kein „zuletzt zu Ende" an.
function incognito() {
  try {
    return localStorage.getItem("vindex:incognito") === "1";
  } catch {
    return false;
  }
}
// Episoden-Key fürs Abspielen — in Inkognito null (Player schreibt dann nichts).
function playKey(k) {
  return incognito() ? null : k;
}
// Qualitäts-Begrenzung fürs Streaming (max. Video-Höhe, 0 = Auto/adaptiv).
function qualityCap() {
  try {
    return parseInt(localStorage.getItem("vindex:quality") || "0", 10) || 0;
  } catch {
    return 0;
  }
}
// Hintergrund-Audio: Wiedergabe läuft bei Bildschirm aus / im Hintergrund weiter.
function bgAudio() {
  try {
    return localStorage.getItem("vindex:bgaudio") === "1";
  } catch {
    return false;
  }
}

// ---- Weiterschauen (Home) ----------------------------------------------------
// Der Player kennt nur die Episoden-URL + Position (vindex_resume). Titel/Label/Poster-
// Quelle merkt sich das Frontend lokal pro URL; die Home-Reihe mischt beides.
const CW_KEY = "vindex:cw";
function readCW() {
  try {
    return JSON.parse(localStorage.getItem(CW_KEY) || "{}");
  } catch {
    return {};
  }
}
function writeCW(m) {
  try {
    localStorage.setItem(CW_KEY, JSON.stringify(m));
  } catch {
    /* localStorage evtl. gesperrt — Home fällt dann auf Slug-Namen zurück */
  }
}
function recordCW(e, seriesTitle, titleUrl, portalLabel) {
  if (incognito()) return; // nichts mitschreiben
  const m = readCW();
  m[e.url] = {
    title: seriesTitle || "",
    titleUrl: titleUrl || "",
    portal: portalLabel || "",
    season: e.season,
    episode: e.episode,
    label: e.season === 0 ? "Film" : `S${pad(e.season)}E${pad(e.episode)}`,
    ts: Date.now(),
  };
  // Nicht unbegrenzt wachsen lassen (neueste 60 behalten).
  const keys = Object.keys(m);
  if (keys.length > 60) {
    keys.sort((a, b) => (m[a].ts || 0) - (m[b].ts || 0));
    for (const k of keys.slice(0, keys.length - 60)) delete m[k];
  }
  writeCW(m);
}
function fmtTime(ms) {
  const sec = Math.floor((ms || 0) / 1000);
  const m = Math.floor(sec / 60),
    s = sec % 60,
    h = Math.floor(m / 60);
  return h > 0 ? `${h}:${pad(m % 60)}:${pad(s)}` : `${m}:${pad(s)}`;
}
function fmtBytes(n) {
  if (!n || n < 0) return "0 B";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let i = 0,
    v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${u[i]}`;
}
// aniworld/serienstream: Titel-URL ist alles vor „/staffel-…"; Filme bleiben wie sie sind.
function deriveTitleUrl(epUrl) {
  const i = epUrl.indexOf("/staffel-");
  return i > 0 ? epUrl.slice(0, i) : epUrl;
}
function prettySlug(epUrl) {
  try {
    const seg = deriveTitleUrl(epUrl).split("/").filter(Boolean).pop() || "";
    return seg.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  } catch {
    return epUrl;
  }
}

// ---- Merkliste (Watchlist) ---------------------------------------------------
// Rein lokal (localStorage): Titel-URL → {title, portal, ts}. Stern in der Detail-
// ansicht schaltet um; die Home-Reihe zeigt die gemerkten Titel.
const WL_KEY = "vindex:wl";
function readWL() {
  try {
    return JSON.parse(localStorage.getItem(WL_KEY) || "{}");
  } catch {
    return {};
  }
}
function writeWL(m) {
  try {
    localStorage.setItem(WL_KEY, JSON.stringify(m));
  } catch {
    /* gesperrt — Merkliste dann flüchtig */
  }
}
function wlHas(url) {
  return !!readWL()[url];
}
function wlToggle(url, title, portalLabel) {
  const m = readWL();
  if (m[url]) delete m[url];
  else m[url] = { title: title || prettySlug(url), titleUrl: url, portal: portalLabel || "", ts: Date.now() };
  writeWL(m);
  return !!m[url];
}

// Abos nativ spiegeln (Merkliste-Titel + zuletzt gesehener Folgen-Stand), damit der
// On-Demand-Check (und später ein Hintergrund-Worker) sie lesen kann.
function syncSubscriptions() {
  const wl = readWL();
  let epc = {};
  try {
    epc = JSON.parse(localStorage.getItem("vindex:epc") || "{}");
  } catch {
    epc = {};
  }
  const subs = {};
  for (const url of Object.keys(wl)) {
    subs[url] = {
      title: wl[url].title || prettySlug(url),
      baseline: typeof epc[url] === "number" ? epc[url] : 0,
    };
  }
  return invoke("set_subscriptions", { json: JSON.stringify(subs) }).catch(() => {});
}

// ---- Sammlungen (benannte Titel-Gruppen, lokal) ------------------------------
const COLL_KEY = "vindex:collections";
function readColl() {
  try {
    const a = JSON.parse(localStorage.getItem(COLL_KEY) || "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}
function writeColl(a) {
  try {
    localStorage.setItem(COLL_KEY, JSON.stringify(a));
  } catch {
    /* egal */
  }
}
function collHas(name, url) {
  const c = readColl().find((x) => x.name === name);
  return !!(c && c.items.some((it) => it.url === url));
}
function collToggle(name, url, title) {
  const a = readColl();
  let c = a.find((x) => x.name === name);
  if (!c) {
    c = { name, items: [] };
    a.push(c);
  }
  const i = c.items.findIndex((it) => it.url === url);
  if (i >= 0) c.items.splice(i, 1);
  else c.items.push({ url, title: title || prettySlug(url), ts: Date.now() });
  writeColl(a);
}
const dcollEl = document.getElementById("dcoll");
const dcollpanelEl = document.getElementById("dcollpanel");
const collchipsEl = document.getElementById("collchips");
const collnameEl = document.getElementById("collname");
const collcreateEl = document.getElementById("collcreate");
function renderCollChips() {
  collchipsEl.replaceChildren();
  for (const c of readColl()) {
    const b = document.createElement("button");
    b.textContent = c.name;
    if (collHas(c.name, curUrl)) b.classList.add("on");
    b.addEventListener("click", () => {
      if (!curUrl) return;
      collToggle(c.name, curUrl, dtitleEl.textContent);
      renderCollChips();
    });
    collchipsEl.append(b);
  }
}
dcollEl.addEventListener("click", () => {
  const show = dcollpanelEl.hidden;
  dcollpanelEl.hidden = !show;
  if (show) renderCollChips();
});
collcreateEl.addEventListener("click", () => {
  const name = (collnameEl.value || "").trim().slice(0, 40);
  if (!name || !curUrl) return;
  collToggle(name, curUrl, dtitleEl.textContent);
  collnameEl.value = "";
  renderCollChips();
});

const statusEl = document.getElementById("status");
const gridEl = document.getElementById("grid");
const qEl = document.getElementById("q");
const navBtns = [...document.querySelectorAll("nav button")];

let portal = "aniworld";

// ---- Filter/Sortierung (dieselbe discover-Facade wie Desktop) ----------------
// Kuratierte Genre-Slugs je Portal (roh in die Portal-URL gebaut → ASCII-Slugs,
// gespiegelt vom Desktop). Leeres Genre = ganzer Katalog.
const GENRES = {
  aniworld: [
    ["action", "Action"], ["abenteuer", "Abenteuer"], ["drama", "Drama"],
    ["fantasy", "Fantasy"], ["horror", "Horror"], ["thriller", "Thriller"],
    ["mystery", "Mystery"], ["scifi", "Sci-Fi"], ["romanze", "Romanze"],
    ["sport", "Sport"], ["ecchi", "Ecchi"], ["harem", "Harem"],
    ["mecha", "Mecha"], ["krimi", "Krimi"],
  ],
  serienstream: [
    ["action", "Action"], ["drama", "Drama"], ["thriller", "Thriller"],
    ["horror", "Horror"], ["fantasy", "Fantasy"], ["mystery", "Mystery"],
    ["animation", "Animation"], ["abenteuer", "Abenteuer"], ["krimi", "Krimi"],
    ["dokumentation", "Dokumentation"], ["western", "Western"],
  ],
  filmo: [
    ["action", "Action"], ["adventure", "Adventure"], ["animation", "Animation"],
    ["comedy", "Comedy"], ["crime", "Crime"], ["documentary", "Documentary"],
    ["drama", "Drama"], ["family", "Family"], ["fantasy", "Fantasy"],
    ["history", "History"], ["horror", "Horror"], ["music", "Music"],
    ["mystery", "Mystery"], ["romance", "Romance"], ["science-fiction", "Science-Fiction"],
    ["thriller", "Thriller"], ["war", "War"], ["western", "Western"],
  ],
};

const filtersEl = document.getElementById("filters");
const fSortEl = document.getElementById("fsort");
const fGenreEl = document.getElementById("fgenre");
const fYearEl = document.getElementById("fyear");
const fLangEl = document.getElementById("flang");
const fStatusEl = document.getElementById("fstatus");
const fLibEl = document.getElementById("flib");

// Jahr-Dropdown einmalig füllen (1970 … aktuelles Jahr, neueste zuerst).
(function fillYears() {
  const now = new Date().getFullYear();
  let html = '<option value="">Alle Jahre</option>';
  for (let y = now; y >= 1970; y--) html += `<option value="${y}">${y}</option>`;
  fYearEl.innerHTML = html;
})();

// Basis-Trefferliste der aktuellen Filter (ohne A–Z/Z–A — die sortiert der Client,
// damit das bloße Umschalten A–Z↔Z–A nicht neu lädt).
let baseHits = [];

// Alle URLs, die „in der Bibliothek" zählen: Merkliste + Weiterschauen + Sammlungen.
function libraryUrls() {
  const s = new Set();
  for (const u of Object.keys(readWL())) s.add(u);
  for (const u of Object.keys(readCW())) s.add(u);
  for (const c of readColl()) for (const it of c.items || []) s.add(it.url);
  return s;
}

// Client-Sicht auf die Basisliste: „In Bibliothek"-Filter (lokal) + A–Z/Z–A-Sort
// (die Server-Sorts liefert discover schon geordnet).
function clientSorted(hits) {
  let out = hits;
  if (fLibEl && fLibEl.value === "lib") {
    const lib = libraryUrls();
    out = out.filter((h) => lib.has(h.url));
  }
  const s = fSortEl.value;
  if (s === "az") return [...out].sort((a, b) => a.title.localeCompare(b.title));
  if (s === "za") return [...out].sort((a, b) => b.title.localeCompare(a.title));
  return out;
}

// Aktive (gesetzte) Selects farblich markieren; Sort ist „aktiv", sobald ≠ A–Z.
function markActive() {
  fSortEl.classList.toggle("active", fSortEl.value !== "az");
  fGenreEl.classList.toggle("active", !!fGenreEl.value);
  fYearEl.classList.toggle("active", !!fYearEl.value);
  fLangEl.classList.toggle("active", !!fLangEl.value);
  fStatusEl.classList.toggle("active", !!fStatusEl.value);
  if (fLibEl) fLibEl.classList.toggle("active", !!fLibEl.value);
}

// A–Z/Z–A → kein Server-Sort; sonst der gewählte Wert.
function serverSort() {
  const s = fSortEl.value;
  return s === "az" || s === "za" ? null : s;
}

// Genre-Optionen fürs aktuelle Portal setzen, Status-Select nur bei aniworld zeigen
// (nur dort steht ein belegter Serienstatus im Index), restliche Filter zurücksetzen.
function resetFiltersFor(p) {
  let html = '<option value="">Alle Genres</option>';
  for (const [slug, label] of GENRES[p] || []) html += `<option value="${slug}">${label}</option>`;
  fGenreEl.innerHTML = html;
  fSortEl.value = "az";
  fYearEl.value = "";
  fLangEl.value = "";
  fStatusEl.value = "";
  fStatusEl.hidden = p !== "aniworld";
  if (fLibEl) fLibEl.value = "";
  markActive();
}

// Aktuelle Filter anwenden: discover aufrufen, Basisliste merken, mit Client-Sort rendern.
async function applyFilters() {
  markActive();
  setStatus(`Lade ${PORTALS[portal]} …`);
  try {
    baseHits = await invoke("discover", {
      portal,
      genre: fGenreEl.value || null,
      year: fYearEl.value ? Number(fYearEl.value) : null,
      language: fLangEl.value || null,
      status: fStatusEl.value || null,
      sort: serverSort(),
    });
    render(clientSorted(baseHits), PORTALS[portal]);
  } catch (e) {
    setStatus("Fehler: " + e);
  }
}

// Sortierung gewechselt: nur neu laden, wenn sich der Server-Sort ändert; der reine
// A–Z↔Z–A-Wechsel sortiert die vorhandene Basisliste clientseitig (kein Netz).
let prevServerSort = null;
fSortEl.addEventListener("change", () => {
  const next = serverSort();
  if (next === prevServerSort) {
    markActive();
    render(clientSorted(baseHits), PORTALS[portal]);
  } else {
    prevServerSort = next;
    applyFilters();
  }
});
for (const el of [fGenreEl, fYearEl, fLangEl, fStatusEl]) {
  el.addEventListener("change", () => {
    prevServerSort = serverSort();
    applyFilters();
  });
}
// „In Bibliothek": rein lokaler Filter auf die vorhandene Basisliste (kein Netz).
if (fLibEl) {
  fLibEl.addEventListener("change", () => {
    markActive();
    render(clientSorted(baseHits), PORTALS[portal]);
  });
}

function setStatus(text) {
  statusEl.textContent = text;
  statusEl.hidden = !text;
  gridEl.hidden = !!text;
}

// Poster werden erst geladen, wenn die Karte sichtbar wird (tausende Treffer bleiben
// so flüssig). Das Bild holt der Kern über 1.1.1.1 und liefert es als data:-URI.
const coverCache = new Map();
const coverObserver = new IntersectionObserver(
  (entries, obs) => {
    for (const en of entries) {
      if (!en.isIntersecting) continue;
      const card = en.target;
      obs.unobserve(card);
      loadCover(card, card.dataset.url);
    }
  },
  { rootMargin: "300px" },
);
async function loadCover(card, url) {
  if (!url) return;
  try {
    let uri = coverCache.get(url);
    if (uri === undefined) {
      uri = await invoke("cover", { url });
      coverCache.set(url, uri);
    }
    if (uri && uri.startsWith("data:image/")) {
      card.style.backgroundImage = `url("${uri}")`;
      card.classList.add("has-cover");
    }
  } catch (_) {
    /* kein Poster -> Text-Karte bleibt */
  }
}

// Defensive: der Live-Fallback (ohne Index) liefert bei manchen Portal-Listen rohes
// Karten-HTML im Titel — Tags entfernen, Whitespace glätten. Saubere Titel bleiben unberührt.
function cleanTitle(s) {
  if (!s || s.indexOf("<") < 0) return s || "";
  return s.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

// ---- Virtualisiertes Grid -----------------------------------------------------
// Nur die sichtbaren Zeilen (+ Overscan) liegen im DOM — so bleiben auch die vollen
// Kataloge (bis ~11k Titel) flüssig. Fenster-Mathematik portiert aus dem Desktop-vgrid.
const VGAP = 10,
  VMINCOL = 120,
  VOVERSCAN = 3;
let allHits = [];
let curLabel = "";
let vcols = 0,
  vrowH = 0,
  vgridTop = 0;
let vPrevStart = -1,
  vPrevEnd = -1;
let vwinEl = null;

function computeWindow(count, cols, rowH, scrollTop, gridTop, viewportH, overscan) {
  const c = cols || 1;
  if (rowH <= 0 || count === 0) return { start: 0, end: count, pad: 0 };
  const rows = Math.ceil(count / c);
  const firstRow = Math.floor((scrollTop - gridTop) / rowH);
  const startRow = Math.min(Math.max(0, firstRow - overscan), Math.max(0, rows - 1));
  const rowsInView = Math.ceil((viewportH || 1) / rowH);
  const endRow = Math.min(rows, startRow + rowsInView + overscan * 2);
  return { start: startRow * c, end: Math.min(count, endRow * c), pad: startRow * rowH };
}

// Spaltenzahl + Zeilenhöhe aus der Containerbreite (gleiche Formel wie das CSS-auto-fill).
function measureV() {
  const w = gridEl.clientWidth;
  if (w <= 0) {
    vcols = 0;
    vrowH = 0;
    return;
  }
  const mc = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--mincol"), 10) || VMINCOL;
  vcols = Math.max(1, Math.floor((w + VGAP) / (mc + VGAP)));
  const cardW = (w - (vcols - 1) * VGAP) / vcols;
  vrowH = cardW * 1.5 + VGAP; // Karten im Poster-Format 2:3 → Höhe = Breite × 1.5
  vgridTop = gridEl.getBoundingClientRect().top + window.scrollY;
}

function buildCard(h) {
  const title = cleanTitle(h.title);
  const card = document.createElement("div");
  card.className = "card";
  card.dataset.url = h.url;
  const t = document.createElement("div");
  t.className = "t";
  t.textContent = title;
  const s = document.createElement("div");
  s.className = "s";
  s.textContent = curLabel;
  card.append(t, s);
  card.addEventListener("click", () => openDetail(h.url, title));
  coverObserver.observe(card);
  return card;
}

function setGridHeight() {
  const rows = Math.ceil((allHits.length || 0) / (vcols || 1));
  gridEl.style.height = Math.max(0, rows * vrowH - VGAP) + "px";
}

function renderWindow() {
  if (!gridEl.classList.contains("virt") || !allHits.length || vrowH <= 0) return;
  const { start, end, pad } = computeWindow(
    allHits.length,
    vcols,
    vrowH,
    window.scrollY,
    vgridTop,
    window.innerHeight,
    VOVERSCAN,
  );
  if (start === vPrevStart && end === vPrevEnd) {
    if (vwinEl) vwinEl.style.top = pad + "px";
    return;
  }
  vPrevStart = start;
  vPrevEnd = end;
  if (!vwinEl) {
    vwinEl = document.createElement("div");
    vwinEl.className = "vwin";
    gridEl.append(vwinEl);
  }
  // Scroll-übergreifend nie Beobachter an detachten Karten sammeln.
  for (const old of vwinEl.children) coverObserver.unobserve(old);
  const frag = document.createDocumentFragment();
  for (let i = start; i < end; i++) frag.append(buildCard(allHits[i]));
  vwinEl.replaceChildren(frag);
  vwinEl.style.top = pad + "px";
}

// ---- A–Z-Sprungleiste --------------------------------------------------------
const AZ_LETTERS = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")];
const azrailEl = document.getElementById("azrail");
function initialOf(title) {
  const ch = (title || "").trim().charAt(0).toUpperCase();
  return ch >= "A" && ch <= "Z" ? ch : "#";
}
(function buildRail() {
  const frag = document.createDocumentFragment();
  for (const L of AZ_LETTERS) {
    const b = document.createElement("button");
    b.textContent = L;
    b.addEventListener("click", () => scrollToLetter(L));
    frag.append(b);
  }
  azrailEl.replaceChildren(frag);
})();
function scrollToLetter(L) {
  if (!allHits.length || vrowH <= 0) return;
  const i = allHits.findIndex((h) => initialOf(cleanTitle(h.title)) === L);
  if (i < 0) return;
  const row = Math.floor(i / (vcols || 1));
  window.scrollTo({ top: Math.max(0, Math.round(vgridTop + row * vrowH)), behavior: "auto" });
}
// Rail nur bei alphabetisch sortiertem Portal-Grid mit vielen Treffern zeigen.
function updateRail() {
  const show =
    gridEl.classList.contains("virt") &&
    !filtersEl.hidden &&
    (fSortEl.value === "az" || fSortEl.value === "za") &&
    allHits.length > 40;
  azrailEl.hidden = !show;
}

function render(hits, label) {
  allHits = hits || [];
  curLabel = label;
  vPrevStart = -1;
  vPrevEnd = -1;
  vwinEl = null;
  gridEl.classList.remove("grid");
  gridEl.classList.add("virt");
  gridEl.style.height = "";
  gridEl.replaceChildren();
  if (!allHits.length) {
    setStatus("Keine Treffer.");
    azrailEl.hidden = true;
    return;
  }
  setStatus("");
  window.scrollTo(0, 0);
  measureV();
  setGridHeight();
  renderWindow();
  updateRail();
}

// Beim Scrollen/Resizen nur das Fenster neu berechnen (rAF-gedrosselt).
let vScrollQueued = false;
window.addEventListener(
  "scroll",
  () => {
    if (vScrollQueued) return;
    vScrollQueued = true;
    requestAnimationFrame(() => {
      vScrollQueued = false;
      renderWindow();
    });
  },
  { passive: true },
);
window.addEventListener("resize", () => {
  if (!gridEl.classList.contains("virt")) return;
  measureV();
  setGridHeight();
  vPrevStart = -1;
  vPrevEnd = -1;
  renderWindow();
});

async function loadCatalog(p) {
  portal = p;
  try {
    localStorage.setItem("vindex:lastportal", p);
  } catch (_) {
    /* egal */
  }
  qEl.value = "";
  navBtns.forEach((b) => b.classList.toggle("on", b.dataset.portal === p));
  resetFiltersFor(p);
  filtersEl.hidden = false;
  prevServerSort = null;
  await applyFilters();
}

async function doSearch(kw) {
  if (!kw.trim()) return loadCatalog(portal);
  pushSearch(kw);
  // Suche überschreibt die Filter (eigener Pfad, portalübergreifend) → Leiste ausblenden.
  recentsEl.hidden = true;
  filtersEl.hidden = true;
  azrailEl.hidden = true;
  setStatus("Suche …");
  try {
    render(await invoke("search", { keyword: kw.trim() }), "Suche");
  } catch (e) {
    setStatus("Fehler: " + e);
  }
}

// ---- Detail (Titel → Staffeln → Folgen) --------------------------------------
const detailEl = document.getElementById("detail");
const dtitleEl = document.getElementById("dtitle");
const dstarEl = document.getElementById("dstar");
const dmetaEl = document.getElementById("dmeta");
const dposterEl = document.getElementById("dposter");
const ddescEl = document.getElementById("ddesc");
const dlangsEl = document.getElementById("dlangs");
const dseasonsEl = document.getElementById("dseasons");
const depsEl = document.getElementById("deps");
let curUrl = null;
let curLang = null; // gewählte Sprachvariante (null = Auto/Fallback)

function pad(n) {
  return n < 10 ? "0" + n : "" + n;
}

// Aktuelle Folgenliste (für automatisches Weiterspielen): Zeilen als {e, badge}.
let curRows = [];
let curPlayKey = null;

// Mehrfachauswahl zum Herunterladen mehrerer Folgen.
let selectMode = false;
const selected = new Set(); // Episoden-URLs
let curSeason = 0;
let curAllBtn = null;
let curSelBtn = null;

function updateSelBar() {
  if (!curAllBtn || !curSelBtn) return;
  const seasonLabel = curSeason === 0 ? "⬇ Alle Filme" : "⬇ Ganze Staffel";
  if (selectMode) {
    curSelBtn.textContent = "Abbrechen";
    curAllBtn.textContent = selected.size ? `⬇ Auswahl laden (${selected.size})` : seasonLabel;
  } else {
    curSelBtn.textContent = "☑ Auswählen";
    curAllBtn.textContent = seasonLabel;
  }
}
function setSelectMode(on) {
  selectMode = on;
  if (!on) {
    selected.clear();
    for (const r of curRows) {
      r.row.classList.remove("sel");
      r.dl.style.display = "";
    }
  } else {
    for (const r of curRows) r.dl.style.display = "none";
  }
  updateSelBar();
}
function toggleSel(e, row) {
  if (selected.has(e.url)) {
    selected.delete(e.url);
    row.classList.remove("sel");
  } else {
    selected.add(e.url);
    row.classList.add("sel");
  }
  updateSelBar();
}
// Haupt-Button: im Auswahlmodus mit Auswahl → nur die Ausgewählten laden (und Modus
// verlassen, damit die Zeilen-Buttons den Fortschritt zeigen), sonst ganze Staffel.
function onAllBtn() {
  if (selectMode && selected.size) {
    const pick = curRows.filter((r) => selected.has(r.e.url));
    setSelectMode(false);
    for (const r of pick) enqueueDownload(r.e, r.dl);
  } else {
    downloadSeason();
  }
}

async function loadEpisodes(season, btn) {
  [...dseasonsEl.children].forEach((b) => b.classList.toggle("on", b === btn));
  depsEl.replaceChildren();
  depsEl.textContent = "Lade Folgen …";
  curRows = [];
  selectMode = false;
  selected.clear();
  curSeason = season;
  try {
    const eps = await invoke("episodes", { url: curUrl, season });
    depsEl.replaceChildren();
    if (!eps.length) {
      depsEl.textContent = "Keine Folgen.";
      return;
    }
    // Steuerleiste: ganze Staffel / Auswahl laden.
    const bar = document.createElement("div");
    bar.className = "epbar";
    const allBtn = document.createElement("button");
    allBtn.className = "seasondl";
    allBtn.addEventListener("click", onAllBtn);
    const selBtn = document.createElement("button");
    selBtn.className = "seasondl";
    selBtn.addEventListener("click", () => setSelectMode(!selectMode));
    bar.append(allBtn, selBtn);
    depsEl.append(bar);
    curAllBtn = allBtn;
    curSelBtn = selBtn;
    updateSelBar();
    for (const e of eps) {
      const row = document.createElement("div");
      row.className = "ep";
      const n = document.createElement("div");
      n.className = "n";
      n.textContent = e.season === 0 ? "Film" : `S${pad(e.season)}E${pad(e.episode)}`;
      const et = document.createElement("div");
      et.className = "et";
      et.textContent = e.title || "";
      const dl = document.createElement("button");
      dl.className = "dl";
      dl.textContent = "⬇";
      dl.addEventListener("click", (ev) => {
        ev.stopPropagation();
        enqueueDownload(e, dl);
      });
      row.append(n, et, dl);
      // Langer Druck (oder Rechtsklick) → Hoster-Picker; kurzer Tap → Auto-Hoster abspielen.
      // lpFired unterdrückt den Tap-Click, der nach dem Long-Press noch feuert.
      let lpTimer = null;
      let lpFired = false;
      const startLP = () => {
        lpFired = false;
        lpTimer = setTimeout(() => {
          lpTimer = null;
          lpFired = true;
          if (!selectMode) openHosterPicker(e, n);
        }, 550);
      };
      const cancelLP = () => {
        if (lpTimer) {
          clearTimeout(lpTimer);
          lpTimer = null;
        }
      };
      row.addEventListener("touchstart", startLP, { passive: true });
      row.addEventListener("touchend", cancelLP);
      row.addEventListener("touchmove", cancelLP);
      row.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        if (!selectMode) openHosterPicker(e, n);
      });
      row.addEventListener("click", () => {
        if (lpFired) {
          lpFired = false;
          return;
        }
        selectMode ? toggleSel(e, row) : playEpisode(e, n);
      });
      depsEl.append(row);
      curRows.push({ e, badge: n, dl, row });
    }
    // Bereits geladene Folgen markieren (nebenläufig, exakt über den Kern-Dateinamen).
    invoke("downloaded_flags", {
      title: dtitleEl.textContent || "video",
      eps: eps.map((e) => ({ season: e.season, episode: e.episode, isFilm: e.season === 0 })),
    })
      .then((flags) => {
        if (!Array.isArray(flags)) return;
        curRows.forEach((r, i) => {
          if (flags[i] && r.dl.textContent !== "✓") {
            r.dl.textContent = "✓";
            r.dl.classList.add("on");
          }
        });
      })
      .catch(() => {});
  } catch (err) {
    depsEl.textContent = "Fehler: " + err;
  }
}

// Fortschritts-Events werden per Karten-ID an den jeweiligen Button geroutet — so
// überlagern sich parallele Downloads nicht (früher ein globaler „dlButton").
const dlButtons = new Map(); // id -> btn
window.__TAURI__.event.listen("download:progress", (e) => {
  const p = e.payload;
  const btn = dlButtons.get(p.id);
  if (!btn) return;
  if (p.phase === "segment" && p.total > 0) {
    btn.textContent = Math.floor((p.done / p.total) * 100) + "%";
  } else if (p.phase === "resolving") {
    btn.textContent = "…";
  } else if (p.phase === "muxing") {
    btn.textContent = "⏳";
  }
});

// Download-Queue mit begrenzter Parallelität: Standard 1 (ein Foreground-Lauf), per Setting
// bis zu 3 gleichzeitig. Jede laufende Karte bekommt eine ID, der Kern hängt sie ans Event.
const dlQueue = [];
let dlRunning = 0;
let dlSeq = 0;

function maxParallel() {
  try {
    const n = parseInt(localStorage.getItem("vindex:dlpar") || "1", 10);
    return Math.min(3, Math.max(1, n || 1));
  } catch {
    return 1;
  }
}

// Download-Tempo als kB/s (0 = unbegrenzt). Gilt global über alle parallelen Downloads.
function dlRate() {
  try {
    const n = parseInt(localStorage.getItem("vindex:dlrate") || "0", 10);
    return n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

function enqueueDownload(e, btn) {
  // Bereits erledigt, in der Queue oder gerade laufend? Nicht doppelt.
  if (
    btn.textContent === "✓" ||
    btn.dataset.dlrun === "1" ||
    dlQueue.some((t) => t.e.url === e.url)
  )
    return;
  dlQueue.push({ e, btn });
  btn.classList.add("on");
  btn.textContent = "⋯"; // wartet in der Queue
  pumpQueue();
}

// Füllt freie Slots bis maxParallel(). Jeder Lauf meldet sich am Ende zurück.
function pumpQueue() {
  while (dlRunning < maxParallel() && dlQueue.length) {
    const item = dlQueue.shift();
    dlRunning++;
    runOne(item).finally(() => {
      dlRunning--;
      pumpQueue();
    });
  }
}

async function runOne({ e, btn }) {
  // „Nur über WLAN": auf getakteter Verbindung überspringen (später auf WLAN erneut).
  if (wifiOnly()) {
    let metered = false;
    try {
      metered = await invoke("is_metered");
    } catch (_) {
      metered = false;
    }
    if (metered) {
      btn.classList.remove("on");
      btn.textContent = "WLAN";
      setTimeout(() => {
        if (btn.textContent === "WLAN") btn.textContent = "⬇";
      }, 4000);
      return;
    }
  }
  // Akku-Pause: bei <20% ohne Netzteil überspringen.
  if (batterySave()) {
    let low = false;
    try {
      low = await invoke("battery_low");
    } catch (_) {
      low = false;
    }
    if (low) {
      btn.classList.remove("on");
      btn.textContent = "Akku";
      setTimeout(() => {
        if (btn.textContent === "Akku") btn.textContent = "⬇";
      }, 4000);
      return;
    }
  }
  const id = "dl" + dlSeq++;
  dlButtons.set(id, btn);
  btn.dataset.dlrun = "1";
  btn.classList.add("on");
  btn.textContent = "…";
  try {
    await invoke("download", {
      id,
      url: e.url,
      title: dtitleEl.textContent || "video",
      season: e.season,
      episode: e.episode,
      isFilm: e.season === 0,
      lang: curLang,
      maxKbps: dlRate(),
    });
    btn.textContent = "✓";
  } catch (err) {
    btn.textContent = "✕";
    ddescEl.textContent = "Download fehlgeschlagen: " + err;
  } finally {
    dlButtons.delete(id);
    delete btn.dataset.dlrun;
    btn.classList.remove("on");
    setTimeout(() => {
      if (btn.textContent === "✕") btn.textContent = "⬇";
    }, 4000);
  }
}

// Alle Folgen der aktuellen Staffel in die Queue legen (laufen je nach Limit parallel).
function downloadSeason() {
  for (const r of curRows) enqueueDownload(r.e, r.dl);
}

// Tap auf eine Folge: Stream auflösen (Hoster-Resolver, inkl. Stufe 3) und im
// Media3-Player starten. Der Zustand wird am Nummern-Badge der Zeile angezeigt.
let playing = false;
async function playEpisode(e, badge) {
  if (playing) return;
  playing = true;
  const label = badge.textContent;
  badge.textContent = "…";
  // Fürs Weiterschauen merken (nur aus der Detailansicht — dort stimmen Serientitel/
  // Titel-URL; aus Home gestartet bleibt der vorhandene Eintrag unverändert).
  if (!detailEl.hidden) recordCW(e, dtitleEl.textContent, curUrl, PORTALS[portal]);
  try {
    // Stream auflösen und AniSkip parallel (AniSkip darf nicht blockieren/scheitern).
    const [r, skips] = await Promise.all([
      invoke("resolve", { url: e.url, lang: curLang }),
      invoke("aniskip", { url: e.url, season: e.season, episode: e.episode }).catch(() => []),
    ]);
    await invoke("play", {
      url: r.url,
      referer: r.referer,
      skips: skips && skips.length ? JSON.stringify(skips) : null,
      episodeKey: playKey(e.url),
      maxHeight: qualityCap(),
      backgroundAudio: bgAudio(),
    });
    curPlayKey = e.url;
    badge.textContent = "▶";
    setTimeout(() => (badge.textContent = label), 1500);
  } catch (err) {
    badge.textContent = "✕";
    ddescEl.textContent = "Konnte nicht abspielen: " + err;
    setTimeout(() => (badge.textContent = label), 2500);
  } finally {
    playing = false;
  }
}

// Einen bereits aufgelösten Stream abspielen (AniSkip dazu, nicht blockierend). Von
// playEpisode (Auto-Hoster) und dem Hoster-Picker gemeinsam genutzt.
async function playResolved(r, e, badge, label) {
  const skips = await invoke("aniskip", {
    url: e.url,
    season: e.season,
    episode: e.episode,
  }).catch(() => []);
  await invoke("play", {
    url: r.url,
    referer: r.referer,
    skips: skips && skips.length ? JSON.stringify(skips) : null,
    episodeKey: playKey(e.url),
    maxHeight: qualityCap(),
    backgroundAudio: bgAudio(),
  });
  curPlayKey = e.url;
  badge.textContent = "▶";
  setTimeout(() => (badge.textContent = label), 1500);
}

// Hoster-Picker: verfügbare Hoster der Folge laden und zur Wahl stellen. Nützlich,
// wenn der Auto-Hoster klemmt oder man gezielt einen bestimmten will.
let hosterMenuEl = null;
async function openHosterPicker(e, badge) {
  if (playing || hosterMenuEl) return;
  const label = badge.textContent;
  badge.textContent = "…";
  let list;
  try {
    list = await invoke("episode_hosters", { url: e.url, lang: curLang });
  } catch (err) {
    badge.textContent = "✕";
    ddescEl.textContent = "Hoster laden fehlgeschlagen: " + err;
    setTimeout(() => (badge.textContent = label), 2500);
    return;
  }
  badge.textContent = label;
  if (!list || !list.length) {
    ddescEl.textContent = "Keine Hoster gefunden.";
    setTimeout(() => {
      if (ddescEl.textContent === "Keine Hoster gefunden.") ddescEl.textContent = "";
    }, 2500);
    return;
  }
  showHosterMenu(list, e, badge, label);
}
function closeHosterMenu() {
  if (hosterMenuEl) {
    hosterMenuEl.remove();
    hosterMenuEl = null;
  }
}
function showHosterMenu(list, e, badge, label) {
  closeHosterMenu();
  const back = document.createElement("div");
  back.className = "hostback";
  const menu = document.createElement("div");
  menu.className = "hostmenu";
  const h = document.createElement("div");
  h.className = "hosttitle";
  h.textContent = "Hoster wählen";
  menu.append(h);
  for (const o of list) {
    const b = document.createElement("button");
    b.className = "hostitem";
    b.textContent = o.hoster;
    b.addEventListener("click", async () => {
      closeHosterMenu();
      if (playing) return;
      playing = true;
      badge.textContent = "…";
      try {
        const r = await invoke("resolve_hoster", { url: e.url, hoster: o.hoster, lang: curLang });
        await playResolved(r, e, badge, label);
      } catch (err) {
        badge.textContent = "✕";
        ddescEl.textContent = "Konnte nicht abspielen: " + err;
        setTimeout(() => (badge.textContent = label), 2500);
      } finally {
        playing = false;
      }
    });
    menu.append(b);
  }
  back.append(menu);
  back.addEventListener("click", (ev) => {
    if (ev.target === back) closeHosterMenu();
  });
  document.body.append(back);
  hosterMenuEl = back;
}

async function openDetail(url, title) {
  curUrl = url;
  dtitleEl.textContent = title;
  dstarEl.classList.toggle("on", wlHas(url));
  dstarEl.textContent = wlHas(url) ? "★" : "☆";
  dcollpanelEl.hidden = true;
  dmetaEl.textContent = "";
  ddescEl.textContent = "";
  curLang = null;
  dlangsEl.replaceChildren();
  // Poster (parallel): Titel-Cover als data:-URI in den Detail-Kopf.
  dposterEl.hidden = true;
  dposterEl.removeAttribute("src");
  invoke("cover", { url })
    .then((uri) => {
      if (curUrl === url && uri && uri.startsWith("data:image/")) {
        dposterEl.src = uri;
        dposterEl.hidden = false;
      }
    })
    .catch(() => {});
  // Sprachvarianten (parallel): Auto + verfügbare Sprachen als Chips.
  invoke("available_languages", { url })
    .then((langs) => {
      dlangsEl.replaceChildren();
      if (curUrl !== url || !langs || !langs.length) return;
      const mk = (label, val) => {
        const b = document.createElement("button");
        b.textContent = label;
        if (curLang === val) b.classList.add("on");
        b.addEventListener("click", () => {
          curLang = val;
          [...dlangsEl.children].forEach((x) => x.classList.toggle("on", x === b));
        });
        return b;
      };
      dlangsEl.append(mk("Auto", null));
      for (const l of langs) dlangsEl.append(mk(l, l));
    })
    .catch(() => {});
  dseasonsEl.replaceChildren();
  depsEl.replaceChildren();
  detailEl.hidden = false;
  // Beschreibung (parallel, nicht blockierend).
  invoke("title_meta", { url })
    .then((m) => {
      ddescEl.textContent = (m && m.description) || "";
      const parts = [];
      if (m && m.year) parts.push(m.year);
      if (m && typeof m.rating === "number") parts.push("★ " + m.rating.toFixed(1));
      if (m && m.genres && m.genres.length) parts.push(m.genres.slice(0, 4).join(", "));
      dmetaEl.textContent = parts.join("  ·  ");
    })
    .catch(() => {});
  // Staffeln laden, erste Staffel direkt öffnen.
  depsEl.textContent = "Lade Staffeln …";
  try {
    const secs = await invoke("seasons", { url });
    depsEl.replaceChildren();
    if (!secs.length) {
      depsEl.textContent = "Keine Staffeln.";
      return;
    }
    secs.forEach((sec, i) => {
      const b = document.createElement("button");
      b.textContent = sec === 0 ? "Filme" : "Staffel " + sec;
      b.addEventListener("click", () => loadEpisodes(sec, b));
      dseasonsEl.append(b);
      if (i === 0) loadEpisodes(sec, b);
    });
  } catch (err) {
    depsEl.textContent = "Fehler: " + err;
  }
}

document.getElementById("dback").addEventListener("click", () => {
  detailEl.hidden = true;
  curUrl = null;
});
dstarEl.addEventListener("click", () => {
  if (!curUrl) return;
  const on = wlToggle(curUrl, dtitleEl.textContent, PORTALS[portal]);
  dstarEl.classList.toggle("on", on);
  dstarEl.textContent = on ? "★" : "☆";
  syncSubscriptions();
});

// Einen Home-Eintrag entfernen: cont = Resume-Position + cw-Eintrag, wl = Merkliste,
// hist = alle cw-Einträge dieser Serie.
async function removeHomeEntry(kind, key) {
  if (kind === "cont") {
    try {
      await invoke("resume_clear", { url: key });
    } catch (_) {
      /* egal */
    }
    const cw = readCW();
    if (cw[key]) {
      delete cw[key];
      writeCW(cw);
    }
  } else if (kind === "wl") {
    const wl = readWL();
    if (wl[key]) {
      delete wl[key];
      writeWL(wl);
    }
  } else if (kind === "hist") {
    const cw = readCW();
    let changed = false;
    for (const [ep, meta] of Object.entries(cw)) {
      const tUrl = (meta && meta.titleUrl) || deriveTitleUrl(ep);
      if (tUrl === key) {
        delete cw[ep];
        changed = true;
      }
    }
    if (changed) writeCW(cw);
  }
}
function rmBtn(kind, key) {
  const b = document.createElement("button");
  b.className = "rm";
  b.textContent = "✕";
  b.setAttribute("aria-label", "Entfernen");
  b.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    await removeHomeEntry(kind, key);
    loadHome(homeBtn);
  });
  return b;
}

// „Neue Folgen" der Merkliste: Folgenzahl je Titel (index-basiert) mit dem gemerkten
// Stand vergleichen; bei mehr Folgen ein „neu"-Badge setzen und den Stand aktualisieren.
async function checkNewEpisodes() {
  let epc = {};
  try {
    epc = JSON.parse(localStorage.getItem("vindex:epc") || "{}");
  } catch {
    epc = {};
  }
  let changed = false;
  for (const card of [...gridEl.querySelectorAll(".card[data-tu]")]) {
    const url = card.dataset.tu;
    if (!url) continue;
    let count = 0;
    try {
      count = await invoke("episode_count", { url });
    } catch {
      continue;
    }
    if (!count) continue;
    const prev = epc[url];
    if (typeof prev === "number" && count > prev && !card.querySelector(".new")) {
      const n = document.createElement("div");
      n.className = "new";
      n.textContent = "neu";
      card.append(n);
    }
    if (epc[url] !== count) {
      epc[url] = count;
      changed = true;
    }
  }
  if (changed) {
    try {
      localStorage.setItem("vindex:epc", JSON.stringify(epc));
    } catch {
      /* egal */
    }
    syncSubscriptions();
  }
}

// Home „Weiterschauen": offene Folgen (resume_list) mit lokalen Metadaten, zuletzt
// gespielte zuerst. Tap setzt die Wiedergabe an der gemerkten Position fort.
async function loadHome(btn) {
  navBtns.forEach((b) => b.classList.toggle("on", b === btn));
  qEl.value = "";
  filtersEl.hidden = true;
  azrailEl.hidden = true;
  allHits = [];
  curRows = [];
  gridEl.classList.add("grid");
  gridEl.classList.remove("virt");
  gridEl.style.height = "";
  gridEl.replaceChildren();
  setStatus("Lade …");
  let resume = [];
  try {
    resume = JSON.parse((await invoke("resume_list")) || "[]");
  } catch (_) {
    /* keine/leer */
  }
  const cw = readCW();
  const cont = resume
    // Nur echte Portal-Episoden/Filme — Offline-Datei-Resumes (content://) gehören in
    // die Bibliothek, nicht ins Weiterschauen.
    .filter((r) => /^https?:\/\//.test(r.url || ""))
    .map((r) => ({ ...r, meta: cw[r.url] || null }))
    .sort((a, b) => (b.meta?.ts || 0) - (a.meta?.ts || 0));
  const wl = Object.values(readWL()).sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const sec = (text) => {
    const h = document.createElement("div");
    h.className = "sec";
    h.textContent = text;
    return h;
  };
  const frag = document.createDocumentFragment();
  // Weiterschauen
  if (cont.length) {
    frag.append(sec("Weiterschauen"));
    for (const it of cont) {
      const meta = it.meta;
      const tUrl = (meta && meta.titleUrl) || deriveTitleUrl(it.url);
      const card = document.createElement("div");
      card.className = "card";
      if (tUrl) {
        card.dataset.url = tUrl;
        coverObserver.observe(card);
      }
      const t = document.createElement("div");
      t.className = "t";
      t.textContent = (meta && meta.title) || prettySlug(it.url);
      const s = document.createElement("div");
      s.className = "s";
      const lbl = meta && meta.label ? meta.label + " · " : "";
      s.textContent = `${lbl}ab ${fmtTime(it.pos)}`;
      card.append(t, s, rmBtn("cont", it.url));
      card.addEventListener("click", () => {
        const e = { url: it.url, season: (meta && meta.season) || 0, episode: (meta && meta.episode) || 0 };
        playEpisode(e, s);
      });
      frag.append(card);
    }
  }
  // Merkliste
  if (wl.length) {
    frag.append(sec("Merkliste"));
    for (const it of wl) {
      const card = document.createElement("div");
      card.className = "card";
      if (it.titleUrl) {
        card.dataset.url = it.titleUrl;
        coverObserver.observe(card);
      }
      const t = document.createElement("div");
      t.className = "t";
      t.textContent = it.title || prettySlug(it.titleUrl || "");
      const s = document.createElement("div");
      s.className = "s";
      s.textContent = it.portal || "gemerkt";
      card.dataset.tu = it.titleUrl || "";
      card.append(t, s, rmBtn("wl", it.titleUrl));
      card.addEventListener("click", () => openDetail(it.titleUrl, it.title || prettySlug(it.titleUrl || "")));
      frag.append(card);
    }
  }
  // Verlauf: zuletzt gesehene Serien (aus cw), die nicht gerade im Weiterschauen stehen,
  // je Titel ein Eintrag, neueste zuerst.
  const inProgress = new Set(cont.map((it) => (it.meta && it.meta.titleUrl) || deriveTitleUrl(it.url)));
  const histMap = new Map();
  for (const [epUrl, meta] of Object.entries(cw)) {
    const tUrl = (meta && meta.titleUrl) || deriveTitleUrl(epUrl);
    if (inProgress.has(tUrl)) continue;
    const ts = (meta && meta.ts) || 0;
    const prev = histMap.get(tUrl);
    if (!prev || ts > prev.ts) {
      histMap.set(tUrl, {
        title: (meta && meta.title) || prettySlug(epUrl),
        titleUrl: tUrl,
        portal: (meta && meta.portal) || "",
        ts,
      });
    }
  }
  const hist = [...histMap.values()].sort((a, b) => b.ts - a.ts).slice(0, 12);
  if (hist.length) {
    frag.append(sec("Zuletzt gesehen"));
    for (const it of hist) {
      const card = document.createElement("div");
      card.className = "card";
      if (it.titleUrl) {
        card.dataset.url = it.titleUrl;
        coverObserver.observe(card);
      }
      const t = document.createElement("div");
      t.className = "t";
      t.textContent = it.title;
      const s = document.createElement("div");
      s.className = "s";
      s.textContent = it.portal || "gesehen";
      card.append(t, s, rmBtn("hist", it.titleUrl));
      card.addEventListener("click", () => openDetail(it.titleUrl, it.title));
      frag.append(card);
    }
  }
  // Sammlungen (benannte Gruppen) als eigene Abschnitte.
  const colls = readColl().filter((c) => c.items && c.items.length);
  for (const c of colls) {
    frag.append(sec("📁 " + c.name));
    for (const it of [...c.items].sort((a, b) => (b.ts || 0) - (a.ts || 0))) {
      const card = document.createElement("div");
      card.className = "card";
      if (it.url) {
        card.dataset.url = it.url;
        coverObserver.observe(card);
      }
      const t = document.createElement("div");
      t.className = "t";
      t.textContent = it.title || prettySlug(it.url || "");
      const s = document.createElement("div");
      s.className = "s";
      s.textContent = c.name;
      card.append(t, s);
      card.addEventListener("click", () => openDetail(it.url, it.title || prettySlug(it.url || "")));
      frag.append(card);
    }
  }
  const hasOwn = cont.length || wl.length || hist.length || colls.length;
  if (hasOwn) {
    gridEl.append(frag);
    setStatus("");
  } else {
    setStatus("Lade …");
  }
  // Merkliste auf neue Folgen prüfen (index-basiert, nebenläufig).
  if (wl.length) checkNewEpisodes();
  // Entdecken: neueste Titel des zuletzt gebrowsten Portals (index-basiert, schnell).
  let lp = "aniworld";
  try {
    lp = localStorage.getItem("vindex:lastportal") || "aniworld";
  } catch (_) {
    /* Default */
  }
  const emptyHint = "Noch nichts hier. Spiel eine Folge an oder merke dir Titel mit ☆.";
  try {
    const neu = await invoke("discover", { portal: lp, sort: "newest" });
    // Inzwischen weggewechselt? Dann nichts anhängen.
    if (!homeBtn || !homeBtn.classList.contains("on")) return;
    const list = (neu || []).slice(0, 12);
    if (list.length) {
      const f2 = document.createDocumentFragment();
      f2.append(sec(`Neu bei ${PORTALS[lp] || lp}`));
      for (const h of list) {
        const title = cleanTitle(h.title);
        const card = document.createElement("div");
        card.className = "card";
        card.dataset.url = h.url;
        coverObserver.observe(card);
        const t = document.createElement("div");
        t.className = "t";
        t.textContent = title;
        const s = document.createElement("div");
        s.className = "s";
        s.textContent = PORTALS[lp] || lp;
        card.append(t, s);
        card.addEventListener("click", () => openDetail(h.url, title));
        f2.append(card);
      }
      gridEl.append(f2);
      setStatus("");
    } else if (!hasOwn) {
      setStatus(emptyHint);
    }
  } catch (_) {
    if (!hasOwn) setStatus(emptyHint);
  }
}

// Kleiner Namens-Dialog (prompt() ist im WebView unzuverlässig). Gibt den eingegebenen
// Text zurück oder null bei Abbruch. Nutzt die Overlay-Styles des Hoster-Menüs.
function promptName(title, current) {
  return new Promise((resolve) => {
    const back = document.createElement("div");
    back.className = "hostback";
    const menu = document.createElement("div");
    menu.className = "hostmenu";
    const h = document.createElement("div");
    h.className = "hosttitle";
    h.textContent = title;
    const inp = document.createElement("input");
    inp.type = "text";
    inp.value = current || "";
    inp.style.cssText =
      "width:100%;box-sizing:border-box;padding:12px;border-radius:10px;border:1px solid var(--line);background:var(--surface2);color:var(--text);font-size:15px;margin-bottom:10px";
    const ok = document.createElement("button");
    ok.className = "hostitem";
    ok.textContent = "Umbenennen";
    const cancel = document.createElement("button");
    cancel.className = "hostitem";
    cancel.textContent = "Abbrechen";
    cancel.style.marginBottom = "0";
    const done = (v) => {
      back.remove();
      resolve(v);
    };
    ok.addEventListener("click", () => done(inp.value.trim()));
    cancel.addEventListener("click", () => done(null));
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") done(inp.value.trim());
    });
    back.addEventListener("click", (e) => {
      if (e.target === back) done(null);
    });
    menu.append(h, inp, ok, cancel);
    back.append(menu);
    document.body.append(back);
    setTimeout(() => inp.focus(), 60);
  });
}

// Bibliothek: heruntergeladene Dateien (Movies/vindex) listen und offline abspielen.
async function loadLibrary(btn) {
  navBtns.forEach((b) => b.classList.toggle("on", b === btn));
  qEl.value = "";
  filtersEl.hidden = true;
  azrailEl.hidden = true;
  setStatus("Lade Bibliothek …");
  try {
    const items = JSON.parse((await invoke("downloads")) || "[]");
    // Bibliothek ist klein → normales CSS-Grid, keine Virtualisierung.
    allHits = [];
    gridEl.classList.add("grid");
    gridEl.classList.remove("virt");
    gridEl.style.height = "";
    gridEl.replaceChildren();
    if (!items.length) {
      setStatus("Noch keine Downloads.");
      return;
    }
    const frag = document.createDocumentFragment();
    for (const it of items) {
      const card = document.createElement("div");
      card.className = "card";
      const t = document.createElement("div");
      t.className = "t";
      t.textContent = it.name;
      const s = document.createElement("div");
      s.className = "s";
      s.textContent = "Offline";
      const rn = document.createElement("button");
      rn.className = "rn";
      rn.textContent = "✎";
      rn.setAttribute("aria-label", "Umbenennen");
      rn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const dot = it.name.lastIndexOf(".");
        const ext = dot > 0 ? it.name.slice(dot) : "";
        const base = dot > 0 ? it.name.slice(0, dot) : it.name;
        const v = await promptName("Umbenennen", base);
        if (v == null || !v.trim()) return;
        let nn = v.trim();
        if (ext && !nn.toLowerCase().endsWith(ext.toLowerCase())) nn += ext;
        try {
          await invoke("rename_download", { uri: it.uri, name: nn });
        } catch (_) {
          /* egal */
        }
        loadLibrary(btn);
      });
      const x = document.createElement("button");
      x.className = "rm";
      x.textContent = "✕";
      x.setAttribute("aria-label", "Löschen");
      x.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        // Genau diese eine Datei löschen (vollständige URI).
        try {
          await invoke("delete_download", { uri: it.uri });
        } catch (_) {
          /* egal */
        }
        loadLibrary(btn);
      });
      card.append(t, s, rn, x);
      card.addEventListener("click", () => playLocal(it.uri, card));
      frag.append(card);
    }
    // Speicherverbrauch: Gesamtgröße aller Downloads oben anzeigen.
    const totalBytes = items.reduce((a, it) => a + (Number(it.size) || 0), 0);
    const info = document.createElement("div");
    info.className = "s";
    info.style.cssText = "grid-column:1/-1;color:var(--muted);padding:2px 4px 8px";
    info.textContent = `${items.length} ${items.length === 1 ? "Download" : "Downloads"} · ${fmtBytes(totalBytes)}`;
    gridEl.append(info);
    gridEl.append(frag);
    setStatus("");
  } catch (e) {
    setStatus("Fehler: " + e);
  }
}
async function playLocal(uri, card) {
  card.style.opacity = "0.5";
  try {
    await invoke("play", { url: uri, referer: null, skips: null, episodeKey: playKey(uri), backgroundAudio: bgAudio() });
  } catch (e) {
    setStatus("Konnte nicht abspielen: " + e);
    setTimeout(() => setStatus(""), 2500);
  } finally {
    card.style.opacity = "";
  }
}

// „Abspielen" aus der Fertig-Notification: der Kern hat die content-URI gemerkt, wenn der
// Nutzer sie angetippt hat. Beim Vordergrund-Wechsel (und beim Start) abholen + offline
// abspielen. Einmalig (take_pending_play löscht den Marker).
let pendingPlayBusy = false;
async function checkPendingPlay() {
  if (pendingPlayBusy || locked) return; // nicht hinter der App-Sperre abspielen
  pendingPlayBusy = true;
  try {
    const uri = (await invoke("take_pending_play")) || "";
    if (uri) {
      await invoke("play", { url: uri, referer: null, skips: null, episodeKey: playKey(uri), backgroundAudio: bgAudio() });
    }
  } catch (_) {
    /* kein offener Play oder Abspielen fehlgeschlagen — still */
  } finally {
    pendingPlayBusy = false;
  }
}

const homeBtn = document.querySelector("nav button[data-home]");
navBtns.forEach((b) =>
  b.addEventListener("click", () =>
    b.dataset.home ? loadHome(b) : b.dataset.lib ? loadLibrary(b) : loadCatalog(b.dataset.portal),
  ),
);
qEl.addEventListener("change", () => doSearch(qEl.value));

// ---- Letzte Suchen -----------------------------------------------------------
const SEARCH_KEY = "vindex:searches";
const recentsEl = document.getElementById("recents");
function readSearches() {
  try {
    const a = JSON.parse(localStorage.getItem(SEARCH_KEY) || "[]");
    return Array.isArray(a) ? a : [];
  } catch {
    return [];
  }
}
function pushSearch(q) {
  if (incognito()) return; // keine Suchhistorie
  q = (q || "").trim();
  if (!q) return;
  let a = readSearches().filter((x) => x !== q);
  a.unshift(q);
  a = a.slice(0, 8);
  try {
    localStorage.setItem(SEARCH_KEY, JSON.stringify(a));
  } catch {
    /* egal */
  }
}
function showRecents() {
  const a = readSearches();
  recentsEl.replaceChildren();
  if (!a.length) {
    recentsEl.hidden = true;
    return;
  }
  for (const q of a) {
    const b = document.createElement("button");
    b.textContent = q;
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => {
      qEl.value = q;
      recentsEl.hidden = true;
      doSearch(q);
    });
    recentsEl.append(b);
  }
  recentsEl.hidden = false;
}
qEl.addEventListener("focus", () => {
  if (!qEl.value.trim()) showRecents();
});
qEl.addEventListener("input", () => {
  const q = qEl.value.trim();
  if (q) recentsEl.hidden = true;
  // Tipp-sofort-Filter des geladenen Portal-Katalogs (nur auf den Portal-Tabs, nicht
  // Home/Bibliothek/Suche). Enter löst weiterhin die portalübergreifende Suche aus.
  if (filtersEl.hidden) return;
  const ql = q.toLowerCase();
  const sorted = clientSorted(baseHits);
  const filtered = ql
    ? sorted.filter((h) => cleanTitle(h.title).toLowerCase().includes(ql))
    : sorted;
  render(filtered, PORTALS[portal]);
});
qEl.addEventListener("blur", () => {
  setTimeout(() => {
    recentsEl.hidden = true;
  }, 150);
});

// ---- Einstellungen (Download-Ziel / SAF-Ordner) ------------------------------
const settingsEl = document.getElementById("settings");
const safValEl = document.getElementById("safval");
const safClearBtn = document.getElementById("safclear");

// SAF-Status holen und anzeigen: "" = öffentlich, sonst der Ordnername.
async function refreshSaf() {
  try {
    const name = (await invoke("saf_status")) || "";
    if (name) {
      safValEl.textContent = name + " (privat)";
      safClearBtn.hidden = false;
    } else {
      safValEl.textContent = "Movies/vindex (öffentlich)";
      safClearBtn.hidden = true;
    }
  } catch (_) {
    /* Nicht-Android o. ä. — Standardanzeige lassen */
  }
}

// ---- Katalog-Index (offline-Filter) -----------------------------------------
const idxValEl = document.getElementById("idxval");
const idxUpdateBtn = document.getElementById("idxupdate");

async function refreshIndex() {
  try {
    const s = await invoke("index_status");
    if (s && s.ready) {
      const total = (s.aniworld || 0) + (s.serienstream || 0) + (s.filmo || 0);
      idxValEl.textContent = `geladen — ${total.toLocaleString("de-DE")} Titel`;
    } else {
      idxValEl.textContent = "nicht geladen (Browsen läuft live)";
    }
  } catch (_) {
    idxValEl.textContent = "unbekannt";
  }
}

idxUpdateBtn.addEventListener("click", async () => {
  const prev = idxUpdateBtn.textContent;
  idxUpdateBtn.disabled = true;
  idxUpdateBtn.textContent = "Lädt … (~88 MB)";
  try {
    const updated = await invoke("index_update");
    idxUpdateBtn.textContent = updated ? "Aktualisiert ✓" : "Schon aktuell ✓";
    await refreshIndex();
    // Portal offen? Neu laden — jetzt index-basiert (saubere Titel, echte Filter).
    if (!filtersEl.hidden && detailEl.hidden) loadCatalog(portal);
  } catch (e) {
    idxValEl.textContent = "Fehler: " + e;
  } finally {
    setTimeout(() => {
      idxUpdateBtn.disabled = false;
      idxUpdateBtn.textContent = prev;
    }, 2500);
  }
});

// Startup-Seed/Refresh des Kerns übernommen → aktuelle Portal-Ansicht neu laden.
window.__TAURI__.event.listen("index:updated", () => {
  refreshIndex();
  if (!filtersEl.hidden && detailEl.hidden && settingsEl.hidden) loadCatalog(portal);
});

// „Nur über WLAN laden": überspringt Downloads auf getakteter Verbindung.
function wifiOnly() {
  try {
    return localStorage.getItem("vindex:wifionly") === "1";
  } catch {
    return false;
  }
}
const wifiBtn = document.getElementById("wifionly");
function refreshWifiOnly() {
  wifiBtn.textContent = "Nur über WLAN laden: " + (wifiOnly() ? "an" : "aus");
}
wifiBtn.addEventListener("click", () => {
  try {
    localStorage.setItem("vindex:wifionly", wifiOnly() ? "0" : "1");
  } catch {
    /* egal */
  }
  refreshWifiOnly();
});

// „Nicht bei niedrigem Akku laden": pausiert Downloads bei <20% ohne Netzteil.
function batterySave() {
  try {
    return localStorage.getItem("vindex:batterysave") === "1";
  } catch {
    return false;
  }
}
const batBtn = document.getElementById("batterysave");
function refreshBatterySave() {
  batBtn.textContent = "Nicht bei <20% Akku: " + (batterySave() ? "an" : "aus");
}
batBtn.addEventListener("click", () => {
  try {
    localStorage.setItem("vindex:batterysave", batterySave() ? "0" : "1");
  } catch {
    /* egal */
  }
  refreshBatterySave();
});

// „Gleichzeitige Downloads": 1→2→3→1. Steuert maxParallel(); freie Slots füllt pumpQueue sofort.
const parBtn = document.getElementById("dlpar");
function refreshPar() {
  parBtn.textContent = "Gleichzeitige Downloads: " + maxParallel();
}
parBtn.addEventListener("click", () => {
  try {
    const next = (maxParallel() % 3) + 1;
    localStorage.setItem("vindex:dlpar", String(next));
  } catch {
    /* egal */
  }
  refreshPar();
  pumpQueue(); // mehr Slots → wartende Downloads sofort nachziehen
});

// „Download-Tempo": unbegrenzt → 1 → 2 → 5 → 10 MB/s → unbegrenzt (Gesamt, alle Downloads
// zusammen). Werte als kB/s in vindex:dlrate; wirkt beim nächsten Download (und live über den
// geteilten Begrenzer). 0 = unbegrenzt.
const DLRATE_STEPS = [0, 1024, 2048, 5120, 10240];
const dlrateBtn = document.getElementById("dlrate");
function refreshDlRate() {
  const kbps = dlRate();
  dlrateBtn.textContent = "Download-Tempo: " + (kbps > 0 ? kbps / 1024 + " MB/s" : "unbegrenzt");
}
dlrateBtn.addEventListener("click", () => {
  try {
    const cur = dlRate();
    const idx = DLRATE_STEPS.indexOf(cur);
    const next = DLRATE_STEPS[(idx + 1) % DLRATE_STEPS.length];
    localStorage.setItem("vindex:dlrate", String(next));
  } catch {
    /* egal */
  }
  refreshDlRate();
});

// „Inkognito": nichts mitschreiben (Weiterschauen/Verlauf, letzte Suchen, Resume-Position).
const incogBtn = document.getElementById("incognito");
function refreshIncognito() {
  incogBtn.textContent = "Inkognito: " + (incognito() ? "an" : "aus");
  incogBtn.classList.toggle("active", incognito());
}
incogBtn.addEventListener("click", () => {
  try {
    localStorage.setItem("vindex:incognito", incognito() ? "0" : "1");
  } catch {
    /* egal */
  }
  refreshIncognito();
});

// „Hintergrund-Audio": Toggle ↔ localStorage (greift beim nächsten Abspielen).
const bgaudioBtn = document.getElementById("bgaudio");
function refreshBgAudio() {
  bgaudioBtn.textContent = "Hintergrund-Audio: " + (bgAudio() ? "an" : "aus");
}
bgaudioBtn.addEventListener("click", () => {
  try {
    localStorage.setItem("vindex:bgaudio", bgAudio() ? "0" : "1");
  } catch {
    /* egal */
  }
  refreshBgAudio();
});

// Streaming-Qualität: Selector ↔ localStorage (greift beim nächsten Abspielen).
const qualityEl = document.getElementById("quality");
function refreshQuality() {
  try {
    qualityEl.value = String(qualityCap());
  } catch {
    /* egal */
  }
}
qualityEl.addEventListener("change", () => {
  try {
    localStorage.setItem("vindex:quality", qualityEl.value);
  } catch {
    /* egal */
  }
});

// ---- App-Sperre (PIN) --------------------------------------------------------
// Rein lokal: gespeichert wird nur ein SHA-256-Hash der PIN (mit festem Salt), nie die PIN
// selbst. Das Overlay (#lock, z-index über allem) wird beim Start und beim Zurückkehren in
// die App gezeigt, solange eine PIN gesetzt ist. Dasselbe Overlay dient — über Modi — auch
// zum Setzen/Bestätigen/Entfernen (prompt() ist im WebView unzuverlässig).
const LOCK_KEY = "vindex:pinhash";
const lockEl = document.getElementById("lock");
const lockPin = document.getElementById("lockpin");
const lockGo = document.getElementById("lockgo");
const lockMsg = document.getElementById("lockmsg");
let locked = false;
let lockMode = "unlock"; // unlock | set1 | set2 | remove
let pinTmp = "";

async function sha256Hex(s) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("vindex-pin:" + s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function pinSet() {
  try {
    return !!localStorage.getItem(LOCK_KEY);
  } catch {
    return false;
  }
}
function openLock(mode) {
  lockMode = mode;
  lockEl.classList.remove("err");
  lockPin.value = "";
  lockMsg.textContent =
    mode === "set1"
      ? "Neue PIN (4–12 Ziffern)"
      : mode === "set2"
        ? "PIN wiederholen"
        : mode === "remove"
          ? "PIN zum Entfernen eingeben"
          : "PIN eingeben";
  lockGo.textContent = mode === "set1" || mode === "set2" ? "Weiter" : "Entsperren";
  if (mode === "unlock" || mode === "remove") locked = true;
  lockEl.hidden = false;
  setTimeout(() => lockPin.focus(), 60);
}
function lockErr(msg) {
  lockEl.classList.add("err");
  if (msg) lockMsg.textContent = msg;
  lockPin.value = "";
  setTimeout(() => lockEl.classList.remove("err"), 600);
}
async function lockSubmit() {
  const v = lockPin.value.trim();
  let stored = "";
  try {
    stored = localStorage.getItem(LOCK_KEY) || "";
  } catch {
    /* egal */
  }
  if (lockMode === "unlock") {
    if (v && (await sha256Hex(v)) === stored) {
      locked = false;
      lockEl.hidden = true;
    } else {
      lockErr();
    }
    return;
  }
  if (lockMode === "remove") {
    if (v && (await sha256Hex(v)) === stored) {
      try {
        localStorage.removeItem(LOCK_KEY);
      } catch {
        /* egal */
      }
      locked = false;
      lockEl.hidden = true;
      refreshLockState();
    } else {
      lockErr();
    }
    return;
  }
  if (lockMode === "set1") {
    if (!/^\d{4,12}$/.test(v)) {
      lockErr("4–12 Ziffern");
      return;
    }
    pinTmp = v;
    openLock("set2");
    return;
  }
  if (lockMode === "set2") {
    if (v !== pinTmp) {
      pinTmp = "";
      openLock("set1");
      lockErr("PINs verschieden");
      return;
    }
    try {
      localStorage.setItem(LOCK_KEY, await sha256Hex(v));
    } catch {
      /* egal */
    }
    pinTmp = "";
    lockEl.hidden = true;
    refreshLockState();
  }
}
lockGo.addEventListener("click", lockSubmit);
lockPin.addEventListener("keydown", (e) => {
  if (e.key === "Enter") lockSubmit();
});

// Settings-Bedienung der App-Sperre.
const lockStateEl = document.getElementById("lockstate");
const lockSetBtn = document.getElementById("locksetbtn");
const lockOffBtn = document.getElementById("lockoffbtn");
function refreshLockState() {
  lockStateEl.textContent = pinSet() ? "aktiv" : "aus";
  lockSetBtn.textContent = pinSet() ? "PIN ändern" : "PIN setzen";
  lockOffBtn.hidden = !pinSet();
}
lockSetBtn.addEventListener("click", () => openLock("set1"));
lockOffBtn.addEventListener("click", () => openLock("remove"));

// Erneut sperren, wenn die App aus dem Hintergrund zurückkommt. Der Tauri-Android-WebView
// feuert KEINE visibilitychange-/focus-Events, darum ruft MainActivity.onResume (nach einem
// echten onStop) diese Funktion über evaluateJavascript auf.
window.__vindexRelock = () => {
  if (pinSet()) openLock("unlock");
};

// Netzwerk-/Datenschutz-Status (aus dem Kern, nicht hardkodiert).
async function refreshNet() {
  refreshWifiOnly();
  refreshBatterySave();
  refreshPar();
  refreshDlRate();
  refreshIncognito();
  refreshLockState();
  refreshQuality();
  refreshBgAudio();
  const dns = document.getElementById("netdns");
  const imp = document.getElementById("netimp");
  const st3 = document.getElementById("netstage3");
  try {
    const s = await invoke("net_status");
    dns.textContent = (s.dns || "1.1.1.1") + " (erzwungen)";
    imp.textContent = s.impersonate ? "Impersonate an" : "aus";
    st3.textContent = s.stage3 ? "bereit" : "nicht geladen";
  } catch (_) {
    dns.textContent = "1.1.1.1 (erzwungen)";
    imp.textContent = "—";
    st3.textContent = "—";
  }
}

// ---- Darstellung (Akzentfarbe + AMOLED) --------------------------------------
// Rein lokal; setzt CSS-Variablen auf <html> (schlägt die :root-Defaults).
const THEME_KEY = "vindex:theme";
const ACCENTS = ["#7c5cff", "#ff4d9d", "#32d583", "#4cc2ff", "#ffa94d"];
function readTheme() {
  try {
    return JSON.parse(localStorage.getItem(THEME_KEY) || "{}");
  } catch {
    return {};
  }
}
// Modus aus dem gespeicherten Theme (migriert alte {amoled:true}-Einträge).
function curMode(t) {
  return t.mode || (t.amoled ? "amoled" : "dark");
}
function applyTheme() {
  const t = readTheme();
  const r = document.documentElement.style;
  for (const v of ["--bg", "--surface", "--surface2", "--line", "--text", "--muted"]) r.removeProperty(v);
  r.removeProperty("color-scheme");
  if (t.accent) r.setProperty("--accent", t.accent);
  else r.removeProperty("--accent");
  // Spaltendichte: kompakt = schmalere Mindestbreite → mehr Spalten.
  r.setProperty("--mincol", t.density === "compact" ? "100px" : "120px");
  const mode = curMode(t);
  if (mode === "amoled") {
    r.setProperty("--bg", "#000000");
    r.setProperty("--surface", "#0b0b0e");
    r.setProperty("--surface2", "#15151b");
  } else if (mode === "light") {
    r.setProperty("--bg", "#f6f5fb");
    r.setProperty("--surface", "#ffffff");
    r.setProperty("--surface2", "#eeecf7");
    r.setProperty("--line", "rgba(20,16,40,.12)");
    r.setProperty("--text", "#1b1830");
    r.setProperty("--muted", "#6b6488");
    r.setProperty("color-scheme", "light");
  }
}
function setTheme(patch) {
  const t = { ...readTheme(), ...patch };
  try {
    localStorage.setItem(THEME_KEY, JSON.stringify(t));
  } catch {
    /* flüchtig */
  }
  applyTheme();
}
const accentsEl = document.getElementById("accents");
const modesEl = document.getElementById("modes");
const densitiesEl = document.getElementById("densities");
function refreshTheme() {
  const t = readTheme();
  const cur = t.accent || "#7c5cff";
  [...accentsEl.children].forEach((b) => b.classList.toggle("on", b.dataset.accent === cur));
  const mode = curMode(t);
  [...modesEl.children].forEach((b) => b.classList.toggle("on", b.dataset.mode === mode));
  const density = t.density || "comfortable";
  [...densitiesEl.children].forEach((b) => b.classList.toggle("on", b.dataset.density === density));
}
for (const c of ACCENTS) {
  const b = document.createElement("button");
  b.className = "swatch";
  b.dataset.accent = c;
  b.style.background = c;
  b.setAttribute("aria-label", "Akzentfarbe " + c);
  b.addEventListener("click", () => {
    setTheme({ accent: c });
    refreshTheme();
  });
  accentsEl.append(b);
}
for (const b of modesEl.children) {
  b.addEventListener("click", () => {
    setTheme({ mode: b.dataset.mode });
    refreshTheme();
  });
}
for (const b of densitiesEl.children) {
  b.addEventListener("click", () => {
    setTheme({ density: b.dataset.density });
    refreshTheme();
    // Spaltenzahl geändert → virtualisiertes Grid neu vermessen.
    if (gridEl.classList.contains("virt")) {
      vPrevStart = -1;
      vPrevEnd = -1;
      measureV();
      setGridHeight();
      renderWindow();
    }
  });
}
applyTheme();

// Diagnose: redigierter Status zum Melden (keine URLs/Namen/Secrets).
async function refreshDiag() {
  const el = document.getElementById("diag");
  const lines = ["vindex Android"];
  try {
    const s = await invoke("index_status");
    lines.push(`Index: ${s.ready ? "ja" : "nein"} (ani ${s.aniworld}, serien ${s.serienstream}, filmo ${s.filmo})`);
  } catch (_) {
    lines.push("Index: ?");
  }
  try {
    const n = await invoke("net_status");
    lines.push(`Netz: DNS ${n.dns}, Impersonate ${n.impersonate ? "an" : "aus"}, Stufe3 ${n.stage3 ? "bereit" : "-"}`);
  } catch (_) {
    /* egal */
  }
  try {
    const saf = await invoke("saf_status");
    lines.push(`Download-Ziel: ${saf ? "eigener Ordner (privat)" : "Movies/vindex (öffentlich)"}`);
  } catch (_) {
    /* egal */
  }
  lines.push("UA: " + navigator.userAgent);
  el.textContent = lines.join("\n");
}
document.getElementById("diagcopy").addEventListener("click", async () => {
  const btn = document.getElementById("diagcopy");
  const text = document.getElementById("diag").textContent;
  try {
    await navigator.clipboard.writeText(text);
    btn.textContent = "Kopiert ✓";
  } catch (_) {
    // Fallback: Text markieren, damit der Nutzer manuell kopieren kann.
    try {
      const r = document.createRange();
      r.selectNodeContents(document.getElementById("diag"));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      btn.textContent = "markiert";
    } catch (_e) {
      /* egal */
    }
  }
  setTimeout(() => {
    btn.textContent = "Kopieren";
  }, 2500);
});

// Sicherung: nur die lokalen UI-Zustände (keine Episoden-Positionen — die sind
// gerätelokal). Import akzeptiert ausschließlich diese Schlüssel, Werte bleiben Strings.
const BK_KEYS = ["vindex:cw", "vindex:wl", "vindex:theme", "vindex:lastportal"];
document.getElementById("bkexport").addEventListener("click", () => {
  const o = {};
  for (const k of BK_KEYS) {
    const v = localStorage.getItem(k);
    if (v != null) o[k] = v;
  }
  document.getElementById("backupbox").value = JSON.stringify(o);
});
document.getElementById("bkimport").addEventListener("click", () => {
  const btn = document.getElementById("bkimport");
  const box = document.getElementById("backupbox");
  try {
    const o = JSON.parse(box.value.trim());
    if (!o || typeof o !== "object") throw new Error("kein Objekt");
    let n = 0;
    for (const k of BK_KEYS) {
      if (typeof o[k] === "string") {
        localStorage.setItem(k, o[k]);
        n++;
      }
    }
    applyTheme();
    refreshTheme();
    btn.textContent = `Importiert (${n}) ✓`;
  } catch (_) {
    btn.textContent = "Ungültiges JSON";
  }
  setTimeout(() => {
    btn.textContent = "Importieren";
  }, 2500);
});

// Abos: manuell nach neuen Folgen suchen (On-Demand, index-basiert, mit Notification).
document.getElementById("subcheck").addEventListener("click", async () => {
  const btn = document.getElementById("subcheck");
  const prev = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Suche …";
  try {
    await syncSubscriptions();
    const neu = await invoke("run_sub_check");
    btn.textContent = neu && neu.length ? `${neu.length} mit neuen Folgen ✓` : "Keine neuen Folgen";
  } catch (_) {
    btn.textContent = "Fehler";
  }
  setTimeout(() => {
    btn.disabled = false;
    btn.textContent = prev;
  }, 3000);
});

document.getElementById("gear").addEventListener("click", () => {
  settingsEl.hidden = false;
  refreshSaf();
  refreshIndex();
  refreshNet();
  refreshTheme();
  refreshDiag();
});
document.getElementById("sback").addEventListener("click", () => {
  settingsEl.hidden = true;
});
document.getElementById("safpick").addEventListener("click", async () => {
  try {
    await invoke("saf_pick");
  } catch (e) {
    safValEl.textContent = "Fehler: " + e;
  }
  // Der Picker ist eine eigene Activity; nach Rückkehr neu abfragen.
});
safClearBtn.addEventListener("click", async () => {
  try {
    await invoke("saf_clear");
  } catch (_) {}
  refreshSaf();
});
// Automatisch die nächste Folge starten, wenn die laufende durchgelaufen ist (der
// Player setzt bei Episodenende einen Marker und schließt sich). Nur wenn die Detail-
// ansicht offen ist und es eine nächste Folge in der Liste gibt.
async function maybeAutoNext() {
  if (detailEl.hidden || playing || locked) return;
  let ended = "";
  try {
    ended = (await invoke("playback_ended")) || "";
  } catch (_) {
    return;
  }
  if (!ended || ended !== curPlayKey) return;
  curPlayKey = null;
  const i = curRows.findIndex((r) => r.e.url === ended);
  const next = i >= 0 ? curRows[i + 1] : null;
  if (next) playEpisode(next.e, next.badge);
}

// Beim Zurückkehren in den Vordergrund (aus Player oder Ordnerpicker): ggf. nächste
// Folge starten bzw. SAF-Status aktualisieren.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (!settingsEl.hidden) refreshSaf();
  // Aus dem Player zurück und Home aktiv? Liste auffrischen (Position/fertig geändert).
  if (homeBtn && homeBtn.classList.contains("on") && detailEl.hidden && settingsEl.hidden) {
    loadHome(homeBtn);
  }
  maybeAutoNext();
  checkPendingPlay(); // „Abspielen" aus der Fertig-Notification angetippt?
});

// ---- Pull-to-Refresh ---------------------------------------------------------
// Nur am Anfang eines Portal-Grids (nicht Home/Bibliothek/Suche/Detail/Settings).
// Zieht man am oberen Rand nach unten, lädt die aktuelle Ansicht neu (applyFilters).
const ptrEl = document.getElementById("ptr");
const PTR_THRESHOLD = 80;
let ptrStartY = 0,
  ptrActive = false,
  ptrDist = 0,
  ptrBusy = false;
window.ptrRefreshes = 0;
function ptrEligible() {
  return !ptrBusy && !filtersEl.hidden && detailEl.hidden && settingsEl.hidden && window.scrollY <= 0;
}
function ptrReset() {
  ptrDist = 0;
  ptrEl.hidden = true;
  ptrEl.style.transform = "translateY(-40px)";
  ptrEl.style.opacity = "";
}
window.addEventListener(
  "touchstart",
  (e) => {
    if (!ptrEligible() || e.touches.length !== 1) {
      ptrActive = false;
      return;
    }
    ptrStartY = e.touches[0].clientY;
    ptrActive = true;
    ptrDist = 0;
  },
  { passive: true },
);
window.addEventListener(
  "touchmove",
  (e) => {
    if (!ptrActive) return;
    const dy = e.touches[0].clientY - ptrStartY;
    if (dy <= 0 || window.scrollY > 0) {
      // Nach oben / nicht mehr am Anfang → normaler Scroll, abbrechen.
      if (ptrDist > 0) ptrReset();
      ptrActive = false;
      return;
    }
    ptrDist = Math.min(dy * 0.5, 120); // gedämpft
    ptrEl.hidden = false;
    ptrEl.style.transform = `translateY(${Math.min(ptrDist - 40, 8)}px)`;
    ptrEl.style.opacity = String(Math.min(ptrDist / PTR_THRESHOLD, 1));
    ptrEl.textContent = ptrDist >= PTR_THRESHOLD ? "Loslassen zum Aktualisieren" : "Ziehen zum Aktualisieren";
    e.preventDefault(); // native Overscroll unterdrücken, solange wir ziehen
  },
  { passive: false },
);
window.addEventListener("touchend", async () => {
  if (!ptrActive) return;
  ptrActive = false;
  const trigger = ptrDist >= PTR_THRESHOLD;
  if (!trigger) {
    ptrReset();
    return;
  }
  ptrBusy = true;
  ptrEl.hidden = false;
  ptrEl.style.transform = "translateY(8px)";
  ptrEl.style.opacity = "1";
  ptrEl.textContent = "Aktualisiere …";
  try {
    await applyFilters();
    window.ptrRefreshes++;
  } catch (_) {
    /* egal */
  }
  ptrReset();
  ptrBusy = false;
});

loadCatalog("aniworld");
// App-Sperre: ist eine PIN gesetzt, sofort das Lock-Overlay zeigen (deckt die ladende UI ab).
if (pinSet()) openLock("unlock");
// Kaltstart über die „Abspielen"-Notification? Dann direkt offline abspielen.
checkPendingPlay();
