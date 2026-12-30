package io.github.albatrossassistent.gluco

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.util.Base64
import java.io.ByteArrayOutputStream

/** A meal photo, upright, in the two sizes the AIs get: [small] for the link to an older PC (about 60 KB), [big] sharp (1600 px). */
internal class CarbImage(val picture: Bitmap, val small: String, val big: String) {
    companion object {
        fun of(bmp: Bitmap, turn: Float): CarbImage {
            var side = 896
            while (true) {
                val pic = scaled(bmp, turn, side)
                for (q in intArrayOf(75, 60, 45)) { val s = b64(pic, q); if (s.length <= 60_000) return CarbImage(pic, s, sharp(bmp, turn)) }
                side = side * 3 / 4
            }
        }
        /** the camera's own JPEG; [turn]: how far it still has to be turned */
        fun of(jpeg: ByteArray, turn: Float): CarbImage {
            val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size, o)
            var sample = 1; while (maxOf(o.outWidth, o.outHeight) / (sample * 2) >= 1600) sample *= 2
            return of(BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: throw Exception("empty photo"), turn)
        }
        // food is recognised by its texture: 1600 px on the long side, at most about 450 KB of base64
        private fun sharp(bmp: Bitmap, turn: Float): String {
            var side = 1600
            while (true) {
                val pic = scaled(bmp, turn, side)
                for (q in intArrayOf(85, 75)) { val s = b64(pic, q); if (s.length <= 450_000 || side <= 896) return s }
                side = side * 3 / 4
            }
        }
        private fun scaled(bmp: Bitmap, turn: Float, side: Int): Bitmap {
            val k = side.toFloat() / maxOf(bmp.width, bmp.height)
            return Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, Matrix().apply { if (k < 1f) postScale(k, k); postRotate(turn) }, true)
        }
        private fun b64(b: Bitmap, q: Int) = Base64.encodeToString(ByteArrayOutputStream().also { b.compress(Bitmap.CompressFormat.JPEG, q, it) }.toByteArray(), Base64.NO_WRAP)
    }
}
