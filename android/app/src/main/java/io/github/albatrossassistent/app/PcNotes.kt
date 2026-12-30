package io.github.albatrossassistent.app

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import java.util.Base64
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

// Messages from the PC (host/phonenote.js), also with Moonbase closed: about every 15 minutes Android lets this look into the PC's
// mailbox on the server (later while the phone lies still for long). The messages are encrypted with a key made from the PC's secret
// link, which the page handed over with the rules (Store). Each one is shown once, then the PC is told that it arrived.
object PcNotes {
    private const val JOB = 7811
    private const val CH = "pc_notes"
    private const val EVERY = 15 * 60_000L
    private fun prefs(c: Context) = c.getSharedPreferences("pcnotes", Context.MODE_PRIVATE)
    private fun link(c: Context) = Store.rules(c).optString("hook").takeIf { it.startsWith("https://") && it.contains("/hook/") }

    fun start(c: Context) {
        try {
            val jobs = c.getSystemService(JobScheduler::class.java)
            if (link(c) == null) { jobs.cancel(JOB); return }
            if (jobs.getPendingJob(JOB) != null) return
            jobs.schedule(JobInfo.Builder(JOB, ComponentName(c, PcNotesJob::class.java)).setPeriodic(EVERY).setPersisted(true).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).build())
        } catch (_: Exception) {}
    }
    fun soon(c: Context) { val x = c.applicationContext; Thread { try { check(x) } catch (_: Exception) {} }.start() }

    private fun sha(t: String) = MessageDigest.getInstance("SHA-256").digest(t.toByteArray())
    fun box(link: String) = sha("albatross-notes-id:$link").joinToString("") { "%02x".format(it.toInt() and 0xff) }.take(40)
    fun open(link: String, data: String): String {
        val (iv, sealed) = data.split(".", limit = 2).map { Base64.getDecoder().decode(it) }
        val ci = Cipher.getInstance("AES/GCM/NoPadding")
        ci.init(Cipher.DECRYPT_MODE, SecretKeySpec(sha("albatross-notes-key:$link"), "AES"), GCMParameterSpec(128, iv))
        return String(ci.doFinal(sealed))
    }
    private fun call(u: String, post: Boolean = false): String? {
        val h = URL(u).openConnection() as HttpURLConnection
        try {
            h.connectTimeout = 20000; h.readTimeout = 60000; h.instanceFollowRedirects = false       // the server may have to wake up first
            if (post) { h.requestMethod = "POST"; h.doOutput = true; h.outputStream.use { it.write("{}".toByteArray()) } }
            return if (h.responseCode == 200) h.inputStream.bufferedReader().use { it.readText() } else null
        } finally { h.disconnect() }
    }

    @Synchronized fun check(c: Context) {
        val link = link(c) ?: return
        val nm = c.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CH) == null) nm.createNotificationChannel(NotificationChannel(CH, "Messages from your PC", NotificationManager.IMPORTANCE_HIGH).apply { description = "For example when a long job on the PC is done" })
        // not allowed to show anything: leave them waiting, so the PC doesn't believe they arrived
        if (!nm.areNotificationsEnabled() || nm.getNotificationChannel(CH)?.importance == NotificationManager.IMPORTANCE_NONE) return
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val raw = call(link.substringBefore("/hook/") + "/box/" + box(link)) ?: return
        val notes = JSONObject(open(link, JSONObject(raw).getString("data"))).optJSONArray("notes") ?: return
        val had = JSONArray(prefs(c).getString("seen", "[]")).let { a -> (0 until a.length()).map { a.getString(it) } }.toMutableList()
        for (i in 0 until notes.length()) {
            val n = notes.getJSONObject(i); val id = n.optString("id")
            if (!Regex("[a-f0-9]{16}").matches(id)) continue
            if (id !in had) {
                val open = PendingIntent.getActivity(c, id.hashCode(), Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                val text = n.optString("text").take(500)
                try {
                    NotificationManagerCompat.from(c).notify(id.hashCode(), NotificationCompat.Builder(c, CH).setSmallIcon(R.drawable.ic_stat).setContentTitle(n.optString("title").take(80)).setContentText(text)
                        .setStyle(NotificationCompat.BigTextStyle().bigText(text)).setWhen(n.optLong("at")).setShowWhen(true).setAutoCancel(true).setContentIntent(open).build())
                } catch (_: SecurityException) { return }
                had.add(id); prefs(c).edit().putString("seen", JSONArray(had.takeLast(60)).toString()).apply()
            }
            try { call("$link/seen/$id", post = true) } catch (_: Exception) {}       // the PC may be off by now: shown once all the same
        }
    }
}

class PcNotesJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        Thread { try { PcNotes.check(applicationContext) } catch (_: Exception) {} finally { jobFinished(params, false) } }.start()
        return true
    }
    override fun onStopJob(params: JobParameters) = false
}
