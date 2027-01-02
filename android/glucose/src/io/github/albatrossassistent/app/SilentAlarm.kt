package io.github.albatrossassistent.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.os.Build
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator

class SilentActivity : AlarmActivity()

object SilentAlarm {
    private var screenOn: BroadcastReceiver? = null

    fun channel(c: Context): String {
        val id = "glucose_silent"
        val nm = c.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(id, "Silent glucose alarms", NotificationManager.IMPORTANCE_LOW).apply {
            setSound(null, null)
            enableVibration(false)
        })
        return id
    }

    fun intent(c: Context, test: Boolean) = Intent(c, SilentActivity::class.java)
        .putExtra("test", test).putExtra("low", if (test) Glucose.testLow else Glucose.low(c)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_USER_ACTION)

    @Synchronized fun start(context: Context, test: Boolean) {
        val c = context.applicationContext
        if (screenOn != null || !Glucose.silentAlarmActive(c)) return
        fun showWhenAwake() {
            if (Glucose.silentAlarmActive(c) && c.getSystemService(PowerManager::class.java).isInteractive) {
                try { c.startActivity(intent(c, test)) } catch (_: SecurityException) { /* The notification also opens the screen. */ }
            }
        }
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) = showWhenAwake()
        }
        val filter = IntentFilter(Intent.ACTION_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
        else c.registerReceiver(receiver, filter)
        screenOn = receiver
        AlarmKeys.sounding(c)
        val effect = VibrationEffect.createWaveform(longArrayOf(0, 400, 250, 400, 3000), 0)
        @Suppress("DEPRECATION")
        c.getSystemService(Vibrator::class.java).vibrate(effect, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build())
        showWhenAwake()
    }

    @Synchronized fun stop(c: Context) {
        val receiver = screenOn ?: return
        screenOn = null
        c.applicationContext.unregisterReceiver(receiver)
        @Suppress("DEPRECATION")
        c.getSystemService(Vibrator::class.java).cancel()
    }
}
