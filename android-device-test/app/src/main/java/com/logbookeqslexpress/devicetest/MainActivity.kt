package com.logbookeqslexpress.devicetest

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class MainActivity : Activity() {
    private lateinit var status: TextView
    private val requestNotifications = 41

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(28, 28, 28, 28)
        }
        val title = TextView(this).apply {
            text = "LB COMUNICACION\nPRUEBA ANDROID"
            textSize = 23f
            gravity = Gravity.CENTER
        }
        status = TextView(this).apply {
            text = "Esta prueba comprueba el servicio persistente, la ventana flotante y la reproducción de audio local. Todavía NO conecta con una sala ni transmite por radio."
            textSize = 15f
            setPadding(0, 24, 0, 24)
        }
        root.addView(title, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        root.addView(status, ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        root.addView(actionButton("1. AUTORIZAR VENTANA FLOTANTE") { requestOverlayPermission() })
        root.addView(actionButton("2. INICIAR SERVICIO EN SEGUNDO PLANO") { startBackgroundService() })
        root.addView(actionButton("3. PROBAR AUDIO CONTINUO") { sendServiceAction(BackgroundAudioTestService.ACTION_TONE) })
        root.addView(actionButton("DETENER PRUEBA") { stopService(Intent(this, BackgroundAudioTestService::class.java)); status.text = "Prueba detenida." })
        setContentView(root)
        refreshStatus()
        requestNotificationPermissionIfNeeded()
    }

    private fun actionButton(label: String, action: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        setOnClickListener { action() }
        rootLayoutParams()
    }

    private fun Button.rootLayoutParams() {
        layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            setMargins(0, 7, 0, 7)
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), requestNotifications)
        }
    }

    private fun requestOverlayPermission() {
        if (Settings.canDrawOverlays(this)) {
            status.text = "Permiso de ventana flotante concedido."
            return
        }
        startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
    }

    private fun startBackgroundService() {
        if (!Settings.canDrawOverlays(this)) {
            status.text = "Primero autoriza «Mostrar sobre otras aplicaciones»."
            requestOverlayPermission()
            return
        }
        val intent = Intent(this, BackgroundAudioTestService::class.java).setAction(BackgroundAudioTestService.ACTION_START)
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
        status.text = "Servicio iniciado. Puedes minimizar la prueba y comprobar la ventana flotante."
    }

    private fun sendServiceAction(action: String) {
        val intent = Intent(this, BackgroundAudioTestService::class.java).setAction(action)
        startService(intent)
        status.text = "Audio local de prueba solicitado. No es audio de la sala."
    }

    private fun refreshStatus() {
        status.text = if (Settings.canDrawOverlays(this)) {
            "Permiso de ventana flotante: concedido.\nPulsa INICIAR SERVICIO para continuar."
        } else {
            "Falta autorizar la ventana flotante.\nLa prueba no modifica LogBook instalado."
        }
    }

    override fun onResume() {
        super.onResume()
        if (::status.isInitialized) refreshStatus()
    }
}
