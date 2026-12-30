package io.github.albatrossassistent.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.location.GeofencingEvent
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

// Noticing places in the background, with Albatross closed:
//   - places (circles) and areas (any shape): Android's geofences wake the app near them (an area's geofence is the circle around
//     it); then the exact check (inside the circle, or inside the area's outline) decides. Location updates every minute or two
//     (fewer in the background: Android decides) check again, so leaving an area or walking around inside it is noticed too.
//   - kinds of places (any supermarket ...): when the phone stands still somewhere new, OpenStreetMap is asked what is there
//     (the building the phone is in, or a shop within 30 m). Only the position goes to OpenStreetMap's Overpass service.
// Arriving or leaving runs the rule's phone steps here (Actions) and opens the PC's link for it, so the PC runs its own steps.
// A small margin (50 m or the location's accuracy) keeps the edge of a place from switching back and forth.
object Engine {
    private const val REQ_GEO = 11
    private const val REQ_LOC = 12
    private val KIND_TAGS = mapOf(
        "supermarket" to listOf("shop=supermarket"), "bakery" to listOf("shop=bakery"), "convenience" to listOf("shop=convenience", "shop=kiosk"),
        "pharmacy" to listOf("amenity=pharmacy"), "doctor" to listOf("amenity=doctors", "amenity=clinic", "amenity=dentist"), "hospital" to listOf("amenity=hospital"),
        "gym" to listOf("leisure=fitness_centre", "leisure=sports_centre"), "restaurant" to listOf("amenity=restaurant"), "cafe" to listOf("amenity=cafe"),
        "fastfood" to listOf("amenity=fast_food"), "bar" to listOf("amenity=bar", "amenity=pub", "amenity=biergarten"), "fuel" to listOf("amenity=fuel"),
        "station" to listOf("railway=station", "public_transport=station", "building=train_station"), "airport" to listOf("aeroway=aerodrome", "aeroway=terminal"),
        "school" to listOf("amenity=school"), "university" to listOf("amenity=university", "amenity=college"), "library" to listOf("amenity=library"),
        "cinema" to listOf("amenity=cinema"), "bank" to listOf("amenity=bank"), "post" to listOf("amenity=post_office"),
        "hardware" to listOf("shop=doityourself", "shop=hardware"), "clothes" to listOf("shop=clothes", "shop=shoes"),
        "electronics" to listOf("shop=electronics", "shop=mobile_phone", "shop=computer"), "mall" to listOf("shop=mall", "shop=department_store"),
        "park" to listOf("leisure=park", "leisure=garden"), "parking" to listOf("amenity=parking"), "church" to listOf("amenity=place_of_worship"),
        "hotel" to listOf("tourism=hotel", "tourism=hostel", "tourism=motel"),
    )

    private fun hasLoc(c: Context) = c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
        c.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    private fun pi(c: Context, req: Int, action: String) = PendingIntent.getBroadcast(c, req, Intent(c, PlaceReceiver::class.java).setAction(action),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)

