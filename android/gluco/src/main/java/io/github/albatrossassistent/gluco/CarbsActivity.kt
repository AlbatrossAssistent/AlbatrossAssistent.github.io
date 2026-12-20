package io.github.albatrossassistent.gluco

import io.github.albatrossassistent.app.R
import android.app.Activity
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.ExifInterface
import android.os.Bundle
import android.provider.MediaStore
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.core.content.FileProvider
import java.io.ByteArrayOutputStream
import java.io.File

/**
 * Carbs from a photo, opened by the button CamapsScreen shows on CamAPS's meal screen: the camera, then what the AI saw
 * (Carbs.analyse): each food with its estimated weight and carbs, which the patient can correct, and the total. Only
 * "Enter … g in CamAPS" types the total into CamAPS's carb field (CamapsScreen.fill); CamAPS's own buttons stay the patient's.
 */
class CarbsActivity : Activity() {
    private val photo by lazy { File(cacheDir, "carbs").apply { mkdirs() }.let { File(it, "meal.jpg") } }
    private var b64 = ""          // small: an older PC host takes at most 60 KB
    private var big = ""          // sharp: about 1600 px, for the PC and the cloud
    private var dark = true
    private lateinit var body: LinearLayout
    private val fg get() = if (dark) Color.WHITE else Color.BLACK
    private val dim get() = if (dark) 0xFFAAAAAA.toInt() else 0xFF555555.toInt()
    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        dark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
        val bg = if (dark) Color.BLACK else Color.WHITE
        window.statusBarColor = bg; window.navigationBarColor = bg
        body = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(20), dp(24), dp(20), dp(24)) }
        setContentView(ScrollView(this).apply { setBackgroundColor(bg); fitsSystemWindows = true; addView(body) })
        if (saved == null) takePhoto() else show("Take a photo of your meal", null)
    }

    // Gluco declares the camera permission (for its own scanner), so Android opens the camera app only once it is allowed
    override fun onRequestPermissionsResult(code: Int, perms: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, perms, results)
        if (code != 2) return
        if (checkSelfPermission(android.Manifest.permission.CAMERA) == android.content.pm.PackageManager.PERMISSION_GRANTED) takePhoto()
        else show("Allow the camera for Gluco to take a photo of your meal (Android settings → Apps → Gluco → Permissions)", null)
    }

    private fun takePhoto() {
        if (checkSelfPermission(android.Manifest.permission.CAMERA) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(android.Manifest.permission.CAMERA), 2); return
        }
        val uri = FileProvider.getUriForFile(this, "$packageName.photos", photo)
        val i = Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri)
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        try { startActivityForResult(i, 1) } catch (e: Exception) { show("No camera app found", null) }
    }

    override fun onActivityResult(code: Int, result: Int, data: Intent?) {
        if (code != 1) return
        if (result != RESULT_OK || !photo.exists()) { if (b64.isEmpty()) finish(); return }
        val pic = try { load() } catch (e: Exception) { show("Couldn't read the photo: " + (e.message ?: ""), null); return }
        ask(pic, "")
    }

    // the photo, upright and small enough for Gluco's link to the PC (it carries at most 64 KB): about 60 KB of base64
    private fun load(): Bitmap {
        val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(photo.path, o)
        var sample = 1; while (maxOf(o.outWidth, o.outHeight) / (sample * 2) >= 1024) sample *= 2
        var bmp = BitmapFactory.decodeFile(photo.path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: throw Exception("empty")
        val turn = when (ExifInterface(photo.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f; ExifInterface.ORIENTATION_ROTATE_180 -> 180f; ExifInterface.ORIENTATION_ROTATE_270 -> 270f; else -> 0f }
        var side = 896
        while (true) {
            val k = side.toFloat() / maxOf(bmp.width, bmp.height)
            val m = Matrix().apply { if (k < 1f) postScale(k, k); postRotate(turn) }
            val small = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
            for (q in intArrayOf(75, 60, 45)) {
                val out = ByteArrayOutputStream(); small.compress(Bitmap.CompressFormat.JPEG, q, out)
                val s = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                if (s.length <= 60_000) { b64 = s; big = sharp(bmp, turn); photo.delete(); return small }
            }
            side = side * 3 / 4
        }
    }

    // the sharp copy: 1600 px on the long side (food is recognised by its texture), at most about 450 KB of base64
    private fun sharp(bmp: Bitmap, turn: Float): String {
        var side = 1600
        while (true) {
            val k = side.toFloat() / maxOf(bmp.width, bmp.height)
            val m = Matrix().apply { if (k < 1f) postScale(k, k); postRotate(turn) }
            val pic = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, m, true)
            for (q in intArrayOf(85, 75)) {
                val out = ByteArrayOutputStream(); pic.compress(Bitmap.CompressFormat.JPEG, q, out)
                val s = Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                if (s.length <= 450_000 || side <= 896) return s
            }
            side = side * 3 / 4
        }
    }

    // back to CamAPS (its screen as it was, with the meal form): Gluco's own screen must not come up instead, or nothing can be typed
    private fun backToCamaps() {
        for (pkg in getString(R.string.camaps_packages).split(',')) {
            val i = packageManager.getLaunchIntentForPackage(pkg) ?: continue
            try { startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); break } catch (_: Exception) {}
        }
        finish()
    }

    private fun ask(pic: Bitmap?, note: String, only: String? = null) {
        show("Looking at your meal…", pic)
        Thread {
            try {
                val r = Carbs.analyse(this, b64, big.ifEmpty { b64 }, note, only) { msg -> runOnUiThread { status?.text = msg } }
                runOnUiThread { results(r, pic) }
            } catch (e: Exception) { runOnUiThread { show("Couldn't estimate: " + (e.message ?: ""), pic, failed = true) } }
        }.start()
    }

    private var status: TextView? = null
    private fun text(t: String, size: Float = 16f, color: Int = fg, bold: Boolean = false) = TextView(this).apply {
        text = t; textSize = size; setTextColor(color); if (bold) typeface = Typeface.DEFAULT_BOLD; setPadding(0, dp(4), 0, dp(4)) }
    private fun button(t: String, primary: Boolean = false, go: () -> Unit) = Button(this).apply {
        text = t; isAllCaps = false; textSize = 16f
        background = GradientDrawable().apply { cornerRadius = dp(22).toFloat()
            if (primary) setColor(0xFF2E7D4F.toInt()) else { setColor(Color.TRANSPARENT); setStroke(dp(1), dim) } }
        setTextColor(if (primary) Color.WHITE else fg)
        setOnClickListener { go() }
        layoutParams = LinearLayout.LayoutParams(-1, dp(48)).apply { topMargin = dp(10) }
    }
    private fun picture(pic: Bitmap?) { if (pic != null) body.addView(ImageView(this).apply { setImageBitmap(pic); adjustViewBounds = true
        layoutParams = LinearLayout.LayoutParams(-1, -2).apply { bottomMargin = dp(8) } }) }

    private fun show(msg: String, pic: Bitmap?, failed: Boolean = false) {
        body.removeAllViews()
        body.addView(text("Carbs from a photo", 22f, bold = true))
        picture(pic)
        status = text(msg, 16f, if (failed) 0xFFE57373.toInt() else fg).also { body.addView(it) }
        if (failed && b64.isNotEmpty()) body.addView(button("Try again", true) { ask(pic, "") })
        if (failed || b64.isEmpty()) body.addView(button("Take another photo") { takePhoto() })
        body.addView(button("Cancel") { backToCamaps() })
    }

    private fun results(r: Carbs.Result, pic: Bitmap?) {
        body.removeAllViews()
        body.addView(text("Carbs from a photo", 22f, bold = true))
        picture(pic)
        body.addView(text("Estimated by " + r.by + ". Correct anything that's off:", 14f, dim))
        val total = text("", 20f, bold = true)
        val enter = button("", true) {}
        fun sum() = r.items.sumOf { it.carbs }
        fun refresh() { total.text = "Total: ${sum()} g carbs"; enter.text = "Enter ${sum()} g in CamAPS"; enter.isEnabled = sum() in 1..500 }
        for (item in r.items) {
            val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL; setPadding(0, dp(6), 0, dp(6)) }
            row.addView(LinearLayout(this).apply { orientation = LinearLayout.VERTICAL
                addView(text(item.food, 16f)); addView(text("about ${item.grams} g", 13f, dim))
                layoutParams = LinearLayout.LayoutParams(0, -2, 1f) })
            row.addView(EditText(this).apply {
                setText(item.carbs.toString()); inputType = InputType.TYPE_CLASS_NUMBER; setTextColor(fg); gravity = Gravity.END; textSize = 18f
                layoutParams = LinearLayout.LayoutParams(dp(80), -2)
                addTextChangedListener(object : TextWatcher {
                    override fun afterTextChanged(s: Editable?) { item.carbs = s?.toString()?.toIntOrNull()?.coerceIn(0, 500) ?: 0; refresh() }
                    override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                    override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                })
            })
            row.addView(text(" g", 16f, dim))
            body.addView(row)
        }
        body.addView(total)
        if (r.notes.isNotEmpty()) body.addView(text(r.notes, 14f, dim))
        body.addView(text("This is an estimate from a photo. Check the grams in CamAPS before it gives insulin.", 14f, 0xFFFFB74D.toInt()))
        enter.setOnClickListener {
            CamapsScreen.fillCarbs(this, sum())
            backToCamaps()
        }
        body.addView(enter)
        refresh()
        // a hint for the AI (e.g. "250 g cooked pasta", "diet cola"), then ask again
        val hint = EditText(this).apply { hint = "Tell the AI more (optional), e.g. “diet cola”"; setTextColor(fg); setHintTextColor(dim); textSize = 15f
            layoutParams = LinearLayout.LayoutParams(-1, -2).apply { topMargin = dp(14) } }
        body.addView(hint)
        body.addView(button("Ask again") { ask(pic, hint.text.toString().trim()) })
        // a second opinion from another AI (with the hint too)
        if (!r.by.startsWith("Gemini") && Carbs.hasGemini(this)) body.addView(button("Ask Gemini instead") { ask(pic, hint.text.toString().trim(), "gemini") })
        if (!r.by.startsWith("Claude") && Carbs.hasClaude(this)) body.addView(button("Ask Claude instead") { ask(pic, hint.text.toString().trim(), "claude") })
        if (!r.by.startsWith("PC") && Carbs.hasPc(this)) body.addView(button("Ask your PC instead") { ask(pic, hint.text.toString().trim(), "pc") })
        body.addView(button("Take another photo") { takePhoto() })
        body.addView(button("Cancel") { backToCamaps() })
    }
}
