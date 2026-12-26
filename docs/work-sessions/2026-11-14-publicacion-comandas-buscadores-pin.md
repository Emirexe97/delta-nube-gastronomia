# Comandas publicada: mesa por número, otra mitad y aviso de PIN

El usuario autorizó publicar tras comprobar que el servidor entregaba la página anterior. La actualización quedó activa y saludable en https://pedidos.deltanubeweb.com/waiter.

## Alcance acotado

Imagen gastronomy-orders:waiter-typed-d6d6d60-20261114, derivada de waiter-table-20261108-r1, con waiter-page.js y waiter-relay.js compilados de d6d6d6014eaa00ffca66cb49bf7a5ca0538360f6. El server.js anterior solo se modificó para pasar store.db al relay y persistir vínculos por hash.

No se reemplazaron el resto de Pedidos, licencias, proxy, escritorio ni instaladores. Se mantienen volumen gastronomy_web_sites_orders-data, secretos montados, red privada y ausencia de nuevos puertos de host.

## Verificación

- Typecheck/build de Pedidos y 28 pruebas locales correctas.
- 6/6 pruebas de relay/cierre/persistencia sobre la imagen exacta, sin red ni datos reales.
- Arranque con una copia aislada de la base: integridad correcta, esquema 2, 2 conexiones y 0 pedidos conservados.
- Tras publicar: contenedor healthy, integridad correcta y tabla de vínculos persistentes creada.
- HTTPS público: HTTP 200, 84.314 bytes, SHA-256 825c39482fdebc16cfc45ebc18b4e932dcffb51a18554c1a45a17c50d516687e, con número de mesa, buscador de otra mitad y progreso del PIN.
- Chromium móvil de 390 px con HTML público: indicador del PIN, mesa 12 por teclado y JAMON → Pizza Jamón, sin errores JavaScript. Todas las APIs de negocio de esa prueba se interceptaron y simularon localmente: no se crearon pedidos ni se usó un PIN real.

## Operación y reversión

- Release activa y enlace current: /home/deploy/gastronomy-web-sites/releases/waiter-typed-d6d6d60-20261114.
- Imagen: sha256:0d274ee9ee5b5155c419082d12c0aa7224b259554e7711dad34541795b5c32e2.
- Respaldo consistente: /home/deploy/gastronomy-web-sites/operations/waiter-typed-d6d6d60-20261114/orders-cutover.sqlite, permisos 0600. SHA-256 b5c3877d9721494efb76ea986ae251b213a23d20dd2fee736bfbd924799e5776.
- Recibo privado: receipt.json en la misma carpeta de operaciones.
- Reversión de código: ejecutar solo orders con Compose, override y release.env de /home/deploy/gastronomy-web-sites/releases/waiter-table-20261108-r1; comprobar salud/HTTPS y cambiar current después. No restaurar la base para revertir código.

La versión anterior guardaba vínculos solo en RAM. Se advirtió antes del reemplazo que algunos teléfonos podrían necesitar QR y PIN nuevos una vez. Los vínculos nuevos ya usan persistencia. Los teléfonos que mantienen la página anterior abierta deben recargarla.

Sin cambio de versión, nuevos instaladores, commit ni push por esta autorización de despliegue.
