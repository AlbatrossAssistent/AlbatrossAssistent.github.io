package io.github.albatrossassistent.ski

import android.content.Context
import android.location.Location
import android.media.AudioAttributes
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * Guiding by voice along a way on skis (the page works it out with route.js and hands over the plan): the points of the way and, for each
 * lift or slope, where it begins on it and what to say. Pure, for the tests: take() gets a position and answers with what to say, or null.
 * A step is announced 150 m before, and said short when it begins (in full when there was no time to announce it); off the way it says so (once in two minutes); near the end it says that you are there.
 */
class Guide(plan: JSONObject) {
    class Step(val at: Int, val say: String, val now: String = "")
    val to: String = plan.optString("to"); private val secs = plan.optDouble("secs", 0.0)
    private val la = ArrayList<Double>(); private val lo = ArrayList<Double>()
    val steps = ArrayList<Step>()
    private val x: DoubleArray; private val y: DoubleArray; private val cum: DoubleArray
    var step = -1; private set
    var done = 0.0; private set
    var over = false; private set
    var off = false; private set
    private val soon = HashSet<Int>(); private var offSince = 0L; private var offSaid = 0L; private var strays = 0
    init {
        val p = plan.getJSONArray("pts"); for (i in 0 until p.length()) { val q = p.getJSONArray(i); la += q.getDouble(0); lo += q.getDouble(1) }
        val s = plan.getJSONArray("steps"); for (i in 0 until s.length()) { val q = s.getJSONObject(i); steps += Step(q.optInt("at").coerceIn(0, max(0, la.size - 1)), q.optString("say"), q.optString("now")) }
        val k = 111195.0 * cos(Math.toRadians(la.firstOrNull() ?: 0.0)); x = DoubleArray(la.size) { (lo[it] - lo[0]) * k }; y = DoubleArray(la.size) { (la[it] - la[0]) * 111195.0 }
        cum = DoubleArray(la.size); for (i in 1 until la.size) cum[i] = cum[i - 1] + hypot(x[i] - x[i - 1], y[i] - y[i - 1])
    }
    val total get() = cum.lastOrNull() ?: 0.0
    /** metres along the way to the nearest point on it, from a little behind to far ahead (lifts and slopes lie next to each other), and how far off */
    private fun where(px: Double, py: Double): Pair<Double, Double> {
        var best = Double.MAX_VALUE; var at = done
        for (pass in 0..1) {
            for (i in 1 until x.size) {
                if (pass == 0 && (cum[i] < done - 150 || cum[i - 1] > done + 2500)) continue
                val ax = x[i - 1] - px; val ay = y[i - 1] - py; val dx = x[i] - x[i - 1]; val dy = y[i] - y[i - 1]; val n = dx * dx + dy * dy
                val t = if (n > 0) max(0.0, min(1.0, -(ax * dx + ay * dy) / n)) else 0.0; val d = hypot(ax + dx * t, ay + dy * t)
                if (d < best) { best = d; at = cum[i - 1] + t * (cum[i] - cum[i - 1]) }
            }
            if (best < 150) break
        }
        return at to best
    }
    /** a position: what to say now, or null */
    fun take(lat: Double, lon: Double, acc: Double, time: Long): String? {
        if (over || x.size < 2 || acc > 60) return null
        val k = 111195.0 * cos(Math.toRadians(la[0])); val (at, d) = where((lon - lo[0]) * k, (lat - la[0]) * 111195.0)
        if (step < 0) { step = 0; done = at; val m = max(1, (secs / 60).toInt()); return (if (m <= 2) "It's just a couple of minutes. " else if (m >= 60) "It'll take you about ${m / 60} ${if (m / 60 == 1) "hour" else "hours"}${if (m % 60 >= 10) " and ${m % 60 / 5 * 5} minutes" else ""}. " else "It'll take you about $m minutes. ") + (steps.firstOrNull()?.say ?: "") }
        val limit = 60 + min(acc, 40.0)
        if (d > limit) { if (offSince == 0L) offSince = time; if (!off && time - offSince > 20_000 && (offSaid == 0L || time - offSaid > 120_000)) { off = true; offSaid = time; strays++; return if (strays % 2 == 1) "You're off the route, it's about ${round(d)} metres away." else "That's not the way I had in mind. The route is about ${round(d)} metres away." }; return null }
        offSince = 0; val back = off; off = false
        done = max(done, at)
        if (total - done < 30) { over = true; return "That's it, you're at $to. Enjoy!" }
        val n = step + 1
        if (n < steps.size && done >= cum[steps[n].at] - 15) { step = n; return if (n in soon && steps[n].now.isNotBlank()) steps[n].now else steps[n].say }
        if (n < steps.size && n !in soon && cum[steps[n].at] - done in 15.0..150.0) { soon += n; return "In ${round(cum[steps[n].at] - done)} metres, " + steps[n].say.replaceFirstChar { it.lowercase() } }
        return if (back) (if (strays % 2 == 1) "Nice, you're back on the route." else "There we go, back on track.") else null
    }
    private fun round(m: Double) = max(10L, Math.round(m / 10) * 10)
}

