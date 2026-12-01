package com.logbookeqslexpress

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import com.logbookeqslexpress.nativebridge.AndroidEQSLGalleryBridge

class MainActivity : Activity() {
    private lateinit var webView: WebView
    private var pendingBackgroundStart = false
    private var pendingWebPermission: PermissionRequest? = null
    private var pendingLocationOrigin: String? = null
    private var pendingLocationCallback: android.webkit.GeolocationPermissions.Callback? = null
    private val appUrl = "https://logbook-eqsl-express-lu-1-tsb.vercel.app/"
    private val trustedHost = "logbook-eqsl-express-lu-1-tsb.vercel.app"
    private val audioPermissionRequest = 6101
    private val overlayPermissionRequest = 6102
    private val locationPermissionRequest = 6104

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this)
        webView.settings.javaScriptEnabled = true
        webView.settings.domStorageEnabled = true
        webView.settings.allowFileAccess = false
        webView.settings.allowContentAccess = false
        webView.settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
        webView.addJavascriptInterface(AndroidEQSLGalleryBridge(applicationContext), "AndroidEQSL")
        webView.addJavascriptInterface(AppControlBridge(), "LogBookApp")
        LogBookWebViewRegistry.attach(webView)

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                if (uri.scheme == "https" && uri.host == trustedHost) return false
                return try {
                    startActivity(Intent(Intent.ACTION_VIEW, uri))
                    true
                } catch (_: Exception) { true }
            }
        }
        webView.webChromeClient = object : WebChromeClient() {
            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    val trusted = request.origin.scheme == "https" && request.origin.host == trustedHost
                    val wantsAudio = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                    if (!trusted || !wantsAudio) {
                        request.deny()
                    } else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                    } else {
                        pendingWebPermission = request
                        requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), audioPermissionRequest)
                    }
                }
            }
            override fun onGeolocationPermissionsShowPrompt(origin: String, callback: android.webkit.GeolocationPermissions.Callback) {
                runOnUiThread {
                    val trusted = Uri.parse(origin).scheme == "https" && Uri.parse(origin).host == trustedHost
                    if (!trusted) {
                        callback.invoke(origin, false, false)
                    } else if (checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                        checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED) {
                        callback.invoke(origin, true, false)
                    } else {
                        pendingLocationOrigin = origin
                        pendingLocationCallback = callback
                        requestPermissions(
                            arrayOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION),
                            locationPermissionRequest
                        )
                    }
                }
            }
            override fun onPermissionRequestCanceled(request: PermissionRequest) {
                if (pendingWebPermission === request) pendingWebPermission = null
            }
        }

        setContentView(webView)
        if (savedInstanceState == null) webView.loadUrl(appUrl) else webView.restoreState(savedInstanceState)
    }

    private inner class AppControlBridge {
        @android.webkit.JavascriptInterface
        fun closeApp() { runOnUiThread { finishAndRemoveTask() } }

        @android.webkit.JavascriptInterface
        fun startBackgroundAudio() {
            pendingBackgroundStart = true
            runOnUiThread { continueBackgroundStart() }
        }

        @android.webkit.JavascriptInterface
        fun stopBackgroundAudio() {
            runOnUiThread {
                stopService(Intent(this@MainActivity, BackgroundCommunicationService::class.java))
                LogBookWebViewRegistry.dispatch("lb-native-background-stopped")
            }
        }

        @android.webkit.JavascriptInterface
        fun updateCommunicationState(label: String?, seconds: String?) {
            BackgroundCommunicationService.updateOverlayState(label ?: "RECIBIENDO", seconds ?: "0")
        }
    }

    private fun continueBackgroundStart() {
        if (!pendingBackgroundStart) return
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), audioPermissionRequest)
            return
        }
        if (Build.VERSION.SDK_INT >= 23 && !Settings.canDrawOverlays(this)) {
            startActivityForResult(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")), overlayPermissionRequest)
            return
        }
        val intent = Intent(this, BackgroundCommunicationService::class.java).setAction(BackgroundCommunicationService.ACTION_START)
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
        pendingBackgroundStart = false
        webView.post { webView.evaluateJavascript("window.dispatchEvent(new Event('lb-native-background-ready'))", null) }
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 6103)
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == locationPermissionRequest) {
            val origin = pendingLocationOrigin
            val callback = pendingLocationCallback
            pendingLocationOrigin = null
            pendingLocationCallback = null
            val granted = checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            if (origin != null && callback != null) callback.invoke(origin, granted, false)
            return
        }
        if (requestCode == audioPermissionRequest) {
            val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
            val webRequest = pendingWebPermission
            pendingWebPermission = null
            if (webRequest != null) {
                if (granted) webRequest.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) else webRequest.deny()
            }
            if (pendingBackgroundStart) {
                if (granted) continueBackgroundStart()
                else {
                    pendingBackgroundStart = false
                    webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('lb-native-background-error',{detail:{message:'Permiso de micrófono denegado'}}))", null)
                }
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == overlayPermissionRequest) {
            if (Build.VERSION.SDK_INT < 23 || Settings.canDrawOverlays(this)) continueBackgroundStart()
            else {
                pendingBackgroundStart = false
                webView.evaluateJavascript("window.dispatchEvent(new CustomEvent('lb-native-background-error',{detail:{message:'Falta el permiso de ventana flotante'}}))", null)
            }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        LogBookWebViewRegistry.detach(webView)
        super.onDestroy()
    }

    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        if (::webView.isInitialized && webView.canGoBack()) webView.goBack() else super.onBackPressed()
    }
}
