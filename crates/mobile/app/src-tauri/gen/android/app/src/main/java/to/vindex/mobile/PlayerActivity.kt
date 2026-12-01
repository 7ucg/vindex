package to.vindex.mobile

// Wiedergabe über Media3/ExoPlayer: spielt die vom Rust-Kern aufgelöste Stream-URL
// (HLS oder MP4). Optionaler Referer-Header + AniSkip-Intervalle (Intro/Outro) kommen
// als Intent-Extra. Die Stream-CDNs lösen per System-DNS auf, daher kein Proxy noetig.

import android.app.PictureInPictureParams
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.Rational
import android.view.GestureDetector
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.Player as Mp
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.ContentDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView
import java.io.IOException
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
    private var subBtnRef: Button? = null

    // AniSkip-Intervalle in Millisekunden (start, end, "Intro"/"Outro").
    private data class Skip(val startMs: Long, val endMs: Long, val label: String)

    private val skips = mutableListOf<Skip>()

    // Sleep-Timer: 0 = aus, sonst Minuten bis Pause + Schließen.
    private var sleepMin = 0
    private var sleepRunnable: Runnable? = null

    // Vertikale Wisch-Gesten (links Helligkeit, rechts Lautstärke). Auf Activity-Ebene über
    // dispatchTouchEvent, weil ein OnTouchListener auf der Media3-PlayerView die Touches nicht
    // bekommt. gestureActive schluckt die Folge-Events, damit die Controls nicht mitreagieren.
    private var gestureDetector: GestureDetector? = null
    private var gestureActive = false
    private var hudRef: TextView? = null
    private var hudHide: Runnable? = null

    // Hintergrund-Audio: läuft die Wiedergabe bei ausgeschaltetem Bildschirm / im Hintergrund
    // weiter (Foreground-Service hält den Prozess) statt in onStop zu pausieren.
    private var bgAudio = false

    // Video-URL/-Referer gemerkt, um den MediaItem bei externem Untertitel neu aufzubauen.
    private var videoUrl: String = ""
    private var videoReferer: String? = null

    // Trust-Grenze für content://: NUR lokal gelieferte URIs (der content-Download selbst +
    // die vom Nutzer per SAF gewählte Untertitel-Datei) dürfen über ContentDataSource gelesen
    // werden. So kann eine aus einer entfernten HLS-Playlist referenzierte content://-Segment-
    // URI keine lokalen Inhalte offenlegen. Bei lokalem Download sind umgekehrt KEINE http(s)-
    // Nachladungen erlaubt.
    private val allowedContentUris = mutableSetOf<String>()
    private var localOnly = false

    // SAF-Auswahl für externe Untertitel (.srt/.vtt/.ass). Side-loaded in den laufenden Player.
    private val pickSub =
        registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
            uri?.let { loadSubtitle(it) }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        bgAudio = intent.getBooleanExtra("bgAudio", false)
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
        videoUrl = url
        videoReferer = referer
        if (url.startsWith("content://")) {
            allowedContentUris.add(url)
            localOnly = true // lokaler Download → keine entfernten http(s)-Nachladungen
        }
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

        // Externe Untertitel laden (.srt/.vtt/.ass) — SAF-Picker, side-loaded in den Player.
        val subBtn = Button(this)
        subBtn.text = "＋CC"
        subBtn.alpha = 0.75f
        val sublp = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
        )
        sublp.gravity = Gravity.TOP or Gravity.END
        sublp.setMargins(0, dp(16), dp(96), 0)
        root.addView(subBtn, sublp)
        subBtn.setOnClickListener {
            try {
                pickSub.launch(
                    arrayOf(
                        "application/x-subrip",
                        "application/octet-stream",
                        "text/vtt",
                        "text/plain",
                        "*/*",
                    ),
                )
            } catch (_: Throwable) {
            }
        }
        subBtnRef = subBtn

        // Gesten-HUD (mittig): zeigt kurz Helligkeit/Lautstärke beim Wischen.
        val hud = TextView(this)
        hud.visibility = View.GONE
        hud.alpha = 0.9f
        hud.textSize = 20f
        hud.setPadding(dp(18), dp(10), dp(18), dp(10))
        hud.setTextColor(0xFFFFFFFF.toInt())
        hud.setBackgroundColor(0x99000000.toInt())
        val hlp = FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.WRAP_CONTENT,
            FrameLayout.LayoutParams.WRAP_CONTENT,
        )
        hlp.gravity = Gravity.CENTER
        root.addView(hud, hlp)
        hudRef = hud
        setupGestures()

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
        // Schema-restriktiv: nur http(s) (Streams) und content:// (lokale Downloads + extern
        // geladene Untertitel) — file:/asset:/resource: bleiben gesperrt. Ein einzelner Factory
        // reicht jetzt für beide Schemata, damit ein content://-Untertitel neben einem
        // https-Video im Merging-Source geladen werden kann.
        val dataSourceFactory = DataSource.Factory {
            HttpOrContentDataSource(this, http.createDataSource(), allowedContentUris, localOnly)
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
        // Hintergrund-Audio: Foreground-Service hält den Prozess wach, damit die Wiedergabe
        // bei Bildschirm aus / im Hintergrund weiterläuft (onStop pausiert dann nicht).
        if (bgAudio) {
            PlaybackService.start(this, "Läuft")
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

    // Touches auf Activity-Ebene abgreifen: der GestureDetector bekommt jedes Event; eine
    // laufende Vertikal-Geste (gestureActive) wird aus der View-Hierarchie geschluckt, damit
    // die Controls nicht mitreagieren. Taps laufen normal weiter (Controller ein/aus, Buttons).
    override fun dispatchTouchEvent(ev: MotionEvent): Boolean {
        gestureDetector?.onTouchEvent(ev)
        if (ev.actionMasked == MotionEvent.ACTION_UP ||
            ev.actionMasked == MotionEvent.ACTION_CANCEL
        ) {
            if (gestureActive) {
                gestureActive = false
                return true
            }
        }
        if (gestureActive) return true
        return super.dispatchTouchEvent(ev)
    }

    private fun setupGestures() {
        val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val maxVol = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        gestureDetector = GestureDetector(
            this,
            object : GestureDetector.SimpleOnGestureListener() {
                override fun onDown(e: MotionEvent): Boolean = true

                override fun onScroll(
                    e1: MotionEvent?,
                    e2: MotionEvent,
                    distanceX: Float,
                    distanceY: Float,
                ): Boolean {
                    if (e1 == null) return false
                    if (kotlin.math.abs(distanceY) <= kotlin.math.abs(distanceX)) return false
                    gestureActive = true
                    val h = resources.displayMetrics.heightPixels.coerceAtLeast(1)
                    val w = resources.displayMetrics.widthPixels
                    // distanceY > 0 = Finger nach oben = heller/lauter.
                    val frac = distanceY / h
                    if (e1.x < w / 2f) adjustBrightness(frac) else adjustVolume(frac, audio, maxVol)
                    return true
                }
            },
        )
    }

    private fun adjustBrightness(deltaFrac: Float) {
        val lp = window.attributes
        val cur = if (lp.screenBrightness in 0f..1f) lp.screenBrightness else 0.5f
        val next = (cur + deltaFrac).coerceIn(0.01f, 1f)
        lp.screenBrightness = next
        window.attributes = lp
        showHud("☀ ${(next * 100).toInt()}%")
    }

    private fun adjustVolume(deltaFrac: Float, audio: AudioManager, maxVol: Int) {
        val cur = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
        val next = (cur + Math.round(deltaFrac * maxVol)).coerceIn(0, maxVol)
        if (next != cur) audio.setStreamVolume(AudioManager.STREAM_MUSIC, next, 0)
        showHud("🔊 ${(next * 100 / maxVol)}%")
    }

    private fun showHud(text: String) {
        val hud = hudRef ?: return
        hud.text = text
        hud.visibility = View.VISIBLE
        hudHide?.let { ui.removeCallbacks(it) }
        val r = Runnable { hud.visibility = View.GONE }
        hudHide = r
        ui.postDelayed(r, 700)
    }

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
            subBtnRef?.visibility = Button.GONE
        } else {
            sleepBtnRef?.visibility = Button.VISIBLE
            subBtnRef?.visibility = Button.VISIBLE
        }
    }

    // Lädt eine extern gewählte Untertitel-Datei (content://) in den laufenden Player, indem
    // der MediaItem mit einer SubtitleConfiguration neu gebaut wird — Position bleibt erhalten.
    private fun loadSubtitle(uri: Uri) {
        val p = player ?: return
        try {
            contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (_: Throwable) {
        }
        // Die gewählte Untertitel-URI ist eine lokal gelieferte Quelle → für content:// freigeben.
        allowedContentUris.add(uri.toString())
        val sub = MediaItem.SubtitleConfiguration.Builder(uri)
            .setMimeType(guessSubMime(uri))
            .setLanguage("und")
            .setSelectionFlags(C.SELECTION_FLAG_DEFAULT)
            .build()
        val item = MediaItem.Builder()
            .setUri(videoUrl)
            .setSubtitleConfigurations(listOf(sub))
            .build()
        // resetPosition = false → an der aktuellen Stelle weiterlaufen.
        p.setMediaItem(item, false)
        p.prepare()
        p.playWhenReady = true
        subBtnRef?.text = "CC✓"
    }

    // MIME aus der Dateiendung raten; media3 wählt den passenden Untertitel-Parser.
    private fun guessSubMime(uri: Uri): String {
        val n = (uri.lastPathSegment ?: "").lowercase()
        return when {
            n.endsWith(".vtt") -> MimeTypes.TEXT_VTT
            n.endsWith(".ass") || n.endsWith(".ssa") -> MimeTypes.TEXT_SSA
            n.endsWith(".ttml") || n.endsWith(".xml") -> MimeTypes.APPLICATION_TTML
            else -> MimeTypes.APPLICATION_SUBRIP // .srt + Default
        }
    }

    override fun onStop() {
        super.onStop()
        saveResume()
        // In PiP ODER bei aktivem Hintergrund-Audio weiterlaufen lassen; sonst pausieren.
        val inPip = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInPictureInPictureMode
        if (!inPip && !bgAudio) {
            player?.playWhenReady = false
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        ui.removeCallbacksAndMessages(null)
        PlaybackService.stop(this)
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
        bgAudio: Boolean,
    ) {
        val intent = Intent(context, PlayerActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            putExtra("url", url)
            if (!referer.isNullOrEmpty()) putExtra("referer", referer)
            if (!skips.isNullOrEmpty()) putExtra("skips", skips)
            if (!episodeKey.isNullOrEmpty()) putExtra("key", episodeKey)
            if (maxHeight > 0) putExtra("maxHeight", maxHeight)
            if (bgAudio) putExtra("bgAudio", true)
        }
        context.startActivity(intent)
    }
}

/// Schema-restriktive DataSource: delegiert http(s) an den übergebenen HTTP-DataSource und
/// content:// an einen frischen ContentDataSource; alle anderen Schemata (file/asset/resource)
/// werden abgelehnt. Ersetzt die frühere schema-genaue Factory und erlaubt zugleich einen
/// content://-Untertitel neben einem https-Video im selben Merging-Source.
@OptIn(UnstableApi::class)
private class HttpOrContentDataSource(
    private val ctx: Context,
    private val http: DataSource,
    private val allowedContentUris: Set<String>,
    private val localOnly: Boolean,
) : DataSource {
    private var delegate: DataSource = http
    private val listeners = mutableListOf<TransferListener>()

    override fun addTransferListener(transferListener: TransferListener) {
        listeners.add(transferListener)
        http.addTransferListener(transferListener)
    }

    override fun open(dataSpec: DataSpec): Long {
        val uri = dataSpec.uri
        delegate = when (uri.scheme?.lowercase()) {
            // Bei lokalem Download KEINE entfernten Nachladungen zulassen.
            "http", "https" -> if (localOnly) {
                throw IOException("http(s) bei lokaler Quelle nicht erlaubt")
            } else {
                http
            }
            // content:// NUR für lokal gelieferte URIs (Download selbst / gewählter Untertitel) —
            // eine aus einer entfernten Playlist referenzierte content-URI wird abgelehnt.
            "content" -> if (allowedContentUris.contains(uri.toString())) {
                ContentDataSource(ctx).also { ds -> listeners.forEach { ds.addTransferListener(it) } }
            } else {
                throw IOException("content:// nicht freigegeben: $uri")
            }
            else -> throw IOException("Schema nicht erlaubt: ${uri.scheme}")
        }
        return delegate.open(dataSpec)
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int = delegate.read(buffer, offset, length)

    override fun getUri(): Uri? = delegate.uri

    override fun getResponseHeaders(): Map<String, List<String>> = delegate.responseHeaders

    override fun close() = delegate.close()
}
