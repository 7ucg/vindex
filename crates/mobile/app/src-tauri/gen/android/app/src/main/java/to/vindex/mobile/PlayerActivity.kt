package to.vindex.mobile

// Wiedergabe über Media3/ExoPlayer: spielt die vom Rust-Kern aufgelöste Stream-URL
// (HLS oder MP4). Optionaler Referer-Header + AniSkip-Intervalle (Intro/Outro) kommen
// als Intent-Extra. Die Stream-CDNs lösen per System-DNS auf, daher kein Proxy noetig.

import android.app.PictureInPictureParams
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Rational
import android.view.Gravity
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.annotation.OptIn
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.Player as Mp
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.ContentDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import org.json.JSONArray

@OptIn(UnstableApi::class)
class PlayerActivity : ComponentActivity() {
    private var player: ExoPlayer? = null
    private var episodeKey: String? = null
    private val ui = Handler(Looper.getMainLooper())

    // Für PiP: Bedienelemente in der Mini-Ansicht ausblenden.
    private var playerViewRef: PlayerView? = null
    private var skipBtnRef: Button? = null
    private var sleepBtnRef: Button? = null

    // AniSkip-Intervalle in Millisekunden (start, end, "Intro"/"Outro").
    private data class Skip(val startMs: Long, val endMs: Long, val label: String)

    private val skips = mutableListOf<Skip>()

