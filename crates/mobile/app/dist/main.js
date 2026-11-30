// vindex Android — Browse-UI (Phase 2 Starter). Bottom-Nav lädt den Portal-Katalog
// über den `catalog`-Command, die Suche über `search`. Noch ohne Poster/Virtualisierung
// (kommt später); begrenzt die Darstellung, damit tausende Treffer flüssig bleiben.
const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
const PORTALS = { aniworld: "aniworld.to", serienstream: "serienstream.to", filmo: "filmo.to" };
const MAX_RENDER = 400;

const statusEl = document.getElementById("status");
const gridEl = document.getElementById("grid");
const qEl = document.getElementById("q");
const navBtns = [...document.querySelectorAll("nav button")];

let portal = "aniworld";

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

function render(hits, label) {
  gridEl.replaceChildren();
  if (!hits.length) {
    setStatus("Keine Treffer.");
    return;
  }
  const frag = document.createDocumentFragment();
  for (const h of hits.slice(0, MAX_RENDER)) {
    const card = document.createElement("div");
    card.className = "card";
    card.dataset.url = h.url;
    const t = document.createElement("div");
    t.className = "t";
    t.textContent = h.title;
    const s = document.createElement("div");
    s.className = "s";
    s.textContent = label;
    card.append(t, s);
    card.addEventListener("click", () => openDetail(h.url, h.title));
    coverObserver.observe(card);
    frag.append(card);
  }
  gridEl.append(frag);
  setStatus("");
  if (hits.length > MAX_RENDER) {
    const note = document.createElement("div");
    note.className = "s";
    note.style.cssText = "grid-column:1/-1;color:var(--muted);padding:12px 4px;text-align:center";
    note.textContent = `${MAX_RENDER} von ${hits.length} gezeigt — nutze die Suche.`;
    gridEl.append(note);
  }
}

async function loadCatalog(p) {
  portal = p;
  qEl.value = "";
  navBtns.forEach((b) => b.classList.toggle("on", b.dataset.portal === p));
  setStatus(`Lade ${PORTALS[p]} …`);
  try {
    render(await invoke("catalog", { portal: p }), PORTALS[p]);
  } catch (e) {
    setStatus("Fehler: " + e);
  }
}

async function doSearch(kw) {
  if (!kw.trim()) return loadCatalog(portal);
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
const ddescEl = document.getElementById("ddesc");
const dseasonsEl = document.getElementById("dseasons");
const depsEl = document.getElementById("deps");
let curUrl = null;

function pad(n) {
  return n < 10 ? "0" + n : "" + n;
}

// Aktuelle Folgenliste (für automatisches Weiterspielen): Zeilen als {e, badge}.
let curRows = [];
let curPlayKey = null;

async function loadEpisodes(season, btn) {
  [...dseasonsEl.children].forEach((b) => b.classList.toggle("on", b === btn));
  depsEl.replaceChildren();
  depsEl.textContent = "Lade Folgen …";
  curRows = [];
  try {
    const eps = await invoke("episodes", { url: curUrl, season });
    depsEl.replaceChildren();
    if (!eps.length) {
      depsEl.textContent = "Keine Folgen.";
      return;
    }
    // Steuerleiste: ganze Staffel / alle Filme laden.
    const bar = document.createElement("div");
    bar.className = "epbar";
    const allBtn = document.createElement("button");
    allBtn.className = "seasondl";
    allBtn.textContent = season === 0 ? "⬇ Alle Filme" : "⬇ Ganze Staffel";
    allBtn.addEventListener("click", downloadSeason);
    bar.append(allBtn);
    depsEl.append(bar);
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
      row.addEventListener("click", () => playEpisode(e, n));
      depsEl.append(row);
      curRows.push({ e, badge: n, dl });
    }
  } catch (err) {
    depsEl.textContent = "Fehler: " + err;
  }
}

// Ein globaler Listener aktualisiert den Button des gerade laufenden Downloads.
let dlButton = null;
window.__TAURI__.event.listen("download:progress", (e) => {
  if (!dlButton) return;
  const p = e.payload;
  if (p.phase === "segment" && p.total > 0) {
    dlButton.textContent = Math.floor((p.done / p.total) * 100) + "%";
  } else if (p.phase === "resolving") {
    dlButton.textContent = "…";
  } else if (p.phase === "muxing") {
    dlButton.textContent = "⏳";
  }
});

