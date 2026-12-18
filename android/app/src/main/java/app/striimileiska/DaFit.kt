package app.striimileiska

/** Da Fit -kellojen (MOYOUNG) viestit. Tehty julkisten protokollakuvausten pohjalta. Kellolta vain pyydetään mittaus, sen asetuksia ei muuteta. */
object DaFit {
    val SERVICE = Heart.uuid("feea")
    val STEPS = Heart.uuid("fee1")
    val OUT = Heart.uuid("fee2")
    val IN = Heart.uuid("fee3")
    const val V1 = 0x10
    const val V2 = 0x20
    private const val HEART = 0x6d

    /** Vanha kello kertoo valmistajaksi MOYOUNG ja uusi MOYOUNG-V2. */
    fun header(maker: String) = if (maker.trim { it <= ' ' } == "MOYOUNG") V1 else V2

    /** fe ea, versio, koko pituus, komento, 0 = aloita */
    fun measure(header: Int) = byteArrayOf(0xfe.toByte(), 0xea.toByte(), header.toByte(), 6, HEART.toByte(), 0)

    /** null = jokin muu viesti, tai mittaus ei onnistunut (0 tai 255) */
    fun heart(data: ByteArray): Int? {
        fun at(i: Int) = data[i].toInt() and 0xff
        if (data.size < 6 || at(0) != 0xfe || at(1) != 0xea || at(4) != HEART) return null
        return at(5).takeIf { it in 25..250 }
    }

    /** Päivän askeleet ovat kolme ensimmäistä tavua, pienin ensin. */
    fun steps(data: ByteArray): Long? {
        if (data.size < 9) return null
        return (0..2).sumOf { (data[it].toLong() and 0xff) shl (8 * it) }.takeIf { it < 200_000 }
    }
}
