# Comprobantes de prueba · Gastronomía

**Alcance:** escritorio, [simulador local](SIMULADOR_FISCAL.md). No emite en ARCA, no obtiene CAE, no devuelve pagos ni genera movimientos de caja o stock. No reemplaza la cuenta del pedido. Sin conexión a servicios fiscales ni cobros reales.

## Operación

1. **Pedidos → Comprobantes** aparece con permiso de historial si se activó la preparación fiscal o ya hay ensayos. Abrirlo no consulta ni reenvía solicitudes. Si se desactiva la preparación, no se pueden iniciar nuevas facturas, pero los registros existentes siguen accesibles.
2. Buscar por número de pedido (por ejemplo, `#12`), número de comprobante o punto y número (`00007-00000001`). Se puede filtrar por facturas aprobadas, notas, pendientes o no aprobadas. **Fechas** abre el rango local inclusivo; al plegarlo se borra. Se muestran 20 por página.
3. Abrir una fila. Una pendiente admite **Consultar resultado** solo si el operador puede simular. No hay notas ni copias para intentos rechazados, pendientes o inconsistentes.
4. **Nota de crédito** sobre factura aprobada: elegir el total disponible o un importe parcial y el motivo. Revisar y confirmar. El saldo se calcula en centavos sobre la factura menos sus notas. No se modifican ventas, IVA del pedido, stock, caja, pagos ni liquidaciones. Una nota es un ajuste de prueba por monto, no una devolución de mercadería ni un cálculo fiscal por alícuota.
5. **Reimprimir** abre una vista previa identificada como copia sin valor fiscal. Se puede cancelar. Una copia no repite la operación ni pasa por la cola de comandas. El contador indica envíos aceptados por el sistema de impresión, no acredita la salida física del papel.

## Accesos

En **Usuarios → Nuevo usuario / Editar → Facturación** se eligen los accesos. Se mantiene la autorización administrativa y el motivo en edición. Cualquier acción habilita el historial; quitarlo desmarca las demás. No se concede configuración ni permiso para devolver pagos.

| Rol | Inicio | Opciones |
| --- | --- | --- |
| Administrador | Todas | Fijas |
| Supervisor | Todas | Puede restringirse cada una |
| Cajero | Ninguna | Historial, simular, reimprimir y notas |
| Mozo | Ninguna | Historial y reimprimir |
| Repartidor | Ninguna | Sin acceso |

La revisión previa de un pedido sigue requiriendo permiso de cobro. Para aplicar los límites de un empleado se necesita identificarlo como operador; una sesión de administrador conserva sus atribuciones.

## Integridad y pruebas

- Migración 69: permisos por usuario de lista cerrada; cambiar de rol descarta permisos anteriores. La aplicación comprueba cada acceso en escritorio y en el repositorio, no solo en pantalla.
- Detalle congelado al reservar: emisor, líneas, descuentos, envío e IVA calculado si corresponde. No se guardan los datos de identificación del comprador. Las facturas de la versión 68 tienen sólo resumen; no se inventa detalle a partir del catálogo actual.
- La nota referencia el intento aprobado y verifica el eco del simulador. Usa serie propia por emisor, punto y clase, saldo esperado e identificador por confirmación en una transacción inmediata. Se conserva el operador, fecha y motivo. No se puede acreditar una nota, exceder el saldo ni repetir una parcial desde una vista desactualizada.
- Cada vista previa tiene un registro independiente. Cancelar o fallar no cuenta como impresa. Si se interrumpe el programa durante una impresión, verificar la salida antes de volver a intentarlo; no hay reintentos automáticos.
- Cobertura: `packages/database/src/fiscal-documents.test.ts`, `apps/desktop-shell/src/fiscal-copy.test.ts` y `tests/e2e/fiscal-preview.spec.ts` con un perfil de escritorio descartable. La prueba de interfaz bloquea la impresión física y cancela la copia.
- Pendiente con el titular: pruebas de homologación externa, validación con impresora física y cualquier operación con datos reales. No se actualizó el POS instalado.
