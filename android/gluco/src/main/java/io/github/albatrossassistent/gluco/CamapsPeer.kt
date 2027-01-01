package io.github.albatrossassistent.gluco

import android.content.Context
import android.net.ConnectivityManager
import android.util.Base64
import org.json.JSONObject
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Phone to phone, nothing in between: the spare (companion) phone listens on the home network, the patient's phone tells it
 * whether CamAPS is open there ("open", "entering" while a meal or bolus is typed, "closed").
 *
 * Pairing, either way: the patient's phone scans the spare phone's QR code (address, port, pairing id and the 16-digit code), or
 * only the 16 digits are typed in, and the patient's phone then looks for the spare phone on the home network by itself. The code
 * is never sent: it only makes the key (AES-GCM) that seals every message, so someone watching the network can neither send nor
 * read anything. (Someone who sees the spare phone's screen could pair: keep it where only you see it, or make a new code.)
 * A message also carries its time and is answered once only, so a recording of one is no use.
 */
internal object CamapsPeer {
    const val PORT = 48620
    private const val PREFS = "camaps_peer"
    private fun p(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private fun sha(t: String) = MessageDigest.getInstance("SHA-256").digest(t.toByteArray())
    private fun key(code: String, id: String) = SecretKeySpec(sha("gluco-peer-v1:$code:$id"), "AES")
    /** the pairing id when only the 16 digits were typed in: made from the code, so the patient's phone needs nothing else */
    fun digitsId(code: String) = sha("gluco-peer-id:$code").take(4).joinToString("") { "%02x".format(it) }
    private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)
    private fun random(n: Int, digits: Boolean): String {
        val r = SecureRandom()
        return if (digits) (1..n).joinToString("") { r.nextInt(10).toString() } else (1..n).joinToString("") { "%x".format(r.nextInt(16)) }
    }

    // ---- the spare phone ----
    fun code(c: Context): String = p(c).getString("code", null) ?: random(16, true).also { p(c).edit().putString("code", it).apply() }
    fun id(c: Context): String = p(c).getString("id", null) ?: random(8, false).also { p(c).edit().putString("id", it).apply() }
    fun renew(c: Context) = p(c).edit().remove("code").remove("id").apply()
    /** the Wi-Fi itself, also when a VPN or mobile data is this phone's way to the internet: the two phones meet there */
    private fun wifi(c: Context): android.net.Network? {
        val cm = c.getSystemService(ConnectivityManager::class.java)
        @Suppress("DEPRECATION") val all = cm.allNetworks.toList()
        return all.firstOrNull { n -> cm.getNetworkCapabilities(n)?.let { it.hasTransport(android.net.NetworkCapabilities.TRANSPORT_WIFI) && !it.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN) } == true }
    }
    fun ip(c: Context): String? {
        val cm = c.getSystemService(ConnectivityManager::class.java)
        for (n in listOfNotNull(wifi(c), cm.activeNetwork)) {
            val a = cm.getLinkProperties(n)?.linkAddresses?.map { it.address }?.firstOrNull { it is Inet4Address && !it.isLoopbackAddress }?.hostAddress
            if (a != null) return a
        }
        return null
    }
    /** Tailscale (or another tunnel) gives its own address in 100.64.0.0/10 */
    private fun tailnet(a: String) = a.split(".").let { it.size == 4 && it[0] == "100" && (it[1].toIntOrNull() ?: 0) in 64..127 }
    /** every IPv4 address of this phone (Wi-Fi first, then a Tailscale one): the other phone may reach it on any of them */
    fun addrs(): List<String> = runCatching {
        java.net.NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback }
            .flatMap { it.inetAddresses.toList() }.filterIsInstance<Inet4Address>().filter { !it.isLinkLocalAddress }.mapNotNull { it.hostAddress }
    }.getOrDefault(emptyList()).distinct().sortedBy { if (tailnet(it)) 1 else 0 }
    /**
     * this phone's own IPv6 address on the Wi-Fi that stays (not a temporary one): with IPv6 port sharing in the router (FRITZ!Box)
     * the other phone reaches it there from anywhere
     */
    fun outside(c: Context): String? = runCatching {
        val cm = c.getSystemService(ConnectivityManager::class.java)
        val n = wifi(c) ?: return null
        cm.getLinkProperties(n)?.linkAddresses?.firstOrNull { la ->
            val a = la.address
            a is java.net.Inet6Address && !a.isLinkLocalAddress && !a.isSiteLocalAddress && !a.isLoopbackAddress &&
                (a.address[0].toInt() and 0xfe) != 0xfc &&                       // not a home-only (ULA) address
                (la.flags and android.system.OsConstants.IFA_F_TEMPORARY) == 0     // not one of the changing privacy addresses
        }?.address?.hostAddress?.substringBefore('%')
    }.getOrNull()
    /** this phone's Tailscale address, if Tailscale is on */
    fun tailscale(): String? = addrs().firstOrNull(::tailnet)
    private fun socket(c: Context): Socket = runCatching { wifi(c)?.socketFactory?.createSocket() }.getOrNull() ?: Socket()
    /** What the QR code holds: address, port, pairing id and the 16 digits, so scanning it alone pairs. */
    fun qr(c: Context): String? = ip(c)?.let { "gluco-peer:2:$it:$PORT:${id(c)}:${code(c)}" }
    fun spaced(code: String) = code.chunked(4).joinToString(" ")

    /** the messages a spare phone answers; anything else is dropped */
    internal fun known(state: String) = state in setOf("open", "entering", "closed", "hello", "wake", "status", "adbon", "adboff", "chart", "addrs", "notes", "closeall", "version", "update", "guardoff") ||
        Regex("^(close|pic):[dnx][0-9a-f]{12}$").matches(state)

    /**
     * Every sealed message counts once, for two minutes around its time. The phone sends several at the same moment (what the
     * spare is doing, its notifications, the graph…) and they can overtake each other on the way: until 1.9.0 only one newer than
     * the last was answered, so the overtaken ones were dropped and their data never arrived.
     */
    internal class Once {
        private val seen = HashMap<String, Long>()
        /** [seal]: the message's own random number (its AES-GCM nonce; changing it makes the message unreadable) */
        @Synchronized fun accept(at: Long, seal: String, now: Long): Boolean {
            if (at < now - 120_000L || at > now + 120_000L) return false
            seen.values.removeAll { it < now - 120_000L }
            return seen.putIfAbsent(seal, at) == null
        }
    }

    class Server(private val c: Context, private val onSignal: (String) -> String?) {
        @Volatile private var running = false
        private var socket: ServerSocket? = null
        /** false once the listening ended by itself (another app had the port, Android closed it): Caretaker starts it again */
        val alive get() = running
        private val once = Once()
        fun start() {
            if (running) return
            running = true
            Thread {
                try {
                    // also reachable from the internet (IPv6 port sharing in the router): each caller gets its own short-lived
                    // thread, at most 10 at once, 3 s each; one that doesn't send a sealed message in time is dropped
                    val s = ServerSocket(PORT); socket = s
                    val slots = java.util.concurrent.Semaphore(10)
                    while (running) {
                        val client = try { s.accept() } catch (_: Exception) { break }
                        if (!slots.tryAcquire()) { try { client.close() } catch (_: Exception) {}; continue }
                        Thread {
                            try { handle(client) } catch (_: Exception) {} finally { try { client.close() } catch (_: Exception) {}; slots.release() }
                        }.start()
                    }
                } catch (_: Exception) {}
                running = false
            }.start()
        }
        fun stop() { running = false; try { socket?.close() } catch (_: Exception) {}; socket = null }

        private fun handle(client: Socket) {
            client.soTimeout = 3000
            val line = client.getInputStream().bufferedReader().let { r ->
                val sb = StringBuilder()
                while (sb.length < 2048) { val ch = r.read(); if (ch < 0 || ch == '\n'.code) break; sb.append(ch.toChar()) }
                sb.toString()
            }
            val (iv, ct) = line.trim().split(".").takeIf { it.size == 2 }?.map { Base64.decode(it, Base64.DEFAULT) } ?: return
            // sealed with the QR code's pairing id, or (paired by the digits alone) with the one made from the code
            var used = id(c)
            val plain = try { decrypt(code(c), used, iv, ct) } catch (_: javax.crypto.AEADBadTagException) { used = digitsId(code(c)); decrypt(code(c), used, iv, ct) }
            val j = JSONObject(plain)
            val at = j.getLong("t"); val state = j.getString("s")
            if (!once.accept(at, line.trim().substringBefore('.'), System.currentTimeMillis()) || !known(state)) return
            p(c).edit().putLong("heardAt", System.currentTimeMillis()).apply()
            // "wake" is answered with what the spare phone could do: "ok opened" or "ok locked"
            // "chart": the spare phone's readings of CamAPS's graph, sealed with the same key (they are health data)
            val reply = if (state == "addrs") "ok " + (addrs() + listOfNotNull(outside(c))).joinToString(",")
                else if (state == "chart") "ok " + seal(code(c), used, CamapsWide.export(c).put("phone", Caretaker.report(c)).toString())
                // "notes": the notifications and CamAPS's message box here (SpareNotes), sealed: they can say private things
                else if (state == "notes") "ok " + seal(code(c), used, onSignal("notes") ?: "[]")
                // "pic:<id>": a picture of one of them (JPEG, base64; empty: none), sealed as well
                else if (state.startsWith("pic:")) "ok " + seal(code(c), used, onSignal(state) ?: "")
                else onSignal(state)?.let { "ok $it" } ?: "ok"
            client.getOutputStream().apply { write("$reply\n".toByteArray()); flush() }
        }
    }

    private fun decrypt(code: String, id: String, iv: ByteArray, ct: ByteArray): String {
        val ci = Cipher.getInstance("AES/GCM/NoPadding")
        ci.init(Cipher.DECRYPT_MODE, key(code, id), GCMParameterSpec(128, iv))
        return String(ci.doFinal(ct))
    }

    // ---- the patient's phone ----
    private fun spare(c: Context): List<String>? = p(c).getString("spare", null)?.split("|")?.takeIf { it.size == 4 }
    fun paired(c: Context) = spare(c) != null
    /**
     * A QR code was scanned. The spare phone's own (Gluco 1.2.57+) holds the digits too: paired right away, returns null or an
     * error text. An older one holds only the address: kept until the digits are typed in, returns "digits".
     */
    fun scanned(c: Context, raw: String): String? {
        Regex("^gluco-peer:2:((?:\\d{1,3}\\.){3}\\d{1,3}):(\\d{1,5}):([0-9a-f]{8}):(\\d{16})$").matchEntire(raw.trim())?.let { m ->
            val (ip, port, id, code) = m.destructured
            val err = pair(c, ip, port, id, code) ?: return null
            // the spare phone may have a new address on the Wi-Fi since: look for it with the same code
            return if (err.contains("reach")) search(c, code, id) else err
        }
        val m = Regex("^gluco-peer:1:((?:\\d{1,3}\\.){3}\\d{1,3}):(\\d{1,5}):([0-9a-f]{8})$").matchEntire(raw.trim()) ?: return "That isn't the code from the spare phone"
        p(c).edit().putString("pending", m.groupValues[1] + "|" + m.groupValues[2] + "|" + m.groupValues[3]).apply()
        return "digits"
    }
    fun pending(c: Context) = p(c).getString("pending", null) != null
    /** try one spare phone: pair and prove it by sending one message. Returns an error text or null. */
    private fun pair(c: Context, ip: String, port: String, id: String, code: String): String? {
        val old = p(c).getString("spare", null)
        p(c).edit().putString("spare", "$ip|$port|$id|$code").remove("lastAddr").apply()
        val err = try { sendNow(c, "hello"); null } catch (e: Exception) { e.message ?: "No answer" }
        if (err != null) { if (old == null) p(c).edit().remove("spare").apply() else p(c).edit().putString("spare", old).apply(); return "The spare phone didn't accept it: $err" }
        p(c).edit().remove("pending").remove("error").apply()
        Caretaker.start(c)
        learn(c)
        return null
    }
    /** ask the spare phone for its other addresses (its Tailscale one), so it is reached also away from home */
    fun learn(c: Context) = try {
        val list = sendNow(c, "addrs").split(",").map { it.trim() }.filter { Regex("^(\\d{1,3}\\.){3}\\d{1,3}$").matches(it) || Regex("^[0-9a-fA-F:]{3,39}$").matches(it) }
        if (list.isNotEmpty()) p(c).edit().putString("addrs", list.joinToString(",")).putLong("addrsAt", System.currentTimeMillis()).apply()
        true
    } catch (_: Exception) { false }
    // the spare phone's other addresses it told (Tailscale, IPv6), and an address typed in by hand (a MyFRITZ name)
    private fun others(c: Context, home: String) = (listOf(p(c).getString("outside", "")!!) + p(c).getString("addrs", "")!!.split(","))
        .map { it.trim() }.filter { it.isNotEmpty() && it != home }.distinct()
    /** the address the spare phone has from outside, typed in on this phone: a MyFRITZ name (or an IPv6 address); "" removes it */
    fun setOutside(c: Context, host: String): String? {
        val h = host.trim().removePrefix("https://").removePrefix("http://").trim('/', '[', ']')
        if (h.isNotEmpty() && !Regex("^[A-Za-z0-9.:-]{3,253}$").matches(h)) return "That isn't an address"
        p(c).edit().putString("outside", h).remove("lastAddr").apply(); return null
    }
    /**
     * The 16 digits were typed in. After an old QR code: pair with that address. Otherwise look for the spare phone on this
     * Wi-Fi (every address of the home network, on Gluco's port) and pair with the one that accepts the code.
     */
    fun finish(c: Context, digits: String): String? {
        val code = digits.filter { it.isDigit() }
        if (code.length != 16) return "The code has 16 digits"
        p(c).getString("pending", null)?.split("|")?.let { return pair(c, it[0], it[1], it[2], code) }
        return search(c, code, digitsId(code))
    }
    private fun search(c: Context, code: String, id: String): String? {
        val me = ip(c) ?: return "This phone isn't on Wi-Fi. Connect it to the same Wi-Fi as the spare phone"
        val net = me.substringBeforeLast('.')
        val pool = java.util.concurrent.Executors.newFixedThreadPool(48)
        val open = try {
            (1..254).map { "$net.$it" }.filter { it != me }.map { host -> pool.submit<String?> {
                try { socket(c).use { s -> s.connect(InetSocketAddress(host, PORT), 700); host } } catch (_: Exception) { null }
            } }.mapNotNull { runCatching { it.get() }.getOrNull() }
        } finally { pool.shutdownNow() }
        if (open.isEmpty()) return "No spare phone found on this phone's Wi-Fi (this phone is $me). The spare phone must be on the same Wi-Fi, not a guest Wi-Fi, with Gluco set as the spare phone"
        for (host in open) for (i in listOf(id, digitsId(code)).distinct()) if (pair(c, host, PORT.toString(), i, code) == null) return null
        return "Found the spare phone, but the code didn't match: check the 16 digits"
    }
    fun forget(c: Context) = p(c).edit().remove("spare").remove("pending").remove("addrs").remove("lastAddr").remove("dataAt").remove("dataValues").apply().also { SpareValues.clear(c) }

    /** Throws when the spare phone can't be reached or didn't accept the message (wrong code or a clock that is far off). */
    fun sendNow(c: Context, state: String): String {
        val (ip, port, id, code) = spare(c) ?: throw IllegalStateException("not paired")
        val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
        val ci = Cipher.getInstance("AES/GCM/NoPadding")
        ci.init(Cipher.ENCRYPT_MODE, key(code, id), GCMParameterSpec(128, iv))
        val ct = ci.doFinal(JSONObject().put("s", state).put("t", System.currentTimeMillis()).toString().toByteArray())
        // its home address the usual way first (over a home VPN too), then straight over this phone's Wi-Fi (past another VPN),
        // then its other addresses (Tailscale: reachable from anywhere)
        // the address that answered last time is tried first, so away from home it doesn't wait for the home one each time
        val last = p(c).getString("lastAddr", ip)
        val tries = (listOf<Pair<() -> Socket, String>>({ Socket() } to ip) + (if (wifi(c) != null) listOf<Pair<() -> Socket, String>>({ socket(c) } to ip) else emptyList()) +
            others(c, ip).map { a -> Pair<() -> Socket, String>({ Socket() }, a) }).sortedBy { if (it.second == last) 0 else 1 }
        val sock = tries.firstNotNullOfOrNull { (make, a) ->
            val s = make()
            try { s.connect(InetSocketAddress(a, port.toInt()), 2500); if (a != last) p(c).edit().putString("lastAddr", a).apply()
                if (!atHome(c, ip) && a != p(c).getString("farAddr", "")) p(c).edit().putString("farAddr", a).apply(); s }
            catch (_: java.io.IOException) { try { s.close() } catch (_: Exception) {}; null }
        } ?: throw IllegalStateException("can't reach it at ${(listOf(ip) + others(c, ip)).joinToString(" or ")} (this phone: ${ip(c) ?: "not on Wi-Fi"}${tailscale()?.let { ", Tailscale $it" } ?: ""}). Both phones must be on the same Wi-Fi, or both on Tailscale")
        sock.use { s ->
            s.soTimeout = 8000
            s.getOutputStream().apply { write((b64(iv) + "." + b64(ct) + "\n").toByteArray()); flush() }
            val answer = s.getInputStream().bufferedReader().readLine() ?: ""
            if (answer != "ok" && !answer.startsWith("ok ")) throw IllegalStateException("wrong code")
            p(c).edit().putLong("sentAt", System.currentTimeMillis()).putString("error", "").apply()
            return answer.removePrefix("ok").trim()
        }
    }
    /** what the spare phone said it is doing (asked every 10 s while Gluco is open on this phone) */
    fun doing(c: Context, text: String) { if (text.isNotEmpty()) p(c).edit().putString("doing", text.take(300)).putLong("doingAt", System.currentTimeMillis()).apply() }
    fun version(c: Context, v: String) = p(c).edit().putString("spareVersion", v.take(20)).apply()
    /** for the page: is the spare phone answering, and when did its values come */
    fun stamp(c: Context) = p(c).getString("error", "") + "/" + p(c).getLong("dataAt", 0)
    fun failed(c: Context, e: Exception) = p(c).edit().putString("error", e.message ?: e.javaClass.simpleName).apply()

    // ---- for Caretaker ----
    fun onWifi(c: Context) = wifi(c) != null
    fun vpn(c: Context): Boolean { val cm = c.getSystemService(ConnectivityManager::class.java)
        @Suppress("DEPRECATION") return cm.allNetworks.any { cm.getNetworkCapabilities(it)?.hasTransport(android.net.NetworkCapabilities.TRANSPORT_VPN) == true } }
    fun heardAt(c: Context) = p(c).getLong("heardAt", 0)
    fun sentAt(c: Context) = p(c).getLong("sentAt", 0)
    private fun atHome(c: Context, home: String) = wifi(c) != null && ip(c)?.substringBeforeLast('.') == home.substringBeforeLast('.')
    /** the spare phone has a new address on this Wi-Fi: look for it with the same code */
    fun find(c: Context): Boolean = spare(c)?.let { (_, _, id, code) -> search(c, code, id) == null } ?: false
    /**
     * Which way this phone has to the spare phone right now: "home" (same Wi-Fi), "tailscale" (on both), "outside" (an address
     * that has answered away from home before). None of these, so its silence means nothing: "none" (away from home), "offline"
     * (no internet here) or "asleep" (Android keeps this phone's apps off the network).
     */
    fun way(c: Context): String {
        val pm = c.getSystemService(android.os.PowerManager::class.java)
        if (pm.isDeviceIdleMode && !pm.isIgnoringBatteryOptimizations(c.packageName)) return "asleep"
        val home = spare(c)?.get(0) ?: return "none"
        if (atHome(c, home)) return "home"
        val cm = c.getSystemService(ConnectivityManager::class.java); val net = cm.activeNetwork
        if (net == null || cm.getNetworkCapabilities(net)?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED) != true) return "offline"
        if (cm.isActiveNetworkMetered && cm.restrictBackgroundStatus == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED) return "asleep"
        if (tailscale() != null && others(c, home).any(::tailnet)) return "tailscale"
        val far = p(c).getString("farAddr", "")!!
        val v6 = cm.getLinkProperties(net)?.linkAddresses?.any { it.address is java.net.Inet6Address && !it.address.isLinkLocalAddress } == true
        val usable = when {
            far.isEmpty() || tailnet(far) -> false
            Regex("^(\\d{1,3}\\.){3}\\d{1,3}$").matches(far) -> vpn(c)       // a home address: only over a VPN into the home
            far.contains(':') -> v6
            else -> true
        }
        return if (usable) "outside" else "none"
    }

    private fun seal(code: String, id: String, text: String): String {
        val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
        val ci = Cipher.getInstance("AES/GCM/NoPadding")
        ci.init(Cipher.ENCRYPT_MODE, key(code, id), GCMParameterSpec(128, iv))
        return b64(iv) + "." + b64(ci.doFinal(text.toByteArray()))
    }
    private fun open(code: String, id: String, sealed: String): String {
        val (iv, ct) = sealed.trim().split(".").takeIf { it.size == 2 }?.map { Base64.decode(it, Base64.DEFAULT) } ?: throw IllegalStateException("no graph sent")
        val ci = Cipher.getInstance("AES/GCM/NoPadding")
        ci.init(Cipher.DECRYPT_MODE, key(code, id), GCMParameterSpec(128, iv))
        return String(ci.doFinal(ct))
    }
    /** the patient's phone: fetch the spare phone's readings of CamAPS's graph (basal, markers) and keep them if newer than ours */
    fun fetchChart(c: Context): Boolean {
        val (_, _, id, code) = spare(c) ?: return false
        val j = JSONObject(open(code, id, sendNow(c, "chart")))
        // an older Gluco on the spare phone sends no "values": the page then says it needs the update
        p(c).edit().putLong("dataAt", System.currentTimeMillis()).putBoolean("dataValues", j.has("values")).apply()
        runCatching { Caretaker.heard(c, j.optJSONObject("phone")) }
        val values = SpareValues.import(c, j.optJSONObject("values"))
        return CamapsWide.import(c, j) || values
    }

    /** the patient's phone: the spare phone's notifications and CamAPS message box (SpareNotes), as JSON */
    fun fetchNotes(c: Context): String {
        val (_, _, id, code) = spare(c) ?: throw IllegalStateException("not paired")
        return open(code, id, sendNow(c, "notes"))
    }
    /** the patient's phone: a picture of one of them as it looks on the spare phone (JPEG), or null */
    fun fetchPicture(c: Context, note: String): ByteArray? {
        val (_, _, id, code) = spare(c) ?: return null
        return open(code, id, sendNow(c, "pic:$note")).takeIf { it.isNotEmpty() }?.let { Base64.decode(it, Base64.DEFAULT) }
    }

    fun state(c: Context, companion: Boolean): JSONObject {
        val j = JSONObject().put("paired", paired(c)).put("pending", pending(c)).put("sentAt", p(c).getLong("sentAt", 0))
            .put("error", p(c).getString("error", "")).put("heardAt", p(c).getLong("heardAt", 0))
            .put("dataAt", p(c).getLong("dataAt", 0)).put("dataValues", p(c).getBoolean("dataValues", true)).put("doing", p(c).getString("doing", "")).put("doingAt", p(c).getLong("doingAt", 0)).put("update", FarUpdate.text).put("version", p(c).getString("spareVersion", ""))
            .put("addrs", p(c).getString("addrs", "")).put("tailscale", tailscale() ?: "")
            .put("outside", p(c).getString("outside", "")).put("myIpv6", outside(c) ?: "").put("lastAddr", p(c).getString("lastAddr", ""))
        if (companion) j.put("qr", qr(c) ?: JSONObject.NULL).put("code", spaced(code(c)))
        return j
    }
}
