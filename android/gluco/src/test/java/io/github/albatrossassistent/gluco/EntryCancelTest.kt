package io.github.albatrossassistent.gluco

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Cancelled, left, stopped and really delivered entries: only what CamAPS proves counts. */
class EntryCancelTest {
    private fun carbs(g: Double) = mapOf("calculatorCarbsGrams" to g)
    private fun review(u: Double) = mapOf("bolusReviewUnits" to u)
    private fun giving(u: Double, startsIn: Int? = null) = mapOf("deliveryUnits" to u) + (startsIn?.let { mapOf("entry:in" to it.toDouble()) } ?: emptyMap())
    private fun EntryLog.shown() = done.filter { it.shown }
    private fun EntryLog.meal(at: Long, g: Double, u: Double) { feed(at, carbs(g) + ("calculatorTotalUnits" to u)); feed(at + 1_000, review(u)) }
    private fun EntryLog.delivered(at: Long, g: Double, u: Double) { meal(at, g, u); pressed(at + 1_500, "Abgabe"); feed(at + 2_000, giving(0.0, 5)); feed(at + 8_000, giving(u / 2)); feed(at + 12_000, giving(u)); tick(at + 20_000) }

    @Test fun leftInTheCalculatorOrTheReviewIsNotShown() {
        for (steps in 1..2) {
            val log = EntryLog()
            log.feed(1_000, carbs(30.0) + ("calculatorTotalUnits" to 3.0))
            if (steps == 2) log.feed(2_000, review(3.0))
            log.feed(4_000, emptyMap(), home = true)              // back on the main screen
            assertNull(log.current); assertTrue(log.shown().isEmpty())
            log.tick(4_000 + EntryLog.QUIET + 1); assertTrue(log.done.isEmpty())
        }
    }

    @Test fun appSwitchedOrTimedOutWhileTypingIsNotShown() {
        val log = EntryLog(); log.meal(0, 30.0, 3.0)
        assertTrue(log.tick(10_000)); assertTrue(log.shown().isEmpty())
    }

    @Test fun cancelledInTheCountdownIsGone() {
        val log = EntryLog(); log.meal(0, 30.0, 3.0); log.pressed(1_500, "Abgabe")
        log.feed(2_000, giving(0.0, 5)); log.pressed(4_000, "Abbrechen"); log.feed(5_500, emptyMap(), home = true)
        assertTrue(log.done.isEmpty()); assertNull(log.current)
    }

    @Test fun cancelledInTheCountdownWithoutAReportedPress() {
        val log = EntryLog(); log.confirmUnits(-60_000, 1.5); log.meal(0, 30.0, 3.0)
        log.feed(2_000, giving(0.0, 5)); log.feed(3_000, giving(0.0, 4)); log.feed(4_500, emptyMap(), home = true)
        assertTrue(log.shown().isEmpty())
        assertTrue(log.confirmMarker(9_000, 3.0, 30.0)); assertEquals(1, log.shown().size)      // CamAPS gave it all the same
    }

    @Test fun cancelledInTheCountdownBackToTheReviewThenLeft() {
        val log = EntryLog(); log.meal(0, 30.0, 3.0)
        log.feed(2_000, giving(0.0, 5)); log.feed(4_000, review(3.0))   // no press was reported, but CamAPS went back too early
        log.feed(6_000, emptyMap(), home = true)
        assertTrue(log.shown().isEmpty())
    }

    @Test fun cancelledThenDoneAfterAllStaysOneEntry() {
        val log = EntryLog(); log.meal(0, 30.0, 3.0)
        log.feed(2_000, giving(0.0, 5)); log.pressed(3_000, "Abbrechen"); log.feed(5_000, review(3.0)); log.feed(7_000, review(2.0))
        log.pressed(7_500, "Abgabe"); log.feed(8_000, giving(0.0, 5)); log.feed(14_000, giving(1.0)); log.feed(16_000, giving(2.0)); log.tick(30_000)
        val s = log.shown().single(); assertEquals(2.0, s.units); assertFalse(s.cancelled); assertFalse(s.short)
    }

    @Test fun afterTheCountdownNothingIsGuessed() {
        val log = EntryLog(); log.meal(0, 30.0, 3.0); log.feed(2_000, giving(0.0, 5)); log.tick(20_000)   // the app was left, nobody saw the rest
        val s = log.shown().single(); assertFalse(s.confirmed); assertFalse(s.short)
    }

    @Test fun deliveredNormallyIsGivenOnlyWithProof() {
        val log = EntryLog(); log.confirmUnits(-60_000, 1.5)
        log.delivered(0, 30.0, 3.0)
        assertFalse(log.shown().single().confirmed)
        assertFalse(log.confirmUnits(30_000, 1.5))              // still the bolus before
        assertTrue(log.confirmUnits(60_000, 3.0))
        val s = log.shown().single(); assertTrue(s.confirmed && s.carbsConfirmed); assertNull(s.planned)
    }

    @Test fun theSameAmountAsTheBolusBeforeProvesNothing() {
        val log = EntryLog(); log.confirmUnits(-60_000, 3.0)
        log.meal(0, 30.0, 3.0); log.feed(2_000, giving(0.0, 5)); log.tick(20_000)
        assertFalse(log.confirmUnits(30_000, 3.0)); assertFalse(log.done.single().confirmed)
        assertTrue(log.confirmMarker(10_000, 3.0, 30.0))         // the graph has its own time: that does
    }

