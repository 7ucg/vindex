package to.vindex.mobile

// Kleine Benachrichtigung für Nicht-Download-Ereignisse (z. B. neue Folgen abonnierter
// Titel). Eigener Kanal, nicht-laufend, auto-cancel.

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationCompat

object Notify {
    private const val CHANNEL = "vindex_updates"
    private const val NEW_EPISODES_ID = 44

    private fun ensureChannel(ctx: Context) {
        if (Build.VERSION.SDK_INT >= 26) {
            val mgr = ctx.getSystemService(NotificationManager::class.java)
            if (mgr.getNotificationChannel(CHANNEL) == null) {
                mgr.createNotificationChannel(
                    NotificationChannel(CHANNEL, "Neue Folgen", NotificationManager.IMPORTANCE_DEFAULT),
                )
            }
        }
    }

    @JvmStatic
    fun newEpisodes(ctx: Context, text: String) {
        ensureChannel(ctx)
        try {
            val n = NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_notify_more)
                .setContentTitle("Neue Folgen")
                .setContentText(text)
                .setStyle(NotificationCompat.BigTextStyle().bigText(text))
                .setAutoCancel(true)
                .setOngoing(false)
                .build()
            ctx.getSystemService(NotificationManager::class.java).notify(NEW_EPISODES_ID, n)
        } catch (_: Throwable) {
        }
    }
}
