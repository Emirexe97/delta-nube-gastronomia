# Cajero móvil · Publicación del 17/12/2026

**Habilitado a las 15:42 ART** en el servicio de personal de `pedidos.deltanubeweb.com`. Las dos variantes de la dirección del QR pasaron de 404 a 200. Requiere el POS 0.1.51 o posterior. [Instrucciones para vincular un teléfono](../MODO_CAJERO.md).

## Qué cambió

- Versión del servidor: `cajero-fcbec97-20261217-r1`, sobre `web-hours-ecd839e662a3-20261215-r1`. Sólo se incorporaron `cashier-client.js`, `cashier-page.js` y `waiter-relay.js`. La página de Mozo conservó el mismo contenido.
- El proxy agregó únicamente `/cashier` y `/cashier/` al grupo de rutas de personal. No se habilitaron en los dominios de las tiendas. Se alineó el [ejemplo combinado](../../docker/web-sites/Caddyfile.example) con la configuración de personal.
- Se respaldaron y verificaron la configuración y la base. No había sesiones móviles ni pedidos en el servicio de personal al cambiar la imagen. Se conservaron el volumen, los registros y el servicio de tiendas. No se actualizó el POS instalado ni se usaron cuentas, impresoras o pedidos reales.

## Verificación

- Pasaron 96 pruebas locales de Pedidos y 42 en la imagen aislada. Se probó abrir una copia privada con la versión nueva y luego con la anterior, con control de integridad y comparación de registros.
- Siete recorridos de navegador en Chromium y los mismos siete en WebKit: alta nueva, revalidación de cuenta, retiro, envío con lista y costo propios, traspaso, confirmación con respuesta perdida, revocación y regresión de Mozo. Las cuentas, clientes y cajas fueron de prueba.
- Desde fuera del servidor se verificó HTTPS, el contenido de ambas páginas de Cajero y Mozo, el rechazo sin credenciales (401) y la ausencia de la página de Cajero en la tienda. También se comprobó la pantalla del PIN con dispositivos simulados.
- Se repitieron cuatro recorridos de alta y pedido con el HTML y la política de seguridad publicados. **Sólo la lectura de la página fue pública:** PIN, consultas y pedidos pasaron por el servicio local de ensayo. No es una vinculación de un teléfono físico contra una caja real. Falta validar ese paso y, si se usa, la salida de una sola comanda en papel.

## Operación y reversión

Evidencia en el directorio privado `operations/cajero-fcbec97-20261217-r1/` del servicio: `receipt.txt`, `tests.log`, `retry.log` y `retry.sha256`. El primer intento se revirtió automáticamente: Caddy genera distintas reglas internas para ocultar archivos al leer por entrada estándar y desde el archivo montado. Se verificó la versión anterior antes del segundo intento. El control corregido compara el JSON activo con el esperado cambiando únicamente las dos rutas, y verifica el archivo montado antes de recargar.

Si fuera necesario revertir, comparar la configuración vigente con la respaldada y retirar sólo las dos rutas agregadas. Validar y recargar Caddy respetando el archivo montado y las redes de tiendas. Volver a la imagen anterior de personal con el mismo volumen y comprobar Mozo, tiendas y Licencias. No restaurar SQLite sobre operaciones posteriores.
