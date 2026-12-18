package app.striimileiska

import org.json.JSONArray
import org.json.JSONObject

/** Viestien muoto on sama kuin hubin jäsentimissä: src/core/location.ts ja src/core/health.ts */
object Messages {
    /** Puhelimen tila. net on 2G, 3G, 4G, 5G tai Wi-Fi ja signal 0–4. Tuntematon jätetään pois. */
    data class Phone(val battery: Int?, val charging: Boolean?, val net: String?, val signal: Int?, val move: Turn.Move? = null, val run: Long? = null)

    /** Liian epätarkka kartalle. Palvelin käyttää vain kaupunkiin ja säähän. */
    class Near(val lat: Double, val lon: Double, val accuracy: Float)

    fun location(lat: Double, lon: Double, accuracy: Float, atMs: Long?, phone: Phone, start: Boolean = false): String =
        JSONObject().put("lat", lat).put("lon", lon).put("acc", accuracy.toDouble()).apply { atMs?.let { put("tst", it / 1000) } }.with(phone).begin(start).toString()

    /** Sama ilman paikkaa: laturi ja yhteys näkyvät myös sisällä, missä GPS ei toimi. */
    fun status(phone: Phone, gps: String? = null, accuracy: Float? = null, start: Boolean = false, near: Near? = null): String =
        JSONObject().apply { near?.let { put("lat", it.lat); put("lon", it.lon); put("acc", it.accuracy.toDouble()) } }.with(phone).apply { gps?.let { put("gps", it) }; accuracy?.let { put("gpsAcc", it.toInt()) } }.begin(start).toString()

    /** Aloita-napin jälkeen ensimmäinen viesti aloittaa myös keräyksen, jonka striimaaja on lopettanut näkymästä. */
    private fun JSONObject.begin(start: Boolean) = apply { if (start) put("start", true) }

    private fun JSONObject.with(p: Phone) = apply {
        p.battery?.let { put("battery", it) }; p.charging?.let { put("charging", it) }
        p.net?.let { put("net", it) }; p.signal?.let { put("signal", it) }; p.move?.let { put(it) }; p.run?.let { put("run", it) }
    }

    fun move(m: Turn.Move): String = JSONObject().apply { put(m) }.toString()
    /** Palvelin poistaa tiedot ruudulta heti. `run` on sama kuin tämän käynnistyksen muissa viesteissä. */
    fun stop(run: Long): String = JSONObject().put("stop", true).put("run", run).toString()
    private fun JSONObject.put(m: Turn.Move) { m.dir?.let { put("dir", it) }; m.kmh?.let { put("kmh", it.toDouble()) } }

    fun steps(date: String, count: Long): String =
        JSONObject().put("daily_totals", JSONArray().put(JSONObject().put("date", date).put("steps", count))).toString()

    fun heart(bpm: Int): String = JSONObject().put("heartRate", bpm).toString()

    /** Bluetoothin vakiomuoto 0x2A37. null = laite ei ole iholla tai arvo on mahdoton. */
    fun parseHeart(data: ByteArray): Int? {
        if (data.size < 2) return null
        val flags = data[0].toInt()
        if (flags and 0b110 == 0b100) return null
        val low = data[1].toInt() and 0xff
        val bpm = if (flags and 1 == 0) low else if (data.size < 3) return null else low or ((data[2].toInt() and 0xff) shl 8)
        return bpm.takeIf { it in 25..250 }
    }
}
