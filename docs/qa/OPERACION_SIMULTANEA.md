# Hora pico con 5 y 10 mozos — 12/12/2026

**Bloqueo corregido y verificado en el entorno local de Windows.** La ráfaga que detenía a los cinco mozos tras 15 mesas completó las 25 sin pausas programadas. También se probaron diez mozos con 50 mesas. No se desplegó ni se instaló una nueva versión.

## Resultados de la última corrida de cada tamaño

| Comprobación | 5 mozos | 10 mozos |
| --- | ---: | ---: |
| Mesas ocupadas al mismo tiempo | 25 | 50 |
| Tandas enviadas / comandas de salón | 35 / 35 | 70 / 70 |
| Renglones persistidos / unidades en cocina | 103 / 115 | 205 / 229 |
| Cuentas de salón / cancelaciones | 23 / 2 | 48 / 2 |
| Traslados / retiros / delivery | 2 / 3 / 2 | 2 / 3 / 2 |
| Ventas cobradas | 28 | 53 |
| Cobros de salón durante una confirmación móvil | 7 | 11 |
| Total vendido | $480.200 | $843.900 |
| Efectivo esperado y contado, incluida apertura de $50.000 | $232.600 | $309.400 |
| Diferencia al cerrar | $0 | $0 |
| Mediana y p95 hasta poder agregar productos de nuevo | 800 / 1.308 ms | 819 / 1.342 ms |
| Mediana y p95 hasta entregar la comanda al controlador | 548 / 1.100 ms | 742 / 1.441 ms |
| Pico de memoria privada de Electron | 378 MiB | 400 MiB |

Son dos comercios ficticios independientes. En cada caso se abrieron cinco grupos de mesas y se volvieron a visitar los dos últimos. Se contrastó la selección móvil con las líneas del pedido, la impresión por tanda, la cuenta acumulada y el informe por producto y medio de pago. No hubo rechazos HTTP del servicio en las ráfagas, duplicaciones de comandas o cobros ni diferencias de productos. Se indujeron cortes antes y después de que el servicio recibiera un envío, una solicitud repetida, una tanda demorada con doble aprobación, un corte con borrador activo y un cobro repetido.

Las mediciones móviles van desde el primer envío hasta que el botón para agregar productos vuelve a estar habilitado. No incluyen los cinco casos con fallas inducidas en cada corrida. La referencia anterior con cinco mozos era 2.082 ms de mediana en la prueba con pausas. No se atribuye a la impresora física ni al servicio en producción el rendimiento de esta PC.

## Cambios y límites

- **Servicio:** hasta 32 solicitudes pendientes por comercio. El presupuesto de respuestas se calcula por tamaño, reservando el máximo mientras se trabaja. Bajo presión sólo se descartan consultas ya entregadas, no escrituras ni respuestas aún no consultadas. La cola que consulta el POS no recorre los resultados anteriores.
- **Celular:** espera brevemente el resultado sin sondear cada segundo. El POS puede incluir el detalle autorizado de la misma mesa y pedido al aceptar una tanda. Si falta, el móvil vuelve a consultarlo. La confirmación de la tanda no acredita la impresión.
- **Recuperación:** si caja está ocupada se informa y se vuelve a consultar con espera creciente. Una respuesta perdida no dispara otro envío. Sólo una consulta exitosa al POS con resultado de pedido ausente y el mismo turno habilita el reintento manual. Se mantiene la validación del acceso al cerrar caja.
- **Controles:** 69 solicitudes sin ventas ni bloqueos, incluyendo las cinco consultas que antes fallaban. Además se verificaron la saturación real con 32 pendientes, la recuperación al resolver una y la conservación de respuestas bajo presión de memoria.
- **Evidencia local:** en `docs/qa/evidence/operacion-simultanea-20261212/`, archivos `corregido-5-*`, `corregido-10-*` y `consultas-corregido.json`. Los archivos originales corresponden al diagnóstico previo.

## Diagnóstico anterior a la corrección

En tres corridas aceleradas se abrieron 15 mesas; al intentar abrir las cinco siguientes, los cinco celulares quedaron con «Agregar productos» deshabilitado. No hay un máximo de 15 mesas: el resultado depende del ritmo y de cuántas consultas se hagan.

### Qué impidió continuar

En la corrida instrumentada entraron 26, 47 y 64 solicitudes acumuladas en las tres primeras rondas. A los 22,3 segundos desde la primera vinculación, las consultas de las mesas 56 a 60 devolvieron HTTP 429 `queue_full`. También fallaron las consultas de impresión aunque la impresora simulada ya había recibido las 15 comandas. El móvil sugirió revisar la asignación de mesa o consultar en caja. No era evidencia de una impresión perdida.

