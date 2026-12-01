# LB COMUNICACION — prueba independiente Android

Esta aplicación es una prueba técnica separada del APK de LogBook. No cambia ni reemplaza la aplicación de producción.

## Qué comprueba
- Servicio foreground de tipo `mediaPlayback` y notificación persistente.
- Ventana `TYPE_APPLICATION_OVERLAY` sobre aplicaciones normales.
- Movimiento de la ventana y persistencia de su posición.
- Reproducción PCM local continua (tono de 440 Hz) desde un servicio, para comprobar si Android mantiene audio con la app minimizada y pantalla apagada.

## Qué NO hace todavía
- No inicia sesión en Supabase.
- No se conecta a las salas ham/11m.
- No implementa señalización WebRTC ni audio PCMU de la sala.
- Los controles de esta prueba no transmiten PTT real.

La prueba local de tono valida únicamente el comportamiento de Android con un servicio de audio. La conexión nativa real a LB COMUNICACION será una etapa posterior, después de comprobar el comportamiento del dispositivo.

## Instalación
El APK debug se genera con GitHub Actions desde `.github/workflows/android-device-test.yml`. Instala el artefacto en un Android de prueba. Android puede pedir autorización para instalar aplicaciones de esta fuente, notificaciones y «Mostrar sobre otras aplicaciones».

## Pasos
1. Abrir **LB Prueba Android**.
2. Autorizar «Mostrar sobre otras aplicaciones».
3. Pulsar «INICIAR SERVICIO EN SEGUNDO PLANO».
4. Pulsar «PROBAR AUDIO CONTINUO» y comprobar que se oye el tono.
5. Minimizar la aplicación, bloquear la pantalla y comprobar que el audio continúa.
6. Comprobar que la ventana flotante aparece sobre otra aplicación, moverla y volver a abrir la prueba para comprobar su posición.
7. Detener el tono y el servicio desde el panel flotante.

No se debe considerar superada la prueba de audio de sala hasta implementar y probar WebRTC nativo contra la señalización real de LogBook.
