# Pedidos simultáneos y Modo Cajero en teléfono u otra PC

## Trabajar desde dos PC

Usá **una sola caja de escritorio**. En la PC principal abrí el turno y dejá el POS en funcionamiento. La segunda PC usa el navegador: no necesita otro instalador, restaurar una copia ni acceder a la carpeta de datos de la primera. Ambas necesitan Internet y el servicio de Pedidos conectado.

1. En la principal, entrá a **Pedidos → Modo Cajero móvil** con permiso de configuración. Elegí al operador de la segunda PC. Para que pueda cobrar, marcá **Permitir cobros en esta caja** antes de tocar **Generar QR → Copiar enlace para otra PC**. La opción requiere permiso de cobro tanto del administrador que vincula como del operador elegido.
2. Pasale el enlace por un medio privado, sin incluir el PIN. En la segunda PC, abrilo en el navegador e ingresá el PIN del operador elegido. El enlace y el QR son la misma invitación: se usa una sola vez y vence en dos minutos. Para otro dispositivo, generá otra invitación.
3. Revisá que el dispositivo figure como **Pedidos y cobros**. Los accesos anteriores siguen siendo de sólo pedidos: para habilitarlos, revocalos y volvé a vincularlos. Al cerrar la caja vencen todos los accesos del turno.

## Pausar un pedido, cobrar una mesa y volver

Si te piden cobrar la mesa 7 mientras cargás un envío, no necesitás cerrar el pedido ni guardarlo a mano:

1. Desde el pedido, tocá **Buscar** o usá **Ctrl + K**, escribí `m7` y revisá la mesa seleccionada. Buscar, salir con **Esc** o imprimir una cuenta no pausa la carga.
2. Tocá **Cobrar** o presioná **F8**. Al cambiar al cobro, el borrador queda **En espera**. La pestaña muestra el cliente, el importe y el estado. No se confirma el pedido ni se envía a cocina.
3. Verificá el saldo, elegí el medio y cargá el importe recibido. Con **Volver al pedido después de cobrar** marcado, al confirmar el pago completo volvés al pedido interrumpido. **F8 no confirma el cobro**. Cobrar y cerrar una mesa son acciones diferentes.
4. Si preferís quedarte en la mesa o bandeja, desmarcá la opción antes de confirmar. Para retomar después, tocá la pestaña del cliente. Cancelar el cobro no cobra ni retoma automáticamente el pedido.

Si sólo querés interrumpir la carga, tocá **Pausar pedido**. En la PC, elegí la pestaña del cliente en **Borradores**; en Cajero web, su pestaña o **Retomar pedido** en la bandeja. No hace falta cambiar el estado por separado.

Si el pago se confirmó pero el borrador cambió de responsable o de versión, revisá la bandeja. **No repitas el cobro** para volver al pedido. En la web, si se perdió la respuesta usá **Verificar último cambio**.

## Imprimir otra cuenta mientras cobrás

Si estás cobrando la mesa 8 y te piden la cuenta de la 5, no cierres el cobro:

1. Tocá **Buscar** en la PC principal o **Buscar mesa o pedido** en Cajero web. Con teclado, usá **Ctrl + K** en cualquiera de los dos.
2. Escribí `m5` para la mesa 5 o `#12` para el pedido 12. También podés buscar por cliente o teléfono. Verificá el número y tocá **Imprimir cuenta** en el resultado correcto.
3. Si se acepta el envío y no cambiaste la búsqueda, volvés al cobro de la mesa 8 con los importes que ya escribiste. Si falla, el buscador queda abierto. **Esc** te devuelve al cobro. Antes de repetir la impresión, revisá si salió el ticket. En web, el aviso confirma la solicitud a caja, no la salida del papel.

Con **↑** y **↓** elegís el resultado. **Enter** abre la operación disponible y **F8** abre el cobro si está habilitado. Ninguno confirma el pago ni imprime desde el campo de búsqueda.

Si ya estás mirando el pedido, no hace falta buscar: en la PC principal usá **Cobrar** o **Imprimir cuenta** desde **Mesa en foco** (vista clásica) o **Pedido en foco**. En Cajero web, usá los botones de la bandeja de pedidos confirmados. La impresión web requiere permiso y una impresora directa configurada en la PC principal.

## Cobrar sobre la misma caja

