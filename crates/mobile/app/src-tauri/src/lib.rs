//! vindex Android — Phase 1/2. Der vindex-core-Kern über die `vindex-desktop`-Facade,
//! plus die ersten Browse-Commands fürs mobile Frontend.

use serde::{Deserialize, Serialize};
use vindex_desktop::Backend;

#[derive(Serialize)]
struct Hit {
    title: String,
    url: String,
}

#[derive(Serialize)]
struct Ep {
    url: String,
    title: String,
    season: u32,
    episode: u32,
}

/// Lebenszeichen des Kerns (schnell, kein Netz).
#[tauri::command]
fn core_probe() -> String {
    let dir = vindex_desktop::index_dir();
    format!(
        "Kern aktiv. Index: {}",
        if dir.trim().is_empty() {
            "(keiner)"
        } else {
            &dir
        }
    )
}

/// Nur die drei bekannten Portale zulassen — `portal` landet in einem DB-Dateipfad,
/// also kein freier String (Path-Traversal).
fn valid_portal(p: &str) -> bool {
    matches!(p, "aniworld" | "serienstream" | "filmo")
}

/// Katalog eines Portals (aniworld/serienstream/filmo) — aus dem Index, sonst live.
#[tauri::command]
async fn catalog(portal: String, backend: tauri::State<'_, Backend>) -> Result<Vec<Hit>, String> {
    if !valid_portal(&portal) {
        return Err("unbekanntes Portal".into());
    }
    let (hits, _from_index) = backend.catalog(&portal).await.map_err(|e| e.to_string())?;
    Ok(hits
        .into_iter()
        .map(|h| Hit {
            title: h.title,
            url: h.url,
        })
        .collect())
}

/// Titel-Suche über die Portale.
#[tauri::command]
async fn search(keyword: String, backend: tauri::State<'_, Backend>) -> Result<Vec<Hit>, String> {
    let (hits, _from_index) = backend.search(&keyword).await.map_err(|e| e.to_string())?;
    Ok(hits
        .into_iter()
        .map(|h| Hit {
            title: h.title,
            url: h.url,
        })
        .collect())
}

/// Gefilterte/sortierte Titelliste eines Portals (Genre, Jahr, Sprache, Serienstatus,
/// Sortierung) — dieselbe `discover`-Facade wie Desktop: lokaler Index zuerst, Live-
/// Fallback. Leere Strings bzw. `0` = kein Filter. Validierung (Genre-Slug, Sprache,
/// Status, Jahr) macht die Facade.
#[tauri::command]
async fn discover(
    portal: String,
    genre: Option<String>,
    year: Option<u32>,
    language: Option<String>,
    status: Option<String>,
    sort: Option<String>,
    backend: tauri::State<'_, Backend>,
) -> Result<Vec<Hit>, String> {
    if !valid_portal(&portal) {
        return Err("unbekanntes Portal".into());
    }
    let ne = |s: &String| !s.is_empty();
    let (hits, _from_index) = backend
        .discover(
            &portal,
            genre.as_ref().filter(|s| ne(s)).map(|s| s.as_str()),
            year.filter(|y| *y != 0),
            language.as_ref().filter(|s| ne(s)).map(|s| s.as_str()),
            status.as_ref().filter(|s| ne(s)).map(|s| s.as_str()),
            sort.as_ref().filter(|s| ne(s)).map(|s| s.as_str()),
        )
        .await
        .map_err(|e| e.to_string())?;
    Ok(hits
        .into_iter()
        .map(|h| Hit {
            title: h.title,
            url: h.url,
        })
        .collect())
}

/// Gesamtzahl der Folgen eines Titels (über alle Staffeln/Filme, aus dem Index). Für die
/// „neue Folgen"-Erkennung der Merkliste: das Frontend vergleicht mit einem gemerkten Stand.
#[tauri::command]
async fn episode_count(url: String, backend: tauri::State<'_, Backend>) -> Result<u32, String> {
    let seasons = backend.seasons(&url).await.map_err(|e| e.to_string())?;
    let mut total = 0u32;
    for s in seasons {
        let eps = backend.episodes(&url, s).await.map_err(|e| e.to_string())?;
        total += eps.len() as u32;
    }
    Ok(total)
}

/// Abonnements (Merkliste-Titel + Folgen-Stand) nativ speichern — Grundlage für einen
/// späteren Hintergrund-Check (der das Frontend-localStorage nicht lesen kann).
#[tauri::command]
fn set_subscriptions(json: String) -> Result<(), String> {
    if json.len() > 200_000 {
        return Err("subs zu groß".into());
    }
    #[cfg(target_os = "android")]
    {
        let _ = call_app_static(
            "to.vindex.mobile.AppPrefs",
            true,
            "subsSet",
            "(Landroid/content/Context;Ljava/lang/String;)V",
            &[&json],
            AppRet::Void,
        );
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = json;
    }
    Ok(())
}

/// Säubert einen Titel, bevor er in eine System-Notification geht: Steuerzeichen/Zeilen-
/// umbrüche entfernen und auf 80 Zeichen kürzen (Notification-Spoofing verhindern).
fn clean_title_for_notif(s: &str) -> String {
    let cleaned: String = s.chars().filter(|c| !c.is_control()).collect();
    cleaned.trim().chars().take(80).collect()
}

/// Prüft die gespeicherten Abos auf neue Folgen (index-basiert), aktualisiert den
/// Stand und zeigt bei Treffern eine Notification. Gibt die Titel mit neuen Folgen zurück.
#[tauri::command]
async fn run_sub_check(backend: tauri::State<'_, Backend>) -> Result<Vec<String>, String> {
    #[cfg(target_os = "android")]
    {
        sub_check_core(&backend).await
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = backend;
        Ok(vec![])
    }
}

/// Kern der Abo-Prüfung — von `run_sub_check` (Command) und dem Hintergrund-Worker geteilt.
#[cfg(target_os = "android")]
async fn sub_check_core(backend: &Backend) -> Result<Vec<String>, String> {
    let raw = match call_app_static(
        "to.vindex.mobile.AppPrefs",
        true,
        "subsGet",
        "(Landroid/content/Context;)Ljava/lang/String;",
        &[],
        AppRet::Str,
    ) {
        AppOut::Str(s) => s,
        _ => String::new(),
    };
    #[cfg(not(target_os = "android"))]
    let raw = String::new();
    if raw.trim().is_empty() {
        return Ok(vec![]);
    }
    let parsed: serde_json::Value =
        serde_json::from_str(&raw).map_err(|_| "subs ungültig".to_string())?;
    let obj = parsed.as_object().ok_or("subs kein Objekt")?;
    // Erst die Einträge sammeln (kein Borrow über await), dann prüfen.
    let entries: Vec<(String, String, u32)> = obj
        .iter()
        .map(|(url, v)| {
            let title = v
                .get("title")
                .and_then(|t| t.as_str())
                .unwrap_or(url)
                .to_string();
            let baseline = v.get("baseline").and_then(|b| b.as_u64()).unwrap_or(0) as u32;
            (url.clone(), title, baseline)
        })
        .collect();
    let mut new_titles = Vec::new();
    let mut new_map = serde_json::Map::new();
    for (url, title, baseline) in entries {
        let seasons = backend.seasons(&url).await.unwrap_or_default();
        let mut total = 0u32;
        for s in seasons {
            if let Ok(eps) = backend.episodes(&url, s).await {
                total += eps.len() as u32;
            }
        }
        let effective = if total > 0 { total } else { baseline };
        if total > baseline {
            new_titles.push(clean_title_for_notif(&title));
        }
        new_map.insert(
            url,
            serde_json::json!({ "title": title, "baseline": effective }),
        );
    }
    let updated =
        serde_json::to_string(&serde_json::Value::Object(new_map)).unwrap_or_else(|_| raw.clone());
    #[cfg(target_os = "android")]
    {
        let _ = call_app_static(
            "to.vindex.mobile.AppPrefs",
            true,
            "subsSet",
            "(Landroid/content/Context;Ljava/lang/String;)V",
            &[&updated],
            AppRet::Void,
        );
        if !new_titles.is_empty() {
            // Höchstens 5 Titel nennen, Rest als „und N weitere"; Gesamtlänge gedeckelt.
            let shown: Vec<&String> = new_titles.iter().take(5).collect();
            let mut text = shown
                .iter()
                .map(|s| s.as_str())
                .collect::<Vec<_>>()
                .join(", ");
            if new_titles.len() > 5 {
                text.push_str(&format!(" und {} weitere", new_titles.len() - 5));
            }
            let text: String = text.chars().take(200).collect();
            let _ = call_app_static(
                "to.vindex.mobile.Notify",
                true,
                "newEpisodes",
                "(Landroid/content/Context;Ljava/lang/String;)V",
                &[&text],
                AppRet::Void,
            );
        }
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = updated;
    }
    Ok(new_titles)
}

/// Staffeln eines Titels (inkl. „0" für Filme, wie der Kern sie liefert).
#[tauri::command]
async fn seasons(url: String, backend: tauri::State<'_, Backend>) -> Result<Vec<u32>, String> {
    backend.seasons(&url).await.map_err(|e| e.to_string())
}

/// Folgen einer Staffel.
#[tauri::command]
async fn episodes(
    url: String,
    season: u32,
    backend: tauri::State<'_, Backend>,
) -> Result<Vec<Ep>, String> {
    let eps = backend
        .episodes(&url, season)
        .await
        .map_err(|e| e.to_string())?;
    Ok(eps
        .into_iter()
        .map(|e| Ep {
            url: e.url,
            title: e.title,
            season: e.season,
            episode: e.index_in_season,
        })
        .collect())
}

/// Reiche Metadaten eines Titels für die Detailseite.
#[derive(Serialize)]
struct TitleInfo {
    description: String,
    year: Option<String>,
    rating: Option<f32>,
    votes: Option<u32>,
    genres: Vec<String>,
}

/// Metadaten eines Titels (Beschreibung, Jahr, Bewertung, Genres) für die Detailseite.
#[tauri::command]
async fn title_meta(url: String, backend: tauri::State<'_, Backend>) -> Result<TitleInfo, String> {
    let m = backend.title_meta(&url).await.map_err(|e| e.to_string())?;
    Ok(TitleInfo {
        description: m.description.unwrap_or_default(),
        year: m.year,
        rating: m.rating,
        votes: m.votes,
        genres: m.genres,
    })
}

/// Kanonischer Sprach-Label (von `Language::from_str` wieder akzeptiert).
fn lang_label(l: vindex_desktop::core::model::Language) -> &'static str {
    use vindex_desktop::core::model::Language;
    match l {
        Language::GermanDub => "German Dub",
        Language::GermanSub => "German Sub",
        Language::EnglishSub => "English Sub",
        Language::EnglishDub => "English Dub",
    }
}

