package io.github.albatrossassistent.gluco

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.ComponentName
import android.content.Context
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Base64
import android.view.Display
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityManager
import android.view.accessibility.AccessibilityNodeInfo
import io.github.albatrossassistent.app.Glucose
import io.github.albatrossassistent.app.R
import org.json.JSONObject

class CamapsScreen : AccessibilityService() {
    private val packages by lazy { getString(R.string.camaps_packages).split(',').toSet() }
    private val handler = Handler(Looper.getMainLooper())
    private var lastWindow = -1
    private fun screenReadable() = getSystemService(PowerManager::class.java).isInteractive &&
        !getSystemService(KeyguardManager::class.java).isKeyguardLocked

    private val rescan = object : Runnable {
        override fun run() {
            var visible = false
            try {
                if (screenReadable()) {
                    val root = rootInActiveWindow
                    if (root != null && root.packageName?.toString() in packages) {
                        inspect(root)
                        visible = true
                        companionCycle()
                        passiveGraph(root)
                        if (tripping && !charting && SystemClock.elapsedRealtime() > tripUntil) tripBack()   // the graph wasn't read: back anyway
                    } else {
                        // our own way back (leavePage) ended on the home screen: open CamAPS again (its main screen comes up)
                        if (leavingAt > 0L && root?.packageName?.toString() == homePackage) {
                            if (SystemClock.elapsedRealtime() - leavingAt < 20_000L) { log("Opening CamAPS again"); openCamaps() }
                            leavingAt = 0L
                        }
                        keepCheck(root)
                        tripCheck(root)
                        root?.recycle()
                        if (lastWindow >= 0) windowRoot(lastWindow)?.let {
                            if (it.packageName?.toString() in packages) { inspect(it); visible = true } else it.recycle()
                        }
                    }
                }
                if (!visible) lastWindow = -1
            } catch (_: IllegalStateException) {
                lastWindow = -1 // Android can replace a window between lookup and refresh.
            } finally {
                camapsShown = visible
                if (visible) outSince = 0L
                blackout()
                if (!visible) carbScreen = false
                try { if (visible) fillPending(); card.check(visible && carbScreen, Glucose.alarming(this@CamapsScreen)); carbButton() } catch (_: RuntimeException) {}
                // none of this may ever stop the loop
                try { CamapsEntries.tick(this@CamapsScreen, System.currentTimeMillis()); signalTick(visible) } catch (_: RuntimeException) {}
                // while numbers are being typed the screen is read twice a second
                handler.postDelayed(this, if (entering() || card.flow.on) 500L else if (visible || black != null) 2000L else 10000L)
            }
        }
    }

    // ---- two phones: the patient's phone says when CamAPS is open there, the spare phone then looks more often ----
    @Volatile private var enteringAt = -60_000L
    private fun entering() = SystemClock.elapsedRealtime() - enteringAt < 10_000L
    private var sigState = "closed"
    private var sigSentAt = 0L
    private var askedAt = 0L
    private var chartAskedAt = -3_600_000L
    private var addrsAskedAt = -3_600_000L
    private var notesAskedAt = -3_600_000L
    private var closedSince = 0L
    // the patient's phone: tell the paired spare phone (CamapsPeer) what CamAPS is doing here
    private fun signalTick(visible: Boolean) {
        val p = getSharedPreferences(PREFS, MODE_PRIVATE)
        if (p.getBoolean("companion", false) || !p.getBoolean("signal", true) || !CamapsPeer.paired(this)) return
        val now = SystemClock.elapsedRealtime()
        var state = if (!visible) "closed" else if (entering()) "entering" else "open"
        if (state == "closed") { if (closedSince == 0L) closedSince = now; if (now - closedSince < 5_000L) state = sigState } else closedSince = 0L
        // while Gluco is open here, ask the spare phone every 10 s what it is doing (shown under Two phones)
        if (MainActivity.shown && now - askedAt >= 10_000L) { askedAt = now
            Thread { try { CamapsPeer.doing(this, CamapsPeer.sendNow(this, "status")) } catch (e: Exception) { CamapsPeer.failed(this, e) } }.start() }
        // the spare phone's other addresses (Tailscale), every 15 minutes: it changes them rarely
        if (now - addrsAskedAt >= 15 * 60_000L) { addrsAskedAt = now; Thread { CamapsPeer.learn(this) }.start() }
        // the spare phone's notifications and CamAPS message box (SpareNotes): every 30 s while Gluco is open here, else every minute
        if (now - notesAskedAt >= (if (MainActivity.shown) 30_000L else 60_000L)) { notesAskedAt = now
            Thread { try { SpareNotes.fetch(this) } catch (_: Exception) {} }.start() }
        // the spare phone's readings of CamAPS's graph (basal, markers): every 2 minutes, every 30 s while Gluco is open here
        if (now - chartAskedAt >= (if (MainActivity.shown) 30_000L else 120_000L)) { chartAskedAt = now
            Thread { try { if (CamapsPeer.fetchChart(this)) log("Got new CamAPS data from the spare phone") } catch (_: Exception) {} }.start() }
        if (state == sigState && (state == "closed" || now - sigSentAt < 15_000L)) return
        sigState = state; sigSentAt = now
        Thread { try { CamapsPeer.sendNow(this, state) } catch (e: Exception) { sigSentAt = 0; CamapsPeer.failed(this, e) } }.start()
    }

    // the spare phone: what the patient's phone last said, and when
    @Volatile private var peerState = "closed"
    @Volatile private var peerSeenAt = -3_600_000L
    private fun boosted() = peerState != "closed" && SystemClock.elapsedRealtime() - peerSeenAt < 45_000L
    private var peerServer: CamapsPeer.Server? = null
    private fun peerListen() {
        val on = getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("companion", false)
        if (on && peerServer == null) Caretaker.stopFallback()
        if (on && peerServer == null) peerServer = CamapsPeer.Server(this) { state ->
            if (state == "wake") return@Server if (resting) "resting" else wake()
            if (state == "guardoff") { Guard.end(this, true); return@Server "done" }
            if (state == "status") return@Server statusLine()
            // the main phone asks which Gluco is here, and updates it: never into an alarm, nor while somebody types in CamAPS
            if (state == "version") return@Server GlucoUpdate.line(this)
            if (state == "update") return@Server GlucoUpdate.far(this, peerState == "entering").also { log("Update of Gluco, asked by the main phone: $it") }
            // the main phone lists and closes this phone's notifications and CamAPS's message box (SpareNotes)
            if (state == "notes") return@Server SpareNotes.list(this, camapsBoxes()).toString()
            if (state.startsWith("pic:")) return@Server notePicture(state.removePrefix("pic:"))
            if (state == "closeall") return@Server SpareNotes.closeAll(this, { camapsBoxes() }) { box -> pressBox(box) }
                .also { log("Closed everything closable on this phone, asked by the main phone: $it") }
            if (state.startsWith("close:")) return@Server SpareNotes.close(state.removePrefix("close:"), camapsBoxes()) { box -> pressBox(box) }
                .also { log("Closed something on this phone, asked by the main phone: $it") }
            // the patient's phone switches this phone's wireless debugging on or off (Two phones → Spare phone)
            // it stays wanted: Android switches it off whenever Wi-Fi reconnects, and adbKeep() switches it on again
            if (state == "adbon" || state == "adboff") return@Server (AdbWifi.also { getSharedPreferences(PREFS, MODE_PRIVATE).edit().putBoolean("adbKeep", state == "adbon").apply() }.set(this, state == "adbon")?.let { "error " + it.replace('\n', ' ') } ?: "done").also { log("Wireless debugging " + (if (state == "adbon") "on" else "off") + ", asked by the other phone: " + it) }
            if (state != "hello") {
                val before = peerState
                peerState = state; peerSeenAt = SystemClock.elapsedRealtime()
                // typing is over or CamAPS was closed: read once more after the pump has had a few seconds
                if (before != state && (before == "entering" || state == "closed"))
                    handler.postDelayed({ infoAt = 0; chartAt = 0 }, 6_000L)
            }
            null
        }.also { it.start() }
        if (!on) { peerServer?.stop(); peerServer = null }
    }
    private val peerCheck = object : Runnable {
        override fun run() { try { peerListen(); adbKeep(); Caretaker.nudge(this@CamapsScreen) } catch (_: RuntimeException) {} finally { handler.postDelayed(this, 10_000L) } }
    }
    // wireless debugging switched on from the other phone comes back by itself after Wi-Fi reconnected (Android turns it off then)
    private var adbKeptAt = 0L
    private fun adbKeep() {
        if (!getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("adbKeep", false) || AdbWifi.on(this) || !AdbWifi.allowed(this)) return
        val now = SystemClock.elapsedRealtime()
        if (now - adbKeptAt < 60_000L || CamapsPeer.ip(this) == null) return
        adbKeptAt = now
        if (AdbWifi.set(this, true) == null) log("Wireless debugging switched on again after Wi-Fi reconnected")
    }

