package io.github.albatrossassistent.gluco

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class CarbFlowTest {
    @Test fun theWholeWayInTheChip() {
        val f = CarbFlow(); assertNull(f.chip(false))
        f.start(); assertEquals("Photo", f.chip(false)!!.first)
        val n = f.look(); assertEquals("Wait…", f.chip(false)!!.first); assertTrue(f.say(n, "Asking your PC…"))
        assertTrue(f.result(n, 45)); assertEquals("≈45 g", f.chip(false)!!.first)
        f.cancel(); assertNull(f.chip(false)); assertFalse(f.on)
    }
    @Test fun everyChipFits() { for (de in listOf(true, false)) { val f = CarbFlow(de); f.start(); assertTrue(f.chip(false)!!.first.length <= 6)
        val n = f.look(); assertTrue(f.chip(false)!!.first.length <= 6); f.failed(n, "x"); assertTrue(f.chip(false)!!.first.length <= 6); f.result(f.look(), 120); assertEquals("≈120 g", f.chip(false)!!.first) } }
    @Test fun anAlarmTakesTheChipAndTheWindowAtOnceAndThePhotoWaits() {
        val f = CarbFlow(); f.start(); val n = f.look()
        assertTrue(f.visible(0, true, false)); assertFalse(f.visible(500, true, true)); assertNull(f.chip(true))
        assertTrue(f.result(n, 30))                                   // the answer comes in during the alarm
        assertFalse(f.visible(60_000, false, true)); assertNull(f.chip(true)); assertTrue(f.on)
        assertTrue(f.visible(61_000, true, false)); assertEquals("≈30 g", f.chip(false)!!.first)
    }
    @Test fun cancelledOrLeftIgnoresALateAnswer() {
        val f = CarbFlow(); f.start(); val n = f.look(); f.cancel(); assertFalse(f.result(n, 50)); assertFalse(f.failed(n, "")); assertFalse(f.on)
        f.start(); val m = f.look()
        assertFalse(f.visible(1_000, false, false)); assertTrue(f.on); assertTrue(f.visible(5_000, true, false))      // a short flicker
        f.visible(6_000, false, false); f.visible(6_000 + CarbFlow.AWAY, false, false); assertFalse(f.on); assertFalse(f.result(m, 50))
    }
    @Test fun noAnswerSaysSo() { val f = CarbFlow(true); f.start(); assertTrue(f.failed(f.look(), "PC: took too long")); assertEquals(CarbFlow.Phase.FAILED, f.phase); assertEquals("PC: took too long", f.message); assertTrue(f.chip(false)!!.second.contains("keine Schätzung")) }
}
