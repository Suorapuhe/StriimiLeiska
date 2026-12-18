package app.striimileiska

/** Asetussivulta kopioitu osoite: https://OMA/app#key=ANTURI&control=OHJAUS */
data class Address(val origin: String, val sensorKey: String, val controlKey: String) {
    val host get() = origin.substringAfter("://")
    val panel get() = "$origin/panel#key=$controlKey"

    companion object {
        private const val KEY = """[1-9]\d{0,14}\.[\w-]{43}"""
        private val SHAPE = Regex("""(https://[a-z0-9](?:[a-z0-9.-]{0,250}[a-z0-9])?(?::\d{1,5})?)/app#key=($KEY)&control=($KEY)""")
        private val LOCAL = Regex("""(http://127\.0\.0\.1:\d{1,5})/app#key=($KEY)&control=($KEY)""")

        /** Salaamaton osoite kelpaa vain testiversiossa ja vain puhelimen omaan osoitteeseen. */
        fun parse(text: String, debug: Boolean = false): Address? {
            val t = text.trim()
            val m = SHAPE.matchEntire(t) ?: (if (debug) LOCAL.matchEntire(t) else null) ?: return null
            val (origin, sensor, control) = m.destructured
            return Address(origin, sensor, control)
        }
    }

    override fun toString() = "Address($host)" // avaimet eivät päädy lokiin
}
