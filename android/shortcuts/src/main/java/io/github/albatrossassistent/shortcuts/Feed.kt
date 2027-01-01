package io.github.albatrossassistent.shortcuts

/** News as websites offer them for reading elsewhere (RSS and Atom): the headlines and where each leads. */
object Feed {
    class News(val name: String, val items: List<Pair<String, String>>)
    private val CODES = mapOf("amp" to "&", "lt" to "<", "gt" to ">", "quot" to "\"", "apos" to "'", "nbsp" to " ", "ndash" to "–", "mdash" to "—", "hellip" to "…", "auml" to "ä", "ouml" to "ö", "uuml" to "ü", "Auml" to "Ä", "Ouml" to "Ö", "Uuml" to "Ü", "szlig" to "ß", "bdquo" to "„", "ldquo" to "“", "rdquo" to "”", "lsquo" to "‘", "rsquo" to "’")
    private fun signs(s: String) = Regex("&(#x?[0-9a-fA-F]{1,6}|[A-Za-z]{2,8});").replace(s) { m -> val k = m.groupValues[1]
        if (k[0] == '#') (if (k[1] == 'x') k.drop(2).toIntOrNull(16) else k.drop(1).toIntOrNull())?.takeIf { it in 32..0x10FFFF && it !in 0xD800..0xDFFF }?.let { String(Character.toChars(it)) } ?: "" else CODES[k] ?: m.value }
    /** one line of plain text */
    private fun line(s: String): String { var t = s.trim(); if (t.startsWith("<![CDATA[")) t = t.removePrefix("<![CDATA[").substringBefore("]]>") else t = signs(t); return signs(t.replace(Regex("<[^<>]{0,2000}>"), "")).replace(Regex("\\s+"), " ").trim().take(300) }
    /** what stands between <tag …> and </tag>, from `from` on and before `to` */
    private fun inside(t: String, tag: String, from: Int, to: Int): String? {
        var a = from; while (true) { a = t.indexOf("<$tag", a); if (a < 0 || a >= to) return null; if (t.getOrNull(a + tag.length + 1)?.let { it == '>' || it.isWhitespace() } == true) break; a++ }
        val b = t.indexOf('>', a); if (b < 0 || b >= to || t[b - 1] == '/') return null; val e = t.indexOf("</$tag>", b); return if (e < 0 || e > to) null else t.substring(b + 1, e)
    }
    private val LINK = Regex("<link\\s[^<>]{0,2000}>"); private val HREF = Regex("href\\s*=\\s*[\"']([^\"']+)")
    private fun web(s: String?) = s?.let(::line)?.takeIf { it.startsWith("https://", true) || it.startsWith("http://", true) } ?: ""        // a feed can't start other apps

    fun read(t: String, most: Int): News {
        val tag = if (t.contains("<item>") || t.contains("<item ")) "item" else if (t.contains("<entry>") || t.contains("<entry ")) "entry" else if (t.contains("<rss") || t.contains("<feed")) "" else throw Problem("There are no news at this address. It has to be a news feed (RSS)")
        val out = ArrayList<Pair<String, String>>(); var at = 0; val first = if (tag.isEmpty()) t.length else maxOf(0, t.indexOf("<$tag"))
        while (tag.isNotEmpty() && out.size < most) {
            at = t.indexOf("<$tag", at); if (at < 0) break; val end = t.indexOf("</$tag>", at); if (end < 0) break
            val name = inside(t, "title", at, end)?.let(::line).orEmpty(); var link = web(inside(t, "link", at, end))
            if (link.isEmpty()) { val l = LINK.findAll(t.substring(at, end)).map { it.value }.toList(); link = web((l.firstOrNull { "rel=" !in it || "alternate" in it } ?: "").let { HREF.find(it)?.groupValues?.get(1) }) }
            if (name.isNotEmpty()) out += name to link; at = end + 1
        }
        return News(inside(t, "title", 0, first)?.let(::line).orEmpty(), out)
    }
    /** the letters a page is written in: from the answer's head, else from its first line, else UTF-8 */
    fun letters(type: String?, b: ByteArray): String {
        val n = Regex("charset=\"?([\\w-]+)", RegexOption.IGNORE_CASE).find(type ?: "")?.groupValues?.get(1) ?: Regex("encoding=[\"']([\\w-]+)").find(String(b, 0, minOf(b.size, 200), Charsets.ISO_8859_1))?.groupValues?.get(1)
        return String(b, runCatching { charset(n ?: "UTF-8") }.getOrDefault(Charsets.UTF_8))
    }
}

/** Shortcuts that are to run later. Kept in a file of the app, so that they survive a restart. */
object Later {
    private const val MOST = 200
    private fun all() = Run.list(runCatching { org.json.JSONArray(Engine.prefs().getString("later", "[]")) }.getOrNull())
    private fun keep(l: List<org.json.JSONObject>) { Engine.prefs().edit().putString("later", org.json.JSONArray(l).toString()).commit() }
    /** "20" is minutes from now; "18:30" the next time it is half past six; or a day and a time */
    fun moment(s: String, now: java.time.ZonedDateTime): Long { val m = Text.num(s.trim()); if (m != null) { if (m < 0 || m > 527_040) throw Problem("That is too far away: at most a year"); return now.toInstant().toEpochMilli() + (m * 60_000).toLong() }
        return Weather.moment(s, now.toLocalDateTime()).atZone(now.zone).toInstant().toEpochMilli() }
    @Synchronized fun add(flow: String, at: Long, vars: Map<String, String>) { if (Store.flow(flow) == null) throw Problem("The shortcut to run is gone"); val l = all(); if (l.size >= MOST) throw Problem("Too many shortcuts are waiting to run later")
        keep(l + org.json.JSONObject().put("flow", flow).put("at", at).put("vars", org.json.JSONObject(vars))) }
    /** takes out what is due */
    @Synchronized fun due(now: Long): List<Pair<String, Map<String, String>>> { val (go, stay) = all().partition { it.optLong("at") <= now }; if (go.isEmpty()) return emptyList(); keep(stay)
        return go.sortedBy { it.optLong("at") }.map { j -> val v = j.optJSONObject("vars"); j.optString("flow") to (v?.keys()?.asSequence()?.associateWith { v.optString(it) } ?: emptyMap()) } }
    @Synchronized fun next(): Long? = all().minOfOrNull { it.optLong("at") }
}
