package io.github.albatrossassistent.server

import org.json.JSONObject
import java.io.IOException
import java.net.Socket
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

/**
 * What the Moonbase server on Render does for a PC's connection codes (server.js: handleRelay and the /host WebSocket), here on a
 * phone at home. A PC (host.js) connects to /host and registers its codes; browsers send /relay/<code>/e2e requests, which go to the
 * PC and come back streamed. The requests are end-to-end encrypted by the browser and the PC: this server can't read them.
 * One difference: a PC can register several codes (its own and its guest code) over one connection, so requests say which code.
 */
object BuildInfo { @Volatile var version = "" }

class Hub(private val log: (String) -> Unit, var publicUrl: () -> String = { "" }) {
    companion object {
        const val MAX_BODY = 60 * 1024 * 1024
        const val MAX_WS = 80 * 1024 * 1024
        const val TIMEOUT_MS = 15 * 60 * 1000L
        val CODE_RE = Regex("^[A-Z0-9]{4}-[A-Z0-9]{4}$")
        val ALLOWED = setOf("GET /api/tags", "GET /api/ps", "GET /api/version", "POST /api/show", "POST /api/chat", "POST /api/generate", "POST /e2e")
        /** The kinds of answer a PC may give (Ollama's JSON and streams, the PC's encrypted replies); never a web page, which a
         *  made-up PC could otherwise have this server show under its own address (server.js does the same). */
        private val RELAY_TYPES = Regex("^(application/(json|x-ndjson|octet-stream)|text/(plain|event-stream))(\\s*;\\s*charset=[\\w-]+)?$", RegexOption.IGNORE_CASE)
        fun relayType(t: String): String = if (RELAY_TYPES.matches(t)) t else "application/json"
        fun sha(s: String): String = MessageDigest.getInstance("SHA-256").digest(s.toByteArray()).joinToString("") { "%02x".format(it) }
    }

    class Host(val ws: WebSocketConn, val name: String, val secretHash: String) {
        val pending = ConcurrentHashMap<String, LinkedBlockingQueue<JSONObject>>()
    }
    private val hosts = ConcurrentHashMap<String, Host>()
    private val noBan = ConcurrentHashMap.newKeySet<String>()
    private class Fail(var count: Int, val since: Long)
    private val failures = ConcurrentHashMap<String, Fail>()

    val requests = AtomicLong(); val bytesOut = AtomicLong(); val bytesIn = AtomicLong()
    fun pcs(): List<String> = hosts.values.map { it.name }.distinct()
    fun codes() = hosts.size

    private fun tooMany(ip: String): Boolean {
        val f = failures[ip] ?: return false
        if (System.currentTimeMillis() - f.since > 600_000) { failures.remove(ip); return false }
        return f.count >= 30
    }
    private fun noteFailure(ip: String) {
        val f = failures[ip]
        if (f == null || System.currentTimeMillis() - f.since > 600_000) failures[ip] = Fail(1, System.currentTimeMillis()) else synchronized(f) { f.count++ }
    }
    fun tidy() { val now = System.currentTimeMillis(); failures.entries.removeIf { now - it.value.since > 600_000 } }

    /** One HTTP request; returns false when the connection should end. */
    fun handle(req: HttpRequest, res: HttpResponse, socket: Socket): Boolean {
        if (req.method == "OPTIONS") { res.empty(204); return true }
        val p = req.path
        return when {
            p == "/host" -> { hostSocket(req, res, socket); false }
            p.startsWith("/relay/") -> relay(req, res)
            p == "/hello" -> { res.json(200, JSONObject().put("server", "moonbase").put("url", publicUrl()).put("version", BuildInfo.version)); true }
            p == "/version" -> { res.json(200, JSONObject().put("version", "").put("config", JSONObject()).put("at", System.currentTimeMillis()).put("home", true)); true }
            p == "/" -> { res.send(200, "text/plain; charset=utf-8", "Moonbase Server (a phone at home). ${pcs().size} PC(s) online.\n".toByteArray()); true }
            else -> { res.error(404, "Not found"); true }
        }
    }

