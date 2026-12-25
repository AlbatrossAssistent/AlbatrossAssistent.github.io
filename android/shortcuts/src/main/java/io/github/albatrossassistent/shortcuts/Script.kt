package io.github.albatrossassistent.shortcuts

import android.annotation.SuppressLint
import android.app.Application
import android.app.Service
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Message
import android.os.Messenger
import android.os.Process
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * The step "Script": JavaScript that works with the variables, get("name") and set("name", value), and returns an answer. It runs in a
 * process of its own without internet, files or anything of the phone, so a script that never ends can be ended without harm.
 */
object Script {
    private const val SECS = 15L
    fun run(c: Context, code: String, run: Run, save: String) {
        if (code.isBlank()) throw Problem("The script is empty")
        // only what the script names is handed over
        val v = JSONObject(); var size = 0; for (n in Regex("[A-Za-z_]\\w*").findAll(code).map { it.value }.distinct().take(400)) { val x = run.get(n) ?: continue; size += x.length; if (size > 200_000) throw Problem("Too much text for a script"); v.put(n, x) }
        val l = CountDownLatch(1); var out: String? = null; var gone = false
        val back = Messenger(object : Handler(Looper.getMainLooper()) { override fun handleMessage(m: Message) { out = m.data.getString("r"); l.countDown() } })
        val con = object : ServiceConnection {
            override fun onServiceConnected(n: ComponentName?, b: IBinder?) { runCatching { Messenger(b).send(Message.obtain().apply { data = Bundle().apply { putString("code", wrap(code, v)) }; replyTo = back }) } }
            override fun onServiceDisconnected(n: ComponentName?) { gone = true; l.countDown() }
        }
        synchronized(this) {                                                               // one after the other: the end of one ends the whole process
            if (!c.bindService(Intent(c, ScriptService::class.java), con, Context.BIND_AUTO_CREATE)) throw Problem("The script couldn't be started")
            try { val end = System.currentTimeMillis() + (SECS + 10) * 1000; while (!l.await(200, TimeUnit.MILLISECONDS)) { if (run.stopped) throw Stopped(); if (System.currentTimeMillis() > end) { gone = true; break } } } finally { runCatching { c.unbindService(con) } }
        }
        if (gone || out == null) throw Problem("The script took too long")
        val j = runCatching { JSONObject(JSONTokener(out).nextValue() as String) }.getOrNull() ?: throw Problem("The script gave no answer")
        j.optString("e").let { if (it.isNotEmpty()) throw Problem("Script: $it") }
        j.optJSONObject("o")?.let { o -> for (k in o.keys()) run.put(k, o.optString(k).take(200_000)) }; run.put(save.ifEmpty { "answer" }, j.optString("r"))
    }
    private fun wrap(code: String, v: JSONObject) = "(function(){const V=$v,O={},get=(n)=>n in O?O[n]:n in V?V[n]:\"\",set=(n,x)=>{O[String(n)]=x==null?\"\":typeof x===\"object\"?JSON.stringify(x):String(x)};try{const r=new Function(\"get\",\"set\",${JSONArray(listOf(code)).toString().let { it.substring(1, it.length - 1) }})(get,set);return JSON.stringify({r:r==null?\"\":typeof r===\"object\"?JSON.stringify(r):String(r),o:O})}catch(x){return JSON.stringify({e:String(x)})}})()".replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")

    internal const val LIMIT = SECS * 1000
}

class ScriptService : Service() {
    private val ui = Handler(Looper.getMainLooper())
    override fun onBind(i: Intent?): IBinder = Messenger(object : Handler(Looper.getMainLooper()) { override fun handleMessage(m: Message) { go(m.data.getString("code") ?: "", m.replyTo) } }).binder
    override fun onUnbind(i: Intent?): Boolean { ui.post { Process.killProcess(Process.myPid()) }; return false }
    @SuppressLint("SetJavaScriptEnabled") private fun go(code: String, to: Messenger) {
        Thread { Thread.sleep(Script.LIMIT); Process.killProcess(Process.myPid()) }.apply { isDaemon = true }.start()
        if (Build.VERSION.SDK_INT >= 28) runCatching { WebView.setDataDirectorySuffix("script") }
        val w = WebView(this); w.settings.javaScriptEnabled = true; w.settings.blockNetworkLoads = true; w.settings.allowFileAccess = false; w.settings.allowContentAccess = false; var begun = false
        w.webViewClient = object : WebViewClient() { override fun onPageFinished(v: WebView, u: String?) { if (begun) return; begun = true; v.evaluateJavascript(code) { r -> runCatching { to.send(Message.obtain().apply { data = Bundle().apply { putString("r", r) } }) } } } }
        w.loadDataWithBaseURL(null, "<!DOCTYPE html><title>script</title>", "text/html", "utf-8", null)
    }
    companion object {
        fun here(): Boolean = (if (Build.VERSION.SDK_INT >= 28) Application.getProcessName() else runCatching { java.io.File("/proc/self/cmdline").readText().trim('\u0000', ' ') }.getOrDefault("")).endsWith(":script")
    }
}
