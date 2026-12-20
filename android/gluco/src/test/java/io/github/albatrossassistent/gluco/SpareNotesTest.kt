package io.github.albatrossassistent.gluco

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SpareNotesTest {
    /** sizes read from CamAPS's "Warnmeldung" on the spare Pixel 6a */
    @Test fun aWarningInItsOwnSmallWindowIsACard() = assertTrue(SpareNotes.isSmall(666, 750, 2400))
    @Test fun aCardOnTheMainScreenIsACard() = assertTrue(SpareNotes.isSmall(500, 2400, 2400))
    @Test fun aWholePageIsNot() = assertFalse(SpareNotes.isSmall(2200, 2400, 2400))
}
