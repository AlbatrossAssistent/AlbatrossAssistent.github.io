package io.github.albatrossassistent.shortcuts

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.SecureRandom
import java.util.Base64
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * The connection to Moonbase on the PC, the same as the website's (public/app.js e2eFetch): the first half of the code finds the PC
 * on the Moonbase server, the second half is the key, which never leaves the phone. Questions and answers are encrypted with it, so
 * the server can't read or change them.
 */
class Pc(private val server: String, code: String, private val dev: JSONObject) {
    private val code = tidy(code) ?: throw Problem("That isn't a Moonbase code. It looks like K7QM-4XPT-9F2C-HW3D.")
    private val route = this.code.take(9)
    private val key: SecretKeySpec by lazy { key(this.code) }

    fun call(method: String, path: String, body: JSONObject? = null, wait: Int = 45_000): JSONObject {
        val id = UUID.randomUUID().toString()
        val q = JSONObject().put("id", id).put("t", System.currentTimeMillis()).put("method", method).put("path", path).put("dev", dev)
        if (body != null) q.put("body", body.toString())
        val h = URL("${server.trimEnd('/')}/relay/$route/e2e").openConnection() as HttpURLConnection
        try {
            h.requestMethod = "POST"; h.doOutput = true; h.connectTimeout = 20_000; h.readTimeout = wait; h.setRequestProperty("Content-Type", "text/plain")
            h.outputStream.use { it.write(seal(key, q.toString(), "req").toByteArray()) }
            val st = h.responseCode
            if (st != 200) { val m = runCatching { JSONObject(h.errorStream.bufferedReader().readText()).optString("error") }.getOrNull(); throw Problem(if (st == 404) "The PC isn't online" else m?.ifBlank { null } ?: "The PC's connection answered $st") }
            // the answer: encrypted, numbered lines: what it is, the data, the end
            var seq = 0; var status = 0; val out = StringBuilder(); var end = false
            h.inputStream.bufferedReader().use { r -> while (!end) {
                val line = r.readLine() ?: break
                val f = JSONObject(try { open(key, line, "$id:${seq++}") } catch (_: Exception) { throw Problem("The PC's answer couldn't be verified") })
                when (f.optString("k")) { "m" -> { status = f.optInt("s"); if (f.optInt("g") == 1) throw Problem("That is the guest code. Controlling the PC needs your own code.") }; "d" -> out.append(f.optString("d")); "e" -> end = true; "x" -> throw Problem(f.optString("error", "The PC couldn't do that")) }
            } }
            if (!end) throw Problem("The connection to the PC was cut off")
            val j = runCatching { JSONObject(out.toString()) }.getOrDefault(JSONObject())
            if (status != 200) throw Problem(j.optString("error").ifBlank { "The PC answered $status" })
            return j
        } finally { h.disconnect() }
    }

    companion object {
        const val SERVER = "https://burrow-72h3.onrender.com"
        /** also takes the link with #code=... that the PC shows */
        fun tidy(s: String): String? { val c = s.substringAfter("#code=").uppercase().filter { it.isLetterOrDigit() }; return if (c.length == 16) c.chunked(4).joinToString("-") else null }
        fun key(code: String): SecretKeySpec = SecretKeySpec(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(PBEKeySpec(code.substring(10).replace("-", "").toCharArray(), ("burrow-e2e-v1|" + code.take(9)).toByteArray(), 600_000, 256)).encoded, "AES")
        fun seal(k: SecretKeySpec, text: String, aad: String): String {
            val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
            val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, k, GCMParameterSpec(128, iv)); c.updateAAD(aad.toByteArray())
            return Base64.getEncoder().encodeToString(iv + c.doFinal(text.toByteArray()))
        }
        fun open(k: SecretKeySpec, b64: String, aad: String): String {
            val b = Base64.getDecoder().decode(b64.trim())
            val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, k, GCMParameterSpec(128, b, 0, 12)); c.updateAAD(aad.toByteArray())
            return String(c.doFinal(b, 12, b.size - 12))
        }
        /** Wake-on-LAN: works while the phone is in the same network as the PC (or the router passes it on) */
        fun wake(mac: String, to: List<String>) {
            val m = mac.filter { it.isLetterOrDigit() }.takeIf { Regex("[0-9A-Fa-f]{12}").matches(it) }?.chunked(2)?.map { it.toInt(16).toByte() } ?: throw Problem("The PC's network address isn't known yet: connect once while the PC is on")
            val b = ByteArray(6) { -1 } + ByteArray(96) { m[it % 6] }
            java.net.DatagramSocket().use { s -> s.broadcast = true; for (a in to.filter { it.isNotBlank() }) repeat(3) { runCatching { s.send(java.net.DatagramPacket(b, b.size, java.net.InetAddress.getByName(a), 9)) } } }
        }
    }
}
