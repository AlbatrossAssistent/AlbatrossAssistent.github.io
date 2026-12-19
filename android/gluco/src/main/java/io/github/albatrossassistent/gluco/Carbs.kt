package io.github.albatrossassistent.gluco

import android.content.Context
import com.anthropic.client.okhttp.AnthropicOkHttpClient
import com.anthropic.models.beta.messages.BetaBase64ImageSource
import com.anthropic.models.beta.messages.BetaContentBlockParam
import com.anthropic.models.beta.messages.BetaImageBlockParam
import com.anthropic.models.beta.messages.BetaTextBlockParam
import com.anthropic.models.beta.messages.MessageCreateParams
import io.github.albatrossassistent.app.Glucose
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.Duration

/**
 * Carbs from a photo (CarbsActivity): an AI looks at the meal and lists each food, its weight and its carbohydrates.
 * Gemini first, then Claude (they recognise dishes best), with the patient's own API keys (kept on this phone only); then, when
 * neither has a key or answers, your PC (through Gluco's link to it: POST <link>/carbs starts, GET <link>/carbs/<id> asks; host/carbs.js). Only an estimate: the
 * patient checks and corrects it before Gluco types the grams into CamAPS (CamapsScreen.fill).
 */
object Carbs {
    class Item(var food: String, var grams: Int, var carbs: Int)
    class Result(val items: MutableList<Item>, val notes: String, val by: String)

    private fun prefs(c: Context) = c.getSharedPreferences("carbs", Context.MODE_PRIVATE)
    fun on(c: Context) = prefs(c).getBoolean("on", true)
    fun setOn(c: Context, on: Boolean) = prefs(c).edit().putBoolean("on", on).apply()
    private fun key(c: Context) = prefs(c).getString("key", "") ?: ""
    /** saves or (empty) removes the cloud key; null when it's fine, else what is wrong */
    fun setKey(c: Context, k: String): String? {
        val t = k.trim()
        if (t.isNotEmpty() && !Regex("^sk-ant-[A-Za-z0-9_-]{20,}$").matches(t)) return "That doesn't look like an Anthropic API key (sk-ant-…)"
        prefs(c).edit().putString("key", t).apply(); return null
    }
    private fun gemini(c: Context) = prefs(c).getString("gemini", "") ?: ""
    /** saves or (empty) removes the Gemini key; null when it's fine, else what is wrong */
    fun setGemini(c: Context, k: String): String? {
        val t = k.trim()
        if (t.isNotEmpty() && !Regex("^[A-Za-z0-9._~+/=-]{20,300}$").matches(t)) return "That doesn't look like an API key (letters and numbers, no spaces)"
        prefs(c).edit().putString("gemini", t).apply(); return null
    }
    private fun hook(c: Context) = (Glucose.prefs(c).getString("hook", "") ?: "").takeIf { it.startsWith("https://") }
    fun hasGemini(c: Context) = gemini(c).isNotEmpty()
    fun hasClaude(c: Context) = key(c).isNotEmpty()
    fun hasPc(c: Context) = hook(c) != null
    fun state(c: Context): JSONObject = JSONObject().put("on", on(c)).put("cloud", key(c).isNotEmpty()).put("gemini", gemini(c).isNotEmpty()).put("pc", hook(c) != null)

    // the same instructions as the PC's (host/carbs.js), so both answer alike
    private const val PROMPT = """You estimate the carbohydrates in a meal for a person with type 1 diabetes, from one photo.
1. First work out what the meal is as a whole (the dish, the cuisine, how it is usually made: e.g. "spaghetti bolognese", "döner kebab in flatbread", "muesli with milk"). Use everything in view: packaging, labels, the restaurant, the person's hint. Name it in "dish".
2. Then list every food and drink in it separately (e.g. "spaghetti", "bolognese sauce", "parmesan"), including what is likely hidden (the bread under the filling, sugar in the sauce).
3. For each, estimate the weight in grams (or millilitres for drinks) from the plate, cutlery, packaging and hands in view.
4. For each, estimate the carbohydrates in grams from typical nutrition values for that amount.
Foods without carbohydrates (meat, fish, eggs, cheese, most vegetables in small amounts) are listed with carbs 0.
Be realistic, not cautious in either direction. Never leave a food out because you are unsure: give your best educated guess. Say in "notes" what makes the estimate uncertain (hidden sauce, portion hard to judge, unknown recipe).
Answer only with JSON of this shape: {"dish":"…","items":[{"food":"…","grams":0,"carbs":0}],"notes":"…"}"""

