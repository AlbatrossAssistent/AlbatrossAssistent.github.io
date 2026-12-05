package io.github.albatrossassistent.app

import android.content.Context
import org.json.JSONObject

// What the page handed over (places, rules, lists) and what the phone noticed (where it is), kept in the app's own preferences.
object Store {
    private fun prefs(c: Context) = c.getSharedPreferences("albatross", Context.MODE_PRIVATE)
    fun saveRules(c: Context, json: String) { prefs(c).edit().putString("rules", json).apply() }
    fun rules(c: Context): JSONObject = try { JSONObject(prefs(c).getString("rules", "{}") ?: "{}") } catch (_: Exception) { JSONObject() }
    fun state(c: Context): JSONObject = try { JSONObject(prefs(c).getString("state", "{}") ?: "{}") } catch (_: Exception) { JSONObject() }
    fun saveState(c: Context, s: JSONObject) { prefs(c).edit().putString("state", s.toString()).apply() }
}
