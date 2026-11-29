//! vindex Android — Phase 0: minimales Gerüst. Beweist, dass die Tauri-Android-Toolchain
//! baut und das Frontend im System-WebView lädt. Der vindex-core-Kern (Scraper/Download)
//! kommt in Phase 1 über die `vindex-desktop`-Facade dazu.

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hallo {name} — vindex Android läuft.")
}

/// Phase-1-Nachweis: ruft eine Funktion der `vindex-desktop`-Facade auf (zwingt den
/// gesamten Kern — vindex-core mit BoringSSL/wreq/rusqlite — in den Android-Build).
#[tauri::command]
fn core_probe() -> String {
    let dir = vindex_desktop::index_dir();
    format!(
        "vindex-core im Android-Build aktiv. Index-Ordner: {}",
        if dir.trim().is_empty() {
            "(noch keiner)"
        } else {
            &dir
        }
    )
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![greet, core_probe])
        .run(tauri::generate_context!())
        .expect("Fehler beim Start der Tauri-App");
}
