package io.github.albatrossassistent.gluco

import android.content.Context

/** The main phone updates Gluco on the spare phone: it asks for it and says how far it is. The spare loads the released file itself, as with a tap there. */
object FarUpdate {
    /** for the page; empty: nothing was asked */
    @Volatile var text = ""; private set
    @Volatile private var on = false

    /** what the spare says ("version|state|percent|newer") in words; the second: it is over. before: the version when it began */
    internal fun words(line: String, before: String): Pair<String, Boolean> {
        val p = line.split("|"); if (p.size < 4) return "The spare phone needs Gluco 1.13.0 first: install it there once by hand" to true
        val (v, state, done, newer) = p
        return when {
            before.isNotEmpty() && v != before -> "Gluco on the spare phone is now $v" to true
            state == "newest" -> "The spare phone already has the newest Gluco: $v" to true
            state == "error" -> "The update on the spare phone didn't work. Try again" to true
            state == "installing" || state == "ready" -> "Tap Install once on the spare phone" to false
            state == "downloading" -> "The spare phone loads Gluco $newer" + (if ((done.toIntOrNull() ?: -1) in 0..100) ": $done %" else "") to false
            else -> "The spare phone looks for the update" to false
        }
    }
    /** changed: the page shows the new words; end: the last ones, once */
    fun start(c: Context, changed: () -> Unit, end: (String) -> Unit) {
        if (on) return; on = true
        Thread {
            fun tell(t: String) { if (t != text) { text = t; changed() } }
            val last = try {
                tell("Asking the spare phone"); CamapsPeer.sendNow(c, "status")                  // is it there at all? An older Gluco answers this too
                val first = runCatching { CamapsPeer.sendNow(c, "version") }.getOrDefault(""); val before = first.substringBefore('|'); val old = words(first, "")
                if (first.count { it == '|' } < 3) old.first else {
                    CamapsPeer.version(c, before); val r = CamapsPeer.sendNow(c, "update")
                    if (r.startsWith("error ")) "The spare phone says: " + r.removePrefix("error ") else {
                        val stop = System.currentTimeMillis() + 5 * 60_000L; var out = ""; var asked = ""
                        // while it installs, Gluco there is gone for some seconds: no answer is normal then
                        while (out.isEmpty() && System.currentTimeMillis() < stop) { Thread.sleep(3000); val l = runCatching { CamapsPeer.sendNow(c, "version") }.getOrNull() ?: continue
                            val (t, over) = words(l, before); asked = t; if (over) { out = t; CamapsPeer.version(c, l.substringBefore('|')) } else tell(t) }
                        out.ifEmpty { if (asked.startsWith("Tap")) asked else "The spare phone didn't say that the update is done. Look at it there" }
                    }
                }
            } catch (e: Exception) { CamapsPeer.failed(c, e); "Couldn't reach the spare phone: " + (e.message ?: "") }
            on = false; text = ""; changed(); end(last)
        }.start()
    }
}
