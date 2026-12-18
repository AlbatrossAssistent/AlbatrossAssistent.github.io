package io.github.albatrossassistent.server

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import javax.net.ServerSocketFactory

// A small HTTP/1.1 server with WebSockets, enough for what browsers and the PC's host.js send to a Moonbase server: requests with
// a body (Content-Length or chunked), answers streamed in chunks, keep-alive, and WebSocket upgrades. One thread per connection.

class HttpRequest(val method: String, val target: String, val headers: Map<String, String>, val input: InputStream, val remote: String) {
    val path: String = target.substringBefore('?')
    fun header(name: String): String? = headers[name.lowercase()]
    private var bodyRead = false

    /** The whole body, or null when it's bigger than [max] bytes. */
    fun body(max: Int): ByteArray? {
        bodyRead = true
        val out = ByteArrayOutputStream()
        if (header("transfer-encoding")?.contains("chunked", true) == true) {
            while (true) {
                val size = readLine(input, 1024)?.substringBefore(';')?.trim()?.toIntOrNull(16) ?: throw IOException("bad chunk")
                if (size == 0) { while (!readLine(input, 8192).isNullOrEmpty()) {}; break }
                if (out.size() + size > max) return null
                copy(input, out, size.toLong())
                readLine(input, 8)
            }
        } else {
            val len = header("content-length")?.trim()?.toLongOrNull() ?: 0L
            if (len > max) return null
            copy(input, out, len)
        }
        return out.toByteArray()
    }
    /** For keep-alive: a body nobody read is skipped, so the next request starts in the right place. */
    fun skipBody() { if (!bodyRead) runCatching { body(Int.MAX_VALUE) } }

    companion object {
        fun copy(input: InputStream, out: OutputStream, n: Long) {
            val buf = ByteArray(16384); var left = n
            while (left > 0) {
                val r = input.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
                if (r < 0) throw IOException("cut off")
                out.write(buf, 0, r); left -= r
            }
        }
        /** One line without its CRLF; null at the end of the stream. */
        fun readLine(input: InputStream, max: Int): String? {
            val b = ByteArrayOutputStream()
            while (true) {
                val c = input.read()
                if (c < 0) return if (b.size() == 0) null else b.toString(Charsets.ISO_8859_1.name())
                if (c == '\n'.code) break
                if (c != '\r'.code) b.write(c)
                if (b.size() > max) throw IOException("line too long")
            }
            return b.toString(Charsets.ISO_8859_1.name())
        }
        fun read(input: InputStream, remote: String): HttpRequest? {
            var line = readLine(input, 8192) ?: return null
            while (line.isEmpty()) line = readLine(input, 8192) ?: return null
            val parts = line.split(' ')
            if (parts.size < 3) throw IOException("bad request line")
            val headers = HashMap<String, String>()
            var total = 0
            while (true) {
                val h = readLine(input, 8192) ?: throw IOException("cut off")
                if (h.isEmpty()) break
                total += h.length
                if (total > 32768 || headers.size > 100) throw IOException("headers too big")
                val i = h.indexOf(':')
                if (i > 0) headers[h.substring(0, i).trim().lowercase()] = h.substring(i + 1).trim()
            }
            return HttpRequest(parts[0].uppercase(), parts[1], headers, input, remote)
        }
    }
}

class HttpResponse(private val out: OutputStream) {
    var started = false; private set
    var finished = false; private set
    var close = false

    private fun head(status: Int, type: String, extra: String) {
        val sb = StringBuilder("HTTP/1.1 $status ${reason(status)}\r\n")
        sb.append("Access-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\n")
        sb.append("Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n")
        if (type.isNotEmpty()) sb.append("Content-Type: ").append(type).append("\r\n")
        sb.append(extra)
        if (close) sb.append("Connection: close\r\n")
        sb.append("\r\n")
        out.write(sb.toString().toByteArray(Charsets.ISO_8859_1))
        started = true
    }
    fun send(status: Int, type: String, body: ByteArray) {
        head(status, type, "Content-Length: ${body.size}\r\n")
        out.write(body); out.flush(); finished = true
    }
    fun json(status: Int, obj: org.json.JSONObject) = send(status, "application/json", obj.toString().toByteArray())
    fun error(status: Int, text: String) = json(status, org.json.JSONObject().put("error", text))
    fun empty(status: Int) = send(status, "", ByteArray(0))
    /** Starts an answer that comes in pieces (chunked). */
    fun start(status: Int, type: String) { head(status, type, "Transfer-Encoding: chunked\r\n"); out.flush() }
    fun chunk(data: ByteArray) {
        if (data.isEmpty()) return
        out.write((Integer.toHexString(data.size) + "\r\n").toByteArray()); out.write(data); out.write("\r\n".toByteArray()); out.flush()
    }
    fun end() { if (started && !finished) { out.write("0\r\n\r\n".toByteArray()); out.flush(); finished = true } }

    companion object {
        fun reason(s: Int) = when (s) {
            101 -> "Switching Protocols"; 200 -> "OK"; 204 -> "No Content"; 400 -> "Bad Request"; 403 -> "Forbidden"; 404 -> "Not Found"
            405 -> "Method Not Allowed"; 413 -> "Payload Too Large"; 429 -> "Too Many Requests"; 500 -> "Internal Server Error"
            502 -> "Bad Gateway"; 503 -> "Service Unavailable"; 504 -> "Gateway Timeout"; else -> "Status"
        }
    }
}

