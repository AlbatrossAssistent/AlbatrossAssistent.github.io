package io.github.albatrossassistent.gluco

import io.github.albatrossassistent.app.DeliveredBolus

// Each candidate is one accessible label, or a label paired with the value in its own row.
// A calculator entry and a displayed delivery are distinct observations.
internal object ScreenFields {
    private const val units = "(?:U|IE|UI|E)"
    private val separator = Regex("""[\r\n;|]+|\s{2,}""")
    private val carbEntry = Regex("""(?:Carbs|Carbohydrates|Kohlenhydrate|Glucides)\s+g(?:\s*CHO)?\s+(\d{1,4}(?:[.,]\d{1,2})?)""", RegexOption.IGNORE_CASE)
    private fun field(label: String, unit: String) = Regex(
        """(?:$label)\s*[:：]?\s*(\d{1,4}(?:[.,]\d{1,3})?)\s*$unit""", RegexOption.IGNORE_CASE)
    private val fields = mapOf(
        "activeInsulin" to field("Active insulin|Aktives Insulin|Insuline active", units),
        "infusionRate" to field("Insulin infusion rate|Insulin delivery rate|Current basal rate|Aktuelle Basalrate|Aktuelle Insulininfusionsrate|Aktuelle Insulinabgaberate|Insulinabgaberate|Insulinabgaberate aktuell|Débit d.insuline", "$units\\s*/\\s*(?:h|Stunde)"),
        "carbsShown" to field("Carbs|Carbohydrates|Carbs entered|Carbohydrates entered|Kohlenhydrate|Eingegebene Kohlenhydrate|Glucides", "g(?:\\s*CHO)?")
    )

    fun read(rows: Iterable<String>): Map<String, Double> {
        val values = mutableMapOf<String, MutableSet<Double>>()
        fun check(text: String) {
            DeliveredBolus.read(listOf(text))?.let {
                values.getOrPut("bolusDelivered") { mutableSetOf() }.add(it)
            }
            carbEntry.matchEntire(text.trim())?.let {
                values.getOrPut("carbsShown") { mutableSetOf() }.add(it.groupValues[1].replace(',', '.').toDouble())
            }
            for ((key, pattern) in fields) {
                val match = pattern.matchEntire(text.trim()) ?: continue
                val number = match.groupValues[1].replace(',', '.').toDoubleOrNull() ?: continue
                values.getOrPut(key) { mutableSetOf() }.add(number)
            }
        }
        for (row in rows) {
            check(row)
            val parts = row.split(separator).map { it.trim() }.filter { it.isNotEmpty() }
            parts.forEach(::check)
            parts.zipWithNext().forEach { (label, value) -> check("$label $value") }
        }
        return values.mapNotNull { (key, found) -> found.singleOrNull()?.let { key to it } }.toMap()
    }
}
