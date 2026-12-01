package to.vindex.mobile

// Schreibt die (Frontend-seitig zusammengestellte) JSON-Sicherung als Datei in den
// öffentlichen Download/vindex-Ordner — ohne SAF-Picker (MediaStore ab Android 10, direkter
// Datei-Zugriff darunter). Import läuft umgekehrt über MainActivity.pickBackup (Picker).

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object BackupStore {
    @JvmStatic
    fun exportJson(ctx: Context, json: String): String {
        return try {
            val ts = SimpleDateFormat("yyyyMMdd-HHmm", Locale.US).format(Date())
            val name = "vindex-backup-$ts.json"
            val rel = "Download/vindex/$name"
            if (Build.VERSION.SDK_INT >= 29) {
                val cv = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, name)
                    put(MediaStore.Downloads.MIME_TYPE, "application/json")
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/vindex")
                }
                val resolver = ctx.contentResolver
                val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv) ?: return ""
                resolver.openOutputStream(uri)?.use { it.write(json.toByteArray(Charsets.UTF_8)) }
                    ?: return ""
                rel
            } else {
                val dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
                val vdir = File(dir, "vindex").apply { mkdirs() }
                File(vdir, name).writeText(json, Charsets.UTF_8)
                rel
            }
        } catch (_: Throwable) {
            ""
        }
    }
}
