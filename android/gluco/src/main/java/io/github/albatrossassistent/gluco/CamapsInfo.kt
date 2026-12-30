package io.github.albatrossassistent.gluco

/**
 * CamAPS FX panels that show their values as text: the Information dialog (the "i" on the home card),
 * the side menu (pump fill, sensor times) and the mode lines on the home screen.
 * Active insulin and the delivery rate in these panels are read by [ScreenFields].
 */
internal object CamapsInfo {
    private const val NUM = """(\d{1,5}(?:[.,]\d{1,3})?)"""
    private const val UNITS = """(?:IE|U|UI|E)"""
    private const val GLUCOSE = """(?:mg/dL|mmol/L)"""
    private val I = setOf(RegexOption.IGNORE_CASE)
    private fun line(label: String, unit: String) = Regex("""(?:$label)\s*:\s*$NUM\s*$unit""", I)

    private val infoLines = listOf(
        "reservoirUnits" to line("Reservoir|Réservoir", UNITS),
        "pumpBatteryPercent" to line("Pumpenbatterie|Pump battery|Batterie de la pompe", "%"),
        "lastBolusUnits" to line("Bolus", UNITS),
        "glucoseTarget" to line("Glukosezielwert|Glucose target", GLUCOSE),
        "insulinToday" to line("Insulin heute|Insulin today", UNITS),
        "insulinYesterday" to line("Insulin gestern|Insulin yesterday", UNITS),
        "glucoseToday" to line("Glukose heute|Glucose today", GLUCOSE),
        "glucoseYesterday" to line("Glukose gestern|Glucose yesterday", GLUCOSE))
    private val agoLines = listOf("pumpContactMinutesAgo" to "Pumpenverbindung|Pump connection",
        "sensorDataMinutesAgo" to "Sensordaten|Sensor data").map { (key, label) ->
        key to Regex("""(?:$label)\s*:\s*(?:vor\s+)?(\d{1,5})\s*([A-Za-zä]+)(?:\s+ago)?""", I) }

    // label in the side menu -> its value, which is the next label below it
    private val menuDurations = mapOf(
        "reservoirFilledMinutes" to listOf("Füllung seit", "Filled since"),
        "sensorInsertedMinutes" to listOf("Anlage seit", "Inserted since"),
        "sensorEndsInMinutes" to listOf("Ende Sensorsitzung", "Sensor session ends", "End of sensor session"),
        "lastCalibrationMinutes" to listOf("Letzte Kalibrierung", "Last calibration"))
    private val duration = Regex("""(?:(\d{1,3})\s*d)?\s*(?:(\d{1,2})\s*h)?\s*(?:(\d{1,2})\s*min)?""", I)

    val keys = infoLines.map { it.first } + agoLines.map { it.first } + menuDurations.keys + "autoMode"
    val textKeys = listOf("loopMode", "trendText")

    private fun minutes(amount: Int, unit: String): Double? = when (unit.lowercase().trimEnd('n', 's').removeSuffix("e")) {
        "sekund", "second", "secon" -> amount / 60.0
        "minut", "minute" -> amount.toDouble()
        "stund", "hour" -> amount * 60.0
        "tag", "day" -> amount * 1440.0
        else -> null
    }

    fun minutesOf(text: String): Double? {
        val m = duration.matchEntire(text.trim()) ?: return null
        val (d, h, min) = m.destructured
        if (d.isEmpty() && h.isEmpty() && min.isEmpty()) return null
        return (d.toIntOrNull() ?: 0) * 1440.0 + (h.toIntOrNull() ?: 0) * 60.0 + (min.toIntOrNull() ?: 0)
    }

    private fun below(labels: List<FormLabel>, label: FormLabel) = labels.filter {
        it !== label && it.top >= label.bottom - 4 && it.top <= label.bottom + 2 * label.height &&
            it.left < label.right && it.right > label.left
    }.minByOrNull { it.top }

    fun read(labels: List<FormLabel>): Map<String, Double> = buildMap {
        for (text in labels.flatMap { it.text.lines() }.map { it.trim() }.filter { it.isNotEmpty() }) {
            for ((key, pattern) in infoLines) pattern.matchEntire(text)?.let {
                it.groupValues[1].replace(',', '.').toDoubleOrNull()?.let { v -> put(key, v) }
            }
            for ((key, pattern) in agoLines) pattern.matchEntire(text)?.let {
                minutes(it.groupValues[1].toInt(), it.groupValues[2])?.let { v -> put(key, v) }
            }
        }
        for ((key, names) in menuDurations) {
            val label = labels.firstOrNull { it.text in names } ?: continue
            below(labels, label)?.let { minutesOf(it.text) }?.let { put(key, it) }
        }
        labels.firstOrNull { it.text == "Auto mode" }?.let { below(labels, it) }?.text?.let {
            when (it.lowercase()) { "an", "on", "activé" -> put("autoMode", 1.0); "aus", "off", "désactivé" -> put("autoMode", 0.0) }
        }
    }

    private val loop = Regex("""CamAPS (?!FX\b)[\p{L} ]{2,24}""")
    private val trend = Regex("""(?:Glukose|Glucose) [^.]{3,40}\.(?: [^.]{3,60}\.?)?""")

    /** the Information panel says there was no bolus yet ("Bolus: ---") */
    fun noBolus(labels: List<FormLabel>) = labels.any { l -> l.text.lines().any { Regex("""Bolus\s*:\s*-{2,}""").matches(it.trim()) } }

    fun texts(labels: List<FormLabel>): Map<String, String> = buildMap {
        if (labels.none { it.text == "Auto mode" }) return@buildMap
        labels.map { it.text }.firstOrNull { loop.matches(it) }?.let { put("loopMode", it) }
        labels.map { it.text }.firstOrNull { trend.matches(it) }?.let { put("trendText", it) }
    }
}
