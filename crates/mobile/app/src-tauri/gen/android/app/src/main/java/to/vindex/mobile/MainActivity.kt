package to.vindex.mobile

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import androidx.core.content.ContextCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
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
}
