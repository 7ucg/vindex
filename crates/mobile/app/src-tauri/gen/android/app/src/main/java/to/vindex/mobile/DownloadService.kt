package to.vindex.mobile

// Foreground-Service, der laufende Downloads unter Doze/Hintergrund am Leben haelt
// und eine Fortschritts-Notification zeigt. Der eigentliche Download laeuft im Rust-
// Kern; dieser Service haelt nur den Prozess wach. Der Kern ruft start()/stop() (JNI)
// und schickt ueber start() zugleich Fortschritts-Updates (re-issued onStartCommand).

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat

class DownloadService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val title = intent?.getStringExtra("title") ?: "Download"
        val text = intent?.getStringExtra("text") ?: "…"
        val max = intent?.getIntExtra("max", 0) ?: 0
        val progress = intent?.getIntExtra("progress", 0) ?: 0
        val indeterminate = max <= 0

        val notification: Notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(if (indeterminate) 0 else max, if (indeterminate) 0 else progress, indeterminate)
            .build()

        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIF_ID, notification)
        }
        return START_NOT_STICKY
    }

    companion object {
        const val CHANNEL = "vindex_downloads"
        const val NOTIF_ID = 42

        private fun ensureChannel(ctx: Context) {
            if (Build.VERSION.SDK_INT >= 26) {
                val mgr = ctx.getSystemService(NotificationManager::class.java)
                if (mgr.getNotificationChannel(CHANNEL) == null) {
                    mgr.createNotificationChannel(
                        NotificationChannel(CHANNEL, "Downloads", NotificationManager.IMPORTANCE_LOW)
                    )
                }
            }
        }

        // Startet den Service bzw. aktualisiert die Notification (gleicher Aufruf).
        @JvmStatic
        fun start(ctx: Context, title: String, text: String, max: Int, progress: Int) {
            ensureChannel(ctx)
            val i = Intent(ctx, DownloadService::class.java)
                .putExtra("title", title)
                .putExtra("text", text)
                .putExtra("max", max)
                .putExtra("progress", progress)
            try {
                if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
            } catch (_: Throwable) {
            }
        }

        const val DONE_ID = 43

        // Nach erfolgreichem Download eine abschließende (nicht-laufende) Notification zeigen —
        // praktisch, wenn der Nutzer die App während des Downloads verlassen hat.
        @JvmStatic
        fun complete(ctx: Context, text: String) {
            ensureChannel(ctx)
            try {
                val n = NotificationCompat.Builder(ctx, CHANNEL)
                    .setSmallIcon(android.R.drawable.stat_sys_download_done)
                    .setContentTitle("Download fertig")
                    .setContentText(text)
                    .setAutoCancel(true)
                    .setOngoing(false)
                    .build()
                ctx.getSystemService(NotificationManager::class.java).notify(DONE_ID, n)
            } catch (_: Throwable) {
            }
        }

        @JvmStatic
        fun stop(ctx: Context) {
            try {
                ctx.stopService(Intent(ctx, DownloadService::class.java))
            } catch (_: Throwable) {
            }
        }
    }
}
