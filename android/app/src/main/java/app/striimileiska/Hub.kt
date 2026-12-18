package app.striimileiska

import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Lähettää omaan StriimiLeiska-osoitteeseen anturiavaimella. Sillä avaimella ei voi lukea eikä ohjata mitään. */
class Hub(private val address: Address) {
    fun post(path: String, body: String): Status.Net {
        val c = try { URL(address.origin + path).openConnection() as HttpURLConnection } catch (_: IOException) { return Status.Net.OFFLINE }
        return try {
            c.requestMethod = "POST"
            c.connectTimeout = 8000; c.readTimeout = 8000
            c.instanceFollowRedirects = false // avain ei lähde muualle
            c.doOutput = true
            c.setRequestProperty("Authorization", "Bearer ${address.sensorKey}")
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toByteArray()) }
            when (c.responseCode) {
                in 200..299 -> { c.inputStream.use { it.readBytes() }; if (c.getHeaderField("X-StriimiLeiska") == "stop") Status.Net.STOPPED else Status.Net.OK }
                401 -> Status.Net.BAD_KEY
                else -> Status.Net.OFFLINE
            }
        } catch (_: IOException) { Status.Net.OFFLINE } finally { c.disconnect() }
    }
}
