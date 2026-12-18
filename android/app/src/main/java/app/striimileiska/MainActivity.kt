package app.striimileiska

import android.Manifest.permission.ACCESS_COARSE_LOCATION
import android.Manifest.permission.ACCESS_FINE_LOCATION
import android.Manifest.permission.BLUETOOTH_CONNECT
import android.Manifest.permission.BLUETOOTH_SCAN
import android.Manifest.permission.POST_NOTIFICATIONS
import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityManager
import android.app.AlertDialog
import android.app.ApplicationExitInfo
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.ActivityNotFoundException
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager.LayoutParams.FLAG_SECURE
import android.webkit.CookieManager
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.TextView
import android.widget.Toast
import androidx.health.connect.client.PermissionController
import java.text.DateFormat
import java.text.NumberFormat
import java.util.Date

/** Estää ruutukaappauksen, jotta ohjaus ei näy, jos puhelimen ruutu on striimissä. Testiversiosta voi ottaa kuvia. */
fun Activity.protect() { if (!BuildConfig.DEBUG) window.setFlags(FLAG_SECURE, FLAG_SECURE) }

class MainActivity : Activity() {
    private lateinit var vault: Vault
    private val main = Handler(Looper.getMainLooper())
    private val tick = object : Runnable { override fun run() { draw(); main.postDelayed(this, 1000) } }
    private var stopScan: (() -> Unit)? = null
    private val stepsContract = PermissionController.createRequestPermissionResultContract()

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        protect()
        vault = Vault(this)
        setContentView(R.layout.main)
        findViewById<View>(R.id.root).setOnApplyWindowInsetsListener { v, i ->
            val b = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            v.setPadding(b.left, b.top, b.right, b.bottom); WindowInsets.CONSUMED
        }
        text(R.id.version, getString(R.string.version, BuildConfig.VERSION_NAME))
        click(R.id.toggle) { if (Status.running) SendService.stop(this) else start() }
        click(R.id.panel) { startActivity(Intent(this, PanelActivity::class.java)) }
        click(R.id.paste) { paste() }
        click(R.id.forget) { forget() }
        click(R.id.steps) { steps() }
        click(R.id.heart) { heart() }
        click(R.id.battery) { try { startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) } catch (_: ActivityNotFoundException) { startActivity(Intent(Settings.ACTION_SETTINGS)) } }
    }

    override fun onStart() {
        super.onStart()
        if (fresh) { fresh = false; if (vault.sending && !Status.running && closedByUser()) vault.sending = false }
        // Päivitys tai puhelimen virransäästö sammuttaa lähetyksen. Se jatkuu, kun avaat sovelluksen.
        if (vault.sending && !Status.running && vault.address != null && granted(ACCESS_FINE_LOCATION)) SendService.start(this)
        tick.run()
    }
    override fun onStop() { main.removeCallbacks(tick); stopScan?.invoke(); super.onStop() }

    private fun click(id: Int, run: () -> Unit) = findViewById<Button>(id).setOnClickListener { run(); draw() }
    private fun text(id: Int, value: String) { val v = findViewById<TextView>(id); if (v.text.toString() != value) v.text = value }
    private fun show(id: Int, on: Boolean) { findViewById<View>(id).visibility = if (on) View.VISIBLE else View.GONE }
    private fun paint(id: Int, color: Int, text: Int) = findViewById<Button>(id).run { backgroundTintList = getColorStateList(color); setTextColor(getColor(text)) }
    private fun toast(id: Int) = Toast.makeText(this, id, Toast.LENGTH_LONG).show()
    private fun granted(p: String) = checkSelfPermission(p) == PERMISSION_GRANTED

    private fun draw() {
        val ready = vault.address != null
        val on = Status.running
        text(R.id.state, getString(if (!ready) R.string.state_empty else if (on) R.string.state_on else if (Status.stoppedRemotely) R.string.state_stopped else R.string.state_ready))
        for (id in listOf(R.id.toggle, R.id.panel, R.id.lines, R.id.battery, R.id.forget)) show(id, ready)
        text(R.id.toggle, getString(if (on) R.string.stop else R.string.start))
        paint(R.id.toggle, if (on) R.color.stop else R.color.sun, if (on) R.color.text else R.color.on_sun)
        text(R.id.paste, getString(if (ready) R.string.paste_new else R.string.paste))
        paint(R.id.paste, if (ready) R.color.quiet else R.color.sun, if (ready) R.color.text else R.color.on_sun)
        for (id in listOf(R.id.battery, R.id.forget)) paint(id, R.color.quiet, R.color.text)

        text(R.id.locationState, when {
            !on -> getString(R.string.off)
            Status.net == Status.Net.BAD_KEY -> getString(R.string.bad_key)
            Status.net == Status.Net.OFFLINE -> getString(R.string.no_net)
            !Status.gpsOn -> getString(R.string.gps_off)
            Status.accuracy == null -> listOfNotNull(getString(R.string.waiting_gps), sky()).joinToString(" ")
            Status.accuracy!! > Fixes.MAX_ACCURACY_M -> listOfNotNull(getString(R.string.gps_rough, Status.accuracy!!), sky()).joinToString(" ")
            Status.sentAt == null -> getString(R.string.gps_found)
            else -> getString(R.string.sent, DateFormat.getTimeInstance().format(Date(Status.sentAt!!)), Status.accuracy!!)
        })
        val phone = Status.phone
        text(R.id.phoneState, if (!on) getString(R.string.off) else if (phone == null) getString(R.string.phone_waiting) else listOfNotNull(
            phone.battery?.let { getString(R.string.phone_battery, it) },
            phone.charging?.let { getString(if (it) R.string.phone_charging else R.string.phone_unplugged) },
            phone.net?.let { n -> phone.signal?.let { getString(R.string.phone_net, n, it) } ?: n }).joinToString(", "))
        val health = Steps.available(this)
        show(R.id.steps, health)
        text(R.id.steps, getString(if (vault.steps) R.string.steps_off else R.string.steps_on))
        text(R.id.stepsState, when {
            !health -> getString(R.string.steps_missing)
            on && Status.watchSteps != null && Status.useWatch(vault.steps, Status.stepsState, Status.steps) -> getString(R.string.steps_watch, NumberFormat.getInstance().format(Status.watchSteps))
            !vault.steps -> getString(if (on && Status.heartState == Status.HeartState.OK) R.string.steps_no_watch else R.string.off)
            !on -> getString(R.string.steps_ready)
            else -> when (Status.stepsState) {
                Status.StepsState.READY -> getString(R.string.steps_ready)
                Status.StepsState.OK -> getString(R.string.steps_value, NumberFormat.getInstance().format(Status.steps ?: 0))
                Status.StepsState.NONE -> getString(R.string.steps_none)
                Status.StepsState.DENIED -> getString(R.string.steps_denied)
                Status.StepsState.ERROR -> getString(R.string.steps_error)
            }
        })
        val belt = vault.heart
        text(R.id.heart, getString(if (belt != null) R.string.heart_off else R.string.heart_pick))
        text(R.id.heartState, when {
            belt == null -> getString(R.string.off)
            !on -> getString(R.string.heart_ready, belt.second)
            else -> when (Status.heartState) {
                Status.HeartState.OK -> getString(R.string.heart_value, Status.bpm ?: 0)
                Status.HeartState.CONNECTING -> getString(R.string.heart_connecting)
                Status.HeartState.LOST -> getString(R.string.heart_lost)
                Status.HeartState.BLUETOOTH_OFF -> getString(R.string.bluetooth_off)
                Status.HeartState.DENIED -> getString(R.string.bluetooth_denied)
                Status.HeartState.UNSUPPORTED -> getString(R.string.heart_unsupported)
            }
        })
    }

    private fun paste() {
        val board = getSystemService(ClipboardManager::class.java)
        val address = board.primaryClip?.getItemAt(0)?.text?.let { Address.parse(it.toString(), BuildConfig.DEBUG) } ?: return toast(R.string.paste_bad)
        AlertDialog.Builder(this).setTitle(R.string.paste_title).setMessage(getString(R.string.paste_text, address.host))
            .setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.paste_yes) { _, _ ->
                board.clearPrimaryClip() // avaimet eivät jää muiden sovellusten luettaviksi
                Thread {
                    val link = Hub(address).link()
                    main.post {
                        if (link.address != null) { SendService.stop(this); CookieManager.getInstance().removeAllCookies(null); vault.address = link.address }
                        toast(if (link.address != null) R.string.saved else link.error)
                        if (!isDestroyed) draw()
                    }
                }.start()
            }.show()
    }

    private fun forget() {
        AlertDialog.Builder(this).setTitle(R.string.forget).setMessage(R.string.forget_text).setNegativeButton(R.string.cancel, null)
            .setPositiveButton(R.string.delete) { _, _ -> SendService.stop(this); CookieManager.getInstance().removeAllCookies(null); vault.clear(); draw() }.show()
    }

    private fun start() {
        if (granted(ACCESS_FINE_LOCATION)) return SendService.start(this)
        val ask = mutableListOf(ACCESS_FINE_LOCATION, ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT >= 33) ask += POST_NOTIFICATIONS
        requestPermissions(ask.toTypedArray(), LOCATION)
    }

    private fun sky() = Status.satellites?.let { getString(R.string.satellites, it) }

    private fun steps() {
        if (vault.steps) { vault.steps = false; restart(); return }
        val wanted = Steps(this).permissions
        // Android 14:stä alkaen Health Connect on osa puhelinta ja lupa kysytään kuten muutkin.
        if (Build.VERSION.SDK_INT >= 34) return requestPermissions(wanted.toTypedArray(), STEPS)
        try { @Suppress("DEPRECATION") startActivityForResult(stepsContract.createIntent(this, wanted), STEPS) } catch (_: ActivityNotFoundException) { toast(R.string.steps_missing) }
    }

    @Deprecated("Activityn oma tapa ilman lisäkirjastoa")
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(request, result, data)
        if (request != STEPS) return
        stepsAnswer(Steps.READ in stepsContract.parseResult(result, data))
    }

    private fun stepsAnswer(ok: Boolean) { if (ok) { vault.steps = true; restart() } else toast(R.string.steps_denied); draw() }

    private fun heart() {
        if (vault.heart != null) { vault.heart = null; restart(); return }
        if (granted(BLUETOOTH_SCAN) && granted(BLUETOOTH_CONNECT)) scan() else requestPermissions(arrayOf(BLUETOOTH_SCAN, BLUETOOTH_CONNECT), BLUETOOTH)
    }

    override fun onRequestPermissionsResult(request: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(request, permissions, results)
        if (request == LOCATION) { if (granted(ACCESS_FINE_LOCATION)) SendService.start(this) else toast(R.string.location_denied) }
        if (request == STEPS) stepsAnswer(granted(Steps.READ))
        if (request == BLUETOOTH) { if (granted(BLUETOOTH_SCAN) && granted(BLUETOOTH_CONNECT)) scan() else toast(R.string.bluetooth_denied) }
    }

    /** Uusi asetus voimaan, jos lähetys on jo päällä. */
    private fun restart() { if (Status.running) { SendService.stop(this, tell = false); main.postDelayed({ SendService.start(this) }, 700) } }

    @SuppressLint("MissingPermission") // kutsutaan vain luvan jälkeen
    private fun scan() {
        val manager = getSystemService(BluetoothManager::class.java)
        val adapter = manager?.adapter?.takeIf { it.isEnabled } ?: return toast(R.string.bluetooth_off)
        val scanner = adapter.bluetoothLeScanner ?: return toast(R.string.bluetooth_off)
        val found = mutableListOf<BluetoothDevice>()
        val names = ArrayAdapter<String>(this, android.R.layout.simple_list_item_1)
        val callback = object : ScanCallback() {
            override fun onScanResult(type: Int, r: ScanResult) {
                val sure = r.scanRecord?.serviceUuids.orEmpty().any { it.uuid == Heart.SERVICE || it.uuid == DaFit.SERVICE }
                add(r.device, r.device.name ?: r.scanRecord?.deviceName ?: if (sure) r.device.address else return, sure)
            }
            /** Laitteet, jotka varmasti kertovat sykkeen, tulevat listan alkuun. */
            fun add(d: BluetoothDevice, name: String, first: Boolean) {
                if (found.any { it.address == d.address }) return
                val i = if (first) 0 else found.size
                found.add(i, d); names.insert(name, i)
            }
        }
        // Toiseen sovellukseen (Da Fit) yhdistetty kello ei näy haussa, joten kytketyt ja paritetut laitteet lisätään itse.
        for (d in manager.getConnectedDevices(BluetoothProfile.GATT) + adapter.bondedDevices) callback.add(d, d.name ?: d.address, false)
        val dialog = AlertDialog.Builder(this).setTitle(R.string.heart_scan).setAdapter(names) { _, i ->
            vault.heart = found[i].address to (names.getItem(i) ?: found[i].address); restart(); draw()
        }.setNegativeButton(R.string.cancel, null).setOnDismissListener { stopScan?.invoke() }.show()
        val timeout = Runnable { if (found.isEmpty()) { toast(R.string.heart_none); dialog.dismiss() } else stopScan?.invoke() }
        stopScan = { stopScan = null; main.removeCallbacks(timeout); runCatching { scanner.stopScan(callback) } }
        main.postDelayed(timeout, 30_000)
        scanner.startScan(null, ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), callback)
    }

    /** Pakotit sovelluksen kiinni asetuksista: lähetys ei silloin jatku itsestään, vaan vasta Aloita-napista. */
    private fun closedByUser() = runCatching {
        getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, 0, 1).firstOrNull()?.reason == ApplicationExitInfo.REASON_USER_REQUESTED
    }.getOrDefault(false)

    private companion object { var fresh = true; const val LOCATION = 1; const val BLUETOOTH = 2; const val STEPS = 3 }
}