/// Verfügbare Sprachvarianten eines Titels (für die Sprachauswahl im Detail).
#[tauri::command]
async fn available_languages(
    url: String,
    backend: tauri::State<'_, Backend>,
) -> Result<Vec<String>, String> {
    let langs = backend
        .available_languages(&url)
        .await
        .map_err(|e| e.to_string())?;
    Ok(langs
        .into_iter()
        .map(|l| lang_label(l).to_string())
        .collect())
}

/// Poster eines Titels als `data:`-URI (für das Grid). Die Poster-URL kommt aus dem
/// Index; das Bild wird über den **1.1.1.1-Client** geholt (die Portal-Domain ist
/// system-DNS-blockiert) und als data:-URI zurückgegeben (CSP erlaubt `data:`,
/// umgeht die `<img>`-DNS-Sperre). SSRF: Poster-URL wird validiert, der Client
/// filtert interne IPs. `None`, wenn kein Poster/Download fehlschlägt.
#[tauri::command]
async fn cover(url: String, backend: tauri::State<'_, Backend>) -> Result<Option<String>, String> {
    let Some(poster) = backend.cover(&url).await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    if vindex_desktop::core::http::validate_external_url(&poster).is_err() {
        return Ok(None);
    }
    const CAP: usize = 3_000_000;
    let client = vindex_desktop::core::http::client().map_err(|e| e.to_string())?;
    let mut resp = match client.get(&poster).send().await {
        Ok(r) if r.status().is_success() => r,
        _ => return Ok(None),
    };
    // MIME nie aus der Remote-Response echoen (CSS-/data:-Injektion), sondern auf
    // exakte Literale mappen.
    let ct = match resp
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
    {
        Some(c) if c.starts_with("image/png") => "image/png",
        Some(c) if c.starts_with("image/webp") => "image/webp",
        Some(c) if c.starts_with("image/gif") => "image/gif",
        _ => "image/jpeg",
    };
    if resp.content_length().is_some_and(|l| l > CAP as u64) {
        return Ok(None);
    }
    // Gestreamt mit Early-Abort — nicht erst den ganzen Body puffern.
    let mut buf: Vec<u8> = Vec::new();
    loop {
        match resp.chunk().await {
            Ok(Some(chunk)) => {
                if buf.len() + chunk.len() > CAP {
                    return Ok(None);
                }
                buf.extend_from_slice(&chunk);
            }
            Ok(None) => break,
            Err(_) => return Ok(None),
        }
    }
    if buf.is_empty() {
        return Ok(None);
    }
    use base64::Engine as _;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
    Ok(Some(format!("data:{ct};base64,{b64}")))
}

/// AniSkip-Intervall (Intro/Outro) fürs Frontend/Player.
#[derive(Serialize, Deserialize)]
struct SkipDto {
    start: f64,
    end: f64,
    kind: String,
}

/// AniSkip-Intervalle (Intro/Outro) für eine Episode — über Jikan/MAL aufgelöst.
/// Leere Liste, wenn nichts gefunden wird (oder Jikan nicht erreichbar ist).
#[tauri::command]
async fn aniskip(
    url: String,
    season: u32,
    episode: u32,
    backend: tauri::State<'_, Backend>,
) -> Result<Vec<SkipDto>, String> {
    let skips = backend
        .aniskip(&url, season, episode)
        .await
        .map_err(|e| e.to_string())?;
    Ok(skips
        .into_iter()
        .map(|s| SkipDto {
            start: s.start,
            end: s.end,
            kind: s.kind,
        })
        .collect())
}

/// Aufgelöster Stream (für Player/Download).
#[derive(Serialize)]
struct StreamInfo {
    url: String,
    referer: Option<String>,
    is_hls: bool,
}

/// Löst eine Episoden-/Film-URL zum ersten spielbaren Stream auf — derselbe erprobte
/// Pfad wie `watch`/Download (Hoster-Resolver inkl. Stufe 3). `lang` ist optional
/// (Fallback über die übrigen Sprachen). Android erzwingt ffmpeg-frei: nativer HLS,
/// kein externes ffmpeg-Binary. Der zurückgegebene `referer` muss der Player beim
/// Abruf mitsenden (später über den lokalen Stream-Proxy).
#[tauri::command]
async fn resolve(
    url: String,
    lang: Option<String>,
    backend: tauri::State<'_, Backend>,
) -> Result<StreamInfo, String> {
    use std::str::FromStr;
    use vindex_desktop::core::model::Language;
    let mut ov = vindex_desktop::DownloadOverrides::default();
    ov.native_hls = Some(true);
    ov.no_ffmpeg = Some(true);
    if let Some(l) = lang
        .as_deref()
        .filter(|l| !l.is_empty())
        .and_then(|l| Language::from_str(l).ok())
    {
        ov.language = Some(l);
    }
    let mut prefs = vindex_desktop::prefs_from_settings(&backend.settings(), "stream", &ov);
    vindex_desktop::with_language_fallback(&mut prefs);
    let r = backend
        .resolve_playback(&url, &prefs)
        .await
        .map_err(|e| e.to_string())?;
    Ok(StreamInfo {
        url: r.url,
        referer: r.referer,
        is_hls: r.is_hls,
    })
}

/// Ein wählbarer Hoster einer Episode: Anzeigename + Embed-URL (fürs gezielte Auflösen).
#[derive(Serialize, Clone)]
struct HosterOpt {
    hoster: String,
    embed: String,
}

/// Verfügbare Hoster einer Episode für die gewählte Sprache (Fallback: irgendeine
/// vorhandene Sprache), in Hoster-Präferenz-Reihenfolge. Für den Hoster-Picker im Detail,
/// wenn der Auto-Hoster klemmt oder der Nutzer einen bestimmten will.
#[tauri::command]
async fn episode_hosters(
    url: String,
    lang: Option<String>,
    backend: tauri::State<'_, Backend>,
) -> Result<Vec<HosterOpt>, String> {
    use std::str::FromStr;
    use vindex_desktop::core::model::Language;
    let links = backend.providers(&url).await.map_err(|e| e.to_string())?;
    let want = lang
        .as_deref()
        .filter(|l| !l.is_empty())
        .and_then(|l| Language::from_str(l).ok());
    let map = want
        .and_then(|l| links.by_language.get(&l))
        .or_else(|| links.by_language.values().next());
    let Some(map) = map else {
        return Ok(vec![]);
    };
    let order = backend.settings().effective_hosters();
    let mut out: Vec<HosterOpt> = Vec::new();
    // Zuerst in der Präferenz-Reihenfolge (bester oben), dann der Rest.
    for h in &order {
        if let Some(embed) = map.get(h) {
            out.push(HosterOpt {
                hoster: h.as_str().to_string(),
                embed: embed.clone(),
            });
        }
    }
    for (h, embed) in map {
        if !order.contains(h) {
            out.push(HosterOpt {
                hoster: h.as_str().to_string(),
                embed: embed.clone(),
            });
        }
    }
    Ok(out)
}

/// Löst einen gezielt gewählten Hoster einer Episode zur Stream-URL auf. Die Embed-URL
/// wird NICHT vom Frontend übernommen (SSRF-Schutz), sondern server-seitig aus
/// `providers(url)` neu abgeleitet: `providers` erzwingt `validate_source_url` (nur die
/// unterstützten Portale), und nur ein Embed, das dort zum gewählten Hoster steht, wird
/// aufgelöst. So kann über IPC keine beliebige URL in den Resolver/Stufe-3-WebView
/// geschleust werden. `url` + `hoster` (+ `lang`) sind die einzigen Eingaben.
#[tauri::command]
async fn resolve_hoster(
    url: String,
    hoster: String,
    lang: Option<String>,
    backend: tauri::State<'_, Backend>,
) -> Result<StreamInfo, String> {
    use std::str::FromStr;
    use vindex_desktop::core::model::{Hoster, Language};
    let h =
        Hoster::from_site_name(&hoster).ok_or_else(|| format!("unbekannter Hoster: {hoster}"))?;
    // Embed ausschließlich aus der (quell-validierten) Provider-Map — nie vom Caller.
    let links = backend.providers(&url).await.map_err(|e| e.to_string())?;
    let want = lang
        .as_deref()
        .filter(|l| !l.is_empty())
        .and_then(|l| Language::from_str(l).ok());
    let map = want
        .and_then(|l| links.by_language.get(&l))
        .or_else(|| links.by_language.values().next());
    let embed = map
        .and_then(|m| m.get(&h))
        .ok_or_else(|| "Hoster für diese Folge nicht verfügbar".to_string())?;
    let r = backend
        .resolve_stream(h, embed)
        .await
        .map_err(|e| e.to_string())?;
    Ok(StreamInfo {
        url: r.url,
        referer: r.referer,
        is_hls: r.is_hls,
    })
}

/// Fortschritts-DTO fürs Frontend (einfacher als das Kern-`Progress`-Enum).
#[derive(Serialize, Clone)]
struct DlProgress {
    /// Korreliert das Event mit der Download-Karte im Frontend (parallele Downloads).
    id: String,
    phase: String,
    done: u64,
    total: u64,
    bytes: u64,
}

/// Anzahl gerade laufender Downloads — die Foreground-Notification ist geteilt, bei >1
/// zeigt sie darum „N Downloads" statt des zuletzt sendenden Einzeltitels.
static DL_ACTIVE: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// Prozessweiter, geteilter Bandbreiten-Begrenzer für ALLE Downloads zusammen.
/// „2 MB/s" meint damit die Gesamt-Rate, nicht pro paralleler Download — das ist
/// das, was ein Nutzer erwartet. `0` = unbegrenzt. Die Rate wird bei jedem Download
/// aus der aktuellen Einstellung neu gesetzt (wirkt live, auch auf laufende Läufe).
static GLOBAL_RATE: std::sync::OnceLock<std::sync::Arc<vindex_desktop::RateLimiter>> =
    std::sync::OnceLock::new();

/// Liefert den geteilten globalen Begrenzer und setzt seine Rate (kB/s → Bytes/s;
/// `0`/`None` = unbegrenzt).
fn global_rate(max_kbps: Option<u64>) -> std::sync::Arc<vindex_desktop::RateLimiter> {
    let g = GLOBAL_RATE
        .get_or_init(|| std::sync::Arc::new(vindex_desktop::RateLimiter::new(0)))
        .clone();
    g.set_rate(max_kbps.unwrap_or(0).saturating_mul(1024));
    g
}

