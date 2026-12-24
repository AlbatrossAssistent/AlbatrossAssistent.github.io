package io.github.albatrossassistent.gluco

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
}
