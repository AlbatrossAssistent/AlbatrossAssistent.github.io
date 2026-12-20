package io.github.albatrossassistent.gluco

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.view.accessibility.AccessibilityNodeInfo
import io.github.albatrossassistent.app.GlucoseListener
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest

/**
 * Notifications and CamAPS message boxes on the spare phone, shown on the patient's main phone and closed from there.
 *
 * The spare phone (when the main phone asks, "notes"): its open notifications that can be swiped away (CamAPS's and other apps'), and
 * a message box CamAPS shows. The main phone asks every 30 s while Gluco is open there, every minute otherwise, shows each new one
 * as a notification of its own with "Close on spare", and lists them under Two phones.
 *
 * Closing ("close:<id>") a notification is the same as swiping it away. A CamAPS message box is only ever closed when it has one
 * single button and that button only acknowledges ("OK", "Dismiss", "Close"…): a box asking something (two or more buttons) is
 * shown but never pressed, so nothing that changes therapy can be set off from the other phone.
 */
object SpareNotes {
    private val ACK = setOf("ok", "okay", "dismiss", "close", "got it", "schließen", "verstanden", "ok, verstanden")
    private val SKIP = setOf("android", "com.android.systemui", "com.android.vending", "com.google.android.gms")
    private fun hash(s: String) = MessageDigest.getInstance("SHA-1").digest(s.toByteArray()).take(6).joinToString("") { "%02x".format(it) }

    // ---- the spare phone ----

    /** A message box in CamAPS (standard Android dialog: its title, message and buttons), or null. */
    fun dialog(root: AccessibilityNodeInfo?): JSONObject? {
        root ?: return null
        var title = ""; var message = ""; val buttons = mutableListOf<String>(); var editable = false; var seen = 0
        fun walk(n: AccessibilityNodeInfo, depth: Int) {
            if (++seen > 400 || depth > 25 || !n.isVisibleToUser) return
            if (n.isEditable) editable = true
            val id = n.viewIdResourceName ?: ""
            val text = n.text?.toString()?.trim() ?: ""
            when {
                id.endsWith(":id/alertTitle") && text.isNotEmpty() -> title = text
                id == "android:id/message" && text.isNotEmpty() -> message = text
                Regex("^android:id/button[123]$").matches(id) && text.isNotEmpty() -> buttons.add(text)
            }
            for (i in 0 until n.childCount) n.getChild(i)?.let { walk(it, depth + 1) }
        }
        walk(root, 0)
        if (buttons.isEmpty() || (title.isEmpty() && message.isEmpty())) return null
        val closable = !editable && buttons.size == 1 && buttons[0].lowercase() in ACK
        return JSONObject().put("id", "d" + hash(title + "|" + message)).put("app", "CamAPS FX").put("title", title).put("text", message)
            .put("buttons", JSONArray(buttons)).put("closable", closable).put("kind", "box").put("at", System.currentTimeMillis())
    }

