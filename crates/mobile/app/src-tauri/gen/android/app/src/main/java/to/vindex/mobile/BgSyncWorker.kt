package to.vindex.mobile

// Hintergrund-Abo-Prüfung (WorkManager): frischt den Index auf und prüft die Abos über eine
// native Funktion (teilt sich die Rust-Logik mit run_sub_check). Die native Seite arbeitet NUR,
// wenn der Prozess bereits Tauri-initialisiert ist (ndk_context gesetzt) — in einem frischen
// Worker-Prozess ohne Activity wird dort sicher übersprungen (kein fragiles JNI-/TLS-Re-Init).
// So läuft die Prüfung zuverlässig, wenn der App-Prozess warm ist, und crasht sonst nie.

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters

class BgSyncWorker(ctx: Context, params: WorkerParameters) : Worker(ctx, params) {
    override fun doWork(): Result {
        try {
            System.loadLibrary("vindex_mobile_app_lib")
            nativeSync() // -1 = übersprungen (kalter Prozess) oder Fehler; Benachrichtigung macht die native Seite
        } catch (_: Throwable) {
            // Nie fehlschlagen lassen — kein Retry-Sturm, kein Akku-Fresser.
        }
        return Result.success()
    }

    companion object {
        @JvmStatic
        external fun nativeSync(): Int
    }
}
