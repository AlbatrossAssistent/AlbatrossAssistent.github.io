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
 * shown but never pressed, so nothing that changes therapy can be set off from the other phone. "Close all" ("closeall") closes
 * exactly the ones that could also be closed one by one.
 *
 * "pic:<id>" gives a picture of one as it looks on the spare phone; the main phone shows it in its notification and its list.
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
    private val CLOSE_WORDS = setOf("close", "dismiss", "schließen", "ausblenden", "entfernen", "verwerfen", "x", "×", "✕", "✖",
        "quittieren und ablehnen", "acknowledge and dismiss")   // the × of a warning ("Warnmeldung": sensor connection lost…)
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
    /**
     * A message card, not a whole page: under half the phone's screen. A warning ("Warnmeldung") is a small window of its own, so
     * the window's height alone says nothing (card 666 px in a 750 px window on a 2400 px screen).
     */
    internal fun isSmall(card: Int, window: Int, display: Int) = card < maxOf(window, display) / 2
    /** CamAPS's Information panel (insulin, pump, sensor), which Gluco opens to read: not a message, though it has the same × */
    internal fun isInfoPanel(words: List<String>) = words.firstOrNull() == "Information"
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
            if (card == null || words.isEmpty() || isInfoPanel(words)) continue
            val cr = android.graphics.Rect().also(card::getBoundsInScreen)
            val small = isSmall(cr.height(), screen.height(), android.content.res.Resources.getSystem().displayMetrics.heightPixels)
            val all = words.joinToString(" ")
            val closable = small && !editable
            val id = "x" + hash(all)
            android.util.Log.i("GlucoNotes", "card $id closable=$closable small=$small editable=$editable x=${x.viewIdResourceName}/${x.contentDescription}/${x.className} texts=${words.size}")
            if (press != null) { if (id == press && closable) { var b: AccessibilityNodeInfo? = x; while (b != null && !b.isClickable) b = b.parent
                return if (b?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true) listOf(JSONObject().put("pressed", true)) else emptyList() }; continue }
            out.add(JSONObject().put("id", id).put("app", "CamAPS FX").put("title", words.first().take(200)).put("text", words.drop(1).joinToString(" · ").take(500))
                .put("buttons", JSONArray().put("×")).put("closable", closable).put("kind", "card").put("at", System.currentTimeMillis())
                .put("bounds", JSONArray(listOf(cr.left, cr.top, cr.right, cr.bottom))))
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

    /** Closes everything that [list] offers to close; what asks something stays. Returns "done <closed> <still open>". */
    fun closeAll(c: Context, boxes: () -> List<JSONObject>, press: (JSONObject) -> Boolean): String {
        var closed = 0
        // one message can hide the next: look again after each, a few times (the main phone waits 4 s for the answer)
        for (round in 0 until 4) {
            val box = boxes().firstOrNull { it.optBoolean("closable") } ?: break
            if (press(box)) closed++
            Thread.sleep(400)
        }
        val open = list(c, emptyList())
        for (i in 0 until open.length()) if (close(open.getJSONObject(i).getString("id"), emptyList()) { false } == "done") closed++
        return "done $closed ${boxes().size}"
    }

    /** One of this phone's notifications, drawn the way Android shows it opened up (on the main thread). */
    fun draw(c: Context, id: String): android.graphics.Bitmap? = try {
        val n = GlucoseListener.instance?.activeNotifications?.firstOrNull { "n" + hash(it.key) == id }?.notification
        if (n == null) null else {
            val b = Notification.Builder.recoverBuilder(c, n)
            @Suppress("DEPRECATION") val views = n.bigContentView ?: b.createBigContentView() ?: n.contentView ?: b.createContentView()
            val m = c.resources.displayMetrics
            val width = minOf(m.widthPixels, m.heightPixels) - (24 * m.density).toInt()
            val frame = android.widget.FrameLayout(c)
            val night = c.resources.configuration.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK == android.content.res.Configuration.UI_MODE_NIGHT_YES
            frame.setBackgroundColor(if (night) 0xFF1F1F1F.toInt() else 0xFFFFFFFF.toInt())
            frame.addView(views.apply(c, frame))
            frame.measure(android.view.View.MeasureSpec.makeMeasureSpec(width, android.view.View.MeasureSpec.EXACTLY),
                android.view.View.MeasureSpec.makeMeasureSpec((400 * m.density).toInt(), android.view.View.MeasureSpec.AT_MOST))
            frame.layout(0, 0, frame.measuredWidth, frame.measuredHeight)
            if (frame.measuredHeight < 20) null
            else android.graphics.Bitmap.createBitmap(frame.measuredWidth, frame.measuredHeight, android.graphics.Bitmap.Config.ARGB_8888).also { frame.draw(android.graphics.Canvas(it)) }
        }
    } catch (e: Exception) { android.util.Log.i("GlucoNotes", "no picture: ${e.javaClass.simpleName}"); null }
    /** as a small JPEG in base64, to send */
    fun jpeg(b: android.graphics.Bitmap): String {
        val s = if (b.width <= 900) b else android.graphics.Bitmap.createScaledBitmap(b, 900, maxOf(1, b.height * 900 / b.width), true)
        val out = java.io.ByteArrayOutputStream(); s.compress(android.graphics.Bitmap.CompressFormat.JPEG, 82, out)
        return android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP)
    }

    // ---- the patient's main phone ----

    // the pictures, kept in Gluco's cache for as long as the message is open on the spare phone
    private val ID = Regex("^[dnx][0-9a-f]{12}$")
    private fun pictures(c: Context) = java.io.File(c.cacheDir, "spare_notes")
    fun picture(c: Context, id: String): ByteArray? = if (!ID.matches(id)) null else runCatching { java.io.File(pictures(c), "$id.jpg").takeIf { it.exists() }?.readBytes() }.getOrNull()
    private fun fetchPicture(c: Context, id: String): Boolean = try {
        val b = if (ID.matches(id)) CamapsPeer.fetchPicture(c, id) else null
        if (b != null) { pictures(c).mkdirs(); java.io.File(pictures(c), "$id.jpg").writeBytes(b) }
        b != null
    } catch (_: Exception) { false }      // an older Gluco on the spare phone: only the text, as before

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
        val fresh = now.filter { it.getString("id") !in old }
        for (n in fresh) show(c, nm, n)              // at once with its text; the picture follows without a second sound
        for (id in old) if (now.none { it.getString("id") == id }) nm.cancel(id, 7)
        pictures(c).listFiles()?.forEach { f -> if (now.none { it.getString("id") + ".jpg" == f.name }) f.delete() }
        for (n in fresh) if (fetchPicture(c, n.getString("id")) && nm.activeNotifications.any { it.tag == n.getString("id") }) show(c, nm, n)
    }
    private fun show(c: Context, nm: NotificationManager, n: JSONObject) {
        val id = n.getString("id")
        val open = PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val b = Notification.Builder(c, CHANNEL).setSmallIcon(android.R.drawable.stat_notify_more)
            .setContentTitle("Spare phone · " + n.optString("app") + (n.optString("title").takeIf { it.isNotEmpty() }?.let { ": $it" } ?: ""))
            .setContentText(n.optString("text")).setStyle(Notification.BigTextStyle().bigText(n.optString("text")))
            .setContentIntent(open).setAutoCancel(false).setOnlyAlertOnce(true)
        picture(c, id)?.let { android.graphics.BitmapFactory.decodeByteArray(it, 0, it.size) }?.let {
            b.setStyle(Notification.BigPictureStyle().bigPicture(it).setSummaryText(n.optString("text"))) }
        if (n.optBoolean("closable")) {
            val close = PendingIntent.getBroadcast(c, id.hashCode(), Intent(c, SpareNoteReceiver::class.java).putExtra("id", id), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            b.addAction(Notification.Action.Builder(null, if (n.optString("kind") == "box") "Press " + n.getJSONArray("buttons").getString(0) + " on spare" else "Close on spare", close).build())
            val all = PendingIntent.getBroadcast(c, 0, Intent(c, SpareNoteReceiver::class.java).putExtra("id", "all"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            b.addAction(Notification.Action.Builder(null, "Close all", all).build())
        } else if (n.optString("kind") != "note") b.setSubText("Close or answer this on the spare phone itself")
        runCatching { nm.notify(id, 7, b.build()) }
    }
    /** Closes everything closable on the spare phone; returns a text for the patient. */
    fun closeAll(c: Context): String = try {
        val a = CamapsPeer.sendNow(c, "closeall").split(" ")
        runCatching { fetch(c) }
        val closed = a.getOrNull(1)?.toIntOrNull() ?: 0; val left = a.getOrNull(2)?.toIntOrNull() ?: 0
        (if (closed == 0) "Nothing to close on the spare phone" else "Closed $closed on the spare phone") + (if (left > 0) ". CamAPS still shows a message: answer it there" else "")
    } catch (e: Exception) {
        if (e.message == "wrong code") "The spare phone needs Gluco 1.6.0 or newer for this" else { CamapsPeer.failed(c, e); "Couldn't reach the spare phone: " + (e.message ?: "") }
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
                val msg = if (id == "all") SpareNotes.closeAll(c.applicationContext) else SpareNotes.close(c.applicationContext, id)
                android.os.Handler(android.os.Looper.getMainLooper()).post { android.widget.Toast.makeText(c.applicationContext, msg, android.widget.Toast.LENGTH_SHORT).show() }
            } finally { pending.finish() }
        }.start()
    }
}