/** A WebSocket after the upgrade (server side: frames from the client are masked, ours aren't). */
class WebSocketConn(val socket: Socket, private val input: InputStream, private val out: OutputStream, private val maxPayload: Int) {
    private val lock = Any()
    @Volatile var open = true; private set
    @Volatile var lastHeard = System.currentTimeMillis(); private set

    fun sendText(s: String) = frame(0x1, s.toByteArray())
    fun ping() = frame(0x9, ByteArray(0))
    fun close() {
        if (!open) return
        runCatching { frame(0x8, byteArrayOf(0x03, 0xE8.toByte())) }
        open = false
        runCatching { socket.close() }
    }
    private fun frame(op: Int, data: ByteArray) {
        synchronized(lock) {
            try {
                out.write(0x80 or op)
                when {
                    data.size < 126 -> out.write(data.size)
                    data.size < 65536 -> { out.write(126); out.write(data.size shr 8); out.write(data.size and 0xff) }
                    else -> { out.write(127); for (i in 7 downTo 0) out.write(((data.size.toLong() shr (8 * i)) and 0xff).toInt()) }
                }
                out.write(data); out.flush()
            } catch (e: IOException) { open = false; runCatching { socket.close() }; throw e }
        }
    }
    private fun readFully(n: Int): ByteArray {
        val b = ByteArray(n); var off = 0
        while (off < n) { val r = input.read(b, off, n - off); if (r < 0) throw IOException("closed"); off += r }
        return b
    }
    /** The next text or binary message (pings are answered here); null when the connection closed. */
    fun read(): String? {
        val msg = ByteArrayOutputStream()
        var msgOp = -1
        try {
            while (true) {
                val h = readFully(2)
                val fin = (h[0].toInt() and 0x80) != 0
                val op = h[0].toInt() and 0x0f
                val masked = (h[1].toInt() and 0x80) != 0
                var len = (h[1].toInt() and 0x7f).toLong()
                if (len == 126L) { val e = readFully(2); len = ((e[0].toInt() and 0xff) shl 8 or (e[1].toInt() and 0xff)).toLong() }
                else if (len == 127L) { val e = readFully(8); len = 0; for (x in e) len = (len shl 8) or (x.toLong() and 0xff) }
                if (len < 0 || msg.size() + len > maxPayload) { close(); return null }
                val mask = if (masked) readFully(4) else null
                val data = readFully(len.toInt())
                if (mask != null) for (i in data.indices) data[i] = (data[i].toInt() xor mask[i and 3].toInt()).toByte()
                lastHeard = System.currentTimeMillis()
                when (op) {
                    0x8 -> { close(); return null }
                    0x9 -> { runCatching { frame(0xA, data) }; continue }
                    0xA -> continue
                    0x0, 0x1, 0x2 -> {
                        if (op != 0) msgOp = op
                        msg.write(data)
                        if (fin) return msg.toString(Charsets.UTF_8.name())
                    }
                    else -> { close(); return null }
                }
            }
        } catch (e: IOException) { open = false; runCatching { socket.close() }; return null }
    }

    companion object {
        private const val GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
        /** Answers the upgrade; the caller then reads with [read]. */
        fun accept(req: HttpRequest, socket: Socket, out: OutputStream, maxPayload: Int): WebSocketConn? {
            val key = req.header("sec-websocket-key") ?: return null
            if (req.header("upgrade")?.equals("websocket", true) != true) return null
            val accept = Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-1").digest((key + GUID).toByteArray()))
            out.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: $accept\r\n\r\n".toByteArray())
            out.flush()
            return WebSocketConn(socket, req.input, out, maxPayload)
        }
    }
}

/** Listens on [port] (IPv6 and IPv4) and hands each request to [handler]; [handler] returns false to end the connection. */
class HttpServer(private val port: Int, private val factory: ServerSocketFactory, private val handler: (HttpRequest, HttpResponse, Socket) -> Boolean,
                 private val log: (String) -> Unit) {
    @Volatile private var server: ServerSocket? = null
    private val pool = ThreadPoolExecutor(4, 200, 60, TimeUnit.SECONDS, SynchronousQueue())

    fun start() {
        val s = factory.createServerSocket(port, 100)
        server = s
        Thread({
            while (!s.isClosed) {
                val c = try { s.accept() } catch (e: IOException) { break }
                try { pool.execute { serve(c) } } catch (e: Exception) { runCatching { c.close() } }   // too many at once
            }
        }, "moonbase-accept").apply { isDaemon = true; start() }
    }
    val running get() = server?.isClosed == false
    val localPort get() = server?.localPort ?: 0
    fun stop() { runCatching { server?.close() }; server = null }

    private fun serve(c: Socket) {
        val remote = c.inetAddress?.hostAddress?.substringBefore('%') ?: ""
        try {
            c.soTimeout = 20_000                 // the TLS handshake and a request's headers come quickly
            c.tcpNoDelay = true
            val input = c.getInputStream().buffered(16384)
            val out = c.getOutputStream().buffered(16384)
            while (!c.isClosed) {
                val req = try { HttpRequest.read(input, remote) } catch (e: java.net.SocketTimeoutException) { null } ?: break
                val res = HttpResponse(out)
                if (req.header("connection")?.contains("close", true) == true) res.close = true
                val keep = handler(req, res, c)
                if (!keep || res.close || !res.finished) break
                req.skipBody()
                c.soTimeout = 60_000             // idle between requests on one connection
            }
        } catch (e: Exception) {
            if (e !is IOException) log("Request failed: ${e.javaClass.simpleName} ${e.message ?: ""}")
        } finally { runCatching { c.close() } }
    }
}
