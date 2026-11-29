import {
  createResource,
  createSignal,
  createMemo,
  createEffect,
  onMount,
  onCleanup,
  For,
  Show,
  type JSX,
} from "solid-js";
import { discover, seasons, episodes, startDownload, library, type SearchHit } from "../lib/api";
import { t } from "../lib/i18n";
import { computeWindow } from "../lib/vgrid";
import { sanitizeFilename } from "../lib/sanitize";
import { IconSearch, IconPlay } from "../lib/icons";
import { openTitle, type Portal } from "../lib/store";
import { Cover } from "./Cover";

type Sort = "az" | "za" | "year_desc" | "year_asc" | "newest" | "rating_desc" | "popular";
type Layout = "grid" | "list";

// Kuratiertes Genre-Angebot je Portal (ASCII-Slugs — werden roh in die URL gebaut).
const GENRES: Record<Portal, { slug: string; label: string }[]> = {
  aniworld: [
    ["action", "Action"],
    ["abenteuer", "Abenteuer"],
    ["drama", "Drama"],
    ["fantasy", "Fantasy"],
    ["horror", "Horror"],
    ["thriller", "Thriller"],
    ["mystery", "Mystery"],
    ["scifi", "Sci-Fi"],
    ["romanze", "Romanze"],
    ["sport", "Sport"],
    ["ecchi", "Ecchi"],
    ["harem", "Harem"],
    ["mecha", "Mecha"],
    ["krimi", "Krimi"],
  ].map(([slug, label]) => ({ slug, label })),
  serienstream: [
    ["action", "Action"],
    ["drama", "Drama"],
    ["thriller", "Thriller"],
    ["horror", "Horror"],
    ["fantasy", "Fantasy"],
    ["mystery", "Mystery"],
    ["animation", "Animation"],
    ["abenteuer", "Abenteuer"],
    ["krimi", "Krimi"],
    ["dokumentation", "Dokumentation"],
    ["western", "Western"],
  ].map(([slug, label]) => ({ slug, label })),
  filmo: [
    ["action", "Action"],
    ["adventure", "Adventure"],
    ["animation", "Animation"],
    ["comedy", "Comedy"],
    ["crime", "Crime"],
    ["documentary", "Documentary"],
    ["drama", "Drama"],
    ["family", "Family"],
    ["fantasy", "Fantasy"],
    ["history", "History"],
    ["horror", "Horror"],
    ["music", "Music"],
    ["mystery", "Mystery"],
    ["romance", "Romance"],
    ["science-fiction", "Science-Fiction"],
    ["thriller", "Thriller"],
    ["war", "War"],
    ["western", "Western"],
  ].map(([slug, label]) => ({ slug, label })),
};

// Jahr-Filter für alle drei Portale: aniworld/serienstream live über „…/jahr/<jahr>",
// filmo offline über den Index (dort steht das Jahr je Titel).
const YEARS: number[] = Array.from({ length: new Date().getFullYear() - 1969 }, (_, i) =>
  new Date().getFullYear() - i,
);

// Sprach-Filter (über den Index): nur Titel mit einem Hoster-Link in der Sprache.
const FILTER_LANGS = ["German Dub", "German Sub", "English Sub", "English Dub"];

const LAYOUT_KEY = "vindex:portallayout";
function readLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === "list" ? "list" : "grid";
  } catch {
    return "grid";
  }
}

// Derselbe gehärtete Dateiname wie der Kern (sanitize_title_component). Nötig, damit
// der Film-Download-Name (filmo, ohne Staffel/Folge) und die „in Bibliothek"-Erkennung
// zum tatsächlich geschriebenen Dateinamen passen — der Kern härtet NICHT nach.
const sanitize = sanitizeFilename;
function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

const LABEL: Record<Portal, string> = {
  aniworld: "aniworld.to",
  serienstream: "serienstream.to",
  filmo: "filmo.to",
};

// A–Z-Sprungleiste: „#" fängt alles ab, was nicht mit A–Z beginnt (Zahlen, CJK, Symbole).
const AZ_LETTERS = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("")];
function initialOf(title: string): string {
  const ch = title.trim().charAt(0).toUpperCase();
  return ch >= "A" && ch <= "Z" ? ch : "#";
}
function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

