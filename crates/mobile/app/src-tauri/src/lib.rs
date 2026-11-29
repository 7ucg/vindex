//! vindex Android — Phase 1/2. Der vindex-core-Kern über die `vindex-desktop`-Facade,
//! plus die ersten Browse-Commands fürs mobile Frontend.

use serde::Serialize;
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

/// Kurzbeschreibung eines Titels (für die Detailseite).
#[tauri::command]
async fn title_meta(url: String, backend: tauri::State<'_, Backend>) -> Result<String, String> {
    let m = backend.title_meta(&url).await.map_err(|e| e.to_string())?;
    Ok(m.description.unwrap_or_default())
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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "android")]
    init_android_tls();
    // Stufe 2 (TLS-Impersonate) an: auf Android gibt es kein .env, und mit nacktem reqwest
    // (Stufe 1) blockt die Portal-Anti-Bot. DNS bleibt im Kern fest auf 1.1.1.1.
    vindex_desktop::core::http::set_impersonate(true);
    let backend = Backend::new().expect("Backend-Init fehlgeschlagen");

    tauri::Builder::default()
        .manage(backend)
        .invoke_handler(tauri::generate_handler![
            core_probe, catalog, search, seasons, episodes, title_meta
        ])
        .run(tauri::generate_context!())
        .expect("Fehler beim Start der Tauri-App");
}
