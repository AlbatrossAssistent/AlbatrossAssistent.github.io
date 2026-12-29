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
        p().edit().putString("ai", JSONObject().put("maker", m).put("url", base).put("key", if (key.isEmpty()) "" else lock(key)).put("model", if (old.optString("url") == base && Run.list(l).any { it.optString("id") == old.optString("model") }) old.optString("model") else "").toString()).apply()
        return l
    }
    fun models(): JSONArray { val j = conf(); val no = j.optJSONArray("no")?.toString() ?: ""; return JSONArray(Run.list(models(j.optString("maker"), j.optString("url"), open(j.optString("key")))).filter { JSONObject.quote(it.optString("id")) !in no }) }
    /** takes a model only if it answers one short question with this key. True: the service refuses it, so it isn't listed again */
    fun tryOut(id: String): JSONObject { val j = conf(); val m = j.optString("maker"); val name = id.trim().take(200)
        try { call(m, j.optString("url") + if (m == "anthropic") "/messages" else "/chat/completions", open(j.optString("key")), AiTalk.question(m, name, "Answer with one word.", JSONArray().put(JSONObject().put("role", "user").put("content", "Say OK"))).toString()) }
        catch (e: AiTalk.Said) { val gone = AiTalk.refused(e.st, e.raw); if (gone) p().edit().putString("ai", conf().put("no", (conf().optJSONArray("no") ?: JSONArray()).put(name)).toString()).apply(); return JSONObject().put("error", if (gone) "This model doesn't work with your key. Choose another one" else e.message).put("gone", gone) }
        model(name); return JSONObject().put("ok", true) }
    private fun models(m: String, base: String, key: String): JSONArray = AiTalk.models(if (m == "openrouter") try { call(m, "$base/models/user", key, null) } catch (e: AiTalk.Said) { if (e.st == 401 || e.st == 403) throw e; call(m, "$base/models", key, null) } else call(m, base + (if (m == "anthropic") "/models?limit=1000" else "/models"), key, null), m)
    fun model(id: String) { p().edit().putString("ai", conf().put("model", id.trim().take(200)).toString()).apply() }
    fun forget() { p().edit().remove("ai").apply() }

    /** talk: [{role: user or assistant, content}], the last one from the user */
    fun ask(n: Int, rules: String, talk: JSONArray, pace: String, tell: (String, String) -> Unit): String {
        val j = conf(); if (j.optString("url").isEmpty()) return Extra.ai(rules, AiTalk.words(talk), "", true)
        val m = j.optString("maker"); val model = j.optString("model").ifEmpty { throw Problem("Choose a model first (Settings, AI help)") }
        val url = j.optString("url") + if (m == "anthropic") "/messages" else "/chat/completions"; val key = open(j.optString("key"))
        var pics = !blind() && AiTalk.hasPics(talk); val saw = pics; var think = m == "anthropic" && AiTalk.thinks(model); var effort = AiTalk.effort(m, model, pace).takeIf { p().getString("ai_noeffort", "") != model } ?: ""
        try { while (true) try {
            val r = stream(n, m, url, key, AiTalk.question(m, model, rules, if (pics) talk else AiTalk.words(talk), think, effort).toString(), tell); if (saw && !pics) p().edit().putString("ai_blind", model).apply(); return r
        } catch (e: AiTalk.Said) { if (e.st !in listOf(400, 404, 415, 422)) throw e; if (effort.isNotEmpty() && e.raw.contains("effort", true)) { effort = ""; p().edit().putString("ai_noeffort", model).apply() } else if (think && e.raw.contains("thinking", true)) think = false else if (pics) pics = false else throw e } } finally { stopped.remove(n) }
    }
    /** this model can't look at pictures: found out by trying */
    fun blind() = conf().let { it.optString("url").isEmpty() || p().getString("ai_blind", "") == it.optString("model") }
    private val going = java.util.concurrent.ConcurrentHashMap<Int, HttpURLConnection>(); private val stopped = java.util.Collections.synchronizedSet(HashSet<Int>())
    fun stop(n: Int) { stopped += n; going.remove(n)?.disconnect() }
    fun stopAll() { for (n in going.keys.toList()) stop(n) }

    /** the answer as it is being written; tell gets the new letters of the text and of the thoughts, a few times a second */
    private fun stream(n: Int, m: String, url: String, key: String, body: String, tell: (String, String) -> Unit): String {
        val h = URL(url).openConnection() as HttpURLConnection; val host = URL(url).host; going[n] = h; val end = System.currentTimeMillis() + 15 * 60_000
        try {
            h.instanceFollowRedirects = false; h.connectTimeout = 15_000; h.readTimeout = 300_000; h.setRequestProperty("User-Agent", "MoonbaseShortcuts"); h.setRequestProperty("Content-Type", "application/json"); h.setRequestProperty("Accept", "text/event-stream, application/json")
            for ((k, v) in AiTalk.headers(m, key)) h.setRequestProperty(k, v)
            h.requestMethod = "POST"; h.doOutput = true; if (n in stopped) throw Problem("Stopped"); h.outputStream.use { it.write(body.toByteArray()) }
            val st = h.responseCode; if (st >= 300) { val t = (if (st >= 400) h.errorStream else h.inputStream)?.use { AiTalk.read(it) } ?: ""; throw AiTalk.Said(st, t, AiTalk.trouble(st, t, key)) }
            tell("", ""); val s = AiTalk.Stream(m, key); var last = 0L; val r = h.inputStream.bufferedReader(); val whole = StringBuilder()
            while (true) { val l = r.readLine() ?: break; if (n in stopped) throw Problem("Stopped"); if (System.currentTimeMillis() > end) throw Problem("The answer took too long")
                if (!s.begun && whole.length < 12_000_000 && !l.startsWith("data:") && !l.startsWith("event:") && !l.startsWith(":")) whole.append(l).append('\n')
                s.line(l); if (s.ended) break; val now = System.currentTimeMillis(); if (now - last > 200) { last = now; s.fresh().let { (t, k) -> if (t.isNotEmpty() || k.isNotEmpty()) tell(t, k) } } }
            return if (!s.begun && whole.trimStart().startsWith("{")) AiTalk.answer(m, whole.toString()) else s.end()      // a server that doesn't know about streams answers in one piece
        } catch (_: java.io.IOException) { throw Problem(if (n in stopped) "Stopped" else "“$host” didn't answer") } finally { going.remove(n); h.disconnect() }
    }

    private fun call(m: String, url: String, key: String, body: String?): String {
        val h = try { URL(url).openConnection() as HttpURLConnection } catch (_: Exception) { throw Problem("That isn't a web address") }
        try {
            h.instanceFollowRedirects = false; h.connectTimeout = 15_000; h.readTimeout = if (body == null) 30_000 else 300_000; h.setRequestProperty("User-Agent", "MoonbaseShortcuts")
            for ((k, v) in AiTalk.headers(m, key)) h.setRequestProperty(k, v)
            if (body != null) { h.requestMethod = "POST"; h.doOutput = true; h.setRequestProperty("Content-Type", "application/json") }
            val st = try { if (body != null) h.outputStream.use { it.write(body.toByteArray()) }; h.responseCode } catch (_: java.io.IOException) { throw Problem("“${URL(url).host}” didn't answer") }
            val text = try { (if (st >= 400) h.errorStream else h.inputStream)?.use { AiTalk.read(it) } ?: "" } catch (_: java.io.IOException) { throw Problem("“${URL(url).host}” didn't answer") }
            if (st >= 300) throw AiTalk.Said(st, text, AiTalk.trouble(st, text, key)); return text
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
    private val TALKS = mapOf("openai" to Regex("^(ft:)?(gpt-|chatgpt|o\\d)"), "google" to Regex("^(models/)?(gemini|gemma)"))
    private val ELSEWHERE = Regex("-pro\\b|codex|instruct|deep-research|computer-use|search")            // OpenAI answers these only in another way
    /** what the service itself says about a model: whether it can talk, and whether it is switched on */
    private fun able(maker: String, m: JSONObject): Boolean { val id = m.optString("id"); val out = m.optJSONObject("architecture")?.optJSONArray("output_modalities")
        return m.optJSONObject("capabilities")?.opt("completion_chat") != false && m.opt("active") != false && (out == null || "\"text\"" in out.toString()) && TALKS[maker]?.containsMatchIn(id) != false && !(maker == "openai" && ELSEWHERE.containsMatchIn(id)) }
    /** the service says no to this model, not to the question, the key or the moment */
    fun refused(st: Int, raw: String) = st == 404 || st in listOf(400, 403, 422) && raw.contains("model", true)
    fun models(text: String, maker: String = ""): JSONArray {
        val j = try { JSONObject(text) } catch (_: Exception) { throw Problem("The service's answer couldn't be read") }; val l = Run.list(j.optJSONArray("data") ?: j.optJSONArray("models"))
        fun age(m: JSONObject): Long = m.optLong("created", 0L).let { if (it > 0) it else runCatching { java.time.OffsetDateTime.parse(m.optString("created_at")).toEpochSecond() }.getOrDefault(0L) }
        return JSONArray(l.filter { it.optString("id").isNotEmpty() && !NOT.containsMatchIn(it.optString("id")) && able(maker, it) }.sortedByDescending(::age).map { m -> JSONObject().put("id", m.optString("id").removePrefix("models/")).put("name", m.optString("display_name").ifEmpty { m.optString("name") }.ifEmpty { m.optString("id").removePrefix("models/") }) })
    }
    class Said(val st: Int, val raw: String, m: String) : Problem(m)
    fun hasPics(talk: JSONArray) = Run.list(talk).any { (it.optJSONArray("pics")?.length() ?: 0) > 0 }
    /** the same talk without its pictures */
    fun words(talk: JSONArray) = JSONArray(Run.list(talk).map { JSONObject().put("role", it.optString("role")).put("content", it.optString("content")) })
    /** Claude models that decide themselves how long to think; older ones refuse the setting */
    fun thinks(model: String) = !Regex("claude-(3|2|instant)|-4-[015](\\b|-)|-4-20\\d{6}").containsMatchIn(model)
    /** how long it may think: quick, normal or deep. Only for models known to take it; "" says nothing */
    fun effort(maker: String, model: String, pace: String): String { val e = when (pace) { "deep" -> "high"; "normal" -> "medium"; else -> "low" }
        return if (maker == "anthropic" && thinks(model) || maker == "openai" && Regex("^(o\\d|gpt-5)").containsMatchIn(model)) e else "" }
    private fun say(maker: String, m: JSONObject): JSONObject {
        val pics = m.optJSONArray("pics") ?: return m; val l = JSONArray()
        for (i in 0 until pics.length()) { val u = pics.optString(i); if (!u.startsWith("data:image/jpeg;base64,")) continue
            l.put(if (maker == "anthropic") JSONObject().put("type", "image").put("source", JSONObject().put("type", "base64").put("media_type", "image/jpeg").put("data", u.substringAfter(','))) else JSONObject().put("type", "image_url").put("image_url", JSONObject().put("url", u))) }
        return JSONObject().put("role", m.optString("role")).put("content", l.put(JSONObject().put("type", "text").put("text", m.optString("content"))))
    }
    fun question(maker: String, model: String, rules: String, asked: JSONArray, think: Boolean = false, effort: String = ""): JSONObject {
        val q = JSONObject().put("model", model).put("stream", true); val talk = JSONArray(Run.list(asked).map { say(maker, it) }); if (think) q.put("thinking", JSONObject().put("type", "adaptive").put("display", "summarized"))
        if (effort.isNotEmpty()) { if (maker == "anthropic") q.put("output_config", JSONObject().put("effort", effort)) else q.put("reasoning_effort", effort) }
        if (maker == "anthropic") return q.put("max_tokens", if (think) 32_000 else 16_000).put("system", JSONArray().put(JSONObject().put("type", "text").put("text", rules).put("cache_control", JSONObject().put("type", "ephemeral")))).put("messages", talk)
        val l = JSONArray().put(JSONObject().put("role", "system").put("content", rules)); for (m in Run.list(talk)) l.put(m); return q.put("messages", l)
    }
    fun answer(maker: String, text: String): String {
        val j = try { JSONObject(text) } catch (_: Exception) { throw Problem("The service's answer couldn't be read") }
        val (why, t) = if (maker == "anthropic") j.optString("stop_reason") to Run.list(j.optJSONArray("content")).filter { it.optString("type") == "text" }.joinToString("") { it.optString("text") }
            else { val c = j.optJSONArray("choices")?.optJSONObject(0); val m = c?.optJSONObject("message"); val x = m?.opt("content"); (if (m != null && !m.isNull("refusal") && m.optString("refusal").isNotEmpty()) "refusal" else c?.optString("finish_reason") ?: "") to if (x is JSONArray) Run.list(x).filter { it.optString("type") == "text" }.joinToString("") { it.optString("text") } else x as? String ?: "" }
        return end(why, t)
    }
    /** reads what a service sends while it writes ("data: {…}", one a line). Anthropic and the OpenAI style differ */
    class Stream(private val maker: String, private val key: String) {
        private val text = StringBuilder(); private val thought = StringBuilder(); private var why = ""; private var a = 0; private var b = 0
        var ended = false; private set
        var begun = false; private set
        fun line(l: String) {
            if (!l.startsWith("data:")) return; begun = true; val d = l.substring(5).trim(); if (d == "[DONE]") { ended = true; return }
            val j = try { JSONObject(d) } catch (_: Exception) { return }
            if (j.optJSONObject("error") != null) throw Problem(trouble(if (d.contains("overloaded") || d.contains("api_error")) 529 else 400, d, key)); if (text.length + thought.length > 4_000_000) throw Problem("The service's answer is too long")
            if (maker == "anthropic") { val x = j.optJSONObject("delta"); when (j.optString("type")) {
                "content_block_start" -> if (thought.isNotEmpty() && j.optJSONObject("content_block")?.optString("type") == "thinking") thought.append("\n\n")
                "content_block_delta" -> when (x?.optString("type")) { "text_delta" -> text.append(x.optString("text")); "thinking_delta" -> thought.append(x.optString("thinking")) }
                "message_delta" -> (x?.opt("stop_reason") as? String)?.let { why = it }; "message_stop" -> ended = true } }
            else { val c = j.optJSONArray("choices")?.optJSONObject(0) ?: return; val x = c.optJSONObject("delta"); (x?.opt("content") as? String)?.let { text.append(it) }; ((x?.opt("reasoning_content") ?: x?.opt("reasoning")) as? String)?.let { thought.append(it) }
                if ((x?.opt("refusal") as? String)?.isNotEmpty() == true) why = "refusal"; (c.opt("finish_reason") as? String)?.let { if (it.isNotEmpty() && why != "refusal") why = it } }
        }
        /** what is new since the last time: text, thoughts */
        fun fresh(): Pair<String, String> { val r = text.substring(a) to thought.substring(b); a = text.length; b = thought.length; return r }
        fun end(): String { if (!ended && why.isEmpty()) throw Problem("The connection broke off in the middle of the answer"); return end(why, text.toString()) }
    }
    private fun end(why: String, t: String): String {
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
