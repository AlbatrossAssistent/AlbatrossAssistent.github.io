package io.github.albatrossassistent.shortcuts

import android.app.Notification
import android.content.Context
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.provider.Telephony
import android.service.notification.StatusBarNotification
import android.telecom.TelecomManager
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import androidx.core.os.BundleCompat
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/**
 * Who calls, and who writes what: for the triggers "Call" and "Message". Both read it from the notification the phone app or the messenger
 * shows, so no right to the call list or the messages is needed. Names and texts are only handed to the shortcut that asked for them.
 */
object Talk {
    // ---------- the part that needs no phone ----------
    private fun digits(s: String) = s.filter { it.isDigit() }
    fun isNumber(s: String) = digits(s).length >= 3 && s.all { it.isDigit() || it in " +-()/.*#\u00a0\u202a\u202c\u2066\u2069" }
    /** +49 170 1234567 and 0170 1234567 are the same one */
    fun same(a: String, b: String): Boolean { val x = digits(a); val y = digits(b); return x.length >= 3 && (x == y || minOf(x.length, y.length) >= 7 && x.takeLast(8) == y.takeLast(8)) }
    /** who: any, contact, unknown or name; want: names or numbers with | between them; known: yes, no, or empty when nobody can tell */
    fun fits(who: String, want: String, name: String, number: String, known: String) = when (who) {
        "contact" -> known == "yes"
        "unknown" -> known == "no"
        "name" -> want.split("|").map { it.trim() }.any { w -> w.isNotEmpty() && if (isNumber(w)) same(w, number) else name.contains(w, true) }
        else -> true
    }
    /** for reading aloud: no addresses of web pages letter by letter, no names of little pictures */
    fun aloud(s: String, link: String): String {
        val b = StringBuilder(); var i = 0; val t = Regex("(https?://|www\\.)\\S+").replace(s) { link }
        while (i < t.length) { val c = t.codePointAt(i); i += Character.charCount(c); if (c >= 0x1F000 || c in 0x2190..0x2BFF || c == 0xFE0F || c == 0x200D || c == 0x20E3) b.append(' ') else b.appendCodePoint(c) }
        return b.toString().replace(Regex("[ \\t]+"), " ").replace(Regex(" ?\\n\\s*"), "\n").replace(Regex("([!?.,])\\1{2,}"), "$1").trim()
    }
    /** what went wrong, without the names and texts it happened with */
    fun hush(msg: String, given: Map<String, String>): String = if (given["trigger"] != "msg" && given["trigger"] != "call") msg else
        listOf("text", "name", "title", "group", "number").mapNotNull { given["trigger_$it"]?.trim() }.filter { it.length > 1 }.sortedByDescending { it.length }.fold(msg) { m, x -> m.replace(x, "…", true) }

    // ---------- on the phone ----------
    private class Who(val name: String, val number: String, val known: String)
    private val io = Executors.newSingleThreadExecutor()                                   // one after another, so nothing overtakes
    private fun soon(f: () -> Unit) = io.execute { try { f() } catch (_: Exception) {} }
    private val nobody = Who("", "", "")
    /** Android 15 hides what looks like a one-time code, and sometimes the number of a caller: then only the name of the app and this sentence are left. It is in the language of the phone, which needn't be the one of this app */
    private fun hidden(c: Context, x: Notification, last: String? = null): Boolean {
        if (Build.VERSION.SDK_INT < 35) return false; val t = last ?: x.extras.getCharSequence(Notification.EXTRA_TEXT)?.toString() ?: return false
        val l = runCatching { c.getSystemService(android.app.LocaleManager::class.java).systemLocales }.getOrNull() ?: return false
        return (0 until l.size()).any { i -> runCatching { val r = c.createConfigurationContext(android.content.res.Configuration(c.resources.configuration).apply { setLocale(l[i]) }).resources; r.getString(r.getIdentifier("redacted_notification_message", "string", "android")) == t }.getOrDefault(false) }
    }
    private fun stranger() = Who(Lang.t("Unknown number"), "", "no")

