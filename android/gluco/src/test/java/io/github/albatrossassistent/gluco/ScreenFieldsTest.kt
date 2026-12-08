package io.github.albatrossassistent.gluco

import org.junit.Assert.assertEquals
import org.junit.Test

class ScreenFieldsTest {
    @Test fun onlyExplicitCompletedBolusesQualify() {
        for (row in listOf("Insulin abgegeben: 1,75 IE", "Insulin given 1.75 units",
            "1,75 IE Insulin abgegeben", "Bolus erfolgreich verabreicht\n1,75 Einheiten")) {
            assertEquals(mapOf("bolusDelivered" to 1.75), ScreenFields.read(listOf(row)))
        }
        for (row in listOf("Abgabe 1,75 IE", "Kein Bolus abgegeben: 1,75 IE", "Bolus abgebrochen: 1,75 IE",
            "Deliver 1.75 U", "Bolus delivered: 1.75 U/h", "Reservoir: 175 IE")) {
            assertEquals(emptyMap<String, Double>(), ScreenFields.read(listOf(row)))
        }
        assertEquals(emptyMap<String, Double>(), ScreenFields.read(listOf("Bolus given: 1 U","Bolus given: 2 U")))
    }
    @Test fun labeledNotificationFieldsKeepCurrentDeliverySeparateFromPlans() {
        assertEquals(mapOf("activeInsulin" to 0.8, "infusionRate" to 0.65, "carbsShown" to 20.0, "bolusDelivered" to 1.5),
            ScreenFields.read(listOf("Active insulin 0.8 U", "Aktuelle Basalrate: 0,65 IE/h", "Carbs entered: 20 g",
                "Bolus given: 1.5 U", "Scheduled basal rate: 2 U/h", "Suggested bolus: 4 U", "Suggested carbs: 15 g")))
        assertEquals(emptyMap<String, Double>(), ScreenFields.read(listOf("20 g", "Scheduled basal rate: 1 U/h", "Bolus cancelled: 2 U")))
    }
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
