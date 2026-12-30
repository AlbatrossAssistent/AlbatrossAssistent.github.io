package io.github.albatrossassistent.server

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import java.io.File
import java.net.Inet4Address
import java.net.Inet6Address
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Runs the server in the foreground, keeps the DuckDNS name pointing at this phone and the certificate fresh. */
class ServerService : Service() {
    companion object {
        const val PORT = 48630
        @Volatile var instance: ServerService? = null
        val logLines = ArrayDeque<String>()
        fun log(s: String) {
            val line = SimpleDateFormat("dd.MM. HH:mm", Locale.GERMANY).format(Date()) + "  " + s
            synchronized(logLines) { logLines.addFirst(line); while (logLines.size > 60) logLines.removeLast() }
        }
        fun prefs(c: Context) = c.getSharedPreferences("server", Context.MODE_PRIVATE)
        fun start(c: Context) {
            if (!prefs(c).getBoolean("on", true)) return
            val i = Intent(c, ServerService::class.java)
            if (Build.VERSION.SDK_INT >= 26) c.startForegroundService(i) else c.startService(i)
        }
        /** set up here: it has its certificate */
        fun ready(c: Context) = File(c.filesDir, "cert.pem").exists() && File(c.filesDir, "cert.key").exists()
        /** The Wi-Fi itself, not a VPN on top of it (Tailscale's network says "Wi-Fi" too) */
        private fun wifi(cm: ConnectivityManager) = cm.allNetworks.firstOrNull { n ->
            cm.getNetworkCapabilities(n)?.let { it.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && !it.hasTransport(NetworkCapabilities.TRANSPORT_VPN) } == true
        }
        /** This phone's lasting IPv6 address on Wi-Fi (not a changing privacy one, not a home-only one). */
        fun ipv6(c: Context): String? = runCatching {
            val cm = c.getSystemService(ConnectivityManager::class.java)
            val n = wifi(cm) ?: return null
            cm.getLinkProperties(n)?.linkAddresses?.firstOrNull { la ->
                val a = la.address
                a is Inet6Address && !a.isLinkLocalAddress && !a.isSiteLocalAddress && !a.isLoopbackAddress &&
                    (a.address[0].toInt() and 0xfe) != 0xfc &&
                    (la.flags and android.system.OsConstants.IFA_F_TEMPORARY) == 0 &&
                    (la.flags and android.system.OsConstants.IFA_F_DEPRECATED) == 0
            }?.address?.hostAddress?.substringBefore('%')
        }.getOrNull()
        fun ipv4(c: Context): String? = runCatching {
            val cm = c.getSystemService(ConnectivityManager::class.java)
            val n = wifi(cm) ?: return null
            cm.getLinkProperties(n)?.linkAddresses?.map { it.address }?.firstOrNull { it is Inet4Address }?.hostAddress
        }.getOrNull()
    }

    val hub = Hub(::log)
    private var http: HttpServer? = null
    val listening get() = http?.running == true
    private val jobs = Executors.newScheduledThreadPool(3)
    private var wake: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    @Volatile var status = "Starting"; private set
    @Volatile var certUntil = 0L; private set
    @Volatile private var lastIp = ""
    @Volatile private var lastIpAt = 0L
    @Volatile var busy = false; private set

