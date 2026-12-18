package app.striimileiska

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Bundle
import android.view.WindowInsets
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout

/** Striimaajan näkymä. Näyttää vain oman osoitteen sivuja, muut linkit avaa selain. */
class PanelActivity : Activity() {
    private var web: WebView? = null

    @SuppressLint("SetJavaScriptEnabled") // oma sivu, jolla on tiukka CSP
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val address = Vault(this).address ?: return finish()
        protect()
        window.addFlags(FLAG_KEEP_SCREEN_ON)
        val view = WebView(this)
        view.setBackgroundColor(getColor(R.color.bg))
        view.settings.apply { javaScriptEnabled = true; allowFileAccess = false; allowContentAccess = false; setGeolocationEnabled(false) }
        view.webChromeClient = WebChromeClient()
        view.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(v: WebView, r: WebResourceRequest): Boolean {
                if ("${r.url.scheme}://${r.url.authority}" == address.origin) return false
                if (r.url.scheme == "https" && r.hasGesture()) try { startActivity(Intent(Intent.ACTION_VIEW, r.url)) } catch (_: ActivityNotFoundException) { /* ei selainta */ }
                return true
            }
            override fun onRenderProcessGone(v: WebView, d: RenderProcessGoneDetail): Boolean { finish(); return true }
        }
        val frame = FrameLayout(this).apply { addView(view) }
        frame.setOnApplyWindowInsetsListener { f, i ->
            val b = i.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
            f.setPadding(b.left, b.top, b.right, b.bottom); WindowInsets.CONSUMED
        }
        setContentView(frame)
        web = view
        CookieManager.getInstance().setCookie(address.origin, address.cookie) { web?.loadUrl(address.panel) }
    }

    override fun onDestroy() { web?.destroy(); web = null; super.onDestroy() }
}
