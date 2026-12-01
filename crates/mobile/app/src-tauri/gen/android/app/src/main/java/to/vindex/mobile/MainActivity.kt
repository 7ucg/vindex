package to.vindex.mobile

import android.Manifest
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import org.json.JSONObject

class MainActivity : TauriActivity() {
  // Für die App-Sperre: true, sobald die Activity wirklich gestoppt wurde (App im Hintergrund
  // bzw. der Player verdeckt sie). Beim Zurückkehren (onResume) wird dann neu gesperrt. Der
  // WebView feuert auf Android keine visibilitychange-Events, darum dieser native Weg.
  private var wasStopped = false

  override fun onStop() {
    wasStopped = true
    super.onStop()
  }

  override fun onResume() {
    super.onResume()
    if (wasStopped) {
      wasStopped = false
      findWebView(window.decorView)?.evaluateJavascript(
        "window.__vindexRelock && window.__vindexRelock()",
        null,
      )
    }
  }

  private fun findWebView(v: View): WebView? {
    if (v is WebView) return v
    if (v is ViewGroup) {
      for (i in 0 until v.childCount) {
        findWebView(v.getChildAt(i))?.let { return it }
      }
    }
    return null
  }
  // SAF-Ordnerwahl für Downloads. Muss vor STARTED registriert werden (Feld-Initializer).
  private val openTree =
    registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
      if (uri != null) SafStore.persist(this, uri)
    }

  // Datei-Import einer JSON-Sicherung: Inhalt lesen und direkt ins Frontend injizieren.
  private val openBackup =
    registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
      if (uri != null) importBackup(uri)
    }

  // Liest die gewählte JSON-Datei (max. 1 MB) und übergibt sie an das Frontend. Die Validierung
  // (nur Whitelist-Keys, reine Strings) macht window.__vindexBackupImport selbst.
  private fun importBackup(uri: Uri) {
    try {
      val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return
      if (bytes.size > 1_000_000) return
      val content = String(bytes, Charsets.UTF_8)
      val js = "window.__vindexBackupImport && window.__vindexBackupImport(${JSONObject.quote(content)})"
      findWebView(window.decorView)?.evaluateJavascript(js, null)
    } catch (_: Throwable) {
    }
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    current = this
    handlePlayIntent(intent)
    // Android 13+: Runtime-Erlaubnis fuer die Download-Fortschritts-Notification.
    // Ohne sie laeuft der Foreground-Service zwar, die Notification bleibt aber
    // unsichtbar.
    if (Build.VERSION.SDK_INT >= 33 &&
      ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) !=
      PackageManager.PERMISSION_GRANTED
    ) {
      try {
        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1001)
      } catch (_: Throwable) {
      }
    }
  }

  // App läuft bereits und die „Abspielen"-Notification wird getippt (SINGLE_TOP): den
  // Marker setzen, das Frontend holt ihn beim Vordergrund-Wechsel ab.
  override fun onNewIntent(intent: android.content.Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handlePlayIntent(intent)
  }

  // „play_uri"-Extra (aus der Fertig-Notification) als Pending-Play-Marker ablegen.
  // MainActivity ist exportiert (Launcher) → eine fremde App könnte einen Intent mit
  // beliebigem play_uri schicken, und die Action allein ist keine Vertrauensgrenze.
  // Darum wird die URI hier gegen GENAU die Formen geprüft, die auch der play-Command
  // zulässt: eine MediaStore-Video-URI (content://media/<vol>/video/media/<id>) ODER ein
  // Dokument unter dem eigenen SAF-Baum (SafStore.isUnderTree). Ein gefälschter Intent
  // kann damit nur eine URI setzen, die play ohnehin abspielen würde — kein Zusatz-Risiko.
  private fun handlePlayIntent(intent: android.content.Intent?) {
    if (intent?.action != "to.vindex.mobile.PLAY") return
    val uri = intent.getStringExtra("play_uri") ?: return
    if (isAllowedPlayUri(uri)) AppPrefs.setPendingPlay(this, uri)
  }

  private fun isAllowedPlayUri(uri: String): Boolean {
    if (uri.isEmpty() || uri.length > 2048 || uri.any { it.isISOControl() }) return false
    // MediaStore-Video: content://media/<vol>/video/media/<id> (vol alnum/_, id nur Ziffern).
    if (Regex("^content://media/[A-Za-z0-9_]+/video/media/[0-9]+$").matches(uri)) return true
    // Oder ein Dokument unter dem vom Nutzer gewählten SAF-Baum.
    return SafStore.isUnderTree(this, uri)
  }

  override fun onDestroy() {
    if (current === this) current = null
    super.onDestroy()
  }

  companion object {
    @JvmStatic private var current: MainActivity? = null

    // Vom Rust-Kern (JNI) aufgerufen: öffnet den SAF-Ordnerpicker auf dem UI-Thread.
    @JvmStatic
    fun pickTree() {
      val a = current ?: return
      a.runOnUiThread {
        try {
          a.openTree.launch(null)
        } catch (_: Throwable) {
        }
      }
    }

    // Vom Rust-Kern (JNI) aufgerufen: öffnet den Datei-Picker für eine JSON-Sicherung.
    @JvmStatic
    fun pickBackup() {
      val a = current ?: return
      a.runOnUiThread {
        try {
          a.openBackup.launch(arrayOf("application/json", "text/plain", "*/*"))
        } catch (_: Throwable) {
        }
      }
    }
  }
}