    private val certFile get() = File(filesDir, "cert.pem")
    private val keyFile get() = File(filesDir, "cert.key")
    private val accountFile get() = File(filesDir, "account.key")
    fun name(): String = prefs(this).getString("duck", "") ?: ""
    private fun token(): String = prefs(this).getString("token", "") ?: ""
    fun url(): String = if (name().isEmpty()) "" else "https://${Duck.host(name())}:$PORT"

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        instance = this
        BuildInfo.version = runCatching { packageManager.getPackageInfo(packageName, 0).versionName ?: "" }.getOrDefault("")
        hub.publicUrl = ::url
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("server", "Moonbase Server", NotificationManager.IMPORTANCE_LOW))
        val n = notification()
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(1, n)
        wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "moonbase:server").apply { acquire() }
        @Suppress("DEPRECATION")
        wifiLock = (applicationContext.getSystemService(WIFI_SERVICE) as WifiManager)
            .createWifiLock(if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF, "moonbase:server")
            .apply { setReferenceCounted(false); acquire() }
        log("Moonbase Server started")
        jobs.execute { listen() }
        jobs.scheduleWithFixedDelay({ runCatching { hub.keepAlive() } }, 30, 30, TimeUnit.SECONDS)
        jobs.scheduleWithFixedDelay({ runCatching { pointName() } }, 5, 60, TimeUnit.SECONDS)
        jobs.scheduleWithFixedDelay({ runCatching { renewIfDue() } }, 60, 6 * 3600L, TimeUnit.SECONDS)
        jobs.scheduleWithFixedDelay({ runCatching { refresh() } }, 10, 60, TimeUnit.SECONDS)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    override fun onDestroy() {
        instance = null
        http?.stop(); http = null
        jobs.shutdownNow()
        runCatching { wake?.release() }; runCatching { wifiLock?.release() }
        log("Moonbase Server stopped")
        super.onDestroy()
    }

    private fun notification(): Notification {
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val pcs = hub.pcs()
        val text = when {
            http?.running != true -> status
            pcs.isEmpty() -> "Running · waiting for a PC"
            else -> "Running · " + pcs.joinToString(", ") + " · " + hub.requests.get() + " requests"
        }
        return Notification.Builder(this, "server").setSmallIcon(R.drawable.ic_server).setContentTitle("Moonbase Server")
            .setContentText(text).setContentIntent(open).setOngoing(true).build()
    }
    private fun refresh() { getSystemService(NotificationManager::class.java).notify(1, notification()) }

    /** Starts (or restarts) listening with the stored certificate. */
    @Synchronized fun listen() {
        http?.stop(); http = null
        if (!certFile.exists() || !keyFile.exists()) { status = if (name().isEmpty()) "Set up the address below" else "Getting the certificate…"; if (name().isNotEmpty()) jobs.execute { obtain() }; refresh(); return }
        try {
            val chain = Keys.chain(certFile.readText())
            certUntil = chain.first().notAfter.time
            val ctx = Keys.ssl(Keys.load(keyFile.readText()).private, chain)
            val s = HttpServer(PORT, ctx.serverSocketFactory, hub::handle, ::log)
            s.start()
            http = s
            status = "Running"
            log("Listening on port $PORT for ${Duck.host(name())}")
        } catch (e: Exception) {
            status = "Couldn't start: ${e.message}"
            log(status)
        }
        refresh()
    }

    /** Points the DuckDNS name at this phone's IPv6 address (when it changed, and twice a day anyway). */
    // checked every minute; DuckDNS is asked only when the address changed, when public DNS shows another one (every 30 minutes),
    // and twice a day anyway
    @Volatile private var dnsCheckedAt = 0L
    @Volatile private var failNotedAt = 0L
    fun pointName(force: Boolean = false) {
        if (name().isEmpty() || token().isEmpty()) return
        val ip = ipv6(this) ?: run { if (force) log("No IPv6 address on Wi-Fi yet: trying again every minute"); return }
        val now = System.currentTimeMillis()
        var stale = false
        if (!force && ip == lastIp && now - dnsCheckedAt > 30 * 60_000L) {
            dnsCheckedAt = now
            stale = runCatching { !Duck.aaaa(name()).contains(ip) }.getOrDefault(false)
        }
        if (!force && !stale && ip == lastIp && now - lastIpAt < 12 * 3600_000L) return
        try {
            if (Duck.setIp(name(), token(), ip)) { lastIp = ip; lastIpAt = now; dnsCheckedAt = now; log("${Duck.host(name())} → $ip") }
            else log("DuckDNS refused the address update: check the name and the token")
        } catch (e: Exception) {
            if (now - failNotedAt > 3600_000L) { failNotedAt = now; log("Couldn't reach DuckDNS (${e.message}): trying again every minute") }
        }
    }

    private fun renewIfDue() {
        if (name().isEmpty() || !certFile.exists()) return
        val chain = runCatching { Keys.chain(certFile.readText()) }.getOrNull() ?: return obtain()
        val c = chain.first()
        val life = c.notAfter.time - c.notBefore.time
        val name = Duck.host(name())
        val forName = runCatching { c.subjectAlternativeNames?.any { it[1] == name } == true }.getOrDefault(false)
        if (!forName || c.notAfter.time - System.currentTimeMillis() < life / 3) obtain()
    }

    /** Gets a certificate from Let's Encrypt for the DuckDNS name, then listens with it. */
    fun obtain() {
        if (busy) return
        val name = name(); val token = token()
        if (name.isEmpty() || token.isEmpty()) return
        busy = true
        status = "Getting the certificate…"; refresh()
        try {
            pointName(true)
            val account = if (accountFile.exists()) Keys.load(accountFile.readText()) else Keys.newPair().also { accountFile.writeText(Keys.save(it)) }
            val host = Duck.host(name)
            log("Asking Let's Encrypt for a certificate for $host")
            val (keys, pem) = Acme(account, ::log).certificate(host,
                setTxt = { txt -> Duck.setTxt(name, token, txt); Duck.waitTxt(name, txt) },
                clearTxt = { Duck.clearTxt(name, token) })
            keyFile.writeText(Keys.save(keys)); certFile.writeText(pem)
            log("Got the certificate")
            lastIp = ""; pointName(true)       // the address once more, after the DNS check's record was cleared
            busy = false
            listen()
        } catch (e: Exception) {
            status = "No certificate yet: ${e.message}"
            log(status)
            refresh()
        } finally { busy = false }
    }

    /** New name or token from the app: forget the old certificate and get one for the new name. */
    fun reconfigure() {
        jobs.execute {
            http?.stop(); http = null
            certFile.delete(); keyFile.delete()
            lastIp = ""
            obtain()
        }
    }
}
