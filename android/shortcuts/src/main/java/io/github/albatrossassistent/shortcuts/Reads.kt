package io.github.albatrossassistent.shortcuts

import android.accessibilityservice.AccessibilityService
import android.app.Notification
import android.content.ComponentName
import android.graphics.Rect
import android.media.MediaMetadata
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo

/** Reads notifications for the trigger "a notification arrives" (only when the user allowed it). They stay on the phone. */
class Notes : NotificationListenerService() {
    override fun onListenerConnected() { me = this }
    override fun onListenerDisconnected() { me = null; ringing.clear() }
    override fun onNotificationPosted(n: StatusBarNotification) {
        // a clock shows its alarm over the whole screen: also noticed when it only vibrates
        if (n.notification.category == Notification.CATEGORY_ALARM && n.notification.fullScreenIntent != null && !kept(n.packageName) && n.packageName != packageName) { if (ringing.add(n.key)) Watcher.bell() } else if (ringing.remove(n.key)) Watcher.bell()
        if (n.notification.category == Notification.CATEGORY_TRANSPORT) tune()
        if (n.packageName == packageName || n.notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        if (!kept(n.packageName)) Talk.seen(this, n)
        val e = read(n); if (e["title"].isNullOrBlank() && e["text"].isNullOrBlank()) return
        // the same words again (a progress bar, a clock that ticks) isn't a new one
        val sum = e["title"] + "\n" + e["text"]; if (seen.put(n.key, sum) == sum) return
        if (seen.size > 300) seen.keys.first().let { seen.remove(it) }
        last = e; Engine.event("notif", e)
    }
    override fun onNotificationRemoved(n: StatusBarNotification) {
        Talk.gone(n); if (ringing.remove(n.key)) Watcher.bell(); if (seen.remove(n.key) != null && Engine.uses("notifgone")) Engine.event("notifgone", read(n))
    }
    private var song: String? = null
    private fun tune() { if (!Engine.uses("music")) return; val s = runCatching { song() }.getOrNull() ?: return; if (!s.third || s.first.isEmpty() || s.first == song) return; val had = song; song = s.first; if (had != null) Engine.event("music", mapOf("on" to "next", "title" to s.first, "artist" to s.second)) }
    private val seen = LinkedHashMap<String, String>()
    companion object {
        private val ringing: MutableSet<String> = java.util.concurrent.ConcurrentHashMap.newKeySet()
        fun rings() = ringing.isNotEmpty()
        @Volatile var me: Notes? = null; @Volatile var last: Map<String, String> = emptyMap()
        /** never dismissed: the glucose alarms of Gluco, Moonbase and CamAPS FX */
        private fun kept(p: String) = p.startsWith("io.github.albatrossassistent.") || p.startsWith("com.camdiab")
        private fun read(n: StatusBarNotification): Map<String, String> { val x = n.notification.extras; return mapOf("app" to n.packageName, "title" to (x.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""), "text" to ((x.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: x.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: "").take(4000)) }
        fun clear(app: String, text: String) { val m = me ?: throw Problem("Android hasn't started “Read notifications” yet"); for (n in m.activeNotifications) { val e = read(n); if (n.isClearable && !kept(n.packageName) && (app.isEmpty() || n.packageName == app) && (text.isBlank() || (e["title"] + " " + e["text"]).contains(text, true))) m.cancelNotification(n.key) } }
        /** title, artist, is it playing */
        fun song(): Triple<String, String, Boolean>? { val m = me ?: return null
            val l = m.getSystemService(MediaSessionManager::class.java).getActiveSessions(ComponentName(m, Notes::class.java)); val s = l.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING } ?: l.firstOrNull() ?: return null
            return Triple(s.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE) ?: "", s.metadata?.getString(MediaMetadata.METADATA_KEY_ARTIST) ?: "", s.playbackState?.state == PlaybackState.STATE_PLAYING) }
    }
}

