package io.github.albatrossassistent.shortcuts

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.AppOpsManager
import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.os.Process
import android.provider.Settings
import org.json.JSONObject

/** What Android lets the app do. Nothing is asked for before a shortcut needs it. */
object Allow {
    val ALL = listOf("notifications", "location", "bglocation", "overlay", "usage", "notifaccess", "access", "policy", "settings", "exact", "battery", "bluetooth", "phone", "calendar", "activity", "secure", "gluco", "ski", "btnear", "camera", "mic", "contacts", "sms", "photos")
    private fun g(c: Context, p: String) = c.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED

    fun exact(c: Context) = Build.VERSION.SDK_INT < 31 || c.getSystemService(AlarmManager::class.java).canScheduleExactAlarms()
    fun has(c: Context, what: String): Boolean = when (what) {
        "notifications" -> c.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
        "location" -> g(c, Manifest.permission.ACCESS_FINE_LOCATION)
        "bglocation" -> if (Build.VERSION.SDK_INT >= 29) g(c, Manifest.permission.ACCESS_BACKGROUND_LOCATION) else g(c, Manifest.permission.ACCESS_FINE_LOCATION)
        "overlay" -> Settings.canDrawOverlays(c)
        "usage" -> c.getSystemService(AppOpsManager::class.java).let { @Suppress("DEPRECATION") it.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), c.packageName) } == AppOpsManager.MODE_ALLOWED
        "notifaccess" -> c.getSystemService(NotificationManager::class.java).let { if (Build.VERSION.SDK_INT >= 27) it.isNotificationListenerAccessGranted(ComponentName(c, Notes::class.java)) else Notes.me != null }
        "access" -> (Settings.Secure.getString(c.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: "").contains(c.packageName + "/")
        "policy" -> c.getSystemService(NotificationManager::class.java).isNotificationPolicyAccessGranted
        "settings" -> Settings.System.canWrite(c)
        "exact" -> exact(c)
        "battery" -> c.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(c.packageName)
        "bluetooth" -> Build.VERSION.SDK_INT < 31 || g(c, Manifest.permission.BLUETOOTH_CONNECT)
        "phone" -> g(c, Manifest.permission.READ_PHONE_STATE)
        "calendar" -> g(c, Manifest.permission.READ_CALENDAR)
        "activity" -> Build.VERSION.SDK_INT < 29 || g(c, Manifest.permission.ACTIVITY_RECOGNITION)
        "secure" -> g(c, Manifest.permission.WRITE_SECURE_SETTINGS)
        "gluco" -> Gluco.ok(c); "ski" -> Ski.ok(c)
        "btnear" -> if (Build.VERSION.SDK_INT >= 31) g(c, Manifest.permission.BLUETOOTH_SCAN) else g(c, Manifest.permission.ACCESS_FINE_LOCATION)
        "photos" -> g(c, if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_IMAGES else Manifest.permission.READ_EXTERNAL_STORAGE)
        "camera" -> g(c, Manifest.permission.CAMERA); "mic" -> g(c, Manifest.permission.RECORD_AUDIO); "contacts" -> g(c, Manifest.permission.READ_CONTACTS); "sms" -> g(c, Manifest.permission.SEND_SMS)
        else -> true
    }
    fun json(c: Context): JSONObject { val j = JSONObject(); for (a in ALL) j.put(a, has(c, a)); return j }

    /** Android's own question, or the page in its settings where the switch is */
    fun ask(a: Activity, what: String) {
        val me = Uri.parse("package:" + a.packageName)
        fun page(action: String, uri: Uri? = null, x: (Intent) -> Unit = {}) { val i = Intent(action).also { if (uri != null) it.data = uri }.also(x); try { a.startActivity(i) } catch (_: Exception) { runCatching { a.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, me)) } } }
        fun q(vararg p: String) {
            val asked = Engine.prefs().getInt("asked_$what", 0); Engine.prefs().edit().putInt("asked_$what", asked + 1).apply()
            // refused twice: Android doesn't ask again, so open the settings
            if (asked >= 2 && p.none { a.shouldShowRequestPermissionRationale(it) }) page(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, me) else a.requestPermissions(arrayOf(*p), 5)
        }
        when (what) {
            "notifications" -> if (Build.VERSION.SDK_INT >= 33) q(Manifest.permission.POST_NOTIFICATIONS) else page(Settings.ACTION_APP_NOTIFICATION_SETTINGS) { it.putExtra(Settings.EXTRA_APP_PACKAGE, a.packageName) }
            "location" -> q(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
            "bglocation" -> if (!has(a, "location")) ask(a, "location") else if (Build.VERSION.SDK_INT >= 29) q(Manifest.permission.ACCESS_BACKGROUND_LOCATION)
            "overlay" -> page(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, me)
            "usage" -> page(Settings.ACTION_USAGE_ACCESS_SETTINGS)
            "notifaccess" -> page(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)
            "access" -> page(Settings.ACTION_ACCESSIBILITY_SETTINGS)
            "policy" -> page(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)
            "settings" -> page(Settings.ACTION_MANAGE_WRITE_SETTINGS, me)
            "exact" -> if (Build.VERSION.SDK_INT >= 31) page(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, me)
            "battery" -> page(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, me)
            "bluetooth" -> if (Build.VERSION.SDK_INT >= 31) q(Manifest.permission.BLUETOOTH_CONNECT)
            "phone" -> q(Manifest.permission.READ_PHONE_STATE)
            "calendar" -> q(Manifest.permission.READ_CALENDAR)
            "activity" -> if (Build.VERSION.SDK_INT >= 29) q(Manifest.permission.ACTIVITY_RECOGNITION)
            // nothing to ask for: Gluco has to be on the phone, and both apps have to come from the same place
            "gluco" -> { val p = Gluco.pkg(a); val i = p?.let { a.packageManager.getLaunchIntentForPackage(it) } ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/AlbatrossAssistent/AlbatrossAssistent.github.io/releases/tag/android-app")); runCatching { a.startActivity(i) } }
            "ski" -> runCatching { a.startActivity(a.packageManager.getLaunchIntentForPackage(Ski.PKG) ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://github.com/AlbatrossAssistent/AlbatrossAssistent.github.io/releases/tag/android-app"))) }
            "btnear" -> if (Build.VERSION.SDK_INT >= 31) q(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT) else ask(a, "location")
            "camera" -> q(Manifest.permission.CAMERA)
            "mic" -> q(Manifest.permission.RECORD_AUDIO)
            "contacts" -> q(Manifest.permission.READ_CONTACTS)
            "photos" -> q(if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_IMAGES else Manifest.permission.READ_EXTERNAL_STORAGE)
            "sms" -> q(Manifest.permission.SEND_SMS)
            "restricted" -> page(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, me)
        }
    }
}
