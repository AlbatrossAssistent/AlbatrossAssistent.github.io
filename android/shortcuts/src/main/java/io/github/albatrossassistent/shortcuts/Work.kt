package io.github.albatrossassistent.shortcuts

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager

/** While the AI builds something: keeps the app going when another app is in front or the screen is off, and says so in a notification. */
class AiWork : Service() {
    private var awake: PowerManager.WakeLock? = null
    override fun onBind(i: Intent?): IBinder? = null
    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        try { if (Build.VERSION.SDK_INT >= 34) startForeground(8, note(this, stage), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(8, note(this, stage)) } catch (_: Exception) { stopSelf(); return START_NOT_STICKY }
        me = this; if (stage.isEmpty()) stopSelf() else if (awake == null) awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "moonbase:ai").apply { setReferenceCounted(false); acquire(45 * 60_000L) }
        return START_NOT_STICKY
    }
    override fun onDestroy() { me = null; awake?.let { if (it.isHeld) it.release() }; super.onDestroy() }
    companion object {
        private val ui by lazy { Handler(Looper.getMainLooper()) }; private var me: AiWork? = null
        @Volatile var stage = ""; private set
        private fun nm(c: Context) = c.getSystemService(NotificationManager::class.java)
        private fun open(c: Context) = PendingIntent.getActivity(c, 8, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        private fun note(c: Context, text: String): Notification { nm(c).createNotificationChannel(NotificationChannel("aiwork", Lang.t("The AI is working"), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
            return Notification.Builder(c, "aiwork").setSmallIcon(R.drawable.ic_stat).setContentTitle(Lang.t("The AI is working")).setContentText(text).setContentIntent(open(c)).setOngoing(true).setOnlyAlertOnce(true).setProgress(0, 0, true).build() }
        /** text: what it is doing now; "": nothing any more */
        fun now(c: Context, text: String) = ui.post { val was = stage; stage = text; val s = me
            if (text.isEmpty()) s?.stopSelf() else if (s != null) runCatching { nm(c).notify(8, note(c, text)) } else if (was.isEmpty()) runCatching { c.startForegroundService(Intent(c, AiWork::class.java)) } }
        /** says that it is ready, only if nobody is looking. Nothing of the content is in it */
        fun ready(c: Context, good: Boolean) = ui.post { if (Engine.visible > 0) return@post; nm(c).createNotificationChannel(NotificationChannel("aidone", Lang.t("The AI is ready"), NotificationManager.IMPORTANCE_DEFAULT))
            runCatching { nm(c).notify(9, Notification.Builder(c, "aidone").setSmallIcon(R.drawable.ic_stat).setContentTitle(Lang.t(if (good) "The AI is ready" else "The AI had to stop")).setContentText(Lang.t("Tap to look at it")).setContentIntent(open(c)).setAutoCancel(true).build()) } }
        fun seen(c: Context) = nm(c).cancel(9)
    }
}
