# Pedidos simultáneos y Modo Cajero en teléfono u otra PC

## Trabajar desde dos PC

Usá **una sola caja de escritorio**. En la PC principal abrí el turno y dejá el POS en funcionamiento. La segunda PC usa el navegador: no necesita otro instalador, restaurar una copia ni acceder a la carpeta de datos de la primera. Ambas necesitan Internet y el servicio de Pedidos conectado.

1. En la principal, entrá a **Pedidos → Modo Cajero móvil** con permiso de configuración. Elegí al operador de la segunda PC. Para que pueda cobrar, marcá **Permitir cobros en esta caja** antes de tocar **Generar QR → Copiar enlace para otra PC**. La opción requiere permiso de cobro tanto del administrador que vincula como del operador elegido.
2. Pasale el enlace por un medio privado, sin incluir el PIN. En la segunda PC, abrilo en el navegador e ingresá el PIN del operador elegido. El enlace y el QR son la misma invitación: se usa una sola vez y vence en dos minutos. Para otro dispositivo, generá otra invitación.
3. Revisá que el dispositivo figure como **Pedidos y cobros**. Los accesos anteriores siguen siendo de sólo pedidos: para habilitarlos, revocalos y volvé a vincularlos. Al cerrar la caja vencen todos los accesos del turno.

## Cobrar sobre la misma caja

Las dos PC pueden cobrar a la vez pedidos distintos. Cada cobro queda a nombre del operador que lo registró, dentro del mismo turno. Hay **un solo saldo y un solo cierre**, no dos arqueos por puesto. Si manejan efectivo en dos cajones, sumen ambos al contar el dinero del cierre en la PC principal. Las comandas se imprimen en las impresoras configuradas allí.

1. En la segunda PC, elegí **Cobrar** en un retiro o envío confirmado, o **Mesas → elegí la mesa → Cobrar mesa**. Si estás cargando una tanda, confirmala o descartala primero.
2. Revisá el detalle y el saldo. Elegí un medio de pago activo. En efectivo podés ingresar cuánto recibiste para calcular el vuelto o dejarlo en blanco si es exacto. Para tarjetas o transferencias, verificá el pago por fuera del sistema antes de registrarlo.
3. Tocá **Confirmar cobro** y esperá **Cobro confirmado**. Si el pedido o el saldo cambió, revisalo de nuevo. Si la respuesta se corta, usá **Verificar último cambio**; no cobres otra vez. Si no podés reconectar, revisá el estado del pedido en la PC principal antes de seguir.

El cobro no finaliza el pedido ni libera la mesa. La entrega, la finalización, la cuenta corriente y el cierre se gestionan en el POS principal. No hay cobro desconectado de la PC principal.

### Cobro mixto

En **Tipo de cobro → Mixto**, elegí al menos dos medios manuales distintos. Ingresá el importe que corresponde a cada uno, sin contar el vuelto. Deben cubrir exactamente el saldo. Por ejemplo, para un saldo de $10.000, cargá $6.000 de transferencia y $4.000 de efectivo. Si te entregan $5.000 en billetes, ingresá $5.000 como efectivo recibido: el vuelto es $1.000. Confirmá una sola vez, después de verificar todos los pagos. El POS registra todas las partes juntas o ninguna.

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

1. En **Pedidos**, empezá un retiro o un envío. Indicá de dónde viene: teléfono, móvil, WhatsApp o mostrador. Es una etiqueta: no lee mensajes ni llamadas.
2. Si todavía faltan datos, elegí **Dejar en espera**. Si ya sabés qué quiere el cliente, podés **Cargar productos primero**.
3. En el editor, usá **+ Retiro** o **+ Envío** para pasar al siguiente cliente. Volvé al anterior desde su pestaña o desde **En carga**. Cada borrador conserva sus productos, notas, datos parciales y total.
4. Revisá los avisos de teléfono repetido y demora. En caja se marca el borrador a los 10 minutos o al vencer la hora prometida. Un aviso no confirma ni cancela nada.

## Sumar a otra persona desde un teléfono

Usá el POS de escritorio **0.1.51 o posterior** y el servicio de Pedidos con Cajero habilitado. La PC y el teléfono necesitan Internet. No hace falta instalar una aplicación en el celular, publicar la tienda, activar Salón ni tener impresora.

1. Con la caja abierta, alguien con permiso de administrar configuración entra a **Pedidos → Modo Cajero móvil**, elige al empleado y toca **Generar QR**. El empleado debe ser un usuario activo de caja, encargado o administración, con PIN propio y permisos de creación y edición de pedidos.
2. El empleado escanea el QR con la cámara e ingresa su PIN. El QR es de un solo uso y vence a los dos minutos. Generá uno por dispositivo. No compartas el QR con clientes.
3. Tocá **Nuevo pedido**. Podés buscar el teléfono por cuatro o más dígitos, elegir una dirección o repetir un pedido anterior a precios actuales. Revisá el domicilio al repetir un envío. La barra inferior permite ir a **Cliente**, **Carta** y **Pedido**.
4. Para salir sin confirmar, usá **Guardar y volver a la bandeja**. Para enviar el pedido a caja, elegí **Confirmar pedido** o **Confirmar e imprimir comanda**. La segunda opción solicita la impresión en caja. Ninguna cobra.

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
