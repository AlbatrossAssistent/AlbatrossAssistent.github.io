package io.github.albatrossassistent.gluco

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences

// What Albatross last sent: the value, when it was measured, the trend arrow, the limits for the colours, and the look the
// person picked in Albatross (size, height, colours, on/off). Only Albatross can send it (signature permission in the manifest).
object Link {
    fun prefs(c: Context): SharedPreferences = c.getSharedPreferences("link", Context.MODE_PRIVATE)
    fun has(c: Context) = prefs(c).contains("v")
    fun lastLink(c: Context) = prefs(c).getLong("linkAt", 0)
}

class LinkReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val e = Link.prefs(c).edit().putLong("linkAt", System.currentTimeMillis())
        if (i.hasExtra("v")) e.putInt("v", i.getIntExtra("v", 0)).putLong("at", i.getLongExtra("at", 0)).putString("arrow", i.getStringExtra("arrow") ?: "")
        if (i.hasExtra("show")) e.putBoolean("show", i.getBooleanExtra("show", true))
        if (i.hasExtra("size")) e.putString("size", i.getStringExtra("size") ?: "medium")
        if (i.hasExtra("y")) e.putInt("y", i.getIntExtra("y", 62))
        if (i.hasExtra("colour")) e.putBoolean("colour", i.getBooleanExtra("colour", true))
        if (i.hasExtra("low")) e.putInt("low", i.getIntExtra("low", 70)).putInt("high", i.getIntExtra("high", 250)).putInt("stale", i.getIntExtra("stale", 20))
        if (i.hasExtra("off")) e.remove("v")          // the alarm was switched off in Albatross: nothing to show
        e.apply()
        if (i.getBooleanExtra("preview", false)) GlucoAod.preview() else GlucoAod.update()
    }
}