    // CamAPS's own messages inside the app: a card with texts and a small × in its corner. The × only hides the message (and the
    // spare runs CamAPS as a companion, which cannot switch anything in the therapy).
    // the × of a warning ("Warnmeldung": sensor connection lost…)
    private val ACK_WARNING = setOf("quittieren und ablehnen", "acknowledge and dismiss")
    private val CLOSE_WORDS = setOf("close", "dismiss", "schließen", "ausblenden", "entfernen", "verwerfen", "x", "×", "✕", "✖") + ACK_WARNING
    private fun isCloseButton(n: AccessibilityNodeInfo, maxSide: Int): Boolean {
        val r = android.graphics.Rect().also(n::getBoundsInScreen)
        if (r.isEmpty || r.width() > maxSide || r.height() > maxSide) return false
        val words = listOfNotNull(n.contentDescription?.toString(), n.text?.toString()).map { it.trim().lowercase() }
        val id = n.viewIdResourceName?.lowercase() ?: ""
        return words.any { it in CLOSE_WORDS } || ((id.contains("close") || id.contains("dismiss")) && words.all { it.isEmpty() || it in CLOSE_WORDS })
    }
    private fun texts(n: AccessibilityNodeInfo, skip: AccessibilityNodeInfo, out: MutableList<String>, depth: Int = 0) {
        if (depth > 12 || out.size > 12 || !n.isVisibleToUser || n == skip) return
        n.text?.toString()?.trim()?.takeIf { it.length in 1..400 && it.lowercase() !in CLOSE_WORDS }?.let { if (it !in out) out.add(it) }
        for (i in 0 until n.childCount) n.getChild(i)?.let { texts(it, skip, out, depth + 1) }
    }
    /** The height the texts themselves take up (with the ×): a warning's frame covers the whole screen, its box doesn't. */
    private fun textHeight(n: AccessibilityNodeInfo, x: AccessibilityNodeInfo): Int {
        val box = android.graphics.Rect().also(x::getBoundsInScreen)
        fun walk(k: AccessibilityNodeInfo, depth: Int) {
            if (depth > 12 || !k.isVisibleToUser) return
            if (!k.text.isNullOrBlank()) box.union(android.graphics.Rect().also(k::getBoundsInScreen))
            for (i in 0 until k.childCount) k.getChild(i)?.let { walk(it, depth + 1) }
        }
        walk(n, 0)
        return box.height()
    }
    /** The message cards with a × CamAPS shows ([press]: the card's id, to press its × now). */
    fun cards(root: AccessibilityNodeInfo?, press: String? = null): List<JSONObject> {
        root ?: return emptyList()
        val screen = android.graphics.Rect().also(root::getBoundsInScreen)
        val maxSide = maxOf(screen.width(), screen.height()) / 6
        val out = mutableListOf<JSONObject>(); var editable = false; var seen = 0
        val xs = mutableListOf<AccessibilityNodeInfo>()
        fun walk(n: AccessibilityNodeInfo, depth: Int) {
            if (++seen > 600 || depth > 30 || !n.isVisibleToUser) return
            if (n.isEditable) editable = true
            if (isCloseButton(n, maxSide)) xs.add(n)
            for (i in 0 until n.childCount) n.getChild(i)?.let { walk(it, depth + 1) }
        }
        walk(root, 0)
        for (x in xs) {
            // the card: the nearest container around the × that has texts of its own
            var card: AccessibilityNodeInfo? = x.parent; var words = mutableListOf<String>(); var up = 0
            while (card != null && up < 5) { words = mutableListOf(); texts(card, x, words); if (words.isNotEmpty()) break; card = card.parent; up++ }
            if (card == null || words.isEmpty()) continue
            val cr = android.graphics.Rect().also(card::getBoundsInScreen)
            val warning = x.contentDescription?.toString()?.trim()?.lowercase() in ACK_WARNING
            val small = (if (warning) textHeight(card, x) else cr.height()) < screen.height() / 2
            val all = words.joinToString(" ")
            val closable = small && !editable
            val id = "x" + hash(all)
            android.util.Log.i("GlucoNotes", "card $id closable=$closable small=$small editable=$editable x=${x.viewIdResourceName}/${x.contentDescription}/${x.className} texts=${words.size}")
            if (press != null) { if (id == press && closable) { var b: AccessibilityNodeInfo? = x; while (b != null && !b.isClickable) b = b.parent
                return if (b?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true) listOf(JSONObject().put("pressed", true)) else emptyList() }; continue }
            out.add(JSONObject().put("id", id).put("app", "CamAPS FX").put("title", words.first().take(200)).put("text", words.drop(1).joinToString(" · ").take(500))
                .put("buttons", JSONArray().put("×")).put("closable", closable).put("kind", "card").put("at", System.currentTimeMillis()))
        }
        return out.distinctBy { it.getString("id") }
    }

    /** What the main phone is sent: the notifications and CamAPS's boxes and message cards ([boxes] from the screen reader). */
    fun list(c: Context, boxes: List<JSONObject>): JSONArray {
        val out = JSONArray()
        boxes.forEach { out.put(it) }
        val l = GlucoseListener.instance ?: return out
        val pm = c.packageManager
        val all = try { l.activeNotifications ?: emptyArray() } catch (_: Exception) { emptyArray() }
        for (sbn in all) {
            if (sbn.packageName == c.packageName || sbn.packageName in SKIP || !sbn.isClearable) continue
            val n = sbn.notification ?: continue
            if (n.flags and Notification.FLAG_GROUP_SUMMARY != 0) continue
            val x = n.extras
            val title = x?.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
            val text = (x?.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: x?.getCharSequence(Notification.EXTRA_TEXT))?.toString()?.trim().orEmpty()
            if (title.isEmpty() && text.isEmpty()) continue
            val app = runCatching { pm.getApplicationLabel(pm.getApplicationInfo(sbn.packageName, 0)).toString() }.getOrDefault(sbn.packageName)
            out.put(JSONObject().put("id", "n" + hash(sbn.key)).put("app", app).put("title", title.take(200)).put("text", text.take(500))
                .put("closable", true).put("kind", "note").put("at", sbn.postTime).put("camaps", GlucoseListener.isCamaps(sbn.packageName)))
        }
        return out
    }

