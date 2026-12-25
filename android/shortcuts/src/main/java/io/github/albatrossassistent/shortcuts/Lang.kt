package io.github.albatrossassistent.shortcuts

import org.json.JSONObject
import java.util.Locale

/** English or German: the phone's language, or the one chosen in the settings. The words are in assets/de.js, shared with the pages. */
object Lang {
    private val de: JSONObject by lazy { runCatching { val s = Engine.app.assets.open("de.js").use { String(it.readBytes()) }; JSONObject(s.substring(s.indexOf("/*[*/") + 5, s.indexOf("/*]*/"))) }.getOrDefault(JSONObject()) }
    private val holes by lazy { de.keys().asSequence().filter { "%" in it && it.length > 4 }.map { Regex(it.split("%").joinToString("(.*)") { p -> Regex.escape(p) }, RegexOption.DOT_MATCHES_ALL) to de.getString(it) }.toList() }
    fun code(): String = Store.db.optString("lang").ifEmpty { if (Locale.getDefault().language == "de") "de" else "en" }
    /** a fixed text, or a message like "“x” isn't a number", whose own words stay as they are */
    fun t(s: String): String { if (code() != "de") return s; de.optString(s).let { if (it.isNotEmpty()) return it }
        for ((r, to) in holes) { val m = r.matchEntire(s) ?: continue; var i = 0; val own = !(s.startsWith("Allow “") || s.startsWith("Only if: ")); return to.split("%").reduce { a, b -> val x = m.groupValues.getOrElse(++i) { "" }; a + (if (own) x else t(x)) + b } }
        return s }
}
