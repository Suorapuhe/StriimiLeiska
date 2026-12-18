package app.striimileiska

import android.Manifest.permission.ACCESS_FINE_LOCATION
import android.Manifest.permission.BLUETOOTH_CONNECT
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.location.LocationRequest
import android.os.BatteryManager
import android.os.PowerManager
import java.time.LocalDate
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/** Lähettää sijainnin, akun, askeleet ja sykkeen myös näyttö kiinni. Näkyy aina ilmoituksena. */
class SendService : Service() {
    private var worker: ScheduledExecutorService? = null
    private var wake: PowerManager.WakeLock? = null
    private var heart: Heart? = null
    @Volatile private var fix: Location? = null
    @Volatile private var beat: Int? = null
    private var sentFix: Location? = null
    private var sentAt = 0L
    private var statusAt = 0L
    private var told: Messages.Phone? = null
    private var network: Network? = null
    private var stepsAt = 0L

    private val listener = object : LocationListener {
        override fun onLocationChanged(l: Location) { fix = l }
        override fun onProviderDisabled(provider: String) { Status.gpsOn = false }
        override fun onProviderEnabled(provider: String) { Status.gpsOn = true }
    }

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) { stopSelf(); return START_NOT_STICKY }
        if (worker != null) return START_NOT_STICKY
        val address = Vault(this).address
        if (address == null || checkSelfPermission(ACCESS_FINE_LOCATION) != PERMISSION_GRANTED) { stopSelf(); return START_NOT_STICKY }
        begin(address)
        return START_NOT_STICKY
    }

    @SuppressLint("MissingPermission") // tarkistettu yllä
    private fun begin(address: Address) {
        val vault = Vault(this)
        val belt = vault.heart?.takeIf { checkSelfPermission(BLUETOOTH_CONNECT) == PERMISSION_GRANTED }
        startForeground(1, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION or if (belt != null) ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE else 0)
        Status.reset(); Status.running = true
        wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "StriimiLeiska:send").apply { acquire(MAX_HOURS * 3600_000L) }

        val locations = getSystemService(LocationManager::class.java)
        val provider = if (locations.hasProvider(LocationManager.FUSED_PROVIDER)) LocationManager.FUSED_PROVIDER else LocationManager.GPS_PROVIDER
        Status.gpsOn = locations.isLocationEnabled
        val request = LocationRequest.Builder(2000).setQuality(LocationRequest.QUALITY_HIGH_ACCURACY).build()
        locations.requestLocationUpdates(provider, request, mainExecutor, listener)

        if (belt != null) heart = Heart(this, belt.first) { beat = it }.also { it.connect() }
        network = Network(this)
        val hub = Hub(address)
        val steps = if (vault.steps && Steps.available(this)) Steps(this) else null
        worker = Executors.newSingleThreadScheduledExecutor().also {
            // Poikkeus lopettaisi ajastuksen kokonaan, joten yksi epäonnistunut kierros ohitetaan.
            it.scheduleWithFixedDelay({ runCatching { round(hub, steps) } }, 0, 5, TimeUnit.SECONDS)
        }
    }

    private fun round(hub: Hub, steps: Steps?) {
        val now = System.currentTimeMillis()
        val l = fix
        // Paikallaan riittää harvempi viesti: se säästää akkua ja Cloudflaren ilmaista päivärajaa.
        val moved = l != null && (sentFix == null || l.distanceTo(sentFix!!) > 4)
        val phone = phone()
        val changed = phone.charging != told?.charging || phone.net != told?.net
        if (l != null && now - l.time < 60_000 && (moved || changed || now - sentAt > 30_000)) {
            if (report(hub.post("/api/location", Messages.location(l.latitude, l.longitude, l.accuracy, l.time, phone)))) {
                sentFix = l; sentAt = now; statusAt = now; told = phone; Status.sentAt = now
            }
        } else if (changed || now - statusAt > 30_000) {
            // Sisällä GPS voi puuttua. Laturi ja yhteys lähtevät silti, ja laturin muutos heti.
            if (report(hub.post("/api/location", Messages.status(phone)))) { statusAt = now; told = phone }
        }
        beat?.let { beat = null; report(hub.post("/api/health", Messages.heart(it))) }
        if (steps != null && now - stepsAt > 3 * 60_000) {
            stepsAt = now
            Status.stepsState = try {
                val date = LocalDate.now()
                if (!steps.allowed()) Status.StepsState.DENIED
                else {
                    val count = steps.today(date)
                    Status.steps = count
                    if (count == null) Status.StepsState.NONE
                    else { if (!report(hub.post("/api/health", Messages.steps(date.toString(), count)))) stepsAt = now - 2 * 60_000; Status.StepsState.OK }
                }
            } catch (_: Exception) { Status.StepsState.ERROR }
        }
    }

    private fun report(result: Status.Net): Boolean { Status.net = result; return result == Status.Net.OK }

    private fun phone(): Messages.Phone {
        val (battery, charging) = battery()
        val (net, signal) = network?.read() ?: (null to null)
        return Messages.Phone(battery, charging, net, signal)
    }

    private fun battery(): Pair<Int?, Boolean?> {
        val i = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return null to null
        val level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        val plugged = i.getIntExtra(BatteryManager.EXTRA_PLUGGED, -1)
        return (if (level >= 0 && scale > 0) level * 100 / scale else null) to (if (plugged >= 0) plugged != 0 else null)
    }

    private fun notification(): Notification {
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("send", getString(R.string.channel), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        val stop = PendingIntent.getService(this, 1, Intent(this, SendService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, "send").setSmallIcon(R.drawable.ic_arrow).setContentTitle(getString(R.string.notify)).setContentIntent(open).setOngoing(true)
            .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(Notification.Action.Builder(null, getString(R.string.stop), stop).build()).build()
    }

    override fun onDestroy() {
        getSystemService(LocationManager::class.java).removeUpdates(listener)
        heart?.close()
        network?.close()
        worker?.shutdownNow()
        wake?.let { if (it.isHeld) it.release() }
        Status.running = false
        super.onDestroy()
    }

    companion object {
        private const val STOP = "stop"
        private const val MAX_HOURS = 48
        fun start(context: Context) { context.startForegroundService(Intent(context, SendService::class.java)) }
        fun stop(context: Context) { context.stopService(Intent(context, SendService::class.java)) }
    }
}