    private fun ask(c: Context, u: Uri, col: String, where: String? = null, arg: String? = null): String? = runCatching { c.contentResolver.query(u, arrayOf(col), where, arg?.let { arrayOf(it) }, null)?.use { if (it.moveToFirst()) it.getString(0) ?: "" else null } }.getOrNull()
    /** looks in the contacts only when that is allowed */
    private fun who(c: Context, name: String, uri: String): Who {
        val n = name.trim(); val number = if (uri.startsWith("tel:")) Uri.decode(uri.drop(4)) else if (isNumber(n)) n else ""
        if (n.isEmpty() && number.isEmpty()) return nobody
        if (!Allow.has(c, "contacts")) return Who(n.ifEmpty { number }, number, if (n.isEmpty() || isNumber(n)) "no" else "")
        if (number.isNotEmpty()) { val f = ask(c, Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number)), ContactsContract.PhoneLookup.DISPLAY_NAME); return if (f != null) Who(f.ifEmpty { n }, number, "yes") else Who(n.ifEmpty { number }, number, "no") }
        val p = ContactsContract.CommonDataKinds.Phone.CONTENT_URI; val tel = ask(c, p, ContactsContract.CommonDataKinds.Phone.NUMBER, ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " = ? COLLATE NOCASE", n)
        val there = tel != null || uri.startsWith("content://com.android.contacts") || ask(c, ContactsContract.Contacts.CONTENT_URI, ContactsContract.Contacts.DISPLAY_NAME_PRIMARY, ContactsContract.Contacts.DISPLAY_NAME_PRIMARY + " = ? COLLATE NOCASE", n) != null
        return Who(n, tel ?: "", if (there) "yes" else "no")
    }

    // ---------- calls ----------
    @Volatile private var caller: Pair<String, String>? = null; @Volatile private var callerAt = 0L
    private var now: Who = nobody; private var talked = false
    private val apps: MutableSet<String> = ConcurrentHashMap.newKeySet()
    private fun dialers(c: Context): Set<String> { val t = c.getSystemService(TelecomManager::class.java); return setOfNotNull(runCatching { t.defaultDialerPackage }.getOrNull(), if (Build.VERSION.SDK_INT >= 29) runCatching { t.systemDialerPackage }.getOrNull() else null, "com.android.incallui", "com.samsung.android.incallui", "com.android.dialer", "com.google.android.dialer", "com.samsung.android.dialer", "com.android.server.telecom", "com.android.phone") }
    private fun person(n: Notification): Pair<String, String> {
        val x = n.extras; val title = x.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""
        val p = if (Build.VERSION.SDK_INT >= 28) runCatching { BundleCompat.getParcelable(x, "android.callPerson", android.app.Person::class.java) ?: BundleCompat.getParcelableArrayList(x, Notification.EXTRA_PEOPLE_LIST, android.app.Person::class.java)?.firstOrNull() }.getOrNull() else null
        return (p?.let { if (Build.VERSION.SDK_INT >= 28) it.name?.toString() else null }?.ifBlank { null } ?: title) to (p?.let { if (Build.VERSION.SDK_INT >= 28) it.uri else null } ?: "")
    }
    private fun said(on: String, w: Who, via: String) = Engine.event("call", mapOf("on" to on, "full" to "1", "via" to via, "name" to w.name, "number" to w.number, "known" to w.known))
    /** the phone itself says that it rings; its notification says who it is, a moment earlier or later */
    fun phone(c: Context, was: String, state: String) {
        if (!Engine.uses("call")) return; val at = System.currentTimeMillis()
        if (state == "IDLE") { if (was.isNotEmpty()) soon { said(if (talked) "end" else "miss", now, "phone"); now = nobody; talked = false }; return }
        val new = state == "RINGING" || was != "RINGING"
        soon {
            if (new) { now = nobody; talked = false; if (Allow.has(c, "notifaccess") && Notes.me != null) while (System.currentTimeMillis() - at < 2500) { if (callerAt > at - 3000) { caller?.let { now = if (it.first.isEmpty()) stranger() else who(c, it.first, it.second) }; break }; Thread.sleep(80) } }
            if (state == "OFFHOOK") talked = true; said(if (state == "RINGING") "ring" else "answer", now, "phone")
        }
    }
    /** every notification comes by here (Reads.kt) */
    fun seen(c: Context, n: StatusBarNotification) {
        val x = n.notification; if (x.category == Notification.CATEGORY_CALL && Engine.uses("call")) {
            if (n.packageName in dialers(c)) { val p = if (hidden(c, x)) "" to "" else person(x); caller = p; callerAt = System.currentTimeMillis() }
            else if (x.extras.getInt("android.callType", if (x.fullScreenIntent != null) 1 else 0) == 1 && apps.add(n.key)) { val p = person(x); soon { said("ring", who(c, p.first, p.second), "app") } }
        } else if (Engine.uses("msg") && n.packageName !in dialers(c)) message(c, n)
    }
    fun gone(n: StatusBarNotification) { apps.remove(n.key) }

    // ---------- messages ----------
    private val had = object : LinkedHashMap<String, Long>() { override fun removeEldestEntry(e: MutableMap.MutableEntry<String, Long>?) = size > 300 }
    private val COUNT = Regex("\\s*\\(\\d+[^)]*\\)$")
    private fun message(c: Context, n: StatusBarNotification) {
        val x = n.notification; val m = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(x); val at = System.currentTimeMillis(); val app = n.packageName
        if ((m != null || x.category == Notification.CATEGORY_MESSAGE) && hidden(c, x, m?.messages?.lastOrNull()?.text?.toString())) { if (synchronized(had) { had.put("hidden:$app", at) ?: 0L } > at - 5000) return; return soon { Engine.event("msg", mapOf("app" to app, "in" to Phone.appName(app), "name" to Lang.t("Unknown sender"), "title" to Lang.t("Unknown sender"), "number" to "", "known" to "", "chat" to "direct", "group" to "", "text" to Lang.t("The text is hidden by Android"))) } }
        if (m != null) {
            val mine = m.user; val group = m.isGroupConversation; val name = if (group) COUNT.replace(m.conversationTitle?.toString() ?: "", "") else ""
            val l = m.messages.filter { q -> val p = q.person; p != null && !(p.key != null && p.key == mine.key) && !q.text.isNullOrBlank() }
            // the same notification comes again with every new message: only what is newer than the last one counts
            val last = synchronized(had) { had[n.key] }; val new = if (last == null) l.takeLast(1).filter { at - it.timestamp < 120_000 } else l.filter { it.timestamp > last }.takeLast(5)
            l.maxOfOrNull { it.timestamp }?.let { t -> synchronized(had) { had[n.key] = maxOf(t, last ?: 0L) } }
            for (q in new) tell(c, app, q.person, group, name, q.text.toString())
        } else if (x.category == Notification.CATEGORY_MESSAGE || app == runCatching { Telephony.Sms.getDefaultSmsPackage(c) }.getOrNull() && x.category == null) {
            val title = x.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString() ?: ""; val text = (x.extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: x.extras.getCharSequence(Notification.EXTRA_TEXT))?.toString() ?: ""; if (title.isBlank() || text.isBlank()) return
            val sum = (title + "\n" + text).hashCode().toLong(); if (synchronized(had) { had.put(n.key, sum) } == sum) return
            tell(c, app, Person.Builder().setName(title).build(), false, "", text)
        }
    }
    private fun tell(c: Context, app: String, p: Person?, group: Boolean, circle: String, text: String) = soon {
        val w = who(c, p?.name?.toString() ?: "", p?.uri ?: "")
        Engine.event("msg", mapOf("app" to app, "in" to Phone.appName(app), "name" to w.name, "title" to w.name, "number" to w.number, "known" to w.known, "chat" to if (group) "group" else "direct", "group" to circle, "text" to text.take(4000)))
    }
}
