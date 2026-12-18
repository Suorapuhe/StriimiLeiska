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
        assertEquals("https://oma.workers.dev/panel", ok.panel)
        assertEquals(true, ok.cookie.contains("=$b;") && ok.cookie.contains("HttpOnly") && Address.isSession(b) && !Address.isSession("$b; Domain=x"))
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
        assertFalse("tukiasema 12 s tarkan jälkeen", Fixes.replaces(15f, 12_000, 800f)); assertFalse(Fixes.replaces(15f, 59_000, 201f)); assert(Fixes.usable(15f, 200_000))
        assertFalse("hetkellinen heikennys", Fixes.replaces(5f, 3_000, 60f))
        for ((old, age, new) in listOf(Triple(15f, 301_000L, 800f), Triple(800f, 1_000L, 30f), Triple(800f, 1_000L, 900f), Triple(15f, 12_000L, 100f), Triple(15f, 2_000L, 12f))) assert(Fixes.replaces(old, age, new)) { "$old $age $new" }
        assertEquals(listOf("off", "weak", "saver", "none", "none"), listOf(Fixes.reason(false, true, 5f, 0), Fixes.reason(true, true, 450f, 0), Fixes.reason(true, true, null, Long.MAX_VALUE), Fixes.reason(true, false, 5f, 400_000), Fixes.reason(true, false, null, Long.MAX_VALUE)))
        assertEquals(listOf(false, true, true, false, false), listOf(Fixes.rough(150f, 0), Fixes.rough(600f, 0), Fixes.rough(5000f, 0), Fixes.rough(9000f, 0), Fixes.rough(600f, 400_000)))
        JSONObject(Messages.status(Messages.Phone(80, true, null, null), "weak", 600f, near = Messages.Near(61.5, 23.7, 600f))).let { assertEquals(61.5, it.getDouble("lat"), 0.0); assertEquals(600.0, it.getDouble("acc"), 0.0) }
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

    @Test fun turning() {
        // Pystyssä oleva puhelin, jonka kamera osoittaa suuntaan a: akselit maailman koordinaatteina
        fun up(a: Double): FloatArray { val s = Math.sin(Math.toRadians(a)).toFloat(); val c = Math.cos(Math.toRadians(a)).toFloat(); return floatArrayOf(c, 0f, -s, -s, 0f, -c, 0f, 1f, 0f) }
        assertEquals(90f, Turn.yawOf(up(90.0)), .1f)
        assertEquals(0f, Turn.yawOf(floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f, 0f, 0f, 1f)), .1f)
        JSONObject(Messages.stop(77)).let { assertEquals(true, it.getBoolean("stop")); assertEquals(77, it.getLong("run")) }
        val t = Turn()
        assertEquals(null, t.due(1000))
        t.sensor(up(10.0)); assertEquals(10, t.due(2000)?.dir); assertEquals(null, t.due(5000))
        t.sensor(up(100.0)); assertEquals(null, t.due(2500)); assertEquals(100, t.due(5100)?.dir)
        // Selfie: kamera osoittaa taaksepäin, mutta kuljet itään. Käännös näkyy heti oikeaan suuntaan.
        t.sensor(up(270.0)); t.course(90f, 1.4f); assertEquals(90, t.heading())
        t.sensor(up(300.0)); assertEquals(120, t.heading())
        t.course(300f, .2f); assertEquals(120, t.heading())
        t.speed(1.4f, 9000); assertEquals(5f, t.due(9100)?.kmh); t.speed(1.45f, 10_000); assertEquals(null, t.due(10_100))
        t.speed(.1f, 12_000); assertEquals(0f, t.due(12_100)?.kmh); assertEquals(null, t.speed(30_000))
        val m = JSONObject(Messages.move(Turn.Move(5, 4.5f))); assertEquals(5, m.getInt("dir")); assertEquals(4.5, m.getDouble("kmh"), .01)
        // Jatkuva pyöriminen ei ylitä Cloudflaren päivärajaa.
        var n = 0; for (i in 0 until 86_400 * 5) { t.sensor(up(i * 20.0)); if (t.due(10_000L + i * 200) != null) n++ }
        assertEquals(true, n in 20_000..36_000)
    }

    @Test fun firstFixLeavesAtOnce() {
        assertEquals(listOf(true, true, true, true), listOf(Fixes.first(false, null, 600f, 0), Fixes.first(false, 600f, 20f, 0), Fixes.first(false, null, 20f, 0), Fixes.first(false, 3000f, 600f, 0)))
        assertEquals(listOf(false, false, false, false), listOf(Fixes.first(false, 600f, 500f, 0), Fixes.first(true, 600f, 20f, 0), Fixes.first(true, null, 600f, 0), Fixes.first(false, null, 9000f, 0)))
    }

    @Test fun sittingStillIsZero() {
        // Sisällä GPS väittää 5,2 km/h, mutta kertoo heitoksi yhtä paljon.
        val t = Turn(); for (s in 0L..60) { t.measured(1.44f, 1.2f, 25f, s * 1000); assertEquals(0f, t.speed(s * 1000)) }
        // Yksittäinen varmalta näyttävä piikki ei näy.
        t.measured(3f, .3f, 8f, 61_000); assertEquals(0f, t.speed(61_000)); t.measured(.1f, .3f, 8f, 62_000); assertEquals(0f, t.speed(62_000))
        // Ilman tietoa heitosta vaaditaan tarkka paikka.
        for (s in 70L..80) { t.measured(1.4f, null, 25f, s * 1000); assertEquals(0f, t.speed(s * 1000)) }
    }
    @Test fun realMovementShows() {
        val t = Turn(); for (s in 0L..3) t.measured(1.4f, .4f, 5f, s * 1000); assertEquals(5f, t.speed(3000)); assertEquals(5f, t.due(3000)?.kmh)
        for (s in 4L..8) t.measured(22f, 1.5f, 6f, s * 1000); assertEquals(79.2f, t.speed(8000)!!, .1f)
        t.due(8000); t.measured(0f, .2f, 6f, 9000); assertEquals(0f, t.speed(9000)); assertEquals(false, t.moving); assertEquals(0f, t.due(9000)?.kmh)
        for (s in 10L..14) t.measured(1.4f, .4f, 5f, s * 1000); t.due(14_000); assertEquals(0f, t.due(40_000)?.kmh)
    }
}
