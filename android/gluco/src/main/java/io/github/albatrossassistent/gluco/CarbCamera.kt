package io.github.albatrossassistent.gluco

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.ImageFormat
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.hardware.camera2.CameraAccessException
import android.hardware.camera2.CameraCaptureSession
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraDevice
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CaptureFailure
import android.hardware.camera2.CaptureRequest
import android.media.ImageReader
import android.os.Handler
import android.os.Looper
import android.util.Size
import android.view.Surface
import android.view.TextureView
import android.view.WindowManager

/**
 * The back camera in a view of Gluco's own small window over CamAPS: no other app opens, so CamAPS's entry stays as it is.
 * Everything runs on the main thread. [failed] is called at most once, [ready] when the picture is live.
 */
internal class CarbCamera(private val c: Context, private val view: TextureView, private val ready: () -> Unit, private val failed: (String) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private var device: CameraDevice? = null
    private var session: CameraCaptureSession? = null
    private var reader: ImageReader? = null
    private var surface: Surface? = null
    private var closed = false
    private var turn = 0
    private var size = Size(1280, 960)

    fun open() {
        if (view.isAvailable) start() else view.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            override fun onSurfaceTextureAvailable(s: SurfaceTexture, w: Int, h: Int) = start()
            override fun onSurfaceTextureSizeChanged(s: SurfaceTexture, w: Int, h: Int) = fit()
            override fun onSurfaceTextureDestroyed(s: SurfaceTexture): Boolean { close(); return true }
            override fun onSurfaceTextureUpdated(s: SurfaceTexture) {}
        }
        main.postDelayed(slow, 8_000L)
    }
    private val slow = Runnable { fail("The camera didn't start") }
    private fun fail(why: String) { if (closed) return; close(); failed(why) }

    @SuppressLint("MissingPermission")     // asked for before this window opens (CarbCard)
    private fun start() {
        if (closed || device != null) return
        try {
            val m = c.getSystemService(CameraManager::class.java)
            val id = m.cameraIdList.firstOrNull { m.getCameraCharacteristics(it).get(CameraCharacteristics.LENS_FACING) == CameraCharacteristics.LENS_FACING_BACK }
                ?: m.cameraIdList.firstOrNull() ?: return fail("This phone has no camera")
            val info = m.getCameraCharacteristics(id)
            val map = info.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP) ?: return fail("The camera has no pictures")
            fun ratio(s: Size) = s.width * 3 == s.height * 4
            size = map.getOutputSizes(SurfaceTexture::class.java).filter { ratio(it) && it.width <= 1440 }.maxByOrNull { it.width }
                ?: map.getOutputSizes(SurfaceTexture::class.java).filter { it.width <= 1920 }.maxByOrNull { it.width } ?: Size(640, 480)
            val jpegs = map.getOutputSizes(ImageFormat.JPEG).toList()
            val still = jpegs.filter { it.width * size.height == it.height * size.width && it.width >= 1600 }.minByOrNull { it.width } ?: jpegs.maxByOrNull { it.width } ?: size
            turn = ((info.get(CameraCharacteristics.SENSOR_ORIENTATION) ?: 90) - rotation() * 90 + 360) % 360
            reader = ImageReader.newInstance(still.width, still.height, ImageFormat.JPEG, 2)
            m.openCamera(id, object : CameraDevice.StateCallback() {
                override fun onOpened(d: CameraDevice) { if (closed) d.close() else { device = d; preview(d) } }
                override fun onDisconnected(d: CameraDevice) { d.close(); fail("Another app took the camera") }
                override fun onError(d: CameraDevice, error: Int) { d.close(); fail(if (error == ERROR_CAMERA_DISABLED) "Android doesn't allow the camera here" else "The camera stopped (code $error)") }
            }, main)
        } catch (e: CameraAccessException) { fail(if (e.reason == CameraAccessException.CAMERA_DISABLED) "Android doesn't allow the camera here" else "The camera is in use") }
        catch (e: SecurityException) { fail("Android doesn't allow the camera here") }
        catch (e: RuntimeException) { fail("The camera didn't start") }
    }
    @Suppress("DEPRECATION")
    private fun rotation() = c.getSystemService(WindowManager::class.java).defaultDisplay.rotation

    @Suppress("DEPRECATION")
    private fun preview(d: CameraDevice) {
        try {
            val t = view.surfaceTexture ?: return fail("The camera didn't start")
            t.setDefaultBufferSize(size.width, size.height); fit()
            val s = Surface(t).also { surface = it }
            d.createCaptureSession(listOf(s, reader!!.surface), object : CameraCaptureSession.StateCallback() {
                override fun onConfigured(cs: CameraCaptureSession) {
                    if (closed) return
                    session = cs
                    try {
                        cs.setRepeatingRequest(d.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW).apply { addTarget(s); focus() }.build(), null, main)
                        main.removeCallbacks(slow); ready()
                    } catch (e: Exception) { fail("The camera stopped") }
                }
                override fun onConfigureFailed(cs: CameraCaptureSession) = fail("The camera didn't start")
            }, main)
        } catch (e: Exception) { fail("The camera didn't start") }
    }
    private fun CaptureRequest.Builder.focus() {
        set(CaptureRequest.CONTROL_AF_MODE, CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE)
        set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON)
    }
    // fills the view without stretching, also with the phone on its side
    private fun fit() {
        val w = view.width.toFloat(); val h = view.height.toFloat(); if (w <= 0 || h <= 0) return
        val r = rotation(); val m = Matrix(); val side = r == Surface.ROTATION_90 || r == Surface.ROTATION_270
        // Android already turns the picture upright for the phone's normal position and stretches it to the view
        val pw = if (side) size.width.toFloat() else size.height.toFloat(); val ph = if (side) size.height.toFloat() else size.width.toFloat()
        val k = maxOf(w / pw, h / ph)
        if (side) { m.postScale(size.height * k / w, size.width * k / h, w / 2, h / 2); m.postRotate((if (r == Surface.ROTATION_90) -90f else 90f), w / 2, h / 2) }
        else m.postScale(pw * k / w, ph * k / h, w / 2, h / 2)
        view.setTransform(m)
    }

    /** one photo: the JPEG and how far it still has to be turned */
    fun shoot(done: (ByteArray, Float) -> Unit) {
        val d = device ?: return; val cs = session ?: return; val r = reader ?: return
        var got = false
        r.setOnImageAvailableListener({ x ->
            val img = try { x.acquireLatestImage() } catch (_: RuntimeException) { null } ?: return@setOnImageAvailableListener
            val bytes = img.use { i -> i.planes[0].buffer.let { b -> ByteArray(b.remaining()).also(b::get) } }
            if (!got && !closed) { got = true; close(); done(bytes, turn.toFloat()) }
        }, main)
        try {
            cs.capture(d.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE).apply { addTarget(r.surface); focus(); set(CaptureRequest.JPEG_QUALITY, 92.toByte()); set(CaptureRequest.JPEG_ORIENTATION, 0) }.build(),
                object : CameraCaptureSession.CaptureCallback() { override fun onCaptureFailed(a: CameraCaptureSession, b: CaptureRequest, f: CaptureFailure) = fail("The photo didn't work") }, main)
            main.postDelayed({ if (!got) fail("The photo didn't work") }, 6_000L)
        } catch (e: Exception) { fail("The photo didn't work") }
    }

    fun close() {
        if (closed) return
        closed = true; main.removeCallbacks(slow)
        try { session?.close() } catch (_: RuntimeException) {}
        try { device?.close() } catch (_: RuntimeException) {}
        try { reader?.close() } catch (_: RuntimeException) {}
        surface?.release(); session = null; device = null; reader = null; surface = null
    }
}
