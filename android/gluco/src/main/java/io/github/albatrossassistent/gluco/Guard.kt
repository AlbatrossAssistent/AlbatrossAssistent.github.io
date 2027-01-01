package io.github.albatrossassistent.gluco

import android.content.Context
import android.provider.Settings
import io.github.albatrossassistent.app.Glucose

/**
 * Battery protection on the spare phone: at 10 % it rests until 80 %, so that it doesn't switch itself off. Its screen goes off, CamAPS isn't
 * read, Moonbase Server pauses, and Android's battery saver stops what other apps do in the background (no app may close others since Android 14).
 * CamAPS itself is never closed, the main phone is still answered, and a glucose alarm rings as always. The rule is CareRules.guard.
 */
internal object Guard {
    private fun p(c: Context) = c.getSharedPreferences("caretaker", Context.MODE_PRIVATE)
    fun wanted(c: Context) = p(c).getBoolean("guardWanted", true)
    fun on(c: Context) = p(c).getBoolean("guard", false)
    fun want(c: Context, yes: Boolean) { p(c).edit().putBoolean("guardWanted", yes).apply(); if (!yes) end(c, false) }
    /** every minute while the phone is awake, every 15 from the job */
    fun tick(c: Context, level: Int, charging: Boolean) {
        val (next, skip) = CareRules.guard(on(c), p(c).getBoolean("guardSkip", false), level)
        if (skip != p(c).getBoolean("guardSkip", false)) p(c).edit().putBoolean("guardSkip", skip).apply()
        if (!wanted(c)) { end(c, false); return }
        if (next && !on(c)) { p(c).edit().putBoolean("guard", true).apply(); Caretaker.rested(c, 0) }
        if (!next) { end(c, false); return }
        CamapsScreen.resting = true
        if (!charging) saver(c, true)                                                // Android ends it by itself on the charger
        Caretaker.server(c, rest = true)
        if (!Glucose.alarming(c)) CamapsScreen.screenOff()
    }
    /** byHand: ended from one of the phones; it doesn't start again before the battery was over 15 % */
    @Synchronized fun end(c: Context, byHand: Boolean) {
        CamapsScreen.resting = false; if (!on(c)) return
        p(c).edit().putBoolean("guard", false).putBoolean("guardSkip", byHand).apply()
        saver(c, false); Caretaker.server(c, rest = false); Caretaker.rested(c, 1); CamapsScreen.openAgain()
    }
    /** only what was switched on here is switched off again; needs the permission given from a PC (as for wireless debugging) */
    private fun saver(c: Context, on: Boolean) { runCatching {
        if (!AdbWifi.allowed(c)) return; val now = Settings.Global.getInt(c.contentResolver, "low_power", 0) == 1
        if (on && !now) { Settings.Global.putInt(c.contentResolver, "low_power", 1); p(c).edit().putBoolean("guardSaver", true).apply() }
        if (!on && p(c).getBoolean("guardSaver", false)) { p(c).edit().remove("guardSaver").apply(); if (now) Settings.Global.putInt(c.contentResolver, "low_power", 0) }
    } }
}