    /** runs on a background thread; [say] tells the screen what is happening */
    // [small]: the photo small enough for an older PC host (60 KB); [big]: sharper, for everything else. [only]: "pc", "gemini" or
    // "claude" to ask just that one (the result screen's "Ask … instead")
    fun analyse(c: Context, small: String, big: String, note: String, only: String? = null, say: (String) -> Unit): Result {
        val errors = mutableListOf<String>()
        val jpegB64 = big
        // Gemini, then Claude, then the PC
        if ((only == null || only == "gemini") && gemini(c).isNotEmpty()) {
            try { say("Asking Gemini…"); return gemini(gemini(c), jpegB64, note) }
            catch (e: Exception) { errors += "Gemini: " + (e.message ?: e.javaClass.simpleName) }
        }
        if ((only == null || only == "claude") && key(c).isNotEmpty()) {
            try { say(if (errors.isEmpty()) "Asking Claude…" else "Gemini didn't answer. Asking Claude…"); return cloud(key(c), jpegB64, note) }
            catch (e: Exception) { errors += "Claude: " + (e.message ?: e.javaClass.simpleName) }
        }
        if (only == null || only == "pc") hook(c)?.let { h ->
            try { say(if (errors.isEmpty()) "Asking your PC…" else "No answer from the cloud. Asking your PC…")
                return try { pc(h, big, note) } catch (e: Exception) { if (big != small && (e.message ?: "").contains("too big")) pc(h, small, note) else throw e } }
            catch (e: Exception) { errors += "PC: " + (e.message ?: e.javaClass.simpleName) }
        }
        if (errors.isEmpty()) throw Exception("No AI to ask: connect your PC or add a Gemini or Claude key on Gluco's page (Connections → Carbs from a photo)")
        throw Exception(errors.joinToString("\n"))
    }

