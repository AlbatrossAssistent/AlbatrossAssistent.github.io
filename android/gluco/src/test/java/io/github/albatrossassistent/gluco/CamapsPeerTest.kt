package io.github.albatrossassistent.gluco

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CamapsPeerTest {
    @Test fun onlyKnownMessagesAreAnswered() {
        for (s in listOf("open", "version", "update", "guardoff", "notes", "closeall", "close:n0123456789ab", "pic:n0123456789ab", "pic:x0123456789ab")) assertTrue(s, CamapsPeer.known(s))
        for (s in listOf("", "closeall:", "close:", "pic:", "pic:../../secret", "pic:n0123456789ab/..", "close:q0123456789ab", "press")) assertFalse(s, CamapsPeer.known(s))
    }
}
