# Piloto público de horarios web — 15/12/2026

**Resultado:** la caja de prueba sincronizó los horarios por HTTPS. La carta cambió de turno sin republicar y la caja recibió una única solicitud pendiente, sin generar venta. Se retiró la dirección temporal al terminar. **El POS instalado no se actualizó.**

## Alcance

- Se verificó por SHA-256 que los 20 archivos de ejecución del servicio y sus dependencias locales coincidían con el manifiesto de la [versión publicada](2026-12-15-horarios-web-servidor.md). Se ejecutó una instancia **aislada**, no la base ni el proceso de producción.
- Se registró «Café Piloto · Solo pruebas» con una autorización firmada de ensayo. La caja Electron usó un perfil nuevo y su sincronización automática real. Se guardaron las políticas mediante la misma interfaz interna que usa la pantalla de configuración. El editor y su persistencia se probaron por separado.
- La carta y el catálogo eran de lectura pública por HTTPS. El pedido se envió a la API desde la prueba con una autorización temporal, no desde el formulario de un cliente. Sin autorización se rechazaron el envío y la consulta de la bandeja (403). No se expuso la ruta de alta de tiendas.

## Recorrido completo

Hora argentina, reloj real. La carta se observó en Chromium a 390 × 844. Al guardar cambios se comprobó el catálogo y se notificó a la página que recuperó el foco. **Para la reapertura de las 20:32 se dejó la página abierta sin ninguna intervención.**

| Hora | Acción | Resultado comprobado |
| --- | --- | --- |
| 20:30:33 | Dos franjas: 12:00–15:00 y 20:32–00:00 | Revisión 3. Se ve la carta, no se puede agregar y se anuncia la reapertura de las 20:32. Envío rechazado (409). |
| 20:32:02 | Empieza el segundo turno | El navegador recibió el catálogo a las 20:32:01. Botón habilitado y aviso retirado al comprobarlos un segundo después. Misma revisión 3, sin nueva publicación. |
| 20:32:03 | Cierre excepcional del 15/12 | Revisión 4. Se anuncia el siguiente martes a las 12:00. El servidor vuelve a rechazar el pedido (409). |
| 20:32:08 | Horario especial de dos franjas con el turno de noche activo | Revisión 5. Pedir queda habilitado aunque el horario semanal ya solo incluya el mediodía. |
| 20:32:10–21 | Envío, reintento y recepción | Creación (201), reintento con el mismo identificador (200), una solicitud pendiente en la caja y acuse de recepción (200). |
| 20:32:36–38 | Quitar la excepción | Revisión 6. Rige otra vez el horario semanal, ya cerrado. Estado final `SYNCED`, una solicitud web y cero órdenes locales. |

Las cuatro modificaciones se observaron en el catálogo a los 1,94; 1,20; 2,64 y 15,27 segundos de iniciar el guardado. Son observaciones de una ejecución, **no un compromiso de tiempo de respuesta**. El servidor vuelve a validar el horario al recibir el pedido.

## Demoras y límites

En ensayos anteriores se cortó una lectura y en otro intento el botón no se habilitó en los 53 segundos posteriores a detectar la apertura en la API. No se aisló la causa de esa demora. Se registraron las lecturas del navegador y se evitó consultar el catálogo repetidamente durante la espera. En la ejecución completa, antes de abrir se registraron un 304 y un evento `net::ERR_ABORTED`; la primera consulta automática posterior a la apertura devolvió 200. La carta visible consulta cada 45 segundos; una falla puede demorar la actualización hasta un ciclo posterior.

Se verificó la baja del acceso (el marcador de salud dejó de responder, HTTP 502), sin procesos de túnel ni carpetas temporales de la caja o del servidor. No se modificaron Mozo, DNS, certificados, Licencias ni el proxy de producción.

**Antes de distribuir el POS:** probar con una sola licencia piloto y un subdominio dedicado en la [infraestructura definitiva](../WEB_SITES_REGISTRATION.md). Comprobar el alta, HTTPS, la publicación autenticada desde caja, la actualización de la pantalla tras un corte de red y la recepción única de un pedido. El ensayo temporal no valida esas rutas en el dominio real.

## Verificación y evidencia

Pasaron las pruebas de pedidos web (15), del servidor (94), de la carta y la caja en local (14) y el recorrido público completo. `pnpm typecheck` y `pnpm build` terminaron con 11 de 11 tareas correctas cada uno.

[Cómo repetir el ensayo](../../scripts/hosting/temporary-store/README.md#ensayo-de-sincronización-de-horarios). Evidencia local en `output/piloto-horarios-web-20261215/`: `corte.png`, `reapertura.png`, `feriado.png` y `horarios.json` (marcas de tiempo UTC, dirección ya retirada).
