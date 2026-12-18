package app.striimileiska

/** Palvelun tila näytölle. Ei sisällä sijaintia eikä avaimia. */
object Status {
    @Volatile var running = false
    @Volatile var sentAt: Long? = null
    @Volatile var net = Net.OK
    @Volatile var gpsOn = true
    /** Striimaaja lopetti keräyksen näkymästä */
    @Volatile var stoppedRemotely = false
    /** Paikan tarkkuus metreinä. null = paikkaa ei ole vielä saatu */
    @Volatile var accuracy: Int? = null
    /** Montako satelliittia puhelin kuulee juuri nyt. null = ei tietoa */
    @Volatile var satellites: Int? = null
    /** Viimeksi perille mennyt puhelimen tila */
    @Volatile var phone: Messages.Phone? = null
    @Volatile var steps: Long? = null
    @Volatile var watchSteps: Long? = null
    @Volatile var stepsState = StepsState.READY
    @Volatile var bpm: Int? = null
    @Volatile var heartState = HeartState.CONNECTING

    /** Kellon askeleet kelpaavat, kun Health Connect ei ole käytössä tai siellä ei ole askelia. Lähde ei vaihdu edestakaisin. */
    fun useWatch(healthOn: Boolean, state: StepsState, healthSteps: Long?) = !healthOn || (state != StepsState.READY && healthSteps == null)

    enum class Net { OK, OFFLINE, BAD_KEY, STOPPED }
    enum class StepsState { READY, OK, NONE, DENIED, ERROR }
    enum class HeartState { CONNECTING, OK, LOST, BLUETOOTH_OFF, DENIED, UNSUPPORTED }

    fun reset() {
        sentAt = null; net = Net.OK; stoppedRemotely = false; gpsOn = true; accuracy = null; satellites = null; phone = null; steps = null; watchSteps = null; stepsState = StepsState.READY; bpm = null; heartState = HeartState.CONNECTING
    }
}
