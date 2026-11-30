package to.vindex.mobile

// Kleiner Zugriff auf die App-SharedPreferences (vindex_settings) für Werte, die der
// Rust-Kern lesen muss. Aktuell: der "last_ended"-Marker, den PlayerActivity bei
// Episodenende setzt und das Frontend fürs automatische Weiterspielen abholt.

import android.content.Context

object AppPrefs {
    private const val PREFS = "vindex_settings"

    // Gibt die zuletzt zu Ende gespielte Episode (deren Key) zurück UND löscht den Marker
    // (einmalig konsumieren), "" wenn keiner ansteht.
    @JvmStatic
    fun takeLastEnded(ctx: Context): String {
        val p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val v = p.getString("last_ended", "") ?: ""
        if (v.isNotEmpty()) p.edit().remove("last_ended").apply()
        return v
    }

    // Von PlayerActivity gesetzt, wenn eine Folge durchgelaufen ist.
    @JvmStatic
    fun setLastEnded(ctx: Context, key: String) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString("last_ended", key).apply()
    }
}
