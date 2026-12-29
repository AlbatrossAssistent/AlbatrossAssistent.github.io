package io.github.albatrossassistent.ski

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SugarTest {
    private val now = 1_766_920_000_000L; private val min = 60_000L
    private fun state(v: Int, ago: Int, unit: String = "mgdl", vararg before: Pair<Int, Int>) = JSONObject().put("last", v).put("lastAt", now - ago * min).put("lock", JSONObject().put("unit", unit))
        .put("readings", JSONArray((before.toList() + (ago to v)).map { JSONArray().put(now - it.first * min).put(it.second) }))
    @Test fun aFreshValue() { val s = Sugar.of(state(132, 2, "mgdl", 7 to 140), now)!!; assertEquals("132", s.getString("text")); assertEquals("mg/dL", s.getString("unit")); assertEquals("↘", s.getString("arrow")); assertEquals(2, s.getInt("age")); assertFalse(s.getBoolean("old")); assertEquals("in", s.getString("range")) }
    @Test fun oneJumpyReadingDoesNotSwingTheArrow() { assertEquals("→", Sugar.of(state(128, 0, "mgdl", 15 to 120, 10 to 121, 5 to 120), now)!!.getString("arrow")); assertEquals("↑", Sugar.of(state(165, 0, "mgdl", 15 to 120, 10 to 135, 5 to 150), now)!!.getString("arrow")) }
    @Test fun theOtherUnit() { val s = Sugar.of(state(99, 0, "mmol"), now)!!; assertEquals("5.5", s.getString("text")); assertEquals("mmol/L", s.getString("unit")) }
    @Test fun anOldValueSaysSo() { val s = Sugar.of(state(65, 20, "mgdl", 25 to 80), now)!!; assertTrue(s.getBoolean("old")); assertEquals("no arrow for an old value", "", s.getString("arrow")); assertEquals("low", s.getString("range")) }
    @Test fun afterAnHourItIsNotShown() { assertEquals("", Sugar.of(state(120, 60), now)!!.getString("text")); assertEquals("1 h ago", Sugar.ago(65)) }
    @Test fun without() { assertNull(Sugar.of(JSONObject().put("last", JSONObject.NULL).put("lastAt", 0), now)) }
}
