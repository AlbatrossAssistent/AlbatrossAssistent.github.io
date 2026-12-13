package io.github.albatrossassistent.server

import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test

/** Only with ACME_STAGING=1: talks to Let's Encrypt's test server up to the DNS check (account, order, challenge). */
class AcmeStagingTest {
    class Stop(val txt: String) : Exception()
    @Test fun staging() {
        assumeTrue(System.getenv("ACME_STAGING") == "1")
        val acme = Acme(Keys.newPair(), { println(it) }, Acme.STAGING)
        try { acme.certificate("moonbase-check-${System.currentTimeMillis() % 100000}.duckdns.org", { throw Stop(it) }, {}) }
        catch (s: Stop) { println("TXT would be " + s.txt); assertEquals(43, s.txt.length); return }
        throw AssertionError("no DNS check was asked for")
    }
}
