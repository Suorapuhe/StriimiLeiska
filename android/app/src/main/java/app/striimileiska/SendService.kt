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
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.GnssStatus
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.location.LocationRequest
import android.os.BatteryManager
import android.os.PowerManager
import android.os.SystemClock
import java.time.LocalDate
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import kotlin.math.abs

/** Lähettää sijainnin, akun, askeleet ja sykkeen myös näyttö kiinni. Näkyy aina ilmoituksena. */
class SendService : Service() {
    @Volatile private var worker: ScheduledExecutorService? = null
    private var wake: PowerManager.WakeLock? = null
    private var heart: Heart? = null
    @Volatile private var fix: Location? = null
    @Volatile private var beat: Int? = null
    @Volatile private var sentFix: Location? = null
    private var sentAt = 0L
    private var askedAt = 0L
    /** Tarkin tässä käynnistyksessä lähetetty karkea paikka, metreinä */
    @Volatile private var nearSent: Float? = null
    /** Lähettää heti odottamatta seuraavaa kierrosta */
    @Volatile private var sendNow: (() -> Unit)? = null
    /** Palvelin on kuitannut aloituksen. Vasta sen jälkeen se voi myös lopettaa. */
    @Volatile private var begun = false
    private var run = 0L
    private var hub: Hub? = null
    private var turn = Turn()
    private var turner: ScheduledExecutorService? = null
    private val compass = object : SensorEventListener {
        private val r = FloatArray(9)
        override fun onSensorChanged(e: SensorEvent) { runCatching { SensorManager.getRotationMatrixFromVector(r, e.values); turn.sensor(r) } }
        override fun onAccuracyChanged(s: Sensor?, accuracy: Int) {}
    }
    @Volatile private var listenedAt = 0L
    private var statusAt = 0L
    private var told: Messages.Phone? = null
    private var network: Network? = null
    private var stepsAt = 0L
    @Volatile private var watchSteps: Long? = null
    private var watchSent: Long? = null
    private var watchAt = 0L

    private val listener = object : LocationListener {
        override fun onLocationChanged(l: Location) { take(l) }
        // Yhden lähteen puuttuminen ei haittaa. Koko sijainnin tila luetaan joka kierroksella.
        override fun onProviderDisabled(provider: String) {}
        override fun onProviderEnabled(provider: String) {}
    }

    /** Vain määrä näytölle: kertoo, estävätkö seinät GPS:n vai onko vika muualla. */
    private val satellites = object : GnssStatus.Callback() {
        override fun onSatelliteStatusChanged(s: GnssStatus) { Status.satellites = (0 until s.satelliteCount).count { s.getCn0DbHz(it) > 0 } }
    }

