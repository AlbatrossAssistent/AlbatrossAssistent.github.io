package io.github.albatrossassistent.server

import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.math.BigInteger
import java.net.HttpURLConnection
import java.net.Socket
import java.net.URL
import java.net.URLEncoder
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.Principal
import java.security.PrivateKey
import java.security.Signature
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import javax.net.ssl.KeyManager
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLEngine
import javax.net.ssl.X509ExtendedKeyManager

// Getting a certificate from Let's Encrypt (ACME, RFC 8555) with the DNS check: Let's Encrypt asks for a TXT record under the name,
// DuckDNS sets it. The DNS check needs no open port 80 (which an app can't listen on anyway). Keys are P-256, signatures ES256.

object Der {
    fun len(n: Int): ByteArray = when {
        n < 0x80 -> byteArrayOf(n.toByte())
        n < 0x100 -> byteArrayOf(0x81.toByte(), n.toByte())
        n < 0x10000 -> byteArrayOf(0x82.toByte(), (n shr 8).toByte(), n.toByte())
        else -> byteArrayOf(0x83.toByte(), (n shr 16).toByte(), (n shr 8).toByte(), n.toByte())
    }
    fun tlv(tag: Int, vararg parts: ByteArray): ByteArray {
        val body = ByteArrayOutputStream().apply { parts.forEach { write(it) } }.toByteArray()
        return byteArrayOf(tag.toByte()) + len(body.size) + body
    }
    val OID_CN = byteArrayOf(0x06, 0x03, 0x55, 0x04, 0x03)
    val OID_EXT_REQ = byteArrayOf(0x06, 0x09, 0x2A, 0x86.toByte(), 0x48, 0x86.toByte(), 0xF7.toByte(), 0x0D, 0x01, 0x09, 0x0E)
    val OID_SAN = byteArrayOf(0x06, 0x03, 0x55, 0x1D, 0x11)
    val OID_ECDSA_SHA256 = byteArrayOf(0x06, 0x08, 0x2A, 0x86.toByte(), 0x48, 0xCE.toByte(), 0x3D, 0x04, 0x03, 0x02)

    /** A certificate request (PKCS#10) for [name], signed with [keys]. */
    fun csr(name: String, keys: KeyPair): ByteArray {
        val subject = tlv(0x30, tlv(0x31, tlv(0x30, OID_CN, tlv(0x0C, name.toByteArray()))))
        val san = tlv(0x30, tlv(0x82, name.toByteArray(Charsets.US_ASCII)))
        val attrs = tlv(0xA0, tlv(0x30, OID_EXT_REQ, tlv(0x31, tlv(0x30, tlv(0x30, OID_SAN, tlv(0x04, san))))))
        val info = tlv(0x30, byteArrayOf(0x02, 0x01, 0x00), subject, keys.public.encoded, attrs)
        val sig = Signature.getInstance("SHA256withECDSA").run { initSign(keys.private); update(info); sign() }
        return tlv(0x30, info, tlv(0x30, OID_ECDSA_SHA256), tlv(0x03, byteArrayOf(0), sig))
    }
    /** An ECDSA signature from DER (SEQUENCE of two INTEGERs) to the 64 bytes r‖s that JWS wants. */
    fun rawSig(der: ByteArray): ByteArray {
        var i = 2
        if (der[1].toInt() and 0x80 != 0) i += der[1].toInt() and 0x7f
        fun int(): ByteArray {
            require(der[i].toInt() == 0x02); val n = der[i + 1].toInt(); val v = der.copyOfRange(i + 2, i + 2 + n); i += 2 + n
            return fixed(v)
        }
        return int() + int()
    }
    fun fixed(v: ByteArray): ByteArray { val t = v.dropWhile { it.toInt() == 0 }.toByteArray(); return ByteArray(32 - t.size) + t }
}

object Keys {
    fun newPair(): KeyPair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    fun save(k: KeyPair): String = b64std(k.private.encoded) + "." + b64std(k.public.encoded)
    fun load(s: String): KeyPair {
        val (a, b) = s.split('.')
        val f = KeyFactory.getInstance("EC")
        return KeyPair(f.generatePublic(X509EncodedKeySpec(Base64.getDecoder().decode(b))), f.generatePrivate(PKCS8EncodedKeySpec(Base64.getDecoder().decode(a))))
    }
    fun b64std(b: ByteArray): String = Base64.getEncoder().encodeToString(b)
    fun chain(pem: String): List<X509Certificate> =
        CertificateFactory.getInstance("X.509").generateCertificates(pem.byteInputStream()).map { it as X509Certificate }