    // Companion phones only (opt-in): open the Information dialog every 5 min and the side menu every 15 min, read
    // them, and close them again. Only these controls (and the graph's rotate button) are ever pressed; nothing that could change therapy.
    private var infoAt = 0L
    private var menuAt = 0L
    private var chartAt = 0L
    private var backAt = 0L
    private var backTries = 0
    private var backPauseUntil = 0L
    private var cycling = false
    private var autoCloseAt = 0L
    // since when the Information panel or the side menu has been open outside a reading of our own (0: it isn't)
    private var leftOpenAt = 0L
    // since when CamAPS's graph page has been open while the phone is upright, outside a reading of our own (0: it isn't)
    private var graphSince = 0L
    // since when another CamAPS page (settings, a list…) has been open, when someone last did something in CamAPS, and the tries to leave it
    private var awaySince = 0L
    private var usedAt = 0L
    private var awayTries = 0
    private var awayTriedAt = 0L
    private var leavingAt = 0L
    /**
     * A companion phone only reads on CamAPS's main screen. Any other page left open (someone looked at the settings) stopped the
     * reading for good: once nobody has touched CamAPS for 2 minutes (10 where something can be typed), go back, as with the
     * phone's Back button, again and again until the main screen is there (after half an hour in any case: a page can also move by itself). Nothing on the page is pressed. A box that asks
     * something is left alone: Back would answer it.
     */
    private fun leavePage(root: AccessibilityNodeInfo, now: Long) {
        if (!getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("companion", false) || charting || locked() || SpareNotes.dialog(root) != null) { awaySince = 0L; return }
        if (awaySince == 0L) { awaySince = now; awayTries = 0 }
        when (awayStep(if (now - awaySince > 30 * 60_000L) now - awaySince else now - maxOf(awaySince, usedAt), hasField(root), awayTries, now - awayTriedAt)) {
            "back" -> { awayTries++; awayTriedAt = now; leavingAt = now
                log("Another CamAPS page was left open: going back"); performGlobalAction(GLOBAL_ACTION_BACK) }
            // Back did not get there: CamAPS's screens are opened afresh (the app itself goes on running)
            "reopen" -> { awayTries = 0; awayTriedAt = now; log("Opening CamAPS's main screen afresh"); openCamaps(fresh = true) }
        }
    }
    private fun hasField(n: AccessibilityNodeInfo, depth: Int = 0): Boolean {
        if (depth > 30 || !n.isVisibleToUser) return false
        if (n.isEditable) return true
        for (i in 0 until n.childCount) if (n.getChild(i)?.let { hasField(it, depth + 1) } == true) return true
        return false
    }
    private fun companionCycle() {
        if (!(getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("companion", false) || setupActive())) { if (!charting) hold(null); return }
        if (cycling) return
        val now = SystemClock.elapsedRealtime()
        val root = rootInActiveWindow ?: return
        // upright for as long as CamAPS is in front (the sensor alone turned it to the graph, or left it there)
        if (!charting) hold(if (root.packageName?.toString() in packages) ActivityInfo.SCREEN_ORIENTATION_PORTRAIT else null)
        // a companion phone closes CamAPS's messages by itself (a box whose one button just acknowledges, a card with its ×):
        // while one is open, the main screen is hidden and nothing is read. Asking boxes and typing are left alone.
        if (getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("companion", false) && now - autoCloseAt >= 5_000L &&
            root.packageName?.toString() in packages && !locked()) {
            val box = (listOfNotNull(SpareNotes.dialog(root)) + SpareNotes.cards(root)).firstOrNull { it.optBoolean("closable") }
            if (box != null) {
                autoCloseAt = now
                if (pressBox(box)) { log("Closed a CamAPS message by itself: " + box.optString("title").take(80)); return }
            }
        }
        // the Information panel or the side menu left open (the one press that closes it after a reading did not take): it hides the
        // main screen, so nothing is read and the other phone gets nothing new. After 20 s it is closed, again and again until it is.
        if (getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("companion", false) && root.packageName?.toString() in packages && !locked() &&
            find(root, LEFT_OPEN) != null) {
            if (leftOpenAt == 0L) leftOpenAt = now
            else if (now - leftOpenAt >= 20_000L) { leftOpenAt = 0L; log(if (press(root, LEFT_OPEN)) "Closed a CamAPS panel that was left open" else "A CamAPS panel was left open and did not close"); return }
        } else leftOpenAt = 0L
        if (root.packageName?.toString() !in packages) return
        if (!mainScreen(root)) {
            // left in the graph page (upright or landscape): its rotate button leads back, but not while it is still closing
            if (onGraph(root)) {
                if (charting) return
                if (graphSince == 0L) graphSince = now
                // tried 3 times without luck: leave it for 5 minutes (turning every few seconds would only flicker)
                if (now - graphSince >= 6_000L && now - backAt >= 8_000L && now >= backPauseUntil) {
                    backAt = now; backTries++
                    if (backTries > 3) { backTries = 0; backPauseUntil = now + 5 * 60_000L; log("CamAPS stays in its graph: trying again in 5 minutes"); return }
                    log("Going back from CamAPS's graph to its main screen"); hold(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT); press(root, ROTATE) }
                return
            }
            graphSince = 0L
            leavePage(root, now)
            return
        }
        awaySince = 0L; awayTries = 0; leavingAt = 0L
        backTries = 0; graphSince = 0L
        // the graph every 5 minutes (every minute while CamAPS is open on the other phone): each read turns the screen, so not
        // more often. The Information panel (5 min) and menu (15 min) go first when they are due
        val (open, close) = when {
            now - infoAt >= (if (!boosted()) 5 * 60_000L else if (peerState == "entering") 30_000L else 60_000L) -> { infoAt = now; OPEN_INFO to CLOSE_INFO }
            now - menuAt >= 15 * 60_000L -> { menuAt = now; OPEN_MENU to CLOSE_MENU }
            Build.VERSION.SDK_INT >= 30 && now - chartAt >= (if (boosted()) 60_000L else 5 * 60_000L) && now - infoAt >= 12_000L && now - menuAt >= 12_000L &&
                find(root, ROTATE) != null -> { chartAt = now; log("Reading the graph"); chartCycle(); return }
            else -> return
        }
        if (!press(root, open)) { log(if (open === OPEN_INFO) "The Information button was not found" else "The menu button was not found"); return }
        log(if (open === OPEN_INFO) "Reading the Information panel" else "Reading the side menu")
        cycling = true
        handler.postDelayed({
            try { rootInActiveWindow?.let { if (it.packageName?.toString() in packages) press(it, close) } }
            catch (_: IllegalStateException) {}
            cycling = false
        }, 3000L)
    }

