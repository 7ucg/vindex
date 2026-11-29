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
    const t = document.createElement("div");
    t.className = "t";
    t.textContent = h.title;
    const s = document.createElement("div");
    s.className = "s";
    s.textContent = label;
    card.append(t, s);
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

navBtns.forEach((b) => b.addEventListener("click", () => loadCatalog(b.dataset.portal)));
qEl.addEventListener("change", () => doSearch(qEl.value));

loadCatalog("aniworld");
