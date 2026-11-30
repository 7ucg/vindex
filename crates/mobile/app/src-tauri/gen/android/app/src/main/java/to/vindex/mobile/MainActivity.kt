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
