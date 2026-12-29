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
    /** one tone: when it begins, how high at the start and end, how long, how loud, how quickly it dies away */
    private class Note(val at: Double, val from: Double, val to: Double, val secs: Double, val loud: Double = .5, val fade: Double = 5.0)
    private val ALL: Map<String, List<Note>> = mapOf(
        "tap" to listOf(Note(.0, 1400.0, 900.0, .035, .35)), "pop" to listOf(Note(.0, 420.0, 900.0, .09, .5)), "drop" to listOf(Note(.0, 1300.0, 480.0, .16, .45)),
        "coin" to listOf(Note(.0, 988.0, 988.0, .08, .4), Note(.07, 1319.0, 1319.0, .32, .4)), "chime" to listOf(Note(.0, 784.0, 784.0, .5, .3), Note(.12, 988.0, 988.0, .5, .3), Note(.24, 1175.0, 1175.0, .6, .3)),
        "whoosh" to listOf(Note(.0, 180.0, 760.0, .28, .3, 2.0)), "done" to listOf(Note(.0, 660.0, 660.0, .1, .35), Note(.09, 990.0, 990.0, .26, .35)), "fail" to listOf(Note(.0, 330.0, 310.0, .14, .45), Note(.15, 247.0, 220.0, .3, .45)))
    fun has(k: String) = k in ALL
    fun kinds() = ALL.keys
    fun pcm(k: String): ShortArray { val l = ALL.getValue(k); val out = DoubleArray((l.maxOf { it.at + it.secs } * RATE).toInt() + 1)
        for (n in l) { var turn = 0.0; val len = (n.secs * RATE).toInt(); val from = (n.at * RATE).toInt(); for (i in 0 until len) { val x = i.toDouble() / len; turn += 2 * PI * (n.from + (n.to - n.from) * x) / RATE
            val edge = minOf(1.0, i / 60.0, (len - i) / 120.0); if (from + i < out.size) out[from + i] += (sin(turn) + .22 * sin(2 * turn)) * n.loud * edge * exp(-n.fade * x * .6) } }
        return ShortArray(out.size) { (out[it].coerceIn(-1.0, 1.0) * 26000).toInt().toShort() } }
    private fun play(k: String, usage: Int) = Engine.soon { val d = pcm(k); val t = AudioTrack.Builder().setAudioAttributes(AudioAttributes.Builder().setUsage(usage).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()).setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).setBufferSizeInBytes(d.size * 2).setTransferMode(AudioTrack.MODE_STATIC).build()
        try { t.write(d, 0, d.size); t.play(); Thread.sleep(d.size * 1000L / RATE + 120) } finally { t.release() } }
    /** the step "Play a sound" */
    fun step(k: String) = play(k, AudioAttributes.USAGE_MEDIA)
    /** the app itself, pop-ups and buttons: not when it is switched off or the phone is silent, and never into a ringing alarm */
    fun ui(c: Context, k: String) { if (!has(k) || Store.db.optString("sounds") == "off") return; if (c.getSystemService(AudioManager::class.java).ringerMode != AudioManager.RINGER_MODE_NORMAL || Notes.rings() || States.sounds() || Phone.live("glucose_alarm") == "true") return; play(k, AudioAttributes.USAGE_ASSISTANCE_SONIFICATION) }
}
