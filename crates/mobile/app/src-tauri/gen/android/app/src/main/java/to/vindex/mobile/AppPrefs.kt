package to.vindex.mobile

// Kleiner Zugriff auf die App-SharedPreferences (vindex_settings) für Werte, die der
// Rust-Kern lesen muss. Aktuell: der "last_ended"-Marker, den PlayerActivity bei
// Episodenende setzt und das Frontend fürs automatische Weiterspielen abholt.

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

object AppPrefs {
    private const val PREFS = "vindex_settings"

    // Alle noch offenen Weiterschauen-Einträge als JSON `[{url, pos}]` (pos = Position in ms).
    // Quelle ist die "vindex_resume"-Prefs, die PlayerActivity pflegt (bei Episodenende
    // entfernt → fertige Folgen tauchen hier nicht auf). Das Frontend reichert pro url mit
    // seinen gemerkten Metadaten (Titel/Label/Poster) an.
    @JvmStatic
    fun resumeListJson(ctx: Context): String {
        val rp = ctx.getSharedPreferences("vindex_resume", Context.MODE_PRIVATE)
        val arr = JSONArray()
        for ((k, v) in rp.all) {
            if (v is Long && v > 0L) {
                arr.put(JSONObject().put("url", k).put("pos", v))
            }
        }
        return arr.toString()
    }

    // Gibt die zuletzt zu Ende gespielte Episode (deren Key) zurück UND löscht den Marker
    // (einmalig konsumieren), "" wenn keiner ansteht.
    @JvmStatic
    fun takeLastEnded(ctx: Context): String {
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val v = p.getString("last_ended", "") ?: ""
        if (v.isNotEmpty()) p.edit().remove("last_ended").apply()
        return v
    }

    // Entfernt einen einzelnen Resume-Eintrag (z. B. wenn der Nutzer ihn aus dem
    // Weiterschauen löscht). Leerer Key = No-op.
    @JvmStatic
    fun clearResume(ctx: Context, key: String) {
        if (key.isEmpty()) return
        ctx.getSharedPreferences("vindex_resume", Context.MODE_PRIVATE).edit().remove(key).apply()
    }

    // Abonnements (Merkliste-Titel + zuletzt gesehener Folgen-Stand) als JSON, damit ein
    // Hintergrund-Check sie lesen kann (Frontend-localStorage ist dort nicht erreichbar).
    @JvmStatic
    fun subsSet(ctx: Context, json: String) {
        ctx.getSharedPreferences("vindex_subs", Context.MODE_PRIVATE).edit().putString("subs", json).apply()
    }

    @JvmStatic
    fun subsGet(ctx: Context): String {
        return ctx.getSharedPreferences("vindex_subs", Context.MODE_PRIVATE).getString("subs", "") ?: ""
    }

    // Von PlayerActivity gesetzt, wenn eine Folge durchgelaufen ist.
    @JvmStatic
    fun setLastEnded(ctx: Context, key: String) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("last_ended", key).apply()
    }

    // „Abspielen" aus der Fertig-Notification: MainActivity legt die content-URI der eben
    // geladenen Datei hier ab, das Frontend holt sie beim Zurückkehren in den Vordergrund
    // (einmalig konsumieren) und spielt offline ab.
    @JvmStatic
    fun setPendingPlay(ctx: Context, uri: String) {
        if (uri.isEmpty()) return
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("pending_play", uri).apply()
    }

    @JvmStatic
    fun takePendingPlay(ctx: Context): String {
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val v = p.getString("pending_play", "") ?: ""
        if (v.isNotEmpty()) p.edit().remove("pending_play").apply()
        return v
    }
}
