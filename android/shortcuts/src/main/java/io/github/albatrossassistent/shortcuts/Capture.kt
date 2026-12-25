package io.github.albatrossassistent.shortcuts

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.ImageFormat
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureRequest
import android.media.ImageReader
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognizerIntent
import android.view.Gravity
import android.view.Surface
import android.view.TextureView
import android.view.WindowManager
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Photo, sound recording and speech for a step. Android lets only a page that is on screen use the camera or the microphone, and that
 * is right: whoever holds the phone always sees that a photo is taken or that it records.
 */
class Capture : Activity() {
    private class Job(val def: JSONObject) { val done = CountDownLatch(1); @Volatile var out = ""; @Volatile var bad = ""; @Volatile var close: () -> Unit = {} }
    private var job: Job? = null; private var id = ""; private val ui = Handler(Looper.getMainLooper())
    private var cam: CameraDevice? = null; private var reader: ImageReader? = null; private var rec: MediaRecorder? = null; private var file: File? = null

    override fun onCreate(b: Bundle?) {
        super.onCreate(b); id = intent.data?.schemeSpecificPart ?: ""; val j = jobs[id] ?: return finish(); job = j; j.close = { runOnUiThread { finish() } }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        when (j.def.optString("mode")) { "speech" -> if (b == null) speech(j) ; "record" -> record(j); else -> photo(j) }
    }
    override fun onStart() { super.onStart(); Engine.visible++ }
    override fun onStop() { Engine.visible--; super.onStop(); if (!isFinishing) when (job?.def?.optString("mode")) { "photo" -> end("", ""); "record" -> saved(job!!) } }
    override fun onDestroy() { stopRec(); runCatching { cam?.close() }; runCatching { reader?.close() }; ui.removeCallbacksAndMessages(null); if (isFinishing) job?.done?.countDown(); super.onDestroy() }
    private fun end(out: String, bad: String) { job?.let { it.out = out; it.bad = bad; it.done.countDown() }; finish() }