    /** TLS with our certificate, whatever the client asks for. */
    fun ssl(key: PrivateKey, chain: List<X509Certificate>): SSLContext {
        val km = object : X509ExtendedKeyManager() {
            val a = arrayOf(chain.first())
            override fun getClientAliases(keyType: String?, issuers: Array<out Principal>?) = null
            override fun chooseClientAlias(keyType: Array<out String>?, issuers: Array<out Principal>?, socket: Socket?) = null
            override fun getServerAliases(keyType: String?, issuers: Array<out Principal>?) = arrayOf("moonbase")
            override fun chooseServerAlias(keyType: String?, issuers: Array<out Principal>?, socket: Socket?) =
                if (keyType == null || keyType.startsWith("EC")) "moonbase" else null
            override fun chooseEngineServerAlias(keyType: String?, issuers: Array<out Principal>?, engine: SSLEngine?) =
                if (keyType == null || keyType.startsWith("EC")) "moonbase" else null
            override fun getCertificateChain(alias: String?) = chain.toTypedArray()
            override fun getPrivateKey(alias: String?) = key
        }
        return SSLContext.getInstance("TLS").apply { init(arrayOf<KeyManager>(km), null, null) }
    }
}

class AcmeError(msg: String) : Exception(msg)

class Acme(private val account: KeyPair, private val log: (String) -> Unit, private val directoryUrl: String = PRODUCTION) {
    companion object {
        const val PRODUCTION = "https://acme-v02.api.letsencrypt.org/directory"
        const val STAGING = "https://acme-staging-v02.api.letsencrypt.org/directory"
        fun b64(b: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(b)
        fun sha256(b: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(b)
    }
    private lateinit var dir: JSONObject
    private var nonce: String? = null
    private var kid: String? = null

    class Res(val code: Int, val headers: Map<String, List<String>>, val body: ByteArray) {
        fun json() = runCatching { JSONObject(String(body)) }.getOrDefault(JSONObject())
        fun header(n: String) = headers.entries.firstOrNull { it.key.equals(n, true) }?.value?.firstOrNull()
    }

    private fun xy(): Pair<String, String> {
        val w = (account.public as ECPublicKey).w
        fun c(v: BigInteger) = b64(Der.fixed(v.toByteArray()))
        return c(w.affineX) to c(w.affineY)
    }
    private fun jwk(): JSONObject { val (x, y) = xy(); return JSONObject().put("kty", "EC").put("crv", "P-256").put("x", x).put("y", y) }
    fun thumbprint(): String { val (x, y) = xy(); return b64(sha256("{\"crv\":\"P-256\",\"kty\":\"EC\",\"x\":\"$x\",\"y\":\"$y\"}".toByteArray())) }

    private fun http(url: String, method: String, body: ByteArray? = null, accept: String? = null): Res {
        val c = URL(url).openConnection() as HttpURLConnection
        c.requestMethod = method; c.connectTimeout = 20_000; c.readTimeout = 30_000
        c.setRequestProperty("User-Agent", "MoonbaseServer/1.0")
        accept?.let { c.setRequestProperty("Accept", it) }
        if (body != null) { c.doOutput = true; c.setRequestProperty("Content-Type", "application/jose+json"); c.outputStream.use { it.write(body) } }
        val code = c.responseCode
        val bytes = (if (code >= 400) c.errorStream else c.inputStream)?.use { it.readBytes() } ?: ByteArray(0)
        val res = Res(code, c.headerFields.filterKeys { it != null }, bytes)
        res.header("Replay-Nonce")?.let { nonce = it }
        return res
    }
    private fun newNonce(): String { http(dir.getString("newNonce"), "HEAD"); return nonce ?: throw AcmeError("Let's Encrypt gave no nonce") }

    /** A signed request; [payload] null means POST-as-GET. */
    private fun post(url: String, payload: JSONObject?, accept: String? = null, retry: Boolean = true): Res {
        val prot = JSONObject().put("alg", "ES256").put("nonce", nonce ?: newNonce()).put("url", url)
        nonce = null
        if (kid != null) prot.put("kid", kid) else prot.put("jwk", jwk())
        val p64 = b64(prot.toString().toByteArray())
        val b64Payload = if (payload == null) "" else b64(payload.toString().toByteArray())
        val sig = Signature.getInstance("SHA256withECDSA").run { initSign(account.private); update("$p64.$b64Payload".toByteArray()); sign() }
        val jws = JSONObject().put("protected", p64).put("payload", b64Payload).put("signature", b64(Der.rawSig(sig)))
        val res = http(url, "POST", jws.toString().toByteArray(), accept)
        if (res.code == 400 && res.json().optString("type").endsWith(":badNonce") && retry) return post(url, payload, accept, false)
        if (res.code >= 400) {
            val j = res.json()
            throw AcmeError("Let's Encrypt: " + (j.optString("detail").ifEmpty { "error ${res.code}" }))
        }
        return res
    }
    private fun poll(url: String, what: String, until: (JSONObject) -> Boolean): JSONObject {
        val end = System.currentTimeMillis() + 180_000
        while (true) {
            val j = post(url, null).json()
            if (j.optString("status") == "invalid") {
                val err = j.optJSONArray("challenges")?.let { a -> (0 until a.length()).map { a.getJSONObject(it) }.firstOrNull { it.has("error") }?.getJSONObject("error")?.optString("detail") }
                    ?: j.optJSONObject("error")?.optString("detail") ?: "refused"
                throw AcmeError("Let's Encrypt refused the $what: $err")
            }
            if (until(j)) return j
            if (System.currentTimeMillis() > end) throw AcmeError("Let's Encrypt took too long with the $what")
            Thread.sleep(3000)
        }
    }

    /** Opens (or finds) the account. Agreeing to the subscriber agreement is the owner's press of the button in the app. */
    fun account() {
        dir = http(directoryUrl, "GET").json()
        if (!dir.has("newAccount")) throw AcmeError("Couldn't reach Let's Encrypt")
        val res = post(dir.getString("newAccount"), JSONObject().put("termsOfServiceAgreed", true))
        kid = res.header("Location") ?: throw AcmeError("Let's Encrypt gave no account")
    }

    /**
     * A certificate for [name]: [setTxt] puts the TXT value into DNS (and waits until it shows), [clearTxt] removes it afterwards.
     * Returns the new certificate's key and its chain (PEM).
     */
    fun certificate(name: String, setTxt: (String) -> Unit, clearTxt: () -> Unit): Pair<KeyPair, String> {
        if (kid == null) account()
        val orderRes = post(dir.getString("newOrder"), JSONObject().put("identifiers", JSONArray().put(JSONObject().put("type", "dns").put("value", name))))
        val orderUrl = orderRes.header("Location") ?: throw AcmeError("Let's Encrypt gave no order")
        var order = orderRes.json()
        val authzs = order.getJSONArray("authorizations")
        try {
            for (i in 0 until authzs.length()) {
                val authzUrl = authzs.getString(i)
                val authz = post(authzUrl, null).json()
                if (authz.optString("status") == "valid") continue
                val chs = authz.getJSONArray("challenges")
                val ch = (0 until chs.length()).map { chs.getJSONObject(it) }.firstOrNull { it.optString("type") == "dns-01" }
                    ?: throw AcmeError("Let's Encrypt offered no DNS check")
                val txt = b64(sha256("${ch.getString("token")}.${thumbprint()}".toByteArray()))
                log("Putting the check into DNS…")
                setTxt(txt)
                log("Asking Let's Encrypt to check…")
                post(ch.getString("url"), JSONObject())
                poll(authzUrl, "check") { it.optString("status") == "valid" }
            }
        } finally { runCatching(clearTxt) }
        val certKeys = Keys.newPair()
        post(order.getString("finalize"), JSONObject().put("csr", b64(Der.csr(name, certKeys))))
        order = poll(orderUrl, "certificate") { it.optString("status") == "valid" && it.has("certificate") }
        val pem = String(post(order.getString("certificate"), null, "application/pem-certificate-chain").body)
        if (!pem.contains("BEGIN CERTIFICATE")) throw AcmeError("Let's Encrypt sent no certificate")
        return certKeys to pem
    }
}

/** DuckDNS: the free name's IPv6 address and the TXT record for the Let's Encrypt check. */
object Duck {
    private fun call(q: String): String {
        val c = URL("https://www.duckdns.org/update?$q&verbose=true").openConnection() as HttpURLConnection
        c.connectTimeout = 20_000; c.readTimeout = 20_000
        c.setRequestProperty("User-Agent", "MoonbaseServer/1.0")
        return c.inputStream.use { String(it.readBytes()) }
    }
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")
    /** "mymoonbase", "mymoonbase.duckdns.org" or a link → "mymoonbase" */
    fun sub(name: String) = name.trim().lowercase().removePrefix("https://").removePrefix("http://").substringBefore('/').substringBefore(':').removeSuffix(".duckdns.org")
    fun host(name: String) = sub(name) + ".duckdns.org"
    fun setIp(name: String, token: String, ipv6: String): Boolean = call("domains=${enc(sub(name))}&token=${enc(token)}&ipv6=${enc(ipv6)}").startsWith("OK")
    fun setTxt(name: String, token: String, txt: String) {
        val r = call("domains=${enc(sub(name))}&token=${enc(token)}&txt=${enc(txt)}")
        if (!r.startsWith("OK")) throw IOException("DuckDNS refused (check the name and the token)")
    }
    fun clearTxt(name: String, token: String) { call("domains=${enc(sub(name))}&token=${enc(token)}&txt=removed&clear=true") }
    /** The IPv6 addresses public DNS has for the name now. */
    fun aaaa(name: String): String {
        val c = URL("https://dns.google/resolve?name=${host(name)}&type=AAAA").openConnection() as HttpURLConnection
        c.connectTimeout = 10_000; c.readTimeout = 10_000
        return c.inputStream.use { String(it.readBytes()) }
    }
    /** Waits until public DNS shows [txt] (up to 4 minutes), then a little longer for DuckDNS's other name servers. */
    fun waitTxt(name: String, txt: String) {
        val end = System.currentTimeMillis() + 240_000
        while (System.currentTimeMillis() < end) {
            val seen = runCatching {
                val c = URL("https://dns.google/resolve?name=_acme-challenge.${host(name)}&type=TXT").openConnection() as HttpURLConnection
                c.connectTimeout = 10_000; c.readTimeout = 10_000
                c.inputStream.use { String(it.readBytes()) }.contains(txt)
            }.getOrDefault(false)
            if (seen) break
            Thread.sleep(10_000)
        }
        Thread.sleep(20_000)
    }
}
