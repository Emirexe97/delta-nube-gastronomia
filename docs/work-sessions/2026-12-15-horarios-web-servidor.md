# Publicación de horarios web · Servidor de pedidos

**15/12/2026, 19:41 ART.** Se actualizó únicamente el servicio `orders`. No se cambió la aplicación instalada, la versión del POS, los instaladores, el proxy, el DNS ni el servicio de licencias.

- Identificador: `web-hours-ecd839e662a3-20261215-r1`.
- Imagen: `sha256:0f4559147ee5259107bd4f474e42ffc89858243ad28cc85c02cc75377626d179`.
- Anterior: `waiter-halves-252f13f-20261210-r1`. Se conservaron la página, los estilos y el relay de Mozo de esa versión.
- Evidencia operativa en el VPS: `operations/web-hours-ecd839e662a3-20261215-r1/receipt.txt`, `web-tests.log` y `signed-hours-smoke.log` bajo la raíz del servicio.

## Verificación

- Compilación y tipos del servicio y sus dependencias, 109 pruebas locales. En la imagen candidata pasaron las 53 pruebas web y las 34 de compatibilidad de Mozo. Las mismas 34 también pasaron con la anterior.
- Una prueba adicional del relay más nuevo falla igual en ambas imágenes: requiere que el servidor espere la respuesta al recibir `Prefer: wait=3`. La versión pública no incluye esa mejora. El fallo se produce antes de la fase de carga de la prueba y no demuestra pérdida de pedidos.
- Se verificó la integridad y restauración de una copia privada de SQLite. El servicio anterior era previo a varias funciones web: la actualización agregó tablas y columnas compatibles. Se comprobó que el anterior podía volver a abrir la copia actualizada sin cambiar los registros. Quedó un respaldo consistente previo al reemplazo.
- Tras el cambio: servicio saludable, datos existentes, montajes y demás contenedores sin cambios. HTTPS de Mozo respondió 200 con el mismo contenido; la sesión sin credenciales devolvió 401.
- Con la imagen exacta publicada, aislada de la red y sin montar datos de producción, se registró un negocio ficticio (201) y se publicó una sola vez su catálogo con dos franjas y dos excepciones (200). Se verificaron catálogo y envío de pedido con hora argentina:

| Momento simulado | Resultado |
| --- | --- |
| Viernes 14:59 | Aceptado (201) |
| Viernes 15:00 | Rechazado por corte (409) |
| Viernes 19:00 | Aceptado (201) |
| Sábado 00:00 | Rechazado por feriado (409) |
| Domingo 11:00 | Aceptado por horario especial (201) |
| Domingo 13:00 | Rechazado al finalizar el horario especial (409) |

## Límite de esta publicación

El acceso público de `pedidos.deltanubeweb.com` atiende las rutas de Mozo; `/v1/web-catalog` sigue respondiendo 404 desde Internet. No se habilitaron comercios reales ni se crearon pedidos reales. Antes de distribuir el POS para uso con cartas públicas, validar [el alta, el dominio y el acceso HTTPS](../WEB_SITES_REGISTRATION.md) con una tienda piloto. [Guía de horarios](../qa/HORARIOS_WEB.md).

Si fuera necesario volver atrás, usar la imagen y configuración de la versión anterior solo para `orders`, con el mismo volumen. No restaurar automáticamente SQLite sobre datos más recientes. Verificar salud y el acceso de Mozo antes de cambiar el enlace de versión activa.
