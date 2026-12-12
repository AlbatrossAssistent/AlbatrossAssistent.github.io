package io.github.albatrossassistent.gluco

import android.content.Context
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * The map pictures for the place of an own alarm. The page asks for https://tile.openstreetmap.org/z/x/y.png; the app fetches
 * it itself, with its own name as the User-Agent (as OpenStreetMap's tile rules ask) and keeps each picture a week in its
 * cache, so the same piece of map is fetched once. Only the map pieces around what is looked at are asked for; nothing else
 * (no position, no alarm) is sent.
 */
internal object MapTiles {
    private val path = Regex("""^/(\d{1,2})/(\d{1,7})/(\d{1,7})\.png$""")
    private const val KEEP = 7 * 86_400_000L

    fun intercept(c: Context, r: WebResourceRequest): WebResourceResponse? {
        val u = r.url ?: return null
        if (u.scheme != "https" || u.host != "tile.openstreetmap.org") return null
        val m = path.matchEntire(u.path ?: "") ?: return missing()
        val (z, x, y) = m.destructured
        if (z.toInt() > 19) return missing()
        val f = File(File(c.cacheDir, "tiles"), "${z}_${x}_$y.png")
        val bytes = if (f.exists() && System.currentTimeMillis() - f.lastModified() < KEEP) f.readBytes() else fetch(c, "https://tile.openstreetmap.org/$z/$x/$y.png")?.also {
            runCatching { f.parentFile?.mkdirs(); f.writeBytes(it) }
        } ?: if (f.exists()) f.readBytes() else return missing()
        return WebResourceResponse("image/png", null, bytes.inputStream()).apply { responseHeaders = mapOf("Access-Control-Allow-Origin" to "*") }
    }

    private fun fetch(c: Context, url: String): ByteArray? = runCatching {
        val con = URL(url).openConnection() as HttpURLConnection
        con.connectTimeout = 8000; con.readTimeout = 8000
        con.setRequestProperty("User-Agent", "AlbatrossGluco/${runCatching { c.packageManager.getPackageInfo(c.packageName, 0).versionName }.getOrNull() ?: "1"} (Android; github.com/albatrossassistent)")
        try { if (con.responseCode == 200) con.inputStream.use { it.readBytes() } else null } finally { con.disconnect() }
    }.getOrNull()

    private fun missing() = WebResourceResponse("image/png", null, 404, "Not found", emptyMap(), ByteArray(0).inputStream())
}
