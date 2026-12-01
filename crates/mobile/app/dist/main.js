// vindex Android — Browse-UI (Phase 2 Starter). Bottom-Nav lädt den Portal-Katalog
// über den `catalog`-Command, die Suche über `search`. Noch ohne Poster/Virtualisierung
// (kommt später); begrenzt die Darstellung, damit tausende Treffer flüssig bleiben.
const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
const PORTALS = { aniworld: "aniworld.to", serienstream: "serienstream.to", filmo: "filmo.to" };

// ---- i18n (DE/EN) -----------------------------------------------------------
// Rein lokal, ohne Build-Schritt: ein Wörterbuch + t(key, params). Statische Texte
// in index.html tragen data-i18n / data-i18n-ph (placeholder) / data-i18n-al (aria-label);
// dynamische Texte in diesem Skript laufen über t(). Deutsch ist Standard und Fallback.
const LANG_KEY = "vindex:lang";
function curLangCode() {
  try {
    return localStorage.getItem(LANG_KEY) === "en" ? "en" : "de";
  } catch {
    return "de";
  }
}
const I18N = {
  de: {
    // Navigation
    "nav.home": "Weiter",
    "nav.offline": "Offline",
    // Suche / Kopf
    "search.ph": "Suchen …",
    "settings.open": "Einstellungen",
    "ptr.pull": "Ziehen zum Aktualisieren",
    "ptr.release": "Loslassen zum Aktualisieren",
    "ptr.loading": "Aktualisiere …",
    "status.loading": "Lade …",
    // Filter
    "sort.az": "A–Z",
    "sort.za": "Z–A",
    "sort.rating": "Bewertung",
    "sort.popular": "Beliebt",
    "sort.newest": "Neueste",
    "sort.yeardown": "Jahr ↓",
    "sort.yearup": "Jahr ↑",
    "filter.alllang": "Alle Sprachen",
    "filter.anystatus": "Jeder Status",
    "status.running": "Laufend",
    "status.done": "Abgeschlossen",
    "filter.alltitles": "Alle Titel",
    "filter.inlibrary": "In Bibliothek",
    "aria.sort": "Sortierung",
    "aria.genre": "Genre",
    "aria.year": "Jahr",
    "aria.lang": "Sprache",
    "aria.status": "Status",
    "aria.library": "Bibliothek",
    // Detail-Overlay
    "aria.back": "Zurück",
    "aria.collection": "Sammlung",
    "aria.watchlist": "Merken",
    "coll.new.ph": "Neue Sammlung …",
    "coll.create": "Anlegen",
    // Einstellungen
    "set.title": "Einstellungen",
    "set.dltarget": "Download-Ziel",
    "set.dltarget.p":
      "Standard: öffentlich in Movies/vindex (sichtbar in Galerie/Dateimanager). Wähle einen eigenen Ordner, damit Downloads privat dort landen.",
    "set.current": "Aktuell:",
    "saf.public": "Movies/vindex (öffentlich)",
    "saf.pick": "Ordner wählen",
    "saf.reset": "Auf öffentlich zurücksetzen",
    "set.index": "Katalog-Index",
    "set.index.p":
      "Schneller, offline-fähiger Katalog mit Filtern (Genre, Jahr, Sprache, Status, Bewertung) — ein täglich aktualisierter Schnappschuss der Portale (~88 MB). Ohne Index läuft das Browsen live und ohne diese Filter.",
    "idx.checking": "wird geprüft …",
    "idx.update": "Index laden / aktualisieren",
    "set.net": "Netzwerk & Datenschutz",
    "set.net.p":
      "Alle Portal-Abrufe laufen fest über DNS 1.1.1.1 (umgeht ISP-Sperren, kein System-DNS-Leak). Keine Accounts, keine Telemetrie — alles bleibt auf dem Gerät.",
    "net.dns": "DNS:",
    "net.antibot": "Anti-Bot:",
    "net.stage3": "Stufe 3 (WebView):",
    "set.quality": "Streaming-Qualität (kappt bei adaptivem HLS die Auflösung):",
    "q.auto": "Auto (beste)",
    "q.1080": "1080p",
    "q.720": "720p",
    "q.480": "480p (Datensparen)",
    "set.display": "Darstellung",
    "set.display.p": "Farbschema und Akzentfarbe. AMOLED spart Strom auf OLED (reines Schwarz).",
    "mode.dark": "Dunkel",
    "mode.amoled": "AMOLED",
    "mode.light": "Hell",
    "density.comfortable": "Komfortabel",
    "density.compact": "Kompakt",
    "set.lang": "Sprache",
    "set.lang.p": "Sprache der Oberfläche.",
    "lang.de": "Deutsch",
    "lang.en": "English",
    "set.subs": "Abos",
    "set.subs.p":
      "Deine Merkliste gilt als Abo. Hier manuell nach neuen Folgen suchen — bei Treffern kommt eine Benachrichtigung.",
    "subs.check": "Nach neuen Folgen suchen",
    "set.diag": "Diagnose",
    "set.diag.p": "Technischer Status zum Melden von Problemen — ohne persönliche Daten.",
    "diag.copy": "Kopieren",
    "diag.copied": "Kopiert ✓",
    "diag.marked": "markiert",
    "set.lock": "App-Sperre",
    "set.lock.p":
      "Optionale PIN-Sperre beim Öffnen (und nach dem Zurückkehren in die App). Rein lokal, nur ein Hash wird gespeichert — kein Passwort-Ersatz, aber ein Blick-Schutz.",
    "lock.statuslabel": "Status:",
    "lock.set": "PIN setzen",
    "lock.change": "PIN ändern",
    "lock.remove": "PIN entfernen",
    "set.backup": "Sicherung",
    "set.backup.p":
      "Merkliste, Weiterschauen-Liste und Darstellung sichern oder übertragen (JSON, lokal).",
    "backup.ph": "JSON zum Importieren hier einfügen …",
    "backup.export": "Exportieren",
    "backup.import": "Importieren",
    "backup.fileexport": "In Datei exportieren",
    "backup.fileimport": "Aus Datei importieren",
    "backup.saved": "Gespeichert ✓",
    "set.update": "App-Update",
    "set.update.p": "Prüft die neueste Veröffentlichung auf eine neuere Version. Die Installation läuft per Sideload (Download im Browser).",
    "update.check": "Nach Update suchen",
    "update.checking": "Suche …",
    "update.current": "Aktuell (v{v})",
    "update.available": "v{latest} verfügbar (du: v{current})",
    "update.noapk": "v{latest} da, aber keine Android-Datei",
    "update.download": "Herunterladen",
    "update.releases": "Zu den Releases",
    "update.failed": "Prüfung fehlgeschlagen",
    // Toggles (Label-Teil; „: an/aus" hängt refresh dran)
    "tgl.wifionly": "Nur über WLAN laden",
    "tgl.batterysave": "Nicht bei <20% Akku",
    "tgl.parallel": "Gleichzeitige Downloads",
    "tgl.dlrate": "Download-Tempo",
    "tgl.schedule": "Download-Zeitfenster",
    "gate.schedule": "Zeitplan",
    "sched.window": "{start}–{end} Uhr",
    "tgl.incognito": "Inkognito",
    "tgl.bgaudio": "Hintergrund-Audio",
    "on": "an",
    "off": "aus",
    "val.unlimited": "unbegrenzt",
    // Status-/Lauftexte
    "msg.loadingportal": "Lade {portal} …",
    "msg.error": "Fehler: {e}",
    "msg.notreffer": "Keine Treffer.",
    "msg.searching": "Suche …",
    "msg.loadinglib": "Lade Bibliothek …",
    "msg.nodownloads": "Noch keine Downloads.",
    "msg.emptyhome": "Noch nichts hier. Spiel eine Folge an oder merke dir Titel mit ☆.",
    "msg.cantplay": "Konnte nicht abspielen: {e}",
    "msg.hosterfail": "Hoster laden fehlgeschlagen: {e}",
    "msg.nohoster": "Keine Hoster gefunden.",
    "msg.pickhoster": "Hoster wählen",
    "msg.loadingeps": "Lade Folgen …",
    "msg.noeps": "Keine Folgen.",
    "msg.loadingseasons": "Lade Staffeln …",
    "msg.noseasons": "Keine Staffeln.",
    "msg.dlfail": "Download fehlgeschlagen: {e}",
    "season.films": "Filme",
    "season.n": "Staffel {n}",
    "season.film": "Film",
    "ep.allfilms": "⬇ Alle Filme",
    "ep.wholeseason": "⬇ Ganze Staffel",
    "ep.loadselection": "⬇ Auswahl laden ({n})",
    "ep.select": "☑ Auswählen",
    "common.cancel": "Abbrechen",
    "lang.autochip": "Auto",
    // Home-Abschnitte
    "home.continue": "Weiterschauen",
    "home.watchlist": "Merkliste",
    "home.marked": "gemerkt",
    "home.seen": "gesehen",
    "home.offline": "Offline",
    "badge.new": "neu",
    "home.from": "ab {time}",
    // Bibliothek
    "lib.count.one": "{n} Download · {size}",
    "lib.count.other": "{n} Downloads · {size}",
    "gate.wifi": "WLAN",
    "gate.battery": "Akku",
    "rename.title": "Umbenennen",
    "aria.remove": "Entfernen",
    "aria.rename": "Umbenennen",
    "aria.delete": "Löschen",
    "aria.accent": "Akzentfarbe {c}",
    "aria.quality": "Streaming-Qualität",
    "aria.pin": "PIN",
    // Weitere Filter-/Karten-/Home-Texte
    "filter.allyears": "Alle Jahre",
    "filter.allgenres": "Alle Genres",
    "card.search": "Suche",
    "home.recent": "Zuletzt gesehen",
    "home.newat": "Neu bei {portal}",
    "saf.private": "{name} (privat)",
    "diag.dltarget": "Download-Ziel: {v}",
    "diag.dlcustom": "eigener Ordner (privat)",
    "diag.dlpublic": "Movies/vindex (öffentlich)",
    "common.error": "Fehler",
    // Netz-Status (dynamisch)
    "net.forced": "{dns} (erzwungen)",
    "net.impersonate.on": "Impersonate an",
    "net.ready": "bereit",
    "net.notloaded": "nicht geladen",
    "net.dash": "—",
    // Index-Status
    "idx.loaded": "geladen — {n} Titel",
    "idx.liveonly": "nicht geladen (Browsen läuft live)",
    "idx.unknown": "unbekannt",
    "idx.loadingsize": "Lädt … (~88 MB)",
    "idx.updated": "Aktualisiert ✓",
    "idx.uptodate": "Schon aktuell ✓",
    // Sicherung / Abos (dynamisch)
    "backup.imported": "Importiert ({n}) ✓",
    "backup.badjson": "Ungültiges JSON",
    "subs.found.other": "{n} mit neuen Folgen ✓",
    "subs.none": "Keine neuen Folgen",
    // Lock-Overlay (dynamisch)
    "lock.newpin": "Neue PIN (4–12 Ziffern)",
    "lock.repeatpin": "PIN wiederholen",
    "lock.enterremove": "PIN zum Entfernen eingeben",
    "lock.enter": "PIN eingeben",
    "lock.next": "Weiter",
    "lock.unlock": "Entsperren",
    "lock.digits": "4–12 Ziffern",
    "lock.mismatch": "PINs verschieden",
    "lock.active": "aktiv",
    // Diagnose-Zeilen
    "diag.head": "vindex Android",
    "diag.index": "Index: {ready} (ani {ani}, serien {serien}, filmo {filmo})",
    "diag.indexq": "Index: ?",
    "diag.net": "Netz: DNS {dns}, Impersonate {imp}, Stufe3 {st3}",
    "diag.yes": "ja",
    "diag.no": "nein",
  },
  en: {
    "nav.home": "Up next",
    "nav.offline": "Offline",
    "search.ph": "Search …",
    "settings.open": "Settings",
    "ptr.pull": "Pull to refresh",
    "ptr.release": "Release to refresh",
    "ptr.loading": "Refreshing …",
    "status.loading": "Loading …",
    "sort.az": "A–Z",
    "sort.za": "Z–A",
    "sort.rating": "Rating",
    "sort.popular": "Popular",
    "sort.newest": "Newest",
    "sort.yeardown": "Year ↓",
    "sort.yearup": "Year ↑",
    "filter.alllang": "All languages",
    "filter.anystatus": "Any status",
    "status.running": "Ongoing",
    "status.done": "Completed",
    "filter.alltitles": "All titles",
    "filter.inlibrary": "In library",
    "aria.sort": "Sorting",
    "aria.genre": "Genre",
    "aria.year": "Year",
    "aria.lang": "Language",
    "aria.status": "Status",
    "aria.library": "Library",
    "aria.back": "Back",
    "aria.collection": "Collection",
    "aria.watchlist": "Watchlist",
    "coll.new.ph": "New collection …",
    "coll.create": "Create",
    "set.title": "Settings",
    "set.dltarget": "Download target",
    "set.dltarget.p":
      "Default: public in Movies/vindex (visible in gallery/file manager). Pick your own folder to keep downloads there privately.",
    "set.current": "Current:",
    "saf.public": "Movies/vindex (public)",
    "saf.pick": "Choose folder",
    "saf.reset": "Reset to public",
    "set.index": "Catalog index",
    "set.index.p":
      "A fast, offline-capable catalog with filters (genre, year, language, status, rating) — a daily-refreshed snapshot of the portals (~88 MB). Without it, browsing runs live and without these filters.",
    "idx.checking": "checking …",
    "idx.update": "Download / update index",
    "set.net": "Network & privacy",
    "set.net.p":
      "All portal requests go through DNS 1.1.1.1 (bypasses ISP blocks, no system-DNS leak). No accounts, no telemetry — everything stays on the device.",
    "net.dns": "DNS:",
    "net.antibot": "Anti-bot:",
    "net.stage3": "Stage 3 (WebView):",
    "set.quality": "Streaming quality (caps the resolution on adaptive HLS):",
    "q.auto": "Auto (best)",
    "q.1080": "1080p",
    "q.720": "720p",
    "q.480": "480p (data saver)",
    "set.display": "Appearance",
    "set.display.p": "Color scheme and accent color. AMOLED saves power on OLED (pure black).",
    "mode.dark": "Dark",
    "mode.amoled": "AMOLED",
    "mode.light": "Light",
    "density.comfortable": "Comfortable",
    "density.compact": "Compact",
    "set.lang": "Language",
    "set.lang.p": "Interface language.",
    "lang.de": "Deutsch",
    "lang.en": "English",
    "set.subs": "Subscriptions",
    "set.subs.p":
      "Your watchlist counts as a subscription. Check manually for new episodes here — you get a notification on a hit.",
    "subs.check": "Check for new episodes",
    "set.diag": "Diagnostics",
    "set.diag.p": "Technical status for reporting problems — without personal data.",
    "diag.copy": "Copy",
    "diag.copied": "Copied ✓",
    "diag.marked": "selected",
    "set.lock": "App lock",
    "set.lock.p":
      "Optional PIN lock on opening (and after returning to the app). Local only, just a hash is stored — no password replacement, but a glance guard.",
    "lock.statuslabel": "Status:",
    "lock.set": "Set PIN",
    "lock.change": "Change PIN",
    "lock.remove": "Remove PIN",
    "set.backup": "Backup",
    "set.backup.p": "Back up or transfer watchlist, continue-watching list and appearance (JSON, local).",
    "backup.ph": "Paste JSON to import here …",
    "backup.export": "Export",
    "backup.import": "Import",
    "backup.fileexport": "Export to file",
    "backup.fileimport": "Import from file",
    "backup.saved": "Saved ✓",
    "set.update": "App update",
    "set.update.p": "Checks the latest release for a newer version. Installation is via sideload (download in the browser).",
    "update.check": "Check for update",
    "update.checking": "Checking …",
    "update.current": "Up to date (v{v})",
    "update.available": "v{latest} available (you: v{current})",
    "update.noapk": "v{latest} out, but no Android file",
    "update.download": "Download",
    "update.releases": "Open releases",
    "update.failed": "Check failed",
    "tgl.wifionly": "Download over Wi-Fi only",
    "tgl.batterysave": "Not below 20% battery",
    "tgl.parallel": "Concurrent downloads",
    "tgl.dlrate": "Download speed",
    "tgl.schedule": "Download window",
    "gate.schedule": "Scheduled",
    "sched.window": "{start}:00–{end}:00",
    "tgl.incognito": "Incognito",
    "tgl.bgaudio": "Background audio",
    "on": "on",
    "off": "off",
    "val.unlimited": "unlimited",
    "msg.loadingportal": "Loading {portal} …",
    "msg.error": "Error: {e}",
    "msg.notreffer": "No results.",
    "msg.searching": "Searching …",
    "msg.loadinglib": "Loading library …",
    "msg.nodownloads": "No downloads yet.",
    "msg.emptyhome": "Nothing here yet. Play an episode or save titles with ☆.",
    "msg.cantplay": "Could not play: {e}",
    "msg.hosterfail": "Loading hosters failed: {e}",
    "msg.nohoster": "No hosters found.",
    "msg.pickhoster": "Choose hoster",
    "msg.loadingeps": "Loading episodes …",
    "msg.noeps": "No episodes.",
    "msg.loadingseasons": "Loading seasons …",
    "msg.noseasons": "No seasons.",
    "msg.dlfail": "Download failed: {e}",
    "season.films": "Films",
    "season.n": "Season {n}",
    "season.film": "Film",
    "ep.allfilms": "⬇ All films",
    "ep.wholeseason": "⬇ Whole season",
    "ep.loadselection": "⬇ Download selection ({n})",
    "ep.select": "☑ Select",
    "common.cancel": "Cancel",
    "lang.autochip": "Auto",
    "home.continue": "Continue watching",
    "home.watchlist": "Watchlist",
    "home.marked": "saved",
    "home.seen": "watched",
    "home.offline": "Offline",
    "badge.new": "new",
    "home.from": "from {time}",
    "lib.count.one": "{n} download · {size}",
    "lib.count.other": "{n} downloads · {size}",
    "gate.wifi": "Wi-Fi",
    "gate.battery": "Battery",
    "rename.title": "Rename",
    "aria.remove": "Remove",
    "aria.rename": "Rename",
    "aria.delete": "Delete",
    "aria.accent": "Accent color {c}",
    "aria.quality": "Streaming quality",
    "aria.pin": "PIN",
    "filter.allyears": "All years",
    "filter.allgenres": "All genres",
    "card.search": "Search",
    "home.recent": "Recently watched",
    "home.newat": "New at {portal}",
    "saf.private": "{name} (private)",
    "diag.dltarget": "Download target: {v}",
    "diag.dlcustom": "own folder (private)",
    "diag.dlpublic": "Movies/vindex (public)",
    "common.error": "Error",
    "net.forced": "{dns} (forced)",
    "net.impersonate.on": "Impersonate on",
    "net.ready": "ready",
    "net.notloaded": "not loaded",
    "net.dash": "—",
    "idx.loaded": "loaded — {n} titles",
    "idx.liveonly": "not loaded (browsing runs live)",
    "idx.unknown": "unknown",
    "idx.loadingsize": "Loading … (~88 MB)",
    "idx.updated": "Updated ✓",
    "idx.uptodate": "Already current ✓",
    "backup.imported": "Imported ({n}) ✓",
    "backup.badjson": "Invalid JSON",
    "subs.found.other": "{n} with new episodes ✓",
    "subs.none": "No new episodes",
    "lock.newpin": "New PIN (4–12 digits)",
    "lock.repeatpin": "Repeat PIN",
    "lock.enterremove": "Enter PIN to remove",
    "lock.enter": "Enter PIN",
    "lock.next": "Next",
    "lock.unlock": "Unlock",
    "lock.digits": "4–12 digits",
    "lock.mismatch": "PINs differ",
    "lock.active": "active",
    "diag.head": "vindex Android",
    "diag.index": "Index: {ready} (ani {ani}, serien {serien}, filmo {filmo})",
    "diag.indexq": "Index: ?",
    "diag.net": "Network: DNS {dns}, impersonate {imp}, stage3 {st3}",
    "diag.yes": "yes",
    "diag.no": "no",
  },
};
// Übersetzt einen Schlüssel; {name}-Platzhalter werden aus params ersetzt. Fallback: DE, dann der Schlüssel selbst.
function t(key, params) {
  const table = I18N[curLangCode()] || I18N.de;
  let s = table[key];
  if (s == null) s = I18N.de[key];
  if (s == null) s = key;
  if (params) for (const k in params) s = s.split("{" + k + "}").join(params[k]);
  return s;
}
// Pluralwahl (EN hat one/other; DE nutzt other für beides, sofern kein .one gesetzt ist).
function tn(base, n, params) {
  const key = n === 1 ? base + ".one" : base + ".other";
  const table = I18N[curLangCode()] || I18N.de;
  const chosen = table[key] != null || I18N.de[key] != null ? key : base + ".other";
  return t(chosen, params);
}
// Wendet die Sprache auf alle statisch getaggten Knoten an + setzt <html lang>.
function applyLang() {
  const code = curLangCode();
  try {
    document.documentElement.lang = code;
  } catch {
    /* egal */
  }
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    el.textContent = t(el.getAttribute("data-i18n"));
  });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
    el.setAttribute("placeholder", t(el.getAttribute("data-i18n-ph")));
  });
  document.querySelectorAll("[data-i18n-al]").forEach((el) => {
    el.setAttribute("aria-label", t(el.getAttribute("data-i18n-al")));
  });
}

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
  let html = `<option value="">${t("filter.allyears")}</option>`;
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
  let html = `<option value="">${t("filter.allgenres")}</option>`;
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
  setStatus(t('msg.loadingportal', {portal: PORTALS[portal]}));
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
    setStatus(t('msg.error', {e}));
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
    setStatus(t('msg.notreffer'));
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
  setStatus(t('msg.searching'));
  try {
    render(await invoke("search", { keyword: kw.trim() }), t("card.search"));
  } catch (e) {
    setStatus(t('msg.error', {e}));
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
  const seasonLabel = curSeason === 0 ? t('ep.allfilms') : t('ep.wholeseason');
  if (selectMode) {
    curSelBtn.textContent = t('common.cancel');
    curAllBtn.textContent = selected.size ? t('ep.loadselection', {n: selected.size}) : seasonLabel;
  } else {
    curSelBtn.textContent = t('ep.select');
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
  depsEl.textContent = t('msg.loadingeps');
  curRows = [];
  selectMode = false;
  selected.clear();
  curSeason = season;
  try {
    const eps = await invoke("episodes", { url: curUrl, season });
    depsEl.replaceChildren();
    if (!eps.length) {
      depsEl.textContent = t('msg.noeps');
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
      n.textContent = e.season === 0 ? t('season.film') : `S${pad(e.season)}E${pad(e.episode)}`;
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
    depsEl.textContent = t('msg.error', {e: err});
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

// Download-Zeitfenster: "" = aus, sonst "start-end" (ganze Stunden, z. B. "22-6" = 22–06 Uhr,
// Mitternachts-Überlauf erlaubt). Außerhalb des Fensters hält die Queue und läuft automatisch
// weiter, sobald das Fenster öffnet.
const SCHED_STEPS = ["", "0-6", "22-6", "9-17"];
function schedWin() {
  try {
    const v = localStorage.getItem("vindex:sched") || "";
    const m = v.match(/^(\d{1,2})-(\d{1,2})$/);
    if (!m) return null;
    const start = Math.min(23, Math.max(0, parseInt(m[1], 10)));
    const end = Math.min(24, Math.max(0, parseInt(m[2], 10)));
    if (start === end) return null;
    return { start, end };
  } catch {
    return null;
  }
}
function inSchedule() {
  const w = schedWin();
  if (!w) return true;
  const h = new Date().getHours();
  // Normales Fenster (start<end) vs. über Mitternacht (start>end).
  return w.start < w.end ? h >= w.start && h < w.end : h >= w.start || h < w.end;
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
let schedTimer = null;
function pumpQueue() {
  // Zeitfenster-Gate auf Queue-Ebene: außerhalb des Fensters nichts Neues starten,
  // die Wartenden halten und minütlich prüfen, bis das Fenster öffnet.
  if (dlQueue.length && !inSchedule()) {
    for (const it of dlQueue) {
      it.btn.classList.remove("on");
      it.btn.textContent = t("gate.schedule");
    }
    if (!schedTimer) {
      schedTimer = setInterval(() => {
        if (inSchedule()) {
          clearInterval(schedTimer);
          schedTimer = null;
          for (const it of dlQueue) it.btn.textContent = "⬇";
          pumpQueue();
        }
      }, 60000);
    }
    return;
  }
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
      btn.textContent = t('gate.wifi');
      setTimeout(() => {
        if (btn.textContent === t('gate.wifi')) btn.textContent = "⬇";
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
      btn.textContent = t('gate.battery');
      setTimeout(() => {
        if (btn.textContent === t('gate.battery')) btn.textContent = "⬇";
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
    ddescEl.textContent = t('msg.dlfail', {e: err});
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
    ddescEl.textContent = t('msg.cantplay', {e: err});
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
    ddescEl.textContent = t('msg.hosterfail', {e: err});
    setTimeout(() => (badge.textContent = label), 2500);
    return;
  }
  badge.textContent = label;
  if (!list || !list.length) {
    ddescEl.textContent = t('msg.nohoster');
    setTimeout(() => {
      if (ddescEl.textContent === t('msg.nohoster')) ddescEl.textContent = "";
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
  h.textContent = t('msg.pickhoster');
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
        ddescEl.textContent = t('msg.cantplay', {e: err});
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
      dlangsEl.append(mk(t('lang.autochip'), null));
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
  depsEl.textContent = t('msg.loadingseasons');
  try {
    const secs = await invoke("seasons", { url });
    depsEl.replaceChildren();
    if (!secs.length) {
      depsEl.textContent = t('msg.noseasons');
      return;
    }
    secs.forEach((sec, i) => {
      const b = document.createElement("button");
      b.textContent = sec === 0 ? t('season.films') : t('season.n', {n: sec});
      b.addEventListener("click", () => loadEpisodes(sec, b));
      dseasonsEl.append(b);
      if (i === 0) loadEpisodes(sec, b);
    });
  } catch (err) {
    depsEl.textContent = t('msg.error', {e: err});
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
  b.setAttribute("aria-label", t('aria.remove'));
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
      n.textContent = t('badge.new');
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
  setStatus(t('status.loading'));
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
    frag.append(sec(t('home.continue')));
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
      s.textContent = lbl + t('home.from', {time: fmtTime(it.pos)});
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
    frag.append(sec(t('home.watchlist')));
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
      s.textContent = it.portal || t('home.marked');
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
    frag.append(sec(t("home.recent")));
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
      s.textContent = it.portal || t('home.seen');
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
    setStatus(t('status.loading'));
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
  const emptyHint = t('msg.emptyhome');
  try {
    const neu = await invoke("discover", { portal: lp, sort: "newest" });
    // Inzwischen weggewechselt? Dann nichts anhängen.
    if (!homeBtn || !homeBtn.classList.contains("on")) return;
    const list = (neu || []).slice(0, 12);
    if (list.length) {
      const f2 = document.createDocumentFragment();
      f2.append(sec(t("home.newat", { portal: PORTALS[lp] || lp })));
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
    ok.textContent = t('rename.title');
    const cancel = document.createElement("button");
    cancel.className = "hostitem";
    cancel.textContent = t('common.cancel');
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
  setStatus(t('msg.loadinglib'));
  try {
    const items = JSON.parse((await invoke("downloads")) || "[]");
    // Bibliothek ist klein → normales CSS-Grid, keine Virtualisierung.
    allHits = [];
    gridEl.classList.add("grid");
    gridEl.classList.remove("virt");
    gridEl.style.height = "";
    gridEl.replaceChildren();
    if (!items.length) {
      setStatus(t('msg.nodownloads'));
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
      s.textContent = t('home.offline');
      const rn = document.createElement("button");
      rn.className = "rn";
      rn.textContent = "✎";
      rn.setAttribute("aria-label", t('aria.rename'));
      rn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        const dot = it.name.lastIndexOf(".");
        const ext = dot > 0 ? it.name.slice(dot) : "";
        const base = dot > 0 ? it.name.slice(0, dot) : it.name;
        const v = await promptName(t('rename.title'), base);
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
      x.setAttribute("aria-label", t('aria.delete'));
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
    info.textContent = tn('lib.count', items.length, {n: items.length, size: fmtBytes(totalBytes)});
    gridEl.append(info);
    gridEl.append(frag);
    setStatus("");
  } catch (e) {
    setStatus(t('msg.error', {e}));
  }
}
async function playLocal(uri, card) {
  card.style.opacity = "0.5";
  try {
    await invoke("play", { url: uri, referer: null, skips: null, episodeKey: playKey(uri), backgroundAudio: bgAudio() });
  } catch (e) {
    setStatus(t('msg.cantplay', {e}));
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
      safValEl.textContent = t("saf.private", { name });
      safClearBtn.hidden = false;
    } else {
      safValEl.textContent = t('saf.public');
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
      idxValEl.textContent = t('idx.loaded', {n: total.toLocaleString(curLangCode() === 'en' ? 'en-US' : 'de-DE')});
    } else {
      idxValEl.textContent = t('idx.liveonly');
    }
  } catch (_) {
    idxValEl.textContent = t('idx.unknown');
  }
}

idxUpdateBtn.addEventListener("click", async () => {
  const prev = idxUpdateBtn.textContent;
  idxUpdateBtn.disabled = true;
  idxUpdateBtn.textContent = t('idx.loadingsize');
  try {
    const updated = await invoke("index_update");
    idxUpdateBtn.textContent = updated ? t('idx.updated') : t('idx.uptodate');
    await refreshIndex();
    // Portal offen? Neu laden — jetzt index-basiert (saubere Titel, echte Filter).
    if (!filtersEl.hidden && detailEl.hidden) loadCatalog(portal);
  } catch (e) {
    idxValEl.textContent = t('msg.error', {e});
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
  wifiBtn.textContent = t('tgl.wifionly') + ": " + t(wifiOnly() ? 'on' : 'off');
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
  batBtn.textContent = t('tgl.batterysave') + ": " + t(batterySave() ? 'on' : 'off');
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
  parBtn.textContent = t('tgl.parallel') + ": " + maxParallel();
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
  dlrateBtn.textContent = t('tgl.dlrate') + ": " + (kbps > 0 ? kbps / 1024 + " MB/s" : t('val.unlimited'));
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

// „Download-Zeitfenster": aus → 0–6 → 22–6 → 9–17 → aus. Außerhalb hält die Queue (siehe pumpQueue).
const dlschedBtn = document.getElementById("dlsched");
function refreshDlSched() {
  const w = schedWin();
  dlschedBtn.textContent =
    t("tgl.schedule") + ": " + (w ? t("sched.window", { start: w.start, end: w.end }) : t("off"));
}
dlschedBtn.addEventListener("click", () => {
  try {
    const cur = localStorage.getItem("vindex:sched") || "";
    const idx = SCHED_STEPS.indexOf(cur);
    const next = SCHED_STEPS[(idx + 1) % SCHED_STEPS.length];
    localStorage.setItem("vindex:sched", next);
  } catch {
    /* egal */
  }
  refreshDlSched();
  pumpQueue(); // Fenster evtl. gerade geöffnet → Wartende sofort nachziehen
});

// „Inkognito": nichts mitschreiben (Weiterschauen/Verlauf, letzte Suchen, Resume-Position).
const incogBtn = document.getElementById("incognito");
function refreshIncognito() {
  incogBtn.textContent = t('tgl.incognito') + ": " + t(incognito() ? 'on' : 'off');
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
  bgaudioBtn.textContent = t('tgl.bgaudio') + ": " + t(bgAudio() ? 'on' : 'off');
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
      ? t('lock.newpin')
      : mode === "set2"
        ? t('lock.repeatpin')
        : mode === "remove"
          ? t('lock.enterremove')
          : t('lock.enter');
  lockGo.textContent = mode === "set1" || mode === "set2" ? t('lock.next') : t('lock.unlock');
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
      lockErr(t('lock.digits'));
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
      lockErr(t('lock.mismatch'));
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
  lockStateEl.textContent = pinSet() ? t('lock.active') : t('off');
  lockSetBtn.textContent = pinSet() ? t('lock.change') : t('lock.set');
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
  refreshDlSched();
  refreshIncognito();
  refreshLockState();
  refreshQuality();
  refreshBgAudio();
  refreshLang();
  const dns = document.getElementById("netdns");
  const imp = document.getElementById("netimp");
  const st3 = document.getElementById("netstage3");
  try {
    const s = await invoke("net_status");
    dns.textContent = t('net.forced', {dns: s.dns || '1.1.1.1'});
    imp.textContent = s.impersonate ? t('net.impersonate.on') : t('off');
    st3.textContent = s.stage3 ? t('net.ready') : t('net.notloaded');
  } catch (_) {
    dns.textContent = t('net.forced', {dns: '1.1.1.1'});
    imp.textContent = t('net.dash');
    st3.textContent = t('net.dash');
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
  b.setAttribute("aria-label", t('aria.accent', {c}));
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

// ---- Sprache (DE/EN) — mirror der Theme-Logik -------------------------------
function setLang(code) {
  try {
    localStorage.setItem(LANG_KEY, code === "en" ? "en" : "de");
  } catch {
    /* flüchtig */
  }
  applyLang();
  refreshLang();
  // Dynamische Texte neu malen: offene Ansicht sowie Settings-Labels.
  refreshNet();
  repaintDynamicLang();
}
const langsEl = document.getElementById("langs");
function refreshLang() {
  const code = curLangCode();
  if (langsEl) [...langsEl.children].forEach((b) => b.classList.toggle("on", b.dataset.lang === code));
}
if (langsEl) {
  for (const b of langsEl.children) {
    b.addEventListener("click", () => setLang(b.dataset.lang));
  }
}
// Malt nach einem Sprachwechsel die gerade sichtbaren, JS-erzeugten Texte neu.
function repaintDynamicLang() {
  try {
    if (!settingsEl.hidden) {
      refreshSaf();
      refreshIndex();
      refreshTheme();
      refreshLockState();
      refreshDiag();
    }
    // Offene Detail-/Listen-/Home-Ansicht neu rendern, wenn vorhanden.
    if (typeof rerenderActiveView === "function") rerenderActiveView();
  } catch {
    /* best effort */
  }
}
applyLang();
refreshLang();

// Diagnose: redigierter Status zum Melden (keine URLs/Namen/Secrets).
async function refreshDiag() {
  const el = document.getElementById("diag");
  const lines = [t('diag.head')];
  try {
    const s = await invoke("index_status");
    lines.push(t('diag.index', {ready: s.ready ? t('diag.yes') : t('diag.no'), ani: s.aniworld, serien: s.serienstream, filmo: s.filmo}));
  } catch (_) {
    lines.push(t('diag.indexq'));
  }
  try {
    const n = await invoke("net_status");
    lines.push(t('diag.net', {dns: n.dns, imp: t(n.impersonate ? 'on' : 'off'), st3: n.stage3 ? t('net.ready') : '-'}));
  } catch (_) {
    /* egal */
  }
  try {
    const saf = await invoke("saf_status");
    lines.push(t("diag.dltarget", { v: saf ? t("diag.dlcustom") : t("diag.dlpublic") }));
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
    btn.textContent = t('diag.copied');
  } catch (_) {
    // Fallback: Text markieren, damit der Nutzer manuell kopieren kann.
    try {
      const r = document.createRange();
      r.selectNodeContents(document.getElementById("diag"));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      btn.textContent = t('diag.marked');
    } catch (_e) {
      /* egal */
    }
  }
  setTimeout(() => {
    btn.textContent = t('diag.copy');
  }, 2500);
});

// Sicherung: nur die lokalen UI-Zustände (keine Episoden-Positionen — die sind
// gerätelokal). Import akzeptiert ausschließlich diese Schlüssel, Werte bleiben Strings.
const BK_KEYS = ["vindex:cw", "vindex:wl", "vindex:theme", "vindex:lastportal"];
function buildBackupJson() {
  const o = {};
  for (const k of BK_KEYS) {
    const v = localStorage.getItem(k);
    if (v != null) o[k] = v;
  }
  return JSON.stringify(o);
}
// Wendet eine JSON-Sicherung an (nur Whitelist-Keys, reine Strings). Gibt die Anzahl
// übernommener Schlüssel zurück; wirft bei ungültigem JSON.
function applyBackup(jsonStr) {
  const o = JSON.parse((jsonStr || "").trim());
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
  return n;
}
document.getElementById("bkexport").addEventListener("click", () => {
  document.getElementById("backupbox").value = buildBackupJson();
});
document.getElementById("bkimport").addEventListener("click", () => {
  const btn = document.getElementById("bkimport");
  try {
    const n = applyBackup(document.getElementById("backupbox").value);
    btn.textContent = t("backup.imported", { n });
  } catch (_) {
    btn.textContent = t("backup.badjson");
  }
  setTimeout(() => {
    btn.textContent = t("backup.import");
  }, 2500);
});
// In Datei exportieren: öffnet den „Dokument erstellen"-Picker (Ziel wählt der Nutzer).
const bkFileExport = document.getElementById("bkfileexport");
if (bkFileExport) {
  bkFileExport.addEventListener("click", () => {
    try {
      invoke("backup_export", { json: buildBackupJson() });
    } catch (_) {
      /* egal */
    }
  });
}
// Vom nativen „Dokument erstellen"-Picker nach erfolgreichem Schreiben aufgerufen (festes Signal).
window.__vindexBackupSaved = () => {
  if (!bkFileExport) return;
  bkFileExport.textContent = t("backup.saved");
  setTimeout(() => {
    bkFileExport.textContent = t("backup.fileexport");
  }, 2500);
};
// Aus Datei importieren: öffnet den Picker. Der Inhalt wird NICHT ins JS injiziert, sondern
// nativ zwischengespeichert; das feste Signal __vindexBackupPending holt ihn out-of-band.
const bkFileImport = document.getElementById("bkfileimport");
if (bkFileImport) {
  bkFileImport.addEventListener("click", () => {
    try {
      invoke("backup_pick");
    } catch (_) {
      /* egal */
    }
  });
}
window.__vindexBackupPending = async () => {
  const btn = document.getElementById("bkfileimport") || document.getElementById("bkimport");
  try {
    const j = await invoke("backup_take_pending");
    if (!j) return;
    const n = applyBackup(j);
    if (btn) btn.textContent = t("backup.imported", { n });
    refreshNet();
  } catch (_) {
    if (btn) btn.textContent = t("backup.badjson");
  }
  if (btn) {
    setTimeout(() => {
      btn.textContent = t("backup.fileimport");
    }, 2500);
  }
};

// App-Update: neueste GitHub-Release prüfen. Installation per Sideload (Browser-Download),
// kein In-App-Installer (keine REQUEST_INSTALL_PACKAGES-Berechtigung).
const updCheck = document.getElementById("updcheck");
const updDl = document.getElementById("upddl");
const updState = document.getElementById("updstate");
let updUrl = "";
if (updCheck) {
  updCheck.addEventListener("click", async () => {
    updCheck.disabled = true;
    const prev = updCheck.textContent;
    updCheck.textContent = t("update.checking");
    updUrl = "";
    if (updDl) updDl.hidden = true;
    try {
      const r = await invoke("check_app_update");
      if (r.newer && r.has_apk) {
        updState.textContent = t("update.available", { latest: r.latest, current: r.current });
        updUrl = r.url;
        if (updDl) {
          updDl.hidden = false;
          updDl.textContent = t("update.download");
        }
      } else if (r.newer) {
        updState.textContent = t("update.noapk", { latest: r.latest });
        updUrl = r.url;
        if (updDl) {
          updDl.hidden = false;
          updDl.textContent = t("update.releases");
        }
      } else {
        updState.textContent = t("update.current", { v: r.current });
      }
    } catch (_) {
      updState.textContent = t("update.failed");
    }
    updCheck.disabled = false;
    updCheck.textContent = prev;
  });
}
if (updDl) {
  updDl.addEventListener("click", () => {
    if (!updUrl) return;
    try {
      invoke("open_url", { url: updUrl });
    } catch (_) {
      /* egal */
    }
  });
}

// Abos: manuell nach neuen Folgen suchen (On-Demand, index-basiert, mit Notification).
document.getElementById("subcheck").addEventListener("click", async () => {
  const btn = document.getElementById("subcheck");
  const prev = btn.textContent;
  btn.disabled = true;
  btn.textContent = t('msg.searching');
  try {
    await syncSubscriptions();
    const neu = await invoke("run_sub_check");
    btn.textContent = neu && neu.length ? t('subs.found.other', {n: neu.length}) : t('subs.none');
  } catch (_) {
    btn.textContent = t("common.error");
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
    safValEl.textContent = t('msg.error', {e});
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
    ptrEl.textContent = ptrDist >= PTR_THRESHOLD ? t('ptr.release') : t('ptr.pull');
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
  ptrEl.textContent = t('ptr.loading');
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
