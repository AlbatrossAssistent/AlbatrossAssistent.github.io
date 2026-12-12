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
        assertEquals("4,9 IE" to "CamAPS entry · 30 g carbs · CamAPS 4,9 IE", EntryLog.live(log.current, "IE", de))
        log.feed(1000, mapOf("bolusReviewUnits" to 5.5))
        assertEquals("5,5 IE" to "CamAPS entry · 30 g carbs · CamAPS 4,9 IE · set 5,5 IE · you +0,6 IE", EntryLog.live(log.current, "IE", de))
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
        assertEquals("2,0 IE" to "CamAPS entry · 20 g carbs · CamAPS 3,0 IE · set 2,0 IE · you −1,0 IE", EntryLog.live(log.current, "IE", de))
    }
}