Las dos PC pueden cobrar a la vez pedidos distintos. Cada cobro queda a nombre del operador que lo registró, dentro del mismo turno. Hay **un solo saldo y un solo cierre**, no dos arqueos por puesto. Si manejan efectivo en dos cajones, sumen ambos al contar el dinero del cierre en la PC principal. Las comandas se imprimen en las impresoras configuradas allí.

1. En la segunda PC, elegí **Cobrar** en un retiro o envío confirmado, o **Mesas → elegí la mesa → Cobrar mesa**. Si estás cargando una tanda, confirmala o descartala primero.
2. Revisá el detalle y el saldo. Elegí un medio de pago activo. En efectivo podés ingresar cuánto recibiste para calcular el vuelto o dejarlo en blanco si es exacto. Para tarjetas o transferencias, verificá el pago por fuera del sistema antes de registrarlo.
3. Tocá **Confirmar cobro** y esperá **Cobro confirmado**. Si el pedido o el saldo cambió, revisalo de nuevo. Si la respuesta se corta, usá **Verificar último cambio**; no cobres otra vez. Si no podés reconectar, revisá el estado del pedido en la PC principal antes de seguir.

El cobro no finaliza el pedido ni libera la mesa. La entrega, la finalización, la cuenta corriente y el cierre se gestionan en el POS principal. No hay cobro desconectado de la PC principal.

### Cobro mixto

En Cajero web, elegí **Tipo de cobro → Mixto** y al menos dos medios manuales distintos. Los importes deben cubrir exactamente el saldo, sin contar el vuelto. Para un saldo de $10.000, por ejemplo, cargá $6.000 de transferencia y tocá **Completar resto** en efectivo: se cargan $4.000. Si te entregan $5.000 en billetes, ingresá $5.000 como efectivo recibido: el vuelto es $1.000.

En la PC principal, elegí **Pago mixto**, escribí el importe en efectivo y tocá **Completar resto** en el otro medio. El botón sólo aparece si hay saldo para distribuir y el importe de destino está vacío. No registra dinero. Revisá los importes y confirmá una sola vez. El POS registra todas las partes juntas o ninguna.

### QR de Mercado Pago

La opción aparece si ya se configuró Mercado Pago en la PC principal. En **Tipo de cobro → QR de Mercado Pago**, comprobá el importe y el modo (prueba o real), tocá **Generar QR** y mostráselo al cliente. Este QR cobra el saldo completo; no forma parte de un mixto. No es el QR de vinculación del dispositivo.

- Esperá **Pago confirmado en caja**. Con el diálogo abierto se consulta automáticamente; también podés tocar **Consultar QR**. Una aprobación en modo prueba no acredita dinero.
- Mientras el QR esté pendiente, ninguna de las PC puede registrar otro cobro para ese pedido. **Cerrar** la ventana no lo cancela. Si se corta la conexión, reabrí **Cobrar** para recuperar el mismo QR. Si el estado es incierto, revisalo en la principal antes de continuar.
- Para cambiar de medio, tocá **Cancelar QR** y esperá la confirmación. Si el cliente pagó antes de la cancelación, prevalece la acreditación verificada.

### Devolución con PIN

En **Bandeja → Devoluciones**, seleccioná el pedido y el medio original, indicá un importe parcial o total y el motivo. Una persona con permiso de devolución debe ingresar su PIN. Quedan registrados el cajero y quien autorizó. Si se pierde la respuesta, tocá **Verificar último cambio** antes de volver a entregar dinero. La consulta del comprobante no necesita guardar ni reenviar el PIN.

Se ofrecen pagos manuales del turno abierto, hasta el neto disponible después de descontar el vuelto y lo ya devuelto. Los cobros individuales por consumos, la cuenta corriente, los pagos a cargo del repartidor y los envíos ya liquidados requieren revisión en la principal. **Registrar una devolución no hace un reintegro electrónico**. Los QR de Mercado Pago no se devuelven sólo en caja.

## Atajos del cajero

