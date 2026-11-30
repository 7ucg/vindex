package to.vindex.mobile

// Foreground-Service, der laufende Downloads unter Doze/Hintergrund am Leben haelt
// und eine Fortschritts-Notification zeigt. Der eigentliche Download laeuft im Rust-
// Kern; dieser Service haelt nur den Prozess wach. Der Kern ruft start()/stop() (JNI)
// und schickt ueber start() zugleich Fortschritts-Updates (re-issued onStartCommand).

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

class DownloadService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val title = intent?.getStringExtra("title") ?: "Download"
        val text = intent?.getStringExtra("text") ?: "…"
        val max = intent?.getIntExtra("max", 0) ?: 0
        val progress = intent?.getIntExtra("progress", 0) ?: 0
        val stopping = intent?.getBooleanExtra("stop", false) ?: false
        val indeterminate = max <= 0

        val notification: Notification = NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_sys_download)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setProgress(if (indeterminate) 0 else max, if (indeterminate) 0 else progress, indeterminate)
            .build()

        // IMMER zuerst startForeground — auch auf dem Stop-Weg. Das erfüllt den
        // startForegroundService()-Kontrakt in jedem Fall (sonst wirft Android
        // ForegroundServiceDidNotStartInTimeException, wenn ein Download so schnell
        // fehlschlägt/fertig ist, dass stop() vor dem ersten startForeground ankommt).
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIF_ID, notification)
        }
        if (stopping) {
            if (Build.VERSION.SDK_INT >= 24) {
                stopForeground(STOP_FOREGROUND_REMOVE)
            } else {
                @Suppress("DEPRECATION")
                stopForeground(true)
            }
            stopSelf()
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

        // Aktualisiert NUR die laufende Notification (kein startForegroundService). Wird von
        // Fortschritts-Updates und weiteren parallelen Downloads genutzt, nachdem der erste
        // Download den Service bereits hochgefahren hat — so gibt es keinen zweiten
        // startForegroundService-Aufruf (der sonst einen Timeout-Crash riskiert).
        @JvmStatic
        fun update(ctx: Context, title: String, text: String, max: Int, progress: Int) {
            ensureChannel(ctx)
            val indeterminate = max <= 0
            try {
                val n = NotificationCompat.Builder(ctx, CHANNEL)
                    .setSmallIcon(android.R.drawable.stat_sys_download)
                    .setContentTitle(title)
                    .setContentText(text)
                    .setOngoing(true)
                    .setOnlyAlertOnce(true)
                    .setProgress(if (indeterminate) 0 else max, if (indeterminate) 0 else progress, indeterminate)
                    .build()
                ctx.getSystemService(NotificationManager::class.java).notify(NOTIF_ID, n)
            } catch (_: Throwable) {
            }
        }

        const val DONE_ID = 43

        // Nach erfolgreichem Download eine abschließende (nicht-laufende) Notification zeigen —
        // praktisch, wenn der Nutzer die App während des Downloads verlassen hat. Ist die
        // content-URI der Datei bekannt (playUri), bekommt die Notification eine
        // „Abspielen"-Aktion + Tap-Intent, der die App öffnet und offline abspielt.
        @JvmStatic
        fun complete(ctx: Context, text: String, playUri: String) {
            ensureChannel(ctx)
            try {
                val b = NotificationCompat.Builder(ctx, CHANNEL)
                    .setSmallIcon(android.R.drawable.stat_sys_download_done)
                    .setContentTitle("Download fertig")
                    .setContentText(text)
                    .setAutoCancel(true)
                    .setOngoing(false)
                if (playUri.isNotEmpty()) {
                    val flags = PendingIntent.FLAG_UPDATE_CURRENT or
                        (if (Build.VERSION.SDK_INT >= 23) PendingIntent.FLAG_IMMUTABLE else 0)
                    val i = Intent(ctx, MainActivity::class.java)
                        .setAction("to.vindex.mobile.PLAY")
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                        .putExtra("play_uri", playUri)
                    val pi = PendingIntent.getActivity(ctx, playUri.hashCode(), i, flags)
                    b.setContentIntent(pi)
                    b.addAction(android.R.drawable.ic_media_play, "Abspielen", pi)
                }
                ctx.getSystemService(NotificationManager::class.java).notify(DONE_ID, b.build())
            } catch (_: Throwable) {
            }
        }

        // Stop läuft BEWUSST durch den Service (nicht stopService): so durchläuft
        // onStartCommand einmal startForeground und erfüllt den Kontrakt, bevor der
        // Service sich selbst wieder beendet. Verhindert den Timeout-Crash bei sehr
        // kurzen Downloads.
        @JvmStatic
        fun stop(ctx: Context) {
            ensureChannel(ctx)
            val i = Intent(ctx, DownloadService::class.java)
                .putExtra("stop", true)
                .putExtra("title", "Download")
                .putExtra("text", "Fertig")
            try {
                if (Build.VERSION.SDK_INT >= 26) ctx.startForegroundService(i) else ctx.startService(i)
            } catch (_: Throwable) {
                // Fallback: direkt beenden.
                try {
                    ctx.stopService(Intent(ctx, DownloadService::class.java))
                } catch (_: Throwable) {
                }
            }
        }
    }
}
