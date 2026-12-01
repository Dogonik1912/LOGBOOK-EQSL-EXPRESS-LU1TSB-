package com.logbookeqslexpress

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.webkit.WebView
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONObject

/** Keeps the existing LogBook WebView/WebRTC session alive; it does not create a second radio engine. */
class BackgroundCommunicationService : Service() {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var windowManager: WindowManager? = null
    private var overlay: View? = null
    private var stateView: TextView? = null
    private var pttButton: Button? = null
    private val prefs by lazy { getSharedPreferences("lb-communication-overlay", MODE_PRIVATE) }

    override fun onCreate() {
        super.onCreate()
        runningService = this
        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(CHANNEL_ID, "LB COMUNICACION en segundo plano", NotificationManager.IMPORTANCE_LOW)
            channel.description = "Mantiene LB COMUNICACION activa mientras LogBook está minimizada."
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL_ID) else Notification.Builder(this)
        val notification: Notification = builder.setContentTitle("LB COMUNICACION activa")
            .setContentText("LogBook minimizada · teléfono desbloqueado")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentIntent(open).setOngoing(true).build()
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(NOTIFICATION_ID, notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        } else startForeground(NOTIFICATION_ID, notification)
        showOverlay()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> stopSelf()
            ACTION_START, null -> showOverlay()
        }
        return START_STICKY
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private fun showOverlay() {
        if (overlay != null || !Settings.canDrawOverlays(this)) return
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager

        // La ventana nueva ocupa como máximo aproximadamente la mitad de la
        // superficie de la versión anterior. El usuario puede ajustar el ancho.
        val minWidth = dp(112)
        val maxWidth = dp(154)
        val savedWidth = prefs.getInt("width", maxWidth).coerceIn(minWidth, maxWidth)
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(6), dp(5), dp(6), dp(5))
            setBackgroundColor(Color.rgb(18, 34, 42))
        }
        val header = TextView(this).apply {
            text = "LB COMUNICACION · MOVER"
            textSize = 9f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setPadding(dp(2), dp(2), dp(2), dp(3))
        }
        stateView = TextView(this).apply {
            text = "SALA ACTIVA"
            textSize = 9f
            gravity = Gravity.CENTER
            setTextColor(Color.rgb(135, 235, 165))
            setPadding(dp(2), dp(1), dp(2), dp(3))
        }
        pttButton = Button(this).apply {
            text = "PTT ALTERNAR · TOCAR PARA TX"
            isAllCaps = false
            textSize = 10f
            minHeight = dp(34)
            minimumHeight = dp(34)
            setPadding(dp(3), 0, dp(3), 0)
            setOnClickListener { LogBookWebViewRegistry.dispatch("lb-native-ptt-toggle") }
        }
        val sizeControls = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
        }
        fun sizeControl(label: String, change: Int): TextView = TextView(this).apply {
            text = label
            textSize = 16f
            gravity = Gravity.CENTER
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.rgb(55, 72, 80))
            layoutParams = LinearLayout.LayoutParams(0, dp(27), 1f).apply {
                setMargins(dp(2), dp(3), dp(2), dp(2))
            }
            setOnClickListener {
                val current = (panel.layoutParams?.width ?: savedWidth).coerceIn(minWidth, maxWidth)
                val next = (current + change).coerceIn(minWidth, maxWidth)
                val lp = panel.layoutParams
                if (lp != null) {
                    lp.width = next
                    try { windowManager?.updateViewLayout(panel, lp) } catch (_: Exception) { }
                }
                prefs.edit().putInt("width", next).apply()
            }
        }
        sizeControls.addView(sizeControl("−", -dp(12)))
        sizeControls.addView(sizeControl("+", dp(12)))

        val stop = TextView(this).apply {
            text = "DETENER"
            textSize = 9f
            gravity = Gravity.CENTER
            setTextColor(Color.LTGRAY)
            setPadding(dp(2), dp(3), dp(2), dp(1))
            setOnClickListener { stopSelf() }
        }
        panel.addView(header)
        panel.addView(stateView)
        panel.addView(pttButton)
        panel.addView(sizeControls)
        panel.addView(stop)

        val params = WindowManager.LayoutParams(savedWidth, WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT).apply {
            gravity = Gravity.TOP or Gravity.START
            x = prefs.getInt("x", 18)
            y = prefs.getInt("y", 150)
        }
        header.setOnTouchListener(object : View.OnTouchListener {
            private var startX = 0
            private var startY = 0
            private var touchX = 0f
            private var touchY = 0f
            override fun onTouch(view: View, event: MotionEvent): Boolean {
                when (event.action) {
                    MotionEvent.ACTION_DOWN -> { startX = params.x; startY = params.y; touchX = event.rawX; touchY = event.rawY; return true }
                    MotionEvent.ACTION_MOVE -> {
                        params.x = startX + (event.rawX - touchX).toInt()
                        params.y = startY + (event.rawY - touchY).toInt()
                        try { windowManager?.updateViewLayout(panel, params) } catch (_: Exception) { }
                        return true
                    }
                    MotionEvent.ACTION_UP -> { prefs.edit().putInt("x", params.x).putInt("y", params.y).apply(); return true }
                }
                return false
            }
        })
        try { windowManager?.addView(panel, params); overlay = panel } catch (_: Exception) { overlay = null }
    }

    private fun applyState(label: String, seconds: String) {
        stateView?.text = label
        pttButton?.text = when {
            label.startsWith("TRANSMITIENDO") -> "PTT ALTERNAR · TOCAR PARA FINALIZAR · " + seconds + " s"
            label.startsWith("OCUPADO") -> "PTT · SALA OCUPADA"
            else -> "PTT ALTERNAR · TOCAR PARA TX"
        }
        pttButton?.setBackgroundColor(if (label.startsWith("TRANSMITIENDO")) Color.rgb(170, 35, 35)
            else if (label.startsWith("OCUPADO")) Color.rgb(135, 82, 35) else Color.rgb(24, 115, 72))
        pttButton?.setTextColor(Color.WHITE)
    }

    override fun onDestroy() {
        try { overlay?.let { windowManager?.removeView(it) } } catch (_: Exception) { }
        overlay = null
        stateView = null
        pttButton = null
        runningService = null
        LogBookWebViewRegistry.dispatch("lb-native-background-stopped")
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val ACTION_START = "com.logbookeqslexpress.communication.START"
        const val ACTION_STOP = "com.logbookeqslexpress.communication.STOP"
        private const val CHANNEL_ID = "lb_background_communication"
        private const val NOTIFICATION_ID = 9072
        @Volatile private var runningService: BackgroundCommunicationService? = null

        fun updateOverlayState(label: String, seconds: String) {
            runningService?.let { service -> service.mainHandler.post { service.applyState(label, seconds) } }
        }
    }
}

object LogBookWebViewRegistry {
    @Volatile private var webView: WebView? = null
    fun attach(view: WebView) { webView = view }
    fun detach(view: WebView) { if (webView === view) webView = null }
    fun dispatch(eventName: String) {
        val safeName = eventName.replace(Regex("[^a-zA-Z0-9_-]"), "")
        webView?.post { webView?.evaluateJavascript("window.dispatchEvent(new Event(" + JSONObject.quote(safeName) + "))", null) }
    }
}