/// Macht aus einem Titel einen dateisystem-sicheren Namensteil.
fn sanitize_name(s: &str) -> String {
    let cleaned: String = s
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || matches!(c, ' ' | '-' | '_' | '.' | '(' | ')') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    let out = if trimmed.is_empty() { "video" } else { trimmed };
    out.chars().take(120).collect()
}

/// Startet den Download-Foreground-Service (`DownloadService.start`, hält den Prozess
/// unter Doze wach). Nur der ERSTE aktive Download ruft das — bei Parallelität würde ein
/// zweiter `startForegroundService` sonst `ForegroundServiceDidNotStartInTimeException`
/// riskieren. Android-only.
#[cfg(target_os = "android")]
fn fg_download_start(title: &str, text: &str, max: i32, progress: i32) {
    fg_download_svc(true, title, text, max, progress);
}

/// Aktualisiert nur die (bereits laufende) Download-Notification (`DownloadService.update`,
/// reines `notify`, kein Service-Start). Für Fortschritt und weitere parallele Läufe.
#[cfg(target_os = "android")]
fn fg_download_update(title: &str, text: &str, max: i32, progress: i32) {
    fg_download_svc(false, title, text, max, progress);
}

/// Gemeinsame JNI-Brücke: ruft `DownloadService.start` (Service hochfahren) oder
/// `DownloadService.update` (nur Notification). No-op bei Fehler. Android-only.
#[cfg(target_os = "android")]
fn fg_download_svc(start: bool, title: &str, text: &str, max: i32, progress: i32) {
    use jni::objects::{JClass, JObject, JValue};
    use jni::signature::RuntimeMethodSignature;
    use jni::sys::jobject;
    let ctx = ndk_context::android_context();
    let vm = unsafe { jni::JavaVM::from_raw(ctx.vm().cast()) };
    let raw_ctx = ctx.context();
    let _: Result<(), jni::errors::Error> = vm.attach_current_thread(|env| {
        let context = unsafe { JObject::from_raw(env, raw_ctx.cast()) };
        // Klasse über den App-ClassLoader (Native-Thread hat nur den System-Loader).
        let gcl = RuntimeMethodSignature::from_str("()Ljava/lang/ClassLoader;")?;
        let loader = env
            .call_method(
                &context,
                jni::jni_str!("getClassLoader"),
                gcl.method_signature(),
                &[],
            )?
            .l()?;
        let cname: JObject = env.new_string("to.vindex.mobile.DownloadService")?.into();
        let lc = RuntimeMethodSignature::from_str("(Ljava/lang/String;)Ljava/lang/Class;")?;
        let class_obj = env
            .call_method(
                &loader,
                jni::jni_str!("loadClass"),
                lc.method_signature(),
                &[JValue::Object(&cname)],
            )?
            .l()?;
        let class = unsafe { JClass::from_raw(env, class_obj.as_raw() as jobject) };
        // Bei parallelen Downloads teilen sich alle Läufe diese eine Notification; damit sie
        // nicht wild zwischen Einzeltiteln springt, aggregieren wir ab 2 aktiven zu „N Downloads".
        let n = DL_ACTIVE.load(std::sync::atomic::Ordering::Relaxed);
        let agg = if n > 1 {
            format!("{n} Downloads")
        } else {
            String::new()
        };
        let eff_title = if agg.is_empty() { title } else { agg.as_str() };
        let jtitle: JObject = env.new_string(eff_title)?.into();
        let jtext: JObject = env.new_string(text)?.into();
        let sig = RuntimeMethodSignature::from_str(
            "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;II)V",
        )?;
        let args = [
            JValue::Object(&context),
            JValue::Object(&jtitle),
            JValue::Object(&jtext),
            JValue::Int(max),
            JValue::Int(progress),
        ];
        if start {
            env.call_static_method(
                &class,
                jni::jni_str!("start"),
                sig.method_signature(),
                &args,
            )?;
        } else {
            env.call_static_method(
                &class,
                jni::jni_str!("update"),
                sig.method_signature(),
                &args,
            )?;
        }
        Ok(())
    });
}

/// Stoppt den Download-Foreground-Service (`DownloadService.stop`). Android-only.
#[cfg(target_os = "android")]
fn fg_download_stop() {
    use jni::objects::{JClass, JObject, JValue};
    use jni::signature::RuntimeMethodSignature;
    use jni::sys::jobject;
    let ctx = ndk_context::android_context();
    let vm = unsafe { jni::JavaVM::from_raw(ctx.vm().cast()) };
    let raw_ctx = ctx.context();
    let _: Result<(), jni::errors::Error> = vm.attach_current_thread(|env| {
        let context = unsafe { JObject::from_raw(env, raw_ctx.cast()) };
        let gcl = RuntimeMethodSignature::from_str("()Ljava/lang/ClassLoader;")?;
        let loader = env
            .call_method(
                &context,
                jni::jni_str!("getClassLoader"),
                gcl.method_signature(),
                &[],
            )?
            .l()?;
        let cname: JObject = env.new_string("to.vindex.mobile.DownloadService")?.into();
        let lc = RuntimeMethodSignature::from_str("(Ljava/lang/String;)Ljava/lang/Class;")?;
        let class_obj = env
            .call_method(
                &loader,
                jni::jni_str!("loadClass"),
                lc.method_signature(),
                &[JValue::Object(&cname)],
            )?
            .l()?;
        let class = unsafe { JClass::from_raw(env, class_obj.as_raw() as jobject) };
        let sig = RuntimeMethodSignature::from_str("(Landroid/content/Context;)V")?;
        env.call_static_method(
            &class,
            jni::jni_str!("stop"),
            sig.method_signature(),
            &[JValue::Object(&context)],
        )?;
        Ok(())
    });
}

/// Abschluss-Notification nach erfolgreichem Download (`DownloadService.complete`).
/// `play_uri` = content-URI der Datei (leer = keine „Abspielen"-Aktion).
#[cfg(target_os = "android")]
fn fg_download_complete(text: &str, play_uri: &str) {
    let _ = call_app_static(
        "to.vindex.mobile.DownloadService",
        true,
        "complete",
        "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;)V",
        &[text, play_uri],
        AppRet::Void,
    );
}

/// Exportiert die fertige Datei ins öffentliche `Movies/vindex` (MediaStore,
/// `DownloadExport.toMovies`) und gibt die content-URI zurück (leer bei Fehler). Android-only.
#[cfg(target_os = "android")]
fn export_to_movies(src_path: &str, display_name: &str) -> String {
    match call_app_static(
        "to.vindex.mobile.DownloadExport",
        true,
        "toMovies",
        "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;",
        &[src_path, display_name],
        AppRet::Str,
    ) {
        AppOut::Str(u) => u,
        _ => String::new(),
    }
}

/// Rückgabetyp-Wahl für [`call_app_static`].
#[cfg(target_os = "android")]
#[derive(Clone, Copy)]
enum AppRet {
    Str,
    Bool,
    Void,
}

/// Ergebnis von [`call_app_static`] (bei Fehler der jeweilige Default: "" bzw. false).
#[cfg(target_os = "android")]
enum AppOut {
    Str(String),
    Bool(bool),
}

/// Wie [`call_app_static`], gibt aber `None` zurück, wenn der JNI-Aufruf selbst
/// fehlschlägt (Klasse/Methode/Attach). So lässt sich „Methode lieferte leeren String"
/// von „konnte nicht ausgeführt werden" unterscheiden (nötig für fail-closed-Entscheidungen
/// wie den SAF-vs-öffentlich-Export).
#[cfg(target_os = "android")]
fn call_app_static_opt(
    class: &str,
    ctx: bool,
    method: &str,
    sig: &str,
    str_args: &[&str],
    want: AppRet,
) -> Option<AppOut> {
    use jni::objects::{JClass, JObject, JString, JValue};
    use jni::signature::RuntimeMethodSignature;
    use jni::strings::JNIString;
    use jni::sys::jobject;
    let c = ndk_context::android_context();
    let vm = unsafe { jni::JavaVM::from_raw(c.vm().cast()) };
    let raw_ctx = c.context();
    let res: Result<AppOut, jni::errors::Error> = vm.attach_current_thread(|env| {
        let context = unsafe { JObject::from_raw(env, raw_ctx.cast()) };
        let gcl = RuntimeMethodSignature::from_str("()Ljava/lang/ClassLoader;")?;
        let loader = env
            .call_method(
                &context,
                jni::jni_str!("getClassLoader"),
                gcl.method_signature(),
                &[],
            )?
            .l()?;
        let cname: JObject = env.new_string(class)?.into();
        let lc = RuntimeMethodSignature::from_str("(Ljava/lang/String;)Ljava/lang/Class;")?;
        let class_obj = env
            .call_method(
                &loader,
                jni::jni_str!("loadClass"),
                lc.method_signature(),
                &[JValue::Object(&cname)],
            )?
            .l()?;
        let klass = unsafe { JClass::from_raw(env, class_obj.as_raw() as jobject) };
        let jstrings: Vec<JObject> = str_args
            .iter()
            .map(|s| env.new_string(*s).map(|j| j.into()))
            .collect::<Result<_, _>>()?;
        let mut argv: Vec<JValue> = Vec::new();
        if ctx {
            argv.push(JValue::Object(&context));
        }
        for js in &jstrings {
            argv.push(JValue::Object(js));
        }
        let msig = RuntimeMethodSignature::from_str(sig)?;
        let mname = JNIString::from(method);
        let ret = env.call_static_method(&klass, &*mname, msig.method_signature(), &argv)?;
        Ok(match want {
            AppRet::Str => {
                let obj = ret.l()?;
                let jstr = unsafe { JString::from_raw(env, obj.as_raw() as jobject) };
                AppOut::Str(env.get_string(&jstr).map(Into::into).unwrap_or_default())
            }
            AppRet::Bool => AppOut::Bool(ret.z()?),
            AppRet::Void => AppOut::Bool(true),
        })
    });
    res.ok()
}

/// Ruft eine statische Methode auf der App-Klasse `to.vindex.mobile.<class>` auf. Lädt die
/// Klasse über den App-ClassLoader (frischer tokio-Thread kennt sonst nur den System-Loader
/// → NoClassDefFound). Mit `ctx=true` kommt der Android-`Context` als erstes Argument, dann
/// `str_args` als `String`. `want` wählt den Rückgabetyp; jeder Fehler ⇒ Default ("" / false).
#[cfg(target_os = "android")]
fn call_app_static(
    class: &str,
    ctx: bool,
    method: &str,
    sig: &str,
    str_args: &[&str],
    want: AppRet,
) -> AppOut {
    call_app_static_opt(class, ctx, method, sig, str_args, want).unwrap_or(match want {
        AppRet::Str => AppOut::Str(String::new()),
        AppRet::Bool | AppRet::Void => AppOut::Bool(false),
    })
}

