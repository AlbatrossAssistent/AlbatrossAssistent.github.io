package io.github.albatrossassistent.shortcuts

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.media.RingtoneManager
import org.json.JSONArray
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.pow
import kotlin.math.sin

/** Ringtones and alarm tones of the app: wood, metal and water, worked out here. They go round without a gap. Calm on purpose: none sounds like Gluco's alarm. */
object Rings {
    const val RATE = 22050
    /** what an instrument vibrates at: times the note, loudness, seconds until it has faded; and how much of the touch is heard */
    private class Kind(val touch: Double, vararg val modes: Triple<Double, Double, Double>)
    private val MARIMBA = Kind(.35, Triple(1.0, 1.0, .5), Triple(3.93, .28, .12), Triple(9.2, .08, .05))
    private val KALIMBA = Kind(.25, Triple(1.0, 1.0, .9), Triple(2.0, .1, .5), Triple(5.4, .16, .12))
    private val COMB = Kind(.12, Triple(1.0, 1.0, 1.1), Triple(6.27, .14, .25), Triple(2.0, .18, .6))
    private val BELL = Kind(.08, Triple(.5, .45, 2.4), Triple(1.0, 1.0, 1.7), Triple(1.2, .5, 1.2), Triple(1.5, .25, .9), Triple(2.0, .5, .8), Triple(2.67, .22, .5))
    private val BOWL = Kind(.03, Triple(1.0, 1.0, 3.2), Triple(1.004, .7, 3.0), Triple(2.71, .35, 1.9), Triple(5.1, .12, .9))
    private val GONG = Kind(.3, Triple(1.0, 1.0, .35), Triple(2.1, .5, .22), Triple(3.3, .3, .14), Triple(4.7, .15, .08))

    /** beat: seconds from one entry to the next; "-" is a rest; notes that sound together are joined with "+" */
    private class Tune(val kind: Kind, val beat: Double, val notes: String)
    private val TUNES = mapOf(
        "marimba" to Tune(MARIMBA, .25, "g4 c5 e5 g5 - e5 c5 - a4 c5 f5 a5 - f5 c5 - g4 b4 d5 g5 - d5 b4 - c5+e5 - g4 - c5 - - -"),
        "kalimba" to Tune(KALIMBA, .3, "c5 - g5 e5 a5 - g5 - e5 - c5 d5 e5 - - - a4 - e5 c5 d5 - c5 - g4 - c5+e5 - - - - -"),
        "musicbox" to Tune(COMB, .28, "e6 - g6 c7 b6 - g6 - a6 - f6 a6 g6 - - - e6 - f6 g6 d6 - e6 - c6+e6 - - - - - - -"),
        "bells" to Tune(BELL, .62, "e5 c5 d5 g4 - - g4 d5 e5 c5 - - - - -"),
        "bowl" to Tune(BOWL, 1.5, "c4 - g4 - e4 - -"),
        "phone" to Tune(GONG, .045, "b5 f6 ".repeat(13) + "- ".repeat(64)))
    private val ALL = TUNES.keys + "waves"
    fun has(k: String) = k in ALL
    fun kinds() = ALL

    private fun hz(n: String): Double { val at = mapOf('c' to -9, 'd' to -7, 'e' to -5, 'f' to -4, 'g' to -2, 'a' to 0, 'b' to 2).getValue(n[0]); return 440 * 2.0.pow((at + 12 * (n.last() - '4')) / 12.0) }

    /** one round of it. What still rings at the end goes on at the beginning, so that the next round follows without a gap */
    fun pcm(k: String): ShortArray {
        val r = java.util.Random(7); val out: DoubleArray
        if (k == "waves") {
            out = DoubleArray(12 * RATE); var low = 0.0; var deep = 0.0
            for (i in -RATE until out.size) { val x = i.toDouble() / out.size; fun wave(at: Double, n: Int) = ((1 - cos(2 * PI * n * (x + at))) / 2).pow(2.2)
                val a = wave(.0, 2); val b = wave(.27, 1); val w = r.nextGaussian(); val f = .05 + .3 * a + .12 * b; low += f * (w - low); deep += .02 * (w - deep)
                if (i >= 0) out[i] = low * (.06 + .5 * a + .3 * b) + deep * .9 * (.4 + a) }
        } else {
            val t = TUNES.getValue(k); val l = t.notes.trim().split(" "); out = DoubleArray((l.size * t.beat * RATE).toInt())
            for ((i, e) in l.withIndex()) if (e != "-") for (n in e.split("+")) {
                val from = ((i * t.beat + r.nextDouble() * minOf(.008, t.beat * .05)) * RATE).toInt(); val base = hz(n); val v = .8 + .25 * r.nextDouble()
                for ((m, loud, long) in t.kind.modes) { val f = base * m; if (f > RATE * .42) continue; val fade = long * (523 / base).pow(.5); val w = 2 * PI * f / RATE; val a = v * loud
                    for (j in 0 until minOf((fade * 6.5 * RATE).toInt(), out.size)) out[(from + j) % out.size] += sin(w * j) * a * exp(-j / (fade * RATE)) * minOf(1.0, j / 30.0) }
                var y = 0.0; for (j in 0 until RATE / 60) { y += .35 * (r.nextDouble() * 2 - 1 - y); out[(from + j) % out.size] += y * v * t.kind.touch * exp(-j / (.003 * RATE)) * minOf(1.0, j / 12.0) }
            }
            // a little of the room: three quiet echoes, going round like the tune
            val dry = out.copyOf(); for ((s, g) in listOf(.031 to .16, .047 to .12, .083 to .08)) { val d = (s * RATE).toInt(); for (i in out.indices) out[i] += g * dry[(i - d + out.size) % out.size] }
        }
        val g = .8 / maxOf(1e-6, out.maxOf { abs(it) }); return ShortArray(out.size) { (out[it] * g * 32000).toInt().toShort() }
    }
    /** ready to play, round and round */
    fun track(k: String, usage: Int): AudioTrack {
        val d = pcm(k); val t = AudioTrack.Builder().setAudioAttributes(AudioAttributes.Builder().setUsage(usage).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()).setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).setBufferSizeInBytes(d.size * 2).setTransferMode(AudioTrack.MODE_STATIC).build()
        try { t.write(d, 0, d.size); t.setLoopPoints(0, d.size, -1) } catch (e: Exception) { t.release(); throw e }; return t
    }

    /** every tone that is on the phone, by kind */
    fun phone(c: Context): JSONArray {
        val out = JSONArray(); val seen = HashSet<String>()
        for ((type, name) in listOf(RingtoneManager.TYPE_ALARM to "alarm", RingtoneManager.TYPE_RINGTONE to "ringtone", RingtoneManager.TYPE_NOTIFICATION to "notification")) runCatching {
            val m = RingtoneManager(c); m.setType(type); val l = m.cursor
            while (l.moveToNext() && out.length() < 600) { val u = m.getRingtoneUri(l.position).toString(); if (seen.add(u)) out.put(JSONObject().put("id", u).put("name", l.getString(RingtoneManager.TITLE_COLUMN_INDEX)).put("kind", name)) } }
        return out
    }
}
