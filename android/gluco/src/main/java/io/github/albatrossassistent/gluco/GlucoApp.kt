package io.github.albatrossassistent.gluco

import android.app.Application

/** before anything reads a setting: the new Gluco takes over what the old one keeps (Move) */
class GlucoApp : Application() {
    override fun onCreate() {
        try { Move.takeOver(this) } catch (_: Exception) {}
        super.onCreate()
    }
}