/// Zustand des SAF-Zielordners: `Some(true)` = eigener Ordner gesetzt, `Some(false)` =
/// keiner (öffentlich), `None` = konnte nicht ermittelt werden (JNI-Fehler). Für den
/// Export zählt der Unterschied: bei `None` NICHT öffentlich exportieren (Privacy
/// fail-closed), sondern die Datei app-privat lassen.
#[cfg(target_os = "android")]
fn saf_tree_state() -> Option<bool> {
    match call_app_static_opt(
        "to.vindex.mobile.SafStore",
        true,
        "treeUriString",
        "(Landroid/content/Context;)Ljava/lang/String;",
        &[],
        AppRet::Str,
    ) {
        Some(AppOut::Str(s)) => Some(!s.is_empty()),
        Some(_) => Some(false),
        None => None,
    }
}

/// Ist ein eigener SAF-Zielordner gesetzt? (fürs Listing; bei Unklarheit = false/öffentlich).
#[cfg(target_os = "android")]
fn saf_tree_set() -> bool {
    saf_tree_state().unwrap_or(false)
}

/// Lädt eine Episode/einen Film herunter (derselbe Kern-Pfad wie Desktop:
/// resolve + nativer HLS, ffmpeg-frei). Ziel: eigener SAF-Ordner, falls gesetzt, sonst
/// öffentlich (Movies/vindex). Fortschritt als `download:progress`-Event. Gibt Zielpfad zurück.
#[tauri::command]
async fn download(
    id: String,
    url: String,
    title: String,
    season: u32,
    episode: u32,
    is_film: bool,
    lang: Option<String>,
    max_kbps: Option<u64>,
    app: tauri::AppHandle,
    backend: tauri::State<'_, Backend>,
) -> Result<String, String> {
    use std::str::FromStr;
    use tauri::{Emitter, Manager};
    use vindex_desktop::core::download::{Progress, ProgressSink};
    use vindex_desktop::core::model::Language;
    use vindex_desktop::DownloadControl;

    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("downloads");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    let mut ov = vindex_desktop::DownloadOverrides::default();
    ov.native_hls = Some(true);
    ov.no_ffmpeg = Some(true);
    ov.out_dir = Some(dir);
    if let Some(l) = lang
        .as_deref()
        .filter(|l| !l.is_empty())
        .and_then(|l| Language::from_str(l).ok())
    {
        ov.language = Some(l);
    }
    let marker = if is_film {
        format!("{} Film {:02}", sanitize_name(&title), episode)
    } else {
        format!("{} S{:02}E{:02}", sanitize_name(&title), season, episode)
    };
    let mut prefs =
        vindex_desktop::prefs_from_settings(&backend.settings(), format!("{marker}.mkv"), &ov);
    vindex_desktop::with_language_fallback(&mut prefs);

    let app2 = app.clone();
    // Notification nur bei Phasenwechsel bzw. ~alle 2 % aktualisieren (nicht pro Segment).
    let last_step = std::sync::Arc::new(std::sync::atomic::AtomicI64::new(-1));
    let marker_fg = marker.clone();
    let id_cl = id.clone();
    let sink: ProgressSink = std::sync::Arc::new(move |p: Progress| {
        use std::sync::atomic::Ordering;
        // (phase, done, total, bytes) — die Karte-ID hängen wir unten einmal an.
        let (phase, done, total, bytes): (&str, u64, u64, u64) = match p {
            Progress::Resolving => {
                #[cfg(target_os = "android")]
                fg_download_update(&marker_fg, "Wird aufgelöst …", 0, 0);
                ("resolving", 0, 0, 0)
            }
            Progress::Started { total_segments } => {
                #[cfg(target_os = "android")]
                fg_download_update(&marker_fg, "Lädt …", total_segments.unwrap_or(0) as i32, 0);
                ("started", 0, total_segments.unwrap_or(0) as u64, 0)
            }
            Progress::Segment { done, total, bytes } => {
                // Notification drosseln: nur bei neuem 2-%-Schritt (oder letztem Segment).
                let step = if total > 0 {
                    (done * 50 / total) as i64
                } else {
                    -1
                };
                if step != last_step.swap(step, Ordering::Relaxed) || done == total {
                    #[cfg(target_os = "android")]
                    fg_download_update(
                        &marker_fg,
                        &format!("Lädt … {done}/{total}"),
                        total as i32,
                        done as i32,
                    );
                }
                ("segment", done as u64, total as u64, bytes)
            }
            Progress::Muxing => {
                #[cfg(target_os = "android")]
                fg_download_update(&marker_fg, "Finalisiere …", 0, 0);
                ("muxing", 0, 0, 0)
            }
            Progress::Finished => ("finished", 0, 0, 0),
        };
        let _ = app2.emit(
            "download:progress",
            DlProgress {
                id: id_cl.clone(),
                phase: phase.into(),
                done,
                total,
                bytes,
            },
        );
    });

    // Foreground-Service-Buchführung: der ERSTE aktive Download fährt den Service hoch
    // (startForegroundService), alle weiteren aktualisieren nur die geteilte Notification.
    // So gibt es pro Service-Leben genau einen Start (kein ForegroundService-Timeout-Crash),
    // der Zähler steuert den aggregierten Titel, und gestoppt wird erst beim letzten Lauf.
    use std::sync::atomic::Ordering as DlOrd;
    let _first = DL_ACTIVE.fetch_add(1, DlOrd::SeqCst) == 0;
    #[cfg(target_os = "android")]
    if _first {
        fg_download_start(&marker, "Wird vorbereitet …", 0, 0);
    } else {
        fg_download_update(&marker, "Wird vorbereitet …", 0, 0);
    }
    // Geteilte, globale Bandbreiten-Drossel (0/None = unbegrenzt). Alle parallelen
    // Downloads hängen am selben Begrenzer → die Rate gilt als Gesamt-Budget.
    let ctl = DownloadControl {
        global_rate: Some(global_rate(max_kbps)),
        ..Default::default()
    };
    let result = backend
        .download_controlled(&url, &prefs, ctl, Some(&sink))
        .await;
    let remaining = DL_ACTIVE.fetch_sub(1, DlOrd::SeqCst).saturating_sub(1);
    #[cfg(target_os = "android")]
    if remaining == 0 {
        fg_download_stop();
    }
    #[cfg(not(target_os = "android"))]
    let _ = remaining;
    let path = result.map_err(|e| e.to_string())?;
    // Zielordner-Export: ist ein eigener SAF-Ordner gesetzt, kommt die Datei dort hin
    // (privat, nutzergewählt); sonst ins öffentliche Movies/vindex (sichtbar in
    // Dateimanager/Galerie). Klappt der Export, die app-private Kopie löschen. Die
    // content-URI der Datei wandert danach in die Fertig-Notification („Abspielen").
    #[cfg(target_os = "android")]
    let display = {
        let name = format!("{marker}.mkv");
        let src = path.to_string_lossy().into_owned();
        // (Anzeige-Pfad, content-URI für „Abspielen"; leer = keine Play-Aktion)
        let (disp, play_uri): (String, String) = match saf_tree_state() {
            // Eigener Ordner gesetzt → dorthin (privat, nutzergewählt).
            Some(true) => {
                let uri = match call_app_static(
                    "to.vindex.mobile.SafStore",
                    true,
                    "export",
                    "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Ljava/lang/String;",
                    &[&src, &name, "video/x-matroska"],
                    AppRet::Str,
                ) {
                    AppOut::Str(u) if !u.is_empty() => u,
                    _ => String::new(),
                };
                if !uri.is_empty() {
                    let _ = std::fs::remove_file(&path);
                    (format!("Ordner/{name}"), uri)
                } else {
                    // SAF gesetzt, Export scheiterte → app-private Datei behalten.
                    (src, String::new())
                }
            }
            // Zustand unklar (JNI-Fehler) → NICHT öffentlich exportieren (Privacy
            // fail-closed), Datei app-privat lassen.
            None => (src, String::new()),
            // Definitiv kein eigener Ordner → öffentlich sichtbar (Movies/vindex).
            Some(false) => {
                let uri = export_to_movies(&src, &name);
                if !uri.is_empty() {
                    let _ = std::fs::remove_file(&path);
                    (format!("Movies/vindex/{name}"), uri)
                } else {
                    (src, String::new())
                }
            }
        };
        // Abschluss-Notification mit „Abspielen" (nützlich bei Hintergrund-Downloads).
        fg_download_complete(&marker, &play_uri);
        disp
    };
    #[cfg(not(target_os = "android"))]
    let display = path.to_string_lossy().into_owned();
    Ok(display)
}

/// Listet die exportierten Downloads als JSON-Array `[{name, uri}]`. Quelle je nach
/// Ziel: eigener SAF-Ordner (`SafStore.listJson`) oder öffentlich (`DownloadExport.listJson`,
/// MediaStore Movies/vindex). Für den Bibliothek-Tab.
#[tauri::command]
fn downloads() -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        let class = if saf_tree_set() {
            "to.vindex.mobile.SafStore"
        } else {
            "to.vindex.mobile.DownloadExport"
        };
        return Ok(
            match call_app_static(
                class,
                true,
                "listJson",
                "(Landroid/content/Context;)Ljava/lang/String;",
                &[],
                AppRet::Str,
            ) {
                AppOut::Str(ref s) if !s.is_empty() => s.clone(),
                _ => "[]".into(),
            },
        );
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok("[]".into())
    }
}

/// Episoden-Referenz für die „bereits geladen"-Prüfung.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EpRef {
    season: u32,
    episode: u32,
    is_film: bool,
}

/// Für jede übergebene Folge: liegt die zugehörige Datei schon im Download-Ziel? Nutzt
/// exakt dasselbe Namensschema wie der Download (`sanitize_name` + Marker), damit das
/// Frontend nicht nachsanieren muss. Reihenfolge entspricht der Eingabe.
#[tauri::command]
fn downloaded_flags(title: String, eps: Vec<EpRef>) -> Result<Vec<bool>, String> {
    let listing = downloads()?;
    let names: std::collections::HashSet<String> =
        serde_json::from_str::<serde_json::Value>(&listing)
            .ok()
            .and_then(|v| {
                v.as_array().map(|a| {
                    a.iter()
                        .filter_map(|o| o.get("name").and_then(|n| n.as_str()).map(String::from))
                        .collect()
                })
            })
            .unwrap_or_default();
    let t = sanitize_name(&title);
    Ok(eps
        .into_iter()
        .map(|e| {
            let marker = if e.is_film {
                format!("{t} Film {:02}", e.episode)
            } else {
                format!("{t} S{:02}E{:02}", e.season, e.episode)
            };
            names.contains(&format!("{marker}.mkv"))
        })
        .collect())
}

