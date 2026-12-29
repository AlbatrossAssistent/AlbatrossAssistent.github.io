package io.github.albatrossassistent.shortcuts

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import kotlin.math.PI
import kotlin.math.exp
import kotlin.math.sin

/** The app's own short sounds, worked out here instead of kept as files. None is longer than a second or sounds like an alarm. */
object Tones {
    const val RATE = 22050
    /** something struck: when, its lowest vibration (Hz), how fast it fades (seconds), how hard, the noise of the contact; metal rings, wood and plastic don't */
    private class Hit(val at: Double, val hz: Double, val fade: Double, val loud: Double = 1.0, val air: Double = .5, val metal: Boolean = false, val rise: Double = 0.0)
    private val ALL: Map<String, List<Hit>> = mapOf(
        "tap" to listOf(Hit(.0, 1500.0, .004, 1.0, .9)), "pop" to listOf(Hit(.0, 420.0, .014, 1.0, .7, rise = 9.0)), "drop" to listOf(Hit(.0, 700.0, .022, 1.0, .15, rise = 14.0)),
        "coin" to listOf(Hit(.0, 2100.0, .03, .7, .4, true), Hit(.075, 2480.0, .075, 1.0, .3, true)), "chime" to listOf(Hit(.0, 780.0, .1, .8, .15, true), Hit(.14, 1010.0, .1, .8, .15, true), Hit(.27, 1190.0, .09, 1.0, .15, true)),
        "whoosh" to emptyList(), "done" to listOf(Hit(.0, 610.0, .012, .65, .4), Hit(.095, 850.0, .017, 1.0, .45)), "fail" to listOf(Hit(.0, 300.0, .02, .9, .5), Hit(.13, 250.0, .026, 1.0, .5)))
    /** what a struck thing vibrates at: times the lowest, loudness, how long; not multiples of each other, so it isn't heard as a note */
    private val WOOD = listOf(Triple(1.0, 1.0, 1.0), Triple(2.57, .55, .6), Triple(4.21, .3, .38), Triple(6.3, .16, .24)); private val METAL = listOf(Triple(1.0, 1.0, 1.0), Triple(2.76, .5, .6), Triple(5.4, .22, .35))
    fun has(k: String) = k in ALL
    fun kinds() = ALL.keys
    /** the samples; every time a little different, as with real things */
    fun pcm(k: String): ShortArray {
        val r = java.util.concurrent.ThreadLocalRandom.current()
        fun off(x: Double, by: Double) = x * (1 + (r.nextDouble() - .5) * 2 * by)
        val hits = ALL.getValue(k)
        val out = DoubleArray(((hits.maxOfOrNull { it.at + maxOf(.03, it.fade * 7.5) } ?: .26) * RATE).toInt())
        if (hits.isEmpty()) { var low = 0.0; var band = 0.0; for (i in out.indices) { val x = i.toDouble() / out.size; val f = 2 * sin(PI * (300 + 1500 * x) / RATE); val hi = r.nextDouble() * 2 - 1 - low - .9 * band; band += f * hi; low += f * band; val e = sin(PI * x); out[i] = band * e * e } }
        for (h in hits) {
            val from = (h.at * RATE).toInt(); val base = off(h.hz, .04); val v = off(h.loud, .1)
            for ((m, loud, long) in if (h.metal) METAL else WOOD) { val f = base * m; val t = h.fade * long; val a = v * loud * (.55 + .9 * r.nextDouble()); if (f > RATE * .42) continue; var turn = 0.0
                for (i in from until out.size) { val s = (i - from).toDouble() / RATE; if (s > t * 8) break; out[i] += sin(turn) * a * exp(-s / t); turn += 2 * PI * minOf(f * (1 + h.rise * s), RATE * .42) / RATE } }
            var y = 0.0; val c = 1 - exp(-2 * PI * minOf(base * 5, RATE * .4) / RATE)
            for (i in from until out.size) { val s = (i - from).toDouble() / RATE; if (s > .012) break; y += c * (r.nextDouble() * 2 - 1 - y); out[i] += y * v * h.air * 1.4 * minOf(1.0, s / .0003) * exp(-s / .0016) }
        }
        for (i in out.indices) out[i] *= minOf(1.0, (out.size - 1 - i) / 90.0)
        val g = (if (k == "tap") .4 else .62) / maxOf(1e-6, out.maxOf { kotlin.math.abs(it) }); return ShortArray(out.size) { (out[it] * g * 32000).toInt().toShort() }
    }
    private fun play(k: String, usage: Int) = Engine.soon { val d = pcm(k); val t = AudioTrack.Builder().setAudioAttributes(AudioAttributes.Builder().setUsage(usage).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()).setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).setBufferSizeInBytes(d.size * 2).setTransferMode(AudioTrack.MODE_STATIC).build()
        try { t.write(d, 0, d.size); t.play(); Thread.sleep(d.size * 1000L / RATE + 120) } finally { t.release() } }
    /** the step "Play a sound" */
    fun step(k: String) = play(k, AudioAttributes.USAGE_MEDIA)
    /** the app itself, pop-ups and buttons: not when it is switched off or the phone is silent, and never into a ringing alarm */
    fun ui(c: Context, k: String) { if (!has(k) || Store.db.optString("sounds") == "off") return; if (c.getSystemService(AudioManager::class.java).ringerMode != AudioManager.RINGER_MODE_NORMAL || Notes.rings() || States.sounds() || Phone.live("glucose_alarm") == "true") return; play(k, AudioAttributes.USAGE_ASSISTANCE_SONIFICATION) }
}
