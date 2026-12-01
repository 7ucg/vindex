package to.vindex.mobile

// Foreground-Service für Hintergrund-Audio: hält den App-Prozess am Leben, solange eine
// Wiedergabe läuft und „Hintergrund-Audio" aktiv ist, damit ExoPlayer (in der
// PlayerActivity) bei ausgeschaltetem Bildschirm / im Hintergrund weiterspielt, statt vom
// System beendet zu werden. Zeigt eine Tap-bare Notification (zurück zur Wiedergabe).
// Der Player selbst bleibt in der Activity; der Service hält nur den Prozess.

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

class PlaybackService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val title = intent?.getStringExtra("title") ?: "Wiedergabe"
        val flags2 =
            PendingIntent.FLAG_UPDATE_CURRENT or
                (if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0)
        val tap = PendingIntent.getActivity(
            this,
            0,
            Intent(this, PlayerActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            flags2,
        )
        val n: Notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle("vindex — Wiedergabe")
            .setContentText(title)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(tap)
            .build()
        // IMMER zuerst startForeground (auch defensiv), erfüllt den Service-Kontrakt.
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        } else {
            startForeground(NOTIF_ID, n)
        }
        return START_NOT_STICKY
    }

    companion object {
        const val CHANNEL = "vindex_playback"
        const val NOTIF_ID = 44

        private fun ensureChannel(ctx: Context) {
            if (Build.VERSION.SDK_INT >= 26) {
                val mgr = ctx.getSystemService(NotificationManager::class.java)
                if (mgr.getNotificationChannel(CHANNEL) == null) {
                    mgr.createNotificationChannel(
                        NotificationChannel(CHANNEL, "Wiedergabe", NotificationManager.IMPORTANCE_LOW),
                    )
                }
            }
        }

        @JvmStatic
        fun start(ctx: Context, title: String) {
            ensureChannel(ctx)
            val i = Intent(ctx, PlaybackService::class.java).putExtra("title", title)
            try {
                if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
            } catch (_: Throwable) {
            }
        }

        @JvmStatic
        fun stop(ctx: Context) {
            try {
                ctx.stopService(Intent(ctx, PlaybackService::class.java))
            } catch (_: Throwable) {
            }
        }
    }
}
