package io.github.albatrossassistent.shortcuts

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * AI help: builds shortcuts with an AI service of the user's choice, with the user's own key, or with the model on their PC.
 * The key is kept encrypted by Android's key store. It is never handed to the page, never part of a shortcut or a backup,
 * and goes only to the address it was entered for.
 */
object Ai {
    private fun p() = Engine.prefs()
    private fun conf(): JSONObject = runCatching { JSONObject(p().getString("ai", "{}")!!) }.getOrDefault(JSONObject())
    fun state(): JSONObject { val j = conf(); return JSONObject().put("maker", j.optString("maker")).put("name", AiTalk.name(j.optString("maker"), j.optString("url"))).put("url", j.optString("url")).put("model", j.optString("model")).put("key", j.optString("key").isNotEmpty())
        .put("pc", !p().getString("pc", "").isNullOrEmpty()) }

    /** tries the key by asking for the list of models, and keeps it only if that works */
    fun connect(maker: String, url: String, typed: String): JSONArray {
        val t = typed.trim(); val m = maker.ifEmpty { AiTalk.guess(t) }.ifEmpty { throw Problem("Choose which service this key is from") }
        val base = if (m == "own") AiTalk.address(url) else AiTalk.BASE[m] ?: throw Problem("Choose which service this key is from")
        val old = conf(); val key = t.ifEmpty { if (old.optString("url") == base) open(old.optString("key")) else "" }
        if (key.isEmpty() && m != "own") throw Problem("The key is missing"); if (key.any { it.code !in 33..126 }) throw Problem("That doesn't look like a key")
        val l = models(m, base, key)
        p().edit().putString("ai", JSONObject().put("maker", m).put("url", base).put("key", if (key.isEmpty()) "" else lock(key)).put("model", if (old.optString("url") == base) old.optString("model") else "").toString()).apply()
        return l
    }
    fun models(): JSONArray { val j = conf(); return models(j.optString("maker"), j.optString("url"), open(j.optString("key"))) }
    private fun models(m: String, base: String, key: String): JSONArray = AiTalk.models(call(m, base + (if (m == "anthropic") "/models?limit=1000" else "/models"), key, null))
    fun model(id: String) { p().edit().putString("ai", conf().put("model", id.trim().take(200)).toString()).apply() }
    fun forget() { p().edit().remove("ai").apply() }

    /** talk: [{role: user or assistant, content}], the last one from the user */
    fun ask(rules: String, talk: JSONArray): String {
        val j = conf(); if (j.optString("url").isEmpty()) return Extra.ai(rules, talk, "", true)
        val m = j.optString("maker"); val model = j.optString("model").ifEmpty { throw Problem("Choose a model first (Settings, AI help)") }
        return AiTalk.answer(m, call(m, j.optString("url") + if (m == "anthropic") "/messages" else "/chat/completions", open(j.optString("key")), AiTalk.question(m, model, rules, talk).toString()))
    }

    private fun call(m: String, url: String, key: String, body: String?): String {
        val h = try { URL(url).openConnection() as HttpURLConnection } catch (_: Exception) { throw Problem("That isn't a web address") }
        try {
            h.instanceFollowRedirects = false; h.connectTimeout = 15_000; h.readTimeout = if (body == null) 30_000 else 300_000; h.setRequestProperty("User-Agent", "MoonbaseShortcuts")
            for ((k, v) in AiTalk.headers(m, key)) h.setRequestProperty(k, v)
            if (body != null) { h.requestMethod = "POST"; h.doOutput = true; h.setRequestProperty("Content-Type", "application/json") }
            val st = try { if (body != null) h.outputStream.use { it.write(body.toByteArray()) }; h.responseCode } catch (_: java.io.IOException) { throw Problem("“${URL(url).host}” didn't answer") }
            val text = try { (if (st >= 400) h.errorStream else h.inputStream)?.use { AiTalk.read(it) } ?: "" } catch (_: java.io.IOException) { throw Problem("“${URL(url).host}” didn't answer") }
            if (st >= 300) throw Problem(AiTalk.trouble(st, text, key)); return text
        } finally { h.disconnect() }
    }