    // Sleep-Timer: 0 = aus, sonst Minuten bis Pause + Schließen.
    private var sleepMin = 0
    private var sleepRunnable: Runnable? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val url = intent.getStringExtra("url")
        if (url.isNullOrEmpty() ||
            !(url.startsWith("https://") || url.startsWith("http://") || url.startsWith("content://")) ||
            url.any { it.isISOControl() }
        ) {
            finish()
            return
        }
        val referer = intent.getStringExtra("referer")
            ?.takeIf { (it.startsWith("https://") || it.startsWith("http://")) && it.none { c -> c.isISOControl() } }
        parseSkips(intent.getStringExtra("skips"))
        episodeKey = intent.getStringExtra("key")?.takeIf { it.isNotEmpty() }

        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }

        val root = FrameLayout(this)
        val playerView = PlayerView(this)
        playerView.layoutParams = ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
        )
        // CC-Button für Untertitel-/Audiospur-Auswahl; Geschwindigkeit sitzt im
        // Zahnrad-Menü der Default-Controls. Zusätzlich die ±10-s-Spul-Buttons zeigen.
        playerView.setShowSubtitleButton(true)
        playerView.setShowRewindButton(true)
        playerView.setShowFastForwardButton(true)
        root.addView(playerView)

        val skipBtn = Button(this)
        skipBtn.visibility = Button.GONE
        val lp = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
        )
        lp.gravity = Gravity.BOTTOM or Gravity.END
        lp.setMargins(0, 0, dp(24), dp(96))
        root.addView(skipBtn, lp)

        // Sleep-Timer-Button (oben rechts): tippt durch 0/15/30/45/60 min.
        val sleepBtn = Button(this)
        sleepBtn.text = "💤"
        sleepBtn.alpha = 0.75f
        val slp = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
        )
        slp.gravity = Gravity.TOP or Gravity.END
        slp.setMargins(0, dp(16), dp(12), 0)
        root.addView(sleepBtn, slp)
        sleepBtn.setOnClickListener { cycleSleep(sleepBtn) }

        setContentView(root)
        playerViewRef = playerView
        skipBtnRef = skipBtn
        sleepBtnRef = sleepBtn

        val http = DefaultHttpDataSource.Factory()
            .setUserAgent("Mozilla/5.0 (Android) ExoPlayer")
            .setAllowCrossProtocolRedirects(true)
        if (!referer.isNullOrEmpty()) {
            http.setDefaultRequestProperties(mapOf("Referer" to referer))
        }
        // Schema-genau statt DefaultDataSource (der auch file:/asset:/resource: läse):
        // lokale Downloads -> nur ContentDataSource, Streams -> nur HTTP.
        val dataSourceFactory: DataSource.Factory = if (url.startsWith("content://")) {
            DataSource.Factory { ContentDataSource(this) }
        } else {
            http
        }
        val p = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
            // Feinere Spul-Schritte als die 5/15-s-Defaults.
            .setSeekBackIncrementMs(10_000)
            .setSeekForwardIncrementMs(10_000)
            .build()
        // Qualitäts-Begrenzung (0 = Auto/adaptiv): kappt bei HLS die Video-Höhe, spart Daten.
        val maxHeight = intent.getIntExtra("maxHeight", 0)
        if (maxHeight > 0) {
            p.trackSelectionParameters = p.trackSelectionParameters.buildUpon()
                .setMaxVideoSize(Int.MAX_VALUE, maxHeight)
                .build()
        }
        playerView.player = p
        // Folge zu Ende: Resume verwerfen, "last_ended"-Marker setzen (fürs automatische
        // Weiterspielen im Frontend) und den Player schließen -> Rückkehr zur Folgenliste.
        p.addListener(
            object : Mp.Listener {
                override fun onPlaybackStateChanged(state: Int) {
                    if (state == Mp.STATE_ENDED) {
                        episodeKey?.let {
                            resumePrefs().edit().remove(it).apply()
                            AppPrefs.setLastEnded(this@PlayerActivity, it)
                        }
                        finish()
                    }
                }
            },
        )
        p.setMediaItem(MediaItem.fromUri(url))
        p.prepare()
        // Weiterschauen: an die gemerkte Position springen (ab 10 s).
        val resumeMs = episodeKey?.let { resumePrefs().getLong(it, 0L) } ?: 0L
        if (resumeMs > 10_000) p.seekTo(resumeMs)
        p.playWhenReady = true
        player = p

        if (skips.isNotEmpty()) startSkipWatcher(skipBtn)
    }

    // Sleep-Timer weiterschalten: 0→15→30→45→60→0. Bei Ablauf pausieren und schließen.
    private fun cycleSleep(btn: Button) {
        sleepMin = when (sleepMin) {
            0 -> 15
            15 -> 30
            30 -> 45
            45 -> 60
            else -> 0
        }
        sleepRunnable?.let { ui.removeCallbacks(it) }
        if (sleepMin > 0) {
            btn.text = "💤 ${sleepMin}m"
            val r = Runnable {
                player?.pause()
                finish()
            }
            sleepRunnable = r
            ui.postDelayed(r, sleepMin * 60_000L)
        } else {
            btn.text = "💤"
        }
    }

    private fun resumePrefs() = getSharedPreferences("vindex_resume", MODE_PRIVATE)

    // Position pro Folge merken; nahe Anfang/Ende verwerfen (kein sinnvoller Resume).
    private fun saveResume() {
        val pl = player ?: return
        val key = episodeKey ?: return
        val pos = pl.currentPosition
        val dur = pl.duration
        val ed = resumePrefs().edit()
        if (pos > 10_000 && (dur <= 0 || pos < dur - 30_000)) {
            ed.putLong(key, pos)
        } else {
            ed.remove(key)
        }
        ed.apply()
    }

    private fun parseSkips(json: String?) {
        if (json.isNullOrEmpty()) return
        try {
            val arr = JSONArray(json)
            // Defensiv: hoechstens 8 Intervalle, plausible Werte (Rust validiert schon).
            val n = minOf(arr.length(), 8)
            for (i in 0 until n) {
                val o = arr.getJSONObject(i)
                val sSec = o.optDouble("start", -1.0)
                val eSec = o.optDouble("end", -1.0)
                if (sSec.isNaN() || eSec.isNaN() || sSec < 0.0 || eSec <= sSec || (eSec - sSec) > 600.0) continue
                val label = if (o.optString("kind") == "ed") "Outro überspringen" else "Intro überspringen"
                skips.add(Skip((sSec * 1000).toLong(), (eSec * 1000).toLong(), label))
            }
        } catch (_: Throwable) {
        }
    }

    // Prüft ~2x/s, ob die Position in einem Skip-Intervall liegt, und zeigt dann den
    // Button; Tipp springt ans Intervall-Ende.
    private fun startSkipWatcher(btn: Button) {
        val tick = object : Runnable {
            override fun run() {
                val pl = player
                if (pl != null) {
                    val pos = pl.currentPosition
                    val active = skips.firstOrNull { pos in it.startMs until it.endMs }
                    if (active != null) {
                        if (btn.visibility != Button.VISIBLE) {
                            btn.text = active.label
                            btn.visibility = Button.VISIBLE
                        }
                        btn.setOnClickListener {
                            val dur = pl.duration
                            pl.seekTo(if (dur > 0) minOf(active.endMs, dur) else active.endMs)
                        }
                    } else if (btn.visibility == Button.VISIBLE) {
                        btn.visibility = Button.GONE
                    }
                }
                ui.postDelayed(this, 500)
            }
        }
        ui.postDelayed(tick, 500)
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    // Verlässt der Nutzer die App während der Wiedergabe (Home/Recents): Bild-in-Bild.
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        enterPip()
    }

    private fun enterPip() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val p = player ?: return
        if (!p.isPlaying) return
        val vs = p.videoSize
        // PiP erlaubt nur Seitenverhältnisse ~[0.42, 2.39]; sonst auf 16:9 klemmen.
        val ratio =
            if (vs.width > 0 && vs.height > 0 &&
                (vs.width.toFloat() / vs.height.toFloat()) in 0.42f..2.39f
            ) {
                Rational(vs.width, vs.height)
            } else {
                Rational(16, 9)
            }
        try {
            enterPictureInPictureMode(
                PictureInPictureParams.Builder().setAspectRatio(ratio).build(),
            )
        } catch (_: Throwable) {
        }
    }

    override fun onPictureInPictureModeChanged(
        isInPictureInPictureMode: Boolean,
        newConfig: Configuration,
    ) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        // In der Mini-Ansicht nur das Video — keine Bedienelemente/Buttons.
        playerViewRef?.setUseController(!isInPictureInPictureMode)
        if (isInPictureInPictureMode) {
            playerViewRef?.hideController()
            skipBtnRef?.visibility = Button.GONE
            sleepBtnRef?.visibility = Button.GONE
        } else {
            sleepBtnRef?.visibility = Button.VISIBLE
        }
    }

    override fun onStop() {
        super.onStop()
        saveResume()
        // In PiP weiterlaufen lassen; nur außerhalb pausieren.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N || !isInPictureInPictureMode) {
            player?.playWhenReady = false
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        ui.removeCallbacksAndMessages(null)
        player?.release()
        player = null
    }
}

/// Startet die [PlayerActivity] vom Rust-Kern aus (über JNI) mit Stream-URL, Referer
/// und optionalen AniSkip-Intervallen (JSON-Array).
object Player {
    @JvmStatic
    fun launch(
        context: Context,
        url: String,
        referer: String?,
        skips: String?,
        episodeKey: String?,
        maxHeight: Int,
    ) {
        val intent = Intent(context, PlayerActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            putExtra("url", url)
            if (!referer.isNullOrEmpty()) putExtra("referer", referer)
            if (!skips.isNullOrEmpty()) putExtra("skips", skips)
            if (!episodeKey.isNullOrEmpty()) putExtra("key", episodeKey)
            if (maxHeight > 0) putExtra("maxHeight", maxHeight)
        }
        context.startActivity(intent)
    }
}
