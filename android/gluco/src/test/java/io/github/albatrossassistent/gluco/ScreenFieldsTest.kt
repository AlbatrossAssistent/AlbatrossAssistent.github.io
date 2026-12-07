package io.github.albatrossassistent.gluco

import org.junit.Assert.assertEquals
import org.junit.Test

class ScreenFieldsTest {
    @Test fun panelValuesHaveSeparateUnits() {
        assertEquals(mapOf("activeInsulin" to 0.9, "infusionRate" to 0.0),
            ScreenFields.read(listOf("Active insulin: 0.90 U  Insulin infusion rate: 0.00 U/h  Reservoir: 128 U")))
        assertEquals(mapOf("activeInsulin" to 1.25, "infusionRate" to 0.65),
            ScreenFields.read(listOf("Aktives Insulin\n1,25 IE", "Insulinabgaberate: 0,65 IE/h")))
    }

    @Test fun calculatorEntriesAreNotDeliveries() {
        assertEquals(mapOf("carbsShown" to 24.0), ScreenFields.read(listOf("Carbs g CHO 24", "Total Units 3.9 U")))
        assertEquals(mapOf("bolusDelivered" to 2.5), ScreenFields.read(listOf("Bolus delivered: 2.5 U")))
    }

    @Test fun ambiguousFieldsAndUnlabeledChartNumbersAreSkipped() {
        assertEquals(emptyMap<String, Double>(), ScreenFields.read(listOf("Active insulin: 1 U", "Active insulin: 2 U",
            "Active insulin: 8 U/h", "Reservoir: 14 U", "40 g", "Hyperglycaemia", "0.5 U/h", "Bolus suggested: 2 U")))
    }
}
