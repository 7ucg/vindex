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
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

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

  // Zwischenspeicher für den Sicherungs-Datenfluss über die asynchronen Picker. Der Import-Inhalt
  // wird NICHT per evaluateJavascript injiziert (JS-Injection in den privilegierten WebView),
  // sondern hier gehalten und vom Frontend out-of-band über backup_take_pending abgeholt.
  private var pendingImport: String? = null
  private var pendingExport: String? = null

  // Datei-Import einer JSON-Sicherung: Inhalt lesen, zwischenspeichern, Frontend NUR mit einem
  // festen, vertrauenswürdigen Signal benachrichtigen (kein Datei-Inhalt im JS).
  private val openBackup =
    registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
      if (uri != null) importBackup(uri)
    }

  // „Dokument erstellen": schreibt die zwischengespeicherte Sicherung an das vom Nutzer gewählte
  // (nicht weltlesbare) Ziel; meldet Erfolg per festem Signal.
  private val createBackup =
    registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
      if (uri != null) writeBackup(uri)
    }

  private fun importBackup(uri: Uri) {
    try {
      val bytes = contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return
      if (bytes.size > 1_000_000) return
      pendingImport = String(bytes, Charsets.UTF_8)
      // Fester, vom Dateiinhalt unabhängiger Aufruf — keine Injektionsfläche.
      findWebView(window.decorView)?.evaluateJavascript(
        "window.__vindexBackupPending && window.__vindexBackupPending()",
        null,
      )
    } catch (_: Throwable) {
    }
  }

  private fun writeBackup(uri: Uri) {
    val data = pendingExport ?: return
    pendingExport = null
    try {
      contentResolver.openOutputStream(uri)?.use { it.write(data.toByteArray(Charsets.UTF_8)) }
      findWebView(window.decorView)?.evaluateJavascript(
        "window.__vindexBackupSaved && window.__vindexBackupSaved()",
        null,
      )
    } catch (_: Throwable) {
    }
  }

  private fun openUrlInternal(url: String) {
    // Nur eigene https-Release-URLs (die Validierung macht auch der Rust-Command).
    if (!url.startsWith("https://github.com/7ucg/vindex/")) return
    try {
      startActivity(
        android.content.Intent(android.content.Intent.ACTION_VIEW, Uri.parse(url))
          .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
      )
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
    scheduleBgSync()
  }

  // Abo-Prüfung im Hintergrund alle 12 h (nur bei Netz + genug Akku). KEEP = einmal eingeplant,
  // nicht bei jedem Start neu. Die native Seite überspringt sicher, wenn der Prozess kalt ist.
  private fun scheduleBgSync() {
    try {
      val constraints = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .setRequiresBatteryNotLow(true)
        .build()
      val req = PeriodicWorkRequestBuilder<BgSyncWorker>(12, TimeUnit.HOURS)
        .setConstraints(constraints)
        .build()
      WorkManager.getInstance(this).enqueueUniquePeriodicWork(
        "vindex-abo-check",
        ExistingPeriodicWorkPolicy.KEEP,
        req,
      )
    } catch (_: Throwable) {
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

    // Vom Rust-Kern (JNI) aufgerufen: öffnet den Datei-Picker (Import) für eine JSON-Sicherung.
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

    // Vom Rust-Kern (JNI) aufgerufen: stasht die zu exportierende Sicherung und öffnet den
    // „Dokument erstellen"-Picker, damit der Nutzer das Ziel wählt (nicht weltlesbar).
    @JvmStatic
    fun pickBackupExport(json: String) {
      val a = current ?: return
      a.runOnUiThread {
        try {
          a.pendingExport = json
          a.createBackup.launch("vindex-backup.json")
        } catch (_: Throwable) {
          a.pendingExport = null
        }
      }
    }

    // Vom Rust-Kern (JNI) aufgerufen: holt (und löscht) den zuletzt importierten Sicherungs-Inhalt.
    @JvmStatic
    fun takePendingImport(): String {
      val a = current ?: return ""
      val s = a.pendingImport ?: ""
      a.pendingImport = null
      return s
    }

    // Vom Rust-Kern (JNI) aufgerufen: öffnet eine (auf das eigene Repo beschränkte) Release-URL.
    @JvmStatic
    fun openUrl(ctx: android.content.Context, url: String) {
      val a = current
      if (a != null) {
        a.runOnUiThread { a.openUrlInternal(url) }
      } else if (url.startsWith("https://github.com/7ucg/vindex/")) {
        try {
          ctx.startActivity(
            android.content.Intent(android.content.Intent.ACTION_VIEW, Uri.parse(url))
              .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK),
          )
        } catch (_: Throwable) {
        }
      }
    }
  }
}