    // (again) set up the geofences and the location updates for what the rules need
    @SuppressLint("MissingPermission")
    fun start(c: Context) {
        val ctx = c.applicationContext
        if (!hasLoc(ctx)) return
        val r = Store.rules(ctx)
        val places = r.optJSONArray("places") ?: JSONArray()
        val kinds = r.optJSONArray("kinds") ?: JSONArray()
        val geo = LocationServices.getGeofencingClient(ctx)
        val fused = LocationServices.getFusedLocationProviderClient(ctx)
        try { geo.removeGeofences(pi(ctx, REQ_GEO, "geo")) } catch (_: Exception) {}
        val fences = (0 until min(places.length(), 90)).map { i ->
            val p = places.getJSONObject(i)
            Geofence.Builder().setRequestId(p.getString("id"))
                .setCircularRegion(p.getDouble("lat"), p.getDouble("lon"), max(100.0, p.optDouble("r", 150.0) + 30).toFloat())
                .setExpirationDuration(Geofence.NEVER_EXPIRE)
                .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER or Geofence.GEOFENCE_TRANSITION_EXIT)
                .setNotificationResponsiveness(60_000).build()
        }
        try {
            if (fences.isNotEmpty()) geo.addGeofences(GeofencingRequest.Builder().setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_ENTER).addGeofences(fences).build(), pi(ctx, REQ_GEO, "geo"))
        } catch (_: Exception) {}
        // location updates: for areas (the geofence is only the circle around them) and for kinds of places
        val areas = (0 until places.length()).any { places.getJSONObject(it).optJSONArray("shape") != null }
        try {
            if (areas || kinds.length() > 0 || places.length() > 0) {
                val req = LocationRequest.Builder(Priority.PRIORITY_BALANCED_POWER_ACCURACY, 90_000).setMinUpdateIntervalMillis(45_000).setMinUpdateDistanceMeters(20f).build()
                fused.requestLocationUpdates(req, pi(ctx, REQ_LOC, "loc"))
            } else fused.removeLocationUpdates(pi(ctx, REQ_LOC, "loc"))
        } catch (_: Exception) {}
    }

    // a location (from the updates or a geofence): check everything; runs on a background thread
    fun check(c: Context, loc: Location) {
        val r = Store.rules(c)
        val st = Store.state(c)
        val inside = st.optJSONObject("in") ?: JSONObject()
        val acc = if (loc.hasAccuracy()) loc.accuracy.toDouble() else 100.0
        if (acc > 300) return
        val places = r.optJSONArray("places") ?: JSONArray()
        val events = mutableListOf<Triple<String, String, String>>()     // (t, id or kind, arrive|leave)
        val names = mutableListOf<String>()
        for (i in 0 until places.length()) {
            val p = places.getJSONObject(i)
            val id = p.getString("id")
            val shape = p.optJSONArray("shape")
            val off = if (shape != null) outside(loc.latitude, loc.longitude, shape) else max(0.0, meters(loc.latitude, loc.longitude, p.getDouble("lat"), p.getDouble("lon")) - p.optDouble("r", 150.0))
            val was: Boolean? = if (inside.has(id)) inside.getBoolean(id) else null
            val now: Boolean? = if (off == 0.0) true else if (off > max(50.0, acc)) false else was
            if (now == null) continue
            if (now) names.add(p.optString("name"))
            if (was != null && was != now) events.add(Triple("place", id, if (now) "arrive" else "leave"))
            inside.put(id, now)
        }
        st.put("in", inside)
        // kinds of places
        val kinds = r.optJSONArray("kinds") ?: JSONArray()
        if (kinds.length() > 0) checkKinds(c, loc, acc, st, kinds, events, names)
        st.put("at", System.currentTimeMillis()).put("where", names.joinToString(", "))
        Store.saveState(c, st)
        for ((t, id, ev) in events) fire(c, r, t, id, ev)
    }

    private fun checkKinds(c: Context, loc: Location, acc: Double, st: JSONObject, kinds: JSONArray, events: MutableList<Triple<String, String, String>>, names: MutableList<String>) {
        val kin = st.optJSONObject("kin") ?: JSONObject()                  // kind -> { lat, lon } where the phone went in
        val last = st.optJSONObject("ask")                                  // the last time OpenStreetMap was asked: { lat, lon, t }
        val moving = loc.hasSpeed() && loc.speed > 2.0f
        val far = last == null || meters(loc.latitude, loc.longitude, last.getDouble("lat"), last.getDouble("lon")) > 50
        val old = last == null || System.currentTimeMillis() - last.getLong("t") > 10 * 60_000
        // leaving: far from where it went in
        for (k in kin.keys().asSequence().toList()) {
            val e = kin.getJSONObject(k)
            if (meters(loc.latitude, loc.longitude, e.getDouble("lat"), e.getDouble("lon")) > 150 + acc) { kin.remove(k); events.add(Triple("kind", k, "leave")) }
        }
        if (!moving && acc < 80 && (far || old) && (last == null || System.currentTimeMillis() - last.getLong("t") > 90_000)) {
            st.put("ask", JSONObject().put("lat", loc.latitude).put("lon", loc.longitude).put("t", System.currentTimeMillis()))
            val here = try { kindsAt(loc.latitude, loc.longitude) } catch (_: Exception) { null }
            if (here != null) for (i in 0 until kinds.length()) {
                val k = kinds.getString(i)
                if (here.contains(k) && !kin.has(k)) { kin.put(k, JSONObject().put("lat", loc.latitude).put("lon", loc.longitude)); events.add(Triple("kind", k, "arrive")) }
            }
        }
        for (k in kin.keys()) names.add(k)
        st.put("kin", kin)
    }

    // what kinds of places are right here, from OpenStreetMap: the building or area the point is in, and shops within 30 m
    private fun kindsAt(lat: Double, lon: Double): Set<String> {
        val q = """[out:json][timeout:15];is_in($lat,$lon)->.a;(way(pivot.a)[~"^(shop|amenity|leisure|railway|aeroway|tourism|public_transport|building)$"~"."];relation(pivot.a)[~"^(shop|amenity|leisure|railway|aeroway|tourism)$"~"."];node(around:30,$lat,$lon)[~"^(shop|amenity|leisure)$"~"."];);out tags;"""
        val conn = URL("https://overpass-api.de/api/interpreter").openConnection() as HttpURLConnection
        conn.requestMethod = "POST"; conn.doOutput = true; conn.connectTimeout = 15000; conn.readTimeout = 20000
        conn.setRequestProperty("User-Agent", "Albatross-Android")
        conn.outputStream.use { it.write(("data=" + URLEncoder.encode(q, "UTF-8")).toByteArray()) }
        val body = conn.inputStream.bufferedReader().use { it.readText() }
        val els = JSONObject(body).optJSONArray("elements") ?: return emptySet()
        val tags = mutableSetOf<String>()
        for (i in 0 until els.length()) { val t = els.getJSONObject(i).optJSONObject("tags") ?: continue; for (k in t.keys()) tags.add(k + "=" + t.getString(k)) }
        return KIND_TAGS.filter { (_, want) -> want.any { tags.contains(it) } }.keys
    }

    // arriving or leaving: the matching rules' phone steps, and the PC's link (once per event)
    private fun fire(c: Context, r: JSONObject, t: String, id: String, ev: String) {
        val rules = r.optJSONArray("rules") ?: JSONArray()
        for (i in 0 until rules.length()) {
            val rule = rules.getJSONObject(i)
            if (rule.optString("t") != t || rule.optString("on") != ev) continue
            if ((t == "place" && rule.optString("place") != id) || (t == "kind" && rule.optString("kind") != id)) continue
            Actions.run(c, rule, r.optJSONArray("lists") ?: JSONArray())
        }
        val hook = r.optString("hook")
        if (hook.startsWith("https://")) try {
            val conn = URL("$hook/$t/$id/$ev").openConnection() as HttpURLConnection
            conn.connectTimeout = 15000; conn.readTimeout = 20000
            conn.inputStream.use { it.readBytes() }
        } catch (_: Exception) {}
    }

    fun stateText(c: Context): String {
        val r = Store.rules(c); val st = Store.state(c)
        val p = (r.optJSONArray("places") ?: JSONArray()).length(); val k = (r.optJSONArray("kinds") ?: JSONArray()).length()
        if (!hasLoc(c)) return "Location isn't allowed yet, so this phone can't notice places."
        val watch = "Watching ${p} place${if (p == 1) "" else "s"}" + (if (k > 0) " and $k kind${if (k == 1) "" else "s"} of place" else "") + "."
        val at = st.optLong("at", 0)
        if (at == 0L) return "$watch No location yet."
        val time = java.text.DateFormat.getTimeInstance(java.text.DateFormat.SHORT).format(java.util.Date(at))
        val w = st.optString("where")
        return "$watch Last check $time: " + (if (w.isNotEmpty()) "at $w." else "not at any of them.")
    }

    // ---------- distances ----------
    fun meters(a: Double, b: Double, c: Double, d: Double): Double { val res = FloatArray(1); Location.distanceBetween(a, b, c, d, res); return res[0].toDouble() }
    // how far outside an area a point is (0 inside), flat-earth math like the PC's (host/shortcuts.js)
    fun outside(lat: Double, lon: Double, shape: JSONArray): Double {
        val kx = 111320 * cos(Math.toRadians(lat)); val ky = 110540.0
        val pts = (0 until shape.length()).map { val p = shape.getJSONArray(it); doubleArrayOf((p.getDouble(1) - lon) * kx, (p.getDouble(0) - lat) * ky) }
        if (pts.size < 3) return Double.MAX_VALUE
        var inside = false
        var j = pts.size - 1
        for (i in pts.indices) {
            val (xi, yi) = pts[i].let { it[0] to it[1] }; val (xj, yj) = pts[j].let { it[0] to it[1] }
            if ((yi > 0) != (yj > 0) && 0 < (xj - xi) * (0 - yi) / (yj - yi) + xi) inside = !inside
            j = i
        }
        if (inside) return 0.0
        var best = Double.MAX_VALUE
        j = pts.size - 1
        for (i in pts.indices) {
            val ax = pts[j][0]; val ay = pts[j][1]; val dx = pts[i][0] - ax; val dy = pts[i][1] - ay; val l = dx * dx + dy * dy
            val t = if (l > 0) max(0.0, min(1.0, -(ax * dx + ay * dy) / l)) else 0.0
            best = min(best, hypot(ax + t * dx, ay + t * dy))
            j = i
        }
        return abs(best)
    }
}

// Android wakes this for geofences and location updates
class PlaceReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) {
        val loc: Location? = when (intent.action) {
            "geo" -> GeofencingEvent.fromIntent(intent)?.takeIf { !it.hasError() }?.triggeringLocation
            else -> LocationResult.extractResult(intent)?.lastLocation
        }
        if (loc == null) return
        val done = goAsync()
        Thread { try { Engine.check(c.applicationContext, loc) } catch (_: Exception) {} finally { done.finish() } }.start()
    }
}

// after a restart (and an update) Android has forgotten the geofences
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(c: Context, intent: Intent) { Engine.start(c); PcNotes.start(c); Glucose.resume(c) }
}
