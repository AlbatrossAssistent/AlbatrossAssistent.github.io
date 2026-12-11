package io.github.albatrossassistent.gluco

import org.junit.Assert.assertEquals
import org.junit.Test

// Labels as CamAPS FX 1.4 exposes them on a Pixel 6a (Android 13, German), companion mode.
class CamapsInfoTest {
    private fun box(text: String, l: Int, t: Int, r: Int, b: Int) = FormLabel(text, l, t, r, b)

    @Test fun informationDialog() {
        val dialog = listOf(box("Information", 42, 546, 1038, 664), box("Quittieren und ablehnen", 926, 562, 1015, 651),
            box("Aktives Insulin: 0,00 IE \nInsulinabgaberate: 0,50 IE/h \nReservoir: 83 IE \nPumpenbatterie: 60 % \n\nBolus: --- \n\n" +
                "Pumpenverbindung: vor 2 Minuten \nSensordaten: vor 0 Minuten\n\nGlukosezielwert: 100 mg/dL\n\n" +
                "Insulin heute: 1,6 IE \nInsulin gestern: 0,0 IE \n\nGlukose heute: 270 mg/dL \nGlukose gestern: ---", 42, 685, 1038, 1922))
        assertEquals(mapOf("reservoirUnits" to 83.0, "pumpBatteryPercent" to 60.0, "pumpContactMinutesAgo" to 2.0,
            "sensorDataMinutesAgo" to 0.0, "glucoseTarget" to 100.0, "insulinToday" to 1.6, "insulinYesterday" to 0.0,
            "glucoseToday" to 270.0), CamapsInfo.read(dialog))
        // a delivered bolus and an hour-old contact
        assertEquals(mapOf("lastBolusUnits" to 2.4, "pumpContactMinutesAgo" to 60.0),
            CamapsInfo.read(listOf(box("Bolus: 2,4 IE\nPumpenverbindung: vor 1 Stunde", 0, 0, 100, 100))))
    }

    @Test fun sideMenu() {
        val menu = listOf(box("Companion", 0, 1036, 630, 1106), box("V-99M3WRQAF-CF", 0, 1106, 630, 1167),
            box("Aktives Insulin", 0, 1167, 630, 1237), box("0,0 U", 0, 1237, 630, 1298),
            box("Füllung seit", 0, 1298, 630, 1368), box("1d 10h 24min", 0, 1368, 630, 1429),
            box("Companion CGM", 0, 1432, 630, 1502), box("Thieß", 0, 1502, 630, 1563),
            box("Anlage seit", 0, 1563, 630, 1633), box("5d 9h 12min", 0, 1633, 630, 1694),
            box("Ende Sensorsitzung", 0, 1694, 630, 1764), box("8d 14h 48min", 0, 1764, 630, 1825),
            box("Letzte Kalibrierung", 0, 1825, 630, 1895), box("---", 0, 1895, 630, 1956))
        assertEquals(mapOf("reservoirFilledMinutes" to 2064.0, "sensorInsertedMinutes" to 7752.0,
            "sensorEndsInMinutes" to 12408.0), CamapsInfo.read(menu))
        assertEquals(45.0, CamapsInfo.minutesOf("45min")!!, 0.0)
        assertEquals(null, CamapsInfo.minutesOf("---"))
    }

    @Test fun homeScreen() {
        val home = listOf(box("CamAPS FX", 189, 170, 475, 241), box("204", 199, 579, 476, 808),
            box("Glukose fällt. Glukose im Zielbereich", 711, 675, 944, 908),
            box("Auto mode", 60, 2120, 328, 2194), box("An", 60, 2194, 1080, 2252), box("CamAPS Liberty", 340, 405, 740, 503))
        assertEquals(mapOf("autoMode" to 1.0), CamapsInfo.read(home))
        assertEquals(mapOf("loopMode" to "CamAPS Liberty", "trendText" to "Glukose fällt. Glukose im Zielbereich"), CamapsInfo.texts(home))
        // the texts are only taken from the home screen
        assertEquals(emptyMap<String, String>(), CamapsInfo.texts(home.filter { it.text != "Auto mode" }))
    }
}
