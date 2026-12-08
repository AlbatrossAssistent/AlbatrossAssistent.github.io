package io.github.albatrossassistent.gluco

import io.github.albatrossassistent.app.AlarmHours
import java.time.Instant
import java.time.ZoneId
import org.junit.Assert.*
import org.junit.Test

class AlarmHoursTest {
    private val zone = ZoneId.of("Europe/Berlin")
    private fun instant(s: String) = Instant.parse(s).toEpochMilli()

    @Test fun overnightAndDaytimeUseIndependentHalfOpenWindows() {
        val night = AlarmHours(23 * 60, 8 * 60)
        val day = AlarmHours(4 * 60, 16 * 60)
        for (m in 0 until 1440) {
            assertEquals(m < 480 || m >= 1380, night.includes(m))
            assertEquals(m in 240 until 960, day.includes(m))
        }
        assertEquals(instant("2026-12-08T07:00:00Z"),
            night.nextChange(instant("2026-12-07T22:00:00Z"), zone))
        assertEquals(instant("2026-12-08T03:00:00Z"),
            day.nextChange(instant("2026-12-07T15:00:00Z"), zone))
    }

    @Test fun localClockSkippingAndRepeatingAnHourReevaluatesTheWindow() {
        val w = AlarmHours(150, 210)
        assertEquals(instant("2026-03-29T01:00:00Z"), w.nextChange(instant("2026-03-29T00:55:00Z"), zone))
        assertEquals(instant("2026-10-25T01:00:00Z"), w.nextChange(instant("2026-10-25T00:45:00Z"), zone))
        assertEquals(instant("2026-10-25T01:30:00Z"), w.nextChange(instant("2026-10-25T01:00:00Z"), zone))
    }
}
