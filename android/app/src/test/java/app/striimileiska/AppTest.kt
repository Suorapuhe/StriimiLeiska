package app.striimileiska

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class AppTest {
    private val a = "101." + "a".repeat(43)
    private val b = "101." + "B-_9".repeat(11).take(43)

    @Test fun `osoite kelpaa vain oikeassa muodossa`() {
        val ok = Address.parse(" https://oma.workers.dev/app#key=$a&control=$b\n")!!
        assertEquals("https://oma.workers.dev", ok.origin)
        assertEquals("https://oma.workers.dev/panel#key=$b", ok.panel)
        assertFalse(ok.toString().contains(a))
        for (bad in listOf("", "https://oma.workers.dev", "http://oma.workers.dev/app#key=$a&control=$b", "https://oma@paha.fi/app#key=$a&control=$b", "https://oma.dev/x/app#key=$a&control=$b",
            "https://oma.dev/app#key=lyhyt&control=$b", "javascript:alert(1)", "https://oma.dev\n.paha.fi/app#key=$a&control=$b", "https://oma.dev/app#key=$a")) assertNull(bad, Address.parse(bad, true))
        val local = "http://127.0.0.1:4800/app#key=$a&control=$b"
        assertNull(Address.parse(local)); assertNotNull(Address.parse(local, true))
    }

    @Test fun `syke luetaan vakiomuodosta`() {
        fun p(vararg v: Int) = Messages.parseHeart(ByteArray(v.size) { v[it].toByte() })
        assertEquals(72, p(0, 72)); assertEquals(200, p(0b110, 200)); assertEquals(150, p(1, 150, 0))
        for (bad in listOf(p(), p(0), p(0b100, 72), p(1, 72), p(0, 0), p(1, 0, 4))) assertNull(bad)
    }

    @Test fun `verkon laji ja palkit`() {
        assertEquals("4G", Network.name(13, 0)); assertEquals("5G", Network.name(13, 3)); assertEquals("5G", Network.name(20, 0)); assertNull(Network.name(0, 0))
        assertEquals(4, Network.wifiBars(-50)); assertEquals(0, Network.wifiBars(-95)); assertNull(Network.wifiBars(Int.MIN_VALUE))
    }

    @Test fun `viestit ovat hubin muodossa`() {
        val l = JSONObject(Messages.location(60.1, 24.9, 5f, 1_800_000_000_999, Messages.Phone(80, null, "5G", 3)))
        assertEquals(1_800_000_000L, l.getLong("tst")); assertEquals(80, l.getInt("battery")); assertFalse(l.has("charging")); assertEquals("5G", l.getString("net")); assertEquals(3, l.getInt("signal"))
        val s = JSONObject(Messages.status(Messages.Phone(80, true, null, null)))
        assertFalse(s.has("lat")); assertEquals(true, s.getBoolean("charging")); assertFalse(s.has("net"))
        assertEquals("""{"daily_totals":[{"date":"2026-12-18","steps":9000}]}""", JSONObject(Messages.steps("2026-12-18", 9000)).toString().replace("""{"steps":9000,"date":"2026-12-18"}""", """{"date":"2026-12-18","steps":9000}"""))
    }
}
