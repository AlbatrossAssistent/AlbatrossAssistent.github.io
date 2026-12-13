package io.github.albatrossassistent.server

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.net.HttpURLConnection
import java.net.Socket
import java.net.URL
import java.security.Signature
import javax.net.ServerSocketFactory

class HubTest {
    private fun server(): HttpServer {
        val hub = Hub({ println(it) })
        return HttpServer(0, ServerSocketFactory.getDefault(), hub::handle) { println(it) }.apply { start() }
    }
    /** A PC: connects to /host and registers [code]. */
    private fun pc(port: Int, code: String): WebSocketConn {
        val s = Socket("127.0.0.1", port)
        val out = s.getOutputStream()
        out.write("GET /host HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n".toByteArray())
        val input = s.getInputStream()
        val status = HttpRequest.readLine(input, 1000)!!
        assertTrue(status, status.contains("101"))
        while (!HttpRequest.readLine(input, 1000).isNullOrEmpty()) {}
        val ws = WebSocketConn(s, input, out, 1 shl 20)
        ws.sendText(JSONObject().put("type", "register").put("code", code).put("secret", "s3cret").put("name", "Test PC").toString())
        assertEquals("registered", JSONObject(ws.read()!!).getString("type"))
        return ws
    }

    @Test fun relaysAStreamedAnswer() {
        val srv = server()
        val ws = pc(srv.localPort, "ABCD-EFGH")
        Thread {
            while (true) {
                val m = JSONObject(ws.read() ?: break)
                if (m.optString("type") != "req") continue
                val id = m.getString("id")
                assertEquals("/e2e", m.getString("path")); assertEquals("ABCD-EFGH", m.getString("code"))
                ws.sendText(JSONObject().put("type", "head").put("id", id).put("status", 200).put("contentType", "text/plain").toString())
                for (i in 1..3) ws.sendText(JSONObject().put("type", "chunk").put("id", id).put("data", "part$i:" + m.getString("body") + "\n").toString())
                ws.sendText(JSONObject().put("type", "end").put("id", id).toString())
            }
        }.start()
        repeat(2) {   // twice: the second one checks keep-alive
            val c = URL("http://127.0.0.1:${srv.localPort}/relay/abcdefgh/e2e").openConnection() as HttpURLConnection
            c.requestMethod = "POST"; c.doOutput = true
            c.outputStream.use { it.write("sealed".toByteArray()) }
            assertEquals(200, c.responseCode)
            assertEquals("part1:sealed\npart2:sealed\npart3:sealed\n", c.inputStream.use { String(it.readBytes()) })
        }
        val st = URL("http://127.0.0.1:${srv.localPort}/relay/ABCD-EFGH/status").openConnection() as HttpURLConnection
        assertEquals("Test PC", JSONObject(st.inputStream.use { String(it.readBytes()) }).getString("name"))
        val none = URL("http://127.0.0.1:${srv.localPort}/relay/ZZZZ-ZZZZ/e2e").openConnection() as HttpURLConnection
        assertEquals(404, none.responseCode)
        val bad = URL("http://127.0.0.1:${srv.localPort}/relay/ABCD-EFGH/api/delete").openConnection() as HttpURLConnection
        assertEquals(403, bad.responseCode)
        ws.close(); srv.stop()
    }

    @Test fun offlinePcFailsWaitingRequests() {
        val srv = server()
        val ws = pc(srv.localPort, "WXYZ-1234")
        Thread { while (true) { val m = JSONObject(ws.read() ?: break); if (m.optString("type") == "req") ws.close() } }.start()
        val c = URL("http://127.0.0.1:${srv.localPort}/relay/WXYZ-1234/e2e").openConnection() as HttpURLConnection
        c.requestMethod = "POST"; c.doOutput = true
        c.outputStream.use { it.write("x".toByteArray()) }
        assertEquals(502, c.responseCode)
        srv.stop()
    }

    @Test fun csrAndSignatures() {
        val k = Keys.newPair()
        val csr = Der.csr("mymoonbase.duckdns.org", k)
        File("build/test.csr.der").writeBytes(csr)   // openssl req -inform DER -in build/test.csr.der -verify -noout -text
        val sig = Signature.getInstance("SHA256withECDSA").run { initSign(k.private); update("x".toByteArray()); sign() }
        assertEquals(64, Der.rawSig(sig).size)
        assertEquals(k.private, Keys.load(Keys.save(k)).private)
        assertEquals("mymoonbase", Duck.sub("https://MyMoonbase.duckdns.org:48630/"))
    }
}