    // The landscape graph, every 15 minutes: hold the screen in landscape with an invisible window (CamAPS only offers its
    // rotate button's wide view when the phone may turn), press "Bildschirm drehen", take a screenshot, read it, press the
    // button again and let the phone turn back. Anything that does not go to plan ends it within 20 seconds.
    private var charting = false
    // One invisible window that holds the companion phone's screen the way Gluco wants it: upright while CamAPS is in front,
    // landscape only while the graph is read, free (null) otherwise. One window, so two holds never pull against each other.
    private var holdView: View? = null
    private var holdAs = Int.MIN_VALUE
    private fun hold(orientation: Int?): Boolean {
        val wm = getSystemService(WindowManager::class.java)
        if (orientation == null) {
            holdView?.let { try { wm.removeView(it) } catch (_: RuntimeException) {} }
            holdView = null; holdAs = Int.MIN_VALUE; return true
        }
        if (holdView != null && holdAs == orientation) return true
        val lp = WindowManager.LayoutParams(1, 1, WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE, PixelFormat.TRANSLUCENT)
            .apply { gravity = Gravity.TOP or Gravity.START; screenOrientation = orientation }
        return try {
            holdView?.let { wm.updateViewLayout(it, lp) } ?: View(this).also { wm.addView(it, lp); holdView = it }
            holdAs = orientation; true
        } catch (_: RuntimeException) { holdView = null; holdAs = Int.MIN_VALUE; false }
    }
    @android.annotation.TargetApi(30)
    private fun chartCycle() {
        cycling = true; charting = true; blackout()
        if (!hold(ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE)) { cycling = false; charting = false; CamapsWide.status(this, "Could not turn the screen."); return }
        var finished = false
        lateinit var timeout: Runnable
        fun finish(status: String) {
            if (finished) return
            finished = true
            handler.removeCallbacks(timeout)
            CamapsWide.status(this, status); log(status)
            hold(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT)
            // CamAPS's graph keeps the phone in landscape until its rotate button is pressed again
            handler.postDelayed({
                try {
                    rootInActiveWindow?.let { r -> if (r.packageName?.toString() in packages && onGraph(r)) press(r, ROTATE) }
                } catch (_: IllegalStateException) {}
                handler.postDelayed({ cycling = false; charting = false; blackout(); tripBack() }, 1500L)
            }, 1000L)
        }
        timeout = Runnable { finish("Timed out reading the graph.") }
        handler.postDelayed(timeout, 20_000L)
        handler.postDelayed({
            if (finished) return@postDelayed
            val r = try { rootInActiveWindow } catch (_: IllegalStateException) { null }
            if (r == null || r.packageName?.toString() !in packages) { finish("CamAPS was not on screen."); return@postDelayed }
            // turned to landscape, CamAPS usually shows the graph by itself; otherwise its rotate button does
            val graphShown = !mainScreen(r)
            if (!graphShown) {
                if (!press(r, ROTATE)) { finish("CamAPS's rotate button was not found."); return@postDelayed }
            }
            handler.postDelayed({
                if (finished) return@postDelayed
                // the picture is read after CamAPS has been turned back: nothing waits for the text recognition
                val read = { bitmap: Bitmap, takenAt: Long -> finish("Reading the graph…"); CamapsWide.read(this@CamapsScreen, bitmap, takenAt) { CamapsWide.status(this@CamapsScreen, it); log(it) } }
                // Android 14 and later: a picture of CamAPS's window alone, so the black screen can stay on over it
                val win = try { rootInActiveWindow?.takeIf { it.packageName?.toString() in packages }?.windowId } catch (_: IllegalStateException) { null }
                if (Build.VERSION.SDK_INT >= 34 && win != null) shootWindow(win, read) { shoot(read) { e -> finish(e) } }
                else shoot(read, { finish(it) })
            }, if (graphShown) 1500L else 3000L)
        }, 2000L)
    }

    @android.annotation.TargetApi(34)
    private fun shootWindow(window: Int, onBitmap: (Bitmap, Long) -> Unit, onFail: () -> Unit) {
        val takenAt = System.currentTimeMillis()
        try {
            takeScreenshotOfWindow(window, mainExecutor, object : TakeScreenshotCallback {
                override fun onSuccess(result: ScreenshotResult) {
                    val bitmap = result.hardwareBuffer.use { buffer ->
                        val hardware = Bitmap.wrapHardwareBuffer(buffer, result.colorSpace)
                        hardware?.copy(Bitmap.Config.ARGB_8888, false).also { hardware?.recycle() }
                    }
                    if (bitmap == null) onFail() else onBitmap(bitmap, takenAt)
                }
                override fun onFailure(errorCode: Int) = onFail()
            })
        } catch (e: RuntimeException) { onFail() }
    }

    @android.annotation.TargetApi(30)
    private fun shoot(onBitmap: (Bitmap, Long) -> Unit, onFail: (String) -> Unit) {
        val takenAt = System.currentTimeMillis()
        try {
            takeScreenshot(Display.DEFAULT_DISPLAY, mainExecutor, object : TakeScreenshotCallback {
                override fun onSuccess(result: ScreenshotResult) {
                    val bitmap = result.hardwareBuffer.use { buffer ->
                        val hardware = Bitmap.wrapHardwareBuffer(buffer, result.colorSpace)
                        hardware?.copy(Bitmap.Config.ARGB_8888, false).also { hardware?.recycle() }
                    }
                    if (bitmap == null) onFail("Android gave no picture.") else onBitmap(bitmap, takenAt)
                }
                override fun onFailure(errorCode: Int) { onFail("Android could not take the screenshot (code $errorCode).") }
            })
        } catch (e: RuntimeException) { onFail("Android blocked the screenshot.") }
    }

    // The patient's phone (companion switch off): nothing is ever pressed or turned. When the person opens the landscape
    // graph themselves, it is read every 2 seconds for 3 minutes, then not again until they leave and reopen it.
    private var passiveUntil = 0L
    private var passiveSeen = false
    private var passiveBusy = false
    private fun passiveGraph(root: AccessibilityNodeInfo) {
        if (Build.VERSION.SDK_INT < 30 || charting || getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("companion", false)) return
        val b = Rect().also(root::getBoundsInScreen)
        val graph = b.width() > b.height() && find(root, setOf("Auto mode")) == null
        val now = SystemClock.elapsedRealtime()
        if (!graph) { passiveSeen = false; return }
        if (!passiveSeen) { passiveSeen = true; passiveUntil = now + 3 * 60_000L }
        if (now >= passiveUntil || passiveBusy) return
        passiveBusy = true
        shoot({ bitmap, takenAt -> CamapsWide.read(this, bitmap, takenAt) { CamapsWide.status(this, it); passiveBusy = false } },
            { CamapsWide.status(this, it); passiveBusy = false })
        handler.postDelayed({ passiveBusy = false }, 10_000L)
    }

