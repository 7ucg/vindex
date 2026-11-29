import { createSignal, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import {
  resolvePlayback,
  aniskip,
  setAlwaysOnTop,
  snapBottomRight,
  type SkipInterval,
} from "../lib/api";
import {
  getCurrentWindow,
  LogicalSize,
  PhysicalPosition,
  type PhysicalSize,
} from "@tauri-apps/api/window";
import { actionForKey } from "../lib/keybindings";
import {
  closePlayer,
  openPlayer,
  sleepTimer,
  setSleepTimer,
  type Playback,
} from "../lib/store";
import { saveProgress, getProgress, clearProgress } from "../lib/progress";
import { t } from "../lib/i18n";

function epLabel(show: string, season: number, idx: number): string {
  const s = season === 0 ? t("player.movies") : t("player.season", { n: season });
  return `${show} — ${s} · ${idx}`;
}

const SLEEP_OPTIONS = [15, 30, 60];

// In-Window-Player. Natives <video controls> als Transport, hls.js (dynamisch) für
// HLS. Dazu: Tastatur-Shortcuts, automatisch nächste Folge und Sleep-Timer.
export function Player(props: { playback: Playback }): JSX.Element {
  let video: HTMLVideoElement | undefined;
  let overlay: HTMLDivElement | undefined;
  // Fokus beim Öffnen in den Player holen und beim Schließen zurückgeben (SR/Tastatur).
  const openerFocus = (typeof document !== "undefined" ? document.activeElement : null) as
    | HTMLElement
    | null;
  onMount(() => queueMicrotask(() => overlay?.focus()));
  onCleanup(() => openerFocus?.focus?.());
  let hls: import("hls.js").default | undefined;
  // WebAudio-Graph für Lautstärke-Angleichung (einmal pro <video> aufgebaut).
  let audioCtx: AudioContext | undefined;
  let srcNode: MediaElementAudioSourceNode | undefined;
  let compressor: DynamicsCompressorNode | undefined;
  const [err, setErr] = createSignal<string | null>(null);
  const [loading, setLoading] = createSignal(true);
  // Leisten (obere Toolbar + Tasten-Hinweis) blenden nach Ruhe aus; jede
  // Mausbewegung zeigt sie wieder. Beim Pausieren bleiben sie sichtbar.
  const [ui, setUi] = createSignal(true);
  let hideTimer: number | undefined;
  const poke = (): void => {
    setUi(true);
    clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => {
      if (video && !video.paused && !menuOpen()) setUi(false);
    }, 5000);
  };
  const [stopAfter, setStopAfter] = createSignal(false);
  const [goingNext, setGoingNext] = createSignal(false);
  const [skips, setSkips] = createSignal<SkipInterval[]>([]);
  const [skipTarget, setSkipTarget] = createSignal<{ end: number; label: string } | null>(null);
  const [rate, setRate] = createSignal(1);
  const [loopA, setLoopA] = createSignal<number | null>(null);
  const [loopB, setLoopB] = createSignal<number | null>(null);
  // HLS-Tracks (Qualität/Audio/Untertitel).
  type Track = { i: number; label: string };
  const [levels, setLevels] = createSignal<Track[]>([]);
  const [curLevel, setCurLevel] = createSignal(-1);
  const [audios, setAudios] = createSignal<Track[]>([]);
  const [curAudio, setCurAudio] = createSignal(-1);
  const [subs, setSubs] = createSignal<Track[]>([]);
  const [curSub, setCurSub] = createSignal(-1);
  const [menuOpen, setMenuOpen] = createSignal(false);
  let sleepHandle: number | undefined;

  const pickLevel = (i: number) => {
    if (hls) hls.currentLevel = i;
    setCurLevel(i);
  };
  const pickAudio = (i: number) => {
    if (hls) hls.audioTrack = i;
    setCurAudio(i);
  };
  const pickSub = (i: number) => {
    if (hls) hls.subtitleTrack = i;
    setCurSub(i);
    if (i < 0) {
      setCueText("");
      return;
    }
    // HLS setzt die Track-Modes selbst — kurz verzögert auf "hidden" zwingen,
    // damit das eigene Overlay rendert und keine Doppel-Untertitel entstehen.
    setTimeout(() => {
      const v = video;
      if (!v) return;
      const tt = v.textTracks;
      for (let k = 0; k < tt.length; k++) if (tt[k].mode !== "disabled") tt[k].mode = "hidden";
      wireCues();
    }, 50);
  };

  const doSkip = () => {
    const t = skipTarget();
    if (t && video) {
      video.currentTime = t.end + 0.1;
      setSkipTarget(null);
    }
  };

  const setSpeed = (r: number) => {
    const nr = Math.min(3, Math.max(0.25, Math.round(r * 100) / 100));
    setRate(nr);
    if (video) video.playbackRate = nr;
  };
  // Scrollen über dem Bild = Lautstärke (an natives <video> gebunden).
  const onWheel = (e: WheelEvent) => {
    if (!video) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.05 : -0.05;
    video.volume = Math.min(1, Math.max(0, video.volume + step));
    if (video.muted && step > 0) video.muted = false;
  };
  const frameStep = (dir: number) => {
    if (!video) return;
    video.pause();
    video.currentTime += dir / 30;
  };
  // Bild: Helligkeit (CSS-Filter) und Zuschnitt (contain ↔ cover).
  const [brightness, setBrightness] = createSignal(1);
  const [fitCover, setFitCover] = createSignal(false);
  // Untertitel-Stil (eigenes Overlay statt ::cue, erlaubt vertikale Position).
  type SubStyle = { size: number; color: string; bgAlpha: number; bottom: number };
  const SUB_DEFAULT: SubStyle = { size: 28, color: "#ffffff", bgAlpha: 0.5, bottom: 8 };
  const readSubStyle = (): SubStyle => {
    try {
      const raw = localStorage.getItem("vindex:subtitle-style");
      if (raw) return { ...SUB_DEFAULT, ...(JSON.parse(raw) as Partial<SubStyle>) };
    } catch {
      /* egal */
    }
    return { ...SUB_DEFAULT };
  };
  const [subStyle, setSubStyleRaw] = createSignal<SubStyle>(readSubStyle());
  const setSubStyle = (s: SubStyle) => {
    setSubStyleRaw(s);
    try {
      localStorage.setItem("vindex:subtitle-style", JSON.stringify(s));
    } catch {
      /* egal */
    }
  };
  // Eigenes Overlay: aktiver Track läuft auf "hidden", wir lesen activeCues selbst.
  const [cueText, setCueText] = createSignal("");
  const renderActiveCues = () => {
    const v = video;
    if (!v) {
      setCueText("");
      return;
    }
    const tt = v.textTracks;
    let out = "";
    for (let i = 0; i < tt.length; i++) {
      if (tt[i].mode === "disabled") continue;
      const ac = tt[i].activeCues;
      if (!ac || !ac.length) continue;
      const parts: string[] = [];
      for (let j = 0; j < ac.length; j++) {
        const t = (ac[j] as VTTCue).text.replace(/<[^>]+>/g, "");
        if (t) parts.push(t);
      }
      out = parts.join("\n");
      break;
    }
    setCueText(out);
  };
  // cuechange-Listener auf allen aktiven Tracks sicherstellen (idempotent).
  const wireCues = () => {
    const v = video;
    if (!v) return;
    const tt = v.textTracks;
    for (let i = 0; i < tt.length; i++) {
      tt[i].removeEventListener("cuechange", renderActiveCues);
      tt[i].addEventListener("cuechange", renderActiveCues);
    }
    renderActiveCues();
  };
  // Audio-Normalisierung: <video> durch einen DynamicsCompressor routen.
  const [normalize, setNormalizeRaw] = createSignal<boolean>(
    (() => {
      try {
        return localStorage.getItem("vindex:audio-normalize") === "1";
      } catch {
        return false;
      }
    })(),
  );
  const setNormalize = (on: boolean) => {
    setNormalizeRaw(on);
    try {
      localStorage.setItem("vindex:audio-normalize", on ? "1" : "0");
    } catch {
      /* egal */
    }
  };
  const applyNormalize = (on: boolean) => {
    const v = video;
    if (!v) return;
    try {
      if (!audioCtx) audioCtx = new AudioContext();
      // MediaElementSource lässt sich pro Element nur EINMAL erzeugen.
      if (!srcNode) srcNode = audioCtx.createMediaElementSource(v);
      if (!compressor) {
        compressor = audioCtx.createDynamicsCompressor();
        compressor.threshold.value = -24;
        compressor.knee.value = 30;
        compressor.ratio.value = 12;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.25;
      }
    } catch {
      // Zweiter createMediaElementSource-Aufruf wirft InvalidStateError — ignorieren.
      return;
    }
    void audioCtx.resume().catch(() => {});
    // Umschalten durch connect/disconnect (Bypass), nicht neu bauen.
    srcNode.disconnect();
    compressor.disconnect();
    if (on) {
      srcNode.connect(compressor);
      compressor.connect(audioCtx.destination);
    } else {
      srcNode.connect(audioCtx.destination);
    }
  };
  // Untertitel-Delay: verschiebt die Cues des aktiven Tracks (negativ = früher).
  const [subDelay, setSubDelay] = createSignal(0);
  const shiftSubs = (delta: number) => {
    const v = video;
    if (!v) return;
    // Aktiver Track kann "hidden" sein (eigenes Overlay), nicht nur "showing".
    const track = Array.from(v.textTracks).find(
      (t) => t.mode === "showing" || t.mode === "hidden",
    );
    const cues = track?.cues;
    if (!cues) return;
    for (let i = 0; i < cues.length; i++) {
      const c = cues[i] as VTTCue;
      c.startTime = Math.max(0, c.startTime + delta);
      c.endTime = Math.max(c.startTime, c.endTime + delta);
    }
    setSubDelay((d) => Math.round((d + delta) * 10) / 10);
  };
  const screenshot = () => {
    const v = video;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    c.getContext("2d")?.drawImage(v, 0, 0);
    const safe =
      props.playback.title
        .replace(/[^\p{L}\p{N} ._-]/gu, "_")
        .replace(/^\.+/, "")
        .slice(0, 100) || "screenshot";
    const a = document.createElement("a");
    a.download = `${safe}.png`;
    a.href = c.toDataURL("image/png");
    a.click();
  };
  // Externe Untertitel: .vtt direkt, .srt wird zu VTT gewandelt. Als <track> ans <video>.
  let extSubUrl: string | undefined;
  let subInput: HTMLInputElement | undefined;
  const [extSub, setExtSub] = createSignal<string | null>(null);
  const srtToVtt = (s: string): string => {
    const body = s
      .replace(/\r+/g, "")
      .replace(/^\d+\s*$/gm, "") // Nummern-Zeilen entfernen
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2"); // Komma → Punkt
    return `WEBVTT\n\n${body.trim()}\n`;
  };
  // .ass/.ssa -> VTT. Nur Textdarstellung, kein libass-Styling (Position/Farben/
  // Fonts aus .ass werden ignoriert). Liest nur den [Events]-Abschnitt.
  const assToVtt = (s: string): string => {
    const lines = s.replace(/\r+/g, "").split("\n");
    let inEvents = false;
    let iStart = 1;
    let iEnd = 2;
    let iText = 9; // Default: Text ist die letzte Format-Spalte
    const cues: string[] = [];
    const toVttTime = (t: string): string => {
      // H:MM:SS.cs (Zentisekunden) -> HH:MM:SS.mmm
      const m = t.trim().match(/(\d+):(\d{2}):(\d{2})[.,](\d{1,2})/);
      if (!m) return "00:00:00.000";
      const h = m[1].padStart(2, "0");
      const cs = (m[4] + "00").slice(0, 2);
      return `${h}:${m[2]}:${m[3]}.${cs}0`;
    };
    for (const raw of lines) {
      const line = raw.trim();
      if (/^\[Events\]/i.test(line)) {
        inEvents = true;
        continue;
      }
      if (/^\[/.test(line)) {
        inEvents = false;
        continue;
      }
      if (!inEvents) continue;
      if (/^Format:/i.test(line)) {
        const cols = line.slice(7).split(",").map((c) => c.trim().toLowerCase());
        const si = cols.indexOf("start");
        const ei = cols.indexOf("end");
        const ti = cols.indexOf("text");
        if (si >= 0) iStart = si;
        if (ei >= 0) iEnd = ei;
        iText = ti >= 0 ? ti : cols.length - 1;
        continue;
      }
      if (!/^Dialogue:/i.test(line)) continue;
      // Erst die Felder vor der Text-Spalte abtrennen, Rest (darf Kommata haben) als Text joinen.
      const parts = line.slice(9).split(",");
      if (parts.length <= iText) continue;
      const start = toVttTime(parts[iStart]);
      const end = toVttTime(parts[iEnd]);
      let txt = parts.slice(iText).join(",");
      txt = txt
        .replace(/\{[^}]*\}/g, "") // Override-Tags entfernen
        .replace(/\\N/gi, "\n")
        .replace(/\\h/gi, " ")
        .trim();
      if (!txt) continue;
      cues.push(`${start} --> ${end}\n${txt}\n`);
    }
    return `WEBVTT\n\n${cues.join("\n")}`;
  };
  const loadSub = async (file: File) => {
    if (!video) return;
    let text = await file.text();
    const name = file.name.toLowerCase();
    if (name.endsWith(".ass") || name.endsWith(".ssa")) {
      text = assToVtt(text);
    } else if (name.endsWith(".srt") || !text.trimStart().startsWith("WEBVTT")) {
      text = srtToVtt(text);
    }
    const blob = new Blob([text], { type: "text/vtt" });
    if (extSubUrl) URL.revokeObjectURL(extSubUrl);
    extSubUrl = URL.createObjectURL(blob);
    video.querySelectorAll("track[data-ext]").forEach((t) => t.remove());
    const tr = document.createElement("track");
    tr.kind = "subtitles";
    tr.label = file.name.replace(/\.[^.]+$/, "");
    tr.default = true;
    tr.src = extSubUrl;
    tr.setAttribute("data-ext", "1");
    video.appendChild(tr);
    setExtSub(tr.label);
    queueMicrotask(() => {
      const tt = video!.textTracks;
      // Ziel-Track auf "hidden" (nicht "showing") — wir rendern selbst im Overlay.
      for (let i = 0; i < tt.length; i++) tt[i].mode = i === tt.length - 1 ? "hidden" : "disabled";
      wireCues();
    });
  };
  const clearSub = () => {
    if (!video) return;
    video.querySelectorAll("track[data-ext]").forEach((t) => t.remove());
    if (extSubUrl) URL.revokeObjectURL(extSubUrl);
    extSubUrl = undefined;
    setExtSub(null);
    setCueText("");
  };
  const onSubFile = (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) void loadSub(f);
    (e.target as HTMLInputElement).value = "";
  };

  const [onTop, setOnTop] = createSignal(false);
  const toggleOnTop = () => {
    const next = !onTop();
    setOnTop(next);
    void setAlwaysOnTop(next).catch(() => {});
  };

  // Bild-in-Bild: echtes Browser-PiP (Windows/macOS) — fehlt es (Linux/webkitgtk),
  // Fallback auf einen Fenster-Mini-Player (klein + immer oben).
  const [mini, setMini] = createSignal(false);
  let prevSize: PhysicalSize | null = null;
  let prevPos: PhysicalPosition | null = null;
  // Aus dem Mini-Player zurück: Größe UND Position wiederherstellen, Vordergrund
  // wie zuvor. Auch beim Schließen des Players aufrufen, damit kein 480×300-Fenster bleibt.
  const leaveMini = async () => {
    const win = getCurrentWindow();
    try {
      if (prevSize) await win.setSize(prevSize);
      if (prevPos) await win.setPosition(prevPos);
      await win.setAlwaysOnTop(onTop());
    } catch {
      /* egal */
    }
    setMini(false);
  };
  const togglePip = async () => {
    const v = video as
      | (HTMLVideoElement & { requestPictureInPicture?: () => Promise<unknown> })
      | undefined;
    if (v && document.pictureInPictureEnabled && v.requestPictureInPicture) {
      try {
        if (document.pictureInPictureElement) await document.exitPictureInPicture();
        else await v.requestPictureInPicture();
        return;
      } catch {
        /* Fallback auf Fenster-Mini-Player */
      }
    }
    const win = getCurrentWindow();
    try {
      if (!mini()) {
        prevSize = await win.innerSize();
        prevPos = await win.outerPosition();
        await win.setAlwaysOnTop(true);
        await win.setSize(new LogicalSize(480, 300));
        await snapBottomRight().catch(() => {});
        setMini(true);
      } else {
        await leaveMini();
      }
    } catch {
      /* egal */
    }
  };
  // A/B-Loop: erst A setzen, dann B; nochmal = löschen.
  const markLoop = () => {
    if (!video) return;
    if (loopA() === null) setLoopA(video.currentTime);
    else if (loopB() === null) setLoopB(Math.max(video.currentTime, loopA()! + 0.1));
    else {
      setLoopA(null);
      setLoopB(null);
    }
  };

  const q = () => props.playback.queue;
  const hasNext = () => {
    const c = q();
    return !!c && c.index >= 0 && c.index + 1 < c.episodes.length;
  };

  const next = async () => {
    const c = q();
    if (!c || c.index + 1 >= c.episodes.length) return;
    const ne = c.episodes[c.index + 1];
    setGoingNext(true);
    try {
      const src = await resolvePlayback(ne.url, c.lang);
      openPlayer({
        title: epLabel(c.showTitle, ne.season, ne.index_in_season),
        url: src.url,
        isHls: src.is_hls,
        queue: { ...c, index: c.index + 1 },
      });
    } catch (e) {
      setErr(t("player.errNext", { err: String(e) }));
      setGoingNext(false);
    }
  };

  const onEnded = () => {
    // Durchgesehen → Fortschritt löschen (nicht mehr „weiterschauen").
    const ref = props.playback.skipRef;
    if (ref) clearProgress(ref.url);
    if (stopAfter()) {
      closePlayer();
      return;
    }
    if (hasNext()) void next();
  };

  // Position regelmäßig (gedrosselt) sichern.
  let lastSave = 0;
  const saveNow = (el: HTMLVideoElement) => {
    const ref = props.playback.skipRef;
    if (!ref || !el.duration || el.currentTime < 5) return;
    const now = Date.now();
    if (now - lastSave < 5000) return;
    lastSave = now;
    saveProgress(ref.url, {
      title: props.playback.title,
      pos: el.currentTime,
      dur: el.duration,
      ts: now,
      season: ref.season,
      episode: ref.episode,
    });
  };

  // Lokalen Timer am gespeicherten Deadline neu bewaffnen (übersteht Remount).
  const armSleep = () => {
    if (sleepHandle) clearTimeout(sleepHandle);
    const s = sleepTimer();
    if (!s) return;
    const rem = s.until - Date.now();
    if (rem <= 0) {
      closePlayer();
      return;
    }
    sleepHandle = window.setTimeout(() => closePlayer(), rem);
  };

  const chooseSleep = (min: number) => {
    setStopAfter(false);
    if (sleepTimer()?.min === min) {
      setSleepTimer(null);
    } else {
      setSleepTimer({ min, until: Date.now() + min * 60 * 1000 });
    }
    armSleep();
  };

  // „Nach dieser Folge": Toggle gewinnt, Sleep-Minuten werden verworfen.
  const toggleStopAfter = () => {
    const on = !stopAfter();
    setSleepTimer(null);
    if (sleepHandle) clearTimeout(sleepHandle);
    setStopAfter(on);
  };

  const keys = (e: KeyboardEvent) => {
    const v = video;
    if (!v) return;
    // Feste Tasten (nicht umbelegbar): Pfeile (±5/±30 s), Ziffern (0–9), Escape.
    switch (e.key) {
      case "ArrowLeft":
        v.currentTime -= e.shiftKey ? 30 : 5;
        return;
      case "ArrowRight":
        v.currentTime += e.shiftKey ? 30 : 5;
        return;
      case "ArrowUp":
        e.preventDefault();
        v.volume = Math.min(1, v.volume + 0.1);
        return;
      case "ArrowDown":
        e.preventDefault();
        v.volume = Math.max(0, v.volume - 0.1);
        return;
      case "Escape":
        closePlayer();
        return;
    }
    if (/^[0-9]$/.test(e.key)) {
      if (v.duration) v.currentTime = (parseInt(e.key, 10) / 10) * v.duration;
      return;
    }
    // Umbelegbare Aktionen.
    switch (actionForKey(e.key)) {
      case "playpause":
        e.preventDefault();
        v.paused ? void v.play() : v.pause();
        break;
      case "back10":
        v.currentTime -= 10;
        break;
      case "fwd10":
        v.currentTime += 10;
        break;
      case "mute":
        v.muted = !v.muted;
        break;
      case "fullscreen":
        if (document.fullscreenElement) void document.exitFullscreen();
        else void v.requestFullscreen().catch(() => {});
        break;
      case "next":
        if (hasNext()) void next();
        break;
      case "skip":
        doSkip();
        break;
      case "pip":
        void togglePip();
        break;
      case "speeddown":
        setSpeed(rate() - 0.25);
        break;
      case "speedup":
        setSpeed(rate() + 0.25);
        break;
      case "frameback":
        frameStep(-1);
        break;
      case "framefwd":
        frameStep(1);
        break;
      case "loop":
        markLoop();
        break;
      case "subback":
        shiftSubs(-0.5);
        break;
      case "subfwd":
        shiftSubs(0.5);
        break;
      case "fit":
        setFitCover(!fitCover());
        break;
    }
  };

  onMount(() => {
    const el = video;
    if (!el) return;
    const src = props.playback.url;

    el.addEventListener("playing", () => setLoading(false));
    el.addEventListener("canplay", () => setLoading(false));
    el.addEventListener("loadeddata", () => setLoading(false));
    el.addEventListener("waiting", () => setLoading(true));
    el.addEventListener("error", () => {
      if (!props.playback.isHls) {
        setLoading(false);
        setErr(t("player.errUnplayable"));
      }
    });
    el.addEventListener("ended", onEnded);
    el.addEventListener("timeupdate", () => {
      // Läuft die Zeit, wird nichts mehr geladen — Spinner sicher ausblenden.
      setLoading(false);
      const ct = el.currentTime;
      const hit = skips().find((s) => ct >= s.start && ct < s.end - 0.3);
      setSkipTarget(
        hit ? { end: hit.end, label: hit.kind === "ed" ? t("player.outro") : t("player.intro") } : null,
      );
      const a = loopA();
      const b = loopB();
      if (a !== null && b !== null && ct >= b) el.currentTime = a;
      saveNow(el);
    });
    // An die zuletzt gesehene Stelle springen (wenn sinnvoll).
    el.addEventListener("loadedmetadata", () => {
      const ref = props.playback.skipRef;
      if (!ref) return;
      const saved = getProgress(ref.url);
      if (saved && saved.pos > 30 && el.duration && saved.pos < el.duration * 0.95) {
        el.currentTime = saved.pos;
      }
    });
    window.addEventListener("keydown", keys);

    // Leisten-Auto-Hide: beim Pausieren einblenden, beim Abspielen Timer starten.
    el.addEventListener("pause", () => {
      setUi(true);
      clearTimeout(hideTimer);
    });
    el.addEventListener("play", poke);
    // Erst bei echter Wiedergabe (User-Geste) den Audio-Graph anlegen (Resume).
    el.addEventListener("play", () => {
      if (normalize()) applyNormalize(true);
    });
    poke();

    // AniSkip-Zeiten holen (still, falls Jikan nicht erreichbar ist).
    const ref = props.playback.skipRef;
    if (ref) {
      aniskip(ref.url, ref.season, ref.episode)
        .then(setSkips)
        .catch(() => setSkips([]));
    }

    // Sleep-Timer nach einem Remount (Auto-Next) mit Restzeit neu bewaffnen.
    armSleep();

    // Fragt die Proxy-URL direkt ab, um den echten Grund zu zeigen (Status + Anfang).
    const probe = async (u: string) => {
      try {
        const r = await fetch(u);
        const body = (await r.text()).slice(0, 200).replace(/\s+/g, " ");
        setErr(`Proxy ${r.status} ${r.statusText} · ${body}`);
      } catch (e) {
        setErr(t("player.errProxyUnreachable", { err: String(e) }));
      }
    };

    void (async () => {
      if (props.playback.isHls) {
        const { default: Hls } = await import("hls.js");
        if (Hls.isSupported()) {
          hls = new Hls({ enableWorker: true, lowLatencyMode: false });
          hls.on(Hls.Events.ERROR, (_e, data) => {
            if (!data.fatal) return;
            setLoading(false);
            setErr(t("player.errPlayback", { type: data.type, details: data.details }));
            void probe(src);
          });
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            setLevels(
              hls!.levels.map((l, i) => ({
                i,
                label: l.height ? `${l.height}p` : `${Math.round((l.bitrate || 0) / 1000)}k`,
              })),
            );
            setCurLevel(hls!.currentLevel);
          });
          hls.on(Hls.Events.LEVEL_SWITCHED, (_e, d) => setCurLevel(d.level));
          hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
            setAudios(
              hls!.audioTracks.map((t, i) => ({ i, label: t.name || t.lang || `Audio ${i + 1}` })),
            );
            setCurAudio(hls!.audioTrack);
          });
          hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => {
            setSubs(
              hls!.subtitleTracks.map((t, i) => ({ i, label: t.name || t.lang || `Sub ${i + 1}` })),
            );
            setCurSub(hls!.subtitleTrack);
          });
          hls.loadSource(src);
          hls.attachMedia(el);
        } else {
          el.src = src;
        }
      } else {
        el.src = src;
      }
      el.play().catch(() => {});
    })();
  });

  onCleanup(() => {
    window.removeEventListener("keydown", keys);
    // Nur den lokalen Timer löschen — das Deadline im Store bleibt und wird nach
    // dem Remount (nächste Folge) neu bewaffnet.
    if (sleepHandle) clearTimeout(sleepHandle);
    clearTimeout(hideTimer);
    if (extSubUrl) URL.revokeObjectURL(extSubUrl);
    // „Immer oben" gilt dem ganzen Fenster — beim Schließen zurücknehmen.
    if (onTop()) void setAlwaysOnTop(false).catch(() => {});
    // Fenster-Mini-Player beim Schließen zurücksetzen (Größe + Position + immer-oben).
    if (mini()) {
      const win = getCurrentWindow();
      if (prevSize) void win.setSize(prevSize).catch(() => {});
      if (prevPos) void win.setPosition(prevPos).catch(() => {});
      void win.setAlwaysOnTop(false).catch(() => {});
    }
    if (hls) hls.destroy();
    // MediaElementSource bindet das <video>; nach close() ist der Graph für
    // dieses Element weg (ein neues <video> beim Auto-Next bekommt eigenen Graph).
    if (audioCtx) void audioCtx.close().catch(() => {});
    audioCtx = undefined;
    srcNode = undefined;
    compressor = undefined;
  });

  return (
    <div
      class="player-overlay"
      ref={overlay}
      role="dialog"
      aria-modal="true"
      aria-label={props.playback.title}
      tabindex="-1"
      classList={{ "cursor-hidden": !ui() }}
      onMouseMove={poke}
    >
      <div class="player-top" classList={{ "chrome-hidden": !ui() }}>
        <button class="chip" onClick={closePlayer}>
          ‹ {t("common.close")}
        </button>
        <span class="player-title">{props.playback.title}</span>

        <div class="player-tools">
          <button class="chip" onClick={() => setSpeed(rate() - 0.25)} aria-label={t("player.slower")}>−</button>
          <span class="sleep-label">{rate().toFixed(2)}×</span>
          <button class="chip" onClick={() => setSpeed(rate() + 0.25)} aria-label={t("player.faster")}>+</button>
          <button
            class="chip"
            classList={{ on: loopA() !== null }}
            onClick={markLoop}
            title={t("player.abLoopTitle")}
          >
            A-B
          </button>
          <button
            class="chip"
            classList={{ on: mini() }}
            onClick={() => void togglePip()}
            title={t("player.pip")}
            aria-label={t("player.pip")}
          >
            PiP
          </button>
          <button
            class="chip"
            classList={{ on: onTop() }}
            onClick={toggleOnTop}
            title={t("player.onTopTitle")}
            aria-label={t("player.onTop")}
          >
            {t("player.onTopShort")}
          </button>
          <button class="chip" onClick={screenshot} title={t("player.screenshot")} aria-label={t("player.screenshot")}>
            {t("player.screenshotShort")}
          </button>
          <button
            class="chip"
            classList={{ on: !!extSub() }}
            onClick={() => (extSub() ? clearSub() : subInput?.click())}
            title={
              extSub() ? t("player.subLoadedTitle", { name: extSub()! }) : t("player.subLoadTitle")
            }
            aria-label={t("player.extSub")}
          >
            {t("player.subShort")}
          </button>
          <input
            ref={subInput}
            type="file"
            accept=".srt,.vtt,.ass,.ssa,text/vtt"
            style={{ display: "none" }}
            onChange={onSubFile}
          />
          <button
            class="chip"
            classList={{ on: menuOpen() }}
            onClick={() => setMenuOpen(!menuOpen())}
            title={t("player.menuTitle")}
            aria-label={t("player.menuTitle")}
          >
            ⚙
          </button>
          <Show when={hasNext()}>
            <button class="chip" disabled={goingNext()} onClick={() => void next()}>
              {goingNext() ? t("player.loadingShort") : t("player.nextEp")}
            </button>
          </Show>
          <div class="sleep">
            <span class="sleep-label">{t("player.sleep")}</span>
            <For each={SLEEP_OPTIONS}>
              {(m) => (
                <button
                  class="chip"
                  classList={{ on: sleepTimer()?.min === m }}
                  onClick={() => chooseSleep(m)}
                >
                  {m}m
                </button>
              )}
            </For>
            <Show when={hasNext()}>
              <button
                class="chip"
                classList={{ on: stopAfter() }}
                onClick={toggleStopAfter}
                title={t("player.stopAfterTitle")}
              >
                {t("player.stopAfter")}
              </button>
            </Show>
          </div>
        </div>
      </div>

      <Show when={menuOpen()}>
        <div class="player-menu">
          <Show when={levels().length > 1}>
            <div class="pm-sec">{t("player.quality")}</div>
            <div class="pm-row">
              <button class="chip" classList={{ on: curLevel() === -1 }} onClick={() => pickLevel(-1)}>
                {t("player.auto")}
              </button>
              <For each={levels()}>
                {(l) => (
                  <button class="chip" classList={{ on: curLevel() === l.i }} onClick={() => pickLevel(l.i)}>
                    {l.label}
                  </button>
                )}
              </For>
            </div>
          </Show>
          <Show when={audios().length > 1}>
            <div class="pm-sec">{t("player.audio")}</div>
            <div class="pm-row">
              <For each={audios()}>
                {(t) => (
                  <button class="chip" classList={{ on: curAudio() === t.i }} onClick={() => pickAudio(t.i)}>
                    {t.label}
                  </button>
                )}
              </For>
            </div>
          </Show>
          <Show when={subs().length > 0}>
            <div class="pm-sec">{t("player.subtitles")}</div>
            <div class="pm-row">
              <button class="chip" classList={{ on: curSub() === -1 }} onClick={() => pickSub(-1)}>
                {t("player.off")}
              </button>
              <For each={subs()}>
                {(t) => (
                  <button class="chip" classList={{ on: curSub() === t.i }} onClick={() => pickSub(t.i)}>
                    {t.label}
                  </button>
                )}
              </For>
            </div>
          </Show>
          <div class="pm-sec">{t("player.picture")}</div>
          <div class="pm-row">
            <button
              class="chip"
              classList={{ on: fitCover() }}
              onClick={() => setFitCover(!fitCover())}
            >
              {fitCover() ? "● " : "○ "}
              {t("player.fillCrop")}
            </button>
            <button class="chip" onClick={() => setBrightness(1)}>
              {t("player.resetBrightness")}
            </button>
          </div>
          <div class="pm-row" style={{ "align-items": "center", gap: "8px" }}>
            <span class="sleep-label">{t("player.brightness")}</span>
            <input
              type="range"
              aria-label={t("player.brightness")}
              min="0.3"
              max="1.8"
              step="0.05"
              value={brightness()}
              onInput={(e) => setBrightness(parseFloat(e.currentTarget.value))}
            />
            <span class="sleep-label">{Math.round(brightness() * 100)}%</span>
          </div>

          <div class="pm-sec">{t("player.subDisplay")}</div>
          <div class="pm-row" style={{ "align-items": "center", gap: "8px" }}>
            <span class="sleep-label">{t("player.size")}</span>
            <input
              type="range"
              aria-label={t("player.size")}
              min="16"
              max="48"
              step="1"
              value={subStyle().size}
              onInput={(e) => setSubStyle({ ...subStyle(), size: parseInt(e.currentTarget.value, 10) })}
            />
            <span class="sleep-label">{subStyle().size}px</span>
          </div>
          <div class="pm-row" style={{ "align-items": "center", gap: "8px" }}>
            <span class="sleep-label">{t("player.color")}</span>
            <input
              type="color"
              aria-label={t("player.color")}
              value={subStyle().color}
              onInput={(e) => setSubStyle({ ...subStyle(), color: e.currentTarget.value })}
            />
            <span class="sleep-label">{t("player.bgOpacity")}</span>
            <input
              type="range"
              aria-label={t("player.bgOpacity")}
              min="0"
              max="0.9"
              step="0.05"
              value={subStyle().bgAlpha}
              onInput={(e) =>
                setSubStyle({ ...subStyle(), bgAlpha: parseFloat(e.currentTarget.value) })
              }
            />
          </div>
          <div class="pm-row" style={{ "align-items": "center", gap: "8px" }}>
            <span class="sleep-label">{t("player.position")}</span>
            <input
              type="range"
              aria-label={t("player.position")}
              min="0"
              max="40"
              step="1"
              value={subStyle().bottom}
              onInput={(e) =>
                setSubStyle({ ...subStyle(), bottom: parseInt(e.currentTarget.value, 10) })
              }
            />
            <span class="sleep-label">{subStyle().bottom}%</span>
          </div>

          <div class="pm-sec">{t("player.sound")}</div>
          <div class="pm-row">
            <button
              class="chip"
              classList={{ on: normalize() }}
              onClick={() => {
                const n = !normalize();
                setNormalize(n);
                applyNormalize(n);
              }}
            >
              {normalize() ? "● " : "○ "}
              {t("player.normalize")}
            </button>
          </div>
        </div>
      </Show>

      <Show when={loading() && !err()}>
        <div class="spinner" style={{ position: "absolute", inset: "0", margin: "auto" }} />
      </Show>

      <Show when={err()}>
        <div class="player-err">{err()}</div>
      </Show>

      <video
        ref={video}
        class="player-video"
        controls
        autoplay
        playsinline
        onWheel={onWheel}
        style={{
          filter: `brightness(${brightness()})`,
          "object-fit": fitCover() ? "cover" : "contain",
        }}
      />

      {/* Eigenes Untertitel-Overlay (ersetzt native ::cue). Hinweis: Im echten
          Browser-PiP ist dieses Overlay unsichtbar — es liegt nicht im <video>. */}
      <Show when={cueText()}>
        <div
          class="sub-overlay"
          style={{
            "--sub-size": subStyle().size + "px",
            "--sub-color": subStyle().color,
            "--sub-bg": "rgba(0,0,0," + subStyle().bgAlpha + ")",
            "--sub-bottom": subStyle().bottom + "%",
          }}
        >
          <For each={cueText().split("\n")}>{(line) => <span>{line}</span>}</For>
        </div>
      </Show>

      <Show when={skipTarget()}>
        {(target) => (
          <button class="skip-btn" onClick={doSkip}>
            {t("player.skip", { label: target().label })} <span class="skip-key">S</span>
          </button>
        )}
      </Show>

      <Show when={subDelay() !== 0}>
        <div class="sub-delay-badge" classList={{ "chrome-hidden": !ui() }}>
          {t("player.subtitle")} {subDelay() > 0 ? "+" : ""}
          {subDelay()}s
        </div>
      </Show>

      <div class="player-hint" classList={{ "chrome-hidden": !ui() }}>
        {t("player.hint")}
      </div>
    </div>
  );
}
