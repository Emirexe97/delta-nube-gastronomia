# Impresión de comandas y cuentas en rollo y en hoja

## Contrato

La UI solicita un documento semántico:

```text
KITCHEN_ORDER
CUSTOMER_BILL
```

`CASH_CLOSE_SUMMARY` y `REPORT_SUMMARY` quedan como extensiones futuras; no se
publican todavía en el contrato operativo.

El adapter Electron genera el ticket y usa una ventana oculta de impresión. El
renderer desconoce impresoras y ESC/POS.

## Garantía de persistencia

```text
guardar pedido
-> crear print_job QUEUED
-> commit
-> intentar imprimir
-> PRINTED o FAILED
```

Un fallo muestra que el pedido quedó guardado. El mismo `print_job` queda en
`FAILED`, conserva el error y aparece en la orden con la acción **Reintentar**.
Se toma el trabajo en `RECOVERING` y se registra el resultado del intento, sin
crear otro pedido ni otro cobro. Sólo se cuenta una salida si el sistema acepta
el envío o el operador confirma que salió en papel.

## Comanda completa o sólo agregados

Después de imprimir una comanda, **Reimprimir comanda** (también F7) permite elegir:

- **Sólo lo agregado**, seleccionada de forma predeterminada cuando hay pendientes:
  imprime líneas nuevas y aumentos de cantidad desde la última impresión exitosa.
  Si una línea pasó de 2 a 3 unidades, envía únicamente 1. El ticket lleva la marca
  **AGREGADO**, junto al número de pedido y la mesa o canal habituales.
- **Comanda completa**: imprime todos los productos actuales. Usarla también para
  comunicar cambios de observaciones o bajas de productos ya enviados.

El diálogo muestra los agregados pendientes y deshabilita la opción parcial si no
hay ninguno. La cuenta del cliente sigue incluyendo siempre el pedido completo.

Cada trabajo de cocina guarda el contenido y las cantidades al solicitarlo. Los
reintentos usan ese mismo contenido, aunque el pedido se edite mientras tanto.
Sólo un éxito actualiza el registro de cantidades enviadas; cancelar la vista
previa o fallar conserva los agregados pendientes. El registro persiste al cerrar
y reabrir la aplicación.

Las comandas impresas antes de esta función no tienen historial de cantidades:
deben imprimirse completas una vez para habilitar la opción parcial. No se
deducen sus cantidades a partir del pedido actual.

## Perfiles configurables

- perfiles independientes **Comanda de cocina** y **Cuenta del cliente**;
- vista previa, impresión directa mediante el controlador del sistema y, en macOS, impresión de la misma plantilla como imagen ESC/POS en una cola específica;
- impresora específica o predeterminada;
- cuatro formatos de papel para elegir por separado en cada perfil:

  | Formato | Uso | Salida |
  | --- | --- | --- |
  | Rollo térmico 57/58 mm | Comandera o tickeadora chica | Ticket continuo angosto (perfil histórico de 58 mm) |
  | Rollo térmico 80 mm | Ticketera estándar | Ticket continuo de 80 mm (72 mm imprimibles en la ruta gráfica) |
  | Hoja A5 · 148 × 210 mm | Cuenta o comanda en hoja chica | Hoja vertical con margen de 10 mm |
  | Hoja A4 · 210 × 297 mm | Cuenta, comanda o informe en papel de oficina | Hoja vertical con margen de 12 mm |

  En **Configuración > Impresión > Formato de papel**, elegí el tamaño para
  **Comanda de cocina** y **Cuenta del cliente**. El informe de caja usa el
  formato de la cuenta. En modo manual, pasar de rollo a hoja o viceversa vuelve a vista previa
  y quita la impresora anterior del borrador para no enviarle otro formato.
  Los ajustes instalados no cambian por actualizar. Para usar impresión directa,
  elegí el modo y el dispositivo correctos, usá **Imprimir prueba** y luego
  **Guardar configuración**.

  **Detectar automáticamente según impresora** adapta el diseño al papel
  configurado en la impresora elegida (o la predeterminada del sistema). Está
  activo en instalaciones nuevas; los perfiles anteriores conservan su formato
  fijo hasta que lo actives. Podés usarlo sólo para cocina o sólo para cuentas.
  Si cambiás la impresora en la vista previa, revisá el ticket ya adaptado y
  pulsá **Imprimir**. También podés usar impresión directa.

  Si la cola no informa un tamaño reconocido, se usa el **Formato de respaldo**,
  no otra impresora. No se deduce A4 sólo porque la impresora lo admite:
  se lee el papel configurado en el controlador, no el papel físicamente cargado.
  Las térmicas identificadas como POS58/POS80 pueden informar el ancho por el
  modelo. La detección no activa ESC/POS ni cambia copias, cortador o destino.

  A5 y A4 se paginan con el controlador del sistema: seleccioná en la impresora
  la bandeja con ese papel. No usan corte, avance ni ESC/POS.
- caracteres por línea, entre una y tres copias, corte completo/parcial y líneas de avance;
- módulo **Textos de impresión** con encabezado y pie independientes para comanda y cuenta;
- subtítulo, leyenda no fiscal y campos visibles configurables de la cuenta;
- comanda sin precios;
- pizza mitad y mitad con título propio y ambas variedades como detalle, sin repetirlas en el nombre ni generar observaciones; **OBS** conserva sólo las notas ingresadas manualmente;
- cuenta con subtotal, descuento, delivery y total;
- número, canal/mesa, mozo, hora de entrega, productos, mitades, modificadores con su
  alcance, observaciones y destino;
