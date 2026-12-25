package io.github.albatrossassistent.ski

import android.nfc.NdefRecord
import android.nfc.Tag
import android.nfc.tech.IsoDep
import android.nfc.tech.MifareClassic
import android.nfc.tech.MifareUltralight
import android.nfc.tech.Ndef
import android.nfc.tech.NfcA
import android.nfc.tech.NfcV
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.math.BigInteger

/**
 * A ski pass held to the phone (NFC, while the page's "Ski passes" is open): what kind of chip it is, its number, and whatever it
 * gives out without a secret key. Nothing is written to the card. Ski passes keep the rides at the resort, not on the card, and most
 * lock their own data, so this is mostly the chip's number and type.
 */
object Pass {
    /** the makers' codes in chip numbers (ISO/IEC 7816-6) */
    private val MAKERS = mapOf(0x02 to "STMicroelectronics", 0x04 to "NXP", 0x05 to "Infineon", 0x07 to "Texas Instruments", 0x16 to "EM Microelectronic")
    private const val MOST = 2048                                                // bytes of data handed to the page at most

    private fun hex(b: ByteArray, from: Int = 0, to: Int = b.size) = (from until to).joinToString("") { "%02X".format(b[it]) }
    private fun u(b: Byte) = b.toInt() and 255

    fun read(tag: Tag): JSONObject {
        val o = JSONObject(); val techs = tag.techList.map { it.substringAfterLast('.') }; o.put("techs", JSONArray(techs)).put("at", System.currentTimeMillis() / 1000)
        val data = ByteArrayOutputStream(); var read = 0; var locked = 0
        // the chip's number, as it is usually written: for ISO 15693 the most significant byte (E0) first
        val uid = if ("NfcV" in techs) tag.id.reversedArray() else tag.id
        o.put("id", hex(uid)).put("number", BigInteger(1, uid).toString())
        when {
            "NfcV" in techs -> {
                o.put("kind", "ISO 15693 card"); if (uid.size == 8) MAKERS[u(uid[1])]?.let { o.put("maker", it) }
                val v = NfcV.get(tag); v.connect()
                try {
                    var n = 64; var size = 4
                    runCatching {                                                       // Get System Information, addressed
                        val r = v.transceive(byteArrayOf(0x22, 0x2B) + tag.id)
                        if (r.isNotEmpty() && u(r[0]) and 1 == 0 && r.size >= 10) {
                            val info = u(r[1]); var p = 10; if (info and 1 != 0) p++; if (info and 2 != 0) p++
                            if (info and 4 != 0 && r.size >= p + 2) { n = u(r[p]) + 1; size = (u(r[p + 1]) and 31) + 1; p += 2 }
                            if (info and 8 != 0 && r.size > p) o.put("ic", u(r[p]))
                            o.put("blocks", n).put("blockSize", size)
                        }
                    }
                    var misses = 0
                    for (b in 0 until minOf(n, 256)) {
                        val r = runCatching { v.transceive(byteArrayOf(0x22, 0x20) + tag.id + byteArrayOf(b.toByte())) }.getOrNull()
                        if (r == null || r.isEmpty() || u(r[0]) and 1 != 0) { locked++; if (++misses >= 8 && read == 0) break; continue }
                        misses = 0; read++; if (data.size() < MOST) data.write(r, 1, r.size - 1)
                    }
                } finally { runCatching { v.close() } }
            }
            "MifareUltralight" in techs -> {
                val m = MifareUltralight.get(tag); o.put("kind", if (m.type == MifareUltralight.TYPE_ULTRALIGHT_C) "MIFARE Ultralight C" else "MIFARE Ultralight / NTAG"); o.put("maker", "NXP"); m.connect()
                try {
                    var p = 0
                    while (p < 256 && data.size() < MOST) { val r = runCatching { m.readPages(p) }.getOrNull() ?: break; data.write(r); read += 4; p += 4 }
                    o.put("blocks", read).put("blockSize", 4); if (read == 0) locked = 1
                } finally { runCatching { m.close() } }
            }
            "MifareClassic" in techs -> {
                val m = MifareClassic.get(tag); o.put("kind", "MIFARE Classic " + (m.size / 1024).coerceAtLeast(1) + "K"); o.put("maker", "NXP"); m.connect()
                try {
                    // only the keys every card leaves the factory with, as Android has them; a pass's own sectors stay locked
                    for (s in 0 until m.sectorCount) {
                        val open = listOf(MifareClassic.KEY_DEFAULT, MifareClassic.KEY_MIFARE_APPLICATION_DIRECTORY, MifareClassic.KEY_NFC_FORUM).any { k -> runCatching { m.authenticateSectorWithKeyA(s, k) }.getOrDefault(false) }
                        if (!open) { locked++; continue }
                        read++; val first = m.sectorToBlock(s)
                        for (b in first until first + m.getBlockCountInSector(s)) runCatching { m.readBlock(b) }.getOrNull()?.let { if (data.size() < MOST) data.write(it) }
                    }
                    o.put("sectors", m.sectorCount)
                } finally { runCatching { m.close() } }
            }
            "IsoDep" in techs -> {
                val d = IsoDep.get(tag); d.connect(); d.timeout = 1500
                try {
                    // MIFARE DESFire: its version and its applications, which it tells without a key
                    val ver = ByteArrayOutputStream(); var r = runCatching { d.transceive(byteArrayOf(0x90.toByte(), 0x60, 0, 0, 0)) }.getOrNull()
                    while (r != null && r.size >= 2 && u(r[r.size - 2]) == 0x91 && u(r[r.size - 1]) == 0xAF) { ver.write(r, 0, r.size - 2); r = runCatching { d.transceive(byteArrayOf(0x90.toByte(), 0xAF.toByte(), 0, 0, 0)) }.getOrNull() }
                    if (r != null && r.size >= 2 && u(r[r.size - 2]) == 0x91 && u(r[r.size - 1]) == 0) {
                        ver.write(r, 0, r.size - 2); val v = ver.toByteArray()
                        o.put("kind", "MIFARE DESFire" + if (v.size > 3) when (u(v[3])) { 0x01 -> " EV1"; 0x12 -> " EV2"; 0x33 -> " EV3"; else -> "" } else "")
                        if (v.isNotEmpty()) MAKERS[u(v[0])]?.let { o.put("maker", it) }
                        if (v.size > 5) o.put("memory", 1 shl (u(v[5]) shr 1))
                        val a = runCatching { d.transceive(byteArrayOf(0x90.toByte(), 0x6A, 0, 0, 0)) }.getOrNull()
                        if (a != null && a.size >= 2 && u(a[a.size - 2]) == 0x91 && u(a[a.size - 1]) == 0) { val apps = JSONArray(); var i = 0; while (i + 3 <= a.size - 2) { apps.put(hex(a, i, i + 3)); i += 3 }; o.put("apps", apps); read = apps.length() }
                        else locked = 1
                    } else o.put("kind", "Smart card (ISO 14443-4)")
                    d.historicalBytes?.let { if (it.isNotEmpty()) o.put("history", hex(it)) }
                } finally { runCatching { d.close() } }
            }
            "NfcA" in techs -> {
                val a = NfcA.get(tag); val sak = a.sak.toInt()
                o.put("kind", when (sak) { 0x08, 0x88 -> "MIFARE Classic 1K (this phone can't open it)"; 0x18 -> "MIFARE Classic 4K (this phone can't open it)"; 0x09 -> "MIFARE Mini"; else -> "ISO 14443-A card" })
                o.put("sak", sak).put("atqa", hex(a.atqa)); if (uid.size == 7) MAKERS[u(uid[0])]?.let { o.put("maker", it) }
            }
            "NfcB" in techs -> o.put("kind", "ISO 14443-B card")
            "NfcF" in techs -> o.put("kind", "FeliCa card")
            else -> o.put("kind", "NFC chip")
        }
        o.put("read", read).put("locked", locked)
        val b = data.toByteArray(); if (b.isNotEmpty()) o.put("data", hex(b, 0, minOf(b.size, MOST)))
        // words in it: runs of 4 or more letters, digits and spaces
        val words = JSONArray(); Regex("""[A-Za-z0-9 .,:/\-]{4,}""").findAll(String(b, Charsets.ISO_8859_1)).map { it.value.trim() }.filter { it.length >= 4 && it.any(Char::isLetterOrDigit) }.distinct().take(12).forEach { words.put(it) }
        if (words.length() > 0) o.put("words", words)
        // NDEF: what the card says of itself, if anything (a link, a text)
        runCatching { Ndef.get(tag)?.cachedNdefMessage }.getOrNull()?.records?.let { rs ->
            val nd = JSONArray()
            for (r in rs) when {
                r.tnf == NdefRecord.TNF_WELL_KNOWN && r.type.contentEquals(NdefRecord.RTD_URI) -> r.toUri()?.let { nd.put(it.toString()) }
                r.tnf == NdefRecord.TNF_WELL_KNOWN && r.type.contentEquals(NdefRecord.RTD_TEXT) && r.payload.isNotEmpty() -> { val p = r.payload; val l = u(p[0]) and 63; if (p.size > 1 + l) nd.put(String(p, 1 + l, p.size - 1 - l, if (u(p[0]) and 128 != 0) Charsets.UTF_16 else Charsets.UTF_8)) }
                else -> nd.put(String(r.type, Charsets.US_ASCII))
            }
            if (nd.length() > 0) o.put("ndef", nd)
        }
        return o
    }
}