    // Burn-in guard: a pitch-black window over CamAPS that keeps the screen on. Tap it to look for a minute. It steps
    // aside whenever a glucose alarm is on (and, before Android 14, while the graph is read; since then CamAPS's window is photographed alone).
    private var black: View? = null
    private var camapsShown = false
    private var peekUntil = 0L
    private fun blackout() {
        val want = !resting && camapsShown && (!charting || Build.VERSION.SDK_INT >= 34) && screenReadable() && !Glucose.alarming(this) &&
            SystemClock.elapsedRealtime() >= peekUntil && getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("blackout", false)
        val wm = getSystemService(WindowManager::class.java)
        if (!want) {
            black?.let { try { wm.removeView(it) } catch (_: RuntimeException) {}
                log("Black screen off: " + when { !camapsShown -> "CamAPS is not in front"; charting -> "reading the graph"; !screenReadable() -> "screen off or locked"
                    Glucose.alarming(this) -> "an alarm is on"; SystemClock.elapsedRealtime() < peekUntil -> "tapped, for a minute"; else -> "switched off" }) }
            black = null; return
        }
        if (black != null) return
        log("Black screen on")
        val v = View(this).apply {
            setBackgroundColor(Color.BLACK)
            setOnClickListener { peekUntil = SystemClock.elapsedRealtime() + 60_000L; blackout() }
        }
        val lp = WindowManager.LayoutParams(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON or
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.OPAQUE).apply {
            screenBrightness = 0.01f
            if (Build.VERSION.SDK_INT >= 28) layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
            if (Build.VERSION.SDK_INT >= 30) layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        }
        try { wm.addView(v, lp); black = v } catch (_: RuntimeException) {}
    }

