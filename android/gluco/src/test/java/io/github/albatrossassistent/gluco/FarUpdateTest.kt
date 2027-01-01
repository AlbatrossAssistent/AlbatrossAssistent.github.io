package io.github.albatrossassistent.gluco

import org.junit.Assert.assertEquals
import org.junit.Test

class FarUpdateTest {
    @Test fun whatTheSpareSays() {
        assertEquals("The spare phone loads Gluco 1.14.0: 40 %" to false, FarUpdate.words("1.13.0|downloading|40|1.14.0", "1.13.0"))
        assertEquals("The spare phone loads Gluco 1.14.0" to false, FarUpdate.words("1.13.0|downloading|-1|1.14.0", "1.13.0"))
        assertEquals("Gluco on the spare phone is now 1.14.0" to true, FarUpdate.words("1.14.0||-1|", "1.13.0"))
        assertEquals("The spare phone already has the newest Gluco: 1.13.0" to true, FarUpdate.words("1.13.0|newest|-1|", "1.13.0"))
        assertEquals("Tap Install once on the spare phone" to false, FarUpdate.words("1.13.0|installing|100|1.14.0", "1.13.0"))
        assertEquals(true, FarUpdate.words("1.13.0|error|-1|1.14.0", "1.13.0").second); assertEquals(true, FarUpdate.words("", "1.13.0").first.contains("by hand"))
    }
}