/// Benennt GENAU EINE heruntergeladene Datei um (vollständige content-URI + neuer
/// Anzeigename inkl. Endung). Streng validiert; der Name darf keinen Pfadseparator
/// enthalten, damit nur umbenannt und nicht verschoben wird.
#[tauri::command]
fn rename_download(uri: String, name: String) -> Result<bool, String> {
    if !uri.starts_with("content://") || uri.len() > 4096 || uri.chars().any(|c| c.is_control()) {
        return Err("ungültige URI".into());
    }
    let name = name.trim();
    if name.is_empty()
        || name.len() > 255
        || name.contains('/')
        || name.contains('\\')
        || name.chars().any(|c| c.is_control())
    {
        return Err("ungültiger Name".into());
    }
    #[cfg(target_os = "android")]
    {
        Ok(matches!(
            call_app_static(
                "to.vindex.mobile.DownloadExport",
                true,
                "renameUri",
                "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;)Z",
                &[&uri, name],
                AppRet::Bool,
            ),
            AppOut::Bool(true)
        ))
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = name;
        Ok(false)
    }
}

/// Löscht GENAU EINE heruntergeladene Datei anhand ihrer vollständigen content-URI
/// (aus dem Bibliothek-Listing). Streng validiert; nie ein breites/tabellen-weites Delete.
#[tauri::command]
fn delete_download(uri: String) -> Result<bool, String> {
    if !uri.starts_with("content://") || uri.len() > 4096 || uri.chars().any(|c| c.is_control()) {
        return Err("ungültige URI".into());
    }
    #[cfg(target_os = "android")]
    {
        Ok(matches!(
            call_app_static(
                "to.vindex.mobile.DownloadExport",
                true,
                "deleteUri",
                "(Landroid/content/Context;Ljava/lang/String;)Z",
                &[&uri],
                AppRet::Bool,
            ),
            AppOut::Bool(true)
        ))
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(false)
    }
}

/// Öffnet den SAF-Ordnerpicker (ACTION_OPEN_DOCUMENT_TREE) für einen eigenen
/// Download-Zielordner. Die Auswahl wird mit persistierter Erlaubnis gemerkt; das
/// Ergebnis danach über `saf_status` abfragen (der Picker ist asynchron).
#[tauri::command]
fn saf_pick() -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        // MainActivity.pickTree() ist statisch und braucht keinen Context.
        let _ = call_app_static(
            "to.vindex.mobile.MainActivity",
            false,
            "pickTree",
            "()V",
            &[],
            AppRet::Void,
        );
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    {
        Err("nur auf Android".into())
    }
}

/// Lesbarer Name des gewählten SAF-Zielordners ("" = öffentlich/kein eigener Ordner).
#[tauri::command]
fn saf_status() -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        Ok(
            match call_app_static(
                "to.vindex.mobile.SafStore",
                true,
                "label",
                "(Landroid/content/Context;)Ljava/lang/String;",
                &[],
                AppRet::Str,
            ) {
                AppOut::Str(s) => s,
                _ => String::new(),
            },
        )
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(String::new())
    }
}

/// Vergisst den SAF-Zielordner und gibt die persistierte Erlaubnis frei → zurück zum
/// öffentlichen Export (Movies/vindex).
#[tauri::command]
fn saf_clear() -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let _ = call_app_static(
            "to.vindex.mobile.SafStore",
            true,
            "clear",
            "(Landroid/content/Context;)V",
            &[],
            AppRet::Void,
        );
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(())
    }
}

/// Öffnet den „Dokument erstellen"-Picker (ACTION_CREATE_DOCUMENT) und schreibt die übergebene
/// Sicherung (JSON) an das vom Nutzer gewählte Ziel — nicht in einen weltlesbaren Ordner. Der
/// Erfolg wird asynchron per fixem `window.__vindexBackupSaved()`-Signal gemeldet. Android-only.
#[tauri::command]
fn backup_export(json: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let _ = call_app_static(
            "to.vindex.mobile.MainActivity",
            false,
            "pickBackupExport",
            "(Ljava/lang/String;)V",
            &[&json],
            AppRet::Void,
        );
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = json;
        Err("nur auf Android".into())
    }
}

/// Öffnet den Datei-Picker (ACTION_OPEN_DOCUMENT) für eine JSON-Sicherung. Der Inhalt wird NICHT
/// per evaluateJavascript injiziert (JS-Injection-Risiko), sondern nativ zwischengespeichert; das
/// Frontend wird per fixem `window.__vindexBackupPending()`-Signal benachrichtigt und holt den
/// Inhalt out-of-band über `backup_take_pending`. Android-only.
#[tauri::command]
fn backup_pick() -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        let _ = call_app_static(
            "to.vindex.mobile.MainActivity",
            false,
            "pickBackup",
            "()V",
            &[],
            AppRet::Void,
        );
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    {
        Err("nur auf Android".into())
    }
}

/// Holt (und löscht) die zuletzt per Datei-Picker gewählte Sicherung (JSON). "" = keine.
/// Out-of-band-Weg statt evaluateJavascript-Injektion.
#[tauri::command]
fn backup_take_pending() -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        Ok(
            match call_app_static(
                "to.vindex.mobile.MainActivity",
                false,
                "takePendingImport",
                "()Ljava/lang/String;",
                &[],
                AppRet::Str,
            ) {
                AppOut::Str(s) => s,
                _ => String::new(),
            },
        )
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(String::new())
    }
}

/// Holt (und löscht) den Key der zuletzt komplett abgespielten Folge. Das Frontend
/// fragt beim Rückkehren aus dem Player, ob automatisch die nächste Folge starten soll.
/// "" = keine Folge zu Ende gelaufen (z. B. manuell verlassen).
#[tauri::command]
fn playback_ended() -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        Ok(
            match call_app_static(
                "to.vindex.mobile.AppPrefs",
                true,
                "takeLastEnded",
                "(Landroid/content/Context;)Ljava/lang/String;",
                &[],
                AppRet::Str,
            ) {
                AppOut::Str(s) => s,
                _ => String::new(),
            },
        )
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(String::new())
    }
}

/// Holt (und löscht) die content-URI einer eben geladenen Datei, die über die
/// „Abspielen"-Notification angetippt wurde. "" = nichts offen. Das Frontend spielt sie
/// beim Vordergrund-Wechsel offline ab.
#[tauri::command]
fn take_pending_play() -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        Ok(
            match call_app_static(
                "to.vindex.mobile.AppPrefs",
                true,
                "takePendingPlay",
                "(Landroid/content/Context;)Ljava/lang/String;",
                &[],
                AppRet::Str,
            ) {
                AppOut::Str(s) => s,
                _ => String::new(),
            },
        )
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok(String::new())
    }
}

/// Ist die aktive Verbindung getaktet (Mobilfunk bzw. als metered markiertes WLAN)?
/// Fürs „nur über WLAN laden" im Frontend. Bei Unklarheit `true` (fail-safe: nicht laden).
#[tauri::command]
fn is_metered() -> bool {
    #[cfg(target_os = "android")]
    {
        matches!(
            call_app_static(
                "to.vindex.mobile.NetInfo",
                true,
                "isMetered",
                "(Landroid/content/Context;)Z",
                &[],
                AppRet::Bool,
            ),
            AppOut::Bool(true)
        )
    }
    #[cfg(not(target_os = "android"))]
    {
        false
    }
}

/// Ist der Akku niedrig (<20 %) UND nicht am Strom? Fürs optionale Pausieren der
/// Download-Queue. Bei Unklarheit `false` (nicht grundlos blockieren).
#[tauri::command]
fn battery_low() -> bool {
    #[cfg(target_os = "android")]
    {
        matches!(
            call_app_static(
                "to.vindex.mobile.BatteryGate",
                true,
                "lowAndUnplugged",
                "(Landroid/content/Context;)Z",
                &[],
                AppRet::Bool,
            ),
            AppOut::Bool(true)
        )
    }
    #[cfg(not(target_os = "android"))]
    {
        false
    }
}

/// Netzwerk-/Datenschutz-Status für die Einstellungen. Nicht hartkodiert, sondern aus
/// dem Kern: DNS ist fest 1.1.1.1 (umgeht ISP-Portal-Sperren, kein System-DNS-Leak),
/// `impersonate` = TLS-Impersonate-Stufe, `stage3` = System-WebView-Stufe gecacht/bereit.
#[derive(Serialize)]
struct NetStatus {
    dns: String,
    impersonate: bool,
    stage3: bool,
}

#[tauri::command]
fn net_status() -> NetStatus {
    #[cfg(target_os = "android")]
    let stage3 = STAGE3_CLASS_PTR.load(std::sync::atomic::Ordering::SeqCst) != 0;
    #[cfg(not(target_os = "android"))]
    let stage3 = false;
    NetStatus {
        dns: "1.1.1.1".into(),
        impersonate: vindex_desktop::core::http::impersonate_enabled(),
        stage3,
    }
}

/// Offene Weiterschauen-Einträge als JSON `[{url, pos}]` (pos = ms), aus den Resume-Prefs
/// (`AppPrefs.resumeListJson`). Das Frontend mischt seine gemerkten Metadaten dazu.
#[tauri::command]
fn resume_list() -> Result<String, String> {
    #[cfg(target_os = "android")]
    {
        Ok(
            match call_app_static(
                "to.vindex.mobile.AppPrefs",
                true,
                "resumeListJson",
                "(Landroid/content/Context;)Ljava/lang/String;",
                &[],
                AppRet::Str,
            ) {
                AppOut::Str(ref s) if !s.is_empty() => s.clone(),
                _ => "[]".into(),
            },
        )
    }
    #[cfg(not(target_os = "android"))]
    {
        Ok("[]".into())
    }
}

/// Entfernt einen einzelnen Resume-Eintrag (Nutzer löscht ihn aus dem Weiterschauen).
#[tauri::command]
fn resume_clear(url: String) -> Result<(), String> {
    if url.is_empty() || url.len() > 2048 || url.chars().any(|c| c.is_control()) {
        return Err("ungültiger Key".into());
    }
    #[cfg(target_os = "android")]
    {
        let _ = call_app_static(
            "to.vindex.mobile.AppPrefs",
            true,
            "clearResume",
            "(Landroid/content/Context;Ljava/lang/String;)V",
            &[&url],
            AppRet::Void,
        );
    }
    Ok(())
}

