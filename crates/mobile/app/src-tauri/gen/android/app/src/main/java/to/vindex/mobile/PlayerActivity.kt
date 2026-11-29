package to.vindex.mobile

// Wiedergabe über Media3/ExoPlayer: spielt die vom Rust-Kern aufgelöste Stream-URL
// (HLS oder MP4). Der optionale Referer-Header kommt als Intent-Extra mit. Die
// Stream-CDNs lösen per System-DNS auf, daher kein 1.1.1.1-Proxy nötig (nur die
// Portale selbst sind geblockt — die berührt der Player nicht mehr).

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.view.ViewGroup
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.annotation.OptIn
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.PlayerView

@OptIn(UnstableApi::class)
class PlayerActivity : ComponentActivity() {
    private var player: ExoPlayer? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val url = intent.getStringExtra("url")
        // Nur http(s) abspielen — nie file:/content:/asset: (Local-File-Leak) — und
        // keine Steuerzeichen (abweichende Uri-Interpretation / Injection).
        if (url.isNullOrEmpty() ||
            !(url.startsWith("https://") || url.startsWith("http://")) ||
            url.any { it.isISOControl() }
        ) {
            finish()
            return
        }
        // Referer defensiv saeubern: keine Steuerzeichen (Header-Injection), nur http(s).
        val referer = intent.getStringExtra("referer")
            ?.takeIf { (it.startsWith("https://") || it.startsWith("http://")) && it.none { c -> c.isISOControl() } }

        // Immersive: System-Bars ausblenden, per Wisch wieder einblendbar.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }

        val view = PlayerView(this)
        view.layoutParams = ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT,
        )
        setContentView(view)

        val http = DefaultHttpDataSource.Factory()
            .setUserAgent("Mozilla/5.0 (Android) ExoPlayer")
            .setAllowCrossProtocolRedirects(true)
        if (!referer.isNullOrEmpty()) {
            http.setDefaultRequestProperties(mapOf("Referer" to referer))
        }
        val p = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(http))
            .build()
        view.player = p
        p.setMediaItem(MediaItem.fromUri(url))
        p.prepare()
        p.playWhenReady = true
        player = p
    }

    override fun onStop() {
        super.onStop()
        player?.playWhenReady = false
    }

    override fun onDestroy() {
        super.onDestroy()
        player?.release()
        player = null
    }
}

/// Startet die [PlayerActivity] vom Rust-Kern aus (über JNI) mit Stream-URL + Referer.
object Player {
    @JvmStatic
    fun launch(context: Context, url: String, referer: String?) {
        val intent = Intent(context, PlayerActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            putExtra("url", url)
            if (!referer.isNullOrEmpty()) putExtra("referer", referer)
        }
        context.startActivity(intent)
    }
}
