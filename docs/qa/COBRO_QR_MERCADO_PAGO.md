# Cobro QR conciliado · Mercado Pago Argentina

**Estado: desactivado por defecto. Piloto del 16/12/2026 en Mercado Pago Argentina, sin dinero real.** Se verificaron el vendedor de prueba, la sucursal `DNSUCQA01` (Delta Nube QA) y su caja `DNCAJAQA01` (Caja QR QA), activa en modo atendido `pdv`. El POS temporal confirmó **Prueba habilitada**.

**Ensayo aprobado con el proveedor oficial:** turno abierto con $0, pedido ficticio de retiro #1 por $1.800 ARS. Los dos primeros QR vencieron sin pago aplicado. El POS permitió volver a generar un QR para el mismo pedido solo después de confirmar el vencimiento. Con el comprador de prueba en el celular, el tercer QR se escaneó y el POS recibió la aprobación por consulta automática, sin intervención del cajero.

**Resultado esperado en modo prueba:** el POS mostró **Prueba aprobada · El saldo no cambió**. El pedido siguió impago con saldo de $1.800 y la caja abierta en $0. Esto comprueba la aprobación de prueba y el aislamiento de la venta, no una acreditación ni una liquidación de dinero real. No volver a cobrar porque el pedido de ensayo figure impago.

**Cancelación verificada con el proveedor oficial:** pedido de retiro #2 por $4.500 ARS, sin escanear ni pagar. Al cerrar y reabrir **Cobrar**, el POS recuperó la misma referencia y mantuvo bloqueados los otros medios. Tras confirmar la [cancelación del QR](https://www.mercadopago.com.ar/developers/es/reference/in-person-payments/qr-code/orders/cancel-order/post), el POS consultó la orden, mostró **QR cancelado** y habilitó **Volver a medios de pago**. El pedido siguió impago con saldo de $4.500, la caja en $0 y el pedido #1 sin cambios.

## Piloto de desarrollo: vincular una caja de prueba

