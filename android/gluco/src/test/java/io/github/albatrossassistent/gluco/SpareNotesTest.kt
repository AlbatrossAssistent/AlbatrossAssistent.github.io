package io.github.albatrossassistent.gluco

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SpareNotesTest {
    /** sizes read from CamAPS's "Warnmeldung" on the spare Pixel 6a */
    @Test fun aWarningInItsOwnSmallWindowIsACard() = assertTrue(SpareNotes.isSmall(666, 750, 2400))
    @Test fun aCardOnTheMainScreenIsACard() = assertTrue(SpareNotes.isSmall(500, 2400, 2400))
    @Test fun theInformationPanelIsNoMessage() = assertTrue(SpareNotes.isInfoPanel(listOf("Information", "Aktives Insulin: 0,00 IE")))
    @Test fun aWarningIsAMessage() = assertFalse(SpareNotes.isInfoPanel(listOf("Warnmeldung", "Die Verbindung zu Ihrem Sensor wurde unterbrochen.")))
    @Test fun aWholePageIsNot() = assertFalse(SpareNotes.isSmall(2200, 2400, 2400))
}
