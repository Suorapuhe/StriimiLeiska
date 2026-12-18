package app.striimileiska

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.coroutines.runBlocking

/** Tämän päivän askeleet Health Connectista. Se poistaa itse kaksoiskappaleet, kun puhelin ja kello laskevat samat askeleet. */
class Steps(context: Context) {
    private val client = if (available(context)) HealthConnectClient.getOrCreate(context) else null

    /** Tausta-lupa tarvitaan, jotta askeleet päivittyvät myös näyttö kiinni. */
    val permissions: Set<String> = buildSet {
        add(READ)
        if (client?.features?.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE) {
            add(HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND)
        }
    }

    /** Kutsu taustasäikeestä. */
    fun allowed(): Boolean = client != null && runBlocking { READ in client.permissionController.getGrantedPermissions() }

    /** Kutsu taustasäikeestä. null = ei askelia tältä päivältä */
    fun today(date: LocalDate): Long? {
        val start = date.atStartOfDay(ZoneId.systemDefault()).toInstant()
        val request = AggregateRequest(setOf(StepsRecord.COUNT_TOTAL), TimeRangeFilter.between(start, Instant.now()))
        return runBlocking { client!!.aggregate(request)[StepsRecord.COUNT_TOTAL] }
    }

    companion object {
        val READ = HealthPermission.getReadPermission(StepsRecord::class)
        fun available(context: Context) = HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE
    }
}