    // ---------- the key: encrypted with one that never leaves Android's key store ----------
    private const val NAME = "ai"
    private fun secret(): SecretKey { val s = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }; (s.getKey(NAME, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply { init(KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build()) }.generateKey() }
    @Synchronized private fun lock(t: String): String = try { val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.ENCRYPT_MODE, secret()); Base64.encodeToString(c.iv + c.doFinal(t.toByteArray()), Base64.NO_WRAP) } catch (_: Exception) { throw Problem("This phone couldn't keep the key safely") }
    @Synchronized private fun open(t: String): String { if (t.isEmpty()) return ""
        return try { val b = Base64.decode(t, Base64.NO_WRAP); val c = Cipher.getInstance("AES/GCM/NoPadding"); c.init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, b, 0, 12)); String(c.doFinal(b, 12, b.size - 12)) } catch (_: Exception) { throw Problem("The key can't be read any more. Enter it again (Settings, AI help)") } }
}

/** What is said to the services and what they answer. No Android in it: tested on the PC. */
object AiTalk {
    /** Anthropic has a way of its own, all others speak like OpenAI */
    val BASE = linkedMapOf("anthropic" to "https://api.anthropic.com/v1", "openai" to "https://api.openai.com/v1", "google" to "https://generativelanguage.googleapis.com/v1beta/openai", "openrouter" to "https://openrouter.ai/api/v1",
        "mistral" to "https://api.mistral.ai/v1", "groq" to "https://api.groq.com/openai/v1", "xai" to "https://api.x.ai/v1", "deepseek" to "https://api.deepseek.com")
    private val NAMES = mapOf("anthropic" to "Claude (Anthropic)", "openai" to "OpenAI", "google" to "Gemini (Google)", "openrouter" to "OpenRouter", "mistral" to "Mistral", "groq" to "Groq", "xai" to "Grok (xAI)", "deepseek" to "DeepSeek")
    fun name(maker: String, url: String) = NAMES[maker] ?: url.substringAfter("://").substringBefore("/")
    /** whose key it is, by how it begins; "": can't be told */
    fun guess(key: String) = when { key.startsWith("sk-ant-") -> "anthropic"; key.startsWith("sk-or-") -> "openrouter"; key.startsWith("AIza") -> "google"; key.startsWith("gsk_") -> "groq"; key.startsWith("xai-") -> "xai"; key.startsWith("sk-proj-") || key.startsWith("sk-svcacct-") -> "openai"; else -> "" }

    /** an own server: https, or http only at home, so a key never crosses the internet in the open */
    fun address(s: String): String {
        val t = s.trim().trimEnd('/').removeSuffix("/chat/completions").removeSuffix("/models").trimEnd('/')
        val u = try { java.net.URI(t) } catch (_: Exception) { throw Problem("That isn't a web address") }; val h = u.host?.lowercase() ?: throw Problem("That isn't a web address")
        if (u.userInfo != null || u.query != null || u.fragment != null) throw Problem("That isn't a web address")
        if (u.scheme == "https") return t; if (u.scheme != "http") throw Problem("The address begins with http:// or https://")
        val n = if (Regex("\\d{1,3}(\\.\\d{1,3}){3}").matches(h)) h.split('.').map { it.toInt() } else null
        val home = if (n != null) n[0] == 10 || n[0] == 127 || n[0] == 192 && n[1] == 168 || n[0] == 172 && n[1] in 16..31 || n[0] == 100 && n[1] in 64..127 else '.' !in h && ':' !in h || h.endsWith(".local") || h.endsWith(".lan") || h.endsWith(".fritz.box") || h.endsWith(".home.arpa")
        if (!home) throw Problem("Outside your home the address has to begin with https://"); return t
    }
    fun headers(maker: String, key: String): Map<String, String> = if (key.isEmpty()) emptyMap() else if (maker == "anthropic") mapOf("x-api-key" to key, "anthropic-version" to "2026-10-21") else mapOf("Authorization" to "Bearer $key")