El servicio conservaba los resultados para poder recuperarlos. Al calcular el cupo de 64 por comercio, contaba también solicitudes resueltas dentro de los últimos 120 segundos, incluso consultas y vinculaciones. Había otro límite de 32 pendientes. Ver [admisión corregida](../../apps/orders-service/src/waiter-relay.ts#L272) y [recuperación de mesa](../../apps/orders-service/src/waiter-page.ts#L876).

**Control sin ventas:** primero se vincularon cinco celulares y se cargó el estado inicial (10 solicitudes). Se abrieron y cerraron detalles de mesa 54 veces, esperando cada respuesta, sin cargar un solo producto. Al llegar a 64, la siguiente consulta falló en los cinco celulares. Al repetirla unos 123 segundos después de la primera vinculación, los cinco pudieron abrir la mesa sin reiniciar ni volver a ingresar el PIN. No se midió el instante exacto de recuperación.

### Referencia anterior con pausas

Se hicieron dos pausas reales de 125 segundos entre grupos. No se cambió el reloj ni el límite del servicio. Las siete rondas terminaron con 5, 10, 15, 20, 25, 18 y 10 mesas abiertas respectivamente. Después se cobraron las diez restantes.

| Control | Resultado |
| --- | --- |
| Cocina de salón | 35 envíos, 35 comandas, 103 renglones persistidos y 115 unidades, incluidas las de las dos mesas luego canceladas |
| Salón | 25 mesas, diez con segunda tanda, dos cambios de mesa, dos cancelaciones sin cobro, 23 cuentas impresas |
| Otras ventas | 3 retiros y 2 deliveries verificados en pedidos y pagos, no incluidos en las 35 comandas |
| Cobros | 28 ventas por $480.200; 13 cobros de salón coincidieron con un envío móvil todavía sin confirmar |
| Medios | Efectivo $182.600 · Transferencia $104.800 · Crédito $92.800 · Débito $100.000 |
| Caja | Apertura $50.000 · Esperado y contado $232.600 · Diferencia $0 |

**Productos.** Se comparó la selección prevista con el pedido enviado, las líneas guardadas en SQLite, el contenido de cada comanda, el acumulado por mesa, la cuenta y los informes. No se reprodujeron productos de más. En la mesa 61 la primera comanda tenía cinco productos y la segunda sólo ravioles y limonada. La cuenta tenía los siete por $22.050. Comparar la cuenta con la última comanda sola habría dado cinco productos aparentemente extra. No se puede atribuir otro incidente a esa causa sin sus comprobantes.

**Incidentes inyectados.** Se interrumpió una solicitud antes de que llegara y se perdió otra respuesta después de aceptarla; se reenvió un lote idéntico, se simuló un envío antiguo con doble aprobación y se perdió conexión con el borrador abierto. No se duplicaron las comandas. También se repitió un cobro con la misma clave y sólo quedó un pago.

**Tiempos.** De los 30 envíos sin fallas provocadas, mediana de 732 ms hasta el controlador simulado de cocina y 2.082 ms hasta volver a poder agregar productos en el celular. Percentiles 95 de 1.091 y 2.097 ms, respectivamente. Para 23 cobros de mesa, mediana de 7 ms y percentil 95 de 9 ms, sólo la llamada al POS. El pico de memoria privada de Electron fue de 371 MiB (575 muestras cada medio segundo). No incluye el servicio de pedidos ni los navegadores externos, ni representa una jornada prolongada.

## Cómo reproducir

Windows, compilación de desarrollo con dependencias instaladas, módulo SQLite de Electron preparado y navegadores de Playwright disponibles. Desde la raíz, con PowerShell, ejecutar por separado:

```powershell
corepack pnpm exec turbo run build
$env:GASTRONOMY_QA_RUSH="burst"
corepack pnpm exec playwright test tests/e2e/rush-night.spec.ts --workers=1 --trace=off --output=test-results/rush-burst
$env:GASTRONOMY_QA_RUSH="large"
corepack pnpm exec playwright test tests/e2e/rush-night.spec.ts --workers=1 --trace=off --output=test-results/rush-large
$env:GASTRONOMY_QA_RUSH="reads"
corepack pnpm exec playwright test tests/e2e/rush-control.spec.ts --workers=1 --trace=off --output=test-results/rush-reads
$env:GASTRONOMY_QA_RUSH="paced"
corepack pnpm exec playwright test tests/e2e/rush-night.spec.ts --workers=1 --trace=off --output=test-results/rush-paced
Remove-Item Env:GASTRONOMY_QA_RUSH
```

## Alcance y siguiente prueba

- Perfiles temporales de Electron, SQLite y servicio de pedidos local. Cinco o diez sesiones independientes de Chromium usan la página móvil mediante QR, una identificación inicial por mozo. Caja ejecuta las operaciones de escritorio mediante su API, no se midió el tiempo de un cajero haciendo clic. Los datos del comercio son ficticios.
- Se intercepta el documento que el POS entrega al controlador de impresión. Esto no prueba salida de papel, comportamiento de una impresora térmica, calidad del Wi-Fi ni rendimiento de teléfonos físicos. Tampoco reproduce un incidente histórico del comercio.
- **Siguiente prueba:** validar con celulares reales, Wi-Fi del salón e impresora térmica. Usar un comercio de prueba y no repetir el envío ante una salida de papel dudosa.
- Evidencia local en `docs/qa/evidence/operacion-simultanea-20261212/` (no versionada). Los JSON de caja expresan importes en centavos y tiempos en milisegundos.