    private fun http(url: String, body: String?): JSONObject {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 10_000; conn.readTimeout = 15_000
        if (body != null) {
            conn.requestMethod = "POST"; conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.outputStream.use { it.write(body.toByteArray()) }
        }
        val code = conn.responseCode
        val text = (if (code in 200..299) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
        val j = try { JSONObject(text) } catch (_: Exception) { JSONObject() }
        if (code !in 200..299) throw Exception(j.optString("error").ifEmpty { "HTTP $code" })
        return j
    }

    private fun pc(hook: String, b64: String, note: String): Result {
        val id = http("$hook/carbs", JSONObject().put("img", b64).put("note", note).toString()).optString("id")
        if (id.isEmpty()) throw Exception("The PC didn't start (update Moonbase on the PC)")
        val until = System.currentTimeMillis() + 90_000L
        while (System.currentTimeMillis() < until) {
            Thread.sleep(2500)
            val j = http("$hook/carbs/$id", null)
            when (j.optString("state")) {
                "done" -> return parse(j, j.optString("by", "PC"))
                "error" -> throw Exception(j.optString("error", "failed"))
            }
        }
        throw Exception("took too long")
    }

    private fun cloud(key: String, b64: String, note: String): Result {
        val client = AnthropicOkHttpClient.builder().apiKey(key).timeout(Duration.ofSeconds(120)).build()
        try {
            val image = BetaImageBlockParam.builder()
                .source(BetaBase64ImageSource.builder().data(b64).mediaType(BetaBase64ImageSource.MediaType.IMAGE_JPEG).build())
                .build()
            val text = BetaTextBlockParam.builder().text(PROMPT + if (note.isNotBlank()) "\nThe person says about this meal: $note" else "").build()
            val params = MessageCreateParams.builder()
                .model("claude-haiku-5-5")     // the light Claude: thinks before it answers, a fraction of a cent a photo
                .maxTokens(8000L)
                .addUserMessageOfContentBlockParams(listOf(BetaContentBlockParam.ofImage(image), BetaContentBlockParam.ofText(text)))
                .build()
            val msg = client.beta().messages().create(params)
            if (msg.stopReason().map { it.toString() }.orElse("") == "refusal") throw Exception("Claude declined to look at this photo")
            val out = msg.content().mapNotNull { b -> b.text().map { it.text() }.orElse(null) }.joinToString("")
            val json = out.substring(out.indexOf('{').coerceAtLeast(0), (out.lastIndexOf('}') + 1).coerceAtLeast(0))
            return parse(JSONObject(json), "Claude Haiku")
        } finally { client.close() }
    }

    // Gemini (Google AI Studio key, generativelanguage.googleapis.com): the key goes in a header, never in the address. Flash with a
    // short think (it knows dishes far better than Flash-Lite, and the short think keeps it quick), then Flash-Lite; without the think
    // if a model doesn't take it.
    private fun gemini(key: String, b64: String, note: String): Result {
        fun body(think: Boolean): String {
            val config = JSONObject().put("responseMimeType", "application/json").put("temperature", 0.2)
            if (think) config.put("thinkingConfig", JSONObject().put("thinkingBudget", 1024))
            return JSONObject()
                .put("contents", JSONArray().put(JSONObject().put("parts", JSONArray()
                    .put(JSONObject().put("inline_data", JSONObject().put("mime_type", "image/jpeg").put("data", b64)))
                    .put(JSONObject().put("text", PROMPT + if (note.isNotBlank()) "\nThe person says about this meal: $note" else "")))))
                .put("generationConfig", config).toString()
        }
        var last: Exception? = null
        for ((model, think) in listOf("gemini-flash-latest" to true, "gemini-flash-latest" to false, "gemini-flash-lite-latest" to true, "gemini-2.5-flash" to true)) {
            val body = body(think)
            val conn = URL("https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent").openConnection() as HttpURLConnection
            conn.connectTimeout = 10_000; conn.readTimeout = 60_000
            conn.requestMethod = "POST"; conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("x-goog-api-key", key)
            conn.outputStream.use { it.write(body.toByteArray()) }
            val code = conn.responseCode
            val text = (if (code in 200..299) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            val j = try { JSONObject(text) } catch (_: Exception) { JSONObject() }
            if (code == 404 || code == 400) { last = Exception(j.optJSONObject("error")?.optString("message")?.take(200)?.ifEmpty { null } ?: "model $model: HTTP $code"); continue }
            if (code !in 200..299) throw Exception(j.optJSONObject("error")?.optString("message")?.take(200)?.ifEmpty { null } ?: "HTTP $code")
            val cand = j.optJSONArray("candidates")?.optJSONObject(0)
                ?: throw Exception(if (j.optJSONObject("promptFeedback")?.has("blockReason") == true) "Gemini declined to look at this photo" else "no answer")
            val parts = cand.optJSONObject("content")?.optJSONArray("parts") ?: JSONArray()
            val out = (0 until parts.length()).joinToString("") { parts.optJSONObject(it)?.optString("text") ?: "" }
            if (out.isBlank()) throw Exception(if (cand.optString("finishReason") == "SAFETY") "Gemini declined to look at this photo" else "empty answer")
            val json = out.substring(out.indexOf('{').coerceAtLeast(0), (out.lastIndexOf('}') + 1).coerceAtLeast(0))
            return parse(JSONObject(json), "Gemini (" + model.removePrefix("gemini-").removeSuffix("-latest") + ")")
        }
        throw last ?: Exception("no model")
    }

    /** what any model answered, made safe to show: whole numbers within sense, no empty names; the total is added up here */
    fun parse(j: JSONObject, by: String): Result {
        fun num(v: Any?, max: Int): Int { val d = (v as? Number)?.toDouble() ?: v?.toString()?.toDoubleOrNull() ?: 0.0
            return if (d.isNaN() || d < 0) 0 else Math.round(d).toInt().coerceAtMost(max) }
        val arr = j.optJSONArray("items") ?: JSONArray()
        val items = (0 until minOf(arr.length(), 20)).mapNotNull { i ->
            val o = arr.optJSONObject(i) ?: return@mapNotNull null
            val food = o.optString("food").trim().take(80)
            if (food.isEmpty()) null else Item(food, num(o.opt("grams"), 5000), num(o.opt("carbs"), 500))
        }.toMutableList()
        if (items.isEmpty()) throw Exception("no food recognised")
        val dish = j.optString("dish").trim().take(80)
        return Result(items, listOf(dish, j.optString("notes").trim().take(400)).filter { it.isNotEmpty() }.joinToString(". "), by)
    }
}
