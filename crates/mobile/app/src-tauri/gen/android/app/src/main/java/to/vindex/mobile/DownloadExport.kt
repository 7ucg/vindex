package to.vindex.mobile

// Schiebt eine fertig heruntergeladene Datei aus dem app-privaten Verzeichnis ins
// oeffentliche Movies/vindex (MediaStore, Scoped Storage — kein SAF-Picker noetig).
// Dadurch ist der Download in Dateimanager/Galerie sichtbar. Der Rust-Kern ruft
// toMovies() nach Abschluss; bei Erfolg loescht er die app-private Kopie.

import android.content.ContentValues
import android.content.Context
import android.os.Build
import android.provider.MediaStore
import java.io.File

object DownloadExport {
    @JvmStatic
    fun toMovies(context: Context, srcPath: String, displayName: String): Boolean {
        return try {
            val src = File(srcPath)
            if (!src.exists() || src.length() == 0L) return false
            val resolver = context.contentResolver
            val collection = if (Build.VERSION.SDK_INT >= 29) {
                MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
            } else {
                MediaStore.Video.Media.EXTERNAL_CONTENT_URI
            }
            val values = ContentValues().apply {
                put(MediaStore.Video.Media.DISPLAY_NAME, displayName)
                put(MediaStore.Video.Media.MIME_TYPE, "video/x-matroska")
                if (Build.VERSION.SDK_INT >= 29) {
                    put(MediaStore.Video.Media.RELATIVE_PATH, "Movies/vindex")
                    put(MediaStore.Video.Media.IS_PENDING, 1)
                }
            }
            val uri = resolver.insert(collection, values) ?: return false
            val ok = resolver.openOutputStream(uri)?.use { out ->
                src.inputStream().use { it.copyTo(out) }
                true
            } ?: false
            if (!ok) {
                resolver.delete(uri, null, null)
                return false
            }
            if (Build.VERSION.SDK_INT >= 29) {
                values.clear()
                values.put(MediaStore.Video.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
            }
            true
        } catch (_: Throwable) {
            false
        }
    }
}
