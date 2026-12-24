package io.github.albatrossassistent.gluco

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class GraphPageTest {
    private fun page(vararg on: String) = CamapsScreen.graphPage { names -> on.any { it in names } }
    // 2026-12-23 23:45: the graph page stayed open upright, with nothing on it but the rotate button, and no graph was read again
    @Test fun graphLeftOpenUprightIsRecognized() {
        assertTrue(page("Bildschirm drehen"))
        assertTrue(page("Rotate screen"))
    }
    // the main screen has the rotate button too: pressing it there would open the graph
    @Test fun mainScreenIsNeverTakenForTheGraph() {
        assertFalse(page("Bildschirm drehen", "Auto mode", "offene Optionen", "Hilfe"))
        assertFalse(page("Bildschirm drehen", "offene Optionen", "Hilfe"))      // Auto mode off
        assertFalse(page("Bildschirm drehen", "offene Optionen"))
        assertFalse(page("Bildschirm drehen", "Help"))
        assertFalse(page("Quittieren und ablehnen"))
        assertFalse(page())
    }

    private fun main(vararg on: String) = CamapsScreen.mainPage { names -> on.any { it in names } }
    @Test fun mainScreenIsKnownWithoutAutoMode() {
        assertTrue(main("Auto mode"))
        assertTrue(main("Bildschirm drehen", "offene Optionen"))
        assertFalse(main("Bildschirm drehen"))
        assertFalse(main("Nach oben", "Alarme", "Soundtest"))
    }
    // 2026-12-24 15:52: the alarm settings were left open and nothing was read for hours
    @Test fun anotherPageIsLeftOnceNobodyUsesIt() {
        val min = 60_000L
        assertEquals(null, CamapsScreen.awayStep(1 * min, false, 0, 99 * min))
        assertEquals("back", CamapsScreen.awayStep(2 * min, false, 0, 99 * min))
        assertEquals(null, CamapsScreen.awayStep(5 * min, true, 0, 99 * min))
        assertEquals("back", CamapsScreen.awayStep(10 * min, true, 0, 99 * min))
        assertEquals(null, CamapsScreen.awayStep(3 * min, false, 1, 2_000L))
        assertEquals("reopen", CamapsScreen.awayStep(3 * min, false, 4, 6_000L))
    }
}