    // ---- carbs from a photo (CarbsActivity) ----
    // While CamAPS's meal screen is open, a small button sits bottom left. It opens the camera and the AI's estimate; once the
    // patient has checked it and pressed "Enter … g in CamAPS", the grams are typed into CamAPS's carb field here. Nothing in
    // CamAPS is pressed: the patient goes on in CamAPS (the calculator, the bolus) as always.
    @Volatile private var carbScreen = false
    private var carbView: View? = null
    private var carbQuietUntil = 0L        // the button would cover the message that says what was entered
    // the small window with the camera and the estimate; what it does shows in the live chip too
    private val card: CarbCard by lazy { CarbCard(this) { CamapsEntries.photo = { card.flow.chip(Glucose.alarming(this)) }; CamapsEntries.liveChanged(this) } }
    private var carbWhy: String? = "-"
    private fun carbButton() {
        val why = when { !carbScreen -> ""; !camapsShown -> "CamAPS isn't in front"; black != null -> "the black screen is on"
            !screenReadable() -> "screen off or locked"; Glucose.alarming(this) -> "an alarm is on"; !Carbs.on(this) -> "switched off on Gluco's page"; card.flow.on -> "its window is open"; SystemClock.elapsedRealtime() < carbQuietUntil -> "the grams were just entered"; else -> null }
        val want = why == null
        if (carbScreen && why != carbWhy) { carbWhy = why; log(if (why == null) "Carbs button shown" else "Carbs button hidden: $why") }
        if (!carbScreen) carbWhy = "-"
        val wm = getSystemService(WindowManager::class.java)
        if (!want) { carbView?.let { try { wm.removeView(it) } catch (_: RuntimeException) {} }; carbView = null; return }
        if (carbView != null) return
        val d = resources.displayMetrics.density
        val v = android.widget.TextView(this).apply {
            text = if (java.util.Locale.getDefault().language == "de") "Kohlenhydrate vom Foto" else "Carbs from photo"; textSize = 15f; setTextColor(Color.WHITE)
            setPadding((16 * d).toInt(), (10 * d).toInt(), (16 * d).toInt(), (10 * d).toInt())
            background = android.graphics.drawable.GradientDrawable().apply { cornerRadius = 24 * d; setColor(0xFF0066D6.toInt()) }
            elevation = 6 * d
            setOnClickListener { card.start(); carbButton() }
        }
        val lp = WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN, PixelFormat.TRANSLUCENT).apply {
            gravity = Gravity.BOTTOM or Gravity.START; x = (16 * d).toInt(); y = (96 * d).toInt()
        }
        try { wm.addView(v, lp); carbView = v } catch (_: RuntimeException) {}
    }
    // the grams the patient confirmed, typed in when CamAPS's meal screen is back in front (for up to half a minute)
    private fun fillPending() {
        val (grams, until) = pendingFill ?: return
        if (SystemClock.elapsedRealtime() > until) { pendingFill = null; tell("CamAPS's meal screen didn't come back: type ${grams} g yourself"); return }
        val root = rootInActiveWindow ?: return
        try {
            if (root.packageName?.toString() !in packages) return
            val edits = mutableListOf<Pair<AccessibilityNodeInfo, Rect>>(); var label: Rect? = null; var row: Rect? = null; var seen = 0
            fun walk(n: AccessibilityNodeInfo, depth: Int) {
                if (++seen > 500 || depth > 30 || !n.isVisibleToUser) return
                val r = Rect().also(n::getBoundsInScreen)
                if (n.isEditable && !n.isPassword) edits += n to r
                val t = n.text?.toString()?.trim()
                if (t == CARB_LABEL) label = r
                if (t == "Kohlenhydrate") row = r
                for (i in 0 until n.childCount) n.getChild(i)?.let { walk(it, depth + 1) }
            }
            walk(root, 0)
            if (label == null && row == null && edits.isEmpty()) return            // not the meal screen (yet): wait
            pendingFill = null
            // the field right above the "Gramm Kohlenhydrate" caption; with no caption, the screen's only field
            // (on the bolus calculator: the field on the "Kohlenhydrate" row, right of it)
            val target = label?.let { l -> edits.filter { (_, r) -> r.centerX() in l.left..l.right && r.bottom <= l.bottom }.minByOrNull { (_, r) -> l.top - r.bottom } }
                ?: row?.let { l -> edits.filter { (_, r) -> r.centerY() in l.top..l.bottom && r.left >= l.right }.minByOrNull { (_, r) -> r.left - l.right } }
                ?: edits.singleOrNull()?.takeIf { label == null && row == null }
            if (target == null) { tell("Couldn't find CamAPS's carb field: type ${grams} g yourself"); return }
            val args = android.os.Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, grams.toString()) }
            val ok = target.first.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args) &&
                target.first.refresh() && target.first.text?.toString()?.trim() == grams.toString()
            carbQuietUntil = SystemClock.elapsedRealtime() + 6_000L
            log(if (ok) "Typed ${grams} g into CamAPS's carb field" else "Couldn't type ${grams} g into CamAPS's carb field")
            tell(if (ok) "${grams} g entered. Check it, then go on in CamAPS." else "CamAPS didn't take it: type ${grams} g yourself")
        } finally { root.recycle() }
    }
    private fun tell(t: String) = android.widget.Toast.makeText(this, t, android.widget.Toast.LENGTH_LONG).show()

    private fun find(node: AccessibilityNodeInfo, names: Set<String>, depth: Int = 0): AccessibilityNodeInfo? {
        if (depth > 30) return null
        if (node.isVisibleToUser && (node.text?.toString()?.trim() in names || node.contentDescription?.toString()?.trim() in names)) return node
        for (i in 0 until node.childCount) { val hit = node.getChild(i)?.let { find(it, names, depth + 1) }; if (hit != null) return hit }
        return null
    }

    /** CamAPS's graph page, upright or landscape. The main screen has the same rotate button, but its menu and "i" buttons too. */
    private fun onGraph(root: AccessibilityNodeInfo) =
        graphPage { names -> find(root, names) != null }

    /** CamAPS's main screen, also while Auto mode is off */
    private fun mainScreen(root: AccessibilityNodeInfo) = mainPage { names -> find(root, names) != null }

    private fun press(root: AccessibilityNodeInfo, names: Set<String>): Boolean {
        var node = find(root, names)
        while (node != null && !node.isClickable) node = node.parent
        return node?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true
    }

    // CamAPS's message box, if CamAPS is on screen with one (read on the main thread, as the rest of the screen reading)
    private fun onMain(block: () -> Any?): Any? {
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) return block()
        val latch = java.util.concurrent.CountDownLatch(1); var out: Any? = null
        handler.post { try { out = block() } catch (_: Exception) {} finally { latch.countDown() } }
        latch.await(3, java.util.concurrent.TimeUnit.SECONDS); return out
    }
    @Suppress("UNCHECKED_CAST")
    private fun camapsBoxes(): List<org.json.JSONObject> = (onMain {
        if (locked()) return@onMain emptyList<org.json.JSONObject>()      // (also with the screen off: an alarm box comes up then too)
        val r = rootInActiveWindow ?: return@onMain emptyList<org.json.JSONObject>()
        if (r.packageName?.toString() !in packages) emptyList() else listOfNotNull(SpareNotes.dialog(r)) + SpareNotes.cards(r)
    } as? List<org.json.JSONObject>) ?: emptyList()
    /** a picture of one of this phone's notifications or of CamAPS's message (from CamAPS's own window, Android 14 and later), or "" */
    private fun notePicture(id: String): String {
        if (id.startsWith("n")) return (onMain { SpareNotes.draw(this, id) } as? Bitmap)?.let { SpareNotes.jpeg(it) } ?: ""
        if (Build.VERSION.SDK_INT < 34) return ""
        val box = camapsBoxes().firstOrNull { it.optString("id") == id } ?: return ""
        val at = onMain { rootInActiveWindow?.takeIf { it.packageName?.toString() in packages }?.let { it.windowId to Rect().also(it::getBoundsInScreen) } } as? Pair<*, *> ?: return ""
        val window = at.second as Rect
        val latch = java.util.concurrent.CountDownLatch(1); var shot: Bitmap? = null
        handler.post { shootWindow(at.first as Int, { b, _ -> shot = b; latch.countDown() }) { latch.countDown() } }
        latch.await(2, java.util.concurrent.TimeUnit.SECONDS)
        val whole = shot ?: return ""
        // a card inside CamAPS's page: only the card, not the page around it
        val c = box.optJSONArray("bounds")?.let { b -> Rect(b.getInt(0), b.getInt(1), b.getInt(2), b.getInt(3)).apply { offset(-window.left, -window.top) } }
        val cut = c != null && c.intersect(0, 0, whole.width, whole.height)
        return SpareNotes.jpeg(if (cut) Bitmap.createBitmap(whole, c!!.left, c.top, c.width(), c.height()) else whole)
    }
    /** presses a box's one button or a card's ×, found again right now: only for ones that are still there and closable */
    private fun pressBox(box: org.json.JSONObject): Boolean = onMain {
        val r = rootInActiveWindow ?: return@onMain false
        if (r.packageName?.toString() !in packages) return@onMain false
        val id = box.getString("id")
        if (id.startsWith("x")) SpareNotes.cards(r, press = id).isNotEmpty()
        else SpareNotes.dialog(r)?.takeIf { it.optString("id") == id && it.optBoolean("closable") }?.let { press(r, setOf(it.getJSONArray("buttons").getString(0))) } == true
    } == true

    // The patient's phone asked the spare to wake up (Two phones → Wake): the screen turns on and CamAPS opens, so reading goes on.
    // A phone locked with a PIN stays locked: Gluco can't and won't get past that. It answers "locked" so the other phone can say so.
    private fun locked() = getSystemService(android.app.KeyguardManager::class.java).isKeyguardLocked
    private fun wake(): String {
        @Suppress("DEPRECATION") runCatching { getSystemService(android.os.PowerManager::class.java)
            .newWakeLock(android.os.PowerManager.SCREEN_BRIGHT_WAKE_LOCK or android.os.PowerManager.ACQUIRE_CAUSES_WAKEUP, "gluco:wake").acquire(10_000L) }
        if (locked()) return "locked"
        handler.post { openCamaps() }
        return "opened"
    }
    // A spare phone (companion on) that shows Gluco: CamAPS's graph is only read while CamAPS is on screen, so every 15 minutes,
    // when nobody has touched Gluco for 2 minutes, CamAPS comes up, its graph is read, and Gluco comes back (about half a minute).
    // Never over another app, never during an alarm. Off with "trips" (Connections → This phone).
    private var tripUntil = 0L
    private var tripping = false
    private fun tripCheck(root: AccessibilityNodeInfo?) {
        val now = SystemClock.elapsedRealtime()
        if (tripping) { if (now > tripUntil) tripBack(); return }
        val p = getSharedPreferences(PREFS, MODE_PRIVATE)
        if (!p.getBoolean("companion", false) || !p.getBoolean("trips", true) || p.getBoolean("keepCamaps", false) || charting || cycling || resting || Glucose.alarming(this) || locked()) return
        if (root?.packageName?.toString() != packageName || !MainActivity.shown) return
        val wall = System.currentTimeMillis()
        if (wall - CamapsWide.readAt(this) < 15 * 60_000L || wall - MainActivity.touchedAt < 2 * 60_000L || now < tripUntil + 10 * 60_000L) return
        tripping = true; tripUntil = now + 60_000L; log("Opening CamAPS to read its graph (every 15 minutes)")
        val pkg = packages.firstOrNull { packageManager.getLaunchIntentForPackage(it) != null } ?: run { tripping = false; return }
        try { startActivity(packageManager.getLaunchIntentForPackage(pkg)!!.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: Exception) { tripping = false; return }
        chartAt = 0
    }
    private fun tripBack() {
        if (!tripping) return
        tripping = false; log("Back to Gluco")
        try { startActivity(android.content.Intent(this, MainActivity::class.java).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or android.content.Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)) } catch (_: Exception) {}
    }
    // KEEP CAMAPS OPEN (spare phone, opt-in): when CamAPS has gone from the screen (closed, the home screen, Gluco left alone),
    // it is opened again and read. Never over another app someone is using, never during an alarm or when locked.
    private var outSince = 0L
    private var outPkg: String? = null
    private var keptAt = 0L
    private var otherAt = 0L   // when someone last used another app (Settings, a dialog, typing somewhere…)
    private fun keepCheck(root: AccessibilityNodeInfo?) {
        val p = getSharedPreferences(PREFS, MODE_PRIVATE)
        val now = SystemClock.elapsedRealtime()
        // an unknown window (null: e.g. while a keyboard or a dialog opens) or the system's own (dialogs, the pulled-down shade) says
        // nothing about CamAPS being gone: it doesn't count as the home screen and doesn't restart the waiting
        val pkg = root?.packageName?.toString() ?: return
        if (pkg == "com.android.systemui") { otherAt = now; return }
        if (pkg != packageName && pkg != homePackage && pkg !in packages) otherAt = now
        if (pkg != outPkg || outSince == 0L) { outPkg = pkg; outSince = now }
        if (!p.getBoolean("companion", false) || !p.getBoolean("keepCamaps", false) || tripping || charting || resting || Glucose.alarming(this) || locked()) return
        if (now - otherAt < 3 * 60_000L) return       // someone is using the phone: leave it alone for 3 minutes after that
        val home = pkg == homePackage
        val glucoIdle = pkg == packageName && System.currentTimeMillis() - MainActivity.touchedAt >= 60_000L
        if (!(home || glucoIdle) || now - outSince < (if (home) 20_000L else 60_000L) || now - keptAt < 60_000L) return
        keptAt = now
        log(if (home) "CamAPS was closed: opening it again" else "Gluco was left alone: back to CamAPS")
        openCamaps(); menuAt = 0
    }
    private val homePackage by lazy { runCatching { packageManager.resolveActivity(android.content.Intent(android.content.Intent.ACTION_MAIN).addCategory(android.content.Intent.CATEGORY_HOME), 0)?.activityInfo?.packageName }.getOrNull() }
    /** what this phone is doing right now, in a few words (no glucose values: it is also sent to the other phone) */
    private fun doingNow(): String = when {
        resting -> "Protecting its battery: resting until 80 %"
        !getSystemService(PowerManager::class.java).isInteractive -> "Screen off: not reading"
        locked() -> "Locked: not reading"
        Glucose.alarming(this) -> "An alarm is ringing"
        charting -> "Reading the graph"
        cycling -> "Reading the Information panel or the menu"
        tripping -> "Opening CamAPS to read it"
        camapsShown && awaySince > 0L -> "CamAPS shows another page: going back when nobody uses it"
        camapsShown -> "CamAPS on screen" + (if (black != null) " under the black screen" else "") + ": reading it"
        else -> "CamAPS not on screen" + (outPkg?.takeIf { it != packageName }?.let { " (another app is in front)" } ?: " (Gluco is in front)")
    }
    private fun statusLine(): String {
        val now = System.currentTimeMillis()
        fun age(t: Long) = if (t <= 0) "never" else ((now - t) / 60_000).let { if (it < 1) "just now" else if (it < 60) "$it min ago" else "${it / 60} h ${it % 60} min ago" }
        val read = getSharedPreferences(PREFS, MODE_PRIVATE).getLong("inspected", 0)
        return "${doingNow()} · CamAPS read ${age(read)} · graph read ${age(CamapsWide.readAt(this))} · wireless debugging ${if (!AdbWifi.allowed(this)) "not allowed yet" else if (AdbWifi.on(this)) "on" else "off"}".replace('\n', ' ')
    }
    private fun log(text: String) {
        val now = System.currentTimeMillis()
        synchronized(LOG) { if (LOG.lastOrNull()?.second == text && now - LOG.last().first < 60_000L) return; LOG.add(now to text); while (LOG.size > 40) LOG.removeAt(0) }
    }

    // QUICK SETUP (Gluco → Quick setup): once, right away, CamAPS comes up, the Information panel, the side menu and the landscape
    // graph are read one after the other (the same safe controls as on a spare phone: only "i", the menu and rotate are ever
    // pressed), and Gluco comes back. Whatever then still shows as missing is typed in CamAPS by the patient (the calculator).
    private var setupUntil = 0L
    private fun setupActive() = SystemClock.elapsedRealtime() < setupUntil
    private fun setupStart(): String {
        if (!screenReadable()) return "locked"
        val now = SystemClock.elapsedRealtime()
        setupUntil = now + 100_000L
        infoAt = 0; menuAt = 0; chartAt = 0; cycling = false
        tripping = true; tripUntil = now + 80_000L; log("Quick setup: reading everything in CamAPS")
        openCamaps()
        return "started"
    }
    private fun openCamaps(fresh: Boolean = false) {
        if (locked()) { log("Locked: CamAPS can't be opened"); return }
        val pkg = packages.firstOrNull { packageManager.getLaunchIntentForPackage(it) != null } ?: return
        try { startActivity(packageManager.getLaunchIntentForPackage(pkg)!!.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK or (if (fresh) android.content.Intent.FLAG_ACTIVITY_CLEAR_TASK else 0))) } catch (_: Exception) {}
        infoAt = 0; chartAt = 0
    }
    // a spare phone (companion on): once it is unlocked (also after a restart), CamAPS comes up by itself and reading starts
    private val unlocked = object : android.content.BroadcastReceiver() {
        override fun onReceive(c: Context, i: android.content.Intent) {
            if (getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("companion", false)) handler.postDelayed({ openCamaps() }, 1_500L)
        }
    }
    private var unlockWatch = false

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        if (!unlockWatch) { unlockWatch = true; registerReceiver(unlocked, android.content.IntentFilter(android.content.Intent.ACTION_USER_PRESENT)) }
        // only after the phone restarted: an update of Gluco also reconnects this service, and must not pull CamAPS over the screen
        if (getSharedPreferences(PREFS, MODE_PRIVATE).getBoolean("companion", false) && SystemClock.elapsedRealtime() < 10 * 60_000L) handler.postDelayed({ openCamaps() }, 3_000L)
        handler.removeCallbacks(rescan)
        handler.post(rescan)
        handler.removeCallbacks(peerCheck)
        handler.post(peerCheck)
    }
    override fun onInterrupt() {}
    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val pkg = event?.packageName?.toString() ?: return
        if (pkg !in packages || !screenReadable()) return
        if (event.eventType and (AccessibilityEvent.TYPE_VIEW_CLICKED or AccessibilityEvent.TYPE_VIEW_SCROLLED) != 0) usedAt = SystemClock.elapsedRealtime()
        lastWindow = event.windowId
        // "Abbrechen", "Abgabe", "Bestätigen" pressed by the patient: tells a cancelled entry from one that was sent
        if (event.eventType == AccessibilityEvent.TYPE_VIEW_CLICKED)
            (event.text.map { it.toString() } + listOfNotNull(event.contentDescription?.toString())).firstOrNull { it.isNotBlank() }?.let { CamapsEntries.pressed(this, it) }
        val root = eventRoot(event) ?: return
        if (root.packageName?.toString() != pkg) { root.recycle(); return }
        inspect(root)
        // CamAPS just came back with its meal screen open: the loop may still be resting for 10 s, the photo button shouldn't wait for it
        if (carbScreen && !camapsShown) { handler.removeCallbacks(rescan); handler.post(rescan) }
    }

    private fun inspect(root: AccessibilityNodeInfo) {
        val pkg = root.packageName?.toString()
        lastWindow = root.windowId
        if (!root.refresh()) { root.recycle(); return }
        val bounds = Rect().also(root::getBoundsInScreen)
        if (Build.VERSION.SDK_INT >= 34 && armedUntil > SystemClock.elapsedRealtime() && bounds.width() > bounds.height())
            captureLandscape(root.windowId)
        val rows = mutableSetOf<String>()
        val labels = mutableListOf<FormLabel>()
        var visited = 0
        fun collect(node: AccessibilityNodeInfo, depth: Int, checkedParent: Boolean = false): String? {
            if (++visited > 500 || depth > 30 || node.packageName?.toString() != pkg ||
                !node.isVisibleToUser || node.isPassword) return null
            val rect = Rect().also(node::getBoundsInScreen)
            if (node.isEditable) {
                val number = node.text?.toString()?.trim().orEmpty()
                if (CamapsForms.numeric.matches(number) && !rect.isEmpty)
                    labels.add(FormLabel(number, rect.left, rect.top, rect.right, rect.bottom))
                return null
            }
            val text = listOfNotNull(node.text, node.contentDescription).filter { it.length in 1..2000 }.map { it.toString() }.distinct()
            val checked = if (node.isCheckable) node.isChecked else checkedParent
            if (!rect.isEmpty) for (value in text)
                labels.add(FormLabel(value.trim(), rect.left, rect.top, rect.right, rect.bottom, checked))
            rows.addAll(text)
            val children = mutableListOf<String>()
            for (i in 0 until node.childCount) {
                if (visited >= 500) break
                val child = node.getChild(i) ?: continue
                try { collect(child, depth + 1, checked)?.let(children::add) } finally { child.recycle() }
            }
            if (node.childCount in 2..3 && children.size == node.childCount) rows.add(children.joinToString(" "))
            return if (node.childCount == 0) text.firstOrNull() else null
        }
        try { collect(root, 0) } finally { root.recycle() }
        // CamAPS's meal screen (the grams of carbs): the "Carbs from photo" button shows while it is open
        // (the meal screen, the bolus calculator and the meal check: every screen where the grams of carbs are typed)
        carbScreen = labels.map { it.text }.toSet().let { w -> CARB_LABEL in w || "Mahlzeit eingeben" in w || "Mahlzeitengröße" in w ||
            ("Mahlzeit" in w && "Bestätigen" in w && "Abbrechen" in w) }
        val found = ScreenFields.read(rows) + CamapsForms.read(labels) + CamapsInfo.read(labels)
        val texts = CamapsInfo.texts(labels)
        val p = getSharedPreferences(PREFS, MODE_PRIVATE)
        val now = System.currentTimeMillis()
        // meal and bolus screens: every change of a number is followed, so what was typed, corrected and added is known
        val formOpen = CamapsForms.entering(labels) || found.keys.any { it in EntryLog.keys }
        if (formOpen) enteringAt = SystemClock.elapsedRealtime()
        CamapsEntries.feed(this, now, found.filterKeys { EntryLog.wanted(it) } + CamapsForms.stage(labels),
            if (formOpen) null else found["lastBolusUnits"] ?: if (CamapsInfo.noBolus(labels)) 0.0 else null, formOpen, !formOpen && labels.any { it.text == "Auto mode" })
        // on the entry screens "Kohlenhydrate … g" is only what is being typed, not carbs that were given
        val changed = (found.filterKeys { ':' !in it && !(formOpen && (it == "carbsShown" || it == "bolusDelivered")) }.mapValues { it.value.toString() } + texts).filter { (key, value) ->
            p.getString(key, null) != value || now - p.getLong(key + "At", 0) !in 0L until 60_000L
        }
        if (changed.isEmpty() && now - p.getLong("inspected", 0) in 0L until 60_000L) return
        val edit = p.edit().putLong("inspected", now)
        for ((key, value) in changed) edit.putString(key, value).putLong(key + "At", now)
        edit.apply()
    }

    // A CamAPS update can come from the unfocused pane in split screen.
    private fun eventRoot(event: AccessibilityEvent): AccessibilityNodeInfo? {
        val focused = rootInActiveWindow
        if (focused != null && focused.windowId == event.windowId) return focused
        focused?.recycle()
        return windowRoot(event.windowId)
    }

    private fun windowRoot(id: Int): AccessibilityNodeInfo? {
        val panes = windows
        try { return panes.firstOrNull { it.id == id }?.root }
        finally { panes.forEach { it.recycle() } }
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

    override fun onDestroy() {
        if (instance === this) instance = null
        card.cancel(); CamapsEntries.photo = null
        handler.removeCallbacks(rescan); handler.removeCallbacks(peerCheck); peerServer?.stop(); clearChart()
        if (unlockWatch) { try { unregisterReceiver(unlocked) } catch (_: RuntimeException) {}; unlockWatch = false }
        black?.let { try { getSystemService(WindowManager::class.java).removeView(it) } catch (_: RuntimeException) {} }; black = null
        carbView?.let { try { getSystemService(WindowManager::class.java).removeView(it) } catch (_: RuntimeException) {} }; carbView = null
        super.onDestroy()
    }

    companion object {
        private const val PREFS = "camaps_visible"
        private val OPEN_INFO = setOf("Hilfe", "Help", "Information")
        private val CLOSE_INFO = setOf("Quittieren und ablehnen", "Acknowledge and dismiss", "Dismiss", "Close")
        private val OPEN_MENU = setOf("offene Optionen", "Open options", "Open navigation drawer")
        private val CLOSE_MENU = setOf("geschlossene Optionen", "Close options", "Close navigation drawer")
        private val LEFT_OPEN = setOf("Quittieren und ablehnen", "Acknowledge and dismiss", "geschlossene Optionen", "Close options", "Close navigation drawer")
        private val ROTATE = setOf("Bildschirm drehen", "Rotate screen", "Rotate")
        /** [shows]: is one of these names on the screen? Pressing rotate on the main screen would open the graph instead of closing it. */
        internal fun graphPage(shows: (Set<String>) -> Boolean) =
            shows(ROTATE) && !shows(setOf("Auto mode")) && !shows(OPEN_MENU) && !shows(OPEN_INFO)
        internal fun mainPage(shows: (Set<String>) -> Boolean) =
            shows(setOf("Auto mode")) || (shows(ROTATE) && (shows(OPEN_MENU) || shows(OPEN_INFO)))
        /** what to do about another page: nothing yet (null), "back", or after 4 of those "reopen". [quiet], [sinceTry]: ms. */
        internal fun awayStep(quiet: Long, field: Boolean, tries: Int, sinceTry: Long): String? = when {
            quiet < (if (field) 10 else 2) * 60_000L || sinceTry < 6_000L -> null
            tries < 4 -> "back"
            else -> "reopen"
        }
        private val LOG = mutableListOf<Pair<Long, String>>()
        fun keepCamaps(c: Context, on: Boolean) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("keepCamaps", on).apply()
        fun trips(c: Context, on: Boolean) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("trips", on).apply()
        fun blackout(c: Context, on: Boolean) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("blackout", on).apply()
        fun signal(c: Context, on: Boolean) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("signal", on).apply()
        fun companion(c: Context, on: Boolean) = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("companion", on).apply().also { Caretaker.start(c) }
        private const val NOTICES = "camaps_notification_fields"
        private const val DAY = 86_400_000L
        fun observeNotification(c: Context, pkg: String, postedAt: Long, rows: () -> List<String>): Map<String, Double> {
            if (System.currentTimeMillis() - postedAt !in 0L until DAY ||
                pkg !in c.getString(R.string.camaps_packages).split(',')) return emptyMap()
            val p = c.getSharedPreferences(NOTICES, Context.MODE_PRIVATE)
            val fields = ScreenFields.read(rows())
            val edit = p.edit()
            if (postedAt > p.getLong("inspected", 0)) edit.putLong("inspected", postedAt)
            for ((key, value) in fields) {
                if (postedAt > p.getLong(key + "At", 0))
                    edit.putString(key, value.toString()).putLong(key + "At", postedAt)
            }
            edit.apply()
            return fields
        }
        @Volatile private var instance: CamapsScreen? = null
        private const val CARB_LABEL = "Gramm Kohlenhydrate"
        @Volatile private var pendingFill: Pair<Int, Long>? = null
        /** CarbsActivity: the patient confirmed [grams]; typed into CamAPS's carb field once its meal screen is in front again */
        /** the live chip's buttons: "photo", "use", "cancel" (CarbReceiver); they do what the window's own buttons do */
        fun carbAction(what: String) { instance?.let { s -> s.handler.post {
            if (Build.VERSION.SDK_INT >= 31) s.performGlobalAction(GLOBAL_ACTION_DISMISS_NOTIFICATION_SHADE)
            when (what) { "photo" -> if (s.carbScreen && Carbs.on(s) && !Glucose.alarming(s)) s.card.start(); "use" -> s.card.use(); "cancel" -> s.card.cancel() }
            s.carbButton() } } }
        /** whether the chip may offer the photo: CamAPS's meal screen is in front */
        fun carbReady() = instance?.let { it.carbScreen && it.camapsShown && it.black == null && Carbs.on(it) } == true
        internal fun carbPhase() = instance?.card?.flow?.phase ?: CarbFlow.Phase.OFF
        fun fillCarbs(c: Context, grams: Int) {
            if (instance == null) { android.widget.Toast.makeText(c, "Gluco's screen reader is off: type ${grams} g in CamAPS yourself", android.widget.Toast.LENGTH_LONG).show(); return }
            pendingFill = grams to SystemClock.elapsedRealtime() + 30_000L
            // CamAPS comes back as Gluco's screen closes: look right then, not only at the next round
            val s = instance ?: return
            for (ms in longArrayOf(700L, 1500L, 3000L)) s.handler.postDelayed({ try { s.fillPending() } catch (_: RuntimeException) {} }, ms)
        }
        /** Quick setup: "started", "locked" (the screen is off or locked) or "off" (the screen reader isn't on) */
        fun setup(): String { val s = instance ?: return "off"; var r = "off"; val l = java.util.concurrent.CountDownLatch(1)
            s.handler.post { r = try { s.setupStart() } catch (_: RuntimeException) { "off" }; l.countDown() }; l.await(2, java.util.concurrent.TimeUnit.SECONDS); return r }
        // ---- for Caretaker (the spare phone) ----
        val running get() = instance != null
        fun listening() = instance?.peerServer?.alive == true
        fun listenAgain() { instance?.let { s -> s.handler.post { s.peerServer?.stop(); s.peerServer = null; s.peerListen() } } }
        fun locked(c: Context) = c.getSystemService(android.app.KeyguardManager::class.java).isKeyguardLocked
        /** someone uses the phone (or did within 3 minutes), or CamAPS is being read right now */
        fun inUse(): Boolean = instance?.let { s -> s.tripping || s.charting || s.cycling || s.setupActive() || SystemClock.elapsedRealtime() - s.otherAt < 3 * 60_000L ||
            System.currentTimeMillis() - MainActivity.touchedAt < 2 * 60_000L } ?: true
        /** battery protection (Guard): CamAPS isn't read and the screen stays off */
        @Volatile var resting = false
        fun screenOff() { instance?.let { s -> s.handler.post { runCatching {
            s.blackout(); val now = SystemClock.elapsedRealtime()
            val used = inUse() || now - s.usedAt < 3 * 60_000L || now < s.peekUntil
            if (resting && !used && !Glucose.alarming(s) && Build.VERSION.SDK_INT >= 28 && s.getSystemService(PowerManager::class.java).isInteractive) { s.log("Battery protection: screen off"); s.performGlobalAction(GLOBAL_ACTION_LOCK_SCREEN) }
        } } } }
        fun openAgain() { instance?.let { s -> s.log("CamAPS wasn't read for a while: opening it"); s.wake() } }
        fun setupRunning(): Boolean = instance?.setupActive() == true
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
        private fun readings(p: android.content.SharedPreferences): JSONObject {
            val readings = JSONObject()
            // what is typed in CamAPS counts only while the entry is open: cancelled or left, it is gone
            val typing = CamapsEntries.typing()
            for (key in listOf("activeInsulin", "infusionRate", "carbsShown", "bolusDelivered") + CamapsForms.keys + CamapsInfo.keys) {
                if (key in EntryLog.keys && !typing) continue
                val value = p.getString(key, null)?.toDoubleOrNull() ?: continue
                val at = p.getLong(key + "At", 0)
                if (System.currentTimeMillis() - at in 0L until DAY)
                    readings.put(key, JSONObject().put("value", value).put("seenAt", at))
            }
            return readings
        }
        /** One value read from CamAPS right now, for the alarms (null: not known or too old). Times that were counted when read are counted on. */
        fun current(c: Context, key: String): Double? {
            val now = System.currentTimeMillis()
            if (key == "basalCutMinutes" || key == "basalBoostMinutes")
                return CamapsBasal.runningMinutes(CamapsWide.changes(c), if (key == "basalCutMinutes") setOf("less", "off") else setOf("more"), now).toDouble()
            val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val value = p.getString(key, null)?.toDoubleOrNull() ?: return null
            val age = (now - p.getLong(key + "At", 0)) / 60_000.0
            if (age < 0 || age > 1440) return null
            return when (key) {
                "sensorEndsInMinutes" -> value - age
                "pumpContactMinutesAgo" -> value + age
                else -> value
            }
        }
        private fun texts(p: android.content.SharedPreferences): JSONObject {
            val texts = JSONObject()
            for (key in CamapsInfo.textKeys) {
                val value = p.getString(key, null) ?: continue
                val at = p.getLong(key + "At", 0)
                if (System.currentTimeMillis() - at in 0L until DAY) texts.put(key, JSONObject().put("value", value).put("seenAt", at))
            }
            return texts
        }
        fun state(c: Context): JSONObject {
            val p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val notices = c.getSharedPreferences(NOTICES, Context.MODE_PRIVATE)
            val expired = armedUntil > 0 && armedUntil <= SystemClock.elapsedRealtime()
            val (latest, latestTexts) = SpareValues.latest(c)
            return JSONObject().put("latest", latest).put("latestTexts", latestTexts).put("enabled", enabled(c)).put("inspected", p.getLong("inspected", 0)).put("readings", readings(p)).put("texts", texts(p))
                .put("companion", p.getBoolean("companion", false)).put("blackout", p.getBoolean("blackout", false)).put("trips", p.getBoolean("trips", true))
                .put("wide", CamapsWide.state(c)).put("signal", p.getBoolean("signal", true))
                .put("entries", CamapsEntries.state(c)).put("peer", CamapsPeer.state(c, p.getBoolean("companion", false))).put("adbWifi", AdbWifi.state(c))
                .put("notificationReadings", readings(notices)).put("notificationAt", notices.getLong("inspected", 0))
                .put("setupRunning", setupRunning()).put("keepCamaps", p.getBoolean("keepCamaps", false))
                .put("doing", instance?.let { s -> runCatching { s.doingNow() }.getOrNull() } ?: if (enabled(c)) "" else "The screen reader is off")
                .put("log", org.json.JSONArray(synchronized(LOG) { LOG.reversed().map { org.json.JSONArray().put(it.first).put(it.second) } })).put("canCapture", Build.VERSION.SDK_INT >= 34).put("capturedAt", capturedAt)
                .put("chartStatus", if (expired) "Timed out waiting for CamAPS in landscape." else chartStatus)
        }
    }
}
