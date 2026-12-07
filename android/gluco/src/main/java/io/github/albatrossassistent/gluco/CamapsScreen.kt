package io.github.albatrossassistent.gluco

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Rect
import android.os.Build
import android.os.SystemClock
import android.util.Base64
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import io.github.albatrossassistent.app.R
import org.json.JSONObject

class CamapsScreen : AccessibilityService() {
    private val packages by lazy { getString(R.string.camaps_packages).split(',').toSet() }
    override fun onInterrupt() {}
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString() ?: return
        if (pkg !in packages || getSystemService(KeyguardManager::class.java).isKeyguardLocked) return
        val root = rootInActiveWindow ?: return
        if (root.packageName?.toString() != pkg) { root.recycle(); return }
        val bounds = Rect().also(root::getBoundsInScreen)
        if (Build.VERSION.SDK_INT >= 34 && armedUntil > SystemClock.elapsedRealtime() && bounds.width() > bounds.height())
            captureLandscape(root.windowId)
        val rows = mutableSetOf<String>()
        var visited = 0
        fun collect(node: AccessibilityNodeInfo, depth: Int): String? {
            if (++visited > 500 || depth > 30 || node.packageName?.toString() != pkg ||
                !node.isVisibleToUser || node.isPassword || node.isEditable) return null
            val text = listOfNotNull(node.text, node.contentDescription).filter { it.length in 1..2000 }.map { it.toString() }.distinct()
            rows.addAll(text)
            val children = mutableListOf<String>()
            for (i in 0 until node.childCount) {
                if (visited >= 500) break
                val child = node.getChild(i) ?: continue
                try { collect(child, depth + 1)?.let(children::add) } finally { child.recycle() }
            }
            if (node.childCount in 2..3 && children.size == node.childCount) rows.add(children.joinToString(" "))
            return if (node.childCount == 0) text.firstOrNull() else null
        }
        try { collect(root, 0) } finally { root.recycle() }
        val found = ScreenFields.read(rows)
        val p = getSharedPreferences(PREFS, MODE_PRIVATE)
        val now = System.currentTimeMillis()
        if (found.isEmpty() && now - p.getLong("inspected", 0) < 60_000) return
        val edit = p.edit().putLong("inspected", now)
        for ((key, value) in found) edit.putString(key, value.toString()).putLong(key + "At", now)
        edit.apply()
    }

    @android.annotation.TargetApi(34)
    private fun captureLandscape(window: Int) {
        armedUntil = 0
        val request = generation
        chartStatus = "Capturing the CamAPS window…"
        try {
            takeScreenshotOfWindow(window, mainExecutor, object : TakeScreenshotCallback {
                override fun onSuccess(result: ScreenshotResult) {
                    result.hardwareBuffer.use { buffer ->
                        if (request != generation) return
                        val hardware = Bitmap.wrapHardwareBuffer(buffer, result.colorSpace)
                        val bitmap = hardware?.copy(Bitmap.Config.ARGB_8888, false)
                        hardware?.recycle()
                        if (bitmap == null) { chartStatus = "CamAPS did not provide an image."; return }
                        try {
                            val bytes = java.io.ByteArrayOutputStream()
                            bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes)
                            chart = Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
                            capturedAt = System.currentTimeMillis()
                            chartStatus = "Captured the visible CamAPS window."
                        } finally { bitmap.recycle() }
                    }
                }
                override fun onFailure(errorCode: Int) {
                    if (request == generation) chartStatus = "Android could not capture that window (code $errorCode)."
                }
            })
        } catch (_: SecurityException) { chartStatus = "Android blocked this capture." }
    }

    override fun onDestroy() { clearChart(); super.onDestroy() }

    companion object {
        private const val PREFS = "camaps_visible"
        @Volatile private var armedUntil = 0L
        @Volatile private var generation = 0
        @Volatile private var chart = ""
        @Volatile private var chartStatus = ""
        @Volatile private var capturedAt = 0L
        fun clearChart() { generation++; armedUntil = 0; chart = ""; capturedAt = 0; chartStatus = "" }
        fun arm() {
            clearChart()
            armedUntil = SystemClock.elapsedRealtime() + 60_000
            chartStatus = "Open the CamAPS landscape graph within one minute."
        }
        fun preview() = chart
        fun enabled(c: Context): Boolean = c.getSystemService(AccessibilityManager::class.java)
            .getEnabledAccessibilityServiceList(android.accessibilityservice.AccessibilityServiceInfo.FEEDBACK_ALL_MASK)
            .any { ComponentName.unflattenFromString(it.id) == ComponentName(c, CamapsScreen::class.java) }
        fun state(c: Context): JSONObject {
            val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val readings = JSONObject()
            for (key in listOf("activeInsulin", "infusionRate", "carbsShown", "bolusDelivered")) {
                val value = p.getString(key, null)?.toDoubleOrNull() ?: continue
                val at = p.getLong(key + "At", 0)
                if (System.currentTimeMillis() - at in 0L until 86_400_000L)
                    readings.put(key, JSONObject().put("value", value).put("seenAt", at))
            }
            val expired = armedUntil > 0 && armedUntil <= SystemClock.elapsedRealtime()
            return JSONObject().put("enabled", enabled(c)).put("inspected", p.getLong("inspected", 0)).put("readings", readings)
                .put("canCapture", Build.VERSION.SDK_INT >= 34).put("capturedAt", capturedAt)
                .put("chartStatus", if (expired) "Timed out waiting for CamAPS in landscape." else chartStatus)
        }
    }
}
