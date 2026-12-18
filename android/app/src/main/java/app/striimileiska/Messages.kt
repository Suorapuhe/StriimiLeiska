package app.striimileiska

import org.json.JSONArray
import org.json.JSONObject

/** Viestien muoto on sama kuin hubin jäsentimissä: src/core/location.ts ja src/core/health.ts */
object Messages {
    fun location(lat: Double, lon: Double, accuracy: Float, atMs: Long, battery: Int?, charging: Boolean?): String =
        JSONObject().put("lat", lat).put("lon", lon).put("acc", accuracy.toDouble()).put("tst", atMs / 1000)
            .apply { battery?.let { put("battery", it) }; charging?.let { put("charging", it) } }.toString()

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
