package com.logbookeqslexpress.devicetest

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.IBinder
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.PI
import kotlin.math.sin

class BackgroundAudioTestService : Service() {
    private var windowManager: WindowManager? = null
    private var overlay: View? = null
    private var audioTrack: AudioTrack? = null
    @Volatile private var toneRunning = false
    private var toneThread: Thread? = null
    private val prefs by lazy { getSharedPreferences("overlay-position", MODE_PRIVATE) }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(NOTIFICATION_ID, notification())
        showOverlayIfAllowed()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START, null -> showOverlayIfAllowed()
            ACTION_TONE -> startTone()
            ACTION_STOP_TONE -> stopTone()
            ACTION_STOP -> { stopTone(); stopSelf() }
        }
        return START_NOT_STICKY
    }

    private fun notification(): Notification {
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val builder = if (Build.VERSION.SDK_INT >= 26)
            Notification.Builder(this, CHANNEL_ID) else Notification.Builder(this)
        return builder.setContentTitle("LB — prueba Android activa")
            .setContentText("Servicio de audio local y ventana flotante de prueba")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentIntent(open)
            .setOngoing(true)
            .build()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(CHANNEL_ID, "Prueba LB en segundo plano", NotificationManager.IMPORTANCE_LOW)
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun showOverlayIfAllowed() {
        if (!Settings.canDrawOverlays(this) || overlay != null) return
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(14, 10, 14, 10)
            setBackgroundColor(Color.rgb(24, 35, 48))
        }
        val header = TextView(this).apply {
            text = "LB · PRUEBA RX"
            textSize = 14f
            setTextColor(Color.WHITE)
            setPadding(4, 4, 4, 8)
        }
        val state = TextView(this).apply {
            text = "SERVICIO ACTIVO · SIN SALA"
            textSize = 11f
            setTextColor(Color.rgb(140, 230, 170))
            setPadding(4, 0, 4, 8)
        }
        val tone = Button(this).apply {
            text = "PROBAR AUDIO"
            setOnClickListener { startTone(); text = "AUDIO DE PRUEBA ACTIVO" }
        }
        val stopTone = Button(this).apply {
            text = "PARAR AUDIO"
            setOnClickListener { stopTone(); tone.text = "PROBAR AUDIO" }
        }
        val close = Button(this).apply {
            text = "CERRAR CONTROL"
            setOnClickListener { stopTone(); stopSelf() }
        }
        panel.addView(header)
        panel.addView(state)
        panel.addView(tone)
        panel.addView(stopTone)
        panel.addView(close)
        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            else WindowManager.LayoutParams.TYPE_PHONE,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = prefs.getInt("x", 24)
            y = prefs.getInt("y", 180)
        }
        header.setOnTouchListener(object : View.OnTouchListener {
            private var startX = 0
            private var startY = 0
            private var touchX = 0f
            private var touchY = 0f
            override fun onTouch(v: View, event: MotionEvent): Boolean {
                when (event.action) {
                    MotionEvent.ACTION_DOWN -> {
                        startX = params.x; startY = params.y
                        touchX = event.rawX; touchY = event.rawY
                        return true
                    }
                    MotionEvent.ACTION_MOVE -> {
                        params.x = startX + (event.rawX - touchX).toInt()
                        params.y = startY + (event.rawY - touchY).toInt()
                        windowManager?.updateViewLayout(panel, params)
                        return true
                    }
                    MotionEvent.ACTION_UP -> {
                        prefs.edit().putInt("x", params.x).putInt("y", params.y).apply()
                        return true
                    }
                }
                return false
            }
        })
        try {
            windowManager?.addView(panel, params)
            overlay = panel
        } catch (_: Exception) {
            overlay = null
        }
    }

    private fun startTone() {
        if (toneRunning) return
        val sampleRate = 16000
        val minBuffer = AudioTrack.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (minBuffer <= 0) return
        val bufferSize = maxOf(minBuffer, sampleRate / 2)
        val track = AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build())
            .setAudioFormat(AudioFormat.Builder()
                .setSampleRate(sampleRate)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build())
            .setBufferSizeInBytes(bufferSize)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .build()
        audioTrack = track
        track.play()
        toneRunning = true
        toneThread = Thread {
            val samples = ShortArray(1024)
            var phase = 0.0
            val step = 2.0 * PI * 440.0 / sampleRate
            while (toneRunning && !Thread.currentThread().isInterrupted) {
                for (i in samples.indices) {
                    samples[i] = (sin(phase) * 1800).toInt().toShort()
                    phase += step
                    if (phase >= 2.0 * PI) phase -= 2.0 * PI
                }
                track.write(samples, 0, samples.size)
            }
        }.apply { name = "LB-Local-Audio-Test"; start() }
    }

    private fun stopTone() {
        toneRunning = false
        try { toneThread?.join(300) } catch (_: InterruptedException) { Thread.currentThread().interrupt() }
        toneThread = null
        try { audioTrack?.pause(); audioTrack?.flush(); audioTrack?.release() } catch (_: Exception) { }
        audioTrack = null
    }

    override fun onDestroy() {
        stopTone()
        try { overlay?.let { windowManager?.removeView(it) } } catch (_: Exception) { }
        overlay = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val ACTION_START = "com.logbookeqslexpress.devicetest.START"
        const val ACTION_TONE = "com.logbookeqslexpress.devicetest.TONE"
        const val ACTION_STOP_TONE = "com.logbookeqslexpress.devicetest.STOP_TONE"
        const val ACTION_STOP = "com.logbookeqslexpress.devicetest.STOP"
        private const val CHANNEL_ID = "lb_device_test"
        private const val NOTIFICATION_ID = 9071
    }
}