    @Test fun stoppedHalfwayCountsOnlyWhatCamapsReports() {
        val log = EntryLog(); log.confirmUnits(-60_000, 1.5)
        log.meal(0, 30.0, 3.0); log.feed(2_000, giving(0.0, 5)); log.feed(8_000, giving(1.1)); log.pressed(8_500, "Abbrechen"); log.feed(10_000, emptyMap(), home = true)
        var s = log.shown().single(); assertTrue(s.short); assertFalse(s.confirmed)
        assertTrue(log.confirmUnits(40_000, 1.2))
        s = log.shown().single(); assertEquals(1.2, s.units); assertEquals(3.0, s.planned); assertTrue(s.confirmed); assertFalse(s.carbsConfirmed)
        assertTrue(log.confirmMarker(9_000, 1.2, 30.0)); assertTrue(s.carbsConfirmed)
    }

    @Test fun readWhileStillRunningGoesOn() {
        val log = EntryLog(); log.confirmUnits(-60_000, 0.5)
        log.meal(0, 30.0, 3.0); log.feed(2_000, giving(0.4)); log.confirmUnits(5_000, 0.8); assertEquals(0.8, log.done.single().units)
        assertTrue(log.confirmUnits(35_000, 3.0))
        val s = log.done.single(); assertEquals(3.0, s.units); assertNull(s.planned); assertTrue(s.carbsConfirmed)
    }

    @Test fun twoMealsInARow() {
        val log = EntryLog(); log.confirmUnits(-60_000, 1.5)
        log.meal(0, 30.0, 3.0); log.feed(2_000, giving(0.0, 5)); log.feed(8_000, giving(3.0))
        log.meal(10_000, 20.0, 2.0); log.feed(12_000, giving(0.0, 5)); log.feed(18_000, giving(2.0)); log.tick(30_000)
        assertEquals(listOf(3.0, 2.0), log.shown().map { it.units })
        assertTrue(log.confirmMarkers(listOf(Triple(5_000L, 3.0, 30.0), Triple(15_000L, 2.0, 20.0))))
        assertTrue(log.done.all { it.confirmed })
    }

    @Test fun cancelledThenTheSameMealGivenConfirmsOnlyTheSecond() {
        val log = EntryLog(); log.confirmUnits(-60_000, 1.5)
        log.meal(0, 30.0, 3.0); log.feed(3_000, emptyMap(), home = true)
        log.delivered(60_000, 30.0, 3.0)
        val m = listOf(Triple(70_000L, 3.0 as Double?, 30.0 as Double?))
        assertTrue(log.confirmMarkers(m)); assertFalse(log.confirmMarkers(m)); assertFalse(log.confirmMarkers(m))
        assertEquals(1, log.shown().size); assertTrue(log.shown().single().start >= 60_000)
        assertEquals(1, log.done.count { it.confirmed })
    }

    @Test fun deliveryScreenMissedIsStillFound() {
        val log = EntryLog(); log.confirmUnits(-60_000, 1.5)
        log.meal(0, 30.0, 3.0); log.tick(20_000); assertTrue(log.shown().isEmpty())
        assertTrue(log.confirmUnits(60_000, 3.0)); assertTrue(log.shown().single().confirmed)
    }

    @Test fun carbsWithoutInsulin() {
        val check = mapOf("hypoTreatmentFormGrams" to 15.0, "entry:review" to 1.0)
        fun after(press: String?) = EntryLog().apply { feed(0, check); press?.let { pressed(500, it) }; feed(3_000, emptyMap(), home = true) }
        assertTrue(after("Abbrechen").done.isEmpty())
        assertFalse(after("Bestätigen").shown().single().confirmed)
        assertEquals(1, after(null).shown().size)                  // nobody knows: "not confirmed"
        val typed = EntryLog().apply { feed(0, mapOf("mealFormGrams" to 40.0)); feed(3_000, emptyMap(), home = true) }
        assertTrue(typed.shown().isEmpty())
        assertTrue(typed.confirmMarker(60_000, null, 40.0)); assertEquals(1, typed.shown().size)
        // a marker without insulin never proves a cancelled bolus with the same carbs
        val bolus = EntryLog().apply { meal(0, 15.0, 1.5); tick(20_000) }
        assertFalse(bolus.confirmMarker(10_000, null, 15.0))
    }

    @Test fun stageIsReadFromTheScreen() {
        fun l(t: String, y: Int) = FormLabel(t, 0, y, 200, y + 12)
        assertEquals(mapOf("entry:in" to 5.0), CamapsForms.stage(listOf(l("Die Abgabe startet in 5 Sekunden", 0), l("Abbrechen", 40))))
        assertEquals(mapOf("entry:review" to 1.0), CamapsForms.stage(listOf(l("Mahlzeit", 0), l("Bestätigen", 40), l("Abbrechen", 80))))
        assertTrue(CamapsForms.stage(listOf(l("Auto mode", 0))).isEmpty())
        assertTrue(CamapsInfo.noBolus(listOf(l("Reservoir: 83 IE \n\nBolus: --- \n", 0)))); assertFalse(CamapsInfo.noBolus(listOf(l("Bolus: 2,4 IE", 0))))
    }
}