    private fun relay(req: HttpRequest, res: HttpResponse): Boolean {
        val m = Regex("^/relay/([A-Za-z0-9-]+)(/.*)$").find(req.path) ?: run { res.error(404, "Bad relay path"); return true }
        var code = m.groupValues[1].uppercase().replace("-", "")
        code = code.take(4) + "-" + code.drop(4)
        val apiPath = m.groupValues[2]
        val ip = req.remote
        val exempt = code in noBan
        if (!exempt && tooMany(ip)) { res.error(429, "Too many wrong codes. Try again in 10 minutes."); return true }
        val host = if (CODE_RE.matches(code)) hosts[code] else null
        if (host == null) {
            if (!exempt) noteFailure(ip)
            res.error(404, "No device is online with that code."); return true
        }
        if (apiPath == "/status") { res.json(200, JSONObject().put("online", true).put("name", host.name).put("home", true)); return true }
        val key = "${req.method} $apiPath"
        if (key !in ALLOWED) { res.error(403, "Not allowed through the relay: $key"); return true }
        val body = req.body(MAX_BODY) ?: run { res.close = true; res.error(413, "Request too large"); return false }
        bytesIn.addAndGet(body.size.toLong())
        requests.incrementAndGet()

        val id = UUID.randomUUID().toString()
        val q = LinkedBlockingQueue<JSONObject>()
        host.pending[id] = q
        try {
            val msg = JSONObject().put("type", "req").put("id", id).put("method", req.method).put("path", apiPath).put("code", code)
            if (req.method == "POST") msg.put("body", String(body, Charsets.UTF_8))
            try { host.ws.sendText(msg.toString()) } catch (e: IOException) { res.error(502, "Device went offline"); return true }
            val until = System.currentTimeMillis() + TIMEOUT_MS
            while (true) {
                val left = until - System.currentTimeMillis()
                val ev = if (left > 0) q.poll(left, TimeUnit.MILLISECONDS) else null
                if (ev == null) { if (!res.started) res.error(502, "Timed out waiting for the device") else { res.end() }; return true }
                try {
                    when (ev.optString("type")) {
                        "head" -> if (!res.started) res.start(ev.optInt("status", 200).takeIf { it in 200..599 } ?: 200, relayType(ev.optString("contentType")))
                        "chunk" -> {
                            if (!res.started) res.start(200, "application/json")
                            val d = ev.optString("data").toByteArray()
                            bytesOut.addAndGet(d.size.toLong())
                            res.chunk(d)
                        }
                        "end" -> { if (!res.started) res.send(200, "application/json", ByteArray(0)) else res.end(); return true }
                        "fail" -> {
                            if (!res.started) res.error(502, ev.optString("error").ifEmpty { "Device error" }) else { res.close = true; res.end() }
                            return !res.close
                        }
                    }
                } catch (e: IOException) {
                    // the browser went away (stop pressed, tab closed): the PC stops working on it
                    runCatching { host.ws.sendText(JSONObject().put("type", "abort").put("id", id).toString()) }
                    return false
                }
            }
        } finally { host.pending.remove(id) }
    }

    private fun hostSocket(req: HttpRequest, res: HttpResponse, socket: Socket) {
        // nothing was written on this connection yet; each frame is flushed whole (one TLS record, not one per header byte)
        val out = socket.getOutputStream().buffered(16384)
        val ws = WebSocketConn.accept(req, socket, out, MAX_WS) ?: run { res.error(400, "WebSocket only"); return }
        socket.soTimeout = 90_000
        val mine = mutableSetOf<String>()
        log("A PC connected from ${req.remote}")
        try {
            while (true) {
                val raw = ws.read() ?: break
                bytesIn.addAndGet(raw.length.toLong())
                val msg = runCatching { JSONObject(raw) }.getOrNull() ?: continue
                when (msg.optString("type")) {
                    "register" -> {
                        val code = msg.optString("code").uppercase()
                        val secret = msg.optString("secret")
                        if (!CODE_RE.matches(code) || secret.isEmpty()) { send(ws, JSONObject().put("type", "error").put("error", "Invalid code or secret")); continue }
                        val existing = hosts[code]
                        if (existing != null && existing.secretHash != sha(secret)) { send(ws, JSONObject().put("type", "error").put("error", "code-in-use").put("code", code)); continue }
                        if (existing != null && existing.ws !== ws) { failAll(existing, "Device reconnected"); existing.ws.close() }
                        val name = msg.optString("name").ifEmpty { "PC" }.take(60)
                        hosts[code] = Host(ws, name, sha(secret))
                        mine += code
                        if (msg.optBoolean("noBan")) noBan += code else noBan -= code
                        log("$name is online ($code)")
                        send(ws, JSONObject().put("type", "registered").put("code", code).put("ip", req.remote))
                    }
                    "options" -> for (c in mine) if (msg.optBoolean("noBan")) noBan += c else noBan -= c
                    else -> {
                        val id = msg.optString("id")
                        for (c in mine) {
                            val q = hosts[c]?.takeIf { it.ws === ws }?.pending?.get(id) ?: continue
                            q.offer(msg); break
                        }
                    }
                }
            }
        } finally {
            ws.close()
            for (c in mine) {
                val h = hosts[c]
                if (h != null && h.ws === ws) { hosts.remove(c); failAll(h, "Device went offline"); log("${h.name} went offline ($c)") }
            }
        }
    }
    private fun failAll(h: Host, why: String) { for (q in h.pending.values) q.offer(JSONObject().put("type", "fail").put("error", why)) }
    private fun send(ws: WebSocketConn, o: JSONObject) { runCatching { ws.sendText(o.toString()) } }

    /** Every 30 s: pings each PC, drops the ones that stopped answering. */
    fun keepAlive() {
        val now = System.currentTimeMillis()
        for (ws in hosts.values.map { it.ws }.distinct()) {
            if (now - ws.lastHeard > 75_000) ws.close() else runCatching { ws.ping() }
        }
        tidy()
    }
}