    /** Paras tuore paikka jää voimaan: epätarkka verkkopaikka ei korvaa tarkkaa GPS-paikkaa. */
    private fun take(l: Location) {
        // Nopeus vain satelliiteista. Muut lähteet laskevat sen paikan heittelystä.
        if (l.provider == LocationManager.GPS_PROVIDER && l.accuracy <= 30 && age(l) < 5000) {
            turn.measured(if (l.hasSpeed()) l.speed else 0f, if (l.hasSpeedAccuracy()) l.speedAccuracyMetersPerSecond else null, l.accuracy, SystemClock.elapsedRealtime())
            if (l.hasBearing() && l.hasSpeed() && turn.moving) turn.course(l.bearing, l.speed)
        }
        val old = fix
        if (old != null && !Fixes.replaces(old.accuracy, age(old), l.accuracy)) return
        fix = l; Status.accuracy = l.accuracy.toInt()
        // Ensimmäinen paikka ja selvästi tarkempi arvio lähtevät heti, jotta kartta ei odota kierrosta.
        if (Fixes.first(sentFix != null, nearSent, l.accuracy, age(l))) sendNow?.invoke()
    }
    /** Ikä puhelimen käyntiajasta, joten väärässä oleva kello ei hylkää paikkaa. */
    private fun age(l: Location) = (SystemClock.elapsedRealtimeNanos() - l.elapsedRealtimeNanos) / 1_000_000

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) { Vault(this).sending = false; end(startId, intent.getBooleanExtra(TELL, true)); return START_NOT_STICKY }
        if (worker != null) return START_NOT_STICKY
        val address = Vault(this).address
        if (address == null || checkSelfPermission(ACCESS_FINE_LOCATION) != PERMISSION_GRANTED) { stopSelf(); return START_NOT_STICKY }
        begin(address)
        return START_NOT_STICKY
    }

    @SuppressLint("MissingPermission") // tarkistettu yllä
    private fun begin(address: Address) {
        run = System.currentTimeMillis(); begun = false; sentFix = null; nearSent = null; askedAt = 0; sentAt = 0; statusAt = 0; told = null; stepsAt = 0; watchSent = null; watchAt = 0; fix = null; beat = null
        val vault = Vault(this)
        val belt = vault.heart?.takeIf { checkSelfPermission(BLUETOOTH_CONNECT) == PERMISSION_GRANTED }
        startForeground(1, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION or if (belt != null) ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE else 0)
        Status.reset(); Status.running = true; vault.sending = true
        wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "StriimiLeiska:send").apply { acquire(MAX_HOURS * 3600_000L) }

        val locations = getSystemService(LocationManager::class.java)
        Status.gpsOn = locations.isLocationEnabled
        listen(locations)
        runCatching { locations.registerGnssStatusCallback(mainExecutor, satellites) }

        if (belt != null) heart = Heart(this, belt.first, { watchSteps = it }) { beat = it }.also { it.connect() }
        network = Network(this)
        val hub = Hub(address).also { this.hub = it }
        watchTurns(hub)
        val steps = if (vault.steps && Steps.available(this)) Steps(this) else null
        // Poikkeus lopettaisi ajastuksen kokonaan, joten yksi epäonnistunut kierros ohitetaan.
        val step = Runnable { runCatching { Status.gpsOn = locations.isLocationEnabled; wakeGps(locations); round(hub, steps) } }
        worker = Executors.newSingleThreadScheduledExecutor().also {
            it.scheduleWithFixedDelay(step, 0, 5, TimeUnit.SECONDS)
            sendNow = { runCatching { it.execute(step) } }
        }
    }

    /** Kääntyminen kulkee omassa jonossaan, jotta hidas viesti ei pysäytä sitä. */
    private fun watchTurns(hub: Hub) {
        val sensors = getSystemService(SensorManager::class.java)
        val s = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR) ?: sensors.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR) ?: return
        sensors.registerListener(compass, s, SensorManager.SENSOR_DELAY_UI)
        turner = Executors.newSingleThreadScheduledExecutor().also {
            it.scheduleWithFixedDelay({ runCatching { if (begun) turn.due(SystemClock.elapsedRealtime())?.let { d -> hub.post("/api/location", Messages.move(d)) } } }, 1000, 200, TimeUnit.MILLISECONDS)
        }
    }

    // Kaikissa puhelimissa yksi lähde ei riitä. Sisällä paikka tulee Wi-Fistä ja tukiasemista, ulkona GPS:stä.
    @SuppressLint("MissingPermission") // tarkistettu ennen palvelun käynnistystä
    private fun listen(locations: LocationManager) {
        val request = LocationRequest.Builder(2000).setQuality(LocationRequest.QUALITY_HIGH_ACCURACY).build()
        listenedAt = SystemClock.elapsedRealtime()
        for (p in PROVIDERS) runCatching {
            if (!locations.hasProvider(p)) return@runCatching
            locations.getLastKnownLocation(p)?.takeIf { age(it) < Fixes.FRESH_MS }?.let(::take)
            // Sama kuuntelija samaan lähteeseen korvaa vanhan pyynnön, joten GPS-haku ei ala alusta.
            locations.requestLocationUpdates(p, request, mainExecutor, listener)
        }
    }

    /**
     * Puhelin voi lakata antamasta paikkoja, vaikka lupa on voimassa. Silloin paikkaa kysytään itse puolen minuutin välein,
     * ja kuuntelu uusitaan harvemmin. Kuuntelua ei katkaista välissä: heikolla signaalilla GPS tarvitsee minuutteja.
     */
    @SuppressLint("MissingPermission")
    private fun wakeGps(locations: LocationManager) {
        val now = SystemClock.elapsedRealtime()
        val l = fix
        if (!Status.gpsOn || (l != null && l.accuracy <= Fixes.MAX_ACCURACY_M && age(l) < ASK_MS) || (askedAt != 0L && now - askedAt < ASK_MS) || now - listenedAt < (if (l == null && askedAt == 0L) 3000 else ASK_MS)) return
        askedAt = now
        if (now - listenedAt > RELISTEN_MS) mainExecutor.execute {
            if (worker == null) return@execute
            listen(locations)
        }
        // Ilman tarkkaa pyyntöä puhelin voi tyytyä tukiaseman paikkaan.
        val request = LocationRequest.Builder(0).setQuality(LocationRequest.QUALITY_HIGH_ACCURACY).setDurationMillis(ASK_MS).build()
        for (p in PROVIDERS - LocationManager.PASSIVE_PROVIDER) runCatching {
            if (locations.hasProvider(p)) locations.getCurrentLocation(p, request, null, mainExecutor) { found -> found?.let(::take) }
        }
    }

    /** Virransäästö voi sammuttaa paikannuksen, kun näyttö on kiinni. */
    private fun saver(): Boolean {
        val power = getSystemService(PowerManager::class.java)
        return !power.isInteractive && power.locationPowerSaveMode in listOf(PowerManager.LOCATION_MODE_GPS_DISABLED_WHEN_SCREEN_OFF, PowerManager.LOCATION_MODE_ALL_DISABLED_WHEN_SCREEN_OFF)
    }

    private fun round(hub: Hub, steps: Steps?) {
        val now = System.currentTimeMillis()
        val l = fix
        // Paikallaan riittää harvempi viesti: se säästää akkua ja Cloudflaren ilmaista päivärajaa.
        val moved = l != null && (sentFix == null || l.distanceTo(sentFix!!) > 4)
        val phone = phone()
        val changed = phone.charging != told?.charging || phone.net != told?.net
        val age = l?.let(::age) ?: Long.MAX_VALUE
        if (age > Fixes.FRESH_MS) Status.accuracy = null
        val near = l?.takeIf { Fixes.rough(it.accuracy, age) }?.let { Messages.Near(it.latitude, it.longitude, it.accuracy) }
        if (l != null && Fixes.usable(l.accuracy, age) && (moved || changed || now - sentAt > 30_000)) {
            if (report(hub.post("/api/location", Messages.location(l.latitude, l.longitude, l.accuracy, l.time.takeIf { age < 60_000 && abs(now - age - it) < 60_000 }, phone, !begun)))) {
                sentFix = l; sentAt = now; statusAt = now; told = phone; Status.sentAt = now; Status.phone = phone
            }
        } else if (changed || now - statusAt > 30_000 || (near != null && Fixes.first(sentFix != null, nearSent, near.accuracy, age))) {
            // Sisällä GPS voi puuttua. Laturi ja yhteys lähtevät silti, ja laturin muutos heti.
            if (report(hub.post("/api/location", Messages.status(phone, if (l != null && Fixes.usable(l.accuracy, age)) null else Fixes.reason(Status.gpsOn, saver(), l?.accuracy, age), l?.accuracy?.takeIf { age < Fixes.FRESH_MS }, !begun, near)))) { if (near != null) nearSent = minOf(nearSent ?: near.accuracy, near.accuracy); statusAt = now; told = phone; Status.phone = phone }
        }
        if (!begun) return
        beat?.let { beat = null; report(hub.post("/api/health", Messages.heart(it))) }
        // Kellon omat askeleet, jos Health Connectista ei saada askelia. Molemmat yhtä aikaa hyppisivät edestakaisin.
        watchSteps?.takeIf { Status.useWatch(steps != null, Status.stepsState, Status.steps) && (it != watchSent && now - watchAt > 20_000 || now - watchAt > 10 * 60_000) }?.let {
            if (report(hub.post("/api/health", Messages.steps(LocalDate.now().toString(), it)))) { watchSent = it; watchAt = now }
        }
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

    private fun report(result: Status.Net): Boolean {
        if (result == Status.Net.STOPPED) { if (begun) { Vault(this).sending = false; mainExecutor.execute { release(); stopSelf() }; Status.stoppedRemotely = true }; return false }
        Status.net = result
        if (result == Status.Net.OK) begun = true
        return result == Status.Net.OK
    }

    private fun phone(): Messages.Phone {
        val (battery, charging) = battery()
        val (net, signal) = network?.read() ?: (null to null)
        return Messages.Phone(battery, charging, net, signal, Turn.Move(turn.heading(), turn.speed(SystemClock.elapsedRealtime()) ?: 0f), run)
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

    /** Anturit kiinni heti. Palvelu elää vielä hetken, jotta lopetus ehtii perille ja tiedot poistuvat ruudulta. */
    private fun end(startId: Int, tell: Boolean) {
        val hub = hub; val run = run; val was = worker != null
        release()
        if (!tell || hub == null || !was) { stopSelf(startId); return }
        Thread {
            for (i in 0 until 4) {
                val r = hub.post("/api/location", Messages.stop(run))
                if (r != Status.Net.OFFLINE || Status.running) break
                Thread.sleep(2000)
            }
            stopSelf(startId) // ei sammuta, jos Aloita painettiin sillä välin
        }.start()
    }

    override fun onDestroy() { release(); super.onDestroy() }

    private fun release() {
        if (worker == null) return
        getSystemService(LocationManager::class.java).run { removeUpdates(listener); unregisterGnssStatusCallback(satellites) }
        getSystemService(SensorManager::class.java).unregisterListener(compass)
        turner?.shutdownNow(); turner = null
        heart?.close(); heart = null
        network?.close(); network = null
        sendNow = null
        worker?.shutdownNow(); worker = null
        wake?.let { if (it.isHeld) it.release() }; wake = null
        Status.running = false
    }

    companion object {
        private const val STOP = "stop"
        private const val TELL = "tell"
        private const val MAX_HOURS = 48
        private const val ASK_MS = 30_000L
        private const val RELISTEN_MS = 2 * 60_000L
        private val PROVIDERS = listOf(LocationManager.FUSED_PROVIDER, LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER)
        fun start(context: Context) { context.startForegroundService(Intent(context, SendService::class.java)) }
        /** `tell` = palvelin poistaa tiedot ruudulta. Ei, kun palvelu vain käynnistetään uudelleen asetuksen vaihduttua. */
        fun stop(context: Context, tell: Boolean = true) {
            Vault(context).sending = false
            if (Status.running) context.startService(Intent(context, SendService::class.java).setAction(STOP).putExtra(TELL, tell))
        }
    }
}
