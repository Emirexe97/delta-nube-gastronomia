# Centro de pendientes por rol

Entrá a **Pedidos → Pedidos del local → Pendientes**. La franja está arriba de **En carga** y de la cola de despacho. El número corresponde a tareas por resolver, no a ventas, comandas emitidas ni pedidos que deban sumarse a caja.

Al desplegarlo, se muestran primero las tareas más antiguas. Cada fila indica desde cuándo espera, quién la tiene a cargo y qué acción abre su contexto. Si hay varios tipos, usá los filtros **Web**, **Impresiones** y **Borradores**. El filtro y la búsqueda de la cola de despacho son independientes.

## Quién ve qué

| Operador | Alcance del centro |
| --- | --- |
| Administración, encargado y cajero | Comparten las solicitudes web y los borradores demorados si tienen permiso para editar pedidos. Con permiso de reimpresión también ven las incidencias de impresión del turno. |
| Mozo | Con permiso de reimpresión, solo las incidencias de las mesas que tiene asignadas. |
| Repartidor | No tiene centro de pendientes. |

La selección por rol organiza el trabajo, no concede permisos nuevos ni modifica los permisos de las demás pantallas. No hay una nueva cola que marcar como hecha: cada aviso desaparece al resolverse su causa. Si se usan dos perfiles, verificar el operador activo antes de trabajar.

## Resolver una tarea

- **Web — Revisar solicitud.** La espera empieza cuando el cliente envía el pedido, incluso si la caja estaba desconectada. El centro muestra la referencia, no los datos personales. Al abrir, se vuelve a comprobar que la solicitud siga pendiente. Con caja cerrada se puede revisar, pero no confirmar. Si se perdió la conexión, solo se conocen las solicitudes ya recibidas: [verificar la última consulta](PEDIDOS_WEB_OPERACION.md#cómo-leer-el-contador-de-pedidos-web) antes de volver a cargar algo por teléfono.
- **Impresiones — Revisar impresión.** Abre el pedido en la comanda o la cuenta que falló o quedó sin confirmación. Comprobar si el papel salió. Si salió, usar **Ya salió** y confirmar sin reenviar. Si no, resolver la causa y reintentar desde el editor. La cuenta y la comanda son documentos distintos; ni abrir el centro ni revisar un aviso envía copias. No se incluyen impresiones terminadas, trabajos en recuperación ni pedidos anulados.
- **Borradores — Retomar carga.** Aparecen retiros y envíos del turno con 10 minutos desde su creación o con la hora prometida vencida. Los disponibles se pueden tomar. Si alguien sigue cargando desde el teléfono, **Revisar toma** pide confirmación antes de bloquear la edición de esa persona. Cancelar no cambia al titular. Retomar no confirma el pedido. Ver [Modo Cajero](MODO_CAJERO.md).

## Verificación local

- En el mismo turno, provocar fallos simulados en dos mesas con responsables distintos. Comprobar que caja ve ambas y el mozo solo la propia.
- Crear un borrador demorado junto a una comanda fallida, filtrar, abrir el ticket y confirmar manualmente su recepción. Debe desaparecer el aviso de impresión sin reenviar. Retomar el borrador: debe seguir sin confirmar ni cobrar.
- Enviar una solicitud de prueba con caja cerrada, entrar desde el centro y verificar que se selecciona esa solicitud. Después de confirmar con la caja abierta, comprobar que ya no figura.
- Pruebas: `pending-center.test.ts`, `web-commerce-persistence.test.ts`, `printer-recovery.spec.ts` y `web-commerce.spec.ts`. Ejecutar las pruebas de Electron solo con perfiles descartables e impresoras simuladas.
