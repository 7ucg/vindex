//! vindex Android — Phase 0: minimales Gerüst. Beweist, dass die Tauri-Android-Toolchain
//! baut und das Frontend im System-WebView lädt. Der vindex-core-Kern (Scraper/Download)
//! kommt in Phase 1 über die `vindex-desktop`-Facade dazu.

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hallo {name} — vindex Android (Phase 0) läuft.")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![greet])
        .run(tauri::generate_context!())
        .expect("Fehler beim Start der Tauri-App");
}
