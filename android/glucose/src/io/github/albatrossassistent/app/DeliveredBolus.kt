package io.github.albatrossassistent.app

/** Match a completed delivery and its amount together, including split title/value labels. */
object DeliveredBolus {
    private const val amount = """(\d{1,2}(?:[.,]\d{1,3})?)\s*(?:IE|I\.E\.|U|UI|E|units?|Einheiten|unités)"""
    private const val status = """(?:bolus delivered|delivered bolus|bolus given|insulin (?:given|delivered)|abgegebener bolus|abgegebene insulinmenge|(?:bolus|insulin) (?:erfolgreich )?(?:abgegeben|verabreicht)|bolus administré)"""
    private val complete = listOf(
        Regex("""$status\s*[:：]?\s*$amount[.!]?""", RegexOption.IGNORE_CASE),
        Regex("""(?:bolus\s*[:：]?\s*)?$amount\s+(?:insulin\s+|bolus\s+)?(?:abgegeben|verabreicht|delivered)[.!]?""", RegexOption.IGNORE_CASE)
    )
    fun read(rows: Iterable<String>): Double? {
        val doses = mutableSetOf<Double>()
        for (row in rows) for (pattern in complete) {
            val m = pattern.matchEntire(row.trim()) ?: continue
            val v = m.groupValues[1].replace(',', '.').toDoubleOrNull() ?: continue
            if (v > 0 && v <= 50) doses.add(v)
        }
        return doses.singleOrNull()
    }
}
