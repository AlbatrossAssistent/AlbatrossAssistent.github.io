package io.github.albatrossassistent.shortcuts

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test
import java.time.LocalDateTime

class ExtraTest {
    private val now = 1_800_000_000L
    private fun answer(rain: String) = """{"current":{"temperature_2m":3.6,"apparent_temperature":-0.4,"weather_code":61,"wind_speed_10m":12.2},"minutely_15":{"time":[${now - 600},${now + 300},${now + 1200}],"precipitation":[$rain]},"daily":{"temperature_2m_max":[6.5],"temperature_2m_min":[-1.2],"precipitation_probability_max":[80]}}"""

    @Test fun weatherBecomesValues() {
        val w = Weather.read(answer("0,0,0.4"), now); assertEquals("Rain", w["weather"]); assertEquals("4", w["temp"]); assertEquals("0", w["feels_like"]); assertEquals("-1", w["temp_min"]); assertEquals("80", w["rain_chance"]); assertEquals("20", w["rain_in"])
        assertEquals("0", Weather.read(answer("0.3,0,0"), now)["rain_in"])                  // it rains in the quarter that is running
        assertEquals("", Weather.read(answer("0,0,0"), now)["rain_in"]); assertThrows(Problem::class.java) { Weather.read("{}", now) }
        assertEquals("", Weather.read("""{"current":{}}""", now)["temp"])                   // nothing known is empty, not 0
    }
    @Test fun moments() {
        val n = LocalDateTime.of(2026, 12, 25, 14, 0); assertEquals(LocalDateTime.of(2026, 12, 25, 18, 30), Weather.moment("18:30", n)); assertEquals(LocalDateTime.of(2026, 12, 26, 9, 5), Weather.moment(" 9:05", n))
        assertEquals(LocalDateTime.of(2026, 12, 31, 18, 30), Weather.moment("2026-12-31 18:30", n)); for (bad in listOf("", "soon", "25:00", "2026-02-31 10:00")) assertThrows(Problem::class.java) { Weather.moment(bad, n) }
    }
    @Test fun aSharedShortcutComesBackAsItWas() {
        val s = """{"flows":[{"name":"Tee 🍵","steps":[]}]}""".repeat(20); val p = Small.pack(s); assertEquals(s, Small.open(p)); assert(p.length < s.length / 2)
        for (bad in listOf("", "https://example.com", Small.HEAD, Small.HEAD + "!!!", p.dropLast(6))) assertNull(Small.open(bad)); assertNull(Small.open(Small.pack("x".repeat(3_000_000))))
    }
}