// Virtualisierung: nur die im Viewport sichtbaren Zeilen im DOM halten. OVERSCAN
// rendert ein paar Zeilen über/unter dem Rand vor, damit das Lazy-Cover (300px
// rootMargin in Cover.tsx) rechtzeitig zieht und beim Scrollen nichts blitzt.
const OVERSCAN = 3;
// Bis die echten Maße stehen (erster Frame), diese Zahl roh rendern und dann messen.
const FALLBACK = 60;

// Nächster scrollbarer Vorfahre (hier .main); null = Fensterscroll.
function scrollParent(node: HTMLElement | null | undefined): HTMLElement | null {
  let el = node?.parentElement ?? null;
  while (el) {
    const oy = getComputedStyle(el).overflowY;
    if (oy === "auto" || oy === "scroll") return el;
    el = el.parentElement;
  }
  return null;
}

export function PortalView(props: { portal: Portal }): JSX.Element {
  const [genre, setGenre] = createSignal("");
  const [year, setYear] = createSignal(0);
  const [flang, setFlang] = createSignal("");
  const [fstatus, setFstatus] = createSignal("");
  const [sort, setSort] = createSignal<Sort>("az");
  // az/za sortiert der Client (kein Refetch); year_*/newest ordnet das Backend —
  // nur die lösen ein Neuladen aus. undefined = Server behält Katalog-Reihenfolge.
  const serverSort = () => (sort() === "az" || sort() === "za" ? undefined : sort());
  const [items] = createResource(
    () => ({
      portal: props.portal,
      genre: genre(),
      year: year(),
      language: flang(),
      status: fstatus(),
      sort: serverSort(),
    }),
    (q) =>
      discover(
        q.portal,
        q.genre || undefined,
        q.year || undefined,
        q.language || undefined,
        q.status || undefined,
        q.sort,
      ),
  );
  const [lib] = createResource(library);
  const [onlyLib, setOnlyLib] = createSignal(false);
  // Beim Portalwechsel die Filter zurücksetzen (filmo hat z. B. kein Jahr).
  createEffect(() => {
    void props.portal;
    setGenre("");
    setYear(0);
    setFlang("");
    setFstatus("");
  });
  const [layout, setLayoutSig] = createSignal<Layout>(readLayout());
  const setLayout = (l: Layout) => {
    setLayoutSig(l);
    try {
      localStorage.setItem(LAYOUT_KEY, l);
    } catch {
      /* egal */
    }
  };
  const [filter, setFilter] = createSignal("");
  // Tastatur-Navigation: genau eine Karte ist tabbar (Roving-Tabindex), Pfeile bewegen den Fokus.
  const [rovingIdx, setRovingIdx] = createSignal(0);
  // A–Z-Sprungleiste: aktiver (tabbarer) Buchstabe für Roving-Tabindex.
  const [railActive, setRailActive] = createSignal("A");
  let railEl: HTMLDivElement | undefined;
  // Mehrfachauswahl → Massen-Download (url → title).
  const [selectMode, setSelectMode] = createSignal(false);
  const [picked, setPicked] = createSignal<Map<string, string>>(new Map());
  const [bulkBusy, setBulkBusy] = createSignal(false);

  // --- Virtualisierung ---------------------------------------------------
  let wrapEl: HTMLDivElement | undefined; // Anker, um den Scroll-Container zu finden
  let outerEl: HTMLDivElement | undefined; // stabiler Oberrand der virtualisierten Liste
  let scrollEl: HTMLElement | null = null; // .main (oder null = Fenster)
  const [scrollTop, setScrollTop] = createSignal(0);
  const [viewportH, setViewportH] = createSignal(0);
  const [gridTop, setGridTop] = createSignal(0); // Oberkante der Liste in Scroll-Koordinaten
  const [cols, setCols] = createSignal(0); // Spalten (Liste: 1)
  const [rowH, setRowH] = createSignal(0); // Zeilenhöhe inkl. gap

  const curScrollTop = () => (scrollEl ? scrollEl.scrollTop : window.scrollY);
  const curViewportH = () => (scrollEl ? scrollEl.clientHeight : window.innerHeight);
  const scrollRectTop = () => (scrollEl ? scrollEl.getBoundingClientRect().top : 0);

  // Nur Scroll-Zustand (billig, pro Frame).
  const measureScroll = () => {
    setScrollTop(curScrollTop());
    setViewportH(curViewportH());
  };
  // Geometrie: Listenoberkante, Spaltenzahl, Zeilenhöhe — aus echten DOM-Maßen,
  // damit Dichte/Theme/Layout automatisch stimmen (keine CSS-Konstanten raten).
  const measureGeom = () => {
    if (!outerEl) return;
    setGridTop(outerEl.getBoundingClientRect().top - scrollRectTop() + curScrollTop());
    const grid = outerEl.querySelector(".grid, .list") as HTMLElement | null;
    if (!grid) return;
    const sel = layout() === "grid" ? ".card" : ".list-row";
    const item = grid.querySelector(sel) as HTMLElement | null;
    if (!item) return;
    const cs = getComputedStyle(grid);
    const colGap = parseFloat(cs.columnGap) || 0;
    const rowGap = parseFloat(cs.rowGap) || 0;
    if (layout() === "list") {
      setCols(1);
    } else {
      const iw = item.offsetWidth;
      setCols(Math.max(1, Math.round((grid.clientWidth + colGap) / (iw + colGap))));
    }
    setRowH(item.offsetHeight + rowGap);
  };

  onMount(() => {
    scrollEl = scrollParent(wrapEl);
    let rafPending = false;
    const onScroll = () => {
      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        measureScroll();
      });
    };
    const target: HTMLElement | Window = scrollEl ?? window;
    target.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(() => {
      measureScroll();
      measureGeom();
    });
    if (scrollEl) ro.observe(scrollEl);
    requestAnimationFrame(() => {
      measureScroll();
      measureGeom();
    });
    onCleanup(() => {
      target.removeEventListener("scroll", onScroll);
      ro.disconnect();
    });
  });

  // Sicherer Zugriff: eine Resource im Fehlerzustand WIRFT beim Lesen von items().
  // ready() liefert die Liste, ohne zu werfen — sonst bräche die Fehleranzeige.
  const ready = () => (items.error || items.loading ? null : items() ?? []);

  // Ein Titel gilt als „in Bibliothek", wenn eine Datei mit seinem Namen beginnt.
  const inLibrary = (title: string): boolean => {
    const base = sanitize(title);
    if (!base) return false;
    return (lib() ?? []).some((f) => f.name.startsWith(base));
  };

  // Gefilterte/sortierte Trefferliste. MUSS vor der Virtualisierung (win/windowItems)
  // stehen, die visible() sofort beim Anlegen liest — sonst Temporal-Dead-Zone.
  const visible = createMemo(() => {
    const all: SearchHit[] = ready() ?? [];
    const f = filter().trim().toLowerCase();
    let out = f ? all.filter((h) => h.title.toLowerCase().includes(f)) : all.slice();
    if (onlyLib()) out = out.filter((h) => inLibrary(h.title));
    // Nur az/za clientseitig sortieren; bei den Server-Sorts (year_*/newest) die
    // Backend-Reihenfolge unverändert lassen — nicht doppelt sortieren.
    if (sort() === "az") out.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort() === "za") out.sort((a, b) => b.title.localeCompare(a.title));
    return out;
  });

  // Nach Datenwechsel / Layout-Umschaltung neu vermessen, sobald das DOM steht.
  createEffect(() => {
    visible();
    layout();
    requestAnimationFrame(() => {
      measureGeom();
      measureScroll();
    });
  });

  // Bei neuer Abfrage/Filter/Sortierung nach oben springen: sonst zeigt das
  // virtualisierte Fenster bei einer jetzt kürzeren Liste unter deren Ende (leer).
  createEffect(() => {
    filter();
    genre();
    year();
    flang();
    sort();
    onlyLib();
    void props.portal;
    if (scrollEl) scrollEl.scrollTop = 0;
    else window.scrollTo(0, 0);
    setScrollTop(0);
    setRovingIdx(0);
  });

  // Sichtbares Fenster: Start/Ende-Index + Spacer-Höhen für eine korrekte Scrollleiste.
  // Die Mathematik steckt pur in ../lib/vgrid (computeWindow), damit sie testbar bleibt.
  const win = createMemo(() =>
    computeWindow({
      count: visible().length,
      cols: cols(),
      rowH: rowH(),
      scrollTop: scrollTop(),
      gridTop: gridTop(),
      viewportH: viewportH(),
      overscan: OVERSCAN,
      fallback: FALLBACK,
    }),
  );
  const windowItems = createMemo(() => visible().slice(win().start, win().end));

  // Tabbar ist die aktive Karte — oder, wenn sie gerade aus dem virtualisierten
  // Fenster gescrollt ist, die erste sichtbare, damit Tab das Grid immer erreicht.
  const tabbableIdx = createMemo(() => {
    const r = rovingIdx();
    const w = win();
    return r >= w.start && r < w.end ? r : w.start;
  });

  const scrollToY = (y: number) => {
    if (scrollEl) scrollEl.scrollTop = Math.max(0, y);
    else window.scrollTo(0, Math.max(0, y));
    measureScroll();
  };
  // Zielkarte in Sicht bringen (aus der Virtualisierungs-Geometrie) und nach dem
  // Nachrendern fokussieren.
  const focusIdx = (idx: number) => {
    const c = layout() === "grid" ? Math.max(1, cols()) : 1;
    const row = Math.floor(idx / c);
    const top = gridTop() + row * rowH();
    const vpTop = curScrollTop();
    const vpH = curViewportH();
    if (rowH() > 0) {
      if (top < vpTop) scrollToY(top - 8);
      else if (top + rowH() > vpTop + vpH) scrollToY(top + rowH() - vpH + 8);
    }
    setRovingIdx(idx);
    requestAnimationFrame(() => {
      (outerEl?.querySelector(`[data-idx="${idx}"]`) as HTMLElement | null)?.focus();
    });
  };
  const gridNav = (idx: number, e: KeyboardEvent) => {
    const n = visible().length;
    const c = layout() === "grid" ? Math.max(1, cols()) : 1;
    let next = idx;
    switch (e.key) {
      case "ArrowRight":
        next = idx + 1;
        break;
      case "ArrowLeft":
        next = idx - 1;
        break;
      case "ArrowDown":
        next = idx + c;
        break;
      case "ArrowUp":
        next = idx - c;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = n - 1;
        break;
      default:
        return;
    }
    e.preventDefault();
    if (next < 0 || next >= n) return;
    focusIdx(next);
  };
  // Enter/Leertaste aktiviert, Pfeile/Pos1/Ende navigieren.
  const cardKey = (h: SearchHit, idx: number, e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
      e.preventDefault();
      onCard(h);
      return;
    }
    gridNav(idx, e);
  };

  // --- Nach-oben-Knopf + A–Z-Sprungleiste -------------------------------
  const scrollSmooth = (y: number) => {
    const top = Math.max(0, y);
    const behavior: ScrollBehavior = prefersReducedMotion() ? "auto" : "smooth";
    if (scrollEl) scrollEl.scrollTo({ top, behavior });
    else window.scrollTo({ top, behavior });
  };
  // Nach-oben-Knopf erst zeigen, wenn spürbar gescrollt wurde (> gut ein Viewport).
  const showTop = createMemo(() => scrollTop() > Math.max(600, viewportH() * 1.2));
  const scrollToTop = () => {
    scrollSmooth(0);
    setRovingIdx(0);
  };
  // Zeile eines Index oben im Viewport ausrichten (für die Buchstabensprünge).
  const jumpToIndex = (idx: number) => {
    const c = layout() === "grid" ? Math.max(1, cols()) : 1;
    const row = Math.floor(idx / c);
    scrollSmooth(gridTop() + row * rowH() - 8);
    setRovingIdx(idx);
  };

  // Welche Anfangsbuchstaben kommen in der aktuellen Liste vor (für graue/aktive Buchstaben).
  const initials = createMemo(() => {
    const set = new Set<string>();
    for (const h of visible()) set.add(initialOf(h.title));
    return set;
  });
  // Sprungleiste nur bei alphabetischer Sortierung und erst ab einer Liste, die das lohnt.
  const showRail = createMemo(
    () => (sort() === "az" || sort() === "za") && visible().length > 40,
  );
  const enabledLetters = () => AZ_LETTERS.filter((l) => initials().has(l));
  // Tabbar ist der aktive Buchstabe — oder, falls der gerade keinen Titel hat, der erste belegte.
  const railTabbable = createMemo(() => {
    const en = enabledLetters();
    return en.includes(railActive()) ? railActive() : (en[0] ?? "");
  });
  // „Du bist hier": Anfangsbuchstabe des obersten sichtbaren Titels.
  const curLetter = createMemo(() => {
    const arr = visible();
    if (!arr.length) return "";
    return initialOf(arr[Math.min(win().start, arr.length - 1)].title);
  });
  const firstIndexFor = (letter: string): number => {
    const arr = visible();
    for (let i = 0; i < arr.length; i++) if (initialOf(arr[i].title) === letter) return i;
    return -1;
  };
  const railJump = (letter: string) => {
    const i = firstIndexFor(letter);
    if (i >= 0) jumpToIndex(i);
    setRailActive(letter);
  };
  const railKey = (letter: string, e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
      e.preventDefault();
      railJump(letter);
      return;
    }
    const en = enabledLetters();
    let pos = en.indexOf(railTabbable());
    if (e.key === "ArrowDown") pos += 1;
    else if (e.key === "ArrowUp") pos -= 1;
    else if (e.key === "Home") pos = 0;
    else if (e.key === "End") pos = en.length - 1;
    else return;
    e.preventDefault();
    if (pos < 0 || pos >= en.length) return;
    const nl = en[pos];
    setRailActive(nl);
    requestAnimationFrame(() => {
      (railEl?.querySelector(`[data-letter="${nl}"]`) as HTMLElement | null)?.focus();
    });
  };

  const isMovie = () => props.portal === "filmo";

  const onCard = (h: SearchHit) => {
    if (!selectMode()) {
      openTitle(h.title, h.url);
      return;
    }
    setPicked((m) => {
      const n = new Map(m);
      if (n.has(h.url)) n.delete(h.url);
      else n.set(h.url, h.title);
      return n;
    });
  };

  const enqueueSeries = async (url: string, title: string) => {
    const secs = await seasons(url).catch(() => [] as number[]);
    for (const s of secs) {
      const eps = await episodes(url, s).catch(() => []);
      for (const e of eps) {
        const base = `${sanitize(title)} S${pad(e.season)}E${pad(e.index_in_season)}`;
        // Staffel/Folge mitgeben: der Kern baut den Namen (inkl. naming_template) selbst,
        // damit Bulk-, Detail- und Abo-Downloads identisch benennen (Dedup bleibt heil).
        await startDownload(
          e.url,
          base,
          `${title} — S${e.season}E${e.index_in_season}`,
          undefined,
          undefined,
          undefined,
          e.season,
          e.index_in_season,
          false,
        ).catch(() => {});
      }
    }
  };

  const bulkLoad = async () => {
    setBulkBusy(true);
    try {
      for (const [url, title] of picked()) {
        if (isMovie()) {
          await startDownload(url, sanitize(title), title).catch(() => {});
        } else {
          await enqueueSeries(url, title);
        }
      }
    } finally {
      setBulkBusy(false);
      setSelectMode(false);
      setPicked(new Map());
    }
  };

  return (
    <div class="wrap" ref={wrapEl}>
      <div class="row-h">
        <h2>{LABEL[props.portal]}</h2>
        <Show when={ready()}>
          <span class="link">{t("portal.titles", { n: visible().length })}</span>
        </Show>
      </div>

      <Show when={ready()}>
        <div class="controls" style={{ "margin-bottom": "16px" }}>
          <button class="chip" classList={{ on: sort() === "az" }} onClick={() => setSort("az")}>
            {t("portal.sort_az")}
          </button>
          <button class="chip" classList={{ on: sort() === "za" }} onClick={() => setSort("za")}>
            {t("portal.sort_za")}
          </button>
          {/* Durch Index-Daten gedeckte Sortierungen. Bewertung/Beliebtheit sind erst
              nach einem Re-Crawl gefüllt (serienstream liefert keine → ans Ende). */}
          <button
            class="chip"
            classList={{ on: sort() === "rating_desc" }}
            onClick={() => setSort("rating_desc")}
          >
            {t("portal.sort_rating")}
          </button>
          <button
            class="chip"
            classList={{ on: sort() === "popular" }}
            onClick={() => setSort("popular")}
          >
            {t("portal.sort_popular")}
          </button>
          <button
            class="chip"
            classList={{ on: sort() === "year_desc" }}
            onClick={() => setSort("year_desc")}
          >
            {t("portal.sort_year_desc")}
          </button>
          <button
            class="chip"
            classList={{ on: sort() === "year_asc" }}
            onClick={() => setSort("year_asc")}
          >
            {t("portal.sort_year_asc")}
          </button>
          <button
            class="chip"
            classList={{ on: sort() === "newest" }}
            onClick={() => setSort("newest")}
          >
            {t("portal.sort_newest")}
          </button>
          <button
            class="chip"
            classList={{ on: layout() === "grid" }}
            onClick={() => setLayout("grid")}
            title={t("portal.grid")}
            aria-label={t("portal.grid")}
          >
            ▦
          </button>
          <button
            class="chip"
            classList={{ on: layout() === "list" }}
            onClick={() => setLayout("list")}
            title={t("portal.list")}
            aria-label={t("portal.list")}
          >
            ☰
          </button>
          <select
            class="cfg-input"
            style={{ "max-width": "150px" }}
            value={genre()}
            aria-label={t("portal.all_genres")}
            onChange={(e) => {
              setGenre(e.currentTarget.value);
              if (e.currentTarget.value) setYear(0);
            }}
          >
            <option value="">{t("portal.all_genres")}</option>
            <For each={GENRES[props.portal]}>
              {(g) => <option value={g.slug}>{g.label}</option>}
            </For>
          </select>
          <select
            class="cfg-input"
            style={{ "max-width": "110px" }}
            value={year() || ""}
            aria-label={t("portal.all_years")}
            onChange={(e) => {
              const y = parseInt(e.currentTarget.value, 10) || 0;
              setYear(y);
              if (y) setGenre("");
            }}
          >
            <option value="">{t("portal.all_years")}</option>
            <For each={YEARS}>{(y) => <option value={y}>{y}</option>}</For>
          </select>
          <select
            class="cfg-input"
            style={{ "max-width": "140px" }}
            value={flang()}
            aria-label={t("portal.all_langs")}
            onChange={(e) => setFlang(e.currentTarget.value)}
          >
            <option value="">{t("portal.all_langs")}</option>
            <For each={FILTER_LANGS}>{(l) => <option value={l}>{l}</option>}</For>
          </select>
          {/* Serienstatus nur bei aniworld — nur dort steht im Index ein belegtes Ende
              (Jahres-Spanne). serienstream/filmo haben keinen Status → kein toter Filter. */}
          <Show when={props.portal === "aniworld"}>
            <select
              class="cfg-input"
              style={{ "max-width": "150px" }}
              value={fstatus()}
              aria-label={t("portal.all_status")}
              onChange={(e) => setFstatus(e.currentTarget.value)}
            >
              <option value="">{t("portal.all_status")}</option>
              <option value="ongoing">{t("portal.status_ongoing")}</option>
              <option value="completed">{t("portal.status_completed")}</option>
            </select>
          </Show>
          <Show when={(lib() ?? []).length > 0}>
            <button
              class="chip"
              classList={{ on: onlyLib() }}
              onClick={() => setOnlyLib(!onlyLib())}
              title={t("portal.only_lib_title")}
            >
              {t("portal.only_lib")}
            </button>
          </Show>
          <div class="search" style={{ "margin-left": "auto", "min-width": "200px" }}>
            <IconSearch />
            <input
              placeholder={t("portal.filter_ph")}
              aria-label={t("portal.filter_ph")}
              value={filter()}
              onInput={(e) => setFilter(e.currentTarget.value)}
            />
          </div>
          <button
            class="chip"
            classList={{ on: selectMode() }}
            onClick={() => {
              setSelectMode(!selectMode());
              setPicked(new Map());
            }}
          >
            {selectMode() ? t("common.done") : t("portal.select")}
          </button>
          <Show when={selectMode() && picked().size > 0}>
            <button class="chip" disabled={bulkBusy()} onClick={() => void bulkLoad()}>
              {bulkBusy() ? t("portal.enqueuing") : t("portal.load_n", { n: picked().size })}
            </button>
          </Show>
        </div>
      </Show>

      <Show when={items.loading}>
        <div class="spinner" />
      </Show>

      <Show when={items.error}>
        <div class="empty">{t("portal.not_connected", { portal: LABEL[props.portal] })}</div>
      </Show>

      <Show when={ready() && visible().length === 0}>
        <div class="empty">{t("portal.no_hits")}</div>
      </Show>

      <Show when={visible().length > 0}>
        {/* Virtualisierung: Spacer oben/unten halten die Gesamthöhe, dazwischen nur
            das sichtbare Fenster. Optik/Grid-Layout unverändert. */}
        <div class="virt" ref={outerEl}>
          <div class="virt-pad" style={{ height: `${win().pad}px` }} />
          <Show
            when={layout() === "grid"}
            fallback={
              <div class="list">
                <For each={windowItems()}>
                  {(h, i) => {
                    const idx = () => win().start + i();
                    return (
                    <div
                      class="list-row"
                      classList={{ picked: picked().has(h.url) }}
                      title={h.url}
                      role="button"
                      tabindex={idx() === tabbableIdx() ? 0 : -1}
                      data-idx={idx()}
                      aria-label={h.title}
                      aria-pressed={selectMode() ? picked().has(h.url) : undefined}
                      onFocus={() => setRovingIdx(idx())}
                      onClick={() => onCard(h)}
                      onKeyDown={(e) => cardKey(h, idx(), e)}
                    >
                      <div class="list-thumb">
                        <Cover url={h.url} title={h.title} />
                        <Show when={selectMode()}>
                          <div class="pick-mark">{picked().has(h.url) ? "✓" : ""}</div>
                        </Show>
                      </div>
                      <div class="list-title">{h.title}</div>
                      <div class="list-portal">{LABEL[props.portal]}</div>
                    </div>
                    );
                  }}
                </For>
              </div>
            }
          >
            <div class="grid">
              <For each={windowItems()}>
                {(h, i) => {
                  const idx = () => win().start + i();
                  return (
                  <div
                    class="card"
                    classList={{ picked: picked().has(h.url) }}
                    title={h.url}
                    role="button"
                    tabindex={idx() === tabbableIdx() ? 0 : -1}
                    data-idx={idx()}
                    aria-label={h.title}
                    aria-pressed={selectMode() ? picked().has(h.url) : undefined}
                    onFocus={() => setRovingIdx(idx())}
                    onClick={() => onCard(h)}
                    onKeyDown={(e) => cardKey(h, idx(), e)}
                  >
                    <div class="poster">
                      <Cover url={h.url} title={h.title} />
                      <Show when={selectMode()}>
                        <div class="pick-mark">{picked().has(h.url) ? "✓" : ""}</div>
                      </Show>
                      <Show when={h.source}>
                        <div
                          class="src-badge"
                          classList={{ live: h.source === "live" }}
                          title={
                            h.source === "db"
                              ? t("portal.src_db_title")
                              : t("portal.src_live_title")
                          }
                        >
                          {h.source === "db" ? t("portal.src_db") : t("portal.src_live")}
                        </div>
                      </Show>
                      <div class="play-ov" aria-hidden="true">
                        <button class="play-btn" tabindex="-1">
                          <IconPlay />
                        </button>
                      </div>
                    </div>
                    <div class="t">{h.title}</div>
                    <div class="s">{LABEL[props.portal]}</div>
                  </div>
                  );
                }}
              </For>
            </div>
          </Show>
          <div class="virt-pad" style={{ height: `${win().tail}px` }} />
        </div>
      </Show>

      {/* Nach-oben-Knopf: taucht erst auf, wenn man weit gescrollt hat. */}
      <Show when={showTop()}>
        <button
          class="to-top"
          type="button"
          aria-label={t("portal.to_top")}
          title={t("portal.to_top")}
          onClick={scrollToTop}
        >
          ↑
        </button>
      </Show>

      {/* A–Z-Sprungleiste: direkt zum ersten Titel eines Anfangsbuchstabens. */}
      <Show when={showRail()}>
        <div
          class="az-rail"
          role="toolbar"
          aria-orientation="vertical"
          aria-label={t("portal.az_jump")}
          ref={railEl}
        >
          <For each={AZ_LETTERS}>
            {(letter) => (
              <button
                class="az-letter"
                classList={{ cur: curLetter() === letter }}
                type="button"
                data-letter={letter}
                disabled={!initials().has(letter)}
                tabindex={letter === railTabbable() ? 0 : -1}
                aria-label={t("portal.jump_to", { letter })}
                onFocus={() => setRailActive(letter)}
                onClick={() => railJump(letter)}
                onKeyDown={(e) => railKey(letter, e)}
              >
                {letter}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