    private val NOT = Regex("embed|whisper|tts|dall-e|image|imagen|moderation|audio|realtime|transcri|speech|rerank|guard|babbage|davinci|veo|sora|ocr|aqa|robotics|music|lyria", RegexOption.IGNORE_CASE)
    /** the models one can talk to, the newest first where the service says how old they are */
    fun models(text: String): JSONArray {
        val j = try { JSONObject(text) } catch (_: Exception) { throw Problem("The service's answer couldn't be read") }; val l = Run.list(j.optJSONArray("data") ?: j.optJSONArray("models"))
        fun age(m: JSONObject): Long = m.optLong("created", 0L).let { if (it > 0) it else runCatching { java.time.OffsetDateTime.parse(m.optString("created_at")).toEpochSecond() }.getOrDefault(0L) }
        return JSONArray(l.filter { it.optString("id").isNotEmpty() && !NOT.containsMatchIn(it.optString("id")) }.sortedByDescending(::age).map { m -> JSONObject().put("id", m.optString("id").removePrefix("models/")).put("name", m.optString("display_name").ifEmpty { m.optString("name") }.ifEmpty { m.optString("id").removePrefix("models/") }) })
    }
    fun question(maker: String, model: String, rules: String, talk: JSONArray): JSONObject {
        val q = JSONObject().put("model", model)
        if (maker == "anthropic") return q.put("max_tokens", 16_000).put("system", JSONArray().put(JSONObject().put("type", "text").put("text", rules).put("cache_control", JSONObject().put("type", "ephemeral")))).put("messages", talk)
        val l = JSONArray().put(JSONObject().put("role", "system").put("content", rules)); for (m in Run.list(talk)) l.put(m); return q.put("messages", l)
    }
    fun answer(maker: String, text: String): String {
        val j = try { JSONObject(text) } catch (_: Exception) { throw Problem("The service's answer couldn't be read") }
        val (why, t) = if (maker == "anthropic") j.optString("stop_reason") to Run.list(j.optJSONArray("content")).filter { it.optString("type") == "text" }.joinToString("") { it.optString("text") }
            else { val c = j.optJSONArray("choices")?.optJSONObject(0); val m = c?.optJSONObject("message"); val x = m?.opt("content"); (if (m != null && !m.isNull("refusal") && m.optString("refusal").isNotEmpty()) "refusal" else c?.optString("finish_reason") ?: "") to if (x is JSONArray) Run.list(x).filter { it.optString("type") == "text" }.joinToString("") { it.optString("text") } else x as? String ?: "" }
        if (why == "refusal" || why == "content_filter") throw Problem("The AI didn't want to answer this. Try other words"); if (why == "max_tokens" || why == "length") throw Problem("The answer was too long and was cut off. Ask for something smaller"); if (why == "model_context_window_exceeded") throw Problem("The talk has become too long. Begin a new one")
        return t.substringAfter("</think>").trim().ifEmpty { throw Problem("The AI gave no answer") }
    }
    fun trouble(st: Int, text: String, key: String): String {
        val j = runCatching { JSONObject(text.trim().let { if (it.startsWith("[")) JSONArray(it).getJSONObject(0).toString() else it }) }.getOrNull(); val e = j?.optJSONObject("error")
        val said = (e?.optString("message") ?: j?.optString("message") ?: "").let { if (key.isEmpty()) it else it.replace(key, "…") }.replace(Regex("\\s+"), " ").take(220)
        return when { st in 300..399 -> "The service moved to another address"; st == 401 || st == 403 || said.contains("API key not valid") -> "The service doesn't accept this key"; st == 402 -> "There is no credit left at this service"; st == 429 -> "Too many questions at once, or the credit is used up"; st == 529 || st >= 500 -> "The service is overloaded or has a fault. Try again later"
            said.isNotEmpty() -> "The service says: $said"; st == 404 -> "The service doesn't know this address or model"; else -> "The service answered $st" }
    }
    fun read(i: java.io.InputStream): String { val o = java.io.ByteArrayOutputStream(); val b = ByteArray(32768); while (true) { val n = i.read(b); if (n < 0) break; if (o.size() + n > 12_000_000) throw Problem("The service's answer is too long"); o.write(b, 0, n) }; return o.toString("UTF-8") }
}
