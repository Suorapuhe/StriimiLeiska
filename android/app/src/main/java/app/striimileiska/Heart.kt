package app.striimileiska

import android.Manifest.permission.BLUETOOTH_CONNECT
import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothStatusCodes
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.util.UUID

/**
 * Syke vyöstä tai kellosta Bluetoothin vakiopalvelulla. Yhdistää itse uudelleen.
 * Da Fit -kellot (esimerkiksi Denver) eivät mittaa jatkuvasti, joten niiltä mittaus pyydetään. Niistä saadaan myös askeleet.
 */
@SuppressLint("MissingPermission") // lupa tarkistetaan ennen jokaista yhteyttä
class Heart(private val context: Context, private val device: String, private val onSteps: (Long) -> Unit, private val onBeat: (Int) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private var gatt: BluetoothGatt? = null
    private var closed = false
    private var beatAt = 0L
    private var header = DaFit.V2
    /** Bluetooth tekee yhden asian kerrallaan. Seuraava alkaa, kun edellinen on kuitattu. */
    private val jobs = ArrayDeque<(BluetoothGatt) -> Boolean>()

    private val retry = Runnable { connect() }
    private val measure = object : Runnable {
        override fun run() {
            val g = gatt ?: return
            if (SystemClock.elapsedRealtime() - beatAt > QUIET_MS) write(g, DaFit.measure(header))
            // Kello ilmoittaa askeleet itse vasta, kun ne muuttuvat. Kysytään, jotta luku tulee myös paikallaan.
            main.postDelayed(askSteps, STEPS_WAIT_MS)
            main.postDelayed(this, MEASURE_MS)
        }
    }
    private val askSteps = Runnable { gatt?.let { g -> g.getService(DaFit.SERVICE)?.getCharacteristic(DaFit.STEPS)?.let(g::readCharacteristic) } }
    /** Yhteys jäi kesken: aloitetaan alusta eikä jäädä odottamaan. */
    private val stuck = Runnable { lost() }

    fun connect() {
        if (closed) return
        stop()
        if (context.checkSelfPermission(BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) { Status.heartState = Status.HeartState.DENIED; return }
        val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
        if (adapter?.isEnabled != true) { Status.heartState = Status.HeartState.BLUETOOTH_OFF; main.postDelayed(retry, RETRY_MS); return }
        Status.heartState = Status.HeartState.CONNECTING
        gatt = adapter.getRemoteDevice(device).connectGatt(context, false, callback, BluetoothDevice.TRANSPORT_LE, BluetoothDevice.PHY_LE_1M_MASK, main)
        main.postDelayed(stuck, CONNECT_MS)
    }

    fun close() { closed = true; stop() }

    private fun stop() { main.removeCallbacksAndMessages(null); jobs.clear(); gatt?.close(); gatt = null }

    private fun lost(state: Status.HeartState = Status.HeartState.LOST) {
        if (closed) return
        stop()
        Status.bpm = null; Status.heartState = state
        main.postDelayed(retry, RETRY_MS)
    }

    private fun beat(bpm: Int) {
        beatAt = SystemClock.elapsedRealtime()
        Status.bpm = bpm; Status.heartState = Status.HeartState.OK
        onBeat(bpm)
    }

    private fun next(g: BluetoothGatt) {
        while (true) {
            val job = jobs.removeFirstOrNull() ?: return
            if (job(g)) return
        }
    }

    private fun listen(c: BluetoothGattCharacteristic) = jobs.add { g ->
        val notify = c.getDescriptor(NOTIFY)
        if (notify == null || !g.setCharacteristicNotification(c, true)) false
        else if (Build.VERSION.SDK_INT >= 33) g.writeDescriptor(notify, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE) == BluetoothStatusCodes.SUCCESS
        else @Suppress("DEPRECATION") { notify.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE; g.writeDescriptor(notify) }
    }

    private fun write(g: BluetoothGatt, data: ByteArray) {
        val c = g.getService(DaFit.SERVICE)?.getCharacteristic(DaFit.OUT) ?: return
        val type = if (c.properties and BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE != 0) BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE else BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
        if (Build.VERSION.SDK_INT >= 33) g.writeCharacteristic(c, data, type)
        else @Suppress("DEPRECATION") { c.writeType = type; c.value = data; g.writeCharacteristic(c) }
    }

    private fun received(id: UUID, data: ByteArray) {
        when (id) {
            MEASUREMENT -> Messages.parseHeart(data)?.let(::beat)
            DaFit.IN -> DaFit.heart(data)?.let(::beat)
            DaFit.STEPS -> DaFit.steps(data)?.let { Status.watchSteps = it; onSteps(it) }
            MAKER -> header = DaFit.header(String(data))
        }
    }

    private val callback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, state: Int) {
            if (g != gatt) { g.close(); return }
            if (state == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) g.discoverServices()
            else if (state == BluetoothProfile.STATE_DISCONNECTED) lost()
        }
        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            if (g != gatt) return
            val heart = g.getService(SERVICE)?.getCharacteristic(MEASUREMENT)
            val daFit = g.getService(DaFit.SERVICE)
            if (heart == null && daFit == null) { lost(if (status == BluetoothGatt.GATT_SUCCESS) Status.HeartState.UNSUPPORTED else Status.HeartState.LOST); return }
            main.removeCallbacks(stuck)
            jobs.clear()
            heart?.let(::listen)
            if (daFit != null) {
                g.getService(INFO)?.getCharacteristic(MAKER)?.let { c -> jobs.add { it.readCharacteristic(c) } }
                daFit.getCharacteristic(DaFit.IN)?.let(::listen)
                daFit.getCharacteristic(DaFit.STEPS)?.let { c -> jobs.add { it.readCharacteristic(c) }; listen(c) }
                jobs.add { main.post(measure); false }
            }
            next(g)
        }
        override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) { if (g == gatt) next(g) }
        override fun onCharacteristicRead(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray, status: Int) {
            if (g != gatt) return
            if (status == BluetoothGatt.GATT_SUCCESS) received(c.uuid, value)
            next(g)
        }
        @Deprecated("Android 12")
        @Suppress("DEPRECATION")
        override fun onCharacteristicRead(g: BluetoothGatt, c: BluetoothGattCharacteristic, status: Int) { if (Build.VERSION.SDK_INT < 33) onCharacteristicRead(g, c, c.value ?: ByteArray(0), status) }
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) { if (g == gatt) received(c.uuid, value) }
        @Deprecated("Android 12")
        @Suppress("DEPRECATION")
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) { if (Build.VERSION.SDK_INT < 33) c.value?.let { onCharacteristicChanged(g, c, it) } }
    }

    companion object {
        fun uuid(short: String): UUID = UUID.fromString("0000$short-0000-1000-8000-00805f9b34fb")
        val SERVICE: UUID = uuid("180d")
        private val MEASUREMENT = uuid("2a37")
        private val NOTIFY = uuid("2902")
        private val INFO = uuid("180a")
        private val MAKER = uuid("2a29")
        private const val RETRY_MS = 8_000L
        private const val CONNECT_MS = 30_000L
        private const val MEASURE_MS = 20_000L
        private const val STEPS_WAIT_MS = 5_000L
        private const val QUIET_MS = 15_000L
    }
}
