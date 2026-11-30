package to.vindex.mobile

// Netz-Infos für die Download-Steuerung. `isMetered` meldet, ob die aktive Verbindung
// als kostenpflichtig gilt (Mobilfunk bzw. als getaktet markiertes WLAN) — damit das
// Frontend „nur über WLAN"-Downloads respektieren kann.

import android.content.Context
import android.net.ConnectivityManager

object NetInfo {
    @JvmStatic
    fun isMetered(ctx: Context): Boolean {
        return try {
            val cm = ctx.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            cm.isActiveNetworkMetered
        } catch (_: Throwable) {
            // Unbekannt → als getaktet behandeln (fail-safe: lieber nicht automatisch laden).
            true
        }
    }
}