- marca `REIMPRESIÓN` al volver a emitir el mismo documento completo. La
  primera cuenta después de una comanda no es una reimpresión, ni al revés.

## Incidentes y reintentos

1. En **Configuración → Impresión**, pulsá **Actualizar impresoras**. No se
   pierden los cambios sin guardar. Si Windows informa una cola sin conexión,
   pausada, sin papel o con atasco, la impresión directa se detiene antes de
   enviar. Una impresora elegida por nombre no se reemplaza por otra.
   El estado depende de lo que comunique el controlador a
   [Windows](https://learn.microsoft.com/en-us/windows/win32/printdocs/printer-info-2)
   y de lo que reciba [Electron](https://www.electronjs.org/docs/latest/api/structures/printer-info).
2. Solucioná el problema y revisá el papel y la cola del sistema. Aunque el
   programa reciba una confirmación del controlador, no puede comprobar si el
   papel salió. Si el trabajo sigue en la cola, no lo envíes otra vez.
3. Si no salió, abrí el pedido y elegí **Reintentar** (fallo) o **Reanudar**
   (envío interrumpido). La comanda conserva su contenido original. Cancelar
   la vista previa de un reintento no borra el trabajo pendiente. Si falla
   cocina, se puede emitir la cuenta por separado, y viceversa.
4. Si verificaste que el ticket salió completo, elegí **Ya salió → Confirmar
   sin reenviar**. Esta acción queda en Auditoría y, para cocina, registra las
   cantidades de esa comanda como enviadas. No la uses sólo para ocultar el aviso.
5. **Reimprimir** es distinto: pide una nueva copia. Si falló el informe de
   caja, abrí el informe del turno en Historial y repetí sólo la impresión.
   En **Personalizar ticket**, el aviso y **Reintentar impresión** conservan las
   secciones seleccionadas. No repitas el cierre.

El POS muestra todos los trabajos sin resolver y los 100 éxitos más recientes.
Al reiniciar, los reintentos interrumpidos vuelven a `QUEUED`; nunca se reenvían
automáticamente. El trabajo conserva los datos originales de impresora y copias,
pero al reintentar se usa el perfil vigente. Revisalo si cambiaste de equipo.

### Prueba física antes de habilitar un comercio

En una caja de prueba, elegí cada impresora y su ancho de papel, imprimí una
prueba corta y comprobá margen, legibilidad, avance y corte. Enviá una comanda,
un agregado y una cuenta. Verificá en qué equipo sale cada documento y el
número de copias. Cerrá el turno de prueba e imprimí el informe. Si se usa un
cajón de dinero, comprobá su funcionamiento con el controlador del local.
La simulación de `tests/e2e/printer-recovery.spec.ts` no certifica hardware.

## Térmica ESC/POS por USB en Mac

Si la térmica imprime códigos o sigue avanzando, apagá la impresora y cancelá
los trabajos pendientes en el Centro de Impresión antes de reconectarla.
Verificá que la cola USB local de la impresora figure conectada.

1. Si tu térmica admite ESC/POS, abrí **Configuración > Impresión**. Elegí
   **Térmica ESC/POS (Mac)** y seleccioná la cola de la impresora por nombre.
   Hacelo en **Comanda de cocina** y **Cuenta del cliente** si ambas usan esa
   térmica. Los informes de caja usan el perfil de cuenta.
2. Para la Iridiscent POS de 80 mm, seleccioná **Rollo térmico 80 mm** y **Parcial**
   si usás el cortador.
3. Usá **Imprimir prueba** en cada perfil que cambiaste. Si sale un ticket
   corto y legible, pulsá **Guardar configuración** y probá una cuenta de
   mesa. La prueba usa los valores en edición; no los guarda.

Las comandas, cuentas e informes usan la misma plantilla gráfica que en Windows:
se conservan columnas, tamaños, negritas, separadores y textos personalizados.
No cambies el perfil de una PC Windows que ya imprime bien. En la Mac, **Térmica
ESC/POS (Mac)** requiere una impresora compatible con imágenes raster ESC/POS
(`GS v 0`); se envían franjas monocromáticas a la cola elegida, no un documento
PostScript. Cada comando raster se limita a 4 KiB incluida la cabecera (hasta
56 filas para 80 mm y 85 para 58 mm), sin cambiar los píxeles ni dividir el
trabajo de CUPS. No es un límite de los paquetes USB ni una confirmación de
impresión física. En este modo el ancho del papel determina el diseño; **Caracteres
por línea** no se aplica. Cada equipo conserva su propia selección de impresora.
Si la prueba no sale completa y legible, no sigas enviando trabajos: verificá
el modelo, el ancho y la compatibilidad con raster o usá el controlador del modelo.
La respuesta de CUPS confirma la recepción del trabajo, no la salida en papel.
Para comprobar la compatibilidad en el local, verificá una prueba corta y
cuentas/comandas seguidas en una ventana de prueba, sin recobrar pedidos.
Si los símbolos reaparecen con un hub multipuerto, probá la misma cola y perfil
con un adaptador USB-C a USB-A de datos directo, sin otros periféricos en el
medio. No cambies simultáneamente el controlador y el adaptador: el resultado
no permitiría aislar el origen.
En macOS, la vista previa gráfica comprueba la impresora seleccionada antes de
enviar el trabajo: bloquea colas RAW y también PostScript genérico cuando
detecta una térmica de tickets. Para impresión gráfica, usá una cola
con el controlador del modelo; el formato y el corte dependen de ese controlador.
