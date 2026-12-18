package app.striimileiska

import android.Manifest.permission.BLUETOOTH_CONNECT
import android.annotation.SuppressLint
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import java.util.UUID

/** Syke vyöstä tai kellosta Bluetoothin vakiopalvelulla. Yhdistää itse uudelleen. */
@SuppressLint("MissingPermission") // lupa tarkistetaan ennen jokaista yhteyttä
class Heart(private val context: Context, private val device: String, private val onBeat: (Int) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private var gatt: BluetoothGatt? = null
    private var closed = false

    private val retry = Runnable { connect() }

    fun connect() {
        if (closed) return
        main.removeCallbacks(retry)
        gatt?.close(); gatt = null
        if (context.checkSelfPermission(BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) { Status.heartState = Status.HeartState.DENIED; return }
        val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
        if (adapter?.isEnabled != true) { Status.heartState = Status.HeartState.BLUETOOTH_OFF; main.postDelayed(retry, RETRY_MS); return }
        Status.heartState = Status.HeartState.CONNECTING
        gatt = adapter.getRemoteDevice(device).connectGatt(context, false, callback, android.bluetooth.BluetoothDevice.TRANSPORT_LE)
    }

    fun close() { closed = true; main.removeCallbacksAndMessages(null); gatt?.close(); gatt = null }

    private fun lost() {
        if (closed) return
        Status.bpm = null; Status.heartState = Status.HeartState.LOST
        main.removeCallbacks(retry); main.postDelayed(retry, RETRY_MS)
    }

    private fun beat(data: ByteArray) {
        val bpm = Messages.parseHeart(data) ?: return
        Status.bpm = bpm; Status.heartState = Status.HeartState.OK
        onBeat(bpm)
    }

    private val callback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, state: Int) {
            if (state == BluetoothProfile.STATE_CONNECTED && status == BluetoothGatt.GATT_SUCCESS) g.discoverServices()
            else if (state == BluetoothProfile.STATE_DISCONNECTED) main.post { if (g == gatt) lost() else g.close() }
        }
        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            val heart = g.getService(SERVICE)?.getCharacteristic(MEASUREMENT)
            val notify = heart?.getDescriptor(NOTIFY)
            if (notify == null) { main.post { lost() }; return }
            g.setCharacteristicNotification(heart, true)
            if (Build.VERSION.SDK_INT >= 33) g.writeDescriptor(notify, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
            else @Suppress("DEPRECATION") { notify.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE; g.writeDescriptor(notify) }
        }
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic, value: ByteArray) = beat(value)
        @Deprecated("Android 12")
        @Suppress("DEPRECATION")
        override fun onCharacteristicChanged(g: BluetoothGatt, c: BluetoothGattCharacteristic) { if (Build.VERSION.SDK_INT < 33) c.value?.let(::beat) }
    }

    companion object {
        private fun uuid(short: String) = UUID.fromString("0000$short-0000-1000-8000-00805f9b34fb")
        val SERVICE: UUID = uuid("180d")
        private val MEASUREMENT = uuid("2a37")
        private val NOTIFY = uuid("2902")
        private const val RETRY_MS = 8_000L
    }
}
