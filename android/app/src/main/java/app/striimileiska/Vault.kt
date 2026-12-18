package app.striimileiska

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Asetukset. Osoite avaimineen on salattu avaimella, joka ei poistu puhelimen suojatusta muistista. */
class Vault(context: Context) {
    private val prefs = context.getSharedPreferences("leiska", Context.MODE_PRIVATE)

    var address: Address?
        get() = prefs.getString("address", null)?.let { stored ->
            runCatching {
                val raw = Base64.decode(stored, Base64.NO_WRAP)
                val cipher = Cipher.getInstance(MODE).apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, raw, 0, IV)) }
                val (origin, sensor, control) = String(cipher.doFinal(raw, IV, raw.size - IV)).split('\n')
                Address(origin, sensor, control)
            }.getOrNull()
        }
        set(value) {
            if (value == null) return prefs.edit { remove("address") }
            val cipher = Cipher.getInstance(MODE).apply { init(Cipher.ENCRYPT_MODE, key()) }
            val data = cipher.doFinal("${value.origin}\n${value.sensorKey}\n${value.controlKey}".toByteArray())
            prefs.edit { putString("address", Base64.encodeToString(cipher.iv + data, Base64.NO_WRAP)) }
        }

    var steps: Boolean
        get() = prefs.getBoolean("steps", false)
        set(value) = prefs.edit { putBoolean("steps", value) }

    /** Lähetys oli päällä. Jos puhelin tai päivitys sammutti sen, se jatkuu, kun sovellus avataan. */
    var sending: Boolean
        get() = prefs.getBoolean("sending", false)
        set(value) = prefs.edit { putBoolean("sending", value) }

    /** Bluetooth-laitteen osoite ja nimi */
    var heart: Pair<String, String>?
        get() = prefs.getString("heart", null)?.let { it to (prefs.getString("heartName", null) ?: it) }
        set(value) = prefs.edit { putString("heart", value?.first); putString("heartName", value?.second) }

    fun clear() {
        prefs.edit { clear() }
        KeyStore.getInstance(STORE).apply { load(null) }.deleteEntry(ALIAS)
    }

    private fun SharedPreferences.edit(change: SharedPreferences.Editor.() -> Unit) = edit().apply(change).apply()

    private fun key(): SecretKey {
        val store = KeyStore.getInstance(STORE).apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).apply { init(spec) }.generateKey()
    }

    private companion object {
        const val STORE = "AndroidKeyStore"
        const val ALIAS = "leiska"
        const val MODE = "AES/GCM/NoPadding"
        const val IV = 12
    }
}
