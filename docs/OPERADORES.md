# Operadores en un puesto compartido

La **cuenta del negocio** activa el programa. El **operador** es la persona que usa la terminal. Cambiar de operador no cambia el comercio, no cierra la caja ni vuelve a cobrar los pedidos.

## Antes de compartir la PC

1. En **Usuarios**, el administrador crea una cuenta por empleado y asigna un PIN personal. Un repartidor registrado solo para liquidaciones no inicia sesión en la PC.
2. En la esquina superior derecha, elegí el nombre actual → **Cambiar operador**, seleccioná al empleado e ingresá su PIN. Si hay un borrador, guardalo antes del cambio.
3. Cuando dejes la PC sin atención, elegí el nombre actual → **Bloquear puesto**. Para retomar, elegí el usuario e ingresá su PIN.

Una instalación que nunca cambió de operador ni se bloqueó conserva el inicio habitual. **El primer cambio exitoso o bloqueo activa el inicio compartido**: si cerrás y volvés a abrir el programa, necesitás identificar al empleado. No hace falta volver a iniciar sesión en la cuenta del negocio. La terminal tiene un solo operador a la vez y los mozos vinculados desde sus teléfonos conservan sus propias sesiones.

## Acciones habituales

| Perfil | Funciones |
| --- | --- |
| Mozo | Salón, pedidos, comandas y cuentas. No cobra ni ve el saldo de caja. |
| Cajero | También cobra, abre y cierra caja, gestiona repartos y consulta informes. |
| Encargado (Supervisor) | Además autoriza descuentos, cancelaciones y accede a gestión y configuración. No administra usuarios. |
| Administrador | Tiene acceso a las operaciones y administra los usuarios. |

- No se pide PIN en cada carga, impresión o cobro normal. Mover una mesa, aplicar un descuento y cancelar un pedido impago tampoco lo requieren de nuevo cuando el operador se identificó y tiene el permiso correspondiente. Se mantienen los motivos y confirmaciones.
- Si una operación permite la autorización puntual de otra persona, su PIN **no cambia el operador** ni habilita autorizaciones posteriores. Por ejemplo, un encargado puede autorizar un descuento en la sesión de un cajero.
- Se sigue pidiendo autorización para devoluciones, correcciones de cobro, retiros, gastos, cierre forzado, cambios de precios, señas y administración de usuarios. La lista de acciones visibles depende del permiso para iniciar cada operación.
- En **Auditoría**, seleccioná un evento para consultar los campos **Operador** y **Autorizante**. Los cobros y movimientos conservan su autor. Al cerrar el turno, las sesiones móviles vinculadas a esa caja no pasan al turno siguiente.

## Pruebas locales reproducibles

- `tests/e2e/operator-session.spec.ts`: cambio desde la cabecera, acceso por menú, atajo y dirección directa, descuento y cobro en el mismo turno, bloqueo, reinicio y PIN incorrecto.
- `packages/database/src/operator-session.test.ts`: permisos y autoría, cambios de PIN o de personal durante la verificación, PIN ambiguo, teléfono con el puesto bloqueado, cambio de turno y cantidad de comparaciones.
- `tests/e2e/money-authorization-ui.spec.ts`: retiros y gastos con autorización, rechazo y prevención de envíos duplicados.

Las pruebas usan perfiles temporales o bases en memoria. No abrir una base de trabajo para reproducir estos casos.
