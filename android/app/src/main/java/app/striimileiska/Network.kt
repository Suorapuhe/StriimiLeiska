package app.striimileiska

import android.annotation.SuppressLint
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.telephony.SubscriptionManager
import android.telephony.TelephonyCallback
import android.telephony.TelephonyDisplayInfo
import android.telephony.TelephonyManager

/** Yhteyden laji ja kentän vahvuus. Ei lue operaattoria, puhelinnumeroa tai Wi-Fi-verkon nimeä. */
class Network(context: Context) {
    private val connections = context.getSystemService(ConnectivityManager::class.java)
    private val phone = context.getSystemService(TelephonyManager::class.java).let { t ->
        // Kahden SIM-kortin puhelimessa luetaan se, jota data käyttää.
        val sim = SubscriptionManager.getDefaultDataSubscriptionId()
        if (sim == SubscriptionManager.INVALID_SUBSCRIPTION_ID) t else t.createForSubscriptionId(sim)
    }
    @Volatile private var display: TelephonyDisplayInfo? = null
    private val callback = object : TelephonyCallback(), TelephonyCallback.DisplayInfoListener {
        override fun onDisplayInfoChanged(info: TelephonyDisplayInfo) { display = info }
    }

    init { runCatching { phone.registerTelephonyCallback(context.mainExecutor, callback) } }
    fun close() { runCatching { phone.unregisterTelephonyCallback(callback) } }

    /** Laji ja palkit 0–4. Puhelinvalmistajien erot eivät saa kaataa lähetystä, joten virhe on sama kuin tuntematon. */
    fun read(): Pair<String?, Int?> = runCatching {
        val c = connections.getNetworkCapabilities(connections.activeNetwork) ?: return null to null
        when {
            c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> name(type(), display?.overrideNetworkType ?: 0) to phone.signalStrength?.level?.coerceIn(0, 4)
            c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi" to wifiBars(c.signalStrength)
            else -> null to null
        }
    }.getOrDefault(null to null)

    @SuppressLint("MissingPermission") // ilman lupaa heittää virheen, joka käsitellään
    private fun type(): Int = display?.networkType?.takeIf { it != TelephonyManager.NETWORK_TYPE_UNKNOWN }
        ?: if (Build.VERSION.SDK_INT >= 33) runCatching { phone.dataNetworkType }.getOrDefault(0) else 0

    companion object {
        fun name(type: Int, override: Int): String? = when (type) {
            TelephonyManager.NETWORK_TYPE_NR -> "5G"
            // 5G toimii usein 4G:n rinnalla, ja silloin puhelin näyttää sen erikseen.
            TelephonyManager.NETWORK_TYPE_LTE -> if (override == TelephonyDisplayInfo.OVERRIDE_NETWORK_TYPE_NR_NSA || override == TelephonyDisplayInfo.OVERRIDE_NETWORK_TYPE_NR_ADVANCED) "5G" else "4G"
            TelephonyManager.NETWORK_TYPE_UMTS, TelephonyManager.NETWORK_TYPE_HSDPA, TelephonyManager.NETWORK_TYPE_HSUPA,
            TelephonyManager.NETWORK_TYPE_HSPA, TelephonyManager.NETWORK_TYPE_HSPAP, TelephonyManager.NETWORK_TYPE_TD_SCDMA -> "3G"
            TelephonyManager.NETWORK_TYPE_GPRS, TelephonyManager.NETWORK_TYPE_EDGE, TelephonyManager.NETWORK_TYPE_GSM -> "2G"
            else -> null
        }
        fun wifiBars(dbm: Int): Int? = when {
            dbm == NetworkCapabilities.SIGNAL_STRENGTH_UNSPECIFIED || dbm >= 0 -> null
            dbm >= -55 -> 4
            dbm >= -66 -> 3
            dbm >= -77 -> 2
            dbm >= -88 -> 1
            else -> 0
        }
    }
}
