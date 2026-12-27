package io.github.albatrossassistent.ski

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.min
import kotlin.math.sin

/**
 * Short tunes made on the phone, no sound files: one when the day begins (low, low, high, middle), a fanfare for a new top speed. They
 * play like a navigation voice: over the music and in the headphones. The "sounds" setting switches them off.
 */
object Sound {
    private const val RATE = 22050
    /** notes: frequency in Hz (0: silence) and milliseconds */
    val START = listOf(392.0 to 150, 392.0 to 150, 783.99 to 230, 587.33 to 420)
    /** a new top speed: a short message tone (the default), or the fanfare ("tone" setting) */
    val MESSAGE = listOf(783.99 to 100, 1046.5 to 100, 1318.51 to 340)
    fun top(c: Context) = if (Days.prefs(c).getString("tone", "") == "fanfare") TOP else MESSAGE
    val TOP = listOf(523.25 to 120, 659.25 to 120, 783.99 to 120, 1046.5 to 200, 0.0 to 70, 783.99 to 120, 1046.5 to 650)
    fun on(c: Context) = Days.prefs(c).getString("sounds", "") != "0"
    /** the samples: a soft bell (a sine and two overtones) that fades, without clicks at the ends */
    fun pcm(notes: List<Pair<Double, Int>>): ShortArray {
        val o = ShortArray(notes.sumOf { it.second * RATE / 1000 }); var at = 0
        for ((f, ms) in notes) {
            val len = ms * RATE / 1000
            if (f > 0) for (i in 0 until len) {
                val t = i.toDouble() / RATE; val env = min(1.0, i / (RATE * .008)) * min(1.0, (len - i) / (RATE * .012)) * exp(-2.6 * t / (ms / 1000.0))
                val s = sin(2 * PI * f * t) * .74 + sin(4 * PI * f * t) * .2 + sin(6 * PI * f * t) * .06
                o[at + i] = (s * env * .55 * Short.MAX_VALUE).toInt().toShort()
            }
            at += len
        }
        return o
    }
    /** test: plays also with the sounds switched off */
    fun play(c: Context, notes: List<Pair<Double, Int>>, test: Boolean = false) {
        if (!test && !on(c)) return
        Thread { runCatching {
            val d = pcm(notes)
            val t = AudioTrack.Builder().setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                .setAudioFormat(AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setBufferSizeInBytes(d.size * 2).setTransferMode(AudioTrack.MODE_STATIC).build()
            try { t.write(d, 0, d.size); t.play(); Thread.sleep(d.size * 1000L / RATE + 150) } finally { t.release() }
        } }.start()
    }
}