// Downloads laufen sequenziell über eine Queue — ein Foreground-Service-Lauf nach dem
// anderen, damit Einzel-Download und "ganze Staffel" denselben Pfad nutzen und sich die
// Fortschrittsanzeige (ein globaler Event-Listener) nicht überlagert.
const dlQueue = [];
let dlActive = false;

function enqueueDownload(e, btn) {
  // Bereits erledigt oder in der Queue? Nicht doppelt.
  if (btn.textContent === "✓" || dlQueue.some((t) => t.e.url === e.url)) return;
  dlQueue.push({ e, btn });
  btn.classList.add("on");
  btn.textContent = "⋯"; // wartet in der Queue
  runQueue();
}

async function runQueue() {
  if (dlActive) return;
  dlActive = true;
  while (dlQueue.length) {
    const { e, btn } = dlQueue.shift();
    dlButton = btn;
    btn.classList.add("on");
    btn.textContent = "…";
    try {
      await invoke("download", {
        url: e.url,
        title: dtitleEl.textContent || "video",
        season: e.season,
        episode: e.episode,
        isFilm: e.season === 0,
        lang: null,
      });
      btn.textContent = "✓";
    } catch (err) {
      btn.textContent = "✕";
      ddescEl.textContent = "Download fehlgeschlagen: " + err;
    } finally {
      btn.classList.remove("on");
      dlButton = null;
      setTimeout(() => {
        if (btn.textContent === "✕") btn.textContent = "⬇";
      }, 4000);
    }
  }
  dlActive = false;
}

// Alle Folgen der aktuellen Staffel in die Queue legen (laufen nacheinander).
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
  try {
    // Stream auflösen und AniSkip parallel (AniSkip darf nicht blockieren/scheitern).
    const [r, skips] = await Promise.all([
      invoke("resolve", { url: e.url }),
      invoke("aniskip", { url: e.url, season: e.season, episode: e.episode }).catch(() => []),
    ]);
    await invoke("play", {
      url: r.url,
      referer: r.referer,
      skips: skips && skips.length ? JSON.stringify(skips) : null,
      episodeKey: e.url,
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

async function openDetail(url, title) {
  curUrl = url;
  dtitleEl.textContent = title;
  ddescEl.textContent = "";
  dseasonsEl.replaceChildren();
  depsEl.replaceChildren();
  detailEl.hidden = false;
  // Beschreibung (parallel, nicht blockierend).
  invoke("title_meta", { url }).then((d) => (ddescEl.textContent = d || "")).catch(() => {});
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

// Bibliothek: heruntergeladene Dateien (Movies/vindex) listen und offline abspielen.
async function loadLibrary(btn) {
  navBtns.forEach((b) => b.classList.toggle("on", b === btn));
  qEl.value = "";
  setStatus("Lade Bibliothek …");
  try {
    const items = JSON.parse((await invoke("downloads")) || "[]");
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
      card.append(t, s);
      card.addEventListener("click", () => playLocal(it.uri, card));
      frag.append(card);
    }
    gridEl.append(frag);
    setStatus("");
  } catch (e) {
    setStatus("Fehler: " + e);
  }
}
async function playLocal(uri, card) {
  card.style.opacity = "0.5";
  try {
    await invoke("play", { url: uri, referer: null, skips: null, episodeKey: uri });
  } catch (e) {
    setStatus("Konnte nicht abspielen: " + e);
    setTimeout(() => setStatus(""), 2500);
  } finally {
    card.style.opacity = "";
  }
}

navBtns.forEach((b) =>
  b.addEventListener("click", () => (b.dataset.lib ? loadLibrary(b) : loadCatalog(b.dataset.portal))),
);
qEl.addEventListener("change", () => doSearch(qEl.value));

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

document.getElementById("gear").addEventListener("click", () => {
  settingsEl.hidden = false;
  refreshSaf();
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
  if (detailEl.hidden || playing) return;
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
  maybeAutoNext();
});

loadCatalog("aniworld");
