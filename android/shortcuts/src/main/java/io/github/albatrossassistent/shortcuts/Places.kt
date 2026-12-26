package io.github.albatrossassistent.shortcuts

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.location.Location
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlin.math.max

/**
 * Arriving and leaving. Circles are Android's own geofences; areas of any shape are checked with a position every minute or two. All of
 * that stays on the phone. Only the trigger "a kind of place" asks OpenStreetMap what is here (like Moonbase does), and says so.
 */
object Places {
    private fun state() = try { JSONObject(Engine.prefs().getString("places", "{}")!!) } catch (_: Exception) { JSONObject() }
    private fun save(s: JSONObject) { Engine.prefs().edit().putString("places", s.toString()).apply() }
    fun at(id: String): Boolean? = state().optJSONObject("in")?.let { if (it.has(id)) it.optBoolean(id) else null }
    fun here(): List<JSONObject> = Store.places().filter { at(it.optString("id")) == true }

    private fun pi(c: Context, a: String) = PendingIntent.getBroadcast(c, a.hashCode(), Intent(c, PlaceReceiver::class.java).setAction(a), PendingIntent.FLAG_UPDATE_CURRENT or if (android.os.Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)

    /** the places some shortcut asks for, as a trigger or in a condition */
    private fun wanted(): List<JSONObject> { val t = Store.flows().filter { it.optBoolean("on", true) }.joinToString("\n") { it.toString() }; return Store.places().filter { t.contains("\"" + it.optString("id") + "\"") }.take(95) }

    @SuppressLint("MissingPermission") @Synchronized
    fun sync(c: Context) {
        val geo = LocationServices.getGeofencingClient(c); val fused = LocationServices.getFusedLocationProviderClient(c)
        val l = wanted(); val kinds = Engine.uses("kind", "skiarea"); val ok = Allow.has(c, "location")
        // the same as before: nothing to do (setting them up again would make Android look for the position again)
        val key = l.joinToString { "${it.optString("id")}:${it.optDouble("lat")}:${it.optDouble("lon")}:${it.optInt("r")}:${it.optJSONArray("shape")}" } + kinds + ok + Allow.has(c, "bglocation")
        if (key == last) return; last = key
        runCatching { geo.removeGeofences(pi(c, "geo")) }; runCatching { fused.removeLocationUpdates(pi(c, "loc")) }
        if (!ok || (l.isEmpty() && !kinds)) return
        // a place nobody asked about yet: where the phone is now counts as "was here already"
        val s = state(); val ins = s.optJSONObject("in") ?: JSONObject(); val now = Phone.lastPlace()
        for (p in l) if (!ins.has(p.optString("id"))) ins.put(p.optString("id"), now != null && Geo.off(now.latitude, now.longitude, p) == 0.0)
        for (k in ins.keys().asSequence().toList()) if (l.none { it.optString("id") == k }) ins.remove(k)
        save(s.put("in", ins))
        val rings = l.filter { it.optJSONArray("shape") == null }
        if (rings.isNotEmpty()) runCatching { geo.addGeofences(GeofencingRequest.Builder().setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_ENTER).addGeofences(rings.map { p -> Geofence.Builder().setRequestId(p.getString("id")).setCircularRegion(p.getDouble("lat"), p.getDouble("lon"), max(80.0, p.optDouble("r", 150.0)).toFloat())
            .setExpirationDuration(Geofence.NEVER_EXPIRE).setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER or Geofence.GEOFENCE_TRANSITION_EXIT).setNotificationResponsiveness(30_000).build() }).build(), pi(c, "geo")).addOnFailureListener { android.util.Log.w("Shortcuts", "no geofences: ${it.message}"); watch(c) } }        // refused, for example with "Location accuracy" off: look ourselves
        if (kinds || rings.size < l.size) watch(c)
    }
    /** a position every minute or two; without the network's position only GPS can tell */
    @SuppressLint("MissingPermission") private fun watch(c: Context) { val net = runCatching { c.getSystemService(android.location.LocationManager::class.java).isProviderEnabled(android.location.LocationManager.NETWORK_PROVIDER) }.getOrDefault(true)
        runCatching { LocationServices.getFusedLocationProviderClient(c).requestLocationUpdates(LocationRequest.Builder(if (net) Priority.PRIORITY_BALANCED_POWER_ACCURACY else Priority.PRIORITY_HIGH_ACCURACY, 90_000).setMinUpdateIntervalMillis(45_000).build(), pi(c, "loc")) } }
    private var last = ""
    fun forget() { last = "" }

    @Synchronized private fun set(id: String, now: Boolean) {
        val p = Store.places().firstOrNull { it.optString("id") == id } ?: return
        val s = state(); val ins = s.optJSONObject("in") ?: JSONObject(); val was = ins.optBoolean(id, false); if (was == now) return
        save(s.put("in", ins.put(id, now))); Engine.event("place", mapOf("on" to if (now) "arrive" else "leave", "id" to id, "name" to p.optString("name")))
    }
    fun fence(e: GeofencingEvent) { for (f in e.triggeringGeofences ?: return) set(f.requestId, e.geofenceTransition != Geofence.GEOFENCE_TRANSITION_EXIT) }
    fun moved(l: Location) {
        val acc = if (l.hasAccuracy()) l.accuracy.toDouble() else 100.0; if (acc > 300) return
        for (p in wanted()) { val off = Geo.off(l.latitude, l.longitude, p); if (off == 0.0) set(p.getString("id"), true) else if (off > max(50.0, acc)) set(p.getString("id"), false) }
        if (Engine.uses("kind")) kinds(l, acc)
        if (Engine.uses("skiarea")) ski(l, acc)
    }

    private val KINDS = mapOf("supermarket" to "shop=supermarket", "bakery" to "shop=bakery", "convenience" to "shop=convenience shop=kiosk", "pharmacy" to "amenity=pharmacy", "doctor" to "amenity=doctors amenity=clinic amenity=dentist", "hospital" to "amenity=hospital",
        "gym" to "leisure=fitness_centre leisure=sports_centre", "restaurant" to "amenity=restaurant", "cafe" to "amenity=cafe", "fastfood" to "amenity=fast_food", "bar" to "amenity=bar amenity=pub amenity=biergarten", "fuel" to "amenity=fuel",
        "station" to "railway=station public_transport=station building=train_station", "airport" to "aeroway=aerodrome aeroway=terminal", "school" to "amenity=school", "university" to "amenity=university amenity=college", "library" to "amenity=library", "cinema" to "amenity=cinema",
        "bank" to "amenity=bank", "post" to "amenity=post_office", "hardware" to "shop=doityourself shop=hardware", "clothes" to "shop=clothes shop=shoes", "electronics" to "shop=electronics shop=mobile_phone shop=computer", "mall" to "shop=mall shop=department_store",
        "park" to "leisure=park leisure=garden", "parking" to "amenity=parking", "church" to "amenity=place_of_worship", "hotel" to "tourism=hotel tourism=hostel tourism=motel").mapValues { it.value.split(" ") }

    /** standing still somewhere new: what is here? */
    @Synchronized private fun kinds(l: Location, acc: Double) {
        val s = state(); val kin = s.optJSONObject("kin") ?: JSONObject(); val ask = s.optJSONObject("ask"); val now = System.currentTimeMillis(); val ev = ArrayList<Pair<String, String>>()
        for (k in kin.keys().asSequence().toList()) kin.getJSONObject(k).let { if (Geo.meters(l.latitude, l.longitude, it.getDouble("lat"), it.getDouble("lon")) > 150 + acc) { kin.remove(k); ev += k to "leave" } }
        val here = JSONObject().put("lat", l.latitude).put("lon", l.longitude)
        val new = ask == null || (now - ask.getLong("t") > 90_000 && (now - ask.getLong("t") > 30 * 60_000 || Geo.meters(l.latitude, l.longitude, ask.getDouble("lat"), ask.getDouble("lon")) > 50))
        if (!(l.hasSpeed() && l.speed > 2f) && acc < 80 && new) {
            s.put("ask", JSONObject(here.toString()).put("t", now))
            val got = runCatching { tags(l.latitude, l.longitude) }.getOrNull()
            if (got != null) for ((k, w) in KINDS) if (!kin.has(k) && w.any { it in got }) { kin.put(k, here); ev += k to "arrive" }
        }
        save(s.put("kin", kin)); for ((k, o) in ev) Engine.event("kind", mapOf("id" to k, "on" to o))
    }
    /** in a ski area, as Moonbase Ski's map has it: arriving and leaving by its name (left only when sure: 1.5 km away from all its lifts and pistes) */
    @Synchronized private fun ski(l: Location, acc: Double) {
        if (acc > 150) return; val c = Engine.app; val j = Ski.say(c, "where", "${l.latitude},${l.longitude},${acc.toInt()}")?.getString("json")?.let { JSONObject(it) } ?: return
        val s = state(); val was = s.optString("skiarea"); val now = j.optString("area").ifEmpty { if (was.isNotEmpty() && j.optString("area").isEmpty() && acc < 60) "" else was }
        if (now == was) return; save(s.put("skiarea", now))
        if (was.isNotEmpty()) Engine.event("skiarea", mapOf("on" to "leave", "name" to was)); if (now.isNotEmpty()) Engine.event("skiarea", mapOf("on" to "arrive", "name" to now))
    }
    private fun tags(lat: Double, lon: Double): Set<String> {
        val q = """[out:json][timeout:15];is_in($lat,$lon)->.a;(way(pivot.a)[~"^(shop|amenity|leisure|railway|aeroway|tourism|public_transport|building)$"~"."];relation(pivot.a)[~"^(shop|amenity|leisure|railway|aeroway|tourism)$"~"."];node(around:30,$lat,$lon)[~"^(shop|amenity|leisure)$"~"."];);out tags;"""
        val h = URL("https://overpass-api.de/api/interpreter").openConnection() as HttpURLConnection
        h.requestMethod = "POST"; h.doOutput = true; h.connectTimeout = 15000; h.readTimeout = 20000; h.setRequestProperty("User-Agent", "MoonbaseShortcuts")
        h.outputStream.use { it.write(("data=" + URLEncoder.encode(q, "UTF-8")).toByteArray()) }
        val a = JSONObject(h.inputStream.bufferedReader().use { it.readText() }).optJSONArray("elements") ?: JSONArray(); val out = HashSet<String>()
        for (e in Run.list(a)) e.optJSONObject("tags")?.let { t -> for (k in t.keys()) out += k + "=" + t.getString(k) }
        return out
    }
}

class PlaceReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
        val done = goAsync()
        Engine.soon { try { if (i.action == "geo") GeofencingEvent.fromIntent(i)?.takeIf { !it.hasError() }?.let(Places::fence) else LocationResult.extractResult(i)?.lastLocation?.let(Places::moved) } finally { done.finish() } }
    }
}