    /** Closes one on the spare phone; [press] presses a box's one acknowledging button or a card's ×. Returns done, gone or refused. */
    fun close(id: String, boxes: List<JSONObject>, press: (JSONObject) -> Boolean): String {
        if (id.startsWith("d") || id.startsWith("x")) {
            val box = boxes.firstOrNull { it.optString("id") == id } ?: return "gone"
            if (!box.optBoolean("closable")) return "refused"
            return if (press(box)) "done" else "gone"
        }
        val l = GlucoseListener.instance ?: return "gone"
        val sbn = (try { l.activeNotifications ?: emptyArray() } catch (_: Exception) { emptyArray() }).firstOrNull { "n" + hash(it.key) == id } ?: return "gone"
        if (!sbn.isClearable) return "refused"
        return try { l.cancelNotification(sbn.key); "done" } catch (_: Exception) { "gone" }
    }

    // ---- the patient's main phone ----

    private const val CHANNEL = "spare_notes"
    private fun prefs(c: Context) = c.getSharedPreferences("spare_notes", Context.MODE_PRIVATE)
    fun state(c: Context): JSONArray = runCatching { JSONArray(prefs(c).getString("list", "[]")) }.getOrDefault(JSONArray())

    /** Asks the spare phone for its list; a new one becomes a notification here, one that's gone there is removed here. */
    fun fetch(c: Context) {
        val list = JSONArray(CamapsPeer.fetchNotes(c))
        val before = state(c)
        val old = (0 until before.length()).map { before.getJSONObject(it).getString("id") }.toSet()
        val now = (0 until list.length()).map { list.getJSONObject(it) }
        prefs(c).edit().putString("list", list.toString()).putLong("at", System.currentTimeMillis()).apply()
        val nm = c.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "From the spare phone", NotificationManager.IMPORTANCE_HIGH))
        for (n in now) if (n.getString("id") !in old) show(c, nm, n)
        for (id in old) if (now.none { it.getString("id") == id }) nm.cancel(id, 7)
    }
    private fun show(c: Context, nm: NotificationManager, n: JSONObject) {
        val id = n.getString("id")
        val open = PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val b = Notification.Builder(c, CHANNEL).setSmallIcon(android.R.drawable.stat_notify_more)
            .setContentTitle("Spare phone · " + n.optString("app") + (n.optString("title").takeIf { it.isNotEmpty() }?.let { ": $it" } ?: ""))
            .setContentText(n.optString("text")).setStyle(Notification.BigTextStyle().bigText(n.optString("text")))
            .setContentIntent(open).setAutoCancel(false)
        if (n.optBoolean("closable")) {
            val close = PendingIntent.getBroadcast(c, id.hashCode(), Intent(c, SpareNoteReceiver::class.java).putExtra("id", id), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            b.addAction(Notification.Action.Builder(null, if (n.optString("kind") == "box") "Press " + n.getJSONArray("buttons").getString(0) + " on spare" else "Close on spare", close).build())
        } else if (n.optString("kind") != "note") b.setSubText("Close or answer this on the spare phone itself")
        runCatching { nm.notify(id, 7, b.build()) }
    }
    /** Closes it on the spare phone (from the notification's button or Gluco's list); returns a text for the patient. */
    fun close(c: Context, id: String): String = try {
        when (CamapsPeer.sendNow(c, "close:$id")) {
            "done" -> { c.getSystemService(NotificationManager::class.java).cancel(id, 7); runCatching { fetch(c) }; "Closed on the spare phone" }
            "refused" -> "That one has to be answered on the spare phone itself"
            "gone" -> { c.getSystemService(NotificationManager::class.java).cancel(id, 7); runCatching { fetch(c) }; "It's already gone on the spare phone" }
            else -> "The spare phone needs Gluco 1.3.6 or newer for this"
        }
    } catch (e: Exception) { CamapsPeer.failed(c, e); "Couldn't reach the spare phone: " + (e.message ?: "") }
}

class SpareNoteReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val id = i.getStringExtra("id") ?: return
        val pending = goAsync()
        Thread {
            try {
                val msg = SpareNotes.close(c.applicationContext, id)
                android.os.Handler(android.os.Looper.getMainLooper()).post { android.widget.Toast.makeText(c.applicationContext, msg, android.widget.Toast.LENGTH_SHORT).show() }
            } finally { pending.finish() }
        }.start()
    }
}
