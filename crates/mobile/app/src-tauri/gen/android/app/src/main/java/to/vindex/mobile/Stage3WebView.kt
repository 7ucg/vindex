package to.vindex.mobile

// Anti-Bot Stufe 3 auf Android: statt obscura (eigener Headless-Browser, auf Android
// nicht startbar) rendert der System-WebView die Challenge-Seite selbst. Der Rust-Kern
// ruft fetch() über JNI, bekommt nach Netz-Ruhe das gerenderte HTML bzw. die finale URL
// via nativeStage3Result() zurueck. Der WebView laeuft zwingend auf dem UI-Thread.

import android.annotation.SuppressLint
import android.content.Context
import android.os.Handler
import android.os.Looper
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

object Stage3WebView {
    // mode-Codes (muss zu core::browser::Stage3Mode passen)
    private const val MODE_HTML = 0
    private const val MODE_FINAL_URL = 1

    // Nach der letzten onPageFinished so lange auf Ruhe warten, bevor extrahiert wird
    // (Cloudflare laedt sich per JS mehrfach neu).
    private const val SETTLE_MS = 3000L
    // Harte Obergrenze fuer den ganzen Versuch.
    private const val WATCHDOG_MS = 45000L
    // Zweite Schranke zur Rust-Obergrenze (MAX_HTML_BYTES): Ergebnis hart kappen.
    private const val MAX_RESULT_CHARS = 16_000_000

    // Ergebnis zurueck in den Rust-Kern (callbackPtr = Box<oneshot::Sender>).
    @JvmStatic
    external fun nativeStage3Result(callbackPtr: Long, ok: Boolean, data: String)

    // Leitet alle WebView-Requests ueber den lokalen 1.1.1.1-CONNECT-Proxy des Kerns
    // (host:port). Prozessweit (ProxyController ist global) — unkritisch, weil die
    // Main-UI nur ihr lokales Schema/CSP self laedt; localhost geht direkt.
    @JvmStatic
    fun setProxy(host: String, port: Int) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return
        val cfg = ProxyConfig.Builder()
            .addProxyRule("$host:$port")
            .addBypassRule("127.0.0.1")
            .addBypassRule("localhost")
            .build()
        try {
            ProxyController.getInstance()
                .setProxyOverride(cfg, Executors.newSingleThreadExecutor(), Runnable {})
        } catch (_: Throwable) {
        }
    }

    @JvmStatic
    @SuppressLint("SetJavaScriptEnabled")
    fun fetch(context: Context, url: String, mode: Int, callbackPtr: Long) {
        val main = Handler(Looper.getMainLooper())
        main.post {
            val done = AtomicBoolean(false)
            var webView: WebView? = null

            // Genau ein Rueckweg: Ergebnis melden, WebView aufraeumen, Timer stoppen.
            fun finish(ok: Boolean, data: String) {
                if (!done.compareAndSet(false, true)) return
                main.removeCallbacksAndMessages(null)
                try {
                    webView?.stopLoading()
                    webView?.destroy()
                } catch (_: Throwable) {
                }
                try {
                    nativeStage3Result(callbackPtr, ok, data)
                } catch (_: Throwable) {
                }
            }

            try {
                val wv = WebView(context)
                webView = wv
                wv.settings.javaScriptEnabled = true
                wv.settings.domStorageEnabled = true
                wv.settings.databaseEnabled = true
                wv.settings.loadsImagesAutomatically = false
                wv.settings.blockNetworkImage = true
                // Härtung: kein Zugriff auf lokale Dateien/content:-Provider aus der
                // geladenen Challenge-Seite (SSRF/Local-File-Leak).
                wv.settings.allowFileAccess = false
                wv.settings.allowContentAccess = false
                @Suppress("DEPRECATION")
                wv.settings.allowFileAccessFromFileURLs = false
                @Suppress("DEPRECATION")
                wv.settings.allowUniversalAccessFromFileURLs = false

                // Extrahiert HTML bzw. finale URL und meldet zurueck.
                fun extract() {
                    if (done.get()) return
                    val js = if (mode == MODE_FINAL_URL) {
                        "location.href"
                    } else {
                        "document.documentElement.outerHTML"
                    }
                    wv.evaluateJavascript(js) { raw ->
                        // evaluateJavascript liefert einen JSON-String-Literal (gequotet/escaped).
                        var value = jsonUnquote(raw)
                        if (value.length > MAX_RESULT_CHARS) value = value.substring(0, MAX_RESULT_CHARS)
                        finish(true, value)
                    }
                }

                // Nach jeder onPageFinished den Settle-Timer neu setzen; feuert er, ist Ruhe.
                val settle = Runnable { extract() }
                wv.webViewClient = object : WebViewClient() {
                    // Nur http(s) folgen — kein file:/content:/intent:/javascript:-Redirect.
                    override fun shouldOverrideUrlLoading(
                        view: WebView?,
                        request: WebResourceRequest?,
                    ): Boolean {
                        val scheme = request?.url?.scheme?.lowercase()
                        return scheme != "http" && scheme != "https"
                    }

                    override fun onPageFinished(view: WebView?, pageUrl: String?) {
                        if (done.get()) return
                        main.removeCallbacks(settle)
                        main.postDelayed(settle, SETTLE_MS)
                    }

                    override fun onReceivedError(
                        view: WebView?,
                        request: WebResourceRequest?,
                        error: WebResourceError?,
                    ) {
                        // Nur Fehler des Hauptdokuments zaehlen (Sub-Resources ignorieren).
                        if (request?.isForMainFrame == true && !done.get()) {
                            finish(false, "WebView-Fehler ${error?.errorCode}: ${error?.description}")
                        }
                    }
                }

                // Watchdog: zieht nach Ablauf das beste Verfuegbare (oder Fehler).
                main.postDelayed({
                    if (!done.get()) extract()
                }, WATCHDOG_MS)

                wv.loadUrl(url)
            } catch (t: Throwable) {
                finish(false, "WebView-Init fehlgeschlagen: ${t.message}")
            }
        }
    }

    // Macht aus dem JSON-String-Literal von evaluateJavascript ("...\n...") den Rohwert.
    private fun jsonUnquote(raw: String?): String {
        if (raw == null || raw == "null") return ""
        var s = raw
        if (s.length >= 2 && s.first() == '"' && s.last() == '"') {
            s = s.substring(1, s.length - 1)
        }
        val sb = StringBuilder(s.length)
        var i = 0
        while (i < s.length) {
            val c = s[i]
            if (c == '\\' && i + 1 < s.length) {
                when (val n = s[i + 1]) {
                    'n' -> sb.append('\n')
                    'r' -> sb.append('\r')
                    't' -> sb.append('\t')
                    '"' -> sb.append('"')
                    '\\' -> sb.append('\\')
                    '/' -> sb.append('/')
                    'u' -> {
                        if (i + 5 < s.length) {
                            val code = s.substring(i + 2, i + 6).toIntOrNull(16)
                            if (code != null) {
                                sb.append(code.toChar()); i += 6; continue
                            }
                        }
                        sb.append(n)
                    }
                    else -> sb.append(n)
                }
                i += 2
            } else {
                sb.append(c); i++
            }
        }
        return sb.toString()
    }
}
