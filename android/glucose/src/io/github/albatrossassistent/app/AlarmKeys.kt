package io.github.albatrossassistent.app

import android.content.Context
import android.media.VolumeProvider
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper

// The volume buttons while an alarm sounds. The alarm page only hears them while it is in front, and Gluco's service only when it
// is switched on. So the sound itself takes them, like a music player does: that works in every app and with the screen off.
// Only while it sounds (and a moment after, for the pause between two rings): otherwise the buttons stay the phone's own.
object AlarmKeys {
    private val main = Handler(Looper.getMainLooper())
    private var session: MediaSession? = null
    private val over = Runnable { end() }

    fun sounding(context: Context) { val c = context.applicationContext; main.post { main.removeCallbacks(over); if (session == null) begin(c) } }
    fun quiet() { main.post { main.removeCallbacks(over); main.postDelayed(over, 1500) } }
    /** the alarm was stopped: the buttons are the phone's own again at once */
    fun stopped() { main.post { main.removeCallbacks(over); end() } }

    private fun begin(c: Context) {
        if (!Glucose.keysStop(c)) return
        session = runCatching {
            MediaSession(c, "glucose-alarm").apply {
                setPlaybackState(PlaybackState.Builder().setState(PlaybackState.STATE_PLAYING, 0, 1f).build())
                setPlaybackToRemote(object : VolumeProvider(VOLUME_CONTROL_RELATIVE, 2, 1) {
                    override fun onAdjustVolume(direction: Int) { if (direction != 0) Glucose.volumeShortcut(c, direction < 0) }
                })
                setCallback(object : MediaSession.Callback() {}, main)      // without one Android drops the volume presses
                isActive = true
            }
        }.getOrNull()
    }
    private fun end() { session?.let { s -> runCatching { s.isActive = false; s.release() } }; session = null }
}