/**
 * The voice: Android's text to speech, like a navigation voice (over the music, in the headphones). Android's first choice is often a
 * flat old one, so the best English voice is taken, or the one chosen in the settings. With internet that is one of the maker's online
 * voices, which sound much more like a person (the sentence goes to the maker, Google for example); without internet, or when an online
 * voice doesn't answer, the best one on the phone speaks.
 */
object Voice {
    private var tts: TextToSpeech? = null; private var ready = false; private val waiting = ArrayList<String>(); private var n = 0; private val said = HashMap<String, String>()
    class Pick(val id: String, val country: String, val quality: Int, val net: Boolean)
    /** the best first: with internet the online ones before those on the phone, then the quality, then British before the others. Pure, for the tests */
    fun order(l: List<Pick>, online: Boolean) = l.filter { online || !it.net }.ifEmpty { l }.sortedWith(compareBy({ it.net != online }, { -it.quality }, { if (it.country == "GB") 0 else if (it.country == "US") 1 else 2 }, { it.id }))
    private fun online(c: Context) = runCatching { val m = c.getSystemService(android.net.ConnectivityManager::class.java); m.getNetworkCapabilities(m.activeNetwork)?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true }.getOrDefault(false)
    private fun picks(t: TextToSpeech, online: Boolean) = order(runCatching { t.voices?.filter { it.locale.language == "en" && !it.features.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) && !it.name.endsWith("-language") }?.map { Pick(it.name, it.locale.country, it.quality, it.isNetworkConnectionRequired) } }.getOrNull() ?: emptyList(), online)
    private fun use(c: Context, t: TextToSpeech, offline: Boolean = false) {
        val l = picks(t, !offline && online(c)); val want = Days.prefs(c).getString("voice", "") ?: ""; val p = l.firstOrNull { it.id == want && !(offline && it.net) } ?: l.firstOrNull { !(offline && it.net) } ?: l.firstOrNull()
        val v = p?.let { q -> t.voices?.firstOrNull { it.name == q.id } }
        if (v != null) t.voice = v else if (t.isLanguageAvailable(Locale.UK) >= TextToSpeech.LANG_AVAILABLE) t.language = Locale.UK else t.language = Locale.ENGLISH
        t.setSpeechRate(if (p?.net == true) 1f else .96f); t.setPitch(1f)                                    // a little slower: easier to understand in the wind
    }
    private fun speak(c: Context, t: TextToSpeech, text: String) { use(c, t); val id = "ski" + ++n; said[id] = text; t.speak(text, TextToSpeech.QUEUE_ADD, null, id) }
    @Synchronized private fun begin(c: Context) {
        if (tts != null) return; val a = c.applicationContext
        tts = TextToSpeech(a) { ok -> synchronized(this) {
            ready = ok == TextToSpeech.SUCCESS; val t = tts ?: return@synchronized
            if (ready) {
                t.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(id: String?) {}
                    override fun onDone(id: String?) { synchronized(this@Voice) { said.remove(id) } }
                    @Deprecated("older Androids call it") override fun onError(id: String?) = synchronized(this@Voice) { val s = said.remove(id); if (s != null) { use(a, t, true); t.speak(s, TextToSpeech.QUEUE_ADD, null, "again") } }
                    override fun onError(id: String?, code: Int) { @Suppress("DEPRECATION") onError(id) }
                })
                waiting.forEach { speak(a, t, it) }
            }
            waiting.clear() } }
    }
    @Synchronized fun say(c: Context, text: String) { if (text.isBlank()) return; begin(c); val t = tts; if (ready && t != null) speak(c.applicationContext, t, text) else waiting += text }
    /** the voices to choose from: {ready, now, list: [{id, country, net}]} */
    @Synchronized fun list(c: Context): JSONObject {
        begin(c); val t = tts; val o = JSONObject().put("ready", ready).put("now", Days.prefs(c).getString("voice", "") ?: ""); if (!ready || t == null) return o.put("list", JSONArray())
        return o.put("list", JSONArray().also { a -> picks(t, online(c)).forEach { a.put(JSONObject().put("id", it.id).put("country", it.country).put("net", it.net)) } })
    }
}

/** the way being guided now; positions come from the recording, or from the open app */
object Nav {
    @Volatile private var guide: Guide? = null
    @Volatile var last = ""; private set
    fun start(c: Context, plan: String) { val g = Guide(JSONObject(plan)); guide = g; last = ""; Voice.say(c, listOf("Okay, off to ${g.to}.", "Alright, let's head to ${g.to}.", "Let's go to ${g.to}.").random()) }
    fun stop() { guide = null; last = "" }
    val on get() = guide?.let { !it.over } ?: false
    fun take(c: Context, l: Location) {
        val g = guide ?: return; val s = synchronized(g) { g.take(l.latitude, l.longitude, if (l.hasAccuracy()) l.accuracy.toDouble() else 99.0, l.time) } ?: return
        last = s; Voice.say(c, s); if (g.over) guide = null
    }
    fun json(): String { val g = guide; return JSONObject().put("on", g != null && !g.over).put("to", g?.to ?: "").put("step", g?.step ?: -1).put("left", g?.let { max(0.0, it.total - it.done) } ?: 0.0).put("off", g?.off ?: false).put("said", last).toString() }
}
