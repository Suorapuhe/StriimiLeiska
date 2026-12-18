package app.striimileiska

import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** Yhteys omaan StriimiLeiska-osoitteeseen. Tiedot lähtevät anturiavaimella, jolla ei voi lukea eikä ohjata mitään. */
class Hub(private val address: Address) {
    fun post(path: String, body: String): Status.Net = send(path, body, address.sensorKey, Status.Net.OFFLINE) { c ->
        when (c.responseCode) {
            in 200..299 -> { c.inputStream.use { it.readBytes() }; if (c.getHeaderField("X-StriimiLeiska") == "stop") Status.Net.STOPPED else Status.Net.OK }
            401 -> { c.disconnect(); Status.Net.BAD_KEY }
            else -> { c.disconnect(); Status.Net.OFFLINE }
        }
    }

    class Link(val address: Address?, val error: Int)

    /** Vaihtaa kertakäyttöisen koodin sovelluksen omaan kirjautumiseen. */
    fun link(): Link = send("/api/app/link", "{}", address.session, Link(null, R.string.no_net_link)) { c ->
        when (c.responseCode) {
            200 -> {
                val session = runCatching { JSONObject(c.inputStream.use { String(it.readBytes()) }).getString("session") }.getOrNull()
                if (session != null && Address.isSession(session)) Link(address.copy(session = session), 0) else Link(null, R.string.no_net_link)
            }
            401 -> Link(null, R.string.link_used)
            404 -> Link(null, R.string.link_old)
            else -> Link(null, R.string.no_net_link)
        }
    }

    private fun <T> send(path: String, body: String, key: String, offline: T, read: (HttpURLConnection) -> T): T {
        val c = try { URL(address.origin + path).openConnection() as HttpURLConnection } catch (_: IOException) { return offline }
        return try {
            c.requestMethod = "POST"
            c.connectTimeout = 8000; c.readTimeout = 8000
            c.instanceFollowRedirects = false // avain ei lähde muualle
            c.doOutput = true
            c.setRequestProperty("Authorization", "Bearer $key")
            c.setRequestProperty("Content-Type", "application/json")
            c.outputStream.use { it.write(body.toByteArray()) }
            read(c)
        } catch (_: IOException) { c.disconnect(); offline } // onnistuneen jälkeen sama yhteys jää seuraavalle viestille
    }
}
