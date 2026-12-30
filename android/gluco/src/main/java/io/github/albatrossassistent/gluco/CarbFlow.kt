package io.github.albatrossassistent.gluco

/**
 * The way of a meal photo, from "take a photo" to the grams, as the live chip and the small window over CamAPS show it.
 * Pure logic, no Android. An alarm always comes first: while one is on, [visible] is false and [chip] says nothing, so the
 * window goes away and the chip has the glucose. When CamAPS's meal screen is gone for good, the photo is dropped too.
 */
internal class CarbFlow(private val de: Boolean = false) {
    enum class Phase { OFF, CAMERA, LOOKING, RESULT, FAILED }
    var phase = Phase.OFF; private set
    var grams = 0
    var message = ""; private set
    /** goes up with every new question and every cancel: an answer to an older one is ignored */
    var turn = 0; private set
    private var awayAt = 0L
    val on: Boolean get() = phase != Phase.OFF

    fun start() { turn++; phase = Phase.CAMERA; awayAt = 0L }
    /** the photo is taken (or asked about again): the number the answer has to bring back */
    fun look(): Int { turn++; phase = Phase.LOOKING; message = ""; return turn }
    fun say(of: Int, text: String): Boolean { if (of != turn || phase != Phase.LOOKING) return false; message = text; return true }
    fun result(of: Int, g: Int): Boolean { if (of != turn || phase != Phase.LOOKING) return false; grams = g; phase = Phase.RESULT; return true }
    fun failed(of: Int, why: String): Boolean { if (of != turn || (phase != Phase.LOOKING && phase != Phase.CAMERA)) return false; message = why; phase = Phase.FAILED; return true }
    fun cancel() { turn++; phase = Phase.OFF; message = ""; grams = 0; awayAt = 0L }

    /** [meal]: CamAPS's meal screen is in front. Whether the window shows; away for [AWAY] without an alarm: over. */
    fun visible(now: Long, meal: Boolean, alarm: Boolean): Boolean {
        if (!on) return false
        if (alarm) { awayAt = 0L; return false }
        if (meal) { awayAt = 0L; return true }
        if (awayAt == 0L) awayAt = now
        if (now - awayAt >= AWAY) cancel()
        return false
    }

    /** (chip, line) for the live chip; null: the photo has nothing to say */
    fun chip(alarm: Boolean): Pair<String, String>? = if (alarm) null else when (phase) {
        Phase.OFF -> null
        Phase.CAMERA -> if (de) "Foto" to "Kohlenhydrate vom Foto · Mahlzeit fotografieren" else "Photo" to "Carbs from a photo · take a photo of the meal"
        Phase.LOOKING -> if (de) "Moment" to "Kohlenhydrate vom Foto · wird erkannt" else "Wait…" to "Carbs from a photo · recognising"
        Phase.RESULT -> "≈${grams} g" to if (de) "Schätzung vom Foto: ${grams} g · prüfen, dann übernehmen oder abbrechen" else "Estimate from the photo: ${grams} g · check it, then use it or cancel"
        Phase.FAILED -> if (de) "Foto ?" to "Kohlenhydrate vom Foto · keine Schätzung" else "Photo?" to "Carbs from a photo · no estimate"
    }
    companion object { const val AWAY = 12_000L }
}
