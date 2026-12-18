package app.striimileiska

/** Palvelun tila näytölle. Ei sisällä sijaintia eikä avaimia. */
object Status {
    @Volatile var running = false
    @Volatile var sentAt: Long? = null
    @Volatile var net = Net.OK
    @Volatile var gpsOn = true
    @Volatile var steps: Long? = null
    @Volatile var stepsState = StepsState.READY
    @Volatile var bpm: Int? = null
    @Volatile var heartState = HeartState.CONNECTING

    enum class Net { OK, OFFLINE, BAD_KEY }
    enum class StepsState { READY, OK, NONE, DENIED, ERROR }
    enum class HeartState { CONNECTING, OK, LOST, BLUETOOTH_OFF, DENIED }

    fun reset() {
        sentAt = null; net = Net.OK; gpsOn = true; steps = null; stepsState = StepsState.READY; bpm = null; heartState = HeartState.CONNECTING
    }
}