    private fun page(title: String, button: String, tap: () -> Unit): Pair<FrameLayout, TextView> {
        val d = resources.displayMetrics.density; val t = TextView(this).apply { text = title; textSize = 20f; setTextColor(Color.WHITE); gravity = Gravity.CENTER; setShadowLayer(8f, 0f, 0f, Color.BLACK) }
        val v = Button(this).apply { text = button; isAllCaps = false; textSize = 18f; setOnClickListener { tap() } }
        val box = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL; setPadding((24 * d).toInt(), 0, (24 * d).toInt(), (56 * d).toInt()); addView(t, -1, -2); addView(v, LinearLayout.LayoutParams(-1, (60 * d).toInt()).apply { topMargin = (24 * d).toInt() }) }
        return FrameLayout(this).apply { setBackgroundColor(Color.BLACK); addView(box, FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM)) } to t
    }

    // ---------- speech: the phone's own dialog listens, so this app needs no microphone ----------
    @Suppress("DEPRECATION") private fun speech(j: Job) {
        val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM).putExtra(RecognizerIntent.EXTRA_PROMPT, j.def.optString("title").ifBlank { Lang.t("Speak now") })
        j.def.optString("lang").let { if (it.isNotBlank()) i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, it) }
        try { startActivityForResult(i, 1) } catch (_: Exception) { end("", "This phone has no speech recognition") }
    }
    @Deprecated("the plain Activity has nothing newer") override fun onActivityResult(code: Int, result: Int, data: Intent?) = end(if (result == RESULT_OK) data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull() ?: "" else "", "")

    // ---------- sound ----------
    private fun record(j: Job) {
        val secs = j.def.optDouble("secs", 60.0).coerceIn(1.0, 3600.0); val f = try { More.file(j.def.optString("name"), "sound", ".m4a") } catch (e: Problem) { return end("", e.message!!) }; file = f
        val (v, t) = page("", Lang.t("Stop")) { saved(j) }; setContentView(v)
        try { rec = (if (Build.VERSION.SDK_INT >= 31) MediaRecorder(this) else @Suppress("DEPRECATION") MediaRecorder()).apply { setAudioSource(MediaRecorder.AudioSource.MIC); setOutputFormat(MediaRecorder.OutputFormat.MPEG_4); setAudioEncoder(MediaRecorder.AudioEncoder.AAC); setAudioEncodingBitRate(128_000); setAudioSamplingRate(44_100); setOutputFile(f.path); prepare(); start() } }
        catch (_: Exception) { return end("", "The microphone is in use") }
        val from = System.currentTimeMillis(); val tick = object : Runnable { override fun run() { val s = (System.currentTimeMillis() - from) / 1000; t.text = "● " + Lang.t("Recording") + "  %d:%02d".format(s / 60, s % 60); if (s >= secs) saved(j) else ui.postDelayed(this, 250) } }; tick.run()
    }
    private fun stopRec(): Boolean { val r = rec ?: return false; rec = null; val ok = runCatching { r.stop() }.isSuccess; r.release(); return ok }
    private fun saved(j: Job) { val f = file ?: return; if (!stopRec()) { f.delete(); return end("", "") }; done(j, f, "audio/mp4") }
    private fun done(j: Job, f: File, mime: String) { if (j.def.optBoolean("gallery")) try { More.publish(applicationContext, f, mime) } catch (e: Problem) { return end("", e.message!!) } catch (_: Exception) { return end("", "It couldn't be saved there") }; end(f.name, "") }

    // ---------- photo ----------
    @SuppressLint("MissingPermission") private fun photo(j: Job) {
        val m = getSystemService(CameraManager::class.java); val want = if (j.def.optString("lens") == "front") CameraCharacteristics.LENS_FACING_FRONT else CameraCharacteristics.LENS_FACING_BACK
        val cid = runCatching { m.cameraIdList.firstOrNull { m.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == want } }.getOrNull() ?: return end("", "This phone has no such camera")
        val ch = m.getCameraCharacteristics(cid); val sizes = ch.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP)!!; val big = sizes.getOutputSizes(ImageFormat.JPEG).filter { it.width <= 4100 }.maxByOrNull { it.width * it.height } ?: return end("", "This phone has no such camera")
        val small = sizes.getOutputSizes(SurfaceTexture::class.java).filter { it.width <= 1920 && kotlin.math.abs(it.width * big.height - it.height * big.width) < big.width * big.height / 50 }.maxByOrNull { it.width } ?: sizes.getOutputSizes(SurfaceTexture::class.java).first()
        val f = try { More.file(j.def.optString("name"), "photo", ".jpg") } catch (e: Problem) { return end("", e.message!!) }; val turn = ch.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90
        val r = ImageReader.newInstance(big.width, big.height, ImageFormat.JPEG, 2); reader = r; var shoot = {}; var taken = false
        r.setOnImageAvailableListener({ x -> val img = x.acquireLatestImage() ?: return@setOnImageAvailableListener; val bytes = img.planes[0].buffer.let { b -> ByteArray(b.remaining()).also { b.get(it) } }; img.close(); Engine.soon { try { f.writeBytes(bytes); done(j, f, "image/jpeg") } catch (_: Exception) { end("", "It couldn't be saved there") } } }, ui)
        val secs = j.def.optDouble("secs", 2.0).coerceIn(0.0, 60.0); val (v, t) = page("", Lang.t(if (secs > 0) "Take it now" else "Take the photo")) { shoot() }; val view = TextureView(this); val w = resources.displayMetrics.widthPixels; v.addView(view, 0, FrameLayout.LayoutParams(w, w * small.width / small.height, Gravity.CENTER)); setContentView(v)
        fun open(s: SurfaceTexture) { s.setDefaultBufferSize(small.width, small.height); val sf = Surface(s)
            try { m.openCamera(cid, object : CameraDevice.StateCallback() {
                override fun onDisconnected(d: CameraDevice) { d.close(); end("", "The camera is in use") }; override fun onError(d: CameraDevice, e: Int) { d.close(); end("", "The camera is in use") }
                @Suppress("DEPRECATION") override fun onOpened(d: CameraDevice) { cam = d; d.createCaptureSession(listOf(sf, r.surface), object : CameraCaptureSession.StateCallback() {
                    override fun onConfigureFailed(s: CameraCaptureSession) = end("", "The camera is in use")
                    override fun onConfigured(s: CameraCaptureSession) { runCatching { s.setRepeatingRequest(d.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply { addTarget(sf); set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE) }.build(), null, ui) }
                        shoot = { if (!taken) { taken = true; runCatching { s.capture(d.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE).apply { addTarget(r.surface); set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE); set(CaptureRequest.JPEG_ORIENTATION, turn); set(CaptureRequest.JPEG_QUALITY, 92.toByte()) }.build(), null, ui) }.onFailure { end("", "The camera is in use") } } }
                        if (secs > 0) { val at = System.currentTimeMillis() + (secs * 1000).toLong(); val tick = object : Runnable { override fun run() { val left = at - System.currentTimeMillis(); t.text = if (left > 0) "${left / 1000 + 1}" else ""; if (left <= 0) shoot() else ui.postDelayed(this, 100) } }; tick.run() } }
                }, ui) }
            }, ui) } catch (_: Exception) { end("", "The camera is in use") } }
        if (view.isAvailable) open(view.surfaceTexture!!) else view.surfaceTextureListener = object : TextureView.SurfaceTextureListener { override fun onSurfaceTextureAvailable(s: SurfaceTexture, a: Int, b: Int) = open(s); override fun onSurfaceTextureSizeChanged(s: SurfaceTexture, a: Int, b: Int) {}; override fun onSurfaceTextureDestroyed(s: SurfaceTexture) = true; override fun onSurfaceTextureUpdated(s: SurfaceTexture) {} }
    }

    companion object {
        private val jobs = ConcurrentHashMap<String, Job>()
        /** shows the page and waits; "" when it was cancelled */
        fun ask(c: Context, def: JSONObject, run: Run, open: (Intent) -> Unit): String {
            when (def.optString("mode")) { "photo" -> Phone.need("camera", "Camera"); "record" -> Phone.need("mic", "Microphone") }
            val id = "c" + System.nanoTime(); val j = Job(def); jobs[id] = j; val i = Intent(c, Capture::class.java).setData(Uri.parse("job:$id")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_MULTIPLE_TASK)
            try { open(i); while (!j.done.await(300, TimeUnit.MILLISECONDS)) if (run.stopped) { j.close(); throw Stopped() } } finally { jobs.remove(id) }
            if (j.bad.isNotEmpty()) throw Problem(j.bad); return j.out
        }
    }
}

/** the microphone button: says what was heard to the trigger "A spoken sentence" */
class SpeakActivity : Activity() {
    override fun onCreate(b: Bundle?) { super.onCreate(b); val c = applicationContext
        Engine.soon { try { val t = Capture.ask(c, JSONObject().put("mode", "speech").put("title", Lang.t("Which shortcut?")), Run(JSONObject(), emptyMap(), Phone)) { c.startActivity(it) }
            if (t.isNotEmpty()) { val e = mapOf("text" to t); if (Engine.triggers().none { Fits.ok(it.second, "voice", e) }) Phone.show(Lang.t("No shortcut waits for") + " “$t”") else Engine.event("voice", e) } } catch (e: Exception) { Phone.toast(e.message ?: "") } }
        finish() }
}
