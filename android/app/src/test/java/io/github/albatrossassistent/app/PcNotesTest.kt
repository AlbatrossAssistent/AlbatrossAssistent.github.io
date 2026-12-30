package io.github.albatrossassistent.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

// a message sealed the way host/phonenote.js does it (made with Node), opened by the phone
class PcNotesTest {
    private val link = "https://example.test/hook/TEST-ABCD/kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk"
    private val data = "BwcHBwcHBwcHBwcH.WPheha4UvYZBUrpYljhyoY8Ki5jday9MB5n1fybBp/H5g1SZ+pjZjUOG2Tkf9P+88agBXcyuZzFTGFgeaomzI3PnSNkZWX2KkiatnT+QjIgtibzEvzyrWLSVw5Gg2gyghVWk/CVpaWrl"
    @Test fun opensWhatThePcSealed() = assertEquals("{\"notes\":[{\"id\":\"00112233aabbccdd\",\"title\":\"Fertig\",\"text\":\"Alles erledigt ✓\",\"at\":1}]}", PcNotes.open(link, data))
    @Test fun findsTheSameMailbox() = assertEquals("b23401430a1db7d96fba6fa1dcc068974fa91711", PcNotes.box(link))
    @Test fun refusesAnotherKey() { assertThrows(Exception::class.java) { PcNotes.open(link + "x", data) } }
}
