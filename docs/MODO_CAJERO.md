# Pedidos simultáneos y Modo Cajero móvil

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
- Podés desvincular un teléfono desde caja. El acceso vence al cerrar el turno. Los cobros permanecen en el escritorio.

## Habilitación y prueba en el local

Las pestañas en el escritorio no necesitan el servicio móvil. El teléfono reutiliza el [conector del Modo Mozo](MODO_MOZO.md), con accesos separados. Primero actualizá el servicio de personal y después habilitá `/cashier` y `/cashier/` en `pedidos.deltanubeweb.com`, nunca en el dominio de cada tienda. Conservá las demás rutas del servidor. Consultá la configuración de [personal](../docker/web-sites/Caddyfile.waiter) o la [combinada con tiendas](../docker/web-sites/Caddyfile.example). Verificá HTTPS desde el teléfono; no uses una dirección de loopback en el QR.

Antes de usarlo en un turno real, probá en una caja de prueba: crear dos borradores, traspasar uno, completar y confirmar desde el teléfono, verificar que el otro siga en espera y que no haya cobros. Comprobá también la salida de una sola comanda en la impresora configurada y la revocación del dispositivo.