1. En [Mercado Pago Developers](https://www.mercadopago.com.ar/developers/panel/app), elegir la aplicación argentina de **QR Code**. La creación de la aplicación y la aceptación de la declaración del titular son pasos separados del alta de la caja. Verificar que el vendedor y comprador sean de prueba. No habilitar producción.
2. Con el build local actualizado, ejecutar `node scripts/qr-lab.mjs` sin parámetros. Se abre una instancia de desarrollo con un perfil temporal nuevo. No usar el POS instalado. Al cerrarla se elimina el perfil local del ensayo, no los recursos de prueba que se hayan creado en Mercado Pago.
3. Dentro de la ventana **PILOTO QR · SOLO PRUEBAS**, completar el inicio del perfil descartable. Entrar en **Configuración → General → Configurar QR**. Elegir **Prueba**, ID externo `DNCAJAQA01` y el Access Token de **prueba** de la aplicación, únicamente en el campo de contraseña. Pulsar **Guardar QR**. Nunca pasar la clave por argumento, chat, captura o archivo.
4. Solo después de verificar que el vendedor argentino es de prueba, se consultan la sucursal `DNSUCQA01` y la caja `DNCAJAQA01`. Si faltan, el POS pide confirmación local antes de crear los recursos con una ubicación ficticia en Capital Federal y modo atendido (`pdv`). Si ya existen, deben coincidir con el piloto. No se reemplazan ni borran recursos. Ante un corte se vuelve a consultar antes de reintentar.
5. Verificar que aparezca **Prueba habilitada**. El alta termina aquí. Para el ensayo posterior, abrir caja con importe inicial cero y hacer la prueba de cobro descrita abajo. Para la [compra de prueba oficial](https://www.mercadopago.com.ar/developers/es/docs/qr-code/test-integration/test-purchase), usar exclusivamente la app del celular con el comprador de prueba. El perfil es desechable: resolver los QR pendientes antes de cerrar la aplicación.

**Solo alta o verificación remota:** `node scripts/qr-lab.mjs --alta` abre el verificador aislado de desarrollo, sin abrir la base del POS, guardar la credencial ni generar órdenes. Usar únicamente el campo protegido de esa ventana. Si no falta ningún recurso, el proceso es de solo lectura. Cerrar el verificador al terminar. La vinculación local sigue requiriendo el paso 3 en el POS piloto.

La [búsqueda de sucursales](https://www.mercadopago.com.ar/developers/es/reference/in-person-payments/qr-code/stores/search-store/get) puede indicar ausencia con `404 store_not_found`. Ningún otro rechazo habilita un alta. Si el recurso no figura inmediatamente después de crearlo, el piloto repite solo la lectura hasta dos veces. Ante un resultado incierto, volver a verificar con los mismos identificadores antes de considerar otra alta. La [búsqueda de cajas](https://www.mercadopago.com.ar/developers/es/reference/in-person-payments/qr-code/pos/search-pos/get) puede devolver `external_store_id` vacío; se exige siempre que el `store_id` interno coincida con la sucursal consultada.

El alta por API sigue la [guía de sucursal y caja](https://www.mercadopago.com.ar/developers/es/docs/qr-code/create-store-and-pos). No se activa en instalaciones empaquetadas ni en perfiles normales. Fuera del piloto, el POS solo verifica una caja existente.

## Cómo activarlo para una prueba

1. Usar una instalación de laboratorio y una aplicación del comercio con cuenta vendedora argentina de **prueba**, sucursal y caja activa en Mercado Pago. Identificar el **ID externo de la caja**, no el número interno ni el ID de sucursal.
2. Con permiso de configuración, entrar en **Configuración → General → Configurar QR**. Activar y mantener **Prueba · Sin dinero real**. Ingresar el ID externo y la credencial de prueba **solo en el equipo**. Nunca compartir claves por chat, en capturas, registros ni en archivos de ejemplo.
3. Pulsar **Guardar QR**. El POS verifica el vendedor argentino y el entorno mediante `/users/me` (sitio MLA y etiqueta de cuenta de prueba), y la pertenencia de la caja mediante `/v2/pos`. No infiere el entorno del prefijo del token. La credencial se guarda cifrada mediante Electron safeStorage y no se devuelve al navegador. Si cambia el equipo o el perfil del sistema operativo, puede requerirse una nueva vinculación.
4. Para deshabilitar, abrir **Gestionar QR**, apagar el interruptor y guardar. Se elimina la credencial de la configuración activa y se conserva el historial. Las copias anteriores pueden retener datos cifrados. Primero hay que resolver los QR pendientes.
5. El modo **Producción** exige confirmación explícita y credenciales del entorno correspondiente. No habilitar antes de las pruebas externas. Esta etapa cubre una cuenta propia; no implementa alta, autorización OAuth y renovación de tokens para comercios de terceros.

## Cómo cobrar y recuperar

- Con caja abierta y permiso de cobro, confirmar un pedido del turno, abrir **Cobrar** y generar el QR. Solo admite **el saldo completo pendiente**, en pesos argentinos, sin vuelto. No se ofrece para cobros a cargo del repartidor. Los medios manuales siguen disponibles sin un QR en curso.
- El cliente escanea la imagen de la orden dinámica. Mientras el cuadro está abierto y el QR sigue pendiente, el POS consulta el estado cada cinco segundos. Las consultas automáticas se pausan ante un error o al pedir confirmación de cancelación. **La imagen, un comprobante del cliente o una respuesta al alta no saldan el pedido.** Se valida la consulta de la orden y de su único pago, la cuenta, la caja, el importe y la referencia. Una aprobación en modo prueba no modifica la venta. En producción, el pago se registra como Mercado Pago · QR, no como efectivo. La entrega o el cierre de mesa se hacen aparte.
- Si no se pudo verificar la cuenta antes de crear la orden, no se reserva saldo. Si se corta Internet después de reservar, **no cobrar de nuevo**. Reabrir el pedido → **Cobrar → Consultar estado**. El intento se conserva al reiniciar. Si ya existe un ID, solo se consulta esa orden. Si se perdió la respuesta inicial, durante los primeros diez minutos la consulta explícita puede repetir el mismo pedido con la misma clave de idempotencia. Después, para una creación sin ID conocido, hace falta recuperar el ID original `ORD…` con Mercado Pago. Si no se consigue, escalar a soporte con la referencia local, sin modificar la base.
- Para cancelar un QR pendiente, elegir **Cancelar QR → Confirmar cancelación del QR**. Si se pierde la respuesta o la orden todavía figura pendiente, se oculta el código. Al volver la conexión, elegir **Consultar estado** sobre el mismo pedido. No repetir la cancelación ni cobrar por otro medio hasta verificar el resultado. Si aparece **QR cancelado**, elegir **Volver a medios de pago**. Si el cliente ya pagó, prevalece la acreditación verificada.
- La expiración solicitada es de diez minutos. El reloj de la PC por sí solo nunca libera un pedido. Mientras el resultado sea incierto se bloquean modificaciones, otros cobros del pedido, cambio de cuenta y cierre de la caja. No hay confirmación por webhook ni consulta en segundo plano con la ventana de cobro cerrada.
- La devolución remota y los contracargos quedan fuera de esta etapa. No se permite anular ni devolver solo en el POS un pago conciliado. Si hay una devolución externa, el POS no actualiza automáticamente ese pago: escalar para revisión contable.

## Cómo revisar y conciliar una liquidación

1. Desde **Informes y facturación → Reportes de ventas y extractos de cuenta → [Liquidaciones](https://www.mercadopago.com.ar/balance/reports/release)** de la cuenta vendedora, descargar un [reporte CSV](https://www.mercadopago.com.ar/developers/es/docs/reports/released-money/generate) para un período en el que ya se liberaron fondos. No usar «Todas las transacciones», una captura o un XLSX convertido. Conservar el CSV original fuera del repositorio, sin editarlo en Excel.
2. En **Configuración → General → Gestionar QR** (o **Configurar QR**) elegir **Revisar CSV** con permiso de configuración. No hace falta habilitar cobros en producción para leer el archivo. Máximo 5 MB, UTF-8, separador coma o punto y coma. Se toleran comillas, metadatos multilínea y columnas adicionales. Los encabezados no distinguen mayúsculas y no deben estar duplicados. Estas son las [columnas necesarias](https://www.mercadopago.com.ar/developers/es/docs/reports/released-money/report-fields):

   ```text
   DATE;SOURCE_ID;EXTERNAL_REFERENCE;RECORD_TYPE;DESCRIPTION;NET_CREDIT_AMOUNT;GROSS_AMOUNT
   ```

   Incluir también `NET_DEBIT_AMOUNT` y `CURRENCY` en la exportación para detectar débitos y verificar la moneda. Si aparece `CURRENCY` o `CURRENCY_ID`, debe ser ARS en las filas vinculadas. Usar fechas ISO e importes sin separadores de miles. Si falta el bruto, volver a exportar con `GROSS_AMOUNT`: no calcularlo a partir del neto.

3. **La vista previa no guarda cambios.** Muestra el bruto, el neto y la diferencia únicamente de los pagos nuevos que se pueden conciliar. No son los totales de la cuenta y la diferencia no se presume íntegramente comisión. **Descartar** o **Cerrar vista previa** termina la revisión sin escribir. Si solo se valida un reporte, detenerse aquí.
4. Para conciliar en el POS correspondiente, comprobar la vista previa y pulsar **Confirmar conciliación**. Solo se vinculan filas `release` / `payment` a un cobro ya registrado fuera de prueba, con referencia externa, ID de pago y bruto exactos y crédito positivo no superior al bruto. Se vuelve a leer el archivo y a validar el lote al confirmar. Si cambió el archivo o el conjunto a aplicar, hay contradicciones o falla una escritura, se rechaza el lote entero. La importación no genera ingresos, no cambia efectivo ni guarda el CSV.

### Interpretación de la vista previa

- **Repetidas:** el mismo pago con la misma fecha de liquidación, operación y neto no se suma de nuevo.
- **Sin pago coincidente:** filas de pago sin referencia de este POS, operaciones ajenas o de prueba. No se busca una coincidencia solo por el importe.
- **Otros movimientos:** saldos, totales, bloqueos, retiros, devoluciones, contracargos e impuestos no se aplican como ventas. Este importador no ajusta pagos previamente conciliados por devoluciones externas.
- **Para revisar:** si un pago local tiene un débito o falta un crédito positivo, no se concilia automáticamente aunque también figure un crédito de la misma operación. Revisarlo con el detalle del proveedor. La vista previa muestra hasta diez números de pedido pendientes de revisión.
- **Sin movimientos:** un CSV con solo el encabezado permite comprobar columnas, no una liquidación. Mercado Pago indica que [los reportes de cuentas de prueba no contienen movimientos](https://www.mercadopago.com.ar/developers/es/docs/reports/released-money/introduction).

### Evidencia del 17/12/2026

- **Ejemplo público, no exportación del comercio.** Se transcribieron dos filas de la [ilustración oficial](https://www.mercadopago.com.ar/developers/es/docs/reports/released-money/how-to-use) con una misma referencia externa. La vista previa las clasificó como dos filas sin coincidencia y no cambió la caja. Se probó por separado la variante con referencia local y crédito más débito: quedó para revisión en ambos órdenes.
- **Laboratorio aislado.** En Electron, un cobro simulado de $15.000 mostró $14.998 netos y $2 de diferencia. Se descartó la primera vista previa, se confirmó la segunda y al reimportar se reconoció la repetición sin una segunda imputación. En SQLite se forzó un fallo al escribir el segundo pago de un lote: no se aplicó ninguno. Tras reintentar y reiniciar se reconocieron los dos duplicados.
- **Límite:** lo anterior no certifica un CSV original de un vendedor ni una liquidación real. Para validar el archivo de un comercio usar una base aislada, informar solo conteos y no conservar copias, capturas con datos ni trazas. Un archivo sin pagos de este POS puede validar formato y exclusiones, no una coincidencia real.

## Recuperación ante cortes: pruebas locales

Se usaron perfiles temporales de Electron y datos ficticios. Los cortes se provocaron en un servidor HTTP local (`127.0.0.1`), no en la conexión del equipo con Mercado Pago. Se reinició el POS dos veces con la conexión de prueba interrumpida. No se simuló un apagón del equipo.

- **Alta sin respuesta:** el servidor recibió el pedido, pero cortó la conexión antes de devolver el ID. Tras reiniciar, el saldo siguió bloqueado. La consulta explícita reenvió el mismo contenido con la misma clave de idempotencia y recuperó una sola orden.
- **Consulta interrumpida:** el POS ocultó el código y no aceptó efectivo ni otro QR, incluso al reiniciar. Al reconectar, consultó el ID original sin crear una orden nueva.
- **Cancelación sin respuesta:** el servidor canceló la orden y cortó la conexión. El POS ofreció **Consultar estado** en lugar de repetir la cancelación. Alcanzó con consultar la orden para liberar los medios de pago, sin movimientos de caja. También se probó una primera respuesta todavía pendiente y el rechazo de un importe distinto.
- **Pago simultáneo y fallo local:** en pruebas separadas, una acreditación que se adelantó a la cancelación se reconoció una sola vez al reconectar. Un fallo forzado de escritura en SQLite revirtió la transacción; al reabrir la base y procesar dos veces la misma acreditación se registró un solo pago sin afectar el efectivo.

Para repetir las pruebas de interfaz con un build local actualizado: `pnpm exec playwright test tests/e2e/qr-network-recovery.spec.ts tests/e2e/qr-payments.spec.ts --workers=1 --trace=off`. La primera usa el servidor HTTP local y la segunda simula las respuestas en Electron. No usar un perfil de trabajo. Pruebas complementarias: `packages/database/src/qr-payments.test.ts`, `apps/desktop-shell/src/qr-test-pos.test.ts` y `apps/desktop-shell/src/mercado-pago-qr.test.ts`.

## Validación pendiente del circuito de cobro

- Validar un CSV original de Liquidaciones del vendedor con movimientos, en modo de vista previa y con base aislada. No confundir el ejemplo gráfico ni las pruebas sintéticas con una exportación oficial.
- Para una prueba con dinero real, obtener autorización independiente, acordar el procedimiento de devolución y verificar la conciliación con una liquidación efectiva. No distribuir a terceros sin completar el flujo de autorización del vendedor.
