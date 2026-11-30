package to.vindex.mobile

// SAF-Zielordner für Downloads (Privacy-Opt-in): statt ins öffentliche Movies/vindex
// schreibt die App in einen vom Nutzer per ACTION_OPEN_DOCUMENT_TREE gewählten Ordner.
// Die Baum-URI wird mit persistierter Lese-/Schreib-Erlaubnis in den App-Settings
// gemerkt. Alle Methoden sind fail-closed: bei fehlendem/ungültigem Baum liefern sie
// "" bzw. false, der Rust-Kern fällt dann auf den öffentlichen Export zurück.

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import androidx.documentfile.provider.DocumentFile
import java.io.File
import org.json.JSONArray
import org.json.JSONObject

object SafStore {
    private const val PREFS = "vindex_settings"
    private const val KEY = "saf_tree_uri"
    private const val CREATED = "saf_created"
    private const val RW =
        Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION

    private fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    // Wird von MainActivity nach erfolgreicher Ordnerwahl gerufen: Erlaubnis dauerhaft
    // sichern und die Baum-URI merken.
    @JvmStatic
    fun persist(ctx: Context, uri: Uri) {
        try {
            ctx.contentResolver.takePersistableUriPermission(uri, RW)
            prefs(ctx).edit().putString(KEY, uri.toString()).apply()
        } catch (_: Throwable) {
        }
    }

    @JvmStatic
    fun treeUriString(ctx: Context): String = prefs(ctx).getString(KEY, "") ?: ""

    // Baum vergessen und die persistierte Erlaubnis freigeben -> zurück zum öffentlichen
    // Export (Movies/vindex).
    @JvmStatic
    fun clear(ctx: Context) {
        val s = treeUriString(ctx)
        if (s.isNotEmpty()) {
            try {
                ctx.contentResolver.releasePersistableUriPermission(Uri.parse(s), RW)
            } catch (_: Throwable) {
            }
        }
        prefs(ctx).edit().remove(KEY).remove(CREATED).apply()
    }

    // Lesbarer Ordnername für den Settings-Screen ("" = kein Baum gesetzt).
    @JvmStatic
    fun label(ctx: Context): String {
        val s = treeUriString(ctx)
        if (s.isEmpty()) return ""
        return try {
            val uri = Uri.parse(s)
            DocumentFile.fromTreeUri(ctx, uri)?.name
                ?: Uri.decode(DocumentsContract.getTreeDocumentId(uri)) ?: ""
        } catch (_: Throwable) {
            ""
        }
    }

    // Eine fertige app-private Datei in den Baum kopieren. Gibt die content://-URI des
    // Kind-Dokuments zurück ("" bei Fehler/keinem Baum). Überschreibt NUR Dateien, die die
    // App selbst erzeugt hat (Namen in Prefs getrackt) — ein erneuter Download derselben
    // Folge ersetzt die alte, eine fremde gleichnamige Datei im Nutzerordner bleibt
    // unangetastet (SAF vergibt dann automatisch "Name (1)").
    @JvmStatic
    fun export(ctx: Context, srcPath: String, displayName: String, mime: String): String {
        val s = treeUriString(ctx)
        if (s.isEmpty()) return ""
        return try {
            val src = File(srcPath)
            if (!src.exists() || src.length() == 0L) return ""
            val tree = DocumentFile.fromTreeUri(ctx, Uri.parse(s)) ?: return ""
            if (!tree.canWrite()) return ""
            val prefs = prefs(ctx)
            val created = prefs.getStringSet(CREATED, emptySet())?.toMutableSet() ?: mutableSetOf()
            val existing = tree.findFile(displayName)
            if (existing != null && created.contains(displayName)) {
                existing.delete() // nur eigene Datei ersetzen
            }
            val child = tree.createFile(mime, displayName) ?: return ""
            val ok =
                ctx.contentResolver.openOutputStream(child.uri)?.use { out ->
                    src.inputStream().use { it.copyTo(out) }
                    true
                } ?: false
            if (!ok) {
                child.delete()
                return ""
            }
            created.add(child.name ?: displayName)
            prefs.edit().putStringSet(CREATED, created).apply()
            child.uri.toString()
        } catch (_: Throwable) {
            ""
        }
    }

    // Video-Dateien im Baum als JSON `[{name, uri}]` (für den Bibliothek-Tab).
    @JvmStatic
    fun listJson(ctx: Context): String {
        val arr = JSONArray()
        val s = treeUriString(ctx)
        if (s.isEmpty()) return arr.toString()
        try {
            val tree = DocumentFile.fromTreeUri(ctx, Uri.parse(s)) ?: return arr.toString()
            for (f in tree.listFiles()) {
                if (!f.isFile) continue
                val name = f.name ?: continue
                val mt = f.type ?: ""
                val vid =
                    mt.startsWith("video/") ||
                        name.endsWith(".mkv", true) ||
                        name.endsWith(".mp4", true) ||
                        name.endsWith(".ts", true)
                if (!vid) continue
                arr.put(JSONObject().put("name", name).put("uri", f.uri.toString()).put("size", f.length()))
            }
        } catch (_: Throwable) {
        }
        return arr.toString()
    }

    // SICHERHEIT: Gehört diese content://-URI zu einem Dokument UNTER dem persistierten
    // Baum? Guard für play() — nur so dürfen SAF-URIs aus dem (potenziell kompromittierten)
    // WebView abgespielt werden. Strukturell streng: muss eine echte Tree-Document-URI der
    // Form .../tree/<id>/document/<docId> sein, die Authority UND die Tree-ID müssen mit dem
    // persistierten Baum übereinstimmen (nicht nur die Doc-ID), `..`-Segmente werden hart
    // abgelehnt, und die Doc-ID muss unter der Baum-ID liegen.
    @JvmStatic
    fun isUnderTree(ctx: Context, uriStr: String): Boolean {
        val s = treeUriString(ctx)
        if (s.isEmpty()) return false
        return try {
            val tree = Uri.parse(s)
            val uri = Uri.parse(uriStr)
            if (uri.authority == null || uri.authority != tree.authority) return false
            // Nur echte Tree-Document-URIs: /tree/<id>/document/<docId>.
            val segs = uri.pathSegments
            if (segs.size < 4 || segs[0] != "tree" || segs[2] != "document") return false
            val treeId = DocumentsContract.getTreeDocumentId(tree)
            // Die Tree-ID der URI selbst muss unserem Baum entsprechen.
            if (DocumentsContract.getTreeDocumentId(uri) != treeId) return false
            val docId = DocumentsContract.getDocumentId(uri)
            if (docId.contains("../") || docId.contains("/..") || docId.endsWith("/..")) return false
            docId == treeId || docId.startsWith("$treeId/")
        } catch (_: Throwable) {
            false
        }
    }
}
