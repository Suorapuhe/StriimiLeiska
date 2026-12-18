package app.striimileiska

/** Mikä paikka kelpaa. Erillään palvelusta, jotta säännöt voi testata ilman puhelinta. */
object Fixes {
    /** Paikallaan oleva puhelin voi antaa uuden paikan vasta minuuttien päästä. Tarkempi ja uudempi korvaa vanhan heti. */
    const val FRESH_MS = 5 * 60_000L
    /** Sama raja kuin palvelimella: epätarkempi paikka veisi kartan väärään kaupunginosaan. */
    const val MAX_ACCURACY_M = 200

    fun usable(accuracy: Float, ageMs: Long) = accuracy <= MAX_ACCURACY_M && ageMs < FRESH_MS

    /** Ei kelpaa kartalle, mutta kertoo oikean kaupungin. Sama raja kuin palvelimella. */
    fun rough(accuracy: Float, ageMs: Long) = accuracy > MAX_ACCURACY_M && accuracy <= 5000 && ageMs < FRESH_MS

    /** Lähteekö paikka heti: käynnistyksen ensimmäinen tarkka paikka, ensimmäinen arvio tai puolet tarkempi arvio. */
    fun first(exactSent: Boolean, bestRough: Float?, accuracy: Float, ageMs: Long) =
        !exactSent && (usable(accuracy, ageMs) || (rough(accuracy, ageMs) && (bestRough == null || accuracy <= bestRough / 2)))

    /** Saako uusi paikka korvata vanhan. Karkea tukiasemapaikka ei koskaan syrjäytä käyttökelpoista. */
    fun replaces(oldAccuracy: Float, oldAgeMs: Long, accuracy: Float): Boolean {
        if (!usable(oldAccuracy, oldAgeMs)) return accuracy <= MAX_ACCURACY_M || oldAgeMs >= FRESH_MS || oldAccuracy > MAX_ACCURACY_M
        if (accuracy > MAX_ACCURACY_M) return false
        return oldAgeMs >= 10_000 || accuracy <= oldAccuracy * 2 + 10
    }

    /** Syy palvelimelle, kun paikkaa ei voi lähettää. Sanat ovat samat kuin tiedostossa src/core/location.ts. */
    fun reason(on: Boolean, saver: Boolean, accuracy: Float?, ageMs: Long): String = when {
        !on -> "off"
        accuracy != null && ageMs < FRESH_MS && accuracy > MAX_ACCURACY_M -> "weak"
        saver -> "saver"
        else -> "none"
    }
}
