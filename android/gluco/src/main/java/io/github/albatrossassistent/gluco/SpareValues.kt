package io.github.albatrossassistent.gluco

import android.content.Context
import org.json.JSONObject

/**
 * What the spare phone read as text in CamAPS (its Information panel, side menu and mode lines: active insulin, reservoir, pump
 * battery, sensor times, insulin today…), sent to the patient's phone together with the graph. Until 1.9.0 only the graph was sent.
 *
 * Kept apart from this phone's own readings on purpose: they are only shown (Gluco's page, Moonbase Shortcuts). The alarms and the
 * alarm screen's "units to give" go on using what this phone read itself (CamapsScreen.current), so nothing about them changes.
 */
internal object SpareValues {
    private const val OWN = "camaps_visible"
    private const val PREFS = "camaps_spare"
    private const val DAY = 86_400_000L
    /** the values worth sending: not the entry screens, which are about what is typed on that phone */
    val numbers = listOf("activeInsulin", "infusionRate") + CamapsInfo.keys
    val texts = CamapsInfo.textKeys
    data class Seen(val value: String, val at: Long)

    /** the newer one of each; one from the future (a clock that is off) or older than a day is left out */
    fun newest(own: Map<String, Seen>, spare: Map<String, Seen>, now: Long): Map<String, Pair<Seen, Boolean>> = buildMap {
        for (k in own.keys + spare.keys) {
            val o = own[k]?.takeIf { now - it.at in -300_000L until DAY }; val s = spare[k]?.takeIf { now - it.at in -300_000L until DAY }
            if (o != null && (s == null || o.at >= s.at)) put(k, o to false) else if (s != null) put(k, s to true)
        }
    }
    /**
     * What is shown and passed on. A value the spare phone read more than half an hour ago (it is offline, or CamAPS isn't read there)
     * is not a value any more: null, shown as "N/A" with when it was last read, also after a day. Its menu is read every 15 minutes.
     */
    data class Shown(val value: String?, val at: Long, val spare: Boolean)
    const val STALE = 30 * 60_000L
    fun shown(own: Map<String, Seen>, spare: Map<String, Seen>, now: Long): Map<String, Shown> = buildMap {
        for ((k, s) in newest(own, spare, now)) put(k, Shown(s.first.value.takeUnless { s.second && now - s.first.at > STALE }, s.first.at, s.second))
        for ((k, s) in spare) if (k !in this && s.at in 1 until now) put(k, Shown(null, s.at, true))
    }
    /** only what this app knows, only plain numbers and short texts */
    fun valid(key: String, value: String) = if (key in texts) value.length in 1..120 else key in numbers && value.toDoubleOrNull()?.let { it.isFinite() && it in -1e6..1e6 } == true

    private fun stored(c: Context, prefs: String): Map<String, Seen> = c.getSharedPreferences(prefs, Context.MODE_PRIVATE).let { p ->
        buildMap { for (k in numbers + texts) p.getString(k, null)?.let { put(k, Seen(it, p.getLong(k + "At", 0))) } } }

    /** the spare phone: for the "chart" answer (CamapsWide.export), sealed there */
    fun export(c: Context): JSONObject = JSONObject().also { j ->
        val now = System.currentTimeMillis()
        for ((k, s) in stored(c, OWN)) if (now - s.at in 0L until DAY) j.put(k, JSONObject().put("v", s.value).put("at", s.at)) }

    /** the patient's phone: keeps the ones that are newer than what the spare phone sent before. True when something was new. */
    fun import(c: Context, j: JSONObject?): Boolean {
        val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); val now = System.currentTimeMillis()
        val e = p.edit(); var new = false
        for (k in numbers + texts) {
            val o = j?.optJSONObject(k) ?: continue
            val v = o.optString("v"); val at = o.optLong("at")
            if (!valid(k, v) || now - at !in -300_000L until DAY || at <= p.getLong(k + "At", 0)) continue
            e.putString(k, v).putLong(k + "At", at); new = true
        }
        if (new) e.apply()
        return new
    }
    fun clear(c: Context) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()

    /** the newest of both phones, for showing: {key: {value, seenAt, spare}}, or {na: true, seenAt, spare} without a value when it is too old — numbers and texts apart */
    fun latest(c: Context): Pair<JSONObject, JSONObject> {
        val n = JSONObject(); val t = JSONObject()
        for ((k, s) in shown(stored(c, OWN), stored(c, PREFS), System.currentTimeMillis())) {
            val o = JSONObject().put("seenAt", s.at).put("spare", s.spare)
            if (s.value == null) (if (k in texts) t else n).put(k, o.put("na", true))
            else if (k in texts) t.put(k, o.put("value", s.value)) else s.value.toDoubleOrNull()?.let { n.put(k, o.put("value", it)) }
        }
        return n to t
    }
}
