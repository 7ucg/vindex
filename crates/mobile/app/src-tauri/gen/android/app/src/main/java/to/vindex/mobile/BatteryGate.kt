package to.vindex.mobile

// Akku-Gate für Downloads: meldet, ob der Akku niedrig UND das Gerät nicht am Strom ist.
// Das Frontend pausiert dann (optional) die Download-Queue, damit lange Läufe nicht den
// Akku leersaugen.

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager

object BatteryGate {
    private const val LOW_PERCENT = 20

    @JvmStatic
    fun lowAndUnplugged(ctx: Context): Boolean {
        return try {
            // Level/Status aus dem Sticky-Broadcast (EXTRA_LEVEL/EXTRA_SCALE) statt der
            // Hardware-Property — so greift es überall gleich und respektiert Overrides.
            val intent = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
                ?: return false
            val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
            val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
            val pct = if (level >= 0 && scale > 0) level * 100 / scale else -1
            val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
            val charging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                status == BatteryManager.BATTERY_STATUS_FULL
            pct in 0 until LOW_PERCENT && !charging
        } catch (_: Throwable) {
            false
        }
    }
}