/// Startet die Wiedergabe der aufgelösten Stream-URL im Media3-Player (`PlayerActivity`).
/// `referer` wird, falls gesetzt, als Header mitgegeben. Launcht eine eigene Activity
/// über `Player.launch` (JNI). Auf Nicht-Android ein No-Op-Fehler.
#[tauri::command]
fn play(
    url: String,
    referer: Option<String>,
    skips: Option<String>,
    episode_key: Option<String>,
    max_height: Option<u32>,
    background_audio: Option<bool>,
) -> Result<(), String> {
    // Defense-in-Depth (play ist ein IPC-Command, auch wenn url/referer aus dem
    // eigenen Resolver kommen): fail-closed parsen und die NORMALISIERTE URL
    // weiterreichen, damit Android-`Uri`/Media3 sie nicht anders deuten als hier
    // geprüft. http(s), kein userinfo, kein interner Host/IP, keine Steuerzeichen.
    // Streams: http(s), fail-closed validiert + normalisiert. Lokale Downloads (content://):
    // Länge/Steuerzeichen immer geprüft; erlaubt ist NUR entweder eine MediaStore-Video-URI
    // strikt der Form content://media/<vol>/video/media/<id>, ODER — bei eigenem SAF-Ordner —
    // eine URI, die der Android-Guard `SafStore.isUnderTree` als Kind des persistierten Baums
    // bestätigt. Keine URL-Normalisierung.
    let url = if url.starts_with("content://") {
        if url.len() > 2048 || url.chars().any(|c| c.is_control()) {
            return Err("ungültige content-URI".into());
        }
        let media_ok = if let Some(rest) = url.strip_prefix("content://media/") {
            let mut p = rest.split('/');
            let vol = p.next().unwrap_or("");
            let a = p.next().unwrap_or("");
            let b = p.next().unwrap_or("");
            let id = p.next().unwrap_or("");
            !vol.is_empty()
                && vol.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
                && a == "video"
                && b == "media"
                && !id.is_empty()
                && id.chars().all(|c| c.is_ascii_digit())
                && p.next().is_none()
        } else {
            false
        };
        #[cfg(target_os = "android")]
        let saf_ok = !media_ok
            && matches!(
                call_app_static(
                    "to.vindex.mobile.SafStore",
                    true,
                    "isUnderTree",
                    "(Landroid/content/Context;Ljava/lang/String;)Z",
                    &[&url],
                    AppRet::Bool,
                ),
                AppOut::Bool(true)
            );
        #[cfg(not(target_os = "android"))]
        let saf_ok = false;
        if !(media_ok || saf_ok) {
            return Err("ungültige content-URI".into());
        }
        url
    } else {
        vindex_desktop::core::http::validate_external_url(&url)
            .map_err(|e| format!("Stream-URL: {e}"))?
    };
    let referer = match referer.as_deref().filter(|r| !r.is_empty()) {
        Some(r) => Some(
            vindex_desktop::core::http::validate_external_url(r)
                .map_err(|e| format!("Referer: {e}"))?,
        ),
        None => None,
    };
    // AniSkip-Intervalle validieren (IPC-Eingabe + aus externem AniSkip): Größe,
    // Anzahl, Wertebereiche; normalisiert re-serialisieren (nur das geht weiter).
    let skips = match skips {
        Some(s) if !s.is_empty() => {
            if s.len() > 4096 {
                return Err("skips zu groß".into());
            }
            let parsed: Vec<SkipDto> =
                serde_json::from_str(&s).map_err(|_| "skips ungültig".to_string())?;
            let clean: Vec<SkipDto> = parsed
                .into_iter()
                .filter(|k| {
                    k.start.is_finite()
                        && k.end.is_finite()
                        && k.start >= 0.0
                        && k.end > k.start
                        && (k.end - k.start) <= 600.0
                        && (k.kind == "op" || k.kind == "ed")
                })
                .take(8)
                .collect();
            if clean.is_empty() {
                None
            } else {
                Some(serde_json::to_string(&clean).map_err(|e| e.to_string())?)
            }
        }
        _ => None,
    };
    // Weiterschauen-Schlüssel: nur als Prefs-Key genutzt, trotzdem begrenzt/sauber.
    let episode_key = episode_key
        .filter(|k| !k.is_empty() && k.len() <= 2048 && !k.chars().any(|c| c.is_control()));
    #[cfg(target_os = "android")]
    {
        use jni::objects::{JClass, JObject, JValue};
        use jni::signature::RuntimeMethodSignature;
        use jni::sys::jobject;
        let ctx = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ctx.vm().cast()) };
        let raw_ctx = ctx.context();
        let res: Result<(), jni::errors::Error> = vm.attach_current_thread(|env| {
            let context = unsafe { JObject::from_raw(env, raw_ctx.cast()) };
            // Player-Klasse über den App-ClassLoader laden (Native-Thread hat nur den
            // System-Loader → sonst NoClassDefFound).
            let gcl = RuntimeMethodSignature::from_str("()Ljava/lang/ClassLoader;")?;
            let loader = env
                .call_method(
                    &context,
                    jni::jni_str!("getClassLoader"),
                    gcl.method_signature(),
                    &[],
                )?
                .l()?;
            let cname: JObject = env.new_string("to.vindex.mobile.Player")?.into();
            let lc = RuntimeMethodSignature::from_str("(Ljava/lang/String;)Ljava/lang/Class;")?;
            let class_obj = env
                .call_method(
                    &loader,
                    jni::jni_str!("loadClass"),
                    lc.method_signature(),
                    &[JValue::Object(&cname)],
                )?
                .l()?;
            let class = unsafe { JClass::from_raw(env, class_obj.as_raw() as jobject) };
            let jurl: JObject = env.new_string(url.as_str())?.into();
            let jref: JObject = match referer.as_deref() {
                Some(r) if !r.is_empty() => env.new_string(r)?.into(),
                _ => JObject::null(),
            };
            // AniSkip-Intervalle als JSON-String (oder null) durchreichen.
            let jskips: JObject = match skips.as_deref() {
                Some(s) if !s.is_empty() => env.new_string(s)?.into(),
                _ => JObject::null(),
            };
            // Stabiler Schlüssel (Episoden-URL) fürs Weiterschauen (oder null).
            let jkey: JObject = match episode_key.as_deref() {
                Some(k) if !k.is_empty() => env.new_string(k)?.into(),
                _ => JObject::null(),
            };
            let sig = RuntimeMethodSignature::from_str(
                "(Landroid/content/Context;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;IZ)V",
            )?;
            env.call_static_method(
                &class,
                jni::jni_str!("launch"),
                sig.method_signature(),
                &[
                    JValue::Object(&context),
                    JValue::Object(&jurl),
                    JValue::Object(&jref),
                    JValue::Object(&jskips),
                    JValue::Object(&jkey),
                    JValue::Int(max_height.unwrap_or(0) as i32),
                    JValue::Bool(background_audio.unwrap_or(false)),
                ],
            )?;
            Ok(())
        });
        return res.map_err(|e| format!("Player-Start: {e:?}"));
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (
            url,
            referer,
            skips,
            episode_key,
            max_height,
            background_audio,
        );
        Err("Player nur auf Android".into())
    }
}

/// Android: rustls-platform-verifier (von reqwest fürs TLS-Cert-Checking genutzt) einmalig
/// mit dem JNI-Context initialisieren — sonst panict jeder HTTPS-Request. JavaVM + Context
/// kommen aus `ndk_context` (von Tauris Android-Glue gesetzt, bevor run() läuft).
#[cfg(target_os = "android")]
fn init_android_tls() {
    let ctx = ndk_context::android_context();
    // JavaVM::from_raw ist in jni 0.22 infallibel; attach_current_thread ist callback-basiert.
    let vm = unsafe { jni::JavaVM::from_raw(ctx.vm().cast()) };
    let raw_ctx = ctx.context();
    let res: Result<(), jni::errors::Error> = vm.attach_current_thread(|env| {
        let context = unsafe { jni::objects::JObject::from_raw(env, raw_ctx.cast()) };
        rustls_platform_verifier::android::init_with_env(env, context)?;
        Ok(())
    });
    match res {
        Ok(()) => eprintln!("VINDEX: rustls-platform-verifier initialisiert"),
        Err(e) => eprintln!("VINDEX: rustls android init Fehler: {e:?}"),
    }
}

/// Roher `jclass`-Pointer der `Stage3WebView`-Klasse (als usize). Ein frisch
/// attachter tokio-Thread hat nur den System-Classloader (→ `NoClassDefFound` für
/// App-Klassen), darum die Klasse einmal in [`run`] (UI-Thread, App-Classloader)
/// finden, als Global-Ref halten (prozessweit geleakt) und nur den Pointer cachen —
/// kein jni-Typ mit 'static, der sonst das Send-Future-Boxing bricht.
#[cfg(target_os = "android")]
static STAGE3_CLASS_PTR: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// Findet `Stage3WebView` über den App-Classloader und cached den rohen jclass-Pointer.
/// Aus [`run`] (UI-Thread) aufzurufen.
#[cfg(target_os = "android")]
fn cache_stage3_class() {
    use jni::objects::{JObject, JValue};
    use jni::signature::RuntimeMethodSignature;
    use std::sync::atomic::Ordering;
    let ctx = ndk_context::android_context();
    let vm = unsafe { jni::JavaVM::from_raw(ctx.vm().cast()) };
    let raw_ctx = ctx.context();
    let res: Result<(), jni::errors::Error> = vm.attach_current_thread(|env| {
        let context = unsafe { JObject::from_raw(env, raw_ctx.cast()) };
        // `FindClass` auf einem attachten Thread trifft nur den System-Classloader
        // (→ NoClassDefFound für App-Klassen — auch run() läuft nicht auf dem App-
        // Loader-Thread). Darum den App-ClassLoader explizit vom Activity-Context
        // holen (Methodenaufruf auf einem globalen Objekt, von jedem Thread gültig)
        // und `loadClass` nutzen.
        let gcl = RuntimeMethodSignature::from_str("()Ljava/lang/ClassLoader;")?;
        let loader = env
            .call_method(
                &context,
                jni::jni_str!("getClassLoader"),
                gcl.method_signature(),
                &[],
            )?
            .l()?;
        // loadClass erwartet die Binär-Notation mit Punkten, nicht Slashes.
        let name: JObject = env.new_string("to.vindex.mobile.Stage3WebView")?.into();
        let lc = RuntimeMethodSignature::from_str("(Ljava/lang/String;)Ljava/lang/Class;")?;
        let class_obj = env
            .call_method(
                &loader,
                jni::jni_str!("loadClass"),
                lc.method_signature(),
                &[JValue::Object(&name)],
            )?
            .l()?;
        // Global-Ref bewusst leaken (into_raw) — lebt prozessweit; nur der Pointer wird
        // gecacht, damit kein 'static-jni-Typ im Future auftaucht.
        let raw = env.new_global_ref(&class_obj)?.into_raw() as usize;
        STAGE3_CLASS_PTR.store(raw, Ordering::SeqCst);
        Ok(())
    });
    match res {
        Ok(()) => eprintln!("VINDEX: Stage3WebView-Klasse gecacht"),
        Err(e) => eprintln!("VINDEX: Stage3-Klasse-Cache Fehler: {e:?}"),
    }
}

