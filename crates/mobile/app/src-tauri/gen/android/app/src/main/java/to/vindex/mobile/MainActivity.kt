package to.vindex.mobile

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat

class MainActivity : TauriActivity() {
  // SAF-Ordnerwahl für Downloads. Muss vor STARTED registriert werden (Feld-Initializer).
  private val openTree =
    registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri ->
      if (uri != null) SafStore.persist(this, uri)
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
  // beliebigem play_uri schicken. Darum defense-in-depth am Eingang: nur die eigene
  // PLAY-Action akzeptieren und die URI-Form lokal grob prüfen (content://, Länge, keine
  // Steuerzeichen), bevor etwas gemerkt wird. Der play-Command bleibt der eigentliche
  // Gate (nur MediaStore-Video-URIs bzw. SAF-Baum-Dokumente).
  private fun handlePlayIntent(intent: android.content.Intent?) {
    if (intent?.action != "to.vindex.mobile.PLAY") return
    val uri = intent.getStringExtra("play_uri") ?: return
    val ok = uri.isNotEmpty() &&
      uri.length <= 2048 &&
      uri.startsWith("content://") &&
      uri.none { it.isISOControl() }
    if (ok) AppPrefs.setPendingPlay(this, uri)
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
  }
}
