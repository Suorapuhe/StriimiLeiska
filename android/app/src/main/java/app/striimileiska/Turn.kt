package app.striimileiska

import kotlin.math.abs
import kotlin.math.atan2

/**
 * Kulkusuunta reaaliajassa. Kompassi ja gyro kertovat kääntymisen heti, ja GPS kertoo, mihin päin kuljet.
 * GPS korjaa suunnan kävellessä, joten puhelin voi olla kädessä, selfiekepissä tai taskussa.
 */
class Turn {
    private var yaw: Float? = null
    private var offset = 0f
    private var known = false
    private var lastYaw = 0f
    private var wrong = 0
    private var kmh: Float? = null
    private var speedAt = 0L
    private var movingAt: Long? = null
    private var heardAt = 0L
    private var sentKmh: Float? = null
    private var sent: Int? = null
    private var sentAt = 0L
    private var tokens = BURST
    private var filledAt = 0L

    @Synchronized fun sensor(r: FloatArray) { yaw = yawOf(r) }

    @Synchronized fun course(bearing: Float, speed: Float) {
        val y = yaw ?: return
        if (speed < 1f) return
        val miss = wrap(bearing - y - offset)
        // GPS tulee vähän myöhässä, joten kesken käännöksen sitä ei uskota.
        val turning = abs(wrap(y - lastYaw)) > 25
        lastYaw = y
        wrong = if (abs(miss) > 60) wrong + 1 else 0
        if (!known || wrong >= 3) { offset = wrap(offset + miss); known = true; wrong = 0 }
        else if (!turning && wrong == 0) offset = wrap(offset + miss * .3f)
    }

    /**
     * Vain varma liike kelpaa. GPS kertoo itse, paljonko nopeus voi heittää: sisällä heitto on kävelyvauhdin luokkaa.
     * Yksittäinen piikki ei riitä, vaan liikkeen pitää jatkua. `error` on null, jos puhelin ei kerro heittoa.
     */
    @Synchronized fun measured(ms: Float, error: Float?, accuracy: Float, now: Long) {
        val real = ms >= .5f && (if (error != null) ms > 2 * error else accuracy <= 10)
        if (!real) movingAt = null else if (movingAt == null || now - heardAt > 5000) movingAt = now
        heardAt = now
        speed(if (movingAt.let { it != null && now - it >= STEADY_MS }) ms else 0f, now)
    }
    val moving: Boolean @Synchronized get() = (kmh ?: 0f) > 0

    /** GPS:n mittaama nopeus. Se vanhenee nopeasti, jos paikkoja ei enää tule. */
    @Synchronized fun speed(ms: Float, now: Long) { kmh = (ms * 3.6f).let { if (it < 1f) 0f else Math.round(it * 10) / 10f }; speedAt = now }
    @Synchronized fun speed(now: Long): Float? = kmh.takeIf { now - speedAt < 8000 }

    @Synchronized fun heading(): Int? = yaw?.let { Math.floorMod(Math.round(it + offset), 360) }

    data class Move(val dir: Int?, val kmh: Float?)

    /** Suunta ja nopeus, jos ne pitää lähettää nyt. Pitkällä striimillä raja pitää viestit Cloudflaren ilmaisessa päivärajassa. */
    @Synchronized fun due(now: Long): Move? {
        tokens = minOf(BURST, tokens + (now - filledAt).coerceIn(0, 60_000) * REFILL); filledAt = now
        val h = heading(); val v = speed(now) ?: sentKmh?.let { 0f } // GPS hiljeni: nopeus ei jää päälle
        if (now - sentAt < 700 || tokens < 1) return null
        val turned = h != null && sent.let { it == null || abs(wrap((h - it).toFloat())) >= 7 }
        // Puolen kilometrin muutos kävellessä, kolme prosenttia autossa. Pienempi on GPS:n kohinaa.
        val faster = v != null && sentKmh.let { it == null || abs(v - it) >= maxOf(.5f, v * .03f) || (v == 0f && it != 0f) }
        if (!turned && !faster) return null
        tokens -= 1; sent = h; sentKmh = v; sentAt = now
        return Move(h, v)
    }

    companion object {
        private const val BURST = 30f
        private const val STEADY_MS = 2500
        /** Keskimäärin yksi viesti 2,5 sekunnissa */
        private const val REFILL = 1f / 2500
        fun wrap(d: Float) = ((d % 360) + 540) % 360 - 180
        /** Pystyssä kameran suunta, makuullaan puhelimen yläreunan suunta, ja välissä tasaisesti niiden väliltä. */
        fun yawOf(r: FloatArray): Float {
            val east = -r[2] + r[1] * r[8]; val north = -r[5] + r[4] * r[8]
            return Math.toDegrees(atan2(east, north).toDouble()).toFloat()
        }
    }
}
