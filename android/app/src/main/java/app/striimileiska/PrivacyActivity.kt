package app.striimileiska

import android.app.Activity
import android.app.AlertDialog
import android.os.Bundle

class PrivacyActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        AlertDialog.Builder(this).setTitle(R.string.app_name).setMessage(R.string.privacy).setPositiveButton(R.string.ok, null).setOnDismissListener { finish() }.show()
    }
}
