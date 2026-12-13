package io.github.albatrossassistent.gluco

import org.junit.Assert.assertEquals
import org.junit.Test
import java.util.Locale

class EntryLiveTest {
    private fun label(text: String, x: Int = 0, y: Int = 0) = FormLabel(text, x, y, x + 36, y + 12)
    private val de = Locale.GERMANY

    @Test fun deliveryScreenIsReadAsAnEntryScreen() {
        val screen = listOf(label("0,0", 50, 35), label("IE", 50, 51), label("Die Abgabe startet in 5 Sekunden", 0, 80), label("Abbrechen", 0, 120))
        assertEquals(true, CamapsForms.entering(screen))
        assertEquals(mapOf("deliveryUnits" to 0.0), CamapsForms.read(screen))
    }

    @Test fun nothingRecognisedSaysWait() {
        assertEquals("…" to "CamAPS entry · wait, nothing recognised yet", EntryLog.live(null, "IE", de))
    }

    @Test fun showsSuggestionWhatWasSetAndTheDifference() {
        val log = EntryLog()
        log.feed(0, mapOf("calculatorCarbsGrams" to 30.0, "calculatorTotalUnits" to 4.9))
        assertEquals("30 g · 4,9 IE" to "CamAPS entry · 30 g carbs · CamAPS 4,9 IE", EntryLog.live(log.current, "IE", de))
        log.feed(1000, mapOf("bolusReviewUnits" to 5.5))
        assertEquals("30 g · 5,5 IE" to "CamAPS entry · 30 g carbs · CamAPS 4,9 IE · set 5,5 IE · you +0,6 IE", EntryLog.live(log.current, "IE", de))
        log.feed(2000, mapOf("deliveryUnits" to 0.0))
        assertEquals("CamAPS entry · 30 g carbs · CamAPS 4,9 IE · set 5,5 IE · you +0,6 IE · delivery about to start", EntryLog.live(log.current, "IE", de).second)
        log.feed(3000, mapOf("deliveryUnits" to 1.25))
        assertEquals(5.5, log.current!!.units!!, 0.0)          // the counting delivery does not change what was set
        assertEquals(0, log.current!!.corrections - 0)         // nor count as the patient correcting
    }

    @Test fun lessThanSuggestedShowsAMinus() {
        val log = EntryLog()
        log.feed(0, mapOf("calculatorCarbsGrams" to 20.0, "calculatorTotalUnits" to 3.0))
        log.feed(1000, mapOf("bolusReviewUnits" to 2.0))
        assertEquals("20 g · 2,0 IE" to "CamAPS entry · 20 g carbs · CamAPS 3,0 IE · set 2,0 IE · you −1,0 IE", EntryLog.live(log.current, "IE", de))
    }
}

class EntryRatiosTest {
    @Test fun calculatorLinesGiveRatiosAndHoursMakeBlocks() {
        val s = EntrySession(0).apply { parts["Kohlenhydrate"] = 30.0 to 3.3; parts["Glukose"] = 180.0 to 1.4; parts["Aktives Insulin"] = 0.8 to -0.8 }
        val r = EntryLog.ratios(s, 110.0).toMap()
        assertEquals(9.0, r["cr"]!!, 0.0)          // 30 g / 3.3 U = 9.09 -> 9
        assertEquals(50.0, r["isf"]!!, 0.0)        // (180 - 110) / 1.4 = 50
        val blocks = EntryLog.profile(listOf(7 to 8.0, 8 to 8.0, 8 to 8.0, 12 to 10.0, 13 to 10.0, 19 to 9.0))
        assertEquals(listOf(EntryLog.Companion.Block(7, 8, 8.0, 3), EntryLog.Companion.Block(12, 13, 10.0, 2), EntryLog.Companion.Block(19, 19, 9.0, 1)), blocks)
    }

    @Test fun showsTheCalculatorsLinesWithTheGlucoseCorrection() {
        val log = EntryLog()
        log.feed(0, mapOf("calculatorCarbsGrams" to 30.0, "calculatorTotalUnits" to 4.4, "calcA:Kohlenhydrate" to 30.0, "calcU:Kohlenhydrate" to 3.0,
            "calcA:Glukose" to 220.0, "calcU:Glukose" to 1.9, "calcU:Aktives Insulin" to -0.5))
        assertEquals("30 g · 4,4 IE" to "CamAPS entry · 30 g carbs · Kohlenhydrate +3,0 IE · Glukose +1,9 IE · Aktives Insulin −0,5 IE · CamAPS 4,4 IE",
            EntryLog.live(log.current, "IE", java.util.Locale.GERMANY))
    }
}
