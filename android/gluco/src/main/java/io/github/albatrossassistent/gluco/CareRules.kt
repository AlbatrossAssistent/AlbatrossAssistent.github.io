package io.github.albatrossassistent.gluco

/** Spare phone care: when to say something and when to try again. Plain rules, no Android in here (CareRulesTest). */
internal object CareRules {
    const val MIN = 60_000L

    // ---- the spare phone's battery, as the main phone hears it ----
    /** [cycle]: it was low and hasn't been full since. Only then "charging" and "charged" are worth a message. */
    data class Battery(val low: Boolean = false, val veryLow: Boolean = false, val plugged: Boolean = false, val cycle: Boolean = false)

    /** Each message once; around a limit nothing is repeated, because a limit counts again only 5 % above it. */
    fun battery(s: Battery, level: Int, charging: Boolean): Pair<Battery, String?> {
        val t = s.copy(low = s.low && level < 25, veryLow = s.veryLow && level < 15)
        return when {
            level !in 0..100 -> s to null
            !charging && level <= 10 && !t.veryLow -> Battery(low = true, veryLow = true, cycle = true) to "verylow"
            !charging && level <= 20 && !t.low -> t.copy(low = true, plugged = false, cycle = true) to "low"
            level >= 80 && t.cycle -> t.copy(cycle = false, plugged = false) to "charged"
            charging && t.cycle && !t.plugged -> t.copy(plugged = true) to "charging"
            else -> t to null
        }
    }

    const val REST = 10; const val RESTED = 80
    /** battery protection: it starts at 10 % and ends at 80 %. [skip]: ended by hand, so not again before the battery was over 15 %. An unknown level changes nothing. */
    fun guard(on: Boolean, skip: Boolean, level: Int): Pair<Boolean, Boolean> = when {
        level !in 0..100 -> on to skip
        on -> (level < RESTED) to false
        skip && level <= 15 -> false to true
        else -> (level <= REST) to false
    }

    // ---- the spare phone doesn't answer ----
    data class Silence(val since: Long = 0, val misses: Int = 0, val told: Boolean = false)
    const val SILENT = 30 * MIN
    /** [route]: this phone has a way to the spare phone at all. Without one, nothing is counted and nothing is said. */
    fun silence(s: Silence, now: Long, answered: Boolean, route: Boolean): Pair<Silence, String?> {
        if (answered) return Silence() to (if (s.told) "back" else null)
        if (!route || s.since > now) return s.copy(since = 0, misses = 0) to null
        val t = s.copy(since = if (s.since == 0L) now else s.since, misses = s.misses + 1)
        return if (!t.told && t.misses >= 3 && now - t.since >= SILENT) t.copy(told = true) to "silent" else t to null
    }
    /** what the last known battery says about the reason */
    fun guess(level: Int, charging: Boolean) = if (level < 0) "unknown" else if (level <= 20 && !charging) "empty" else "wifi"

    // ---- repairing ----
    /** the waits after each try; after the last one it gives up and stays quiet until the problem is gone or the phone restarts */
    val WAITS = longArrayOf(2 * MIN, 10 * MIN, 30 * MIN, 60 * MIN)
    data class Repair(val tries: Int = 0, val nextAt: Long = 0, val since: Long = 0, val goneAt: Long = 0, val gaveUp: Boolean = false)
    /**
     * What to do now: "try", "gaveup" (once), "fixed" (once) or null. A problem that comes back within half an hour goes on
     * counting where it was, so one that is fixed for a moment again and again also ends.
     */
    fun repair(s: Repair, problem: Boolean, now: Long): Pair<Repair, String?> {
        if (!problem) return when {
            s.since > 0 -> s.copy(since = 0, goneAt = now) to "fixed"
            s.goneAt > 0 && now - s.goneAt !in 0 until 30 * MIN -> Repair() to null
            else -> s to null
        }
        val t = s.copy(since = if (s.since in 1..now) s.since else now, goneAt = 0, nextAt = minOf(s.nextAt, now + WAITS.last()))
        return when {
            t.gaveUp || now < t.nextAt -> t to null
            t.tries >= WAITS.size -> t.copy(gaveUp = true) to "gaveup"
            else -> t.copy(tries = t.tries + 1, nextAt = now + WAITS[t.tries]) to "try"
        }
    }

    // ---- telling the main phone what a person has to do ----
    /** [told]: what was said, and when it was last still true. New ones to say now; one that comes and goes is said again only after 6 hours. */
    fun needs(told: Map<String, Long>, needs: List<String>, now: Long): Pair<Map<String, Long>, List<String>> {
        val kept = told.filter { now - it.value in 0 until 6 * 60 * MIN }
        return (kept + needs.associateWith { now }) to needs.filter { it !in kept }
    }
}