- **Bandeja:** buscá por número de pedido, nombre o teléfono. Los filtros **Todos**, **Borradores** y **Por cobrar** muestran cuántos coinciden. El último aparece sólo si el puesto tiene permiso de cobro.
- **Mesas:** buscá por número, nombre de mesa o mozo y tocá la mesa. Usá **Cambiar mesa** para volver al listado. Si ya cargaste productos, revisá el destino antes de aceptar el cambio.
- **Carta:** tocá **+1** para sumar un producto simple. Si buscaste y quedó un único resultado con la carta completa, también podés presionar **Enter**. Tocá el nombre para elegir cantidad, agregar una nota o personalizarlo. Las mitades y los combos siempre abren sus opciones.
- **Frecuentes:** muestra hasta 12 productos por unidades vendidas en los últimos 90 días. No cuenta borradores ni pedidos anulados. Cada mitad suma media unidad. Si todavía no hay ventas, usá **Todos**.
- **Agregar cliente:** escribí el nombre, la dirección o el teléfono. En el puesto web se buscan al menos tres letras o cuatro dígitos. Usá las flechas y **Enter**, o tocá una coincidencia. Para cargar un contacto ocasional podés escribir los datos sin crear una ficha permanente.
- **Envío:** revisá la dirección principal y su costo. Tocá otra dirección guardada o **Otra dirección** para este pedido. En la PC, **Guardar datos** aplica la edición; en la web el borrador se guarda automáticamente. Comprobá el total actualizado antes de confirmar.
- **F7** en un retiro o envío en carga equivale a **Confirmar e imprimir**. Es una confirmación del pedido, no una vista previa ni un cobro.
- **Tanda:** ajustá las cantidades con **−** y **+** antes de confirmar. En el teléfono, el botón inferior muestra las unidades y el total estimado. Los cambios de la tanda no se envían hasta confirmar.

## Cargar mesas a nombre de un mozo

El botón de enlace, la pestaña **Mesas** y la autorización de cobro requieren la actualización del POS y del servicio de Pedidos que incluye estas funciones. No alcanza con la versión mínima para retiros y envíos.

1. Activá **Salón** en el POS y configurá mesas y usuarios activos con rol **Mozo**. En el navegador o teléfono vinculado como Cajero, tocá **Mesas**.
2. Elegí una mesa libre y un **Mozo responsable**. Si ya está abierta, conserva a su mozo. Las mesas no disponibles se revisan en caja.
3. Cargá productos de la carta de salón y revisá la tanda. **Abrir mesa** o **Agregar a la mesa** confirma el consumo sin imprimir. Si hay impresora directa, **Confirmar e imprimir tanda** pide la comanda sólo de lo agregado. No se pide nombre ni teléfono de cliente.
4. El mozo ve la mesa como propia; el sistema registra quién hizo la carga. Si la mesa cambió en otro puesto, volvé a seleccionarla y revisá los productos antes de confirmar. La tanda sin enviar queda sólo en la pantalla actual; no reservás la mesa ni generás un borrador al elegirla.

## Imprimir con la mesa abierta

Esta función requiere una versión del POS posterior a la **0.1.56** que incluya impresión de mesas desde Cajero. Actualizar la web por sí sola no habilita los botones. En **Modo Cajero → Mesas**, elegí la mesa. Si tenés una tanda sin enviar, confirmala o descartala primero.

- **Imprimir comanda** envía a cocina todos los productos de la mesa que requieren preparación. Si ya salió una comanda, **Reimprimir comanda** imprime la comanda completa marcada como **REIMPRESIÓN**. Para enviar sólo lo nuevo, usá **Confirmar e imprimir tanda**.
- **Imprimir cuenta** envía el detalle con precios y total a la impresora de cuentas. No registra un cobro ni libera la mesa. También podés pedir otra copia con **Reimprimir cuenta**.

Podés imprimir hasta que se cierre la mesa, incluso si está pagada. Necesitás permiso de reimpresión, no de cobro. En la PC principal, configurá la impresión directa y elegí la impresora de cada documento. Si se corta la conexión, usá **Verificar último cambio** antes de pedir otra copia. Si la impresión falla, revisá el trabajo en la PC principal.

## Atender otra llamada sin perder el pedido

1. En **Pedidos**, empezá un retiro (**F3**) o un envío (**F4**). El catálogo aparece primero. Buscá por nombre o código y agregá los productos. Abrir y cerrar el catálogo sin cargar nada no crea un pedido.
2. Tocá **Agregar cliente**. Al elegir una ficha se completan sus datos. Revisá la dirección de envío y elegí el canal con los botones visibles. En la PC, **Guardar datos** te devuelve a los productos; en la web, usá **Volver a productos**. Si la llamada se interrumpe, podés dejar el pedido en espera. El canal es una etiqueta: no lee mensajes ni llamadas.
3. En la PC usá **+ Retiro** o **+ Envío**; en Cajero web, **+ Otro pedido**. El borrador anterior queda en espera y conserva sus productos, notas, datos parciales y total. Volvé desde su pestaña.
4. Revisá los avisos de teléfono repetido y demora. En caja se marca el borrador a los 10 minutos o al vencer la hora prometida. Un aviso no confirma ni cancela nada.

