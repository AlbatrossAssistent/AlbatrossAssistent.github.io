package io.github.albatrossassistent.app

import java.time.Instant
import java.time.ZoneId

internal data class AlarmHours(val start: Int, val end: Int) {
    init { require(start in 0..1439 && end in 0..1439 && start != end) }

    fun includes(minute: Int): Boolean = if (start < end) minute in start until end else minute >= start || minute < end

    fun allows(time: Long, zone: ZoneId = ZoneId.systemDefault()): Boolean {
        val local = Instant.ofEpochMilli(time).atZone(zone)
        return includes(local.hour * 60 + local.minute)
    }

    fun nextChange(time: Long, zone: ZoneId = ZoneId.systemDefault()): Long {
        val now = Instant.ofEpochMilli(time)
        val today = now.atZone(zone).toLocalDate()
        val candidates = mutableListOf<Instant>()
        // A clock change can skip a boundary or run through it twice.
        zone.rules.nextTransition(now)?.instant?.let { candidates.add(it) }
        for (day in 0L..2L) for (minute in listOf(start, end)) {
            val local = today.plusDays(day).atTime(minute / 60, minute % 60)
            for (offset in zone.rules.getValidOffsets(local)) candidates.add(local.toInstant(offset))
        }
        return candidates.asSequence().filter { it > now }.map { it.toEpochMilli() }
            .filter { allows(it - 1, zone) != allows(it, zone) }.minOrNull()!!
    }
}