/// Leitet den System-WebView über den lokalen 1.1.1.1-CONNECT-Proxy (`127.0.0.1:port`)
/// via `Stage3WebView.setProxy` — sonst scheitert Stufe 3 an den ISP-DNS-Sperren.
#[cfg(target_os = "android")]
fn set_webview_proxy(port: u16) {
    use jni::objects::{JClass, JObject, JValue};
    use jni::signature::RuntimeMethodSignature;
    use jni::sys::jobject;
    use std::sync::atomic::Ordering;
    let class_ptr = STAGE3_CLASS_PTR.load(Ordering::SeqCst);
    if class_ptr == 0 {
        eprintln!("VINDEX: WebView-Proxy ohne gecachte Klasse");
        return;
    }
    let ctx = ndk_context::android_context();
    let vm = unsafe { jni::JavaVM::from_raw(ctx.vm().cast()) };
    let res: Result<(), jni::errors::Error> = vm.attach_current_thread(|env| {
        let class = unsafe { JClass::from_raw(env, class_ptr as jobject) };
        let host: JObject = env.new_string("127.0.0.1")?.into();
        let sig = RuntimeMethodSignature::from_str("(Ljava/lang/String;I)V")?;
        env.call_static_method(
            &class,
            jni::jni_str!("setProxy"),
            sig.method_signature(),
            &[JValue::Object(&host), JValue::Int(port as i32)],
        )?;
        Ok(())
    });
    match res {
        Ok(()) => eprintln!("VINDEX: WebView-Proxy gesetzt (127.0.0.1:{port})"),
        Err(e) => eprintln!("VINDEX: WebView-Proxy Fehler: {e:?}"),
    }
}

/// Anti-Bot Stufe 3 auf Android: statt obscura rendert der System-WebView die
/// Challenge-Seite. Ruft die Kotlin-Seite (`Stage3WebView.fetch`) über JNI, die
/// nach Netz-Ruhe `nativeStage3Result` zurückruft — hier über einen oneshot-Kanal
/// eingesammelt. `mode`: Html (gerendertes HTML) oder FinalUrl (finale URL).
#[cfg(target_os = "android")]
async fn android_stage3(
    url: String,
    mode: vindex_desktop::core::browser::Stage3Mode,
) -> vindex_desktop::core::error::Result<String> {
    use jni::objects::{JClass, JObject, JValue};
    use jni::signature::RuntimeMethodSignature;
    use jni::sys::{jlong, jobject};
    use std::sync::atomic::Ordering;
    use tokio::sync::oneshot;
    use vindex_desktop::core::browser::Stage3Mode;
    use vindex_desktop::core::error::Error;

    let mode_int: i32 = match mode {
        Stage3Mode::Html => 0,
        Stage3Mode::FinalUrl => 1,
    };

    let class_ptr = STAGE3_CLASS_PTR.load(Ordering::SeqCst);
    if class_ptr == 0 {
        return Err(Error::extract(
            "stage3",
            "Stage3WebView-Klasse nicht gecacht",
        ));
    }

    let (tx, rx) = oneshot::channel::<Result<String, String>>();
    let cb_ptr = Box::into_raw(Box::new(tx)) as jlong;

    // Den JNI-Aufruf in einen eigenen Block: die rohen JVM-Pointer (nicht `Send`)
    // müssen VOR dem `.await` unten gedroppt sein, sonst ist das Future nicht Send.
    let call: Result<(), jni::errors::Error> = {
        let ctx = ndk_context::android_context();
        let vm = unsafe { jni::JavaVM::from_raw(ctx.vm().cast()) };
        let raw_ctx = ctx.context();
        vm.attach_current_thread(|env| {
            let context = unsafe { JObject::from_raw(env, raw_ctx.cast()) };
            // Gecachte Klasse (Global-Ref, App-Classloader) aus dem Pointer; kein
            // find_class vom Native-Thread (würde den System-Loader treffen).
            let class = unsafe { JClass::from_raw(env, class_ptr as jobject) };
            let jurl: JObject = env.new_string(url.as_str())?.into();
            // Signatur zur Laufzeit geparst, Methodenname compile-time (jni_str!).
            let sig = RuntimeMethodSignature::from_str(
                "(Landroid/content/Context;Ljava/lang/String;IJ)V",
            )?;
            env.call_static_method(
                &class,
                jni::jni_str!("fetch"),
                sig.method_signature(),
                &[
                    JValue::Object(&context),
                    JValue::Object(&jurl),
                    JValue::Int(mode_int),
                    JValue::Long(cb_ptr),
                ],
            )?;
            Ok(())
        })
    };
    if let Err(e) = call {
        // Kotlin hat nie übernommen → Box selbst zurückholen, kein Leak.
        unsafe {
            drop(Box::from_raw(
                cb_ptr as *mut oneshot::Sender<Result<String, String>>,
            ));
        }
        return Err(Error::extract("stage3", format!("WebView-Aufruf: {e:?}")));
    }

    match tokio::time::timeout(std::time::Duration::from_secs(60), rx).await {
        Ok(Ok(Ok(s))) => Ok(s),
        Ok(Ok(Err(e))) => Err(Error::extract("stage3", e)),
        Ok(Err(_)) => Err(Error::extract("stage3", "WebView-Kanal geschlossen")),
        Err(_) => Err(Error::extract("stage3", "WebView-Timeout")),
    }
}

/// JNI-Rückweg der Kotlin-Seite: reicht das Stufe-3-Ergebnis in den oneshot-Sender.
/// `callback_ptr` ist der Box-Pointer aus [`android_stage3`]; wird hier konsumiert.
#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_to_vindex_mobile_Stage3WebView_nativeStage3Result<'caller>(
    mut unowned_env: jni::EnvUnowned<'caller>,
    _class: jni::objects::JClass<'caller>,
    callback_ptr: jni::sys::jlong,
    ok: jni::sys::jboolean,
    data: jni::objects::JString<'caller>,
) {
    use tokio::sync::oneshot;
    let sender =
        unsafe { Box::from_raw(callback_ptr as *mut oneshot::Sender<Result<String, String>>) };
    unowned_env
        .with_env(|env| -> jni::errors::Result<()> {
            let s: String = String::from(env.get_string(&data)?);
            let result = if ok { Ok(s) } else { Err(s) };
            let _ = sender.send(result);
            Ok(())
        })
        .resolve::<jni::errors::ThrowRuntimeExAndDefault>();
}

/// JNI-Einstieg für den Hintergrund-Worker (WorkManager): frischt den Index auf und prüft die
/// Abos (wie `run_sub_check`, aber ohne UI). Läuft NUR, wenn der Prozess bereits Tauri-
/// initialisiert ist (`ndk_context` gesetzt) — in einem frischen Worker-Prozess ohne Activity
/// wird sicher übersprungen (kein fragiles Re-Init der JNI-/TLS-Brücke, keine Race mit der
/// Activity-Init). Gibt die Zahl der Titel mit neuen Folgen zurück, `-1` = übersprungen/Fehler.
/// Voll defensiv: `catch_unwind` an der FFI-Grenze, nie ein Panic über die Grenze.
#[cfg(target_os = "android")]
#[no_mangle]
pub extern "system" fn Java_to_vindex_mobile_BgSyncWorker_nativeSync<'c>(
    _env: jni::EnvUnowned<'c>,
    _class: jni::objects::JClass<'c>,
) -> jni::sys::jint {
    std::panic::catch_unwind(|| {
        // Nur bei warmem (Tauri-initialisiertem) Prozess arbeiten.
        let c = ndk_context::android_context();
        if c.vm().is_null() || c.context().is_null() {
            return -1;
        }
        let rt = match tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
        {
            Ok(rt) => rt,
            Err(_) => return -1,
        };
        rt.block_on(async {
            // Index auffrischen (Fehler ignorieren — dann gegen den vorhandenen Stand prüfen).
            let _ = fetch_index_update(vindex_desktop::index_dir()).await;
            let backend = match Backend::new() {
                Ok(b) => b,
                Err(_) => return -1,
            };
            match sub_check_core(&backend).await {
                Ok(v) => v.len() as i32,
                Err(_) => -1,
            }
        })
    })
    .unwrap_or(-1)
}

/// Rollierende Index-Daten-Release (täglicher CI-Crawl) — dieselbe wie beim Desktop.
const INDEX_RELEASE_BASE: &str = "https://github.com/7ucg/vindex/releases/download/index";

/// Vergleicht zwei Punkt-getrennte Versionen numerisch: `a > b`?
fn version_gt(a: &str, b: &str) -> bool {
    let pa: Vec<u32> = a.split('.').filter_map(|x| x.trim().parse().ok()).collect();
    let pb: Vec<u32> = b.split('.').filter_map(|x| x.trim().parse().ok()).collect();
    for i in 0..pa.len().max(pb.len()) {
        let x = pa.get(i).copied().unwrap_or(0);
        let y = pb.get(i).copied().unwrap_or(0);
        if x != y {
            return x > y;
        }
    }
    false
}

/// Ergebnis der App-Update-Prüfung gegen die GitHub-Releases.
#[derive(Serialize)]
struct AppUpdate {
    current: String,
    latest: String,
    has_apk: bool,
    url: String,
    newer: bool,
}

