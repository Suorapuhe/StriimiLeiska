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

    @Test fun `Da Fit -kellon viestit`() {
        fun b(vararg v: Int) = ByteArray(v.size) { v[it].toByte() }
        assertEquals(listOf(0xfe, 0xea, 0x20, 6, 0x6d, 0), DaFit.measure(DaFit.header("MOYOUNG-V2")).map { it.toInt() and 0xff })
        assertEquals(DaFit.V1, DaFit.header("MOYOUNG\u0000"))
        assertEquals(84, DaFit.heart(b(0xfe, 0xea, 0x20, 6, 0x6d, 84)))
        for (bad in listOf(b(), b(0xfe, 0xea, 0x20, 6, 0x6d, 0), b(0xfe, 0xea, 0x20, 6, 0x6d, 255), b(0xfe, 0xea, 0x20, 6, 0x6b, 97), b(1, 2, 3, 4, 0x6d, 84))) assertNull(DaFit.heart(bad))
        assertEquals(8319L, DaFit.steps(b(0x7f, 0x20, 0, 0xf4, 0x1a, 0, 0x59, 1, 0))); assertNull(DaFit.steps(b(1, 2, 3)))
    }

    @Test fun `karkea paikka ei syrjäytä tarkkaa`() {
        assertFalse("tukiasema 12 s tarkan jälkeen", Fixes.replaces(15f, 12_000, 800f)); assertFalse(Fixes.replaces(15f, 59_000, 201f))
        assertFalse("hetkellinen heikennys", Fixes.replaces(5f, 3_000, 60f))
        for ((old, age, new) in listOf(Triple(15f, 61_000L, 800f), Triple(800f, 1_000L, 30f), Triple(800f, 1_000L, 900f), Triple(15f, 12_000L, 100f), Triple(15f, 2_000L, 12f))) assert(Fixes.replaces(old, age, new)) { "$old $age $new" }
        assertEquals(listOf("off", "weak", "saver", "none", "none"), listOf(Fixes.reason(false, true, 5f, 0), Fixes.reason(true, true, 450f, 0), Fixes.reason(true, true, null, Long.MAX_VALUE), Fixes.reason(true, false, 5f, 90_000), Fixes.reason(true, false, null, Long.MAX_VALUE)))
        val s = JSONObject(Messages.status(Messages.Phone(80, true, null, null), "weak", 450.7f)); assertEquals("weak", s.getString("gps")); assertEquals(450, s.getInt("gpsAcc"))
    }

    @Test fun `kellon askeleet kelpaavat, kun Health Connect on tyhjä`() {
        val s = Status.StepsState.NONE
        assertEquals(listOf(true, true, true, false, false, false), listOf(Status.useWatch(false, Status.StepsState.READY, null), Status.useWatch(true, s, null), Status.useWatch(true, Status.StepsState.DENIED, null),
            Status.useWatch(true, Status.StepsState.READY, null), Status.useWatch(true, Status.StepsState.OK, 900), Status.useWatch(true, Status.StepsState.ERROR, 900)))
    }

    @Test fun `verkon laji ja palkit`() {
        assertEquals("4G", Network.name(13, 0)); assertEquals("5G", Network.name(13, 3)); assertEquals("5G", Network.name(20, 0)); assertNull(Network.name(0, 0))
        assertEquals(4, Network.wifiBars(-50)); assertEquals(0, Network.wifiBars(-95)); assertNull(Network.wifiBars(Int.MIN_VALUE))
    }

    @Test fun `viestit ovat hubin muodossa`() {
        val l = JSONObject(Messages.location(60.1, 24.9, 5f, 1_800_000_000_999, Messages.Phone(80, null, "5G", 3)))
        assertEquals(1_800_000_000L, l.getLong("tst")); assertEquals(80, l.getInt("battery")); assertFalse(l.has("charging")); assertEquals("5G", l.getString("net")); assertEquals(3, l.getInt("signal"))
        assertFalse(JSONObject(Messages.location(60.1, 24.9, 5f, null, Messages.Phone(80, null, null, null))).has("tst"))
        assertFalse(l.has("start")); assertEquals(true, JSONObject(Messages.status(Messages.Phone(80, null, null, null), start = true)).getBoolean("start"))
        val s = JSONObject(Messages.status(Messages.Phone(80, true, null, null)))
        assertFalse(s.has("lat")); assertEquals(true, s.getBoolean("charging")); assertFalse(s.has("net"))
        assertEquals("""{"daily_totals":[{"date":"2026-12-18","steps":9000}]}""", JSONObject(Messages.steps("2026-12-18", 9000)).toString().replace("""{"steps":9000,"date":"2026-12-18"}""", """{"date":"2026-12-18","steps":9000}"""))
    }
}