/** Optional: presses back/home/lock, takes screenshots, taps a text, and notices at once which app is in front. Reads the screen only for "tap a text". */
class Access : AccessibilityService() {
    override fun onServiceConnected() { me = this }
    override fun onUnbind(i: android.content.Intent?): Boolean { me = null; return super.onUnbind(i) }
    override fun onInterrupt() {}
    override fun onAccessibilityEvent(e: AccessibilityEvent) {
        if (e.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
        val p = e.packageName?.toString() ?: return; val cls = e.className?.toString() ?: return
        // keyboards and small windows say they are in front too; only a real page of an app counts
        if (runCatching { packageManager.getActivityInfo(ComponentName(p, cls), 0) }.isSuccess) Watcher.front(p)
    }
    fun go(what: String) {
        val a = when (what) { "back" -> GLOBAL_ACTION_BACK; "recents" -> GLOBAL_ACTION_RECENTS; "notifications" -> GLOBAL_ACTION_NOTIFICATIONS; "quick" -> GLOBAL_ACTION_QUICK_SETTINGS; "power" -> GLOBAL_ACTION_POWER_DIALOG
            "lock" -> if (Build.VERSION.SDK_INT >= 28) GLOBAL_ACTION_LOCK_SCREEN else throw Problem("Locking needs Android 9"); "screenshot" -> if (Build.VERSION.SDK_INT >= 28) GLOBAL_ACTION_TAKE_SCREENSHOT else throw Problem("Screenshots need Android 9"); else -> GLOBAL_ACTION_HOME }
        if (!performGlobalAction(a)) throw Problem("Android didn't do that")
    }
    /** draws a line (or holds a spot) in percent of the screen and waits until it is done */
    fun draw(x: Double, y: Double, x2: Double?, y2: Double?, ms: Long): Boolean {
        val m = android.util.DisplayMetrics().also { @Suppress("DEPRECATION") getSystemService(android.view.WindowManager::class.java).defaultDisplay.getRealMetrics(it) }
        fun w(v: Double) = (v / 100 * (m.widthPixels - 1)).toFloat()
        fun h(v: Double) = (v / 100 * (m.heightPixels - 1)).toFloat()
        val path = android.graphics.Path().apply { moveTo(w(x), h(y)); if (x2 != null && y2 != null) lineTo(w(x2), h(y2)) }; val done = java.util.concurrent.CountDownLatch(1); var ok = false
        val back = object : GestureResultCallback() { override fun onCompleted(g: android.accessibilityservice.GestureDescription?) { ok = true; done.countDown() }; override fun onCancelled(g: android.accessibilityservice.GestureDescription?) = done.countDown() }
        if (!dispatchGesture(android.accessibilityservice.GestureDescription.Builder().addStroke(android.accessibilityservice.GestureDescription.StrokeDescription(path, 0, ms)).build(), back, android.os.Handler(android.os.Looper.getMainLooper()))) return false
        done.await(ms + 3000, java.util.concurrent.TimeUnit.MILLISECONDS); return ok
    }
    fun tap(t: String): Boolean {
        if (t.isBlank()) return false
        val l = rootInActiveWindow?.findAccessibilityNodeInfosByText(t) ?: return false
        for (n in l.sortedBy { if (it.text?.toString().equals(t, true) || it.contentDescription?.toString().equals(t, true)) 0 else 1 }) {
            if (!n.isVisibleToUser) continue
            var p: AccessibilityNodeInfo? = n; repeat(6) { if (p != null) { if (p!!.isClickable && p!!.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true; p = p!!.parent } }
            val r = Rect().also { n.getBoundsInScreen(it) }; val path = android.graphics.Path().apply { moveTo(r.exactCenterX(), r.exactCenterY()) }
            if (dispatchGesture(android.accessibilityservice.GestureDescription.Builder().addStroke(android.accessibilityservice.GestureDescription.StrokeDescription(path, 0, 60)).build(), null, null)) return true
        }
        return false
    }
    companion object { @Volatile var me: Access? = null }
}