/// Prüft die neueste GitHub-Release auf eine neuere App-Version mit Android-APK-Asset.
/// Sideload bleibt primär: die eigentliche Installation läuft über den Browser/Download
/// (`open_url`), nicht über einen In-App-Installer (keine REQUEST_INSTALL_PACKAGES-Berechtigung).
#[tauri::command]
async fn check_app_update() -> Result<AppUpdate, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let client = vindex_desktop::core::http::download_client().map_err(|e| e.to_string())?;
    let body = client
        .get("https://api.github.com/repos/7ucg/vindex/releases/latest")
        .header("User-Agent", "vindex-mobile")
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    let v: serde_json::Value = serde_json::from_str(&body).map_err(|e| e.to_string())?;
    let latest = v
        .get("tag_name")
        .and_then(|t| t.as_str())
        .unwrap_or("")
        .trim_start_matches('v')
        .to_string();
    let html_url = v
        .get("html_url")
        .and_then(|t| t.as_str())
        .unwrap_or("")
        .to_string();
    // Android-APK-Asset suchen (arm64/aarch64 bevorzugt, dann universal, dann irgendein .apk).
    let pick = |want: &str| -> Option<String> {
        v.get("assets")
            .and_then(|a| a.as_array())
            .and_then(|assets| {
                assets.iter().find_map(|a| {
                    let name = a
                        .get("name")
                        .and_then(|n| n.as_str())
                        .unwrap_or("")
                        .to_lowercase();
                    let url = a
                        .get("browser_download_url")
                        .and_then(|u| u.as_str())
                        .unwrap_or("");
                    let matches =
                        name.ends_with(".apk") && (want.is_empty() || name.contains(want));
                    if matches && url.starts_with("https://github.com/7ucg/vindex/") {
                        Some(url.to_string())
                    } else {
                        None
                    }
                })
            })
    };
    let apk = pick("arm64")
        .or_else(|| pick("aarch64"))
        .or_else(|| pick("universal"))
        .or_else(|| pick(""));
    let has_apk = apk.is_some();
    let url = apk.unwrap_or(html_url);
    let newer = version_gt(&latest, &current);
    Ok(AppUpdate {
        current,
        latest,
        has_apk,
        url,
        newer,
    })
}

/// Öffnet eine (auf das eigene Repo beschränkte) Release-URL im Browser. Fürs Sideload-Update.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    if !url.starts_with("https://github.com/7ucg/vindex/")
        || url.len() > 2048
        || url.contains(|c: char| c.is_control())
    {
        return Err("nur eigene Release-URLs".into());
    }
    #[cfg(target_os = "android")]
    {
        let _ = call_app_static(
            "to.vindex.mobile.MainActivity",
            true,
            "openUrl",
            "(Landroid/content/Context;Ljava/lang/String;)V",
            &[&url],
            AppRet::Void,
        );
        Ok(())
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = url;
        Err("nur auf Android".into())
    }
}

/// Status des lokalen Index: Titelzahlen je Portal, `ready` = mindestens eins befüllt.
#[derive(Serialize)]
struct IndexStatus {
    ready: bool,
    aniworld: i64,
    serienstream: i64,
    filmo: i64,
}

/// Titelzahlen des lokalen Index (fürs Settings-Panel + „Index laden?"-Entscheidung).
#[tauri::command]
fn index_status() -> IndexStatus {
    let a = vindex_desktop::index_portal_titles("aniworld").unwrap_or(0);
    let s = vindex_desktop::index_portal_titles("serienstream").unwrap_or(0);
    let f = vindex_desktop::index_portal_titles("filmo").unwrap_or(0);
    IndexStatus {
        ready: a + s + f > 0,
        aniworld: a,
        serienstream: s,
        filmo: f,
    }
}

/// Lädt die neuesten Portal-Snapshots aus der rollierenden `index`-Release und ersetzt den
/// lokalen Index (verifiziert + atomar über `ensure_index_unpacked`). `Ok(true)` = aktualisiert,
/// `Ok(false)` = lokaler Stand schon aktuell. Gestreamt über `resp.chunk()` — nie den ganzen
/// 72-MB-Snapshot in den RAM. Spiegelt die Desktop-Logik (updated.txt-Stempel spart Downloads).
async fn fetch_index_update(dir: String) -> Result<bool, String> {
    if dir.trim().is_empty() {
        return Err("kein lokaler Index-Ordner".into());
    }
    // Großzügiger Download-Client: der 20-s-Gesamt-Timeout des Standard-Clients bricht den
    // 72-MB-serienstream-Snapshot auf mobiler Leitung mitten im Body ab. 1.1.1.1 bleibt.
    let client = vindex_desktop::core::http::download_client().map_err(|e| e.to_string())?;
    // Erst den kleinen Zeitstempel — spart den großen Download, wenn nichts neu ist.
    let remote = client
        .get(format!("{INDEX_RELEASE_BASE}/updated.txt"))
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?
        .trim()
        .to_string();
    let stamp_path = std::path::Path::new(&dir).join("release-updated.txt");
    let local = std::fs::read_to_string(&stamp_path)
        .unwrap_or_default()
        .trim()
        .to_string();
    if !remote.is_empty() && remote == local {
        return Ok(false);
    }
    // Immer in einem frischen Incoming-Ordner arbeiten — nie eine Teil-Datei konsumieren.
    let incoming = format!("{dir}-incoming");
    let _ = std::fs::remove_dir_all(&incoming);
    const MAX_SNAPSHOT: u64 = 300 * 1024 * 1024;
    let applied: Result<bool, String> = async {
        std::fs::create_dir_all(&incoming).map_err(|e| e.to_string())?;
        let mut sizes: [(&str, u64); 3] = [("aniworld", 0), ("serienstream", 0), ("filmo", 0)];
        for (portal, size) in sizes.iter_mut() {
            let mut resp = client
                .get(format!("{INDEX_RELEASE_BASE}/{portal}.db.zst"))
                .send()
                .await
                .map_err(|e| e.to_string())?
                .error_for_status()
                .map_err(|e| e.to_string())?;
            if resp.content_length().is_some_and(|l| l > MAX_SNAPSHOT) {
                return Err(format!("{portal}-Snapshot zu groß"));
            }
            use std::io::Write;
            let mut file = std::fs::File::create(format!("{incoming}/{portal}.db.zst"))
                .map_err(|e| e.to_string())?;
            let mut written: u64 = 0;
            while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
                written += chunk.len() as u64;
                if written > MAX_SNAPSHOT {
                    return Err(format!("{portal}-Snapshot zu groß"));
                }
                file.write_all(&chunk).map_err(|e| e.to_string())?;
            }
            *size = written;
        }
        // Verifiziert + atomar; ein kaputter/fremder Snapshot ersetzt nie eine intakte DB.
        vindex_desktop::ensure_index_unpacked(&incoming, &dir).map_err(|e| e.to_string())?;
        // ensure_unpacked schreibt pro Portal einen `.stamp` (= Quell-Byte-Länge) nur bei
        // erfolgreichem Tausch → „alle drei übernommen" = jeder .stamp passt zur Größe.
        Ok(sizes.iter().all(|(portal, size)| {
            std::fs::read_to_string(format!("{dir}/{portal}.stamp"))
                .ok()
                .and_then(|s| s.trim().parse::<u64>().ok())
                == Some(*size)
        }))
    }
    .await;
    let _ = std::fs::remove_dir_all(&incoming);
    let all_applied = applied?;
    // Release-Stempel erst merken, wenn ALLE drei Portale sauber übernommen wurden.
    if all_applied {
        let _ = std::fs::write(&stamp_path, &remote);
    }
    Ok(all_applied)
}

/// Index auf Knopfdruck (Settings) bzw. beim Start aktualisieren. `true` = neuer Stand geladen.
#[tauri::command]
async fn index_update() -> Result<bool, String> {
    fetch_index_update(vindex_desktop::index_dir()).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "android")]
    init_android_tls();
    // Stufe 2 (TLS-Impersonate) an: auf Android gibt es kein .env, und mit nacktem reqwest
    // (Stufe 1) blockt die Portal-Anti-Bot (aniworld-Umbau 2026-12: CF setzt die plain-
    // Verbindung per TLS-Fingerprint zurück → „error sending request"). WICHTIG: als ENV
    // setzen, nicht nur set_impersonate() — die Facade lädt pro Abfrage frisch Settings,
    // und Settings::load() ruft set_impersonate(ENV VINDEX_IMPERSONATE); ohne das ENV würde
    // der Schalter sofort wieder auf false fallen. DNS bleibt im Kern fest auf 1.1.1.1.
    std::env::set_var("VINDEX_IMPERSONATE", "1");
    vindex_desktop::core::http::set_impersonate(true);
    // Stufe 3 über den System-WebView (obscura gibt es auf Android nicht). Klasse
    // jetzt (UI-Thread, App-Classloader) cachen, sonst findet der tokio-Thread sie nicht.
    #[cfg(target_os = "android")]
    {
        cache_stage3_class();
        // Lokalen 1.1.1.1-CONNECT-Proxy starten und den WebView darüber leiten (sonst
        // scheitert Stufe 3 am System-DNS / den ISP-Portal-Sperren).
        match vindex_desktop::core::browser::start_stage3_proxy() {
            Ok(addr) => set_webview_proxy(addr.port()),
            Err(e) => eprintln!("VINDEX: Stufe-3-Proxy Start-Fehler: {e}"),
        }
        vindex_desktop::core::browser::set_stage3_provider(Some(Box::new(|url, mode| {
            Box::pin(android_stage3(url, mode))
        })));
    }
    let backend = Backend::new().expect("Backend-Init fehlgeschlagen");

    tauri::Builder::default()
        .manage(backend)
        .setup(|app| {
            use tauri::Manager;
            // Index in den App-Datenordner (auf Android beschreibbar) legen und
            // VINDEX_INDEX_DIR darauf setzen — die Facade liest die Variable bei jeder
            // Abfrage frisch, also VOR dem ersten catalog/discover-Call aus dem Frontend.
            if let Ok(base) = app.path().app_data_dir() {
                let dir = base.join("index");
                let _ = std::fs::create_dir_all(&dir);
                let dir_s = dir.to_string_lossy().into_owned();
                if std::env::var("VINDEX_INDEX_DIR")
                    .ok()
                    .filter(|s| !s.trim().is_empty())
                    .is_none()
                {
                    std::env::set_var("VINDEX_INDEX_DIR", &dir_s);
                }
                // Index im Hintergrund seeden/aktualisieren (täglicher Release-Stand).
                // Non-blocking; meldet dem Frontend per Event, wenn ein neuer Stand kam,
                // damit die aktuelle Ansicht (jetzt index-basiert) neu lädt.
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    if let Ok(true) = fetch_index_update(vindex_desktop::index_dir()).await {
                        use tauri::Emitter;
                        let _ = handle.emit("index:updated", ());
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            core_probe,
            catalog,
            search,
            discover,
            available_languages,
            episode_count,
            set_subscriptions,
            run_sub_check,
            seasons,
            episodes,
            title_meta,
            cover,
            resolve,
            aniskip,
            play,
            download,
            downloads,
            downloaded_flags,
            delete_download,
            rename_download,
            saf_pick,
            saf_status,
            saf_clear,
            backup_export,
            backup_pick,
            backup_take_pending,
            check_app_update,
            open_url,
            playback_ended,
            take_pending_play,
            episode_hosters,
            resolve_hoster,
            resume_list,
            resume_clear,
            net_status,
            is_metered,
            battery_low,
            index_status,
            index_update
        ])
        .run(tauri::generate_context!())
        .expect("Fehler beim Start der Tauri-App");
}
