package to.vindex.mobile

// Schiebt eine fertig heruntergeladene Datei aus dem app-privaten Verzeichnis ins
// oeffentliche Movies/vindex (MediaStore, Scoped Storage — kein SAF-Picker noetig).
// Dadurch ist der Download in Dateimanager/Galerie sichtbar. Der Rust-Kern ruft
// toMovies() nach Abschluss; bei Erfolg loescht er die app-private Kopie.

import android.content.ContentUris
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.provider.DocumentsContract
import android.provider.MediaStore
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

object DownloadExport {
    // Löscht GENAU EINE Datei anhand ihrer vollständigen content-URI (kein breites Delete):
    // MediaStore-URI (authority "media") per ContentResolver, SAF-Dokument-URI per
    // DocumentsContract. Gibt zurück, ob etwas gelöscht wurde.
    @JvmStatic
    fun deleteUri(context: Context, uriString: String): Boolean {
        return try {
            val uri = Uri.parse(uriString)
            when (uri.authority) {
                "media" -> context.contentResolver.delete(uri, null, null) > 0
                null -> false
                else -> DocumentsContract.deleteDocument(context.contentResolver, uri)
            }
        } catch (_: Throwable) {
            false
        }
    }

    // Benennt GENAU EINE Datei um (vollständige content-URI, kein breiter Treffer):
    // MediaStore per DISPLAY_NAME-Update, SAF-Dokument per renameDocument. `newName` ist der
    // komplette Anzeigename inkl. Endung. Gibt zurück, ob etwas umbenannt wurde.
    @JvmStatic
    fun renameUri(context: Context, uriString: String, newName: String): Boolean {
        if (newName.isBlank() || newName.contains('/')) return false
        return try {
            val uri = Uri.parse(uriString)
            when (uri.authority) {
                "media" -> {
                    val v = ContentValues().apply {
                        put(MediaStore.Video.Media.DISPLAY_NAME, newName)
                    }
                    context.contentResolver.update(uri, v, null, null) > 0
                }
                null -> false
                else -> DocumentsContract.renameDocument(context.contentResolver, uri, newName) != null
            }
        } catch (_: Throwable) {
            false
        }
    }

    // Listet die exportierten Downloads (Movies/vindex) als JSON `[{name, uri}]`.
    // Ohne READ_MEDIA_VIDEO sieht die App ihre EIGENEN MediaStore-Eintraege.
    @JvmStatic
    fun listJson(context: Context): String {
        val arr = JSONArray()
        try {
            val collection = if (Build.VERSION.SDK_INT >= 29) {
                MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL)
            } else {
                MediaStore.Video.Media.EXTERNAL_CONTENT_URI
            }
            val proj = arrayOf(
                MediaStore.Video.Media._ID,
                MediaStore.Video.Media.DISPLAY_NAME,
                MediaStore.Video.Media.SIZE,
            )
            val sel: String?
            val args: Array<String>?
            if (Build.VERSION.SDK_INT >= 29) {
                sel = "${MediaStore.Video.Media.RELATIVE_PATH} LIKE ?"
                args = arrayOf("Movies/vindex/%")
            } else {
                sel = null
                args = null
            }
            context.contentResolver.query(
                collection, proj, sel, args, "${MediaStore.Video.Media.DATE_ADDED} DESC",
            )?.use { c ->
                val idCol = c.getColumnIndexOrThrow(MediaStore.Video.Media._ID)
                val nameCol = c.getColumnIndexOrThrow(MediaStore.Video.Media.DISPLAY_NAME)
                val sizeCol = c.getColumnIndex(MediaStore.Video.Media.SIZE)
                while (c.moveToNext()) {
                    val id = c.getLong(idCol)
                    val name = c.getString(nameCol) ?: continue
                    val size = if (sizeCol >= 0) c.getLong(sizeCol) else 0L
                    val uri = ContentUris.withAppendedId(collection, id)
                    arr.put(JSONObject().put("name", name).put("uri", uri.toString()).put("size", size))
                }
            }
        } catch (_: Throwable) {
        }
        return arr.toString()
    }

    // Kopiert die fertige Datei ins öffentliche Movies/vindex und gibt die content-URI des
    // Eintrags zurück ("" bei Fehler). Die URI dient dem Rust-Kern als Rückgabe UND der
    // „Abspielen"-Aktion der Fertig-Notification.
    @JvmStatic
    fun toMovies(context: Context, srcPath: String, displayName: String): String {
        return try {
            val src = File(srcPath)
            if (!src.exists() || src.length() == 0L) return ""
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
            val uri = resolver.insert(collection, values) ?: return ""
            val ok = resolver.openOutputStream(uri)?.use { out ->
                src.inputStream().use { it.copyTo(out) }
                true
            } ?: false
            if (!ok) {
                resolver.delete(uri, null, null)
                return ""
            }
            if (Build.VERSION.SDK_INT >= 29) {
                values.clear()
                values.put(MediaStore.Video.Media.IS_PENDING, 0)
                resolver.update(uri, values, null, null)
            }
            uri.toString()
        } catch (_: Throwable) {
            ""
        }
    }
}