## Sumar a otra persona desde un teléfono

Usá el POS de escritorio **0.1.51 o posterior** y el servicio de Pedidos con Cajero habilitado. La PC y el teléfono necesitan Internet. No hace falta instalar una aplicación en el celular, publicar la tienda, activar Salón ni tener impresora.

1. Con la caja abierta, alguien con permiso de administrar configuración entra a **Pedidos → Modo Cajero móvil**, elige al empleado y toca **Generar QR**. El empleado debe ser un usuario activo de caja, encargado o administración, con PIN propio y permisos de creación y edición de pedidos.
2. El empleado escanea el QR con la cámara e ingresa su PIN. El QR es de un solo uso y vence a los dos minutos. Generá uno por dispositivo. No compartas el QR con clientes.
3. Tocá **Nuevo pedido**, elegí **Retiro** o **Envío** y cargá los productos. Después tocá **Asignar cliente** o **Cliente** en la barra inferior. Podés buscar por cuatro o más dígitos del teléfono y elegir una dirección. Para repetir un pedido anterior a precios actuales, buscá al cliente antes de sumar productos y revisá el domicilio.
4. Para salir sin confirmar, usá **Pausar pedido**. Para enviar el pedido a caja, elegí **Confirmar pedido** o **Confirmar e imprimir comanda**. La segunda opción solicita la impresión en caja. Ninguna cobra.

### Si no podés vincular el teléfono

- **No aparece Modo Cajero móvil:** revisá la versión de la PC y entrá con un usuario que pueda administrar la configuración. La demostración no permite vincular teléfonos.
- **“El servicio seguro para teléfonos no está configurado”:** si usás una cuenta de negocio, con la PC conectada entrá a **Mi cuenta → Actualizar estado**. Volvé a Pedidos y abrí de nuevo el panel. Si sigue igual, consultá a soporte.
- **El QR abre “Not found” o 404:** falta habilitar la página en el servidor de Pedidos. Cambiar el PIN o reinstalar la PC no lo resuelve. Si la página abre pero el QR venció, generá uno nuevo.

## Repartir el trabajo

- **En espera** conserva el responsable. **Traspasar** en caja o **Transferir** en el teléfono libera el borrador; el otro operador debe tomarlo desde la bandeja. No hace falta traspasar para trabajar en pedidos distintos.
- Los cambios se sincronizan con la caja. Si dos personas intentan tomar el mismo pedido, sólo una puede editar. Caja también puede recuperar la carga de un teléfono con confirmación.
- Si se corta la conexión durante un cambio, usá **Verificar último cambio** al volver. No vuelvas a cargar el pedido desde cero.
- Podés revocar cualquier dispositivo desde caja. Si no autorizaste cobros al vincularlo, sólo permite tomar pedidos.

## Habilitación y prueba en el local

Las pestañas en el escritorio no necesitan el servicio móvil. El teléfono reutiliza el [conector del Modo Mozo](MODO_MOZO.md), con accesos separados. Primero actualizá el servicio de personal y después habilitá `/cashier` y `/cashier/` en `pedidos.deltanubeweb.com`, nunca en el dominio de cada tienda. Conservá las demás rutas del servidor. Consultá la configuración de [personal](../docker/web-sites/Caddyfile.waiter) o la [combinada con tiendas](../docker/web-sites/Caddyfile.example). Verificá HTTPS desde el teléfono; no uses una dirección de loopback en el QR.

Antes de usarlo en un turno real, probá en una caja de prueba: crear dos borradores, traspasar uno, confirmar desde el teléfono y verificar que confirmar no cobre. Con otro vínculo autorizado, cobrá un pedido desde cada PC, comprobá el total de la caja y probá intentar cobrar el mismo pedido en ambos puestos. Verificá que haya un solo cobro por pedido, que se imprima una sola comanda y que funcione la revocación.

Probá también un mixto con vuelto, una devolución parcial con PIN y un QR con cuentas de prueba. Revisá el total del turno y el historial del pedido en la principal. Para usar estas funciones deben estar actualizados tanto el POS como el servicio de Pedidos.
